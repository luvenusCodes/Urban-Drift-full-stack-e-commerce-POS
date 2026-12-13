from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.promotions import (
    PromotionCreate,
    PromotionResponse,
    PromotionUpdate,
    PromotionValidateRequest,
    PromotionValidateResponse,
)


def _normalize_code(code: str) -> str:
    cleaned = code.strip().upper()
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Promotion code cannot be blank.",
        )
    return cleaned


def _compute_discount_amount(
    discount_type: str,
    discount_value: Decimal,
    order_subtotal: Decimal,
) -> Decimal:
    if discount_type == "percentage":
        raw_discount = (order_subtotal * discount_value) / Decimal("100")
        discount = raw_discount.quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    elif discount_type == "fixed_amount":
        discount = discount_value.quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported discount_type '{discount_type}'.",
        )

    # Never exceed the order subtotal and keep whole-KES precision
    return min(discount, order_subtotal).quantize(Decimal("0.01"))


async def create_promotion(
    db: AsyncSession,
    payload: PromotionCreate,
    created_by: UUID | None = None,
) -> PromotionResponse:
    code = _normalize_code(payload.code)

    if payload.discount_type == "percentage" and (
        payload.discount_value <= 0 or payload.discount_value > 100
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Percentage discount_value must be between 1 and 100.",
        )

    if payload.expires_at is not None and payload.starts_at is not None:
        if payload.expires_at <= payload.starts_at:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="expires_at must be later than starts_at.",
            )

    try:
        res = await db.execute(
            text("""
                INSERT INTO promotions (
                    code, description, discount_type, discount_value,
                    min_order_amount, max_uses_total, max_uses_per_user,
                    starts_at, expires_at, is_active, created_by
                )
                VALUES (
                    :code, :description, :discount_type, :discount_value,
                    :min_order_amount, :max_uses_total, :max_uses_per_user,
                    COALESCE(:starts_at, NOW()), :expires_at, :is_active, :created_by
                )
                RETURNING promotion_id, code, description, discount_type, discount_value,
                          min_order_amount, max_uses_total, max_uses_per_user,
                          current_uses, starts_at, expires_at, is_active,
                          created_by, created_at, updated_at
            """),
            {
                "code": code,
                "description": payload.description,
                "discount_type": payload.discount_type,
                "discount_value": Decimal(payload.discount_value),
                "min_order_amount": Decimal(payload.min_order_amount),
                "max_uses_total": payload.max_uses_total,
                "max_uses_per_user": payload.max_uses_per_user,
                "starts_at": getattr(payload, "starts_at", None),
                "expires_at": getattr(payload, "expires_at", None),
                "is_active": getattr(payload, "is_active", True),
                "created_by": created_by,
            },
        )
        row = dict(res.mappings().one())
        await db.commit()
        return PromotionResponse(**row)
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Promotion code '{code}' already exists.",
        ) from exc


async def list_promotions(
    db: AsyncSession,
    active_only: bool = False,
) -> list[PromotionResponse]:
    conditions = ["code NOT LIKE 'ARCHIVED_%'", "code NOT LIKE 'ARC_%'"]
    if active_only:
        conditions.append("is_active = TRUE")
    where_sql = f"WHERE {' AND '.join(conditions)}"

    res = await db.execute(
        text(f"""
            SELECT promotion_id, code, description, discount_type, discount_value,
                   min_order_amount, max_uses_total, max_uses_per_user,
                   current_uses, starts_at, expires_at, is_active,
                   created_by, created_at, updated_at
            FROM promotions
            {where_sql}
            ORDER BY created_at DESC
        """)
    )
    return [PromotionResponse(**dict(r)) for r in res.mappings().all()]


