import logging
import threading
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db, get_session_factory
from app.models.design import Design
from app.models.image import Image
from app.models.project import Project
from app.schemas.image import ImageRead
from app.services.images import InvalidImage, save_image
from app.services.vision import VisionError, analyze

logger = logging.getLogger(__name__)
router = APIRouter()

# Several photos can be uploaded together; sending them all at once would hit the free-tier limit.
analysis_slots = threading.BoundedSemaphore(2)


def run_analysis(image_id: UUID) -> None:
    """Runs after the response is sent. Photos beyond the limit stay "pending" until a slot is free."""
    with analysis_slots:
        analyze_image(image_id)


def analyze_image(image_id: UUID) -> None:
    settings = get_settings()
    with get_session_factory()() as db:
        image = db.get(Image, image_id)
        if image is None:
            return
        image.status = "processing"
        image.model = settings.gemini_model
        db.commit()
        try:
            result = analyze(Path(settings.upload_dir) / image.file_name)
            image.result = result.model_dump(mode="json")
            image.status, image.error = "done", None
        except VisionError as error:
            image.status, image.error = "failed", str(error)
        except Exception:
            logger.exception("Analysis of image %s failed", image_id)
            image.status, image.error = "failed", "The analysis failed. Retry."
        db.commit()


def fail_interrupted_analyses() -> None:
    """Background tasks do not survive a restart, so let the user retry them."""
    with get_session_factory()() as db:
        db.execute(
            update(Image)
            .where(Image.status.in_(["pending", "processing"]))
            .values(status="failed", error="The analysis was interrupted. Retry.")
        )
        db.commit()


def get_image_or_404(image_id: UUID, db: Session) -> Image:
    image = db.get(Image, image_id)
    if image is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found")
    return image


def require_project(project_id: UUID, db: Session) -> None:
    if db.get(Project, project_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")


@router.post("/projects/{project_id}/images", response_model=ImageRead, status_code=status.HTTP_202_ACCEPTED)
def upload_image(
    project_id: UUID,
    background: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> Image:
    require_project(project_id, db)
    settings = get_settings()
    try:
        data = file.file.read(settings.max_upload_bytes + 1)
        file_name, width, height = save_image(data, settings.upload_dir, settings.max_upload_bytes)
    except InvalidImage as error:
        raise HTTPException(status_code=422, detail=str(error)) from None

    image = Image(project_id=project_id, file_name=file_name, width=width, height=height)
    db.add(image)
    db.commit()
    db.refresh(image)
    background.add_task(run_analysis, image.id)
    return image


@router.get("/projects/{project_id}/images", response_model=list[ImageRead])
def list_images(project_id: UUID, db: Session = Depends(get_db)) -> list[Image]:
    require_project(project_id, db)
    query = select(Image).where(Image.project_id == project_id).order_by(Image.created_at.desc())
    return list(db.scalars(query))


@router.get("/images/{image_id}", response_model=ImageRead)
def get_image(image_id: UUID, db: Session = Depends(get_db)) -> Image:
    return get_image_or_404(image_id, db)


@router.get("/images/{image_id}/file")
def get_image_file(image_id: UUID, db: Session = Depends(get_db)) -> FileResponse:
    path = Path(get_settings().upload_dir) / get_image_or_404(image_id, db).file_name
    if not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo file is missing")
    return FileResponse(path, media_type="image/jpeg")


@router.post("/images/{image_id}/analyze", response_model=ImageRead, status_code=status.HTTP_202_ACCEPTED)
def retry_analysis(image_id: UUID, background: BackgroundTasks, db: Session = Depends(get_db)) -> Image:
    image = get_image_or_404(image_id, db)
    if image.status in ("pending", "processing"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This photo is already being analyzed")
    if db.scalar(select(Design.id).where(Design.image_id == image_id).limit(1)):
        # A new analysis renumbers the surfaces, which would break the saved selections.
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Delete this photo's saved designs first")
    image.status, image.error = "pending", None
    if image.measurement:
        # The facade corners still hold, but sizes typed for the old surfaces do not.
        image.measurement = {**image.measurement, "overrides": {}}
    db.commit()
    background.add_task(run_analysis, image.id)
    return image
