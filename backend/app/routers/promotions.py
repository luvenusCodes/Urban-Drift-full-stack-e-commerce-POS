from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies.auth import get_current_user, require_permission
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
    if (
        payload.starts_at
        and payload.expires_at
        and payload.expires_at <= payload.starts_at
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Expiration date/time must be after the start date/time.",
        )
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
    # Automatically flip any expired active promotions to is_active = FALSE
    await db.execute(
        text("""
            UPDATE promotions
            SET is_active = FALSE, updated_at = NOW()
            WHERE is_active = TRUE
              AND expires_at IS NOT NULL
              AND expires_at <= NOW()
        """)
    )
    await db.commit()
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


@router.delete(
    "/{promotion_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_permission("promotions:manage"))],
)
async def delete_promotion(
    promotion_id: UUID,
    db: AsyncSession = Depends(get_db),
) -> Response:
    res = await db.execute(
        text("""
            DELETE FROM promotions
            WHERE promotion_id = :promotion_id
            RETURNING promotion_id
        """),
        {"promotion_id": promotion_id},
    )
    if not res.first():
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Promotion not found.",
        )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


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