import numpy as np
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.main import create_app
from app.models import Image, Project
from app.schemas.estimate import RateOverride
from app.schemas.image import Component, Measurement
from app.services.catalog import materials_by_id
from app.services.estimate import EstimateError, estimate, surface_sizes

MATERIALS = materials_by_id()
PAINT = {"material_id": "exterior-emulsion", "option_id": "sand"}
FLAT = [(0, 0), (1, 0), (1, 1), (0, 1)]


def box(id, type, left, top, right, bottom):
    polygon = [(left, top), (right, top), (right, bottom), (left, bottom)]
    return Component(id=id, type=type, label=id, polygon=polygon)


def measurement(corners=FLAT, width=40, height=20, **overrides):
    return Measurement(corners=corners, width_ft=width, height_ft=height, overrides=overrides)


WALL = box("wall", "wall", 0, 0, 1, 1)
WINDOW = box("window", "window", 0.25, 0.25, 0.5, 0.75)  # 10 x 10 ft


def test_straight_on_areas_and_openings():
    sizes = surface_sizes([WALL, WINDOW], measurement(), 800, 400)
    assert sizes["window"][0] == pytest.approx(100, rel=0.02)
    assert sizes["wall"][0] == pytest.approx(700, rel=0.02)
    assert sizes["window"][1] == pytest.approx(10, rel=0.01)


def test_overlapping_surfaces_are_counted_once():
    pillar = box("pillar", "pillar", 0.5, 0, 0.6, 1)  # 4 x 20 ft, in front of the wall
    sizes = surface_sizes([WALL, pillar], measurement(), 800, 400)
    assert sizes["wall"][0] + sizes["pillar"][0] == pytest.approx(800, rel=0.01)


def test_corrects_perspective():
    # A 40 x 20 ft wall seen at an angle: the far (right) side looks shorter.
    corners = [(0.1, 0.1), (0.9, 0.3), (0.9, 0.7), (0.1, 0.9)]
    wall = Component(id="wall", type="wall", label="wall", polygon=corners)
    area, length = surface_sizes([wall], measurement(corners), 1600, 1200)["wall"]
    assert area == pytest.approx(800, rel=0.01)
    assert length == pytest.approx(40, rel=0.001)

    # The left half of the real wall takes up more than half of the picture.
    import cv2

    to_photo = cv2.getPerspectiveTransform(
        np.array([[0, 0], [40, 0], [40, 20], [0, 20]], np.float32), np.array(corners, np.float32))
    half = cv2.perspectiveTransform(np.array([[[0, 0], [20, 0], [20, 20], [0, 20]]], np.float32), to_photo)[0]
    near = Component(id="half", type="wall", label="half", polygon=[tuple(map(float, p)) for p in half])
    assert half[1][0] > 0.55
    assert surface_sizes([near], measurement(corners), 1600, 1200)["half"][0] == pytest.approx(400, rel=0.01)


@pytest.mark.parametrize("corners", [
    [(0, 0), (1, 1), (1, 0), (0, 1)],  # crossed
    [(0, 0), (0, 1), (1, 1), (1, 0)],  # wrong way round
    [(0, 0), (1, 0), (0.5, 0.2), (0, 1)],  # dented
])
def test_rejects_bad_corners(corners):
    with pytest.raises(EstimateError):
        surface_sizes([WALL], measurement(corners), 800, 400)


def test_quantities_wastage_and_costs():
    result = estimate([WALL], {"wall": PAINT}, MATERIALS, measurement(width=55, height=20), {}, 1000, 500)
    [line] = result.lines
    # 1100 sq ft x 2 coats / 110 = 20 litres, plus 5% = 21.
    assert (line.net, line.quantity, line.material_cost, line.labor_cost) == (1100, 21, 7350, 13200)
    assert result.total == 20550
    assert result.categories[0].total == 20550


