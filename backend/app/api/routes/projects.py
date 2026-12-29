from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.auth import current_user
from app.api.routes.images import delete_file, stored_files
from app.core.database import get_db
from app.models.design import Design
from app.models.image import Image
from app.models.project import Project
from app.models.user import User
from app.schemas.project import ProjectCreate, ProjectRead

router = APIRouter()


@router.get("/projects", response_model=list[ProjectRead])
def list_projects(db: Session = Depends(get_db), user: User = Depends(current_user)) -> list[Project]:
    query = select(Project).where(Project.user_id == user.id).order_by(Project.created_at.desc())
    return list(db.scalars(query))


@router.post("/projects", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate, db: Session = Depends(get_db), user: User = Depends(current_user)
) -> Project:
    project = Project(user_id=user.id, name=payload.name, address=payload.address)
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


@router.get("/projects/{project_id}", response_model=ProjectRead)
def get_project(project_id: UUID, db: Session = Depends(get_db)) -> Project:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return project


@router.delete("/projects/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project_id: UUID, db: Session = Depends(get_db)) -> Response:
    """Removes the project with its photos, designs and stored files."""
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    images = list(db.scalars(select(Image).where(Image.project_id == project_id)))
    if any(image.status in ("pending", "processing") for image in images):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Wait for the photo analysis to finish")
    file_names = stored_files(db, images)
    db.execute(delete(Design).where(Design.image_id.in_([image.id for image in images])))
    db.execute(delete(Image).where(Image.project_id == project_id))
    db.delete(project)
    db.commit()
    for file_name in file_names:
        delete_file(file_name)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
