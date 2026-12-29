import logging
import threading
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Response, UploadFile, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db, get_session_factory
from app.models.design import Design
from app.models.image import Image
from app.models.project import Project
from app.schemas.image import ImageRead
from app.services import storage
from app.services.enhance import cache_name
from app.services.images import InvalidImage, save_image
from app.services.vision import VisionError, analyze

logger = logging.getLogger(__name__)
router = APIRouter()

# Several photos can be uploaded together; sending them all at once would hit the free-tier limit.
analysis_slots = threading.BoundedSemaphore(2)

# No request runs this long, so an analysis still unfinished after it was cut off.
STALE_AFTER = timedelta(minutes=10)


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
        image.analysis_started_at = datetime.now(UTC)
        db.commit()
        try:
            photo = storage.read(settings.upload_dir, image.file_name)
            if photo is None:
                raise VisionError("The photo file is missing. Upload it again.")
            result = analyze(photo)
            image.result = result.model_dump(mode="json")
            image.status, image.error = "done", None
        except VisionError as error:
            image.status, image.error = "failed", str(error)
        except Exception:
            logger.exception("Analysis of image %s failed", image_id)
            image.status, image.error = "failed", "The analysis failed. Retry."
        db.commit()


def fail_unfinished(db: Session, *conditions) -> None:
    db.execute(
        update(Image)
        .where(Image.status.in_(["pending", "processing"]), *conditions)
        .values(status="failed", error="The analysis was interrupted. Retry.")
    )
    db.commit()


def fail_stale_analyses(db: Session) -> None:
    started = func.coalesce(Image.analysis_started_at, Image.created_at)
    fail_unfinished(db, started < datetime.now(UTC) - STALE_AFTER)


def fail_interrupted_analyses() -> None:
    """Background tasks do not survive a restart, so let the user retry them."""
    with get_session_factory()() as db:
        # On Vercel other instances run beside this one, and may still be working on theirs.
        if get_settings().vercel:
            fail_stale_analyses(db)
        else:
            fail_unfinished(db)


def start_analysis(image: Image, background: BackgroundTasks, db: Session) -> None:
    if get_settings().vercel:
        # Work left for after the response is not guaranteed to run there, so do it now.
        image.analysis_started_at = datetime.now(UTC)
        db.commit()
        analyze_image(image.id)
        db.refresh(image)
    else:
        background.add_task(run_analysis, image.id)


def delete_file(file_name: str) -> None:
    """For a photo whose record is gone, so a leftover file must not turn that into a failure."""
    try:
        storage.delete(get_settings().upload_dir, file_name)
    except Exception:
        logger.exception("Could not delete the photo file %s", file_name)


def stored_files(db: Session, images: list[Image]) -> list[str]:
    """The photo files, and the enhanced pictures of their designs."""
    names = {image.id: image.file_name for image in images}
    designs = db.scalars(select(Design).where(Design.image_id.in_(names)))
    return [*names.values(), *(cache_name(d.id, names[d.image_id], d.selections) for d in designs)]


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
    start_analysis(image, background, db)
    return image


@router.get("/projects/{project_id}/images", response_model=list[ImageRead])
def list_images(project_id: UUID, db: Session = Depends(get_db)) -> list[Image]:
    require_project(project_id, db)
    if get_settings().vercel:
        fail_stale_analyses(db)
    query = select(Image).where(Image.project_id == project_id).order_by(Image.created_at.desc())
    return list(db.scalars(query))


@router.get("/images/{image_id}", response_model=ImageRead)
def get_image(image_id: UUID, db: Session = Depends(get_db)) -> Image:
    return get_image_or_404(image_id, db)


@router.delete("/images/{image_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_image(image_id: UUID, db: Session = Depends(get_db)) -> Response:
    """Removes the photo, its saved designs and the stored file."""
    image = get_image_or_404(image_id, db)
    if image.status in ("pending", "processing"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Wait for the analysis to finish")
    file_names = stored_files(db, [image])
    db.execute(delete(Design).where(Design.image_id == image_id))
    db.delete(image)
    db.commit()
    for file_name in file_names:
        delete_file(file_name)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/images/{image_id}/file")
def get_image_file(image_id: UUID, db: Session = Depends(get_db)) -> Response:
    data = storage.read(get_settings().upload_dir, get_image_or_404(image_id, db).file_name)
    if data is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo file is missing")
    return Response(data, media_type="image/jpeg")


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
    start_analysis(image, background, db)
    return image
