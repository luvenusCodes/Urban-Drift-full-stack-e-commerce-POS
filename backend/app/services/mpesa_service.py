import base64
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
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
from app.services.notifications import notify_mpesa_receipt, create_customer_notification
from app.services.order_service import deduct_inventory_for_order

logger = logging.getLogger(__name__)

# In-memory OAuth token cache
_token_cache: dict[str, Any] = {
    "access_token": None,
    "expires_at": datetime.min.replace(tzinfo=timezone.utc),
}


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


async def initiate_stk_push(
    db: AsyncSession,
    payload: StkPushInitiateRequest,
    recorded_by: UUID | None,
) -> StkPushInitiateResponse:
    # 1. Lock order and compute remaining unpaid balance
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

    # 1b. Rate-limit duplicate STK pushes for the same order within 45 seconds
    recent_res = await db.execute(
        text("""
            SELECT 1
            FROM payments
            WHERE order_id = :order_id
              AND payment_method = 'mpesa_stk'
              AND status = 'pending'
              AND created_at > NOW() - INTERVAL '45 seconds'
            LIMIT 1
        """),
        {"order_id": payload.order_id},
    )
    if recent_res.first():
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="An M-Pesa prompt was already sent recently. Please check your phone or wait 45 seconds.",
        )

    charge_amount = payload.amount if payload.amount is not None else remaining_due
    if charge_amount > remaining_due:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Requested STK amount ({charge_amount} KES) exceeds remaining balance ({remaining_due} KES).",
        )

    # 2. Send STK Push request to Safaricom Daraja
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
    merchant_request_id = daraja_data["MerchantRequestID"]
    customer_message = daraja_data.get(
        "CustomerMessage", "Success. Request accepted for processing"
    )

    # 3. Record pending payment keyed by CheckoutRequestID in external_reference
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

        if not checkout_request_id:
            logger.warning(
                "Received M-Pesa callback without CheckoutRequestID: %s", raw_payload
            )
            return

        # Extract MpesaReceiptNumber, PhoneNumber, and Amount when ResultCode == 0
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

        notification_payload: dict[str, Any] | None = None

        async with AsyncSessionLocal() as db:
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

            if result_code == 0:
                if callback_amount is None or callback_amount < payment["amount"]:
                    logger.error(
                        "M-Pesa callback amount mismatch for %s: expected >= %s, got %s",
                        checkout_request_id,
                        payment["amount"],
                        callback_amount,
                    )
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
            
            await db.commit()

        if notification_payload:
            notify_mpesa_receipt(**notification_payload)
    except Exception:
        logger.exception("Unhandled error processing Daraja STK callback")