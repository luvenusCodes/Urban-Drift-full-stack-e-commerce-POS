from typing import Any
from uuid import UUID
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.dependencies.auth import require_permission, get_current_user
from app.schemas.orders import (
    DeliveryResponse,
    DeliveryUpdate,
    OrderCreate,
    OrderResponse,
    OrderStatus,
    OrderStatusUpdate,
    PaymentRecordCreate,
    PaymentResponse,
)
from app.services.notifications import (
    notify_order_created,
    notify_order_status_update,
)
from app.services.order_service import (
    create_order_atomic,
    get_order_detail,
    record_order_payment,
    update_order_delivery,
)

router = APIRouter(prefix="/orders", tags=["Orders, Payments & Deliveries"])


@router.post(
    "",
    response_model=OrderResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_order(
    payload: OrderCreate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(
        require_permission("orders:create_in_store")
    ),
) -> OrderResponse:
    order = await create_order_atomic(
        db, payload, created_by=current_user["user_id"]
    )
    background_tasks.add_task(
        notify_order_created,
        customer_email=order.customer_email or "",
        customer_phone=order.customer_phone,
        order_number=order.order_number,
        total_amount=order.total_amount,
    )
    return order


@router.get("", response_model=list[OrderResponse])
async def list_orders(
    status_filter: OrderStatus | None = None,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("orders:read")),
) -> list[OrderResponse]:
    sql = """
        SELECT order_id, order_number, channel, customer_name, customer_email,
               customer_phone, delivery_town_or_county, delivery_notes, status,
               subtotal_amount, discount_amount, delivery_fee, total_amount,
               notes, created_by, placed_at
        FROM orders
    """
    params: dict[str, Any] = {"limit": min(max(limit, 1), 200)}
    if status_filter:
        sql += " WHERE status = :status"
        params["status"] = status_filter
    else:
        sql += " WHERE status IN ('paid', 'out_for_delivery', 'completed')"
    sql += " ORDER BY placed_at DESC LIMIT :limit"

    res = await db.execute(text(sql), params)
    return [OrderResponse(**dict(row)) for row in res.mappings().all()]


@router.get("/my", response_model=list[OrderResponse])
async def list_my_orders(
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[OrderResponse]:
    sql = """
        SELECT order_id, order_number, channel, customer_name, customer_email,
               customer_phone, delivery_town_or_county, delivery_notes, status,
               subtotal_amount, discount_amount, delivery_fee, total_amount,
               notes, created_by, placed_at
        FROM orders
        WHERE (customer_email = :email OR created_by = :user_id)
          AND status IN ('paid', 'out_for_delivery', 'completed')
        ORDER BY placed_at DESC
        LIMIT :limit
    """
    res = await db.execute(
        text(sql),
        {
            "email": current_user.get("email"),
            "user_id": current_user["user_id"],
            "limit": min(max(limit, 1), 200),
        },
    )
    return [OrderResponse(**dict(row)) for row in res.mappings().all()]


@router.get("/{order_id}", response_model=OrderResponse)
async def get_order(
    order_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("orders:read")),
) -> OrderResponse:
    order = await get_order_detail(db, order_id)
    if not order:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Order not found."
        )
    return order


@router.patch("/{order_id}/status", response_model=OrderResponse)
async def change_order_status(
    order_id: UUID,
    payload: OrderStatusUpdate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("orders:update_status")),
) -> OrderResponse:
    res = await db.execute(
        text(
            "UPDATE orders SET status = :status, updated_at = NOW() "
            "WHERE order_id = :order_id RETURNING order_id"
        ),
        {"order_id": order_id, "status": payload.status},
    )
    if not res.first():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Order not found."
        )
    await db.commit()

    order = await get_order_detail(db, order_id)
    assert order is not None

    background_tasks.add_task(
        notify_order_status_update,
        customer_email=order.customer_email or "",
        customer_phone=order.customer_phone,
        order_number=order.order_number,
        new_status=order.status,
    )
    return order


@router.post(
    "/{order_id}/payments",
    response_model=PaymentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_payment(
    order_id: UUID,
    payload: PaymentRecordCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(
        require_permission("payments:record_manual")
    ),
) -> PaymentResponse:
    return await record_order_payment(
        db, order_id, payload, recorded_by=current_user["user_id"]
    )


@router.patch("/{order_id}/delivery", response_model=DeliveryResponse)
async def manage_delivery(
    order_id: UUID,
    payload: DeliveryUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(
        require_permission("deliveries:manage")
    ),
) -> DeliveryResponse:
    return await update_order_delivery(
        db, order_id, payload, managed_by=current_user["user_id"]
    )