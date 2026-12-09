from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies.auth import get_current_user
from app.dependencies.auth import require_permission
from app.schemas.inventory_adjustments import (
    InventoryAdjustmentCreateRequest,
    InventoryAdjustmentListItem,
    InventoryAdjustmentResponse,
)
from app.services.inventory_adjustment_service import (
    create_inventory_adjustment,
    list_inventory_adjustments,
)

router = APIRouter(prefix="/inventory", tags=["Inventory Adjustments"])

@router.post(
    "/adjustments",
    response_model=InventoryAdjustmentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("inventory:adjust"))],
)
async def record_inventory_adjustment(
    payload: InventoryAdjustmentCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await create_inventory_adjustment(db, payload, created_by=current_user["user_id"])

@router.get(
    "/adjustments",
    response_model=list[InventoryAdjustmentListItem],
    dependencies=[Depends(get_current_user)],
)
async def get_inventory_adjustments(
    variant_id: UUID | None = Query(default=None),
    movement_type: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
):
    return await list_inventory_adjustments(
        db,
        variant_id=variant_id,
        movement_type=movement_type,
        limit=limit,
        offset=offset,
    )