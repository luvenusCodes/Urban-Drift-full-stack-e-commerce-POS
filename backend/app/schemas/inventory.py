from datetime import datetime
from decimal import Decimal
from uuid import UUID
from pydantic import BaseModel, Field

class InventoryBatchCreate(BaseModel):
    variant_id: UUID
    batch_code: str = Field(min_length=1, max_length=64)
    unit_cost: Decimal = Field(gt=0)
    initial_quantity: int = Field(gt=0)
    supplier_name: str | None = Field(default=None, max_length=160)

class InventoryBatchResponse(BaseModel):
    batch_id: UUID
    variant_id: UUID
    sku: str
    variant_name: str
    product_name: str
    batch_code: str
    unit_cost: Decimal
    initial_quantity: int
    remaining_quantity: int
    supplier_name: str | None
    received_by: UUID
    received_at: datetime

class VariantStockSummary(BaseModel):
    variant_id: UUID
    product_id: UUID
    product_name: str
    sku: str
    variant_name: str
    effective_price: Decimal
    total_available: int
    active_batches: int