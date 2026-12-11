from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.routers import auth, catalogue, inventory, mpesa, operations, orders, users

from app.routers.promotions import router as promotions_router
from app.routers.inventory_adjustments import router as inventory_adjustments_router
from app.routers.returns_refunds import router as returns_refunds_router
from app.routers.expenses_reports import router as expenses_reports_router

app = FastAPI(
    title="Urban Drift API",
    version="0.1.0",
    description="Backend API for Urban Drift E-Commerce & Retail POS",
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


@app.get("/health", tags=["System"])
async def health_check() -> dict[str, str]:
    return {"status": "ok"}