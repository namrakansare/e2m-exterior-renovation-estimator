"""What differs when the API runs on Vercel: Blob storage, hosted Postgres and inline analysis."""

from datetime import UTC, datetime, timedelta
from io import BytesIO
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from PIL import Image as Picture
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from vercel.headers import get_headers

from app.api.routes import images
from app.core.config import Settings, get_settings
from app.core.database import Base, get_db
from app.main import create_app
from tests.helpers import USER_ID, signed_in
from app.models import Image, Project
from app.schemas.image import AnalysisResult
from app.services import storage


@pytest.fixture
def blob_store(monkeypatch):
    stored = {}

    def get_blob(pathname, access):
        if pathname not in stored:
            raise storage.BlobNotFoundError()
        return SimpleNamespace(body=stored[pathname])

    def put_blob(pathname, body, access, content_type):
        assert access == "private"
        stored[pathname] = body

    monkeypatch.setenv("BLOB_READ_WRITE_TOKEN", "test")
    monkeypatch.setattr(storage, "blob", SimpleNamespace(get_blob=get_blob, put_blob=put_blob))
    return stored


@pytest.fixture
def vercel(monkeypatch):
    monkeypatch.setattr(get_settings(), "vercel", True)
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, expire_on_commit=False)
    monkeypatch.setattr(images, "get_session_factory", lambda: sessions)

    def override():
        with sessions() as db:
            yield db

    app = create_app()
    app.dependency_overrides[get_db] = override
    signed_in(app)
    with sessions() as db:
        project = Project(user_id=USER_ID, name="House")
        db.add(project)
        db.commit()
    return TestClient(app), sessions, project.id


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg"])
def test_hosted_database_urls_use_psycopg(scheme):
    url = Settings(database_url=f"{scheme}://u:p@host/db?sslmode=require").database_url
    assert url == "postgresql+psycopg://u:p@host/db?sslmode=require"


def test_upload_is_stored_in_blob_and_analyzed_in_the_request(vercel, blob_store, monkeypatch):
    client, _, project_id = vercel
    monkeypatch.setattr(images, "analyze", lambda photo: AnalysisResult(usable=True, components=[]))
    buffer = BytesIO()
    Picture.new("RGB", (1200, 900)).save(buffer, "JPEG")

    response = client.post(f"/api/projects/{project_id}/images", files={"file": ("a.jpg", buffer.getvalue())})

    assert response.status_code == 202
    assert response.json()["status"] == "done"
    [(name, data)] = blob_store.items()
    assert name.startswith("photos/")
    assert client.get(f"/api/images/{response.json()['id']}/file").content == data
    blob_store.clear()
    assert client.get(f"/api/images/{response.json()['id']}/file").status_code == 404


def test_only_stale_analyses_are_failed(vercel):
    client, sessions, project_id = vercel
    long_ago = datetime.now(UTC) - timedelta(hours=1)
    with sessions() as db:
        for name, started in (("old", long_ago), ("new", datetime.now(UTC))):
            db.add(Image(project_id=project_id, file_name=name, width=1, height=1, status="processing",
                         analysis_started_at=started))
        db.commit()

    client.get(f"/api/projects/{project_id}/images")

    with sessions() as db:
        assert {image.file_name: image.status for image in db.query(Image)} == {"old": "failed", "new": "processing"}


def test_request_headers_reach_the_blob_sdk(vercel, monkeypatch):
    client, sessions, project_id = vercel
    with sessions() as db:
        image = Image(project_id=project_id, file_name="a.jpg", width=1, height=1)
        db.add(image)
        db.commit()
    seen = []
    monkeypatch.setattr(storage, "read", lambda *_: seen.append(get_headers()["x-vercel-oidc-token"]) or b"x")

    client.get(f"/api/images/{image.id}/file", headers={"x-vercel-oidc-token": "abc"})

    assert seen == ["abc"]
