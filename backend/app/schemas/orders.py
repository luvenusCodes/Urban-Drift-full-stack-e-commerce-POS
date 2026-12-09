from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, Field, field_validator

OrderChannel = Literal["online", "in_store"]
OrderStatus = Literal[
    "pending_payment",
    "paid",
    "processing",
    "ready_for_pickup",
    "out_for_delivery",
    "completed",
    "cancelled",
    "refunded",
]
PaymentMethod = Literal["mpesa_stk", "mpesa_till", "cash", "bank_transfer"]
PaymentStatus = Literal["pending", "completed", "failed", "cancelled"]
HandoffMethod = Literal[
    "shop_pickup",
    "local_rider",
    "parcel_courier",
    "matatu_sac_courier",
]
DeliveryStatus = Literal[
    "pending_outreach",
    "contacted",
    "arranged",
    "dispatched",
    "delivered",
    "failed_delivery",
]


class OrderItemCreate(BaseModel):
    variant_id: UUID
    quantity: int = Field(gt=0)


class OrderCreate(BaseModel):
    channel: OrderChannel = "in_store"
    customer_name: str = Field(min_length=1, max_length=160)
    customer_email: str | None = Field(default=None, max_length=255)
    customer_phone: str | None = Field(default=None, max_length=40)
    delivery_town_or_county: str | None = Field(default=None, max_length=120)
    delivery_notes: str | None = None
    promo_code: str | None = Field(default=None, max_length=50)
    discount_amount: int = Field(default=0, ge=0)
    delivery_fee: int = Field(default=0, ge=0)
    handoff_method: HandoffMethod = "shop_pickup"
    notes: str | None = None
    items: list[OrderItemCreate] = Field(min_length=1)

    @field_validator("customer_name")
    @classmethod
    def validate_customer_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("customer_name cannot be blank")
        return cleaned

    @field_validator("customer_email")
    @classmethod
    def normalize_email(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip().lower()
        return cleaned or None

    @field_validator("promo_code")
    @classmethod
    def normalize_promo_code(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip().upper()
        return cleaned or None


class OrderStatusUpdate(BaseModel):
    status: OrderStatus


class PaymentRecordCreate(BaseModel):
    payment_method: PaymentMethod
    amount: int = Field(gt=0)
    status: PaymentStatus = "completed"
    external_reference: str | None = Field(default=None, max_length=120)


class DeliveryUpdate(BaseModel):
    status: DeliveryStatus
    handoff_method: HandoffMethod | None = None
    courier_or_rider_details: str | None = None
    agreed_fee: int | None = Field(default=None, ge=0)
    outreach_notes: str | None = None


class OrderItemResponse(BaseModel):
    order_item_id: UUID
    variant_id: UUID
    product_name_snapshot: str
    variant_name_snapshot: str
    sku_snapshot: str
    quantity: int
    unit_price_snapshot: Decimal
    line_total: Decimal


class OrderPromotionResponse(BaseModel):
    order_promotion_id: UUID
    promotion_id: UUID
    code_snapshot: str
    discount_applied: Decimal
    applied_at: datetime


class PaymentResponse(BaseModel):
    payment_id: UUID
    order_id: UUID
    payment_method: PaymentMethod
    amount: Decimal
    status: PaymentStatus
    external_reference: str | None
    recorded_by: UUID | None
    paid_at: datetime | None
    created_at: datetime


class DeliveryResponse(BaseModel):
    delivery_id: UUID
    order_id: UUID
    status: DeliveryStatus
    handoff_method: HandoffMethod | None
    courier_or_rider_details: str | None
    agreed_fee: Decimal
    outreach_notes: str | None
    managed_by: UUID | None
    dispatched_at: datetime | None
    delivered_at: datetime | None


class OrderResponse(BaseModel):
    order_id: UUID
    order_number: str
    channel: OrderChannel
    customer_name: str
    customer_email: str | None
    customer_phone: str | None
    delivery_town_or_county: str | None
    delivery_notes: str | None
    status: OrderStatus
    subtotal_amount: Decimal
    discount_amount: Decimal
    delivery_fee: Decimal
    total_amount: Decimal
    notes: str | None
    created_by: UUID | None
    placed_at: datetime
    items: list[OrderItemResponse] = []
    payments: list[PaymentResponse] = []
    delivery: DeliveryResponse | None = None
    applied_promotion: OrderPromotionResponse | None = None