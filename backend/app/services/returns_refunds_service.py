from datetime import datetime, timezone
from decimal import Decimal
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.returns_refunds import (
    RefundCreateRequest,
    RefundResponse,
    ReturnItemResponse,
    ReturnRequestCreate,
    ReturnRequestResponse,
    ReturnReviewUpdate,
)

RETURNABLE_ORDER_STATUSES = {
    "paid",
    "processing",
    "ready_for_pickup",
    "out_for_delivery",
    "completed",
}

async def _restock_return_items(
        db: AsyncSession,
        return_id: UUID,
        actor_id: UUID,
        only_item_ids: set[UUID] | None = None,
) -> None:
    res = await db.execute(
        text(""" 
            SELECT
                ri.return_item_id,
                ri.quantity,
                ri.item_condition,
                ri.restocked,
                oi.variant_id
            FROM return_items ri
            JOIN order_items oi ON oi.order_item_id = ri.order_item_id
            WHERE ri.return_id = :return_id
                AND ri.item_condition = 'sellable'
                AND ri.restocked = FALSE
            FOR UPDATE OF ri
        """),
        {"return_id": return_id},
    )
    for row in res.mappings().all():
        if only_item_ids is not None and row["return_item_id"] not in only_item_ids:
            continue

        batch_res = await db.execute(
            text(""" 
                SELECT batch_id, unit_cost
                FROM inventory_batches
                WHERE variant_id = :variant_id
                ORDER BY received_at DESC, batch_id DESC
                LIMIT 1
                FOR UPDATE
            """),
            {"variant_id": row["variant_id"]},
        )
        batch = batch_res.mappings().first()
        if not batch:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"No inventory batch found for variant {row['variant_id']} to restock into.",
            )

        await db.execute(
            text(""" 
                UPDATE inventory_batches
                SET remaining_quantity = remaining_quantity + :qty,
                    updated_at = NOW()
                WHERE batch_id = :batch_id
            """),
            {"qty": row["quantity"], "batch_id": batch["batch_id"]},
        )
        await db.execute(
            text(""" 
                INSERT INTO inventory_movements (
                    variant_id,
                    batch_id,
                    movement_type,
                    quantity_delta,
                    unit_cost_snapshot,
                    reference_type,
                    reference_id,
                    notes,
                    created_by
                )
                VALUES (
                    :variant_id,
                    :batch_id,
                    'return_in',
                    :quantity_delta,
                    :unit_cost_snapshot,
                    'return_request',
                    :reference_id,
                    'Customer return restocked',
                    :created_by
                )
            """),
            {
                "variant_id": row["variant_id"],
                "batch_id": batch["batch_id"],
                "quantity_delta": row["quantity"],
                "unit_cost_snapshot": batch["unit_cost"],
                "reference_id": return_id,
                "created_by": actor_id,
            },
        )

        await db.execute(
            text(""" 
                UPDATE return_items
                SET restocked = TRUE
                WHERE return_item_id= :return_item_id
            """),
            {"return_item_id": row["return_item_id"]},
        )

async def get_return_detail(db: AsyncSession, return_id: UUID) -> ReturnRequestResponse | None:
    hdr_res = await db.execute(
        text(""" 
            SELECT
                rr.return_id,
                rr.order_id,
                o.order_number,
                rr.requested_by,
                rr.status,
                rr.reason,
                rr.resolution_notes,
                rr.reviewed_by,
                rr.reviewed_at,
                rr.created_at,
                rr.updated_at
            FROM return_requests rr
            JOIN orders o ON o.order_id = rr.order_id
            WHERE rr.return_id = :return_id
        """),
        {"return_id": return_id},
    )
    hdr = hdr_res.mappings().first()
    if not hdr: 
        return None

    items_res = await db.execute(
        text(""" 
            SELECT 
                ri.return_item_id,
                ri.return_id,
                ri.order_item_id,
                oi.sku_snapshot,
                oi.product_name_snapshot,
                oi.variant_name_snapshot,
                ri.quantity,
                ri.item_condition,
                ri.restocked,
                ri.created_at
            FROM return_items ri
            JOIN order_items oi ON oi.order_item_id = ri.order_item_id
            WHERE ri.return_id = :return_id
            ORDER BY ri.created_at ASC
        """),
        {"return_id": return_id},
    )
    items = [ReturnItemResponse(**dict(r)) for r in items_res.mappings().all()]
    return ReturnRequestResponse(**dict(hdr), items=items)

