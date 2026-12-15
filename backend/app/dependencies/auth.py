from collections.abc import Callable
from typing import Any
from uuid import UUID
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.config import settings
from app.core.database import get_db
from app.services.auth_service import get_user_with_rbac

bearer_scheme = HTTPBearer(auto_error=True)
optional_bearer_scheme = HTTPBearer(auto_error=False)

STAFF_RESTRICTED_PREFIXES = (
    "catalog:",
    "catalogue:",
    "products:",
    "inventory:",
    "promotions:",
    "promotion:",
    "expenses:",
    "expense:",
    "refunds:",
)

STAFF_RESTRICTED_EXACT = {
    "returns:manage",
}

STAFF_DEFAULT_READ_PERMISSIONS = (
    "returns:read",
)


def _apply_role_restrictions(user: dict[str, Any]) -> dict[str, Any]:
    roles = {str(r).lower() for r in (user.get("roles") or [])}
    if not ({"owner", "admin"} & roles) and "staff" in roles:
        filtered_perms = [
            p
            for p in (user.get("permissions") or [])
            if str(p).lower() not in STAFF_RESTRICTED_EXACT
            and not any(
                str(p).lower().startswith(prefix)
                for prefix in STAFF_RESTRICTED_PREFIXES
            )
        ]
        existing_lower = {str(p).lower() for p in filtered_perms}
        for default_perm in STAFF_DEFAULT_READ_PERMISSIONS:
            if default_perm not in existing_lower:
                filtered_perms.append(default_perm)
        user = {**user, "permissions": filtered_perms}
    return user


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    token = credentials.credentials
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-AUTHENTICATE": "Bearer"},
    )
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
        user_id_str: str | None = payload.get("sub")
        if not user_id_str:
            raise credentials_exception
        user_id = UUID(user_id_str)
    except (jwt.PyJWTError, ValueError):
        raise credentials_exception

    user = await get_user_with_rbac(db, user_id)
    if not user:
        raise credentials_exception

    return _apply_role_restrictions(user)


async def get_optional_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(optional_bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any] | None:
    if not credentials or not credentials.credentials:
        return None
    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
        user_id_str: str | None = payload.get("sub")
        if not user_id_str:
            return None
        user = await get_user_with_rbac(db, UUID(user_id_str))
        return _apply_role_restrictions(user) if user else None
    except (jwt.PyJWTError, ValueError):
        return None


def require_permission(permission_code: str) -> Callable[..., Any]:
    async def _permission_checker(
        current_user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        roles = {str(r).lower() for r in (current_user.get("roles") or [])}
        if {"owner", "admin"} & roles:
            return current_user
        if permission_code not in current_user["permissions"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permissions: {permission_code}",
            )
        return current_user

    return _permission_checker