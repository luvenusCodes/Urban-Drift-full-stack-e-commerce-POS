import base64
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_FLOOR
import json
import logging
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.schemas.mpesa import (
    StkPushInitiateRequest,
    StkPushInitiateResponse,
    normalize_kenyan_msisdn,
)
from app.schemas.orders import OrderCreate, PaymentRecordCreate
from app.services.notifications import create_customer_notification, notify_mpesa_receipt
from app.services.order_service import (
    create_order_atomic,
    deduct_inventory_for_order,
    record_order_payment,
)

logger = logging.getLogger(__name__)

# In-memory OAuth token cache
_token_cache: dict[str, Any] = {
    "access_token": None,
    "expires_at": datetime.min.replace(tzinfo=timezone.utc),
}


async def ensure_mpesa_checkout_schema(db: AsyncSession) -> None:
    await db.execute(
        text("""
            CREATE TABLE IF NOT EXISTS mpesa_pending_checkouts (
                checkout_request_id VARCHAR(120) PRIMARY KEY,
                merchant_request_id VARCHAR(120),
                phone_number VARCHAR(20) NOT NULL,
                amount NUMERIC(12, 2) NOT NULL,
                status VARCHAR(30) NOT NULL DEFAULT 'pending',
                result_code INT,
                result_desc TEXT,
                mpesa_receipt_number VARCHAR(60),
                payload_json JSONB NOT NULL,
                created_by UUID,
                created_order_id UUID REFERENCES orders(order_id) ON DELETE SET NULL,
                created_order_number VARCHAR(60),
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
    )


def _generate_stk_password(timestamp: str) -> str:
    raw = f"{settings.MPESA_SHORTCODE}{settings.MPESA_PASSKEY}{timestamp}"
    return base64.b64encode(raw.encode("utf-8")).decode("utf-8")


async def get_daraja_access_token(client: httpx.AsyncClient) -> str:
    now = datetime.now(timezone.utc)
    if _token_cache["access_token"] and now < _token_cache["expires_at"]:
        return _token_cache["access_token"]

    if not settings.MPESA_CONSUMER_KEY or not settings.MPESA_CONSUMER_SECRET:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="M-Pesa Daraja credentials are not configured in environment variables.",
        )

    url = f"{settings.mpesa_base_url}/oauth/v1/generate?grant_type=client_credentials"
    resp = await client.get(
        url,
        auth=(settings.MPESA_CONSUMER_KEY, settings.MPESA_CONSUMER_SECRET),
    )
    if resp.status_code != 200:
        logger.error("Daraja OAuth failed (%s): %s", resp.status_code, resp.text)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to authenticate with Safaricom Daraja API.",
        )

    data = resp.json()
    access_token = data["access_token"]
    expires_in = int(data.get("expires_in", 3599))
    _token_cache["access_token"] = access_token
    _token_cache["expires_at"] = now + timedelta(seconds=max(expires_in - 60, 30))
    return access_token


async def _validate_checkout_quote_and_stock(
    db: AsyncSession, payload: OrderCreate
) -> int:
    """Validates variants, stock availability, and promo rules without creating an Order yet."""
    qty_by_variant: dict[UUID, int] = {}
    for item in payload.items:
        qty_by_variant[item.variant_id] = (
            qty_by_variant.get(item.variant_id, 0) + item.quantity
        )

    variant_ids = list(qty_by_variant.keys())
    var_res = await db.execute(
        text("""
            SELECT pv.variant_id, pv.sku, pv.is_active,
                   p.status AS product_status,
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

    subtotal = Decimal(0)
    for vid, needed_qty in qty_by_variant.items():
        avail = avail_by_variant.get(vid, 0)
        if avail < needed_qty:
            sku = variants_map[vid]["sku"]
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Insufficient stock for SKU {sku}: requested {needed_qty}, available {avail}.",
            )
        subtotal += Decimal(variants_map[vid]["unit_price"]) * needed_qty

    promo_discount = Decimal(0)
    if payload.promo_code:
        promo_res = await db.execute(
            text("""
                SELECT promotion_id, code, discount_type, discount_value,
                       min_order_amount, max_uses_total, max_uses_per_user,
                       current_uses, is_active,
                       (NOW() < starts_at) AS not_started,
                       (expires_at IS NOT NULL AND NOW() >= expires_at) AS expired
                FROM promotions
                WHERE code = :code
            """),
            {"code": payload.promo_code},
        )
        promo = promo_res.mappings().first()
        if not promo:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Invalid promotion code '{payload.promo_code}'.",
            )
        if not promo["is_active"] or promo["not_started"] or promo["expired"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Promotion code is inactive or expired.",
            )
        if (
            promo["max_uses_total"] is not None
            and promo["current_uses"] >= promo["max_uses_total"]
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Promotion usage limit reached.",
            )
        if subtotal < promo["min_order_amount"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Minimum order amount of KES {promo['min_order_amount']} required for {promo['code']}.",
            )
        if promo["discount_type"] == "percentage":
            raw_disc = (subtotal * promo["discount_value"]) / Decimal("100")
            promo_discount = raw_disc.to_integral_value(rounding=ROUND_FLOOR)
        else:
            promo_discount = min(promo["discount_value"], subtotal)

    manual_discount = Decimal(0) if payload.promo_code else Decimal(payload.discount_amount)
    discount = manual_discount + promo_discount
    delivery_fee = Decimal(payload.delivery_fee)
    total_amount = (subtotal - discount) + delivery_fee
    if total_amount <= 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Payable M-Pesa total must be greater than 0 KES.",
        )
    return int(total_amount)


