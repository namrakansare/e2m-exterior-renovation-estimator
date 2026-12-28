"""The material catalog is data: edit app/data/materials.json and restart the API."""

from functools import lru_cache
from pathlib import Path

from app.schemas.material import Catalog, Material

CATALOG_PATH = Path(__file__).resolve().parent.parent / "data" / "materials.json"


@lru_cache
def load_catalog() -> Catalog:
    catalog = Catalog.model_validate_json(CATALOG_PATH.read_text(encoding="utf-8"))
    ids = [material.id for material in catalog.materials]
    if len(ids) != len(set(ids)):
        raise ValueError("Duplicate material id in the catalog")
    return catalog


def materials_by_id() -> dict[str, Material]:
    return {material.id: material for material in load_catalog().materials}
