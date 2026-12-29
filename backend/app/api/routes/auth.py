from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.auth import COOKIE, current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.models.project import Project
from app.models.user import User
from app.schemas.auth import Credentials, NewAccount, UserRead
from app.services.auth import SESSION_AGE, end_session, hash_password, password_matches, start_session

router = APIRouter(prefix="/auth")

# Checked when there is no such account, so that the reply takes as long either way.
NO_ACCOUNT = hash_password("no such account")


def cookie_options() -> dict:
    settings = get_settings()
    secure = settings.vercel if settings.cookie_secure is None else settings.cookie_secure
    return {"httponly": True, "samesite": "lax", "secure": secure}


def sign_in(response: Response, token: str) -> None:
    response.set_cookie(COOKIE, token, max_age=int(SESSION_AGE.total_seconds()), **cookie_options())


@router.post("/signup", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def sign_up(payload: NewAccount, response: Response, db: Session = Depends(get_db)) -> User:
    taken = HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")
    if db.scalar(select(User.id).where(User.email == payload.email)):
        raise taken
    first = db.scalar(select(User.id).limit(1)) is None
    user = User(email=payload.email, password_hash=hash_password(payload.password))
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        raise taken from None
    if first:
        # Projects made before there were accounts go to whoever signs up first.
        db.execute(update(Project).where(Project.user_id.is_(None)).values(user_id=user.id))
    token = start_session(db, user.id)
    db.commit()
    sign_in(response, token)
    return user


@router.post("/login", response_model=UserRead)
def log_in(payload: Credentials, response: Response, db: Session = Depends(get_db)) -> User:
    user = db.scalar(select(User).where(User.email == payload.email))
    matches = password_matches(payload.password, user.password_hash if user else NO_ACCOUNT)
    if user is None or not matches:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Wrong email or password")
    token = start_session(db, user.id)
    db.commit()
    sign_in(response, token)
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def log_out(request: Request, db: Session = Depends(get_db)) -> Response:
    token = request.cookies.get(COOKIE)
    if token:
        end_session(db, token)
        db.commit()
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    response.delete_cookie(COOKIE, **cookie_options())
    return response


@router.get("/me", response_model=UserRead)
def me(user: User = Depends(current_user)) -> User:
    return user
