from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

ReturnStatus = Literal["requested", "approved", "rejected", "completed"]
ItemCondition = Literal["sellable", "damaged"]
RefundMethod = Literal["mpesa", "cash", "bank_transfer"]

class ReturnItemCreate(BaseModel):
    order_item_id: UUID
    quantity: int = Field(..., gt=0)
    item_condition: ItemCondition = "sellable"
    restock: bool = True

    @model_validator(mode="after")
    def validate_restock_condition(self) -> "ReturnItemCreate":
        if self.item_condition != "sellable":
            self.restock = False
        return self

class ReturnRequestCreate(BaseModel):
    reason: str = Field(..., min_length=1, max_length=1000)
    resolution_notes: str | None = Field(default=None, max_length=1000)
    auto_approve: bool = False
    items: list[ReturnItemCreate] = Field(..., min_length=1)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("reason cannot be blank.")
        return cleaned

class ReturnReviewUpdate(BaseModel):
    status: Literal["approved", "rejected", "completed"]
    resolution_notes: str | None = Field(default=None, max_length=1000)
    restock_sellable_items: bool = True

class ReturnItemResponse(BaseModel):
    return_item_id: UUID
    return_id: UUID
    order_item_id: UUID
    sku_snapshot: str
    product_name_snapshot: str
    variant_name_snapshot: str
    quantity: int
    item_condition: ItemCondition
    restocked: bool
    created_at: datetime

class ReturnRequestResponse(BaseModel):
    return_id: UUID
    order_id: UUID
    order_number: str
    requested_by: UUID | None
    status: ReturnStatus
    reason: str
    resolution_notes: str | None
    reviewed_by: UUID | None
    reviewed_at: datetime | None
    created_at: datetime
    updated_at: datetime
    items: list[ReturnItemResponse] = []

class RefundCreateRequest(BaseModel):
    payment_id: UUID | None = None
    return_id: UUID | None = None
    amount: int = Field(..., gt=0)
    refund_method: RefundMethod
    external_reference: str | None = Field(default=None, max_length=120) 
    reason: str = Field(..., min_length=1, max_length=1000)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("reason cannot be blank.")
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