async def initiate_checkout_stk_push(
    db: AsyncSession,
    payload: OrderCreate,
    mpesa_phone: str,
    created_by: UUID | None,
) -> dict[str, Any]:
    """
    Sends Daraja STK Push BEFORE creating any Order or Receipt.
    The Order ID and receipt are materialized only after ResultCode == 0.
    """
    await ensure_mpesa_checkout_schema(db)
    charge_amount = await _validate_checkout_quote_and_stock(db, payload)
    msisdn = normalize_kenyan_msisdn(mpesa_phone)

    # Prevent rapid duplicate STK prompts for the same phone within 30 seconds
    dup_res = await db.execute(
        text("""
            SELECT 1
            FROM mpesa_pending_checkouts
            WHERE phone_number = :phone
              AND status = 'pending'
              AND created_at > NOW() - INTERVAL '30 seconds'
            LIMIT 1
        """),
        {"phone": msisdn},
    )
    if dup_res.first():
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="An M-Pesa prompt was just sent to this number. Please check your phone or wait 30 seconds.",
        )

    eat_tz = timezone(timedelta(hours=3))
    timestamp = datetime.now(eat_tz).strftime("%Y%m%d%H%M%S")
    password = _generate_stk_password(timestamp)

    callback_url = settings.MPESA_CALLBACK_URL
    callback_secret = str(getattr(settings, "MPESA_CALLBACK_SECRET", "") or "").strip()
    if callback_secret:
        sep = "&" if "?" in callback_url else "?"
        callback_url = f"{callback_url}{sep}token={callback_secret}"

    stk_body = {
        "BusinessShortCode": settings.MPESA_SHORTCODE,
        "Password": password,
        "Timestamp": timestamp,
        "TransactionType": settings.MPESA_TRANSACTION_TYPE,
        "Amount": charge_amount,
        "PartyA": msisdn,
        "PartyB": settings.MPESA_SHORTCODE,
        "PhoneNumber": msisdn,
        "CallBackURL": callback_url,
        "AccountReference": "UrbanDrift",
        "TransactionDesc": "UrbanDrift Order"[:13],
    }

    async with httpx.AsyncClient(timeout=20.0) as client:
        token = await get_daraja_access_token(client)
        stk_url = f"{settings.mpesa_base_url}/mpesa/stkpush/v1/processrequest"
        stk_resp = await client.post(
            stk_url,
            json=stk_body,
            headers={"Authorization": f"Bearer {token}"},
        )

    if stk_resp.status_code != 200:
        logger.error(
            "Daraja STK Push error (%s): %s", stk_resp.status_code, stk_resp.text
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Safaricom Daraja rejected STK push request: {stk_resp.text}",
        )

    daraja_data = stk_resp.json()
    if str(daraja_data.get("ResponseCode")) != "0":
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=daraja_data.get("ResponseDescription", "Daraja STK push failed."),
        )

    checkout_request_id = daraja_data["CheckoutRequestID"]
    merchant_request_id = daraja_data.get("MerchantRequestID")
    customer_message = daraja_data.get(
        "CustomerMessage", "Success. Request accepted for processing"
    )

    serialized_payload = json.dumps(payload.model_dump(mode="json"))

    await db.execute(
        text("""
            INSERT INTO mpesa_pending_checkouts (
                checkout_request_id, merchant_request_id, phone_number,
                amount, status, payload_json, created_by
            )
            VALUES (
                :checkout_request_id, :merchant_request_id, :phone_number,
                :amount, 'pending', CAST(:payload_json AS JSONB), :created_by
            )
        """),
        {
            "checkout_request_id": checkout_request_id,
            "merchant_request_id": merchant_request_id,
            "phone_number": msisdn,
            "amount": Decimal(charge_amount),
            "payload_json": serialized_payload,
            "created_by": created_by,
        },
    )
    await db.commit()

    return {
        "checkout_request_id": checkout_request_id,
        "merchant_request_id": merchant_request_id,
        "phone_number": msisdn,
        "amount": charge_amount,
        "status": "pending",
        "customer_message": customer_message,
    }


