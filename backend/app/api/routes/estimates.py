from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.routes.designs import get_design_or_404
from app.api.routes.images import get_image_or_404, require_project
from app.core.database import get_db
from app.models.image import Image
from app.models.project import Project
from app.schemas.estimate import Estimate, RateOverride, Rates
from app.schemas.image import Component, ImageRead, Measurement
from app.services.catalog import materials_by_id
from app.services.estimate import EstimateError, estimate, homography

router = APIRouter()


def components_of(image: Image) -> list[Component]:
    result = image.result or {}
    if image.status != "done" or not result.get("usable"):
        raise HTTPException(status_code=422, detail="This photo has no analyzed surfaces yet")
    return [Component.model_validate(item) for item in result["components"]]


def stored_rates(project: Project) -> Rates:
    return Rates.model_validate({"rates": project.rates or {}})


@router.put("/images/{image_id}/measurement", response_model=ImageRead)
def save_measurement(image_id: UUID, payload: Measurement, db: Session = Depends(get_db)) -> Image:
    image = get_image_or_404(image_id, db)
    known = {component.id for component in components_of(image)}
    unknown = sorted(set(payload.overrides) - known)
    if unknown:
        raise HTTPException(status_code=422, detail=f"Unknown surface: {unknown[0]}")
    try:
        homography(payload)
    except EstimateError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    image.measurement = payload.model_dump(mode="json", exclude_none=True)
    db.commit()
    db.refresh(image)
    return image


@router.get("/projects/{project_id}/rates", response_model=Rates)
def get_rates(project_id: UUID, db: Session = Depends(get_db)) -> Rates:
    require_project(project_id, db)
    return stored_rates(db.get(Project, project_id))


@router.put("/projects/{project_id}/rates", response_model=Rates)
def save_rates(project_id: UUID, payload: Rates, db: Session = Depends(get_db)) -> Rates:
    """Replaces the project's own rates. Anything left out goes back to the catalog value."""
    require_project(project_id, db)
    unknown = sorted(set(payload.rates) - set(materials_by_id()))
    if unknown:
        raise HTTPException(status_code=422, detail=f"Unknown material: {unknown[0]}")
    changed = {
        material_id: rate.model_dump(exclude_none=True)
        for material_id, rate in payload.rates.items()
        if rate != RateOverride()
    }
    project = db.get(Project, project_id)
    project.rates = changed
    db.commit()
    return stored_rates(project)


@router.get("/designs/{design_id}/estimate", response_model=Estimate)
def get_estimate(design_id: UUID, db: Session = Depends(get_db)) -> Estimate:
    """Worked out on request, so it always matches the saved design, sizes and rates."""
    design = get_design_or_404(design_id, db)
    image = get_image_or_404(design.image_id, db)
    components = components_of(image)
    if not design.selections:
        raise HTTPException(status_code=422, detail="Apply at least one material to this design")
    if not image.measurement:
        raise HTTPException(status_code=422, detail="Enter the facade size for this photo first")
    try:
        return estimate(
            components,
            design.selections,
            materials_by_id(),
            Measurement.model_validate(image.measurement),
            stored_rates(db.get(Project, image.project_id)).rates,
            image.width,
            image.height,
        )
    except EstimateError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
