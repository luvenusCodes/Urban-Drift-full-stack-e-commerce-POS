from datetime import datetime, timedelta, timezone
import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies.auth import get_current_user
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

logger = logging.getLogger(__name__)

ALLOWED_PROMO_PERMS = {
    "promotions:manage",
    "promotion:manage",
    "promotions:write",
    "promotion:write",
    "promotions:create",
    "promotions:delete",
}

ALLOWED_PROMO_ROLES = {"owner", "admin", "staff"}


def require_promo_manage(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    raw_perms = current_user.get("permissions") or []
    raw_roles = current_user.get("roles") or []

    perms = {
        (p.get("code") or p.get("name") if isinstance(p, dict) else str(p)).strip().lower()
        for p in raw_perms
        if p
    }
    roles = {
        (r.get("name") or r.get("code") if isinstance(r, dict) else str(r)).strip().lower()
        for r in raw_roles
        if r
    }

    if (roles & ALLOWED_PROMO_ROLES) or (perms & ALLOWED_PROMO_PERMS):
        return current_user

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=(
            "Missing required permission: promotions:manage "
            f"(roles={sorted(roles)}, perms={sorted(perms)})"
        ),
    )


@router.post(
    "",
    response_model=PromotionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_new_promotion(
    payload: PromotionCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_promo_manage),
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

    promos = await list_promotions(db, active_only=active_only)
    return [
        p
        for p in promos
        if not str(p.code).startswith(("ARCHIVED_", "ARC_"))
    ]


@router.patch(
    "/{promotion_id}",
    response_model=PromotionResponse,
    dependencies=[Depends(require_promo_manage)],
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
    dependencies=[Depends(require_promo_manage)],
)
async def delete_promotion(
    promotion_id: UUID,
    db: AsyncSession = Depends(get_db),
) -> Response:
    try:
        existing = await db.execute(
            text("""
                SELECT promotion_id, code, starts_at
                FROM promotions
                WHERE promotion_id = :promotion_id
            """),
            {"promotion_id": promotion_id},
        )
        row = existing.mappings().first()
        if not row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Promotion not found.",
            )

        hard_deleted = False
        try:
            async with db.begin_nested():
                await db.execute(
                    text("""
                        DELETE FROM promotions
                        WHERE promotion_id = :promotion_id
                    """),
                    {"promotion_id": promotion_id},
                )
            hard_deleted = True
        except IntegrityError:
            hard_deleted = False

        if not hard_deleted:
            now_utc = datetime.now(timezone.utc)
            starts_at = row["starts_at"]
            if starts_at is not None and starts_at.tzinfo is None:
                starts_at = starts_at.replace(tzinfo=timezone.utc)

            archived_expires_at = now_utc + timedelta(seconds=1)
            if starts_at is not None and archived_expires_at <= starts_at:
                archived_expires_at = starts_at + timedelta(seconds=1)

            # Strictly uppercase alphanumeric + underscore to satisfy promotions_code_check
            archived_code = f"ARC_{str(promotion_id).replace('-', '').upper()[:12]}"

            await db.execute(
                text("""
                    UPDATE promotions
                    SET code = :archived_code,
                        is_active = FALSE,
                        expires_at = :expires_at,
                        updated_at = NOW()
                    WHERE promotion_id = :promotion_id
                """),
                {
                    "promotion_id": promotion_id,
                    "archived_code": archived_code,
                    "expires_at": archived_expires_at,
                },
            )

        await db.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    except HTTPException:
        raise
    except SQLAlchemyError as exc:
        await db.rollback()
        logger.exception("Database error deleting promotion %s", promotion_id)
        db_msg = str(getattr(exc, "orig", exc)).splitlines()[0]
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Unable to delete promotion: {db_msg}",
        ) from exc


@router.post(
    "/validate",
    response_model=PromotionValidateResponse,
)
async def preview_promotion(
    payload: PromotionValidateRequest,
    db: AsyncSession = Depends(get_db),
):
    return await validate_promotion_code(db, payload)