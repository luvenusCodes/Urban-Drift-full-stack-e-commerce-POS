from datetime import datetime, timezone
from decimal import Decimal
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.returns_refunds import (
    CustomerReturnSubmitRequest,
    RefundCreateRequest,
    RefundResponse,
    ReturnCancelRequest,
    ReturnItemResponse,
    ReturnRequestCreate,
    ReturnRequestResponse,
    ReturnReviewUpdate,
    ReturnWindowAlertResponse,
)
from app.services.notifications import (
    create_customer_notification,
    notify_owner_expired_return_attempt,
    notify_return_decision,
    notify_return_submitted,
)

RETURNABLE_ORDER_STATUSES = {
    "paid",
    "processing",
    "ready_for_pickup",
    "out_for_delivery",
    "completed",
}

BLOCKING_CLAIM_STATUSES = ("requested", "approved", "rejected", "completed")

RETURN_WINDOW_DAYS = 7


async def ensure_return_schema(db: AsyncSession) -> None:
    await db.execute(
        text("""
            ALTER TABLE return_requests
            ADD COLUMN IF NOT EXISTS photo_url TEXT,
            ADD COLUMN IF NOT EXISTS resolution_type VARCHAR(30) NOT NULL DEFAULT 'refund',
            ADD COLUMN IF NOT EXISTS customer_contact VARCHAR(120)
        """)
    )
    await db.execute(
        text("""
            CREATE TABLE IF NOT EXISTS return_window_alerts (
                alert_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                order_id UUID NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
                order_number VARCHAR(60) NOT NULL,
                customer_name VARCHAR(150),
                customer_contact VARCHAR(120),
                tag VARCHAR(80) NOT NULL DEFAULT '7-Day Window Exceeded',
                days_since_purchase INT NOT NULL,
                message TEXT NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
    )


def _normalize_digits(raw: str) -> str:
    digits = "".join(ch for ch in raw if ch.isdigit())
    if digits.startswith("254") and len(digits) == 12:
        return digits
    if digits.startswith("0") and len(digits) == 10:
        return f"254{digits[1:]}"
    if digits.startswith(("7", "1")) and len(digits) == 9:
        return f"254{digits}"
    return digits


def _contact_matches(order: dict[str, Any], contact: str | None) -> bool:
    if not contact or not contact.strip():
        return True
    cleaned = contact.strip().lower()
    order_email = (order.get("customer_email") or "").strip().lower()
    order_phone = _normalize_digits(order.get("customer_phone") or "")
    input_phone = _normalize_digits(cleaned)
    if "@" in cleaned:
        return bool(order_email and order_email == cleaned)
    return bool(order_phone and input_phone and order_phone == input_phone)


async def _find_order_by_ref(
    db: AsyncSession, order_ref: str, for_update: bool = False
) -> dict[str, Any] | None:
    ref = order_ref.strip()
    parsed_uuid: UUID | None = None
    try:
        parsed_uuid = UUID(ref)
    except ValueError:
        parsed_uuid = None

    lock_sql = "FOR UPDATE" if for_update else ""
    if parsed_uuid:
        res = await db.execute(
            text(f"""
                SELECT order_id, order_number, created_by, customer_name,
                       customer_email, customer_phone, status, total_amount, placed_at AS created_at
                FROM orders
                WHERE order_id = :order_id
                {lock_sql}
            """),
            {"order_id": parsed_uuid},
        )
    else:
        res = await db.execute(
            text(f"""
                SELECT order_id, order_number, created_by, customer_name,
                       customer_email, customer_phone, status, total_amount, placed_at AS created_at
                FROM orders
                WHERE UPPER(order_number) = UPPER(:order_number)
                {lock_sql}
            """),
            {"order_number": ref},
        )
    row = res.mappings().first()
    return dict(row) if row else None


def _compute_days_since_purchase(created_at: datetime) -> int:
    now = datetime.now(timezone.utc)
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)
    delta = now - created_at
    return max(0, int(delta.total_seconds() // 86400))


def _format_existing_claim_conflict_detail(claim_status: str) -> str:
    if claim_status == "requested":
        return (
            "A return/refund claim is already pending review for this order. "
            "You may cancel the pending request before it is reviewed, or wait for the store owner's decision."
        )
    return (
        f"This order already has a {claim_status} return/refund claim. "
        "Once a request has been reviewed (approved, rejected, or completed), the order cannot be used to file another claim."
    )


async def _assert_order_has_no_active_or_decided_claim(
    db: AsyncSession, order_id: UUID
) -> None:
    res = await db.execute(
        text("""
            SELECT return_id, status
            FROM return_requests
            WHERE order_id = :order_id
              AND status IN ('requested', 'approved', 'rejected', 'completed')
            LIMIT 1
        """),
        {"order_id": order_id},
    )
    existing = res.mappings().first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_format_existing_claim_conflict_detail(existing["status"]),
        )


async def lookup_order_for_customer_return(
    db: AsyncSession,
    order_ref: str,
    contact: str | None = None,
) -> dict[str, Any]:
    await ensure_return_schema(db)
    order = await _find_order_by_ref(db, order_ref)
    if not order:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found. Please check your Order ID or Order Number and try again.",
        )

    if contact and not _contact_matches(order, contact):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The phone number or email entered does not match this order.",
        )

    existing_returns = await list_returns_for_order(db, order["order_id"])
    blocking_claim = next(
        (r for r in existing_returns if r.status in BLOCKING_CLAIM_STATUSES),
        None,
    )

    if order["status"] not in RETURNABLE_ORDER_STATUSES and not blocking_claim:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"This order cannot be returned because its status is '{order['status']}' (only paid orders are eligible).",
        )

    days_elapsed = _compute_days_since_purchase(order["created_at"])
    if days_elapsed > RETURN_WINDOW_DAYS and not blocking_claim:
        cust_name = order.get("customer_name") or "Customer"
        cust_contact = contact or order.get("customer_phone") or order.get("customer_email") or "N/A"
        alert_msg = (
            f"Customer {cust_name} attempted an online return for Order {order['order_number']} "
            f"{days_elapsed} days after purchase (exceeded 7-day window). Directed to in-shop processing."
        )
        await db.execute(
            text("""
                INSERT INTO return_window_alerts (
                    order_id, order_number, customer_name, customer_contact,
                    tag, days_since_purchase, message
                )
                VALUES (
                    :order_id, :order_number, :customer_name, :customer_contact,
                    '7-Day Window Exceeded', :days_since_purchase, :message
                )
            """),
            {
                "order_id": order["order_id"],
                "order_number": order["order_number"],
                "customer_name": cust_name,
                "customer_contact": cust_contact,
                "days_since_purchase": days_elapsed,
                "message": alert_msg,
            },
        )
        await db.commit()

        notify_owner_expired_return_attempt(
            order_number=order["order_number"],
            customer_name=cust_name,
            customer_contact=cust_contact,
            days_since_purchase=days_elapsed,
        )

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The 7-day return window has been exceeded. Only in-shop processing can be done for this order.",
        )

    oi_res = await db.execute(
        text("""
            SELECT oi.order_item_id, oi.variant_id, oi.sku_snapshot,
                   oi.product_name_snapshot, oi.variant_name_snapshot,
                   oi.quantity, oi.unit_price_snapshot AS unit_price,
                   COALESCE((
                       SELECT SUM(ri.quantity)
                       FROM return_items ri
                       JOIN return_requests rr ON rr.return_id = ri.return_id
                       WHERE ri.order_item_id = oi.order_item_id
                         AND rr.status NOT IN ('rejected', 'cancelled')
                   ), 0)::int AS already_returned
            FROM order_items oi
            WHERE oi.order_id = :order_id
        """),
        {"order_id": order["order_id"]},
    )
    items = [dict(r) for r in oi_res.mappings().all()]

    return {
        "order_id": str(order["order_id"]),
        "order_number": order["order_number"],
        "status": order["status"],
        "customer_name": order.get("customer_name") or "Customer",
        "total_amount": float(order["total_amount"]),
        "created_at": order["created_at"].isoformat(),
        "days_since_purchase": days_elapsed,
        "days_remaining": max(0, RETURN_WINDOW_DAYS - days_elapsed),
        "can_submit_claim": blocking_claim is None,
        "blocking_claim_status": blocking_claim.status if blocking_claim else None,
        "items": items,
        "existing_returns": [r.model_dump(mode="json") for r in existing_returns],
    }


async def submit_customer_return(
    db: AsyncSession,
    payload: CustomerReturnSubmitRequest,
    actor_id: UUID | None = None,
) -> ReturnRequestResponse:
    await ensure_return_schema(db)
    order = await _find_order_by_ref(db, payload.order_ref, for_update=True)
    if not order:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found. Please enter a valid Order ID or Order Number.",
        )

    if payload.contact and not _contact_matches(order, payload.contact):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Contact phone or email does not match this order.",
        )

    order_id = order["order_id"]

    # Enforce 1 active/decided claim per order_id (resubmission allowed only if prior claim was cancelled)
    await _assert_order_has_no_active_or_decided_claim(db, order_id)

    if order["status"] not in RETURNABLE_ORDER_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Order status is '{order['status']}'. Only paid orders can be returned.",
        )

    days_elapsed = _compute_days_since_purchase(order["created_at"])
    if days_elapsed > RETURN_WINDOW_DAYS:
        cust_name = order.get("customer_name") or "Customer"
        cust_contact = payload.contact or order.get("customer_phone") or order.get("customer_email") or "N/A"
        alert_msg = (
            f"Customer {cust_name} submitted a return for Order {order['order_number']} "
            f"{days_elapsed} days after purchase (exceeded 7-day window). Directed to in-shop processing."
        )
        await db.execute(
            text("""
                INSERT INTO return_window_alerts (
                    order_id, order_number, customer_name, customer_contact,
                    tag, days_since_purchase, message
                )
                VALUES (
                    :order_id, :order_number, :customer_name, :customer_contact,
                    '7-Day Window Exceeded', :days_since_purchase, :message
                )
            """),
            {
                "order_id": order["order_id"],
                "order_number": order["order_number"],
                "customer_name": cust_name,
                "customer_contact": cust_contact,
                "days_since_purchase": days_elapsed,
                "message": alert_msg,
            },
        )
        await db.commit()

        notify_owner_expired_return_attempt(
            order_number=order["order_number"],
            customer_name=cust_name,
            customer_contact=cust_contact,
            days_since_purchase=days_elapsed,
        )

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The 7-day return window has been exceeded. Only in-shop processing can be done for this order.",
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
              AND rr.status NOT IN ('rejected', 'cancelled')
            GROUP BY ri.order_item_id
        """),
        {"order_id": order_id},
    )
    already_returned_map = {
        r["order_item_id"]: int(r["already_returned"]) for r in prior_res.mappings().all()
    }

    requested_by_item: dict[UUID, int] = {}
    for item in payload.items:
        if item.order_item_id not in order_items_map:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Item {item.order_item_id} does not belong to this order.",
            )
        requested_by_item[item.order_item_id] = (
            requested_by_item.get(item.order_item_id, 0) + item.quantity
        )

    for oi_id, req_qty in requested_by_item.items():
        purchased = int(order_items_map[oi_id]["quantity"])
        returned = already_returned_map.get(oi_id, 0)
        if returned + req_qty > purchased:
            sku = order_items_map[oi_id]["sku_snapshot"]
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Return quantity exceeds eligible units for SKU {sku} (purchased {purchased}, already requested/returned {returned}).",
            )

    full_reason = payload.reason
    if payload.additional_notes and payload.additional_notes.strip():
        full_reason = f"{payload.reason} — {payload.additional_notes.strip()}"

    customer_contact = (
        payload.contact
        or order.get("customer_phone")
        or order.get("customer_email")
        or ""
    )

    try:
        ret_res = await db.execute(
            text("""
                INSERT INTO return_requests (
                    order_id, requested_by, status, reason,
                    resolution_type, photo_url, customer_contact
                )
                VALUES (
                    :order_id, :requested_by, 'requested', :reason,
                    :resolution_type, :photo_url, :customer_contact
                )
                RETURNING return_id
            """),
            {
                "order_id": order_id,
                "requested_by": actor_id or order.get("created_by"),
                "reason": full_reason,
                "resolution_type": payload.resolution_type,
                "photo_url": payload.photo_url,
                "customer_contact": customer_contact,
            },
        )
        return_id = ret_res.scalar_one()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A return/refund claim already exists for this order. Each order can only be claimed once.",
        )

    for item in payload.items:
        cond = (
            "damaged"
            if payload.reason == "Damaged on arrival"
            else item.item_condition
        )
        await db.execute(
            text("""
                INSERT INTO return_items (
                    return_id, order_item_id, quantity, item_condition, restocked
                )
                VALUES (
                    :return_id, :order_item_id, :quantity, :item_condition, FALSE
                )
            """),
            {
                "return_id": return_id,
                "order_item_id": item.order_item_id,
                "quantity": item.quantity,
                "item_condition": cond,
            },
        )

    await create_customer_notification(
        db,
        user_id=actor_id or order.get("created_by"),
        customer_email=order.get("customer_email"),
        category="return",
        title=f"Return Submitted - Order {order['order_number']}",
        message=f"We received your return request ({payload.reason}). The store owner is reviewing it now.",
        link_path="/returns",
        order_number=order["order_number"],
    )

    await db.commit()

    notify_return_submitted(
        customer_email=order.get("customer_email"),
        customer_phone=order.get("customer_phone"),
        order_number=order["order_number"],
        reason=full_reason,
        resolution_type=payload.resolution_type,
    )

    detail = await get_return_detail(db, return_id)
    assert detail is not None
    return detail


