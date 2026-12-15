from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies.auth import (
    get_optional_current_user,
    require_permission,
)
from app.schemas.returns_refunds import (
    CustomerReturnSubmitRequest,
    RefundCreateRequest,
    RefundResponse,
    ReturnCancelRequest,
    ReturnRequestCreate,
    ReturnRequestResponse,
    ReturnReviewUpdate,
    ReturnStatus,
    ReturnWindowAlertResponse,
)
from app.services.returns_refunds_service import (
    cancel_return_request,
    complete_return_exchange,
    create_return_request,
    list_return_requests,
    list_return_window_alerts,
    lookup_order_for_customer_return,
    record_order_refund,
    review_return_request,
    submit_customer_return,
)

router = APIRouter(tags=["Returns & Refunds"])


@router.get("/returns/lookup-order")
async def customer_lookup_order_for_return(
    order_ref: str = Query(..., min_length=2),
    contact: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await lookup_order_for_customer_return(db, order_ref=order_ref, contact=contact)


@router.post(
    "/returns/customer-submit",
    response_model=ReturnRequestResponse,
    status_code=status.HTTP_201_CREATED,
)
async def customer_submit_return(
    payload: CustomerReturnSubmitRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] | None = Depends(get_optional_current_user),
) -> ReturnRequestResponse:
    actor_id = current_user["user_id"] if current_user else None
    return await submit_customer_return(db, payload, actor_id=actor_id)


@router.post(
    "/returns/{return_id}/cancel",
    response_model=ReturnRequestResponse,
)
async def customer_cancel_return(
    return_id: UUID,
    payload: ReturnCancelRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] | None = Depends(get_optional_current_user),
) -> ReturnRequestResponse:
    actor_id = current_user["user_id"] if current_user else None
    return await cancel_return_request(db, return_id, payload, actor_id=actor_id)


@router.get(
    "/returns/alerts",
    response_model=list[ReturnWindowAlertResponse],
    dependencies=[Depends(require_permission("returns:read"))],
)
async def get_return_window_alerts(
    limit: int = Query(default=50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> list[ReturnWindowAlertResponse]:
    return await list_return_window_alerts(db, limit=limit)


@router.post(
    "/orders/{order_id}/returns",
    response_model=ReturnRequestResponse,
    status_code=status.HTTP_201_CREATED,
)
async def submit_return_request(
    order_id: UUID,
    payload: ReturnRequestCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("returns:manage")),
) -> ReturnRequestResponse:
    return await create_return_request(db, order_id, payload, actor_id=current_user["user_id"])


@router.get(
    "/returns",
    response_model=list[ReturnRequestResponse],
    dependencies=[Depends(require_permission("returns:read"))],
)
async def get_returns(
    status_filter: ReturnStatus | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[ReturnRequestResponse]:
    return await list_return_requests(db, status_filter=status_filter, limit=limit, offset=offset)


@router.patch(
    "/returns/{return_id}",
    response_model=ReturnRequestResponse,
)
async def update_return_status(
    return_id: UUID,
    payload: ReturnReviewUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("returns:manage")),
) -> ReturnRequestResponse:
    return await review_return_request(db, return_id, payload, reviewer_id=current_user["user_id"])


@router.post(
    "/orders/{order_id}/refunds",
    response_model=RefundResponse,
    status_code=status.HTTP_201_CREATED,
)
async def issue_order_refund(
    order_id: UUID,
    payload: RefundCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("refunds:process")),
) -> RefundResponse:
    return await record_order_refund(db, order_id, payload, processed_by=current_user["user_id"])


class ReturnExchangeRequest(BaseModel):
    replacement_variant_id: UUID
    replacement_quantity: int = Field(default=1, ge=1)
    notes: str | None = None


@router.post("/returns/{return_id}/exchange", response_model=ReturnRequestResponse)
async def fulfill_return_exchange(
    return_id: UUID,
    payload: ReturnExchangeRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("returns:manage")),
) -> ReturnRequestResponse:
    return await complete_return_exchange(
        db=db,
        return_id=return_id,
        replacement_variant_id=payload.replacement_variant_id,
        replacement_quantity=payload.replacement_quantity,
        exchange_notes=payload.notes,
        actor_id=current_user["user_id"],
    )