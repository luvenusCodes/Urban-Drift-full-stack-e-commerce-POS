import asyncio
from datetime import datetime, timezone
from decimal import Decimal, ROUND_FLOOR
import logging
import re
import secrets
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.schemas.orders import (
    DeliveryResponse,
    DeliveryUpdate,
    OrderCreate,
    OrderItemResponse,
    OrderPromotionResponse,
    OrderResponse,
    PaymentRecordCreate,
    PaymentResponse,
)
from app.services.notifications import (
    create_customer_notification,
    notify_mpesa_receipt,
    notify_order_created,
    notify_order_status_update,
)

logger = logging.getLogger(__name__)

MPESA_RECEIPT_REGEX = re.compile(r"^[A-Z0-9]{10}$")


def _generate_order_number() -> str:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
    suffix = secrets.token_hex(3).upper()
    return f"UD-{stamp}-{suffix}"


async def _verify_mpesa_till_receipt(
    db: AsyncSession,
    receipt_code: str,
    expected_amount: Decimal,
) -> None:
    """
    System-level anti-fraud verification for M-Pesa Till transaction codes:
    1. Validates strict 10-character Safaricom receipt structure.
    2. Checks local C2B Till confirmation logs (if configured).
    3. Queries Safaricom Daraja Transaction Status API when initiator credentials are set.
    """
    if not MPESA_RECEIPT_REGEX.fullmatch(receipt_code):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid M-Pesa transaction code format. Enter the exact 10-character Safaricom code (e.g., SL89K2M1P0).",
        )

    c2b_table_res = await db.execute(
        text("SELECT to_regclass('public.mpesa_c2b_transactions')")
    )
    if c2b_table_res.scalar_one() is not None:
        c2b_res = await db.execute(
            text("""
                SELECT trans_id, trans_amount
                FROM mpesa_c2b_transactions
                WHERE UPPER(TRIM(trans_id)) = :code
                LIMIT 1
            """),
            {"code": receipt_code},
        )
        c2b_row = c2b_res.mappings().first()
        if not c2b_row:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"M-Pesa Till transaction code '{receipt_code}' has not been received by the business Till.",
            )
        if Decimal(str(c2b_row["trans_amount"])) < expected_amount:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"M-Pesa Till amount (KES {c2b_row['trans_amount']}) is less than "
                    f"the order total (KES {expected_amount})."
                ),
            )
        return

    initiator = (settings.MPESA_INITIATOR_NAME or "").strip()
    sec_cred = (settings.MPESA_SECURITY_CREDENTIAL or "").strip()
    result_url = (settings.MPESA_RESULT_URL or settings.MPESA_CALLBACK_URL or "").strip()
    timeout_url = (
        settings.MPESA_QUEUE_TIMEOUT_URL or settings.MPESA_CALLBACK_URL or ""
    ).strip()

    if (
        initiator
        and sec_cred
        and result_url
        and settings.MPESA_CONSUMER_KEY
        and settings.MPESA_CONSUMER_SECRET
    ):
        await db.execute(
            text("""
                CREATE TABLE IF NOT EXISTS mpesa_tx_status_checks (
                    conversation_id VARCHAR(120) PRIMARY KEY,
                    receipt_code VARCHAR(32) NOT NULL,
                    status VARCHAR(30) NOT NULL DEFAULT 'pending',
                    result_code INT,
                    result_desc TEXT,
                    amount NUMERIC(12, 2),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
            """)
        )

        async with httpx.AsyncClient(timeout=15.0) as client:
            oauth_url = f"{settings.mpesa_base_url}/oauth/v1/generate?grant_type=client_credentials"
            oauth_resp = await client.get(
                oauth_url,
                auth=(settings.MPESA_CONSUMER_KEY, settings.MPESA_CONSUMER_SECRET),
            )
            if oauth_resp.status_code != 200:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="Unable to authenticate with Safaricom Daraja to verify M-Pesa Till code.",
                )
            token = oauth_resp.json()["access_token"]

            query_url = f"{settings.mpesa_base_url}/mpesa/transactionstatus/v1/query"
            query_payload = {
                "Initiator": initiator,
                "SecurityCredential": sec_cred,
                "CommandID": "TransactionStatusQuery",
                "TransactionID": receipt_code,
                "PartyA": settings.MPESA_SHORTCODE,
                "IdentifierType": "4",
                "ResultURL": result_url,
                "QueueTimeOutURL": timeout_url,
                "Remarks": f"Verify {receipt_code}",
                "Occasion": "POS",
            }
            q_resp = await client.post(
                query_url,
                json=query_payload,
                headers={"Authorization": f"Bearer {token}"},
            )
            if q_resp.status_code != 200:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Safaricom could not verify M-Pesa Till code '{receipt_code}'.",
                )

            q_data = q_resp.json()
            if str(q_data.get("ResponseCode")) != "0":
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=q_data.get(
                        "ResponseDescription",
                        f"M-Pesa Till code '{receipt_code}' could not be verified.",
                    ),
                )

            conv_id = q_data.get("ConversationID") or q_data.get(
                "OriginatorConversationID"
            )
            if conv_id:
                await db.execute(
                    text("""
                        INSERT INTO mpesa_tx_status_checks (conversation_id, receipt_code, status)
                        VALUES (:cid, :code, 'pending')
                        ON CONFLICT (conversation_id) DO NOTHING
                    """),
                    {"cid": conv_id, "code": receipt_code},
                )
                await db.flush()

                for _ in range(6):
                    await asyncio.sleep(1.5)
                    chk_res = await db.execute(
                        text("""
                            SELECT status, result_code, result_desc, amount
                            FROM mpesa_tx_status_checks
                            WHERE conversation_id = :cid
                        """),
                        {"cid": conv_id},
                    )
                    chk = chk_res.mappings().first()
                    if chk and chk["status"] != "pending":
                        if chk["status"] != "completed" or int(chk["result_code"] or -1) != 0:
                            raise HTTPException(
                                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                                detail=chk["result_desc"]
                                or f"M-Pesa code '{receipt_code}' is invalid or failed.",
                            )
                        if chk["amount"] is not None and Decimal(str(chk["amount"])) < expected_amount:
                            raise HTTPException(
                                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                                detail=(
                                    f"Verified M-Pesa amount (KES {chk['amount']}) is less than "
                                    f"the required total (KES {expected_amount})."
                                ),
                            )
                        return


