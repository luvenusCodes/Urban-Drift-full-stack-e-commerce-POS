from datetime import datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies.auth import get_optional_current_user
from app.services.notifications import ensure_customer_notifications_schema

router = APIRouter(prefix="/notifications", tags=["Customer Notifications"])

class CustomerNotificationResponse(BaseModel):
    notification_id: UUID
    category: str
    title: str
    message: str
    link_path: str
    order_number: str | None = None
    is_read: bool
    created_at: datetime

@router.get("/my", response_model=list[CustomerNotificationResponse])
async def list_my_notifications(
    email: str | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] | None = Depends(get_optional_current_user),
) -> list[CustomerNotificationResponse]:
    await ensure_customer_notifications_schema(db)
    await db.commit()

    user_id = current_user["user_id"] if current_user else None
    resolved_email = (
        (current_user.get("email") if current_user else None) or email or ""
    ).strip().lower() or None

    if not user_id and not resolved_email:
        return []

    res = await db.execute(
        text(""" 
            SELECT notification_id, category, title, message, link_path,
                    order_number, is_read, created_at
            FROM customer_notifications
            WHERE (CAST(:user_id AS uuid) IS NOT NULL AND user_id = CAST(:user_id AS uuid))
                OR (CAST(:email AS text) IS NOT NULL AND LOWER(customer_email) = LOWER(CAST(:email AS text)))
            ORDER BY created_at DESC
            LIMIT :limit
        """),
        {
            "user_id": user_id,
            "email": resolved_email,
            "limit": limit,
        },
    )
    return [CustomerNotificationResponse(**dict(r)) for r in res.mappings().all()]

@router.post("/{notification_id}/read")
async def mark_notification_read(
    notification_id: UUID,
    email: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] | None = Depends(get_optional_current_user),
) -> dict[str, bool]:
    await ensure_customer_notifications_schema(db)
    user_id = current_user["user_id"] if current_user else None
    resolved_email = (
        (current_user.get("email") if current_user else None) or email or ""
    ).strip().lower() or None

    if not user_id and not resolved_email:
        return {"ok": False}

    await db.execute(
        text("""
            UPDATE customer_notifications
            SET is_read = TRUE
            WHERE notification_id = :nid
                AND (
                    (CAST(:user_id AS uuid) IS NOT NULL AND user_id = CAST(:user_id AS uuid))
                    OR (CAST(:email AS text) IS NOT NULL AND LOWER(customer_email) = LOWER(CAST(:email AS text)))
                )
        """),
        {
            "nid": notification_id,
            "user_id": user_id,
            "email": resolved_email,
        },
    )
    await db.commit()
    return {"ok": True}

@router.post("/read-all")
async def mark_all_notifications_read(
    email: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] | None = Depends(get_optional_current_user),
) -> dict[str, bool]:
    await ensure_customer_notifications_schema(db)
    user_id = current_user["user_id"] if current_user else None
    resolved_email = (
        (current_user.get("email") if current_user else None) or email or ""
    ).strip().lower() or None

    if not user_id and not resolved_email:
        return {"ok": False}

    await db.execute(
        text(""" 
            UPDATE customer_notifications
            SET is_read = TRUE
            WHERE is_read = FALSE
                AND (
                    (CAST(:user_id AS uuid) IS NOT NULL AND user_id = CAST(:user_id AS uuid))
                    OR (CAST(:email AS text) IS NOT NULL AND LOWER(customer_email) = LOWER(CAST(:email AS text)))
                )
        """),
        {
            "user_id": user_id,
            "email": resolved_email,
        },
    )
    await db.commit()
    return {"ok": True}