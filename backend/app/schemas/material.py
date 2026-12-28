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
    surfaces: list[ComponentType] = Field(min_length=1)
    options: list[MaterialOption] = Field(min_length=1)


class Catalog(BaseModel):
    materials: list[Material]
