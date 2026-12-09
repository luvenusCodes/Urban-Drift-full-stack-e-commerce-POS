from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

DiscountType = Literal["percentage", "fixed_amount"]


class PromotionCreate(BaseModel):
    code: str = Field(..., min_length=1, max_length=50)
    description: str | None = Field(default=None, max_length=500)
    discount_type: DiscountType
    discount_value: int = Field(..., gt=0)
    min_order_amount: int = Field(default=0, ge=0)
    max_uses_total: int | None = Field(default=None, gt=0)
    max_uses_per_user: int | None = Field(default=None, gt=0)
    starts_at: datetime | None = None
    expires_at: datetime | None = None
    is_active: bool = True

    @field_validator("code")
    @classmethod
    def normalize_code(cls, v: str) -> str:
        cleaned = v.strip().upper()
        if not cleaned:
            raise ValueError("Promotion code cannot be blank.")
        return cleaned


class PromotionUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=1, max_length=50)
    description: str | None = Field(default=None, max_length=500)
    discount_type: DiscountType | None = None
    discount_value: int | None = Field(default=None, gt=0)
    min_order_amount: int | None = Field(default=None, ge=0)
    max_uses_total: int | None = Field(default=None, gt=0)
    max_uses_per_user: int | None = Field(default=None, gt=0)
    starts_at: datetime | None = None
    expires_at: datetime | None = None
    is_active: bool | None = None


class PromotionResponse(BaseModel):
    promotion_id: UUID
    code: str
    description: str | None
    discount_type: str
    discount_value: Decimal
    min_order_amount: Decimal
    max_uses_total: int | None
    max_uses_per_user: int | None
    current_uses: int
    starts_at: datetime
    expires_at: datetime | None
    is_active: bool
    created_by: UUID | None
    created_at: datetime
    updated_at: datetime


class PromotionValidateRequest(BaseModel):
    code: str = Field(..., min_length=1, max_length=50)
    order_subtotal: int = Field(..., ge=0)


class PromotionValidateResponse(BaseModel):
    valid: bool
    promotion_id: UUID
    code: str
    discount_type: str
    discount_value: Decimal
    discount_applied: Decimal
    final_subtotal: Decimal


# Aliases for backward compatibility with existing router imports
PromotionCreateRequest = PromotionCreate
PromotionUpdateRequest = PromotionUpdate