async def create_return_request(
        db: AsyncSession,
        order_id: UUID,
        payload: ReturnRequestCreate,
        actor_id: UUID,
) -> ReturnRequestResponse:
    order_res = await db.execute(
        text("SELECT order_id, order_number, status FROM orders WHERE order_id = :order_id FOR UPDATE"),
        {"order_id": order_id},
    )
    order = order_res.mappings().first()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found.")
    if order ["status"] not in RETURNABLE_ORDER_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot create return for order in status '{order['status']}'.",
        )

    oi_res = await db.execute(
        text(""" 
            SELECT order_item_id, sku_snapshot, quantity
            FROM order_items
            WHERE order_id = :order_id
        """),
        {"order_id": order_id},
    )
    order_items_map = {r["order_item_id"]: dict(r) for r in oi_res.mappings().all()}

    prior_res = await db.execute(
        text("""
            SELECT ri.order_item_id, COALESCE(SUM(ri.quantity), 0) AS already_returned
            FROM return_items ri
            JOIN return_requests rr ON rr.return_id = ri.return_id
            WHERE rr.order_id = :order_id
                AND rr.status <> 'rejected'
            GROUP BY ri.order_item_id
        """),
        {"order_id": order_id},
    )
    already_returned_map = {r["order_item_id"]: int(r["already_returned"]) for r in prior_res.mappings().all()}

    requested_by_item: dict[UUID, int] = {}
    for item in payload.items:
        if item.order_item_id not in order_items_map:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"order_item_id {item.order_item_id} does not belong to this order.",
            )
        requested_by_item[item.order_item_id] = requested_by_item.get(item.order_item_id, 0) + item.quantity

    for oi_id, req_qty in requested_by_item.items():
        purchased = int(order_items_map[oi_id]["quantity"])
        returned = already_returned_map.get(oi_id, 0)
        if returned + req_qty > purchased:
            sku = order_items_map[oi_id]["sku_snapshot"]
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Return quantity exceeds purchased units for SKU {sku} (purchased {purchased}, already returned {returned}, requested {req_qty}).",
            )

    initial_status = "approved" if payload.auto_approve else "requested"
    reviewed_by = actor_id if payload.auto_approve else None
    reviewed_at = datetime.now(timezone.utc) if payload.auto_approve else None

    ret_res = await db.execute(
        text("""
            INSERT INTO return_requests (
                order_id, requested_by, status, reason,
                resolution_notes, reviewed_by, reviewed_at
            )
            VALUES (
                :order_id, :requested_by, :status, :reason,
                :resolution_notes, :reviewed_by, :reviewed_at
            )
            RETURNING return_id
        """),
        {
            "order_id": order_id,
            "requested_by": actor_id,
            "status": initial_status,
            "reason": payload.reason,
            "resolution_notes": payload.resolution_notes,
            "reviewed_by": reviewed_by,
            "reviewed_at": reviewed_at,
        },
    )
    return_id = ret_res.scalar_one()

    restock_wanted_ids: set[UUID] = set()
    for item in payload.items:
        ri_res = await db.execute(
            text(""" 
                INSERT INTO return_items (
                    return_id, order_item_id, quantity, item_condition, restocked
                )
                VALUES (
                    :return_id, :order_item_id, :quantity, :item_condition, FALSE
                )
                RETURNING return_item_id
            """),
            {
                "return_id": return_id,
                "order_item_id": item.order_item_id,
                "quantity": item.quantity,
                "item_condition": item.item_condition,
            },
        )
        ri_id = ri_res.scalar_one()
        if payload.auto_approve and item.item_condition == "sellable" and item. restock:
            restock_wanted_ids.add(ri_id)

    if payload.auto_approve and restock_wanted_ids:
        await _restock_return_items(db, return_id, actor_id=actor_id)

    await db.commit()
    detail = await get_return_detail(db, return_id)
    assert detail is not None
    return detail

async def list_return_requests(
        db: AsyncSession,
        status_filter: str | None = None,
        limit: int = 50,
        offset: int = 0,
) -> list[ReturnRequestResponse]:
    where_sql = ""
    params: dict[str, Any] = {"limit": limit, "offset":offset}
    if status_filter:
        where_sql = "WHERE rr.status = :status"
        params["status"] = status_filter

    res = await db.execute(
        text(f""" 
            SELECT rr.return_id
            FROM return_requests rr
            {where_sql}
            ORDER BY rr.created_at DESC
            LIMIT :limit OFFSET :offset
        """),
        params,
    )
    results: list[ReturnRequestResponse] = []
    for row in res.mappings().all():
        detail = await get_return_detail(db, row["return_id"])
        if detail:
            results.append(detail)
    return results

