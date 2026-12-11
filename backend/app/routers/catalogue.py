import json
from typing import Any
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.dependencies.auth import require_permission
from app.schemas.catalogue import (
    BatchCostUpdate,
    CategoryCreate,
    CategoryResponse,
    ProductCreate,
    ProductResponse,
    ProductUpdate,
    VariantCreate,
    VariantResponse,
)

router = APIRouter(prefix="/catalogue", tags=["Catalogue"])


async def _ensure_product_images_column(db: AsyncSession) -> None:
    await db.execute(
        text("""
            ALTER TABLE products
            ADD COLUMN IF NOT EXISTS image_urls JSONB NOT NULL DEFAULT '[]'::jsonb
        """)
    )


def _parse_images(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(u) for u in raw if u][:3]
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                return [str(u) for u in parsed if u][:3]
        except json.JSONDecodeError:
            return [raw.strip()]
    return []


def _hydrate_product_row(row_dict: dict[str, Any], variants: list[VariantResponse]) -> ProductResponse:
    imgs = _parse_images(row_dict.get("image_urls"))
    row_dict["image_urls"] = imgs
    row_dict["image_url"] = imgs[0] if imgs else None
    return ProductResponse(**row_dict, variants=variants)


@router.get("/categories", response_model=list[CategoryResponse])
async def list_categories(
    include_inactive: bool = False,
    db: AsyncSession = Depends(get_db),
) -> list[CategoryResponse]:
    sql = """
        SELECT category_id, parent_category_id, name, slug, description,
               display_order, is_active, created_at
        FROM categories
        WHERE deleted_at IS NULL
    """
    if not include_inactive:
        sql += " AND is_active = TRUE"
    sql += " ORDER BY display_order ASC, name ASC"

    res = await db.execute(text(sql))
    return [CategoryResponse(**dict(row)) for row in res.mappings().all()]


@router.post(
    "/categories",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_category(
    payload: CategoryCreate,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("products:write")),
) -> CategoryResponse:
    try:
        res = await db.execute(
            text("""
                INSERT INTO categories (
                    parent_category_id, name, slug, description, display_order, is_active
                )
                VALUES (
                    :parent_category_id, :name, :slug, :description, :display_order, :is_active
                )
                RETURNING category_id, parent_category_id, name, slug, description,
                          display_order, is_active, created_at
            """),
            payload.model_dump(),
        )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Category slug already exists or parent_category_id is invalid.",
        ) from exc

    row = res.mappings().one()
    return CategoryResponse(**dict(row))


