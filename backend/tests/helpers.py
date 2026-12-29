from uuid import UUID

from app.api.auth import current_user
from app.models.user import User

USER_ID = UUID("11111111-1111-1111-1111-111111111111")


def signed_in(app) -> None:
    """Every request comes from the same user, so tests need not log in."""
    app.dependency_overrides[current_user] = lambda: User(id=USER_ID, email="owner@example.com")
