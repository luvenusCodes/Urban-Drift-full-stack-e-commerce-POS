from typing import Any
from uuid import UUID
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.dependencies.auth import require_permission
from app.schemas.mpesa import (
    MpesaPaymentStatusResponse,
    StkCallbackAck,
    StkPushInitiateRequest,
    StkPushInitiateResponse,
)
from app.services.mpesa_service import (
    initiate_stk_push,
    process_stk_callback_background,
)

router = APIRouter(prefix="/payments/mpesa", tags=["M-Pesa Daraja Payments"])

@router.post(
    "/stk-push",
    response_model=StkPushInitiateResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def trigger_stk_push(
    payload: StkPushInitiateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("payments:record_manual")),
) -> StkPushInitiateResponse:
    return await initiate_stk_push(db, payload, recorded_by=current_user["user_id"])

@router.post(
    "/callback",
    response_model=StkCallbackAck,
    status_code=status.HTTP_200_OK,
)
async def daraja_stk_callback(
    request: Request,
    background_tasks: BackgroundTasks,
) -> StkCallbackAck:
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