async def _finalize_pending_checkout_success(
    db: AsyncSession,
    checkout_row: dict[str, Any],
    mpesa_receipt: str | None,
    callback_phone: str | None = None,
) -> dict[str, Any]:
    """
    Atomically materializes the Order, deducts FIFO stock, and records the completed Payment
    ONLY after Safaricom confirms ResultCode == 0.
    """
    if checkout_row.get("created_order_id"):
        return {
            "status": "paid",
            "order_id": str(checkout_row["created_order_id"]),
            "order_number": checkout_row["created_order_number"],
            "mpesa_receipt_number": checkout_row.get("mpesa_receipt_number") or mpesa_receipt,
        }

    raw_payload = checkout_row["payload_json"]
    if isinstance(raw_payload, str):
        raw_payload = json.loads(raw_payload)

    order_payload = OrderCreate.model_validate(raw_payload)
    created_by = checkout_row.get("created_by")
    receipt_ref = (mpesa_receipt or checkout_row["checkout_request_id"]).strip().upper()

    # Create order & deduct stock + record payment inside the same transaction
    # Note: create_order_atomic commits internally; ensure we record payment right after
    created_order = await create_order_atomic(db, order_payload, created_by=created_by)

    paid_amount = int(round(float(checkout_row["amount"])))
    if created_order.status == "pending_payment" and paid_amount > 0:
        await record_order_payment(
            db,
            order_id=created_order.order_id,
            payload=PaymentRecordCreate(
                payment_method="mpesa_stk",
                amount=paid_amount,
                status="completed",
                external_reference=receipt_ref,
            ),
            recorded_by=created_by or created_order.order_id,
        )

    await db.execute(
        text("""
            UPDATE mpesa_pending_checkouts
            SET status = 'paid',
                result_code = 0,
                result_desc = 'The service request is processed successfully.',
                mpesa_receipt_number = :receipt,
                created_order_id = :order_id,
                created_order_number = :order_number,
                updated_at = NOW()
            WHERE checkout_request_id = :cid
        """),
        {
            "cid": checkout_row["checkout_request_id"],
            "receipt": receipt_ref,
            "order_id": created_order.order_id,
            "order_number": created_order.order_number,
        },
    )
    await db.commit()

    return {
        "status": "paid",
        "order_id": str(created_order.order_id),
        "order_number": created_order.order_number,
        "mpesa_receipt_number": receipt_ref,
    }


