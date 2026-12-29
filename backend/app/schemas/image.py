from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

ComponentType = Literal[
    "wall",
    "window",
    "door",
    "balcony",
    "pillar",
    "parapet",
    "gate",
    "roof_edge",
    "railing",
]

ImageStatus = Literal["pending", "processing", "done", "failed"]


class Component(BaseModel):
    id: str
    type: ComponentType
    label: str
    # [x, y] pairs as fractions of the image width and height.
    polygon: list[tuple[float, float]]
    # Suggested by the vision model for balconies and pillars.
    depth_ft: float | None = None


Fraction = Annotated[float, Field(ge=0, le=1)]
Feet = Annotated[float, Field(gt=0, le=500)]


class Facade(BaseModel):
    # Facade corners as fractions of the photo: top left, top right, bottom right, bottom left.
    corners: list[tuple[Fraction, Fraction]] = Field(min_length=4, max_length=4)
    width_ft: Feet
    height_ft: Feet


class AnalysisResult(BaseModel):
    usable: bool
    issues: str | None = None
    components: list[Component]
    # The vision model's guess, which the user confirms or corrects.
    suggestion: Facade | None = None


class Override(BaseModel):
    """A size typed by the user, used instead of the one worked out from the photo."""

    width_ft: Feet | None = None
    height_ft: Feet | None = None
    depth_ft: Annotated[float, Field(ge=0, le=500)] | None = None
    area_sqft: Annotated[float, Field(gt=0, le=100_000)] | None = None
    # Saved by earlier versions; read as the width.
    length_ft: Feet | None = None


class Measurement(Facade):
    # Keyed by component id.
    overrides: dict[str, Override] = {}


class ImageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    width: int
    height: int
    status: ImageStatus
    error: str | None
    model: str | None
    result: AnalysisResult | None
    measurement: Measurement | None
    created_at: datetime
