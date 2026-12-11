from typing import Any
from uuid import UUID
from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.dependencies.auth import get_optional_current_user, require_permission
from app.schemas.operations import (
    ExpenseCategoryCreate,
    ExpenseCategoryResponse,
    ExpenseCreate,
    ExpenseResponse,
    ExpenseVoidRequest,
    MonthlyPnlRow,
    RefundCreate,
    RefundResponse,
    ReturnRequestCreate,
    ReturnRequestResponse,
    ReturnReviewUpdate,
)
from app.services.operations_service import (
    create_return_request_atomic,
    process_refund_atomic,
    record_expense,
    review_return_request,
    void_expense_record,
)

router = APIRouter(tags=["Returns, Refunds, Expenses & Reports"])

# -- Returns --
@router.post(
    "/returns",
    response_model=ReturnRequestResponse,
    status_code=status.HTTP_201_CREATED,
)
async def submit_return_request(
    payload: ReturnRequestCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("returns:manage")),
) -> ReturnRequestResponse:
    return await create_return_request_atomic(db, payload, requested_by=current_user["user_id"])

@router.patch("/returns/{return_id}/review", response_model=ReturnRequestResponse)
async def review_return(
    return_id: UUID,
    payload: ReturnReviewUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("returns:manage")),
) -> ReturnRequestResponse:
    return await review_return_request(db, return_id, payload, reviewed_by=current_user["user_id"])

class CustomerOrderReturnItem(BaseModel):
    order_item_id: UUID
    quantity_returned: int = Field(gt=0)
    item_condition: str = Field(default="like_new")

class CustomerOrderReturnCreate(BaseModel):
    reason: str = Field(min_length=3, max_length=500)
    contact: str | None = None
    items: list[CustomerOrderReturnItem] = Field(min_length=1)

@router.post(
        "/orders/{order_id}/returns",
        response_model=ReturnRequestResponse,
        status_code=status.HTTP_201_CREATED,
)
async def submit_customer_order_return(
    order_id: UUID,
    payload: CustomerOrderReturnCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] | None = Depends(get_optional_current_user),
) -> ReturnRequestResponse:
    order_res = await db.execute(
        text(""" 
            SELECT order_id, status, customer_email, customer_phone, created_by
            FROM orders
            WHERE order_id = :order_id
        """),
        {"order_id": order_id},
    )
    order_row = order_res.mappings().first()
    if not order_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Returns can only be requested for paid or completed orders.",
        )

    authorized = False
    if current_user:
        user_email = (current_user.get("email") or "").strip().lower()
        order_email = (order_row["customer_email"] or "").strip().lower()
        if (
            (user_email and order_email and user_email == order_email)
            or order_row["created_by"] == current_user["user_id"]
            or "returns:manage" in current_user.get("permissions", [])
        ): 
            authorized = True

    if not authorized and payload.contact:
        cleaned = payload.contact.strip().lower()
        order_email = (order_row["customer_email"] or "").strip().lower()
        contact_digits = "".join(ch for ch in payload.contact if ch.isdigit())[-9:]
        order_digits = "".join(ch for ch in (order_row["customer_phone"] or "") if ch.isdigit())[-9:]
        if (order_email and cleaned == order_email) or (
            contact_digits and order_digits and contact_digits == order_digits
        ):
            authorized = True

    if not authorized:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to submit a return for this order.",
        )

    requested_by = (
        current_user["user_id"]
        if current_user
        else order_row["created_by"]
    )
    if not requested_by:
        fallback_admin = await db.execute(
            text("SELECT user_id FROM users ORDER BY created_at ASC LIMIT 1")
        )
        requested_by = fallback_admin.scalar_one()

    return_payload = ReturnRequestCreate(
        order_id=order_id,
        reason=payload.reason.strip(),
        items=[
            {
                "order_item_id": item.order_item_id,
                "quantity_returned": item.quantity_returned,
                "item_condition": item.item_condition,
            }
            for item in payload.items
        ],
    )
    return await create_return_request_atomic(
        db, return_payload, requested_by=requested_by
    )