async def deduct_inventory_for_order(db: AsyncSession, order_id: UUID) -> None:
    """Deducts FIFO inventory batches for all items in an order once it is paid."""
    items_res = await db.execute(
        text("""
            SELECT variant_id, COALESCE(SUM(quantity), 0) AS needed_qty
            FROM order_items
            WHERE order_id = :order_id
            GROUP BY variant_id
        """),
        {"order_id": order_id},
    )
    qty_by_variant = {
        row["variant_id"]: int(row["needed_qty"]) for row in items_res.mappings().all()
    }
    if not qty_by_variant:
        return

    variant_ids = list(qty_by_variant.keys())
    batch_res = await db.execute(
        text("""
            SELECT batch_id, variant_id, remaining_quantity, received_at
            FROM inventory_batches
            WHERE variant_id = ANY(:variant_ids)
              AND remaining_quantity > 0
            ORDER BY received_at ASC, batch_id ASC
            FOR UPDATE
        """),
        {"variant_ids": variant_ids},
    )
    batches_by_variant: dict[UUID, list[dict[str, Any]]] = {}
    for b in batch_res.mappings().all():
        batches_by_variant.setdefault(b["variant_id"], []).append(dict(b))

    for vid, needed_qty in qty_by_variant.items():
        batches = batches_by_variant.get(vid, [])
        remaining_to_allocate = needed_qty
        for batch in batches:
            if remaining_to_allocate == 0:
                break
            take = min(int(batch["remaining_quantity"]), remaining_to_allocate)
            await db.execute(
                text("""
                    UPDATE inventory_batches
                    SET remaining_quantity = remaining_quantity - :take,
                        updated_at = NOW()
                    WHERE batch_id = :batch_id
                """),
                {"take": take, "batch_id": batch["batch_id"]},
            )
            remaining_to_allocate -= take


