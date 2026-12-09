from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies.auth import get_current_user
from app.dependencies.auth import require_permission
from app.schemas.promotions import (
    PromotionCreateRequest,
    PromotionResponse,
    PromotionUpdateRequest,
    PromotionValidateRequest,
    PromotionValidateResponse,
)
from app.services.promotion_service import (
    create_promotion,
    list_promotions,
    update_promotion,
    validate_promotion_code,
)

router = APIRouter(prefix="/promotions", tags=["Promotions"])

@router.post(
    "",
    response_model=PromotionResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("promotions:manage"))],
)
async def create_new_promotion(
    payload: PromotionCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await create_promotion(db, payload, created_by=current_user["user_id"])

@router.get(
    "",
    response_model=list[PromotionResponse],
    dependencies=[Depends(get_current_user)],
)
async def get_promotions(
    active_only: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
):
    return await list_promotions(db, active_only=active_only)

@router.patch(
    "/{promotion_id}",
    response_model=PromotionResponse,
    dependencies=[Depends(require_permission("promotions:manage"))],
)
async def patch_promotion(
    promotion_id: UUID,
    payload: PromotionUpdateRequest,
    db: AsyncSession = Depends(get_db),
):
    return await update_promotion(db, promotion_id, payload)

@router.post(
    "/validate",
    response_model=PromotionValidateResponse,
    dependencies=[Depends(get_current_user)],
)
async def preview_promotion(
    payload: PromotionValidateRequest,
    db: AsyncSession = Depends(get_db),
):
    return await validate_promotion_code(db, payload)