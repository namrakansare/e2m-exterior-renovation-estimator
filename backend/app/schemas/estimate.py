from typing import Annotated

from pydantic import BaseModel, Field

from app.schemas.image import ComponentType

Rate = Annotated[float, Field(ge=0, le=1_000_000)]


class RateOverride(BaseModel):
    material_rate: Rate | None = None
    labor_rate: Rate | None = None
    wastage_percent: Annotated[float, Field(ge=0, le=100)] | None = None


class Rates(BaseModel):
    # Keyed by material id. Only the values that differ from the catalog.
    rates: dict[str, RateOverride]


class Size(BaseModel):
    width_ft: float
    height_ft: float
    depth_ft: float
    area_sqft: float


class PartSize(BaseModel):
    component_id: str
    label: str
    type: ComponentType
    computed: Size  # from the photo and the suggestions
    current: Size  # with the user's edits applied


class SurfaceMeasure(BaseModel):
    component_id: str
    label: str
    type: ComponentType
    material_id: str
    measure: str
    computed: float  # sq ft or running ft, from the photo
    value: float  # what is costed, with the user's edits
    overridden: bool
    cost: float = 0  # this surface's share of its material line, material and labor together


class CostLine(BaseModel):
    material_id: str
    option_id: str
    material: str
    option: str
    category: str
    unit: str
    measure: str
    net: float  # sq ft or running ft
    wastage_percent: float
    quantity: int  # units to buy, wastage included
    material_rate: float
    labor_rate: float
    material_cost: float
    labor_cost: float
    total: float


class CategoryTotal(BaseModel):
    category: str
    material_cost: float
    labor_cost: float
    total: float


class Estimate(BaseModel):
    surfaces: list[SurfaceMeasure]
    lines: list[CostLine]
    categories: list[CategoryTotal]
    material_total: float
    labor_total: float
    total: float