@router.get("/products", response_model=list[ProductResponse])
async def list_products(
    category_id: UUID | None = None,
    search: str | None = Query(default=None, max_length=100),
    include_non_active: bool = False,
    db: AsyncSession = Depends(get_db),
) -> list[ProductResponse]:
    await _ensure_product_images_column(db)

    # Auto-expire "New Drop" highlight on products older than 5 days
    await db.execute(
        text("""
            UPDATE products
            SET is_featured = FALSE
            WHERE is_featured = TRUE
              AND created_at < NOW() - INTERVAL '5 days'
        """)
    )
    await db.commit()

    conditions = ["p.deleted_at IS NULL"]
    params: dict[str, Any] = {}

    if not include_non_active:
        conditions.append("p.status = 'active'")
    if category_id:
        conditions.append("p.category_id = :category_id")
        params["category_id"] = category_id
    if search:
        conditions.append("(p.name ILIKE :search OR p.description ILIKE :search)")
        params["search"] = f"%{search.strip()}%"

    where_clause = " AND ".join(conditions)
    prod_res = await db.execute(
        text(f"""
            SELECT p.product_id, p.category_id, c.name AS category_name,
                   p.name, p.slug, p.description, p.base_price,
                   p.status,
                   (p.is_featured AND p.created_at >= NOW() - INTERVAL '5 days') AS is_featured,
                   p.image_urls,
                   (
                       SELECT ib.unit_cost
                       FROM inventory_batches ib
                       JOIN product_variants pv2 ON pv2.variant_id = ib.variant_id
                       WHERE pv2.product_id = p.product_id AND pv2.deleted_at IS NULL
                       ORDER BY ib.received_at DESC NULLS LAST, ib.created_at DESC
                       LIMIT 1
                   ) AS latest_unit_cost,
                   p.created_by, p.created_at
            FROM products p
            JOIN categories c ON c.category_id = p.category_id
            WHERE {where_clause}
            ORDER BY (p.is_featured AND p.created_at >= NOW() - INTERVAL '5 days') DESC,
                     p.created_at DESC
        """),
        params,
    )
    products = [dict(r) for r in prod_res.mappings().all()]
    if not products:
        return []

    product_ids = [p["product_id"] for p in products]
    var_res = await db.execute(
        text("""
            SELECT pv.variant_id, pv.product_id, pv.sku, pv.variant_name,
                   pv.price_override,
                   COALESCE(pv.price_override, p.base_price) AS effective_price,
                   pv.barcode, pv.is_active, pv.created_at,
                   COALESCE(SUM(ib.remaining_quantity), 0)::int AS available_stock
            FROM product_variants pv
            JOIN products p ON p.product_id = pv.product_id
            LEFT JOIN inventory_batches ib
                ON ib.variant_id = pv.variant_id AND ib.remaining_quantity > 0
            WHERE pv.product_id = ANY(:product_ids)
              AND pv.deleted_at IS NULL
            GROUP BY pv.variant_id, p.base_price
            ORDER BY pv.created_at ASC
        """),
        {"product_ids": product_ids},
    )

    variants_by_product: dict[UUID, list[VariantResponse]] = {}
    for row in var_res.mappings().all():
        v = VariantResponse(**dict(row))
        variants_by_product.setdefault(v.product_id, []).append(v)

    return [
        _hydrate_product_row(p, variants_by_product.get(p["product_id"], []))
        for p in products
    ]


@router.get("/products/{product_id}", response_model=ProductResponse)
async def get_product(
    product_id: UUID,
    db: AsyncSession = Depends(get_db),
) -> ProductResponse:
    await _ensure_product_images_column(db)

    prod_res = await db.execute(
        text("""
            SELECT p.product_id, p.category_id, c.name AS category_name,
                   p.name, p.slug, p.description, p.base_price,
                   p.status,
                   (p.is_featured AND p.created_at >= NOW() - INTERVAL '5 days') AS is_featured,
                   p.image_urls,
                   (
                       SELECT ib.unit_cost
                       FROM inventory_batches ib
                       JOIN product_variants pv2 ON pv2.variant_id = ib.variant_id
                       WHERE pv2.product_id = p.product_id AND pv2.deleted_at IS NULL
                       ORDER BY ib.received_at DESC NULLS LAST, ib.created_at DESC
                       LIMIT 1
                   ) AS latest_unit_cost,
                   p.created_by, p.created_at
            FROM products p
            JOIN categories c ON c.category_id = p.category_id
            WHERE p.product_id = :product_id AND p.deleted_at IS NULL
        """),
        {"product_id": product_id},
    )
    prod = prod_res.mappings().first()
    if not prod:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    var_res = await db.execute(
        text("""
            SELECT pv.variant_id, pv.product_id, pv.sku, pv.variant_name,
                   pv.price_override,
                   COALESCE(pv.price_override, p.base_price) AS effective_price,
                   pv.barcode, pv.is_active, pv.created_at,
                   COALESCE(SUM(ib.remaining_quantity), 0)::int AS available_stock
            FROM product_variants pv
            JOIN products p ON p.product_id = pv.product_id
            LEFT JOIN inventory_batches ib
                ON ib.variant_id = pv.variant_id AND ib.remaining_quantity > 0
            WHERE pv.product_id = :product_id AND pv.deleted_at IS NULL
            GROUP BY pv.variant_id, p.base_price
            ORDER BY pv.created_at ASC
        """),
        {"product_id": product_id},
    )
    variants = [VariantResponse(**dict(r)) for r in var_res.mappings().all()]
    return _hydrate_product_row(dict(prod), variants)