async def create_order_atomic(
    db: AsyncSession,
    payload: OrderCreate,
    created_by: UUID | None,
) -> OrderResponse:
    qty_by_variant: dict[UUID, int] = {}
    for item in payload.items:
        qty_by_variant[item.variant_id] = (
            qty_by_variant.get(item.variant_id, 0) + item.quantity
        )

    variant_ids = list(qty_by_variant.keys())

    var_res = await db.execute(
        text("""
            SELECT pv.variant_id, pv.sku, pv.variant_name, pv.is_active,
                   p.name AS product_name, p.status AS product_status,
                   TRUNC(COALESCE(pv.price_override, p.base_price))::numeric AS unit_price
            FROM product_variants pv
            JOIN products p ON p.product_id = pv.product_id
            WHERE pv.variant_id = ANY(:variant_ids)
              AND pv.deleted_at IS NULL
              AND p.deleted_at IS NULL
        """),
        {"variant_ids": variant_ids},
    )
    variants_map = {row["variant_id"]: dict(row) for row in var_res.mappings().all()}

    if len(variants_map) != len(variant_ids):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or more product variants do not exist.",
        )

    for vid, v in variants_map.items():
        if not v["is_active"] or v["product_status"] != "active":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Variant {v['sku']} is not currently active for sale.",
            )

    stock_res = await db.execute(
        text("""
            SELECT variant_id, COALESCE(SUM(remaining_quantity), 0) AS total_avail
            FROM inventory_batches
            WHERE variant_id = ANY(:variant_ids)
              AND remaining_quantity > 0
            GROUP BY variant_id
        """),
        {"variant_ids": variant_ids},
    )
    avail_by_variant = {
        row["variant_id"]: int(row["total_avail"]) for row in stock_res.mappings().all()
    }

    for vid, needed_qty in qty_by_variant.items():
        total_avail = avail_by_variant.get(vid, 0)
        if total_avail < needed_qty:
            sku = variants_map[vid]["sku"]
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Insufficient stock for SKU {sku}: requested {needed_qty}, available {total_avail}.",
            )

    subtotal = Decimal(0)
    line_records: list[dict[str, Any]] = []
    for vid, qty in qty_by_variant.items():
        v = variants_map[vid]
        unit_price = Decimal(v["unit_price"])
        line_total = unit_price * qty
        subtotal += line_total
        line_records.append(
            {
                "variant_id": vid,
                "product_name_snapshot": v["product_name"],
                "variant_name_snapshot": v["variant_name"],
                "sku_snapshot": v["sku"],
                "quantity": qty,
                "unit_price_snapshot": unit_price,
                "line_total": line_total,
            }
        )

    effective_customer_email = (payload.customer_email or "").strip() or None
    if (
        not effective_customer_email
        and created_by is not None
        and payload.channel != "in_store"
    ):
        user_email_res = await db.execute(
            text("SELECT email FROM users WHERE user_id = :uid LIMIT 1"),
            {"uid": created_by},
        )
        effective_customer_email = user_email_res.scalar_one_or_none()

    promo_row: dict[str, Any] | None = None
    promo_discount = Decimal(0)

    if payload.promo_code:
        promo_res = await db.execute(
            text("""
                SELECT promotion_id, code, discount_type, discount_value,
                       min_order_amount, max_uses_total, max_uses_per_user,
                       current_uses, starts_at, expires_at, is_active,
                       (NOW() < starts_at) AS not_started,
                       (expires_at IS NOT NULL AND NOW() >= expires_at) AS expired
                FROM promotions
                WHERE code = :code
                FOR UPDATE
            """),
            {"code": payload.promo_code},
        )
        found = promo_res.mappings().first()
        if not found:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Invalid promotion code '{payload.promo_code}'.",
            )
        promo_row = dict(found)

        if not promo_row["is_active"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="Promotion is inactive."
            )
        if promo_row["not_started"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Promotion has not started yet.",
            )
        if promo_row["expired"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="Promotion has expired."
            )
        if (
            promo_row["max_uses_total"] is not None
            and promo_row["current_uses"] >= promo_row["max_uses_total"]
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Promotion usage limit reached.",
            )
        if subtotal < promo_row["min_order_amount"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Minimum order amount of KES {promo_row['min_order_amount']} required for {promo_row['code']}.",
            )

        if promo_row["max_uses_per_user"] is not None:
            if not effective_customer_email and not payload.customer_phone:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="customer_email or customer_phone is required to redeem this per-user promotion.",
                )
            user_uses_res = await db.execute(
                text("""
                    SELECT COUNT(*)
                    FROM order_promotions op
                    JOIN orders o ON o.order_id = op.order_id
                    WHERE op.promotion_id = :promotion_id
                      AND o.status <> 'cancelled'
                      AND (
                          (:email IS NOT NULL AND LOWER(o.customer_email) = LOWER(:email))
                          OR (:phone IS NOT NULL AND o.customer_phone = :phone)
                      )
                """),
                {
                    "promotion_id": promo_row["promotion_id"],
                    "email": effective_customer_email,
                    "phone": payload.customer_phone,
                },
            )
            if user_uses_res.scalar_one() >= promo_row["max_uses_per_user"]:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Customer has reached the per-user redemption limit for this promotion.",
                )

        if promo_row["discount_type"] == "percentage":
            raw_disc = (subtotal * promo_row["discount_value"]) / Decimal("100")
            promo_discount = raw_disc.to_integral_value(rounding=ROUND_FLOOR)
        else:
            promo_discount = min(promo_row["discount_value"], subtotal)

        if promo_discount <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Calculated promotion discount is zero for this order subtotal.",
            )

    manual_discount = (
        Decimal(0) if promo_row is not None else Decimal(payload.discount_amount)
    )
    discount = manual_discount + promo_discount
    delivery_fee = Decimal(payload.delivery_fee)
    total_amount = (subtotal - discount) + delivery_fee
    if total_amount < 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Total discount cannot exceed subtotal_amount + delivery_fee.",
        )

    order_number = _generate_order_number()
    order_res = await db.execute(
        text("""
            INSERT INTO orders (
                order_number, channel, customer_name, customer_email, customer_phone,
                delivery_town_or_county, delivery_notes, status,
                subtotal_amount, discount_amount, delivery_fee, total_amount,
                notes, created_by
            )
            VALUES (
                :order_number, :channel, :customer_name, :customer_email, :customer_phone,
                :delivery_town_or_county, :delivery_notes, 'pending_payment',
                :subtotal_amount, :discount_amount, :delivery_fee, :total_amount,
                :notes, :created_by
            )
            RETURNING order_id, order_number, channel, customer_name, customer_email,
                      customer_phone, delivery_town_or_county, delivery_notes, status,
                      subtotal_amount, discount_amount, delivery_fee, total_amount,
                      notes, created_by, placed_at
        """),
        {
            "order_number": order_number,
            "channel": payload.channel,
            "customer_name": payload.customer_name,
            "customer_email": effective_customer_email,
            "customer_phone": payload.customer_phone,
            "delivery_town_or_county": payload.delivery_town_or_county,
            "delivery_notes": payload.delivery_notes,
            "subtotal_amount": subtotal,
            "discount_amount": discount,
            "delivery_fee": delivery_fee,
            "total_amount": total_amount,
            "notes": payload.notes,
            "created_by": created_by,
        },
    )
    order_row = dict(order_res.mappings().one())
    order_id = order_row["order_id"]

    applied_promotion: OrderPromotionResponse | None = None
    if promo_row is not None:
        op_res = await db.execute(
            text("""
                INSERT INTO order_promotions (
                    order_id, promotion_id, code_snapshot, discount_applied
                )
                VALUES (
                    :order_id, :promotion_id, :code_snapshot, :discount_applied
                )
                RETURNING order_promotion_id, promotion_id, code_snapshot,
                          discount_applied, applied_at
            """),
            {
                "order_id": order_id,
                "promotion_id": promo_row["promotion_id"],
                "code_snapshot": promo_row["code"],
                "discount_applied": promo_discount,
            },
        )
        applied_promotion = OrderPromotionResponse(**dict(op_res.mappings().one()))

        await db.execute(
            text("""
                UPDATE promotions
                SET current_uses = current_uses + 1,
                    updated_at = NOW()
                WHERE promotion_id = :promotion_id
            """),
            {"promotion_id": promo_row["promotion_id"]},
        )

    created_items: list[OrderItemResponse] = []
    for line in line_records:
        item_res = await db.execute(
            text("""
                INSERT INTO order_items (
                    order_id, variant_id, product_name_snapshot, variant_name_snapshot,
                    sku_snapshot, quantity, unit_price_snapshot, line_total
                )
                VALUES (
                    :order_id, :variant_id, :product_name_snapshot, :variant_name_snapshot,
                    :sku_snapshot, :quantity, :unit_price_snapshot, :line_total
                )
                RETURNING order_item_id, variant_id, product_name_snapshot,
                          variant_name_snapshot, sku_snapshot, quantity,
                          unit_price_snapshot, line_total
            """),
            {"order_id": order_id, **line},
        )
        created_items.append(OrderItemResponse(**dict(item_res.mappings().one())))

    del_status = (
        "arranged" if payload.handoff_method == "shop_pickup" else "pending_outreach"
    )
    del_res = await db.execute(
        text("""
            INSERT INTO deliveries (
                order_id, status, handoff_method, agreed_fee, managed_by
            )
            VALUES (
                :order_id, :status, :handoff_method, :agreed_fee, :managed_by
            )
            RETURNING delivery_id, order_id, status, handoff_method,
                      courier_or_rider_details, agreed_fee, outreach_notes,
                      managed_by, dispatched_at, delivered_at
        """),
        {
            "order_id": order_id,
            "status": del_status,
            "handoff_method": payload.handoff_method,
            "agreed_fee": delivery_fee,
            "managed_by": created_by,
        },
    )
    delivery = DeliveryResponse(**dict(del_res.mappings().one()))

    if total_amount == Decimal(0):
        await db.execute(
            text(
                "UPDATE orders SET status = 'paid', updated_at = NOW() WHERE order_id = :order_id"
            ),
            {"order_id": order_id},
        )
        order_row["status"] = "paid"
        await deduct_inventory_for_order(db, order_id)

    await create_customer_notification(
        db,
        user_id=created_by,
        customer_email=effective_customer_email,
        category="order",
        title=f"Order {order_number} Placed",
        message=f"Your order {order_number} (KES {int(round(float(total_amount))):,}) was placed successfully.",
        link_path="/orders",
        order_number=order_number,
    )

    await db.commit()

    if effective_customer_email or payload.customer_phone:
        notify_order_created(
            customer_email=effective_customer_email or "",
            customer_phone=payload.customer_phone,
            customer_name=payload.customer_name,
            order_number=order_number,
            total_amount=total_amount,
            subtotal_amount=subtotal,
            discount_amount=discount,
            delivery_fee=delivery_fee,
            handoff_method=payload.handoff_method,
            delivery_address=payload.delivery_town_or_county,
            items=[item.model_dump() for item in created_items],
        )

    return OrderResponse(
        **order_row,
        items=created_items,
        payments=[],
        delivery=delivery,
        applied_promotion=applied_promotion,
    )


