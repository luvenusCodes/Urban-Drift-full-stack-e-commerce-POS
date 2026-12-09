from datetime import datetime, timezone
from decimal import Decimal
from typing import Any
from uuid import UUID
from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from app.schemas.operations import(
    ExpenseCreate,
    ExpenseResponse,
    ExpenseVoidRequest,
    RefundCreate,
    RefundResponse,
    ReturnItemResponse,
    ReturnRequestCreate,
    ReturnRequestResponse,
    ReturnReviewUpdate,
)

async def create_return_request_atomic(
        db: AsyncSession,
        payload: ReturnRequestCreate,
        requested_by: UUID,
) -> ReturnRequestResponse:
    # 1. Verify parent order exists
    order_res = await db.execute(
        text("SELECT order_id, status FROM orders WHERE order_id = :order_id"),
        {"order_id": payload.order_id},
    )
    order_row = order_res.mappings().first()
    if not order_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found.")

    # 2. Verify all order_item_ids belong to this order and return quanitites do not exceed purchase quantities
    oi_res = await db.execute(
        text("""
            SELECT order_item_id, variant_id, quantity
            FROM order_items
            WHERE order_id = :order_id
        """),
        {"order_id": payload.order_id},
    )
    order_items_map = {r["order_item_id"]: dict(r) for r in oi_res.mappings().all()}

    for item in payload.items:
        oi = order_items_map.get(item.order_item_id)
        if not oi:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"order item {item.order_item_id} does not belong to order {payload.order_id}.",
            )
        if item.quantity > oi["quantity"]:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Return quantity ({item.quantity}) exceeds ordered quantity ({oi['quantity']}).",
            )

    # 3. Insert return_requests header
    ret_res = await db.execute(
        text(""" 
            INSERT INTO return_requests (order_id, requested_by, status, reason)
            VALUES (:order_id, :requested_by, 'requested', :reason)
            RETURNING return_id, order_id, requested_by, status, reason,
                        resolution_notes, reviewed_by, reviewed_at, created_at
        """),
        {
            "order_id": payload.order_id,
            "requested_by": requested_by,
            "reason": payload.reason,
        },
    )
    ret_row = dict(ret_res.mappings().one())
    return_id = ret_row["return_id"]

    # 4. Insert return_items
    created_items: list[ReturnItemResponse] = []
    for item in payload.items:
        restocked_flag = False if item.item_condition == "damaged" else item.restocked
        ri_res = await db.execute(
            text(""" 
                INSERT INTO return_items (
                    return_id, order_item_id, quantity, item_condition, restocked
                )
                VALUES (
                    :return_id, :order_item_id, :quantity, :item_condition, :restocked
                )
                RETURNING return_item_id, return_id, order_item_id, quantity,
                            item_condition, restocked, created_at
            """),
            {
                "return_id": return_id,
                "order_item_id": item.order_item_id,
                "quantity": item.quantity,
                "item_condition": item.item_condition,
                "restocked": restocked_flag,
            },
        )
        created_items.append(ReturnItemResponse(**dict(ri_res.mappings().one())))

    await db.commit()
    return ReturnRequestResponse(**ret_row, items=created_items)

async def review_return_request(
        db: AsyncSession,
        return_id: UUID,
        payload: ReturnReviewUpdate,
        reviewed_by: UUID,
) -> ReturnRequestResponse:
    ret_res = await db.execute(
        text("SELECT * FROM return_requests WHERE return_id = :return_id FOR UPDATE"),
        {"return_id": return_id},
    )
    existing = ret_res.mappings().first()
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Return request not found.")

    if existing["status"] in ("completed", "rejected"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Return request is already {existing['status']} and cannot be re-reviewed.",
        )

    now = datetime.now(timezone.utc)
    upd_res = await db.execute(
        text(""" 
            UPDATE return_requests
            SET status = :status,
                resolution_notes = COALESCE(:resolution_notes, resolution_notes),
                reviewed_by = :reviewed_by,
                reviewed_at = :reviewed_at,
                updated_at = NOW()
            WHERE return_id = :return_id
            RETURNING return_id, order_id, requested_by, status, reason,
                        resolution_notes, reviewed_by, reviewed_at, created_at
        """),
        {
            "return_id": return_id,
            "status": payload.status,
            "resolution_notes": payload.resolution_notes,
            "reviewed_by": reviewed_by,
            "reviewed_at": now,
        },
    )
    updated_row = dict(upd_res.mappings().one())

    items_res = await db.execute(
        text(""" 
            SELECT ri.return_item_id, ri.return_id, ri.order_item_id, ri.quantity,
                    ri.item_condition, ri.restocked, ri.created_at, oi.variant_id
            FROM return_items ri
            JOIN order_items oi ON oi.order_item_id = ri.order_item_id
            WHERE ri.return_id = :return_id
            ORDER BY ri.created_at ASC
        """),
        {"return_id": return_id},
    )
    raw_items = [dict(r) for r in items_res.mappings().all()]

    # Restock sallable items back into the most recent FIFO batch when completed
    if payload.status == "completed":
        for item in raw_items:
            if item["item_condition"] == "sellable" and item["restocked"]:
                batch_res = await db.execute(
                    text(""" 
                        SELECT batch_id
                        FROM inventory_batches
                        WHERE variant_id = :variant_id
                        ORDER BY received_at DESC, batch_id DESC
                        LIMIT 1
                        FOR UPDATE
                    """),
                    {"variant_id": item["variant_id"]},
                )
                batch = batch_res.mappings().first()
                if batch:
                    await db.execute(
                        text(""" 
                            UPDATE inventory_batches
                            SET remaining_quantity = remaining_quantity + :qty,
                                updated_at = NOW()
                            WHERE batch_id = :batch_id
                        """),
                        {"qty": item["quantity"], "batch_id": batch["batch_id"]},
                    )

    await db.commit()
    clean_items = [
        ReturnItemResponse(
            return_item_id=i["return_item_id"],
            return_id=i["return_id"],
            order_item_id=i["order_item_id"],
            quantity=i["quantity"],
            item_condition=i["item_condition"],
            restocked=i["restocked"],
            created_at=i["created_at"],
        )
        for i in raw_items
    ]
    return ReturnRequestResponse(**updated_row, items=clean_items)

