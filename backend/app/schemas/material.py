from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.image import ComponentType


class MaterialOption(BaseModel):
    id: str
    name: str
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")


class Material(BaseModel):
    id: str
    name: str
    category: str
    description: str
    durability: str
    maintenance: str
    # How it is bought and priced. The figures are placeholder assumptions, not supplier quotes.
    measure: Literal["area", "length"]
    unit: str
    coverage: float = Field(gt=0)  # sq ft (or running ft) covered by one unit, one coat
    coats: int = Field(ge=1)
    wastage_percent: float = Field(ge=0, le=100)
    material_rate: float = Field(ge=0)  # rupees per unit
    labor_rate: float = Field(ge=0)  # rupees per sq ft or running ft
    surfaces: list[ComponentType] = Field(min_length=1)
    options: list[MaterialOption] = Field(min_length=1)


class Catalog(BaseModel):
    materials: list[Material]
