from typing import Any
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.dependencies.auth import require_permission
from app.schemas.inventory import (
    InventoryBatchCreate,
    InventoryBatchResponse,
    VariantStockSummary,
)

router = APIRouter(prefix="/inventory", tags=["FIFO Inventory"])

@router.post(
    "/batches",
    response_model=InventoryBatchResponse,
    status_code=status.HTTP_201_CREATED,
)
async def receive_stock_batch(
    payload: InventoryBatchCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("inventory:receive")),
) -> InventoryBatchResponse:
    try:
        res = await db.execute(
            text(""" 
                WITH inserted AS (
                    INSERT INTO inventory_batches (
                        variant_id, batch_code, unit_cost,
                        initial_quantity, remaining_quantity,
                        supplier_name, received_by
                    )
                    VALUES (
                        :variant_id, :batch_code, :unit_cost,
                        :initial_quantity, :initial_quantity,
                        :supplier_name, :received_by
                    )
                    RETURNING batch_id, variant_id, batch_code, unit_cost,
                              initial_quantity, remaining_quantity,
                              supplier_name, received_by, received_at
                )
                SELECT i.*, pv.sku, pv.variant_name, p.name AS product_name
                FROM inserted i
                JOIN product_variants pv ON pv.variant_id = i.variant_id
                JOIN products p ON p.product_id = pv.product_id
            """),
            {**payload.model_dump(), "received_by": current_user["user_id"]},
        )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Batch code already exists for this variant, or  variant_id is invalid.",
        ) from exc

    row = res.mappings().first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Variant not found.",
        )
    return InventoryBatchResponse(**dict(row))

@router.get("/batches", response_model=list[InventoryBatchResponse])
async def list_fifo_batches(
    variant_id: UUID | None = None,
    only_available: bool = True,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("inventory:read")),
) -> list[InventoryBatchResponse]:
    conditions = ["pv.deleted_at IS NULL"]
    params: dict[str, Any] = {}

    if variant_id:
        conditions.append("ib.variant_id = :variant_id")
        params["variant_id"] = variant_id
    if only_available:
        conditions.append("ib.remaining_quantity > 0")

    where_clause = " AND ".join(conditions)
    res = await db.execute(
        text(f"""
            SELECT ib.batch_id, ib.variant_id, pv.sku, pv.variant_name,
                    p.name AS product_name, ib.batch_code, ib.unit_cost,
                    ib.initial_quantity, ib.remaining_quantity,
                    ib.supplier_name, ib.received_by, ib.received_at
            FROM inventory_batches ib
            JOIN product_variants pv ON pv.variant_id = ib.variant_id
            JOIN products p ON p.product_id = pv.product_id
            WHERE {where_clause}
            ORDER BY ib.received_at ASC, ib.batch_id ASC
        """),
        params,
    )
    return [InventoryBatchResponse(**dict(row)) for row in res.mappings().all()]

@router.get("/stock-levels", response_model=list[VariantStockSummary])
async def get_variant_stock_levels(
    low_stock_below: int | None = None,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("inventory:read")),
) -> list[VariantStockSummary]:
    having_clause = ""
    params: dict[str, Any] = {}
    if low_stock_below is not None:
        having_clause = "HAVIGN COALESCE(SUM(ib.remaining_quantity), 0) <= :threshold"
        params["threshold"] = low_stock_below

    res = await db.execute(
        text(f""" 
            SELECT pv.variant_id, p.product_id, p.name AS product_name,
                    pv.sku, pv.variant_name,
                    COALESCE(pv.price_override, p.base_price) AS effective_price,
                    COALESCE(SUM(ib.remaining_quantity), 0)::int AS total_available,
                    COUNT(ib.batch_id) FILTER (WHERE ib.remaining_quantity > 0)::int AS active_batches
            FROM product_variants pv
            JOIN products p ON p.product_id = pv.product_id
            LEFT JOIN inventory_batches ib ON ib.variant_id = pv.variant_id
            WHERE pv.deleted_at IS NULL
                AND p.deleted_at IS NULL
            GROUP BY pv.variant_id, p.product_id, p.name, p.base_price
            {having_clause}
            ORDER BY total_available ASC, p.name ASC
        """),
        params,
    )
    return [VariantStockSummary(**dict(row)) for row in res.mappings().all()]