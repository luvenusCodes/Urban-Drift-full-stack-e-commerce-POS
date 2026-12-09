from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, Field, field_validator

ReturnStatus = Literal["requested", "approved", "rejected", "completed"]
ItemCondition = Literal["sellable", "damaged"]
RefundMethod = Literal["mpesa", "cash", "bank_transfer"]
ExpensePaymentMethod = Literal["mpesa", "cash", "bank_transfer", "card"]
ExpenseStatus = Literal["recorded", "voided"]

# -- Returns & Return Items --
class ReturnItemCreate(BaseModel):
    order_item_id: UUID
    quantity: int = Field(gt=0)
    item_condition: ItemCondition = "sellable"
    restocked: bool = True

    @field_validator("restocked")
    @classmethod
    def enforce_condition_restock_rule(cls, v: bool, info) -> bool:
        if info.data.get("item_condition") == "damaged" and v:
            raise ValueError("Damaged items cannot have restocked=True.")
        return v

class ReturnRequestCreate(BaseModel):
    order_id: UUID
    reason: str = Field(min_length=1, max_length=1000)
    items: list[ReturnItemCreate] = Field(min_length=1)

    @field_validator("reason")
    @classmethod
    def strip_reason(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("reason cannot be blank")
        return cleaned

class ReturnReviewUpdate(BaseModel):
    status: Literal["approved", "rejected", "completed"]
    resolution_notes: str | None = None

class ReturnItemResponse(BaseModel):
    return_item_id: UUID
    return_id: UUID
    order_item_id: UUID
    quantity: int
    item_condition: ItemCondition
    restocked: bool
    created_at: datetime

class ReturnRequestResponse(BaseModel):
    return_id: UUID
    order_id: UUID
    requested_by: UUID | None
    status: ReturnStatus
    reason: str
    resolution_notes: str | None
    reviewed_by: UUID | None
    reviewed_at: datetime | None
    created_at: datetime
    items: list[ReturnItemResponse] =[]

# -- Refunds --
class RefundCreate(BaseModel):
    order_id: UUID
    payment_id: UUID
    return_id: UUID | None
    amount: int = Field(gt=0)
    refund_method: RefundMethod
    external_reference: str | None = Field(default=None, max_length=120)
    reason: str = Field(min_length=1, max_length=1000)

    @field_validator("reason")
    @classmethod
    def strip_refund_reason(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("reason cannot be blank")
        return cleaned

class RefundResponse(BaseModel):
    refund_id: UUID
    order_id: UUID
    payment_id: UUID
    return_id: UUID | None
    amount: Decimal
    refund_method: RefundMethod
    external_reference: str | None
    reason: str
    processed_by: UUID
    refunded_at: datetime

# -- Expense Categories & Operating Expenses
class ExpenseCategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_lenght=120)
    description: str | None = None
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def strip_cat_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("name cannot be blank")
        return cleaned

class ExpenseCategoryResponse(BaseModel):
    expense_category_id: UUID
    name: str
    description: str | None
    is_active: bool
    created_at: datetime

class ExpenseCreate(BaseModel):
    expense_category_id: UUID
    title: str = Field(min_length=1, max_length=100)
    amount: int = Field(gt=0)
    payment_method: ExpensePaymentMethod
    receipt_reference: str | None = Field(default=None, max_length=120)
    incurred_date: date
    notes: str | None = None

    @field_validator("title")
    @classmethod
    def strip_title(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("title cannot be blank")
        return cleaned

class ExpenseVoidRequest(BaseModel):
    void_reason: str = Field(min_length=1, max_length=500)

    @field_validator("void_reason")
    @classmethod
    def strip_void_reason(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("void_reason cannot be blank")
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

# -- Fiancial Reporting (v_monthly_pnl) --
class MonthlyPnlRow(BaseModel):
    month_start: date | None
    order_count: int | None
    gross_revenue: Decimal | None
    total_refunds: Decimal | None
    net_revenue: Decimal | None
    net_cogs: Decimal | None
    gross_profit: Decimal | None
    operating_expenses: Decimal | None
    net_profit: Decimal | None