async def _query_daraja_stk_status(checkout_request_id: str) -> dict[str, Any] | None:
    """Fallback STK Push Query in case Daraja webhook callback hasn't arrived yet."""
    if not settings.MPESA_CONSUMER_KEY or not settings.MPESA_CONSUMER_SECRET:
        return None
    eat_tz = timezone(timedelta(hours=3))
    timestamp = datetime.now(eat_tz).strftime("%Y%m%d%H%M%S")
    password = _generate_stk_password(timestamp)
    body = {
        "BusinessShortCode": settings.MPESA_SHORTCODE,
        "Password": password,
        "Timestamp": timestamp,
        "CheckoutRequestID": checkout_request_id,
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            token = await get_daraja_access_token(client)
            url = f"{settings.mpesa_base_url}/mpesa/stkpushquery/v1/query"
            resp = await client.post(
                url,
                json=body,
                headers={"Authorization": f"Bearer {token}"},
            )
            if resp.status_code == 200:
                return resp.json()
    except Exception:
        logger.debug("STK query fallback failed for %s", checkout_request_id)
    return None


async def check_and_reconcile_checkout_status(
    db: AsyncSession, checkout_request_id: str
) -> dict[str, Any]:
    await ensure_mpesa_checkout_schema(db)
    res = await db.execute(
        text("""
            SELECT *
            FROM mpesa_pending_checkouts
            WHERE checkout_request_id = :cid
            FOR UPDATE
        """),
        {"cid": checkout_request_id},
    )
    row = res.mappings().first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="M-Pesa checkout session not found.",
        )

    row_dict = dict(row)
    if row_dict["status"] == "paid":
        return {
            "checkout_request_id": checkout_request_id,
            "status": "paid",
            "order_id": str(row_dict["created_order_id"]),
            "order_number": row_dict["created_order_number"],
            "mpesa_receipt_number": row_dict["mpesa_receipt_number"],
            "result_desc": row_dict.get("result_desc") or "Payment confirmed.",
        }

    if row_dict["status"] in ("cancelled", "failed"):
        return {
            "checkout_request_id": checkout_request_id,
            "status": row_dict["status"],
            "order_id": None,
            "order_number": None,
            "mpesa_receipt_number": None,
            "result_desc": row_dict.get("result_desc")
            or "M-Pesa payment was not completed.",
        }

    # If still pending after 8 seconds, query Daraja directly in case webhook is delayed
    age_seconds = (
        datetime.now(timezone.utc) - row_dict["created_at"]
    ).total_seconds()
    if age_seconds >= 8:
        query_data = await _query_daraja_stk_status(checkout_request_id)
        if query_data and "ResultCode" in query_data:
            rc = int(query_data["ResultCode"])
            rdesc = str(query_data.get("ResultDesc") or "")
            if rc == 0:
                finalized = await _finalize_pending_checkout_success(
                    db,
                    row_dict,
                    mpesa_receipt=query_data.get("MpesaReceiptNumber"),
                )
                return {
                    "checkout_request_id": checkout_request_id,
                    "status": "paid",
                    "order_id": finalized["order_id"],
                    "order_number": finalized["order_number"],
                    "mpesa_receipt_number": finalized["mpesa_receipt_number"],
                    "result_desc": rdesc or "Payment confirmed.",
                }
            else:
                new_status = "cancelled" if rc == 1032 else "failed"
                await db.execute(
                    text("""
                        UPDATE mpesa_pending_checkouts
                        SET status = :status,
                            result_code = :rc,
                            result_desc = :rdesc,
                            updated_at = NOW()
                        WHERE checkout_request_id = :cid
                    """),
                    {
                        "cid": checkout_request_id,
                        "status": new_status,
                        "rc": rc,
                        "rdesc": rdesc,
                    },
                )
                await db.commit()
                return {
                    "checkout_request_id": checkout_request_id,
                    "status": new_status,
                    "order_id": None,
                    "order_number": None,
                    "mpesa_receipt_number": None,
                    "result_desc": rdesc or "M-Pesa payment was cancelled or failed.",
                }

    return {
        "checkout_request_id": checkout_request_id,
        "status": "pending",
        "order_id": None,
        "order_number": None,
        "mpesa_receipt_number": None,
        "result_desc": "Waiting for M-Pesa PIN confirmation on your phone...",
    }


