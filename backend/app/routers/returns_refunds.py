from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies.auth import get_current_user, require_permission
from app.schemas.returns_refunds import (
    RefundCreateRequest,
    RefundResponse,
    ReturnRequestCreate,
    ReturnRequestResponse,
    ReturnReviewUpdate,
    ReturnStatus,
)
from app.services.returns_refunds_service import (
    create_return_request,
    list_return_requests,
    record_order_refund,
    review_return_request,
)

router = APIRouter(tags=["Returns & Refunds"])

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
    dependencies=[Depends(get_current_user)],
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