async def cancel_return_request(
    db: AsyncSession,
    return_id: UUID,
    payload: ReturnCancelRequest,
    actor_id: UUID | None = None,
) -> ReturnRequestResponse:
    await ensure_return_schema(db)
    res = await db.execute(
        text("""
            SELECT rr.return_id, rr.order_id, rr.status, rr.requested_by,
                   rr.resolution_notes,
                   o.order_number, o.created_by, o.customer_email, o.customer_phone
            FROM return_requests rr
            JOIN orders o ON o.order_id = rr.order_id
            WHERE rr.return_id = :return_id
            FOR UPDATE OF rr
        """),
        {"return_id": return_id},
    )
    existing = res.mappings().first()
    if not existing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Return request not found.",
        )

    if existing["status"] != "requested":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Cannot cancel a return request with status '{existing['status']}'. "
                "Claims can only be cancelled while pending review ('requested')."
            ),
        )

    # Verify ownership via authenticated user or matching order contact
    if actor_id is not None:
        owner_ids = {existing.get("requested_by"), existing.get("created_by")}
        owner_ids.discard(None)
        if owner_ids and actor_id not in owner_ids:
            if not payload.contact or not _contact_matches(dict(existing), payload.contact):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You are not authorized to cancel this return request.",
                )
    else:
        if not payload.contact or not payload.contact.strip():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Please provide the phone number or email on the order to cancel this request.",
            )
        if not _contact_matches(dict(existing), payload.contact):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="The phone number or email entered does not match this order.",
            )

    cancel_note = "Cancelled by customer before review"
    if payload.cancellation_reason and payload.cancellation_reason.strip():
        cancel_note = f"{cancel_note}: {payload.cancellation_reason.strip()}"

    await db.execute(
        text("""
            UPDATE return_requests
            SET status = 'cancelled',
                resolution_notes = CASE
                    WHEN resolution_notes IS NULL OR resolution_notes = '' THEN :cancel_note
                    ELSE resolution_notes || ' | ' || :cancel_note
                END,
                updated_at = NOW()
            WHERE return_id = :return_id
        """),
        {
            "return_id": return_id,
            "cancel_note": cancel_note,
        },
    )

    await create_customer_notification(
        db,
        user_id=actor_id or existing.get("created_by"),
        customer_email=existing.get("customer_email"),
        category="return",
        title=f"Return Cancelled - Order {existing['order_number']}",
        message=(
            f"Your pending return request for Order {existing['order_number']} was cancelled before review. "
            "You may submit a new claim within the 7-day return window if needed."
        ),
        link_path="/returns",
        order_number=existing["order_number"],
    )

    await db.commit()
    detail = await get_return_detail(db, return_id)
    assert detail is not None
    return detail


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
                    initial_quantity = GREATEST(initial_quantity, remaining_quantity + :qty)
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
                WHERE return_item_id = :return_item_id
            """),
            {"return_item_id": row["return_item_id"]},
        )


async def get_return_detail(db: AsyncSession, return_id: UUID) -> ReturnRequestResponse | None:
    await ensure_return_schema(db)
    hdr_res = await db.execute(
        text("""
            SELECT
                rr.return_id,
                rr.order_id,
                o.order_number,
                rr.requested_by,
                o.customer_name,
                COALESCE(rr.customer_contact, o.customer_phone, o.customer_email) AS customer_contact,
                rr.status,
                rr.reason,
                COALESCE(rr.resolution_type, 'refund') AS resolution_type,
                rr.photo_url,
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


