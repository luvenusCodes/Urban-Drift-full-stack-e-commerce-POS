from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings
from app.core.database import get_db
from app.routers import auth, catalogue, inventory, mpesa, notifications, operations, orders, users
from app.routers.expenses_reports import router as expenses_reports_router
from app.routers.inventory_adjustments import router as inventory_adjustments_router
from app.routers.promotions import router as promotions_router
from app.routers.returns_refunds import router as returns_refunds_router

logger = logging.getLogger(__name__)

DB_LEAK_SIGNATURES = (
    "sqlalchemy",
    "asyncpg",
    "psycopg",
    "mysql",
    "[sql:",
    "sqlstate",
    "detail:",
    "relation \"",
    "column \"",
    "syntax error at or near",
)


async def _sync_returns_rbac() -> None:
    """
    Idempotently ensures return/refund permissions exist in PostgreSQL:
      - owner / admin: returns:read, returns:manage, refunds:process
      - staff: returns:read only (read-only access)
    """
    desired_permissions = {
        "returns:read": "View return requests and 7-day return window alerts",
        "returns:manage": "Approve, reject, or fulfill return and exchange requests",
        "refunds:process": "Issue customer refunds against completed order payments",
    }

    async for db in get_db():
        try:
            cols_res = await db.execute(
                text("""
                    SELECT table_name, column_name
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name IN ('roles', 'permissions', 'role_permissions')
                """)
            )
            schema_cols: dict[str, set[str]] = {}
            for tbl, col in cols_res.all():
                schema_cols.setdefault(tbl, set()).add(col)

            perm_cols = schema_cols.get("permissions", set())
            role_cols = schema_cols.get("roles", set())
            rp_cols = schema_cols.get("role_permissions", set())
            if not perm_cols or not role_cols or not rp_cols:
                return

            perm_pk = "permission_id" if "permission_id" in perm_cols else "id"
            role_pk = "role_id" if "role_id" in role_cols else "id"
            role_key = "code" if "code" in role_cols else "name"
            rp_role_fk = "role_id" if "role_id" in rp_cols else role_pk
            rp_perm_fk = "permission_id" if "permission_id" in rp_cols else perm_pk

            for code, desc in desired_permissions.items():
                insert_cols = ["code"]
                insert_vals = [":code"]
                params: dict[str, str] = {"code": code}

                if "name" in perm_cols:
                    insert_cols.append("name")
                    insert_vals.append(":name")
                    params["name"] = code
                if "description" in perm_cols:
                    insert_cols.append("description")
                    insert_vals.append(":description")
                    params["description"] = desc
                if "module" in perm_cols:
                    insert_cols.append("module")
                    insert_vals.append(":module")
                    params["module"] = "returns"

                await db.execute(
                    text(f"""
                        INSERT INTO permissions ({", ".join(insert_cols)})
                        SELECT {", ".join(insert_vals)}
                        WHERE NOT EXISTS (
                            SELECT 1 FROM permissions WHERE code = :code
                        )
                    """),
                    params,
                )

            await db.execute(
                text(f"""
                    INSERT INTO role_permissions ({rp_role_fk}, {rp_perm_fk})
                    SELECT r.{role_pk}, p.{perm_pk}
                    FROM roles r
                    CROSS JOIN permissions p
                    WHERE LOWER(r.{role_key}) IN ('owner', 'admin')
                      AND p.code IN ('returns:read', 'returns:manage', 'refunds:process')
                      AND NOT EXISTS (
                          SELECT 1 FROM role_permissions rp
                          WHERE rp.{rp_role_fk} = r.{role_pk}
                            AND rp.{rp_perm_fk} = p.{perm_pk}
                      )
                """)
            )

            await db.execute(
                text(f"""
                    INSERT INTO role_permissions ({rp_role_fk}, {rp_perm_fk})
                    SELECT r.{role_pk}, p.{perm_pk}
                    FROM roles r
                    CROSS JOIN permissions p
                    WHERE LOWER(r.{role_key}) = 'staff'
                      AND p.code = 'returns:read'
                      AND NOT EXISTS (
                          SELECT 1 FROM role_permissions rp
                          WHERE rp.{rp_role_fk} = r.{role_pk}
                            AND rp.{rp_perm_fk} = p.{perm_pk}
                      )
                """)
            )

            await db.execute(
                text(f"""
                    DELETE FROM role_permissions rp
                    USING roles r, permissions p
                    WHERE rp.{rp_role_fk} = r.{role_pk}
                      AND rp.{rp_perm_fk} = p.{perm_pk}
                      AND LOWER(r.{role_key}) = 'staff'
                      AND p.code IN ('returns:manage', 'refunds:process')
                """)
            )

            await db.commit()
        except Exception as exc:
            await db.rollback()
            logger.warning("Skipped returns RBAC startup sync: %s", exc)
        break


@asynccontextmanager
async def lifespan(_: FastAPI):
    await _sync_returns_rbac()
    yield


app = FastAPI(
    title="Urban Drift API",
    version="0.1.0",
    description="Backend API for Urban Drift E-Commerce & Retail POS",
    lifespan=lifespan,
)


@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_exception_handler(
    request: Request, exc: SQLAlchemyError
) -> JSONResponse:
    logger.exception("Unhandled database error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={
            "detail": "We are experiencing an unexpected server error. Please try again or contact support."
        },
    )


@app.exception_handler(StarletteHTTPException)
async def sanitized_http_exception_handler(
    request: Request, exc: StarletteHTTPException
) -> JSONResponse:
    detail_str = str(exc.detail or "")
    lowered = detail_str.lower()
    if exc.status_code >= 500 or any(sig in lowered for sig in DB_LEAK_SIGNATURES):
        logger.error(
            "Sanitized internal DB/HTTP error on %s %s (%s): %s",
            request.method,
            request.url.path,
            exc.status_code,
            detail_str,
        )
        return JSONResponse(
            status_code=500,
            content={
                "detail": "A server data error occurred. Please try again or contact support."
            },
            headers=exc.headers,
        )
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
        headers=exc.headers,
    )


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(catalogue.router)
app.include_router(inventory.router)
app.include_router(orders.router)
app.include_router(operations.router)
app.include_router(mpesa.router)
app.include_router(promotions_router)
app.include_router(inventory_adjustments_router)
app.include_router(returns_refunds_router)
app.include_router(expenses_reports_router)
app.include_router(notifications.router)


@app.get("/health", tags=["System"])
async def health_check() -> dict[str, str]:
    return {"status": "ok"}