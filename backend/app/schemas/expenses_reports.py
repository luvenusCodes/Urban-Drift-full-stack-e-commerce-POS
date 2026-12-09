from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

ExpensePaymentMethod = Literal["mpesa", "cash", "bank_transfer", "card"]
ExpenseStatus = Literal["recorded", "voided"]


class ExpenseCategoryCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Category name cannot be blank.")
        return cleaned


class ExpenseCategoryResponse(BaseModel):
    expense_category_id: UUID
    name: str
    description: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class ExpenseCreateRequest(BaseModel):
    expense_category_id: UUID
    title: str = Field(..., min_length=1, max_length=200)
    amount: int = Field(..., gt=0)
    payment_method: ExpensePaymentMethod
    receipt_reference: str | None = Field(default=None, max_length=120)
    incurred_date: date | None = None
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Expense title cannot be blank.")
        return cleaned


class ExpenseVoidRequest(BaseModel):
    void_reason: str = Field(..., min_length=1, max_length=500)

    @field_validator("void_reason")
    @classmethod
    def clean_void_reason(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("void_reason cannot be blank.")
        return cleaned


class ExpenseResponse(BaseModel):
    expense_id: UUID
    expense_category_id: UUID
    category_name: str
    title: str
    amount: Decimal
    payment_method: ExpensePaymentMethod
    receipt_reference: str | None
    incurred_date: date
    notes: str | None
    status: ExpenseStatus
    void_reason: str | None
    voided_by: UUID | None
    voided_at: datetime | None
    recorded_by: UUID
    created_at: datetime
    updated_at: datetime


class ExpenseCategoryBreakdown(BaseModel):
    expense_category_id: UUID
    category_name: str
    total_amount: Decimal


class MonthlyPnLResponse(BaseModel):
    period: str
    start_date: date
    end_date: date
    orders_count: int
    gross_sales: Decimal
    discounts_total: Decimal
    delivery_fees_collected: Decimal
    refunds_total: Decimal
    net_revenue: Decimal
    estimated_cogs: Decimal
    gross_profit: Decimal
    operating_expenses: Decimal
    net_profit: Decimal
    expenses_by_category: list[ExpenseCategoryBreakdown] = []