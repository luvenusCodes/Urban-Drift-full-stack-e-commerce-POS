from datetime import datetime
from decimal import Decimal
from uuid import UUID
from pydantic import BaseModel, Field, field_validator


def _clean_image_urls(urls: list[str] | None) -> list[str]:
    if not urls:
        return []
    cleaned = [u.strip() for u in urls if isinstance(u, str) and u.strip()]
    if len(cleaned) > 3:
        raise ValueError("A maximum of 3 pictures is allowed per product.")
    return cleaned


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


# -- Product Variants --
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
    image_urls: list[str] = Field(default_factory=list, max_length=3)

    @field_validator("image_urls")
    @classmethod
    def validate_images(cls, v: list[str]) -> list[str]:
        return _clean_image_urls(v)


class ProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = None
    base_price: Decimal | None = Field(default=None, gt=0)
    status: str | None = Field(default=None, pattern=r"^(draft|active|archived)$")
    is_featured: bool | None = None
    image_urls: list[str] | None = Field(default=None, max_length=3)

    @field_validator("image_urls")
    @classmethod
    def validate_images(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return None
        return _clean_image_urls(v)


class BatchCostUpdate(BaseModel):
    unit_cost: Decimal = Field(gt=0)


class ProductResponse(BaseModel):
    product_id: UUID
    category_id: UUID
    category_name: str
    name: str
    slug: str
    description: str | None
    base_price: Decimal
    latest_unit_cost: Decimal | None = None
    status: str
    is_featured: bool
    image_url: str | None = None
    image_urls: list[str] = []
    created_by: UUID
    created_at: datetime
    variants: list[VariantResponse] = []