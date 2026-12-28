from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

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


class AnalysisResult(BaseModel):
    usable: bool
    issues: str | None = None
    components: list[Component]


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
    created_at: datetime