async def get_order_detail(db: AsyncSession, order_id: UUID) -> OrderResponse | None:
    order_res = await db.execute(
        text("""
            SELECT order_id, order_number, channel, customer_name, customer_email,
                   customer_phone, delivery_town_or_county, delivery_notes, status,
                   subtotal_amount, discount_amount, delivery_fee, total_amount,
                   notes, created_by, placed_at
            FROM orders
            WHERE order_id = :order_id
        """),
        {"order_id": order_id},
    )
    order_row = order_res.mappings().first()
    if not order_row:
        return None

    items_res = await db.execute(
        text("""
            SELECT order_item_id, variant_id, product_name_snapshot,
                   variant_name_snapshot, sku_snapshot, quantity,
                   unit_price_snapshot, line_total
            FROM order_items
            WHERE order_id = :order_id
            ORDER BY order_item_id ASC
        """),
        {"order_id": order_id},
    )
    items = [OrderItemResponse(**dict(r)) for r in items_res.mappings().all()]

    pay_res = await db.execute(
        text("""
            SELECT payment_id, order_id, payment_method, amount, status,
                   external_reference, recorded_by, paid_at, created_at
            FROM payments
            WHERE order_id = :order_id
            ORDER BY created_at ASC
        """),
        {"order_id": order_id},
    )
    payments = [PaymentResponse(**dict(r)) for r in pay_res.mappings().all()]

    del_res = await db.execute(
        text("""
            SELECT delivery_id, order_id, status, handoff_method,
                   courier_or_rider_details, agreed_fee, outreach_notes,
                   managed_by, dispatched_at, delivered_at
            FROM deliveries
            WHERE order_id = :order_id
        """),
        {"order_id": order_id},
    )
    del_row = del_res.mappings().first()
    delivery = DeliveryResponse(**dict(del_row)) if del_row else None

    promo_res = await db.execute(
        text("""
            SELECT order_promotion_id, promotion_id, code_snapshot,
                   discount_applied, applied_at
            FROM order_promotions
            WHERE order_id = :order_id
            ORDER BY applied_at ASC
            LIMIT 1
        """),
        {"order_id": order_id},
    )
    promo_row = promo_res.mappings().first()
    applied_promotion = (
        OrderPromotionResponse(**dict(promo_row)) if promo_row else None
    )

    return OrderResponse(
        **dict(order_row),
        items=items,
        payments=payments,
        delivery=delivery,
        applied_promotion=applied_promotion,
    )


