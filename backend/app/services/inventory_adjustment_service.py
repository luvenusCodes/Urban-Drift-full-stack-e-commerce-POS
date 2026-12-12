from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.inventory_adjustments import (
    InventoryAdjustmentCreateRequest,
    InventoryAdjustmentListItem,
    InventoryAdjustmentResponse,
)


async def create_inventory_adjustment(
    db: AsyncSession,
    payload: InventoryAdjustmentCreateRequest,
    created_by: UUID,
) -> InventoryAdjustmentResponse:
    # 1. Lock the target batch row and verify variant ownership
    batch_res = await db.execute(
        text("""
            SELECT
                b.batch_id,
                b.variant_id,
                b.batch_code,
                b.unit_cost,
                b.initial_quantity,
                b.remaining_quantity,
                v.sku,
                v.variant_name
            FROM inventory_batches b
            JOIN product_variants v ON v.variant_id = b.variant_id
            WHERE b.batch_id = :batch_id
              AND v.deleted_at IS NULL
            FOR UPDATE OF b
        """),
        {"batch_id": payload.batch_id},
    )
    batch = batch_res.mappings().first()
    if not batch:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inventory batch not found.",
        )

    if str(batch["variant_id"]) != str(payload.variant_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Batch does not belong to the specified variant_id.",
        )

    previous_qty = int(batch["remaining_quantity"])
    new_qty = previous_qty + payload.quantity_delta
    if new_qty < 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Adjustment would result in negative batch stock "
                f"({previous_qty} + {payload.quantity_delta} = {new_qty})."
            ),
        )

    try:
        # 2. Update remaining_quantity (and expand initial_quantity if positive adjustment exceeds initial_quantity)
        await db.execute(
            text("""
                UPDATE inventory_batches
                SET remaining_quantity = :new_qty,
                    initial_quantity = GREATEST(initial_quantity, :new_qty)
                WHERE batch_id = :batch_id
            """),
            {"new_qty": new_qty, "batch_id": payload.batch_id},
        )

        # 3. Record immutable ledger entry in inventory_movements
        mov_res = await db.execute(
            text("""
                INSERT INTO inventory_movements (
                    variant_id,
                    batch_id,
                    movement_type,
                    quantity_delta,
                    unit_cost_snapshot,
                    reference_type,
                    notes,
                    created_by
                )
                VALUES (
                    :variant_id,
                    :batch_id,
                    :movement_type,
                    :quantity_delta,
                    :unit_cost_snapshot,
                    'manual_adjustment',
                    :notes,
                    :created_by
                )
                RETURNING movement_id, created_at
            """),
            {
                "variant_id": payload.variant_id,
                "batch_id": payload.batch_id,
                "movement_type": payload.movement_type,
                "quantity_delta": payload.quantity_delta,
                "unit_cost_snapshot": batch["unit_cost"],
                "notes": payload.notes,
                "created_by": created_by,
            },
        )
        movement = mov_res.mappings().one()
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Inventory movement constraint violation: {exc.orig}",
        ) from exc

    resolved_batch_code = (
        batch["batch_code"] or f"BCH-{str(payload.batch_id)[:8].upper()}"
    )

    return InventoryAdjustmentResponse(
        movement_id=movement["movement_id"],
        variant_id=payload.variant_id,
        sku=batch["sku"],
        variant_name=batch["variant_name"] or "Standard",
        batch_id=payload.batch_id,
        batch_code=resolved_batch_code,
        movement_type=payload.movement_type,
        quantity_delta=payload.quantity_delta,
        previous_batch_quantity=previous_qty,
        new_batch_quantity=new_qty,
        unit_cost_snapshot=batch["unit_cost"],
        notes=payload.notes,
        created_by=created_by,
        created_at=movement["created_at"],
    )


async def list_inventory_adjustments(
    db: AsyncSession,
    variant_id: UUID | None = None,
    movement_type: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[InventoryAdjustmentListItem]:
    conditions = ["m.movement_type IN ('adjustment', 'damage_loss')"]
    params: dict = {"limit": limit, "offset": offset}

    if variant_id is not None:
        conditions.append("m.variant_id = :variant_id")
        params["variant_id"] = variant_id

    if movement_type is not None:
        if movement_type not in ("adjustment", "damage_loss"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="movement_type filter must be 'adjustment' or 'damage_loss'.",
            )
        conditions.append("m.movement_type = :movement_type")
        params["movement_type"] = movement_type

    where_sql = " AND ".join(conditions)
    res = await db.execute(
        text(f"""
            SELECT
                m.movement_id,
                m.variant_id,
                v.sku,
                COALESCE(v.variant_name, 'Standard') AS variant_name,
                m.batch_id,
                COALESCE(b.batch_code, 'BCH-' || UPPER(LEFT(m.batch_id::text, 8))) AS batch_code,
                m.movement_type,
                m.quantity_delta,
                m.unit_cost_snapshot,
                m.notes,
                m.created_by,
                m.created_at
            FROM inventory_movements m
            JOIN inventory_batches b ON b.batch_id = m.batch_id
            JOIN product_variants v ON v.variant_id = m.variant_id
            WHERE {where_sql}
            ORDER BY m.created_at DESC
            LIMIT :limit OFFSET :offset
        """),
        params,
    )
    return [InventoryAdjustmentListItem(**row) for row in res.mappings().all()]