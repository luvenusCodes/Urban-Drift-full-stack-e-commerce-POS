from typing import Any
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.dependencies.auth import require_permission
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
    _: dict[str, Any] = Depends(require_permission("expense:read")),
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