async def review_return_request(
        db: AsyncSession,
        return_id: UUID,
        payload: ReturnReviewUpdate,
        reviewer_id: UUID,
) -> ReturnRequestResponse:
    res = await db.execute(
        text("SELECT return_id, status FROM return_requests WHERE return_id = :return_id FOR UPDATE"),
        {"return_id": return_id},
    )
    existing = res.mappings().first()
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Return request not found.")
    if existing["status"] == "rejected" and payload.status != "rejected":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A rejected return request cannot be reopened.",
        )

    await db.execute(
        text(""" 
            UPDATE return_requests
            SET status = :status,
                resolution_notes = COALESCE(:resolution_notes, resolution_notes),
                reviewed_by = :reviewed_by,
                reviewed_at = NOW(),
                updated_at = NOW()
            WHERE return_id = :return_id
        """),
        {
            "return_id": return_id,
            "status": payload.status,
            "resolution_notes": payload.resolution_notes,
            "reviwed_by": reviewer_id,
        },
    )

    if payload.status in ("approved", "completed") and payload.restock_sellable_items:
        await _restock_return_items(db, return_id, reviewer_id)

    await db.commit()
    detail = await get_return_detail(db, return_id)
    assert detail is not None
    return detail

async def record_order_refund(
        db: AsyncSession,
        order_id: UUID,
        payload: RefundCreateRequest,
        processed_by: UUID,
) -> RefundResponse:
    order_res = await db.execute(
        text("SELECT order_id, total_amount, status FROM orders WHERE order_id = :order_id FOR UPDATE"),
        {"order_id": order_id},
    )
    order = order_res.mappings().first()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found.")

    # Resolve or validate payment_id (NOT NULL FK on refunds)
    if payload.payment_id is not None:
        pay_res = await db.execute(
            text(""" 
                SELECT payment_id, amount, status
                FROM payments
                WHERE payment_id = :payment_id AND order_id = :order_id
            """),
            {"payment_id": payload.payment_id, "order_id": order_id},
        )
        payment = pay_res.mappings().first()
        if not payment or payment["status"] != "completed":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Specified payment_id does not exist on this order or is not completed.",
            )
        target_payment_id = payment["payment_id"]
    else:
        pay_res = await db.execute(
            text(""" 
                SELECT payment_id
                FROM payments
                WHERE order_id = :order_id AND status  = 'completed'
                ORDER BY paid_at DESC NULLS LAST, created_at DESC
                LIMIT 1
            """),
            {"order_id": order_id},
        )
        target_payment_id = pay_res.scalar_one_or_none()
        if not target_payment_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Order has no completed payment to refund against.",
            )

    if payload.return_id is not None:
        ret_check = await db.execute(
            text("SELECT return_id FROM return_requests WHERE return_id = :return_id AND order_id = :order_id"),
            {"return_id": payload.return_id, "order_id": order_id},
        )
        if not ret_check.first():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="return_id not found on this order.",
            )

    totals_res = await db.execute(
        text(""" 
            SELECT
                (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE order_id = :order_id AND status = 'completed') AS total_paid,
                (SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE order_id = :order_id) AS total_refunded
        """),
        {"order_id": order_id},
    )
    totals = totals_res.mappings().one()
    remaining_refundable = Decimal(totals["total_paid"]) - Decimal(totals["total_refunded"])
    refund_amount = Decimal(payload.amount)

    if refund_amount > remaining_refundable:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Refund amount KES {refund_amount} exceeds remaining refundable balance of KES {remaining_refundable}.",
        )

    ref_res = await db.execute(
        text(""" 
            INSERT INTO refunds (
                order_id, payment_id, return_id, amount,
                refund_method, external_reference, reason, processed_by
            )
            VALUES (
                :order_id, :payment_id, :return_id, :amount,
                :refund_method, :external_reference, :reason, :processed_by
            )
            RETURNING refund_id, order_id, payment_id, return_id, amount,
                        refund_method, external_reference, reason, processed_by, refunded_at
        """),
        {
            "order_id": order_id,
            "payment_id": target_payment_id,
            "return_id": payload.return_id,
            "amount": refund_amount,
            "refund_method": payload.refund_method,
            "external_reference": payload.external_reference,
            "reason": payload.reason,
            "processed_by": processed_by,
        },
    )
    refund = RefundResponse(**dict(ref_res.mappings().one()))

    new_total_refund = Decimal(totals["total_refunded"]) + refund_amount
    if new_total_refund >= Decimal(order["total_amount"]):
        await db.execute(
            text("UPDATE orders SET status = 'refunded', updated_at = NOW() WHERE order_id = :order_id"),
            {"order_id": order_id},
        )

    if payload.return_id is not None:
        await db.execute(
            text(""" 
                UPDATE return_requests
                SET status = 'completed',
                    reviewed_by = COALESCE(reviewed_by, :actor_id),
                    reviewed_at = COALESCE(reviewed_at, NOW()),
                    updated_at = NOW()
                WHERE return_id = :return_id AND status IN ('requested', 'approved')
            """),
            {"return_id": payload.return_id, "actor_id": processed_by},
        )
    await db.commit()
    return refund