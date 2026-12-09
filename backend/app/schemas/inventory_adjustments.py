from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

class InventoryAdjustmentCreateRequest(BaseModel):
    variant_id: UUID
    batch_id: UUID
    movement_type: Literal["adjustment", "damage_loss"]
    quantity_delta: int = Field(
        ...,
        ne=0,
        description="Non-zero integer delta; negative for write-offs/shrinkage, positive for count surplus.",
    )
    notes: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def validate_movement_rules(self) -> "InventoryAdjustmentCreateRequest":
        cleaned_notes = self.notes.strip() if self.notes else None
        if self.movement_type == "damage_loss":
            if self.quantity_delta >= 0:
                raise ValueError("damage_loss movements must have a negative quantity_delta.")
            if not cleaned_notes:
                raise ValueError("notes are required when recording a damage_loss adjustment.")
        self.notes = cleaned_notes
        return self

class InventoryAdjustmentResponse(BaseModel):
    movement_id: UUID
    variant_id: UUID
    sku: str
    variant_name: str
    batch_id: UUID
    batch_code: str
    movement_type: str
    quantity_delta: int
    previous_batch_quantity: int
    new_batch_quantity: int
    unit_cost_snapshot: Decimal
    notes: str | None
    created_by: UUID
    created_at: datetime

class InventoryAdjustmentListItem(BaseModel):
    movement_id: UUID
    variant_id: UUID
    sku: str
    variant_name: str
    batch_id: UUID
    batch_code: str
    movement_type: str
    quantity_delta: int
    unit_cost_snapshot: Decimal
    notes: str | None
    created_by: UUID
    created_at: datetime