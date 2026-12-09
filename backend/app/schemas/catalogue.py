from datetime import datetime
from decimal import Decimal
from uuid import UUID
from pydantic import BaseModel, Field

# --- Categories ---
class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    slug: str = Field(
        min_length=1,
        max_length=140,
        pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",
    )
    parent_category_id: UUID | None = None
    description: str | None = None
    display_order: int = Field(default=0, ge=0)
    is_active: bool = True

class CategoryResponse(BaseModel):
    category_id: UUID
    parent_category_id: UUID | None
    name: str
    slug: str
    description: str | None
    display_order: int
    is_active: bool
    created_at: datetime

# -- Product Variants--
class VariantCreate(BaseModel):
    sku: str = Field(min_length=1, max_length=64)
    variant_name: str = Field(min_length=1, max_length=120)
    price_override: Decimal | None = Field(default=None, ge=0)
    barcode: str | None = Field(default=None, max_length=64)
    is_active: bool = True

class VariantResponse(BaseModel):
    variant_id: UUID
    product_id: UUID
    sku: str
    variant_name: str
    price_override: Decimal | None
    effective_price: Decimal
    barcode: str | None
    is_active: bool
    available_stock: int
    created_at: datetime

# -- Products --
class ProductCreate(BaseModel):
    category_id: UUID
    name: str = Field(min_length=1, max_length=160)
    slug: str = Field(
        min_length=1,
        max_length=180,
        pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",
    )
    description: str | None = None
    base_price: Decimal = Field(gt=0)
    status: str = Field(default="active", pattern=r"^(draft|active|archived)$")
    is_featured: bool = False

class ProductResponse(BaseModel):
    product_id: UUID
    category_id: UUID
    category_name: str
    name: str
    slug: str
    description: str | None
    base_price: Decimal
    status: str
    is_featured: bool
    created_by: UUID
    created_at: datetime
    variants: list[VariantResponse] = []