async def initiate_stk_push(
    db: AsyncSession,
    payload: StkPushInitiateRequest,
    recorded_by: UUID | None,
) -> StkPushInitiateResponse:
    """Legacy order-attached STK Push (for existing unpaid orders)."""
    order_res = await db.execute(
        text("""
            SELECT order_id, order_number, total_amount, status
            FROM orders
            WHERE order_id = :order_id
            FOR UPDATE
        """),
        {"order_id": payload.order_id},
    )
    order = order_res.mappings().first()
    if not order:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Order not found."
        )

    if order["status"] in ("cancelled", "refunded"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot initiate payment for an order with status '{order['status']}'.",
        )

    paid_res = await db.execute(
        text("""
            SELECT COALESCE(SUM(amount), 0)
            FROM payments
            WHERE order_id = :order_id AND status = 'completed'
        """),
        {"order_id": payload.order_id},
    )
    already_paid = paid_res.scalar_one()
    remaining_due = int(order["total_amount"] - already_paid)

    if remaining_due <= 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Order is already fully paid.",
        )

    charge_amount = payload.amount if payload.amount is not None else remaining_due
    if charge_amount > remaining_due:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Requested STK amount ({charge_amount} KES) exceeds remaining balance ({remaining_due} KES).",
        )

    eat_tz = timezone(timedelta(hours=3))
    timestamp = datetime.now(eat_tz).strftime("%Y%m%d%H%M%S")
    password = _generate_stk_password(timestamp)
    msisdn = normalize_kenyan_msisdn(payload.phone_number)

    callback_url = settings.MPESA_CALLBACK_URL
    callback_secret = str(getattr(settings, "MPESA_CALLBACK_SECRET", "") or "").strip()
    if callback_secret:
        sep = "&" if "?" in callback_url else "?"
        callback_url = f"{callback_url}{sep}token={callback_secret}"

    stk_body = {
        "BusinessShortCode": settings.MPESA_SHORTCODE,
        "Password": password,
        "Timestamp": timestamp,
        "TransactionType": settings.MPESA_TRANSACTION_TYPE,
        "Amount": charge_amount,
        "PartyA": msisdn,
        "PartyB": settings.MPESA_SHORTCODE,
        "PhoneNumber": msisdn,
        "CallBackURL": callback_url,
        "AccountReference": order["order_number"][:12],
        "TransactionDesc": f"UrbanDrift {order['order_number']}"[:13],
    }

    async with httpx.AsyncClient(timeout=20.0) as client:
        token = await get_daraja_access_token(client)
        stk_url = f"{settings.mpesa_base_url}/mpesa/stkpush/v1/processrequest"
        stk_resp = await client.post(
            stk_url,
            json=stk_body,
            headers={"Authorization": f"Bearer {token}"},
        )

    if stk_resp.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Safaricom Daraja rejected STK push request: {stk_resp.text}",
        )

    daraja_data = stk_resp.json()
    if str(daraja_data.get("ResponseCode")) != "0":
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=daraja_data.get("ResponseDescription", "Daraja STK push failed."),
        )

    checkout_request_id = daraja_data["CheckoutRequestID"]
    merchant_request_id = daraja_data["MerchantRequestID"]
    customer_message = daraja_data.get(
        "CustomerMessage", "Success. Request accepted for processing"
    )

    pay_res = await db.execute(
        text("""
            INSERT INTO payments (
                order_id, payment_method, amount, status,
                external_reference, recorded_by
            )
            VALUES (
                :order_id, 'mpesa_stk', :amount, 'pending',
                :external_reference, :recorded_by
            )
            RETURNING payment_id
        """),
        {
            "order_id": payload.order_id,
            "amount": Decimal(charge_amount),
            "external_reference": checkout_request_id,
            "recorded_by": recorded_by,
        },
    )
    payment_id = pay_res.scalar_one()
    await db.commit()

    return StkPushInitiateResponse(
        payment_id=payment_id,
        order_id=payload.order_id,
        phone_number=msisdn,
        amount=Decimal(charge_amount),
        status="pending",
        checkout_request_id=checkout_request_id,
        merchant_request_id=merchant_request_id,
        customer_message=customer_message,
    )


