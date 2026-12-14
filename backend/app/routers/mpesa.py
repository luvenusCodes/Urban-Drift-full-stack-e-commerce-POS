import secrets
from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.dependencies.auth import get_optional_current_user, require_permission
from app.schemas.mpesa import (
    MpesaPaymentStatusResponse,
    StkCallbackAck,
    StkPushInitiateRequest,
    StkPushInitiateResponse,
)
from app.schemas.orders import OrderCreate
from app.services.mpesa_service import (
    check_and_reconcile_checkout_status,
    initiate_checkout_stk_push,
    initiate_stk_push,
    process_stk_callback_background,
)

router = APIRouter(prefix="/payments/mpesa", tags=["M-Pesa Daraja Payments"])


class MpesaCheckoutStkRequest(BaseModel):
    mpesa_phone: str = Field(..., min_length=9, max_length=20)
    order: OrderCreate


def _verify_daraja_webhook(request: Request, token: str | None) -> None:
    expected_secret = str(getattr(settings, "MPESA_CALLBACK_SECRET", "") or "").strip()
    if expected_secret:
        if not token or not secrets.compare_digest(token, expected_secret):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid or missing webhook token.",
            )

    allowed_raw = str(getattr(settings, "MPESA_ALLOWED_IPS", "") or "").strip()
    if allowed_raw:
        allowed_ips = {ip.strip() for ip in allowed_raw.split(",") if ip.strip()}
        forwarded_for = request.headers.get("x-forwarded-for", "")
        client_ip = (
            forwarded_for.split(",")[0].strip()
            if forwarded_for
            else (request.client.host if request.client else "")
        )
        if client_ip not in allowed_ips:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Untrusted webhook source IP.",
            )


@router.post(
    "/checkout-stk-push",
    status_code=status.HTTP_202_ACCEPTED,
)
async def trigger_checkout_stk_push(
    payload: MpesaCheckoutStkRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] | None = Depends(get_optional_current_user),
) -> dict[str, Any]:
    created_by = current_user["user_id"] if current_user else None
    return await initiate_checkout_stk_push(
        db=db,
        payload=payload.order,
        mpesa_phone=payload.mpesa_phone,
        created_by=created_by,
    )


@router.get("/checkout/{checkout_request_id}/status")
async def get_checkout_stk_status(
    checkout_request_id: str,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await check_and_reconcile_checkout_status(db, checkout_request_id)


@router.post(
    "/stk-push",
    response_model=StkPushInitiateResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def trigger_stk_push(
    payload: StkPushInitiateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] | None = Depends(get_optional_current_user),
) -> StkPushInitiateResponse:
    order_res = await db.execute(
        text("SELECT order_id, status FROM orders WHERE order_id = :order_id"),
        {"order_id": payload.order_id},
    )
    order_row = order_res.mappings().first()
    if not order_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found.",
        )

    recorded_by = current_user["user_id"] if current_user else None
    return await initiate_stk_push(db, payload, recorded_by=recorded_by)


@router.post(
    "/callback",
    response_model=StkCallbackAck,
    status_code=status.HTTP_200_OK,
)
async def daraja_stk_callback(
    request: Request,
    background_tasks: BackgroundTasks,
    token: str | None = Query(default=None),
) -> StkCallbackAck:
    _verify_daraja_webhook(request, token)
    body = await request.json()
    background_tasks.add_task(process_stk_callback_background, body)
    return StkCallbackAck(ResultCode=0, ResultDesc="Accepted")


@router.get("/{payment_id}/status", response_model=MpesaPaymentStatusResponse)
async def check_mpesa_payment_status(
    payment_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("orders:read")),
) -> MpesaPaymentStatusResponse:
    res = await db.execute(
        text("""
            SELECT payment_id, order_id, payment_method, amount, status,
                   external_reference, paid_at, created_at
            FROM payments
            WHERE payment_id = :payment_id
        """),
        {"payment_id": payment_id},
    )
    row = res.mappings().first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found.")
    return MpesaPaymentStatusResponse(**dict(row))