async def record_order_payment(
    db: AsyncSession,
    order_id: UUID,
    payload: PaymentRecordCreate,
    recorded_by: UUID,
) -> PaymentResponse:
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
    order_row = order_res.mappings().first()
    if not order_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Order not found."
        )

    cleaned_ref = (payload.external_reference or "").strip().upper() or None

    if payload.payment_method == "mpesa_till":
        if not cleaned_ref:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="M-Pesa Till transaction code is compulsory.",
            )

        await _verify_mpesa_till_receipt(
            db,
            receipt_code=cleaned_ref,
            expected_amount=Decimal(payload.amount),
        )

        dup_res = await db.execute(
            text("""
                SELECT p.payment_id, o.order_number
                FROM payments p
                JOIN orders o ON o.order_id = p.order_id
                WHERE UPPER(TRIM(p.external_reference)) = :ref
                  AND p.status IN ('completed', 'pending')
                LIMIT 1
            """),
            {"ref": cleaned_ref},
        )
        dup = dup_res.mappings().first()
        if dup:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Duplicate M-Pesa code '{cleaned_ref}' — already used on order {dup['order_number']}.",
            )

    paid_at = datetime.now(timezone.utc) if payload.status == "completed" else None
    pay_res = await db.execute(
        text("""
            INSERT INTO payments (
                order_id, payment_method, amount, status,
                external_reference, recorded_by, paid_at
            )
            VALUES (
                :order_id, :payment_method, :amount, :status,
                :external_reference, :recorded_by, :paid_at
            )
            RETURNING payment_id, order_id, payment_method, amount, status,
                      external_reference, recorded_by, paid_at, created_at
        """),
        {
            "order_id": order_id,
            "payment_method": payload.payment_method,
            "amount": Decimal(payload.amount),
            "status": payload.status,
            "external_reference": cleaned_ref,
            "recorded_by": recorded_by,
            "paid_at": paid_at,
        },
    )
    payment = PaymentResponse(**dict(pay_res.mappings().one()))

    order_became_paid = False
    total_paid = Decimal(0)

    if payload.status == "completed" and order_row["status"] == "pending_payment":
        sum_res = await db.execute(
            text("""
                SELECT COALESCE(SUM(amount), 0) AS total_paid
                FROM payments
                WHERE order_id = :order_id AND status = 'completed'
            """),
            {"order_id": order_id},
        )
        total_paid = sum_res.scalar_one()
        if total_paid >= order_row["total_amount"]:
            order_became_paid = True
            await db.execute(
                text(
                    "UPDATE orders SET status = 'paid', updated_at = NOW() WHERE order_id = :order_id"
                ),
                {"order_id": order_id},
            )
            await deduct_inventory_for_order(db, order_id)

            ref_label = cleaned_ref or payload.payment_method.upper()
            await create_customer_notification(
                db,
                user_id=order_row["created_by"],
                customer_email=order_row["customer_email"],
                category="payment",
                title=f"Payment Confirmed — Order {order_row['order_number']}",
                message=(
                    f"Payment of KES {int(round(float(total_paid))):,} for Order "
                    f"{order_row['order_number']} (Ref: {ref_label}) has been confirmed."
                ),
                link_path="/orders",
                order_number=order_row["order_number"],
            )

    await db.commit()

    if order_became_paid and (
        order_row["customer_email"] or order_row["customer_phone"]
    ):
        notify_mpesa_receipt(
            customer_email=order_row["customer_email"] or "",
            customer_phone=order_row["customer_phone"],
            order_number=order_row["order_number"],
            amount_paid=total_paid,
            mpesa_receipt=cleaned_ref or payload.payment_method.upper(),
        )

    return payment