@router.post(
    "/products",
    response_model=ProductResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_product(
    payload: ProductCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("products:write")),
) -> ProductResponse:
    await _ensure_product_images_column(db)
    data = payload.model_dump()
    image_urls_json = json.dumps(data.pop("image_urls", []))

    try:
        res = await db.execute(
            text("""
                WITH inserted AS (
                    INSERT INTO products (
                        category_id, name, slug, description,
                        base_price, status, is_featured, image_urls, created_by
                    )
                    VALUES (
                        :category_id, :name, :slug, :description,
                        :base_price, :status, :is_featured, CAST(:image_urls AS jsonb), :created_by
                    )
                    RETURNING product_id, category_id, name, slug, description,
                              base_price, status, is_featured, image_urls, created_by, created_at
                )
                SELECT i.*, c.name AS category_name
                FROM inserted i
                JOIN categories c ON c.category_id = i.category_id
            """),
            {
                **data,
                "image_urls": image_urls_json,
                "created_by": current_user["user_id"],
            },
        )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Product slug already exists or category_id does not exist.",
        ) from exc

    row = res.mappings().first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Category not found.",
        )
    return _hydrate_product_row(dict(row), [])


@router.patch("/products/{product_id}", response_model=ProductResponse)
async def update_product(
    product_id: UUID,
    payload: ProductUpdate,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("products:write")),
) -> ProductResponse:
    await _ensure_product_images_column(db)

    if payload.base_price is not None:
        cost_res = await db.execute(
            text("""
                SELECT MAX(ib.unit_cost) AS max_cost
                FROM inventory_batches ib
                JOIN product_variants pv ON pv.variant_id = ib.variant_id
                WHERE pv.product_id = :product_id AND pv.deleted_at IS NULL
            """),
            {"product_id": product_id},
        )
        max_cost = cost_res.scalar_one_or_none()
        if max_cost is not None and payload.base_price < max_cost:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Selling price (KES {payload.base_price}) cannot be less than the buying price (KES {max_cost}).",
            )

    set_clauses: list[str] = []
    params: dict[str, Any] = {"product_id": product_id}

    if payload.name is not None:
        set_clauses.append("name = :name")
        params["name"] = payload.name.strip()
    if payload.description is not None:
        set_clauses.append("description = :description")
        params["description"] = payload.description.strip() or None
    if payload.base_price is not None:
        set_clauses.append("base_price = :base_price")
        params["base_price"] = payload.base_price
    if payload.status is not None:
        set_clauses.append("status = :status")
        params["status"] = payload.status
    if payload.is_featured is not None:
        set_clauses.append("is_featured = :is_featured")
        params["is_featured"] = payload.is_featured
    if payload.image_urls is not None:
        set_clauses.append("image_urls = CAST(:image_urls AS jsonb)")
        params["image_urls"] = json.dumps(payload.image_urls)

    if not set_clauses:
        return await get_product(product_id, db)

    res = await db.execute(
        text(f"""
            UPDATE products
            SET {", ".join(set_clauses)}
            WHERE product_id = :product_id AND deleted_at IS NULL
            RETURNING product_id
        """),
        params,
    )
    if not res.first():
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    await db.commit()
    return await get_product(product_id, db)


@router.patch("/batches/{batch_id}/cost", status_code=status.HTTP_200_OK)
async def update_batch_buying_price(
    batch_id: UUID,
    payload: BatchCostUpdate,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("products:write")),
) -> dict[str, Any]:
    check = await db.execute(
        text("""
            SELECT ib.batch_id, COALESCE(pv.price_override, p.base_price) AS selling_price
            FROM inventory_batches ib
            JOIN product_variants pv ON pv.variant_id = ib.variant_id
            JOIN products p ON p.product_id = pv.product_id
            WHERE ib.batch_id = :batch_id
        """),
        {"batch_id": batch_id},
    )
    row = check.mappings().first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stock batch not found.",
        )

    selling_price = row["selling_price"]
    if selling_price is not None and payload.unit_cost > selling_price:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Buying price (KES {payload.unit_cost}) cannot exceed the item's selling price (KES {selling_price}).",
        )

    await db.execute(
        text("""
            UPDATE inventory_batches
            SET unit_cost = :unit_cost
            WHERE batch_id = :batch_id
        """),
        {"batch_id": batch_id, "unit_cost": payload.unit_cost},
    )
    await db.commit()
    return {"batch_id": str(batch_id), "unit_cost": float(payload.unit_cost)}


