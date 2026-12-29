from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.auth import current_user
from app.api.routes.estimates import build_estimate
from app.core.database import get_db
from app.models.design import Design
from app.models.image import Image
from app.models.project import Project
from app.models.user import User
from app.schemas.dashboard import LatestEstimate, ProjectSummary

router = APIRouter()


def latest_estimate(designs: list[Design], images: dict, db: Session) -> LatestEstimate | None:
    """The most recently changed design that has everything needed for a total."""
    for design in designs:
        try:
            result = build_estimate(design, images[design.image_id], db)
        except HTTPException:
            continue
        return LatestEstimate(
            design_id=design.id, design_name=design.name, total=result.total, updated_at=design.updated_at
        )
    return None


def has_surfaces(image: Image) -> bool:
    """The same test the guided flow uses to unlock the surface steps."""
    result = image.result or {}
    return image.status == "done" and bool(result.get("usable")) and bool(result.get("components"))


@router.get("/dashboard", response_model=list[ProjectSummary])
def dashboard(db: Session = Depends(get_db), user: User = Depends(current_user)) -> list[ProjectSummary]:
    summaries = []
    own = select(Project).where(Project.user_id == user.id).order_by(Project.created_at.desc())
    for project in db.scalars(own):
        query = select(Image).where(Image.project_id == project.id).order_by(Image.created_at.desc())
        images = {image.id: image for image in db.scalars(query)}
        query = select(Design).where(Design.image_id.in_(images)).order_by(Design.updated_at.desc())
        designs = list(db.scalars(query))
        summaries.append(
            ProjectSummary(
                id=project.id,
                name=project.name,
                address=project.address,
                created_at=project.created_at,
                cover_image_id=next(iter(images), None),
                photos=len(images),
                analyzed=sum(has_surfaces(image) for image in images.values()),
                measured=sum(bool(image.measurement) for image in images.values()),
                designs=len(designs),
                designed=sum(bool(design.selections) for design in designs),
                latest=latest_estimate(designs, images, db),
            )
        )
    return summaries
