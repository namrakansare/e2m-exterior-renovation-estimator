from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Selection(BaseModel):
    material_id: str
    option_id: str


class DesignWrite(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    # Keyed by the component id from the photo analysis.
    selections: dict[str, Selection]

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Name is required")
        return cleaned


class DesignRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    image_id: UUID
    name: str
    selections: dict[str, Selection]
    created_at: datetime
    updated_at: datetime