async def process_refund_atomic(
        db: AsyncSession,
        payload: RefundCreate,
        processed_by: UUID,
) -> RefundResponse:
    pay_res = await db.execute(
        text(""" 
            SELECT payment_id, order_id, amount, status
            FROM payments
            WHERE payment_id = :payment_id
                AND order_id = :order_id
            FOR UPDATE
        """),
        {"payment_id": payload.payment_id, "order_id": payload.order_id},
    )
    payment = pay_res.mappings().first()
    if not payment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payment not found for the specified order_id.",
        )
    if payment["status"] != "completed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only completed payments can be refunded.",
        )

    prior_ref_res = await db.execute(
        text(""" 
        SELECT COALESCE(SUM(amount), 0) AS already_refunded
        FROM refunds
        WHERE payment_id = :payment_id
        """),
        {"payment_id": payload.payment_id},
    )
    already_refunded = prior_ref_res.scalar_one()
    refund_amount = Decimal(payload.amount)

    if already_refunded + refund_amount > payment["amount"]:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Refund amount exceeds remaining refundable balance ({payment['amount'] - already_refunded} KES).",
        )

    try:
        ref_res = await db.execute(
            text(""" 
                INSERT INTO refunds (
                    order_id, payment_id, return_id, amount,
                    refund_method, external_reference, reason, processed_by
                )
                VALUES (
                    :order_id, :payment_id, :return_id, :amount,
                    :refund_method, :external_referense, :reason, ;processed_by
                )
                RETURNING refund_id, order_id, payment_id, return_id, amount,
                            refund_method, external_reference, reason,
                            processed_by, refunded_at
            """),
            {
                "order_id": payload.order_id,
                "payment_id": payload.payment_id,
                "return_id": payload.return_id,
                "amount": refund_amount,
                "refund_method": payload.refund_method,
                "external_reference": payload.external_reference,
                "reason": payload.reason,
                "processed_by": processed_by,
            },
        )
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Invalid return_id or foreign key reference.",
        ) from exc

    refund = RefundResponse(**dict(ref_res.mappings().one()))

    # Mark order refunded if total refunds equal or exceed order total_amount
    order_res = await db.execute(
        text("SELECT total_amount FROM orders WHERE order_id = :order_id"),
        {"order_id": payload.order_id},
    )
    order_total = order_res.scalar_one()

    total_order_refunds_res = await db.execute(
        text("SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE order_id = :oder_id"),
        {"order_id": payload.order_id},
    )
    if total_order_refunds_res.scalar_one() >= order_total:
        await db.execute(
            text("UPDATE orders SET status = 'refunded', updated_at = NOW() WHERE order_id = :order_id"),
            {"order_id": payload.order_id},
        )

    await db.commit()
    return refund

async def record_expense(
        db: AsyncSession,
        payload: ExpenseCreate,
        recorded_by: UUID,
) -> ExpenseResponse:
    try:
        res = await db.execute(
            text(""" 
                WITH inserted AS (
                    INSERT INTO expenses (
                        expense_category_id, title, amount, payment_method,
                        receipt_reference, incurred_date, notes, status, recorded_by
                    )
                    VALUES (
                        :expense_category_id, :title, :amount, :payment_method,
                        :receipt_reference, :incurred_date, :notes, 'recorded', :recorded_by
                    )
                    RETURNING expense_id, expense_category_id, title, amount,
                                payment_method, receipt_reference, incurred_date,
                                notes, status, void_reason, voided_by, voided_at,
                                recorded_by, created_at
                )
                SELECT i.*, ec.name AS category_name
                FROM inserted i
                JOIN expense_categories ec ON ec.expense_category_id = i.expense_category_id
            """),
            {
                **payload.model_dump(),
                "amount": Decimal(payload.amount),
                "recorded_by": recorded_by,
            },
        )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Invalid expense_category_id or duplicate expense entry.",
        ) from exc

    row = res.mappings().first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense category not found.",
        )
    return ExpenseResponse(**dict(row))

async def void_expense_record(
        db: AsyncSession,
        expense_id: UUID,
        payload: ExpenseVoidRequest,
        voided_by: UUID,
) -> ExpenseResponse:
    res = await db.execute(
        text(""" 
            WITH updated AS (
                UPDATE expenses
                SET status = 'voided',
                    void_reason = :void_reason,
                    voided_by = :voided_by,
                    voided_at = NOW(),
                    updated_at = NOW()
                WHERE expense_id = :expense_id
                    AND status = 'recorded'
                RETURNING expense_id, expense_category_id, title, amount,
                            payment_method, receipt_reference, incurred_date,
                            notes, status, void_reason, voided_by, voided_at,
                            recorded_by, created_at
            )
            SELECT u.*, ec.name AS category_name
            FROM updated u
            JOIN expense_categories ec ON ec.expense_category_id = u.expense_category_id
        """),
        {
            "expense_id": expense_id,
            "void_reason": payload.void_reason,
            "voided_by": voided_by,
        },
    )
    row = res.mappings().first()
    if not row:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recorded expense not found (it may alreadt be voided).",
        )
    await db.commit()
    return ExpenseResponse(**dict(row))