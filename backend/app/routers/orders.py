from typing import Any
from uuid import UUID
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.dependencies.auth import (
    get_current_user,
    get_optional_current_user,
    require_permission,
)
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


def _normalize_phone_digits(raw: str | None) -> str:
    if not raw:
        return ""
    digits = "".join(ch for ch in raw if ch.isdigit())
    if digits.startswith("254") and len(digits) == 12:
        return digits
    if digits.startswith("0") and len(digits) == 10:
        return f"254{digits[1:]}"
    if digits and digits[0] in ("7", "1") and len(digits) == 9:
        return f"254{digits}"
    return digits


@router.post(
    "",
    response_model=OrderResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_order(
    payload: OrderCreate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] | None = Depends(get_optional_current_user),
) -> OrderResponse:
    if payload.channel == "in_store":
        if not current_user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required for in-store POS orders.",
            )
        if "orders:create_in_store" not in current_user.get("permissions", []):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Missing required permissions: orders:create_in_store",
            )

    created_by = current_user["user_id"] if current_user else None
    order = await create_order_atomic(db, payload, created_by=created_by)
    background_tasks.add_task(
        notify_order_created,
        customer_email=order.customer_email or "",
        customer_phone=order.customer_phone,
        customer_name=order.customer_name,
        order_number=order.order_number,
        total_amount=order.total_amount,
        subtotal_amount=order.subtotal_amount,
        discount_amount=order.discount_amount,
        delivery_fee=order.delivery_fee,
        handoff_method=payload.handoff_method,
        delivery_address=order.delivery_town_or_county,
        items=[item.model_dump() for item in order.items],
    )
    return order


@router.get("/lookup", response_model=OrderResponse)
async def lookup_guest_order(
    order_number: str = Query(..., min_length=3, max_length=64),
    contact: str = Query(..., min_length=3, max_length=255),
    db: AsyncSession = Depends(get_db),
) -> OrderResponse:
    res = await db.execute(
        text("""
            SELECT order_id, customer_email, customer_phone
            FROM orders
            WHERE UPPER(order_number) = UPPER(:order_number)
            LIMIT 1
        """),
        {"order_number": order_number.strip()},
    )
    row = res.mappings().first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No order found with that order number.",
        )

    cleaned_contact = contact.strip().lower()
    order_email = (row["customer_email"] or "").strip().lower()
    contact_digits = _normalize_phone_digits(contact)
    order_digits = _normalize_phone_digits(row["customer_phone"])

    email_matches = bool(order_email and cleaned_contact == order_email)
    phone_matches = bool(
        contact_digits and order_digits and contact_digits == order_digits
    )

    if not (email_matches or phone_matches):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The phone number or email does not match this order.",
        )

    detail = await get_order_detail(db, row["order_id"])
    assert detail is not None
    return detail


@router.get("", response_model=list[OrderResponse])
async def list_orders(
    status_filter: OrderStatus | None = None,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("orders:read")),
) -> list[OrderResponse]:
    sql = "SELECT order_id FROM orders"
    params: dict[str, Any] = {"limit": min(max(limit, 1), 200)}
    if status_filter:
        sql += " WHERE status = :status"
        params["status"] = status_filter
    else:
        sql += " WHERE status IN ('paid', 'processing', 'ready_for_pickup', 'out_for_delivery', 'completed')"
    sql += " ORDER BY placed_at DESC LIMIT :limit"

    res = await db.execute(text(sql), params)
    orders: list[OrderResponse] = []
    for row in res.mappings().all():
        detail = await get_order_detail(db, row["order_id"])
        if detail:
            orders.append(detail)
    return orders


@router.get("/my", response_model=list[OrderResponse])
async def list_my_orders(
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[OrderResponse]:
    email = (current_user.get("email") or "").strip().lower()
    user_id = current_user["user_id"]

    if email:
        sql = """
            SELECT order_id
            FROM orders
            WHERE LOWER(customer_email) = :email
               OR created_by = :user_id
            ORDER BY placed_at DESC
            LIMIT :limit
        """
        params: dict[str, Any] = {
            "email": email,
            "user_id": user_id,
            "limit": min(max(limit, 1), 200),
        }
    else:
        sql = """
            SELECT order_id
            FROM orders
            WHERE created_by = :user_id
            ORDER BY placed_at DESC
            LIMIT :limit
        """
        params = {
            "user_id": user_id,
            "limit": min(max(limit, 1), 200),
        }

    res = await db.execute(text(sql), params)
    orders: list[OrderResponse] = []
    for row in res.mappings().all():
        detail = await get_order_detail(db, row["order_id"])
        if detail:
            orders.append(detail)
    return orders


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