@router.post(
    "/products/{product_id}/variants",
    response_model=VariantResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_variant(
    product_id: UUID,
    payload: VariantCreate,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("products:write")),
) -> VariantResponse:
    if payload.price_override is not None:
        cost_res = await db.execute(
            text("""
                SELECT MAX(ib.unit_cost)
                FROM inventory_batches ib
                JOIN product_variants pv ON pv.variant_id = ib.variant_id
                WHERE pv.product_id = :product_id AND pv.deleted_at IS NULL
            """),
            {"product_id": product_id},
        )
        max_cost = cost_res.scalar_one_or_none()
        if max_cost is not None and payload.price_override < max_cost:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Variant selling price (KES {payload.price_override}) cannot be less than buying price (KES {max_cost}).",
            )

    try:
        res = await db.execute(
            text("""
                WITH inserted AS (
                    INSERT INTO product_variants (
                        product_id, sku, variant_name, price_override, barcode, is_active
                    )
                    VALUES (
                        :product_id, :sku, :variant_name, :price_override, :barcode, :is_active
                    )
                    RETURNING variant_id, product_id, sku, variant_name,
                              price_override, barcode, is_active, created_at
                )
                SELECT i.variant_id, i.product_id, i.sku, i.variant_name,
                       i.price_override,
                       COALESCE(i.price_override, p.base_price) AS effective_price,
                       i.barcode, i.is_active, 0 AS available_stock, i.created_at
                FROM inserted i
                JOIN products p ON p.product_id = i.product_id
                WHERE p.deleted_at IS NULL
            """),
            {**payload.model_dump(), "product_id": product_id},
        )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="SKU or barcode already exists, or product_id is invalid.",
        ) from exc

    row = res.mappings().first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Parent product not found.",
        )
    return VariantResponse(**dict(row))


@router.delete(
    "/categories/{category_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_category(
    category_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("products:write")),
) -> Response:
    active_products = await db.execute(
        text("""
            SELECT COUNT(*)::int AS cnt
            FROM products
            WHERE category_id = :category_id AND deleted_at IS NULL
        """),
        {"category_id": category_id},
    )
    if active_products.scalar_one() > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete category while it still contains active products. Delete or reassign its products first.",
        )

    res = await db.execute(
        text("""
            UPDATE categories
            SET deleted_at = NOW(), is_active = FALSE
            WHERE category_id = :category_id AND deleted_at IS NULL
            RETURNING category_id
        """),
        {"category_id": category_id},
    )
    if not res.first():
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Category not found.",
        )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/products/{product_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_product(
    product_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("products:write")),
) -> Response:
    res = await db.execute(
        text("""
            UPDATE products
            SET deleted_at = NOW(), status = 'archived'
            WHERE product_id = :product_id AND deleted_at IS NULL
            RETURNING product_id
        """),
        {"product_id": product_id},
    )
    if not res.first():
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    await db.execute(
        text("""
            UPDATE product_variants
            SET deleted_at = NOW(), is_active = FALSE
            WHERE product_id = :product_id AND deleted_at IS NULL
        """),
        {"product_id": product_id},
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/variants/{variant_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_variant(
    variant_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("products:write")),
) -> Response:
    res = await db.execute(
        text("""
            UPDATE product_variants
            SET deleted_at = NOW(), is_active = FALSE
            WHERE variant_id = :variant_id AND deleted_at IS NULL
            RETURNING variant_id
        """),
        {"variant_id": variant_id},
    )
    if not res.first():
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Variant not found.",
        )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)