def test_override_and_custom_rates():
    rates = {"exterior-emulsion": RateOverride(material_rate=100, wastage_percent=0)}
    result = estimate(
        [WALL], {"wall": PAINT}, MATERIALS, measurement(wall={"area_sqft": 550}), rates, 800, 400)
    assert result.surfaces[0].computed == pytest.approx(800, rel=0.01)
    assert (result.lines[0].quantity, result.lines[0].material_cost, result.lines[0].labor_cost) == (10, 1000, 6600)


def test_railings_use_length_and_painted_windows_only_the_frame():
    railing = box("railing", "railing", 0, 0.8, 0.5, 1)
    selections = {
        "railing": {"material_id": "glass-railing", "option_id": "clear"},
        "window": {"material_id": "enamel-paint", "option_id": "white"},
    }
    result = estimate([WINDOW, railing], selections, MATERIALS, measurement(), {}, 800, 400)
    values = {item.component_id: item.value for item in result.surfaces}
    assert values["railing"] == pytest.approx(20, rel=0.01)
    assert values["window"] == pytest.approx(30, rel=0.02)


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
        image = Image(
            project_id=project.id, file_name="x.jpg", width=800, height=400, status="done",
            result={"usable": True, "issues": None, "components": [WALL.model_dump(mode="json")]},
        )
        db.add(image)
        db.commit()
    return TestClient(app), str(project.id), str(image.id)


def test_measures_estimates_and_changes_rates(api, monkeypatch):
    client, project_id, image_id = api
    design = client.post(f"/api/images/{image_id}/designs", json={"name": "A", "selections": {"wall": PAINT}}).json()
    url = f"/api/designs/{design['id']}/estimate"
    assert "facade size" in client.get(url).json()["detail"]

    sizes = {"corners": FLAT, "width_ft": 55, "height_ft": 20}
    saved = client.put(f"/api/images/{image_id}/measurement", json=sizes)
    assert saved.status_code == 200
    assert saved.json()["measurement"]["width_ft"] == 55
    assert client.get(url).json()["total"] == 20550

    rates_url = f"/api/projects/{project_id}/rates"
    changed = {"rates": {"exterior-emulsion": {"labor_rate": 0}}}
    assert client.put(rates_url, json=changed).status_code == 200
    assert client.get(url).json()["total"] == 7350
    assert client.get(rates_url).json()["rates"]["exterior-emulsion"]["labor_rate"] == 0
    client.put(rates_url, json={"rates": {}})
    assert client.get(url).json()["total"] == 20550


@pytest.mark.parametrize("path, body", [
    ("images/{image}/measurement", {"corners": FLAT, "width_ft": 0, "height_ft": 20}),
    ("images/{image}/measurement", {"corners": FLAT[::-1], "width_ft": 10, "height_ft": 20}),
    ("images/{image}/measurement",
     {"corners": FLAT, "width_ft": 10, "height_ft": 20, "overrides": {"c9": {"area_sqft": 1}}}),
    ("projects/{project}/rates", {"rates": {"gold": {"labor_rate": 1}}}),
    ("projects/{project}/rates", {"rates": {"exterior-emulsion": {"labor_rate": -1}}}),
])
def test_rejects_invalid_input(api, path, body):
    client, project_id, image_id = api
    url = "/api/" + path.format(image=image_id, project=project_id)
    assert client.put(url, json=body).status_code == 422


def test_reanalysis_clears_typed_sizes(api, monkeypatch):
    client, _, image_id = api
    monkeypatch.setattr("app.api.routes.images.run_analysis", lambda _: None)
    client.put(f"/api/images/{image_id}/measurement", json={
        "corners": FLAT, "width_ft": 10, "height_ft": 10, "overrides": {"wall": {"area_sqft": 5}}})
    response = client.post(f"/api/images/{image_id}/analyze")
    assert response.json()["measurement"]["overrides"] == {}
    assert response.json()["measurement"]["width_ft"] == 10
