from datetime import datetime
from decimal import Decimal
import re
from typing import Any
from uuid import UUID
from pydantic import BaseModel, Field, field_validator

def normalize_kenyan_msisdn(phone: str) -> str:
    digits = re.sub(r"\D", "", phone.strip())
    if digits.startswith("254") and len(digits) == 12 and digits[3] in ("7", "1"):
        return digits
    if digits.startswith("0") and len(digits) == 10 and digits[1] in ("7", "1"):
        return f"254{digits[1:]}"
    if len(digits) == 9 and digits[0] in ("7", "1"):
        return f"254{digits}"
    raise ValueError("Invalid Kenyan phone number. Expected format: 07xxxxxxxx, 01xxxxxxxx, or 2547xxxxxxxx.")

class StkPushInitiateRequest(BaseModel):
    order_id: UUID
    phone_number: str = Field(min_length=9, max_length=15)
    amount: int | None = Field(default=None, gt=0, description="Defaults to remaining unpaid order balance if omitted.")

    @field_validator("phone_number")
    @classmethod
    def validate_msisdn(cls, v: str) -> str:
        return normalize_kenyan_msisdn(v)

class StkPushInitiateResponse(BaseModel):
    payment_id: UUID
    order_id: UUID
    phone_number: str
    amount: Decimal
    status: str
    checkout_request_id: str
    merchant_request_id: str
    customer_message: str

class StkCallbackAck(BaseModel):
    ResultCode: int = 0
    ResultDesc: str = "Accepted"

class MpesaPaymentStatusResponse(BaseModel):
    payment_id: UUID
    order_id: UUID
    payment_method: str
    amount: Decimal
    status: str
    external_reference: str | None
    paid_at: datetime | None
    created_at: datetime