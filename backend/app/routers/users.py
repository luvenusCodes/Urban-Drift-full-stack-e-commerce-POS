from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import hash_password
from app.dependencies.auth import get_current_user

router = APIRouter(prefix="/users", tags=["Staff & Users"])


def require_owner(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    roles = {str(r).lower() for r in current_user.get("roles", [])}
    if "owner" not in roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the store Owner can manage staff accounts.",
        )
    return current_user


class StaffUserCreateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=120)
    role_name: Literal["staff", "owner"] = "staff"


class StaffUserUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    status: Literal["active", "suspended"] | None = None
    role_name: Literal["staff", "owner"] | None = None
    password: str | None = Field(default=None, min_length=8, max_length=128)


class StaffUserResponse(BaseModel):
    user_id: UUID
    email: str
    full_name: str
    status: str
    roles: list[str]
    created_at: datetime


async def _fetch_staff_user(db: AsyncSession, user_id: UUID) -> StaffUserResponse:
    res = await db.execute(
        text("""
            SELECT
                u.user_id,
                u.email,
                u.full_name,
                u.status,
                u.created_at,
                COALESCE(
                    ARRAY_AGG(DISTINCT r.name) FILTER (WHERE r.name IS NOT NULL),
                    ARRAY[]::text[]
                ) AS roles
            FROM users u
            LEFT JOIN user_roles ur
                ON ur.user_id = u.user_id AND ur.revoked_at IS NULL
            LEFT JOIN roles r
                ON r.role_id = ur.role_id
            WHERE u.user_id = :user_id
              AND u.deleted_at IS NULL
            GROUP BY u.user_id, u.email, u.full_name, u.status, u.created_at
        """),
        {"user_id": user_id},
    )
    row = res.mappings().first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account not found.",
        )
    return StaffUserResponse(
        user_id=row["user_id"],
        email=row["email"],
        full_name=row["full_name"],
        status=row["status"],
        roles=sorted(list(row["roles"] or [])),
        created_at=row["created_at"],
    )


@router.get(
    "",
    response_model=list[StaffUserResponse],
    dependencies=[Depends(require_owner)],
)
async def list_staff_users(
    db: AsyncSession = Depends(get_db),
) -> list[StaffUserResponse]:
    res = await db.execute(
        text("""
            SELECT
                u.user_id,
                u.email,
                u.full_name,
                u.status,
                u.created_at,
                COALESCE(
                    ARRAY_AGG(DISTINCT r.name) FILTER (WHERE r.name IS NOT NULL),
                    ARRAY[]::text[]
                ) AS roles
            FROM users u
            LEFT JOIN user_roles ur
                ON ur.user_id = u.user_id AND ur.revoked_at IS NULL
            LEFT JOIN roles r
                ON r.role_id = ur.role_id
            WHERE u.deleted_at IS NULL
            GROUP BY u.user_id, u.email, u.full_name, u.status, u.created_at
            ORDER BY u.created_at DESC
        """)
    )
    return [
        StaffUserResponse(
            user_id=row["user_id"],
            email=row["email"],
            full_name=row["full_name"],
            status=row["status"],
            roles=sorted(list(row["roles"] or [])),
            created_at=row["created_at"],
        )
        for row in res.mappings().all()
    ]


@router.post(
    "",
    response_model=StaffUserResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_staff_user(
    payload: StaffUserCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_owner),
) -> StaffUserResponse:
    normalized_email = payload.email.strip().lower()

    role_res = await db.execute(
        text("SELECT role_id FROM roles WHERE LOWER(name) = :role_name LIMIT 1"),
        {"role_name": payload.role_name.lower()},
    )
    role_id = role_res.scalar_one_or_none()
    if not role_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Role '{payload.role_name}' is not configured in the database.",
        )

    try:
        user_res = await db.execute(
            text("""
                INSERT INTO users (
                    email,
                    full_name,
                    password_hash,
                    status
                )
                VALUES (
                    :email,
                    :full_name,
                    :password_hash,
                    'active'
                )
                RETURNING user_id
            """),
            {
                "email": normalized_email,
                "full_name": payload.full_name.strip(),
                "password_hash": hash_password(payload.password),
            },
        )
        new_user_id = user_res.scalar_one()

        await db.execute(
            text("""
                INSERT INTO user_roles (user_id, role_id, assigned_by)
                VALUES (:user_id, :role_id, :assigned_by)
            """),
            {
                "user_id": new_user_id,
                "role_id": role_id,
                "assigned_by": current_user["user_id"],
            },
        )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        ) from exc

    return await _fetch_staff_user(db, new_user_id)


@router.patch("/{user_id}", response_model=StaffUserResponse)
async def update_staff_user(
    user_id: UUID,
    payload: StaffUserUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_owner),
) -> StaffUserResponse:
    is_self = str(user_id) == str(current_user["user_id"])
    if is_self and payload.status == "suspended":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot suspend your own Owner account.",
        )
    if is_self and payload.role_name and payload.role_name != "owner":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot remove the Owner role from your own account.",
        )

    existing = await db.execute(
        text("SELECT user_id FROM users WHERE user_id = :user_id AND deleted_at IS NULL"),
        {"user_id": user_id},
    )
    if not existing.first():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account not found.",
        )

    set_clauses: list[str] = ["updated_at = NOW()"]
    params: dict[str, Any] = {"user_id": user_id}

    if payload.full_name is not None:
        set_clauses.append("full_name = :full_name")
        params["full_name"] = payload.full_name.strip()
    if payload.status is not None:
        set_clauses.append("status = :status")
        params["status"] = payload.status
    if payload.password is not None:
        set_clauses.append("password_hash = :password_hash")
        params["password_hash"] = hash_password(payload.password)

    await db.execute(
        text(f"""
            UPDATE users
            SET {", ".join(set_clauses)}
            WHERE user_id = :user_id
        """),
        params,
    )

    if payload.role_name is not None:
        role_res = await db.execute(
            text("SELECT role_id FROM roles WHERE LOWER(name) = :role_name LIMIT 1"),
            {"role_name": payload.role_name.lower()},
        )
        role_id = role_res.scalar_one_or_none()
        if not role_id:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Role '{payload.role_name}' is not configured in the database.",
            )

        await db.execute(
            text("""
                UPDATE user_roles
                SET revoked_at = NOW()
                WHERE user_id = :user_id AND revoked_at IS NULL
            """),
            {"user_id": user_id},
        )
        await db.execute(
            text("""
                INSERT INTO user_roles (user_id, role_id, assigned_by)
                VALUES (:user_id, :role_id, :assigned_by)
            """),
            {
                "user_id": user_id,
                "role_id": role_id,
                "assigned_by": current_user["user_id"],
            },
        )

    await db.commit()
    return await _fetch_staff_user(db, user_id)