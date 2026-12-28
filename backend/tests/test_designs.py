from typing import get_args

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.main import create_app
from app.models import Image, Project
from app.schemas.image import ComponentType
from app.services.catalog import load_catalog

PAINT = {"material_id": "exterior-emulsion", "option_id": "sand"}


@pytest.fixture
def api():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, expire_on_commit=False)

    def override():
        with sessions() as db:
            yield db

    app = create_app()
    app.dependency_overrides[get_db] = override
    with sessions() as db:
        project = Project(name="House")
        db.add(project)
        db.flush()
        square = [[0, 0], [1, 0], [1, 1]]
        image = Image(
            project_id=project.id, file_name="x.jpg", width=800, height=600, status="done",
            result={"usable": True, "issues": None, "components": [
                {"id": "c1", "type": "wall", "label": "Wall", "polygon": square},
                {"id": "c2", "type": "railing", "label": "Railing", "polygon": square},
            ]},
        )
        db.add(image)
        db.commit()
    # Not used as a context manager, so the startup hook does not touch the real database.
    return TestClient(app), str(image.id)


def test_every_surface_type_has_a_material():
    covered = {surface for material in load_catalog().materials for surface in material.surfaces}
    assert covered == set(get_args(ComponentType))


def test_serves_the_catalog(api):
    client, _ = api
    assert client.get("/api/materials").json()["materials"]


def test_saves_switches_and_deletes_designs(api):
    client, image_id = api
    url = f"/api/images/{image_id}/designs"
    first = client.post(url, json={"name": " Warm ", "selections": {"c1": PAINT}})
    assert first.status_code == 201
    assert first.json()["name"] == "Warm"
    second = client.post(url, json={"name": "Glass", "selections": {
        "c2": {"material_id": "glass-railing", "option_id": "clear"}}})
    assert second.status_code == 201

    updated = client.put(f"/api/designs/{first.json()['id']}", json={"name": "Plain", "selections": {}})
    assert updated.json()["selections"] == {}
    assert [design["name"] for design in client.get(url).json()] == ["Plain", "Glass"]

    assert client.delete(f"/api/designs/{first.json()['id']}").status_code == 204
    assert [design["name"] for design in client.get(url).json()] == ["Glass"]


@pytest.mark.parametrize("selections", [
    {"c9": PAINT},
    {"c2": PAINT},
    {"c1": {"material_id": "gold", "option_id": "sand"}},
    {"c1": {"material_id": "exterior-emulsion", "option_id": "gold"}},
])
def test_rejects_invalid_selections(api, selections):
    client, image_id = api
    response = client.post(f"/api/images/{image_id}/designs", json={"name": "Bad", "selections": selections})
    assert response.status_code == 422


def test_blocks_reanalysis_while_designs_exist(api):
    client, image_id = api
    client.post(f"/api/images/{image_id}/designs", json={"name": "A", "selections": {"c1": PAINT}})
    assert client.post(f"/api/images/{image_id}/analyze").status_code == 409


def test_renders_a_saved_design(api, monkeypatch):
    client, image_id = api
    monkeypatch.setattr("app.api.routes.designs.render", lambda *_: b"jpeg bytes")
    design = client.post(f"/api/images/{image_id}/designs", json={"name": "A", "selections": {}}).json()
    url = f"/api/designs/{design['id']}/render"
    assert client.get(url).status_code == 422

    client.put(f"/api/designs/{design['id']}", json={"name": "A", "selections": {"c1": PAINT}})
    response = client.get(url)
    assert response.headers["content-type"] == "image/jpeg"
    assert response.content == b"jpeg bytes"
