"""Who is signed in, and whether what they ask for is theirs."""

from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.design import Design
from app.models.image import Image
from app.models.project import Project
from app.models.user import User
from app.services.auth import user_for

COOKIE = "session"


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get(COOKIE)
    user = user_for(db, token) if token else None
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to continue")
    return user


# For each id that can appear in a path: how to find who owns it.
OWNERS = {
    "project_id": (select(Project.user_id), Project.id, "Project not found"),
    "image_id": (select(Project.user_id).join(Image, Image.project_id == Project.id), Image.id, "Photo not found"),
    "design_id": (
        select(Project.user_id)
        .join(Image, Image.project_id == Project.id)
        .join(Design, Design.image_id == Image.id),
        Design.id,
        "Design not found",
    ),
}


def require_owner(request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)) -> None:
    """Applied to every data route. Someone else's data looks the same as data that does not exist."""
    for name, (query, column, missing) in OWNERS.items():
        value = request.path_params.get(name)
        if value is None:
            continue
        try:
            owner = db.scalar(query.where(column == UUID(value)))
        except ValueError:
            owner = None
        if owner != user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=missing)
