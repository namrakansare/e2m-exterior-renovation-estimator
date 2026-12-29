from datetime import datetime
from uuid import UUID

from pydantic import BaseModel


class LatestEstimate(BaseModel):
    design_id: UUID
    design_name: str
    total: float
    updated_at: datetime


class ProjectSummary(BaseModel):
    id: UUID
    name: str
    address: str | None
    created_at: datetime
    cover_image_id: UUID | None
    photos: int
    analyzed: int
    measured: int
    designs: int
    designed: int
    latest: LatestEstimate | None
