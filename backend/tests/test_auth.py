import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import get_db
from app.main import create_app
from app.models import Base, Project

ACCOUNT = {"email": "a@example.com", "password": "test-password-1"}
OTHER = {"email": "b@example.com", "password": "test-password-2"}


@pytest.fixture
def backend():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, expire_on_commit=False)

    def override():
        with sessions() as db:
            yield db

    app = create_app()
    app.dependency_overrides[get_db] = override
    return app, sessions


def test_signs_up_out_and_in(backend):
    client = TestClient(backend[0])
    assert client.get("/api/projects").status_code == 401

    created = client.post("/api/auth/signup", json={**ACCOUNT, "email": " A@Example.com "})
    assert created.status_code == 201
    assert created.json()["email"] == ACCOUNT["email"]
    assert "httponly" in created.headers["set-cookie"].lower()
    assert client.get("/api/auth/me").status_code == 200

    token = client.cookies["session"]
    assert client.post("/api/auth/logout").status_code == 204
    # The old cookie must not work again.
    client.cookies.set("session", token)
    assert client.get("/api/auth/me").status_code == 401

    wrong = client.post("/api/auth/login", json={**ACCOUNT, "password": "not-it-at-all"})
    assert wrong.status_code == 401
    assert client.post("/api/auth/login", json=ACCOUNT).status_code == 200
    assert client.get("/api/projects").status_code == 200


@pytest.mark.parametrize("payload", [
    {"email": "nobody", "password": "long-enough-1"},
    {"email": "a@example.com", "password": "short"},
])
def test_rejects_bad_account_details(backend, payload):
    assert TestClient(backend[0]).post("/api/auth/signup", json=payload).status_code == 422


def test_keeps_each_users_projects_apart(backend):
    app, sessions = backend
    with sessions() as db:
        db.add(Project(name="From before accounts"))
        db.commit()

    first, second = TestClient(app), TestClient(app)
    first.post("/api/auth/signup", json=ACCOUNT)
    second.post("/api/auth/signup", json=OTHER)
    assert first.post("/api/auth/signup", json=ACCOUNT).status_code == 409

    # The first account takes over what was already there.
    [project] = first.get("/api/projects").json()
    assert second.get("/api/projects").json() == []
    assert second.get("/api/dashboard").json() == []
    url = f"/api/projects/{project['id']}"
    for path in (url, f"{url}/images", f"{url}/rates"):
        assert second.get(path).status_code == 404
    assert second.delete(url).status_code == 404
    assert first.get(url).status_code == 200