async def list_returns_for_order(db: AsyncSession, order_id: UUID) -> list[ReturnRequestResponse]:
    res = await db.execute(
        text("""
            SELECT return_id
            FROM return_requests
            WHERE order_id = :order_id
            ORDER BY created_at DESC
        """),
        {"order_id": order_id},
    )
    out: list[ReturnRequestResponse] = []
    for row in res.mappings().all():
        d = await get_return_detail(db, row["return_id"])
        if d:
            out.append(d)
    return out


async def create_return_request(
    db: AsyncSession,
    order_id: UUID,
    payload: ReturnRequestCreate,
    actor_id: UUID,
) -> ReturnRequestResponse:
    await ensure_return_schema(db)
    order_res = await db.execute(
        text("SELECT order_id, order_number, status FROM orders WHERE order_id = :order_id FOR UPDATE"),
        {"order_id": order_id},
    )
    order = order_res.mappings().first()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found.")

    # Enforce 1 active/decided claim per order_id (resubmission allowed only if prior claim was cancelled)
    await _assert_order_has_no_active_or_decided_claim(db, order_id)

    if order["status"] not in RETURNABLE_ORDER_STATUSES:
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
              AND rr.status NOT IN ('rejected', 'cancelled')
            GROUP BY ri.order_item_id
        """),
        {"order_id": order_id},
    )
    already_returned_map = {
        r["order_item_id"]: int(r["already_returned"]) for r in prior_res.mappings().all()
    }

    requested_by_item: dict[UUID, int] = {}
    for item in payload.items:
        if item.order_item_id not in order_items_map:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"order_item_id {item.order_item_id} does not belong to this order.",
            )
        requested_by_item[item.order_item_id] = (
            requested_by_item.get(item.order_item_id, 0) + item.quantity
        )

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

    try:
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
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A return/refund claim already exists for this order. Each order can only be claimed once.",
        )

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
        if payload.auto_approve and item.item_condition == "sellable" and item.restock:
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
    await ensure_return_schema(db)
    where_sql = ""
    params: dict[str, Any] = {"limit": limit, "offset": offset}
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


async def list_return_window_alerts(
    db: AsyncSession,
    limit: int = 50,
) -> list[ReturnWindowAlertResponse]:
    await ensure_return_schema(db)
    res = await db.execute(
        text("""
            SELECT alert_id, order_id, order_number, customer_name,
                   customer_contact, tag, days_since_purchase, message, created_at
            FROM return_window_alerts
            ORDER BY created_at DESC
            LIMIT :limit
        """),
        {"limit": limit},
    )
    return [ReturnWindowAlertResponse(**dict(r)) for r in res.mappings().all()]


async def review_return_request(
    db: AsyncSession,
    return_id: UUID,
    payload: ReturnReviewUpdate,
    reviewer_id: UUID,
) -> ReturnRequestResponse:
    await ensure_return_schema(db)
    res = await db.execute(
        text("""
            SELECT o.created_by, rr.return_id, rr.order_id, rr.status,
                   o.order_number, o.customer_email, o.customer_phone
            FROM return_requests rr
            JOIN orders o ON o.order_id = rr.order_id
            WHERE rr.return_id = :return_id
            FOR UPDATE OF rr
        """),
        {"return_id": return_id},
    )
    existing = res.mappings().first()
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Return request not found.")
    if existing["status"] == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A cancelled return request cannot be reviewed.",
        )
    if existing["status"] == "rejected" and payload.status != "rejected":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A rejected return request cannot be reopened.",
        )

    if payload.status == "rejected" and (
        not payload.resolution_notes or not payload.resolution_notes.strip()
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A rejection reason is required when rejecting a return request.",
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
            "resolution_notes": payload.resolution_notes.strip() if payload.resolution_notes else None,
            "reviewed_by": reviewer_id,
        },
    )

    if payload.status in ("approved", "completed") and payload.restock_sellable_items:
        await _restock_return_items(db, return_id, reviewer_id)

    decision_label = "Approved" if payload.status in ("approved", "completed") else "Rejected"
    note_snippet = f" Note: {payload.resolution_notes.strip()}" if payload.resolution_notes else ""
    await create_customer_notification(
        db,
        user_id=existing.get("created_by"),
        customer_email=existing.get("customer_email"),
        category="return",
        title=f"Return {decision_label} - Order {existing['order_number']}",
        message=f"Your return request for Order {existing['order_number']} has been reviewed and {decision_label.lower()}.{note_snippet}",
        link_path="/returns",
        order_number=existing["order_number"],
    )

    await db.commit()

    notify_return_decision(
        customer_email=existing.get("customer_email"),
        customer_phone=existing.get("customer_phone"),
        order_number=existing["order_number"],
        status=payload.status,
        rejection_reason=payload.resolution_notes.strip() if payload.resolution_notes else None,
    )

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
        text("""
            SELECT order_id, order_number, customer_email, customer_phone,
                   created_by, total_amount, status
            FROM orders
            WHERE order_id = :order_id
            FOR UPDATE
        """),
        {"order_id": order_id},
    )
    order = order_res.mappings().first()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found.")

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
                WHERE order_id = :order_id AND status = 'completed'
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

    await create_customer_notification(
        db,
        user_id=order.get("created_by"),
        customer_email=order.get("customer_email"),
        category="return",
        title=f"Refund Issued - Order {order['order_number']}",
        message=f"A refund of KES {int(round(float(refund_amount))):,} via {payload.refund_method.upper()} has been processed.",
        link_path="/returns",
        order_number=order["order_number"],
    )

    await db.commit()
    return refund


async def complete_return_exchange(
    db: AsyncSession,
    return_id: UUID,
    replacement_variant_id: UUID,
    replacement_quantity: int,
    exchange_notes: str | None,
    actor_id: UUID,
) -> ReturnRequestResponse:
    await ensure_return_schema(db)
    ret_res = await db.execute(
        text("""
            SELECT rr.return_id, rr.order_id, rr.status,
                   o.order_number, o.customer_email, o.customer_phone, o.created_by
            FROM return_requests rr
            JOIN orders o ON o.order_id = rr.order_id
            WHERE rr.return_id = :return_id
            FOR UPDATE OF rr
        """),
        {"return_id": return_id},
    )
    ret = ret_res.mappings().first()
    if not ret:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Return request not found.",
        )
    if ret["status"] not in ("approved", "requested"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot complete exchange for return in status '{ret['status']}'.",
        )

    var_res = await db.execute(
        text("""
            SELECT pv.variant_id, pv.sku, pv.variant_name, p.name AS product_name
            FROM product_variants pv
            JOIN products p ON p.product_id = pv.product_id
            WHERE pv.variant_id = :vid AND pv.deleted_at IS NULL AND p.deleted_at IS NULL
        """),
        {"vid": replacement_variant_id},
    )
    variant = var_res.mappings().first()
    if not variant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Replacement variant not found.",
        )

    batches_res = await db.execute(
        text("""
            SELECT batch_id, remaining_quantity, unit_cost
            FROM inventory_batches
            WHERE variant_id = :vid AND remaining_quantity > 0
            ORDER BY received_at ASC, batch_id ASC
            FOR UPDATE
        """),
        {"vid": replacement_variant_id},
    )
    batches = batches_res.mappings().all()
    total_avail = sum(int(b["remaining_quantity"]) for b in batches)
    if total_avail < replacement_quantity:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Insufficient stock for replacement SKU {variant['sku']} "
                f"(available {total_avail}, needed {replacement_quantity})."
            ),
        )

    remaining = replacement_quantity
    for b in batches:
        if remaining <= 0:
            break
        take = min(int(b["remaining_quantity"]), remaining)
        await db.execute(
            text("""
                UPDATE inventory_batches
                SET remaining_quantity = remaining_quantity - :take,
                    updated_at = NOW()
                WHERE batch_id = :batch_id
            """),
            {"take": take, "batch_id": b["batch_id"]},
        )
        await db.execute(
            text("""
                INSERT INTO inventory_movements (
                    variant_id, batch_id, movement_type, quantity_delta,
                    unit_cost_snapshot, reference_type, reference_id, notes, created_by
                )
                VALUES (
                    :variant_id, :batch_id, 'sale_out', :quantity_delta,
                    :unit_cost_snapshot, 'return_exchange', :reference_id, :notes, :created_by
                )
            """),
            {
                "variant_id": replacement_variant_id,
                "batch_id": b["batch_id"],
                "quantity_delta": -take,
                "unit_cost_snapshot": b["unit_cost"],
                "reference_id": return_id,
                "notes": f"Exchange dispatch for Order {ret['order_number']} ({variant['sku']})",
                "created_by": actor_id,
            },
        )
        remaining -= take

    summary_note = (
        f"Exchanged for {variant['product_name']} "
        f"({variant['variant_name']} • {variant['sku']}) × {replacement_quantity}"
    )
    if exchange_notes and exchange_notes.strip():
        summary_note = f"{summary_note} - {exchange_notes.strip()}"

    await db.execute(
        text("""
            UPDATE return_requests
            SET status = 'completed',
                resolution_notes = CASE
                    WHEN resolution_notes IS NULL OR resolution_notes = '' THEN :summary_note
                    ELSE resolution_notes || ' | ' || :summary_note
                END,
                reviewed_by = COALESCE(reviewed_by, :actor_id),
                reviewed_at = COALESCE(reviewed_at, NOW()),
                updated_at = NOW()
            WHERE return_id = :return_id
        """),
        {
            "return_id": return_id,
            "summary_note": summary_note,
            "actor_id": actor_id,
        },
    )

    await create_customer_notification(
        db,
        user_id=ret.get("created_by"),
        customer_email=ret.get("customer_email"),
        category="return",
        title=f"Exchange Dispatched - Order {ret['order_number']}",
        message=(
            f"Your replacement item ({variant['product_name']} - "
            f"{variant['variant_name']}) is ready/dispatched."
        ),
        link_path="/returns",
        order_number=ret["order_number"],
    )

    await db.commit()

    notify_return_decision(
        customer_email=ret.get("customer_email"),
        customer_phone=ret.get("customer_phone"),
        order_number=ret["order_number"],
        status="completed",
        rejection_reason=summary_note,
    )

    detail = await get_return_detail(db, return_id)
    assert detail is not None
    return detail