async def update_promotion(
    db: AsyncSession,
    promotion_id: UUID,
    payload: PromotionUpdate,
) -> PromotionResponse:
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        res = await db.execute(
            text("""
                SELECT promotion_id, code, description, discount_type, discount_value,
                       min_order_amount, max_uses_total, max_uses_per_user,
                       current_uses, starts_at, expires_at, is_active,
                       created_by, created_at, updated_at
                FROM promotions
                WHERE promotion_id = :promotion_id
            """),
            {"promotion_id": promotion_id},
        )
        row = res.mappings().first()
        if not row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Promotion not found.")
        return PromotionResponse(**dict(row))

    set_clauses: list[str] = ["updated_at = NOW()"]
    params: dict[str, Any] = {"promotion_id": promotion_id}

    for field, value in updates.items():
        if field == "code" and value is not None:
            value = _normalize_code(value)
        elif field in ("discount_value", "min_order_amount") and value is not None:
            value = Decimal(value)
        set_clauses.append(f"{field} = :{field}")
        params[field] = value

    try:
        res = await db.execute(
            text(f"""
                UPDATE promotions
                SET {", ".join(set_clauses)}
                WHERE promotion_id = :promotion_id
                RETURNING promotion_id, code, description, discount_type, discount_value,
                          min_order_amount, max_uses_total, max_uses_per_user,
                          current_uses, starts_at, expires_at, is_active,
                          created_by, created_at, updated_at
            """),
            params,
        )
        row = res.mappings().first()
        if not row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Promotion not found.")
        await db.commit()
        return PromotionResponse(**dict(row))
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Promotion code conflicts with an existing promotion.",
        ) from exc


async def evaluate_promotion(
    db: AsyncSession,
    code: str,
    order_subtotal: Decimal,
    customer_user_id: UUID | None = None,
    lock_row: bool = False,
) -> dict[str, Any]:
    normalized_code = _normalize_code(code)
    lock_clause = "FOR UPDATE" if lock_row else ""

    res = await db.execute(
        text(f"""
            SELECT promotion_id, code, description, discount_type, discount_value,
                   min_order_amount, max_uses_total, max_uses_per_user,
                   current_uses, starts_at, expires_at, is_active
            FROM promotions
            WHERE UPPER(code) = :code
            {lock_clause}
        """),
        {"code": normalized_code},
    )
    promo = res.mappings().first()
    if not promo:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Promotion code '{normalized_code}' not found.",
        )

    if not promo["is_active"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This promotion code is inactive.",
        )

    now_utc = datetime.now(timezone.utc)
    starts_at: datetime | None = promo["starts_at"]
    expires_at: datetime | None = promo["expires_at"]

    if starts_at is not None:
        if starts_at.tzinfo is None:
            starts_at = starts_at.replace(tzinfo=timezone.utc)
        if now_utc < starts_at:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This promotion is not active yet.",
            )

    if expires_at is not None:
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if now_utc >= expires_at:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This promotion has expired.",
            )

    min_order = Decimal(promo["min_order_amount"])
    if order_subtotal < min_order:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Minimum order amount of KES {min_order} required for promo '{normalized_code}'.",
        )

    max_uses_total = promo["max_uses_total"]
    if max_uses_total is not None and int(promo["current_uses"]) >= int(max_uses_total):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This promotion has reached its maximum total redemptions.",
        )

    max_uses_per_user = promo["max_uses_per_user"]
    if max_uses_per_user is not None and customer_user_id is not None:
        usage_res = await db.execute(
            text("""
                SELECT COUNT(*)
                FROM order_promotions op
                JOIN orders o ON o.order_id = op.order_id
                WHERE op.promotion_id = :promotion_id
                  AND o.customer_user_id = :customer_user_id
                  AND o.status <> 'cancelled'
            """),
            {
                "promotion_id": promo["promotion_id"],
                "customer_user_id": customer_user_id,
            },
        )
        user_uses = int(usage_res.scalar_one())
        if user_uses >= int(max_uses_per_user):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You have reached the maximum redemptions allowed for this promotion.",
            )

    discount_applied = _compute_discount_amount(
        discount_type=promo["discount_type"],
        discount_value=Decimal(promo["discount_value"]),
        order_subtotal=order_subtotal,
    )

    return {
        "promotion_id": promo["promotion_id"],
        "code": promo["code"],
        "discount_type": promo["discount_type"],
        "discount_value": Decimal(promo["discount_value"]),
        "discount_applied": discount_applied,
        "final_subtotal": (order_subtotal - discount_applied).quantize(Decimal("0.01")),
    }


async def validate_promotion(
    db: AsyncSession,
    payload: PromotionValidateRequest,
    customer_user_id: UUID | None = None,
) -> PromotionValidateResponse:
    subtotal = Decimal(payload.order_subtotal)
    result = await evaluate_promotion(
        db=db,
        code=payload.code,
        order_subtotal=subtotal,
        customer_user_id=customer_user_id,
        lock_row=False,
    )
    return PromotionValidateResponse(
        valid=True,
        promotion_id=result["promotion_id"],
        code=result["code"],
        discount_type=result["discount_type"],
        discount_value=result["discount_value"],
        discount_applied=result["discount_applied"],
        final_subtotal=result["final_subtotal"],
    )
validate_promotion_code = validate_promotion