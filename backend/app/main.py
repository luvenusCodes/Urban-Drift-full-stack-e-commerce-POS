from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import settings
from app.core.database import get_db
from app.routers import auth, catalogue, inventory, mpesa, notifications, operations, orders, users
from app.routers.expenses_reports import router as expenses_reports_router
from app.routers.inventory_adjustments import router as inventory_adjustments_router
from app.routers.promotions import router as promotions_router
from app.routers.returns_refunds import router as returns_refunds_router

logger = logging.getLogger(__name__)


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
                    SELECT column_name
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'permissions'
                """)
            )
            perm_cols = {row[0] for row in cols_res.all()}
            if not perm_cols:
                return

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
                        VALUES ({", ".join(insert_vals)})
                        ON CONFLICT (code) DO NOTHING
                    """),
                    params,
                )

            # Grant full return & refund processing permissions to owner and admin
            await db.execute(
                text("""
                    INSERT INTO role_permissions (role_id, permission_id)
                    SELECT r.role_id, p.permission_id
                    FROM roles r
                    CROSS JOIN permissions p
                    WHERE LOWER(r.name) IN ('owner', 'admin')
                      AND p.code IN ('returns:read', 'returns:manage', 'refunds:process')
                    ON CONFLICT DO NOTHING
                """)
            )

            # Grant read-only return visibility to staff
            await db.execute(
                text("""
                    INSERT INTO role_permissions (role_id, permission_id)
                    SELECT r.role_id, p.permission_id
                    FROM roles r
                    CROSS JOIN permissions p
                    WHERE LOWER(r.name) = 'staff'
                      AND p.code = 'returns:read'
                    ON CONFLICT DO NOTHING
                """)
            )

            # Ensure staff role does not hold return approval or refund disbursement permissions
            await db.execute(
                text("""
                    DELETE FROM role_permissions rp
                    USING roles r, permissions p
                    WHERE rp.role_id = r.role_id
                      AND rp.permission_id = p.permission_id
                      AND LOWER(r.name) = 'staff'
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
    logger.exception("Unhandled database error on %s, %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={
            "detail": "A server data error ocurred. Please try again or contact support."
        },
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