# -- Refunds --
@router.post(
    "/refunds",
    response_model=RefundResponse,
    status_code=status.HTTP_201_CREATED,
)
async def issue_refund(
    payload: RefundCreate,
    db: AsyncSession= Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("refunds:process")),
) -> RefundResponse:
    return await process_refund_atomic(db, payload, processed_by=current_user["user_id"])

# -- Expense Categories & Expenses --
@router.get("/expenses/categories", response_model=list[ExpenseCategoryResponse])
async def list_expense_categories(
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("expenses:read")),
) -> list[ExpenseCategoryResponse]:
    res = await db.execute(
        text(""" 
            SELECT expense_category_id, name, description, is_active, created_at
            FROM expense_categories
            WHERE is_active = TRUE
            ORDER BY name ASC
        """)
    )
    return [ExpenseCategoryResponse(**dict(r)) for r in res.mappings().all()]

@router.post(
    "/expenses/categories",
    response_model=ExpenseCategoryResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_expense_category(
    payload: ExpenseCategoryCreate,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("expenses:create")),
) -> ExpenseCategoryResponse:
    try:
        res = await db.execute(
            text(""" 
                INSERT INTO expense_categories (name, description, is_active)
                VALUES (:name, :description, :is_active)
                RETURNING expense_category_id, name, description, is_active, created_at
            """),
            payload.model_dump(),
        )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Expense category name already exists.",
        ) from exc

    return ExpenseCategoryResponse(**dict(res.mappings().one()))

@router.get("/expenses", response_model=list[ExpenseResponse])
@router.get("/expense", response_model=list[ExpenseResponse])
async def list_expenses(
    include_voided: bool = False,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("expenses:read")),
) -> list[ExpenseResponse]:
    sql = """ 
        SELECT e.expense_id, e.expense_category_id, ec.name AS category_name,
                e.title, e.amount, e.payment_method, e.receipt_reference,
                e.incurred_date, e.notes, e.status, e.void_reason,
                e.voided_by, e.voided_at, e.recorded_by, e.created_at
        FROM expenses e
        JOIN expense_categories ec ON ec.expense_category_id = e.expense_category_id
    """
    if not include_voided:
        sql += " WHERE e.status = 'recorded'"
    sql += " ORDER BY e.incurred_date DESC, e.created_at DESC LIMIT :limit"

    res = await db.execute(text(sql), {"limit": min(max(limit, 1), 200)})
    return [ExpenseResponse(**dict(r)) for r in res.mappings().all()]

@router.post(
    "/expenses",
    response_model=ExpenseResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_expense(
    payload: ExpenseCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("expenses:create")),
) -> ExpenseResponse:
    return await record_expense(db, payload, recorded_by=current_user["user_id"])

@router.patch("/expenses/{expense_id}/void", response_model=ExpenseResponse)
async def void_expense(
    expense_id: UUID,
    payload: ExpenseVoidRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("expense:void")),
) -> ExpenseResponse:
    return await void_expense_record(db, expense_id, payload, voided_by=current_user["user_id"])

# -- Financial Reportung (Monthly P&L View) --
@router.get("/reports/monthly-pnl", response_model=list[MonthlyPnlRow])
async def get_monthly_pnl(
    db: AsyncSession = Depends(get_db),
    _: dict[str, Any] = Depends(require_permission("reports:financial")),
) -> list[MonthlyPnlRow]:
    res = await db.execute(
        text(""" 
            SELECT month_start, order_count, gross_revenue, total_refunds,
                    net_revenue, net_cogs, gross_profit, operating_expenses, net_profit
            FROM v_monthly_pnl
            ORDER BY month_start DESC
        """)
    )
    return [MonthlyPnlRow(**dict(r)) for r in res.mappings().all()]