from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.routes.images import get_image_or_404
from app.core.config import get_settings
from app.core.database import get_db
from app.models.design import Design
from app.models.image import Image
from app.schemas.design import DesignRead, DesignWrite
from app.schemas.image import Component
from app.schemas.material import Catalog
from app.services import storage
from app.services.catalog import load_catalog, materials_by_id
from app.services.overlay import OverlayError, render

router = APIRouter()


def check_selections(image: Image, payload: DesignWrite) -> None:
    """A selection must name a detected surface and a material that suits it."""
    result = image.result or {}
    if image.status != "done" or not result.get("usable"):
        raise HTTPException(status_code=422, detail="This photo has no analyzed surfaces yet")
    types = {component["id"]: component["type"] for component in result["components"]}
    materials = materials_by_id()
    for component_id, selection in payload.selections.items():
        if component_id not in types:
            raise HTTPException(status_code=422, detail=f"Unknown surface: {component_id}")
        material = materials.get(selection.material_id)
        if material is None or selection.option_id not in {option.id for option in material.options}:
            raise HTTPException(status_code=422, detail="Unknown material or color")
        if types[component_id] not in material.surfaces:
            raise HTTPException(
                status_code=422,
                detail=f"{material.name} cannot be applied to a {types[component_id].replace('_', ' ')}",
            )


def get_design_or_404(design_id: UUID, db: Session) -> Design:
    design = db.get(Design, design_id)
    if design is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Design not found")
    return design


@router.get("/materials", response_model=Catalog)
def list_materials() -> Catalog:
    return load_catalog()


@router.get("/images/{image_id}/designs", response_model=list[DesignRead])
def list_designs(image_id: UUID, db: Session = Depends(get_db)) -> list[Design]:
    get_image_or_404(image_id, db)
    query = select(Design).where(Design.image_id == image_id).order_by(Design.created_at)
    return list(db.scalars(query))


@router.post("/images/{image_id}/designs", response_model=DesignRead, status_code=status.HTTP_201_CREATED)
def create_design(image_id: UUID, payload: DesignWrite, db: Session = Depends(get_db)) -> Design:
    check_selections(get_image_or_404(image_id, db), payload)
    design = Design(image_id=image_id, **payload.model_dump())
    db.add(design)
    db.commit()
    db.refresh(design)
    return design


@router.put("/designs/{design_id}", response_model=DesignRead)
def update_design(design_id: UUID, payload: DesignWrite, db: Session = Depends(get_db)) -> Design:
    design = get_design_or_404(design_id, db)
    check_selections(get_image_or_404(design.image_id, db), payload)
    design.name = payload.name
    design.selections = payload.model_dump()["selections"]
    db.commit()
    db.refresh(design)
    return design


@router.delete("/designs/{design_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_design(design_id: UUID, db: Session = Depends(get_db)) -> Response:
    db.delete(get_design_or_404(design_id, db))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/designs/{design_id}/render")
def render_design(design_id: UUID, db: Session = Depends(get_db)) -> Response:
    """The photo with the design's materials drawn on it. Made on request, so never out of date."""
    design = get_design_or_404(design_id, db)
    if not design.selections:
        raise HTTPException(status_code=422, detail="Apply at least one material, then save the design")
    image = get_image_or_404(design.image_id, db)
    components = [Component.model_validate(item) for item in (image.result or {}).get("components", [])]
    try:
        photo = storage.read(get_settings().upload_dir, image.file_name)
        data = render(photo, components, design.selections, materials_by_id())
    except OverlayError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    return Response(data, media_type="image/jpeg", headers={"Cache-Control": "no-cache"})