async def update_order_delivery(
    db: AsyncSession,
    order_id: UUID,
    payload: DeliveryUpdate,
    managed_by: UUID,
) -> DeliveryResponse:
    del_res = await db.execute(
        text("SELECT * FROM deliveries WHERE order_id = :order_id FOR UPDATE"),
        {"order_id": order_id},
    )
    existing = del_res.mappings().first()
    if not existing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Delivery record not found."
        )

    order_res = await db.execute(
        text("""
            SELECT order_number, customer_email, customer_phone, created_by
            FROM orders
            WHERE order_id = :order_id
        """),
        {"order_id": order_id},
    )
    order_row = order_res.mappings().first()

    now = datetime.now(timezone.utc)
    dispatched_at = existing["dispatched_at"]
    delivered_at = existing["delivered_at"]

    if payload.status == "dispatched" and dispatched_at is None:
        dispatched_at = now
    if payload.status == "delivered":
        if dispatched_at is None:
            dispatched_at = now
        if delivered_at is None:
            delivered_at = now

    upd_res = await db.execute(
        text("""
            UPDATE deliveries
            SET status = :status,
                handoff_method = COALESCE(:handoff_method, handoff_method),
                courier_or_rider_details = COALESCE(:courier_or_rider_details, courier_or_rider_details),
                agreed_fee = COALESCE(:agreed_fee, agreed_fee),
                outreach_notes = COALESCE(:outreach_notes, outreach_notes),
                managed_by = :managed_by,
                dispatched_at = :dispatched_at,
                delivered_at = :delivered_at,
                updated_at = NOW()
            WHERE order_id = :order_id
            RETURNING delivery_id, order_id, status, handoff_method,
                      courier_or_rider_details, agreed_fee, outreach_notes,
                      managed_by, dispatched_at, delivered_at
        """),
        {
            "order_id": order_id,
            "status": payload.status,
            "handoff_method": payload.handoff_method,
            "courier_or_rider_details": payload.courier_or_rider_details,
            "agreed_fee": (
                Decimal(payload.agreed_fee)
                if payload.agreed_fee is not None
                else None
            ),
            "outreach_notes": payload.outreach_notes,
            "managed_by": managed_by,
            "dispatched_at": dispatched_at,
            "delivered_at": delivered_at,
        },
    )
    updated = DeliveryResponse(**dict(upd_res.mappings().one()))

    if payload.status == "dispatched":
        await db.execute(
            text(
                "UPDATE orders SET status = 'out_for_delivery', updated_at = NOW() WHERE order_id = :order_id"
            ),
            {"order_id": order_id},
        )
        if order_row:
            await create_customer_notification(
                db,
                user_id=order_row["created_by"],
                customer_email=order_row["customer_email"],
                category="order",
                title=f"Order {order_row['order_number']} Dispatched",
                message=f"Order {order_row['order_number']} has been handed to our rider and is out for delivery.",
                link_path="/orders",
                order_number=order_row["order_number"],
            )
    elif payload.status == "delivered":
        await db.execute(
            text(
                "UPDATE orders SET status = 'completed', updated_at = NOW() WHERE order_id = :order_id"
            ),
            {"order_id": order_id},
        )
        if order_row:
            await create_customer_notification(
                db,
                user_id=order_row["created_by"],
                customer_email=order_row["customer_email"],
                category="order",
                title=f"Order {order_row['order_number']} Delivered",
                message=f"Order {order_row['order_number']} has been delivered. Thanks for shopping with Urban Drift!",
                link_path="/orders",
                order_number=order_row["order_number"],
            )

    await db.commit()

    if order_row and payload.status in ("dispatched", "delivered"):
        notify_status = "shipped" if payload.status == "dispatched" else "delivered"
        if order_row["customer_email"] or order_row["customer_phone"]:
            notify_order_status_update(
                customer_email=order_row["customer_email"] or "",
                customer_phone=order_row["customer_phone"],
                order_number=order_row["order_number"],
                new_status=notify_status,
            )

    return updated