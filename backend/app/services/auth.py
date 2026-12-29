"""Password hashes and login sessions."""

import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models.user import LoginSession, User

SESSION_AGE = timedelta(days=30)
# scrypt cost, one of the settings OWASP recommends.
N, R, P = 2**14, 8, 5


def scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=N, r=R, p=P, maxmem=64 * 1024 * 1024)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}${scrypt(password, salt).hex()}"


def password_matches(password: str, stored: str) -> bool:
    salt, _, digest = stored.partition("$")
    return hmac.compare_digest(scrypt(password, bytes.fromhex(salt)).hex(), digest)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db: Session, user_id: UUID) -> str:
    """Returns the value of the cookie. The caller commits."""
    db.execute(delete(LoginSession).where(LoginSession.expires_at < datetime.now(UTC)))
    token = secrets.token_urlsafe(32)
    db.add(LoginSession(token_hash=token_hash(token), user_id=user_id, expires_at=datetime.now(UTC) + SESSION_AGE))
    return token


def user_for(db: Session, token: str) -> User | None:
    query = (
        select(User)
        .join(LoginSession, LoginSession.user_id == User.id)
        .where(LoginSession.token_hash == token_hash(token), LoginSession.expires_at > datetime.now(UTC))
    )
    return db.scalar(query)


def end_session(db: Session, token: str) -> None:
    db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash(token)))
