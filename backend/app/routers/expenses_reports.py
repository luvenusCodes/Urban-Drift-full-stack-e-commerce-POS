from datetime import date
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies.auth import require_permission
from app.schemas.expenses_reports import (
    ExpenseCategoryCreate,
    ExpenseCategoryResponse,
    ExpenseCreateRequest,
    ExpenseResponse,
    ExpenseStatus,
    ExpenseVoidRequest,
    MonthlyPnLResponse,
)
from app.services.bi_forecast_service import (
    answer_bi_question,
    generate_business_intelligence,
)
from app.services.expenses_reports_service import (
    create_expense,
    create_expense_category,
    get_monthly_pnl,
    list_all_monthly_pnl,
    list_expense_categories,
    list_expenses,
    void_expense,
)

router = APIRouter(tags=["Expenses & Financial Reports"])


def _require_owner_or_admin(
    current_user: dict[str, Any] = Depends(require_permission("report:financial")),
) -> dict[str, Any]:
    roles = {str(r).lower() for r in (current_user.get("roles") or [])}
    if not ({"owner", "admin"} & roles):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="AI Business Intelligence is restricted to Store Owners and Admins.",
        )
    return current_user


class BiQuestionRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=500)
    horizon_days: int = Field(default=14, ge=7, le=60)


@router.post(
    "/expense-categories",
    response_model=ExpenseCategoryResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("expenses:create"))],
)
@router.post(
    "/expenses/categories",
    response_model=ExpenseCategoryResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("expenses:create"))],
)
async def add_expense_category(
    payload: ExpenseCategoryCreate,
    db: AsyncSession = Depends(get_db),
) -> ExpenseCategoryResponse:
    return await create_expense_category(db, payload)


@router.get(
    "/expense-categories",
    response_model=list[ExpenseCategoryResponse],
    dependencies=[Depends(require_permission("expenses:read"))],
)
@router.get(
    "/expenses/categories",
    response_model=list[ExpenseCategoryResponse],
    dependencies=[Depends(require_permission("expenses:read"))],
)
async def get_expense_categories(
    active_only: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
) -> list[ExpenseCategoryResponse]:
    return await list_expense_categories(db, active_only=active_only)


@router.post(
    "/expenses",
    response_model=ExpenseResponse,
    status_code=status.HTTP_201_CREATED,
)
async def record_expense(
    payload: ExpenseCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("expenses:create")),
) -> ExpenseResponse:
    return await create_expense(db, payload, recorded_by=current_user["user_id"])


@router.get(
    "/expenses",
    response_model=list[ExpenseResponse],
    dependencies=[Depends(require_permission("expenses:read"))],
)
async def get_expenses(
    category_id: UUID | None = Query(default=None),
    status_filter: ExpenseStatus | None = Query(default=None),
    include_voided: bool = Query(default=True),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[ExpenseResponse]:
    return await list_expenses(
        db,
        category_id=category_id,
        status_filter=status_filter,
        include_voided=include_voided,
        start_date=start_date,
        end_date=end_date,
        limit=limit,
        offset=offset,
    )


@router.patch(
    "/expenses/{expense_id}/void",
    response_model=ExpenseResponse,
)
async def void_recorded_expense(
    expense_id: UUID,
    payload: ExpenseVoidRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_permission("expenses:void")),
) -> ExpenseResponse:
    return await void_expense(db, expense_id, payload, voided_by=current_user["user_id"])


@router.get(
    "/reports/pnl",
    response_model=MonthlyPnLResponse,
    dependencies=[Depends(require_permission("report:financial"))],
)
async def monthly_profit_and_loss(
    year: int = Query(..., ge=2020, le=2100),
    month: int = Query(..., ge=1, le=12),
    db: AsyncSession = Depends(get_db),
) -> MonthlyPnLResponse:
    return await get_monthly_pnl(db, year=year, month=month)


@router.get(
    "/reports/monthly-pnl",
    dependencies=[Depends(require_permission("report:financial"))],
)
async def all_monthly_profit_and_loss(
    months_back: int = Query(default=12, ge=1, le=36),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    return await list_all_monthly_pnl(db, months_back=months_back)


@router.get(
    "/reports/ai-intelligence",
    dependencies=[Depends(_require_owner_or_admin)],
)
async def get_ai_business_intelligence(
    horizon_days: int = Query(default=14, ge=7, le=60),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await generate_business_intelligence(db, horizon_days=horizon_days)


@router.post(
    "/reports/ai-intelligence/ask",
    dependencies=[Depends(_require_owner_or_admin)],
)
async def ask_ai_business_intelligence(
    payload: BiQuestionRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await answer_bi_question(
        db,
        question=payload.question,
        horizon_days=payload.horizon_days,
    )