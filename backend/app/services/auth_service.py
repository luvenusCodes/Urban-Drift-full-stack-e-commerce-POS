import logging
from typing import Any
from uuid import UUID
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.security import hash_password, verify_password

logger = logging.getLogger(__name__)


async def log_login_attempt(
    db: AsyncSession,
    *,
    attempted_email: str,
    user_id: UUID | None,
    outcome: str,
    failure_reason: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> None:
    query = text("""
        INSERT INTO login_history (
            user_id,
            attempted_email,
            outcome,
            failure_reason,
            ip_address,
            user_agent
        )
        VALUES (
            :user_id,
            :attempted_email,
            :outcome,
            :failure_reason,
            CAST(:ip_address AS inet),
            :user_agent
        )
    """)
    try:
        async with db.begin_nested():
            await db.execute(
                query,
                {
                    "user_id": user_id,
                    "attempted_email": attempted_email.strip().lower(),
                    "outcome": outcome,
                    "failure_reason": failure_reason,
                    "ip_address": ip_address,
                    "user_agent": user_agent,
                },
            )
        await db.commit()
    except Exception as exc:
        logger.warning(
            "Failed to record login_history (email=%s, outcome=%s): %s",
            attempted_email,
            outcome,
            exc,
        )

async def register_customer(
        db: AsyncSession,
        *,
        full_name: str,
        email: str,
        password: str,
) -> dict[str, Any]:
    normalized_email = email.strip().lower()
    clean_name = full_name.strip()

    existing = await db.execute(
        text(""" 
            SELECT user_id
            FROM users
            WHERE LOWER(email) = :email
                AND deleted_at IS NULL
            LIMIT 1
        """),
        {"email": normalized_email},
    )
    if existing.first():
        raise ValueError("An account with this email already exists")

    password_hash = hash_password(password)

    created = await db.execute(
        text(""" 
            INSERT INTO users (email, full_name, password_hash, status)
            VALUES (:email, :full_name, :password_hash, 'active')
            RETURNING user_id, email, full_name, status
        """),
        {
            "email": normalized_email,
            "full_name": clean_name,
            "password_hash": password_hash,
        },
    )
    user = dict(created.mappings().one())

    await db.execute(
        text(""" 
            INSERT INTO user_roles (user_id, role_id)
            SELECT :user_id, role_id
            FROM roles
            WHERE LOWER(name) = 'customer'
            LIMIT 1
        """),
        {"user_id": user["user_id"]},
    )

    await db.commit()
    return user

async def authenticate_user(
    db: AsyncSession,
    *,
    email: str,
    password: str,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any] | None:
    normalized_email = email.strip().lower()

    result = await db.execute(
        text("""
            SELECT user_id, email, full_name, password_hash, status
            FROM users
            WHERE email = :email
              AND deleted_at IS NULL
        """),
        {"email": normalized_email},
    )
    user = result.mappings().first()

    if not user:
        await log_login_attempt(
            db,
            attempted_email=normalized_email,
            user_id=None,
            outcome="invalid_credentials",
            failure_reason="user_not_found",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return None

    if user["status"] != "active":
        status_value = (user["status"] or "").lower()
        outcome = (
            "account_suspended"
            if status_value == "suspended"
            else "account_deactivated"
        )
        await log_login_attempt(
            db,
            attempted_email=normalized_email,
            user_id=user["user_id"],
            outcome=outcome,
            failure_reason=f"account_{status_value}",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return None

    if not verify_password(password, user["password_hash"]):
        await log_login_attempt(
            db,
            attempted_email=normalized_email,
            user_id=user["user_id"],
            outcome="invalid_credentials",
            failure_reason="invalid_password",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return None

    # Record successful login audit in login_history
    await log_login_attempt(
        db,
        attempted_email=normalized_email,
        user_id=user["user_id"],
        outcome="success",
        failure_reason=None,
        ip_address=ip_address,
        user_agent=user_agent,
    )

    return dict(user)


async def get_user_with_rbac(db: AsyncSession, user_id: UUID) -> dict[str, Any] | None:
    user_res = await db.execute(
        text("""
            SELECT user_id, email, full_name, status
            FROM users
            WHERE user_id = :user_id
              AND deleted_at IS NULL
        """),
        {"user_id": user_id},
    )
    user = user_res.mappings().first()
    if not user or user["status"] != "active":
        return None

    rbac_res = await db.execute(
        text("""
            SELECT DISTINCT
                r.name AS role_name,
                p.code AS permission_code
            FROM user_roles ur
            JOIN roles r ON r.role_id = ur.role_id
            LEFT JOIN role_permissions rp ON rp.role_id = r.role_id
            LEFT JOIN permissions p ON p.permission_id = rp.permission_id
            WHERE ur.user_id = :user_id
              AND ur.revoked_at IS NULL
        """),
        {"user_id": user_id},
    )
    rows = rbac_res.mappings().all()

    roles = sorted({row["role_name"] for row in rows if row["role_name"]})
    permissions = sorted({row["permission_code"] for row in rows if row["permission_code"]})

    return {
        "user_id": user["user_id"],
        "email": user["email"],
        "full_name": user["full_name"],
        "roles": roles,
        "permissions": permissions,
    }