async def process_stk_callback_background(raw_payload: dict[str, Any]) -> None:
    """Idempotently reconciles Safaricom Daraja STK Push webhook callbacks."""
    try:
        stk_callback = raw_payload.get("Body", {}).get("stkCallback", {})
        checkout_request_id = stk_callback.get("CheckoutRequestID")
        result_code = int(stk_callback.get("ResultCode", -1))
        result_desc = str(stk_callback.get("ResultDesc") or "")

        if not checkout_request_id:
            logger.warning(
                "Received M-Pesa callback without CheckoutRequestID: %s", raw_payload
            )
            return

        mpesa_receipt: str | None = None
        callback_phone: str | None = None
        callback_amount: Decimal | None = None
        if result_code == 0:
            items = stk_callback.get("CallbackMetadata", {}).get("Item", [])
            for entry in items:
                name = entry.get("Name")
                val = entry.get("Value")
                if name == "MpesaReceiptNumber" and val is not None:
                    mpesa_receipt = str(val)
                elif name == "PhoneNumber" and val is not None:
                    callback_phone = str(val)
                elif name == "Amount" and val is not None:
                    try:
                        callback_amount = Decimal(str(val))
                    except InvalidOperation:
                        callback_amount = None

        async with AsyncSessionLocal() as db:
            await ensure_mpesa_checkout_schema(db)

            # 1. Check deferred checkout staging table first (Order created ONLY on ResultCode == 0)
            chk_res = await db.execute(
                text("""
                    SELECT *
                    FROM mpesa_pending_checkouts
                    WHERE checkout_request_id = :cid
                    FOR UPDATE
                """),
                {"cid": checkout_request_id},
            )
            pending_chk = chk_res.mappings().first()
            if pending_chk:
                chk_dict = dict(pending_chk)
                if chk_dict["status"] != "pending":
                    return
                if result_code == 0:
                    if callback_amount is not None and callback_amount < chk_dict["amount"]:
                        logger.error(
                            "M-Pesa callback amount mismatch for %s: expected >= %s, got %s",
                            checkout_request_id,
                            chk_dict["amount"],
                            callback_amount,
                        )
                        return
                    await _finalize_pending_checkout_success(
                        db,
                        chk_dict,
                        mpesa_receipt=mpesa_receipt,
                        callback_phone=callback_phone,
                    )
                else:
                    new_status = "cancelled" if result_code == 1032 else "failed"
                    await db.execute(
                        text("""
                            UPDATE mpesa_pending_checkouts
                            SET status = :status,
                                result_code = :rc,
                                result_desc = :rdesc,
                                updated_at = NOW()
                            WHERE checkout_request_id = :cid
                        """),
                        {
                            "cid": checkout_request_id,
                            "status": new_status,
                            "rc": result_code,
                            "rdesc": result_desc,
                        },
                    )
                    await db.commit()
                return

            # 2. Legacy existing-order payment reconciliation
            notification_payload: dict[str, Any] | None = None
            pay_res = await db.execute(
                text("""
                    SELECT payment_id, order_id, amount, status
                    FROM payments
                    WHERE payment_method = 'mpesa_stk'
                      AND external_reference = :checkout_id
                      AND status = 'pending'
                    FOR UPDATE
                """),
                {"checkout_id": checkout_request_id},
            )
            payment = pay_res.mappings().first()
            if not payment:
                logger.info(
                    "Ignoring duplicate or unknown M-Pesa callback for %s",
                    checkout_request_id,
                )
                return

            order_res = await db.execute(
                text("""
                    SELECT created_by, order_id, order_number, customer_email, customer_phone,
                           total_amount, status
                    FROM orders
                    WHERE order_id = :order_id
                    FOR UPDATE
                """),
                {"order_id": payment["order_id"]},
            )
            order = order_res.mappings().first()

            if result_code == 0:
                if callback_amount is None or callback_amount < payment["amount"]:
                    return

                await db.execute(
                    text("""
                        UPDATE payments
                        SET status = 'completed',
                            external_reference = COALESCE(:receipt, external_reference),
                            paid_at = NOW(),
                            updated_at = NOW()
                        WHERE payment_id = :payment_id
                    """),
                    {
                        "payment_id": payment["payment_id"],
                        "receipt": mpesa_receipt,
                    },
                )

                if order:
                    if order["status"] == "pending_payment":
                        sum_res = await db.execute(
                            text("""
                                SELECT COALESCE(SUM(amount), 0)
                                FROM payments
                                WHERE order_id = :order_id AND status = 'completed'
                            """),
                            {"order_id": payment["order_id"]},
                        )
                        if sum_res.scalar_one() >= order["total_amount"]:
                            await db.execute(
                                text("""
                                    UPDATE orders
                                    SET status = 'paid', updated_at = NOW()
                                    WHERE order_id = :order_id
                                """),
                                {"order_id": payment["order_id"]},
                            )
                            await deduct_inventory_for_order(db, payment["order_id"])

                    await create_customer_notification(
                        db,
                        user_id=order["created_by"],
                        customer_email=order["customer_email"],
                        category="payment",
                        title=f"Order {order['order_number']} Payment Successful",
                        message=f"M-Pesa payment of KES {int(round(float(payment['amount']))):,} confirmed (Ref: {mpesa_receipt or checkout_request_id}).",
                        link_path="/orders",
                        order_number=order["order_number"],
                    )

                    notification_payload = {
                        "customer_email": order["customer_email"] or "",
                        "customer_phone": order["customer_phone"] or callback_phone,
                        "order_number": order["order_number"],
                        "amount_paid": payment["amount"],
                        "mpesa_receipt": mpesa_receipt or checkout_request_id,
                    }
            else:
                new_status = "cancelled" if result_code == 1032 else "failed"
                await db.execute(
                    text("""
                        UPDATE payments
                        SET status = :new_status,
                            updated_at = NOW()
                        WHERE payment_id = :payment_id
                    """),
                    {
                        "payment_id": payment["payment_id"],
                        "new_status": new_status,
                    },
                )

            await db.commit()

        if notification_payload:
            notify_mpesa_receipt(**notification_payload)
    except Exception:
        logger.exception("Unhandled error processing Daraja STK callback")