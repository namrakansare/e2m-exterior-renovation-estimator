from io import BytesIO

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings
from app.core.database import Base, get_db
from app.main import create_app
from tests.helpers import USER_ID, signed_in
from app.models import Image, Project
from app.services.report import grouped

FLAT = [(0, 0), (1, 0), (1, 1), (0, 1)]
SIZES = {"corners": FLAT, "width_ft": 55, "height_ft": 20}
PAINT = {"material_id": "exterior-emulsion", "option_id": "sand"}


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "upload_dir", str(tmp_path))
    cv2.imwrite(str(tmp_path / "x.jpg"), np.full((400, 800, 3), 180, np.uint8))
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, expire_on_commit=False)

    def override():
        with sessions() as db:
            yield db

    app = create_app()
    app.dependency_overrides[get_db] = override
    signed_in(app)
    square = [[0, 0], [1, 0], [1, 1], [0, 1]]
    with sessions() as db:
        project = Project(user_id=USER_ID, name="Oak Street घर", address="12 Oak Street")
        db.add(project)
        db.flush()
        image = Image(
            project_id=project.id, file_name="x.jpg", width=800, height=400, status="done",
            result={"usable": True, "issues": None, "components": [
                {"id": "c1", "type": "wall", "label": "Front wall", "polygon": square}]},
        )
        db.add(image)
        db.commit()
    return TestClient(app), str(image.id)


def test_indian_digit_grouping():
    assert [grouped(v) for v in (5, 1000, 20550, 1234567.4)] == ["5", "1,000", "20,550", "12,34,567"]


def test_dashboard_report_and_surface_costs(api):
    client, image_id = api
    [summary] = client.get("/api/dashboard").json()
    assert (summary["photos"], summary["analyzed"], summary["measured"], summary["designs"]) == (1, 1, 0, 0)
    assert summary["latest"] is None
    assert summary["cover_image_id"] == image_id

    design = client.post(f"/api/images/{image_id}/designs", json={"name": "Warm", "selections": {"c1": PAINT}}).json()
    report_url = f"/api/designs/{design['id']}/report"
    assert client.get(report_url).status_code == 422
    client.put(f"/api/images/{image_id}/measurement", json=SIZES)

    result = client.get(f"/api/designs/{design['id']}/estimate").json()
    assert sum(item["cost"] for item in result["surfaces"]) == pytest.approx(result["total"], abs=0.05)

    [summary] = client.get("/api/dashboard").json()
    assert summary["measured"] == 1
    assert summary["latest"] == {
        "design_id": design["id"], "design_name": "Warm", "total": 20550, "updated_at": design["updated_at"]
    }

    response = client.get(report_url)
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["content-disposition"] == 'attachment; filename="Oak-Street-Warm.pdf"'
    text = "".join(page.extract_text() for page in PdfReader(BytesIO(response.content)).pages)
    assert "Oak Street" in text and "20,550" in text and "Front wall" in text
    for heading in ("Where the money goes", "Totals by category", "Quantities", "Costs", "Contractor's quote"):
        assert heading in text


def test_dashboard_lists_an_empty_project(api):
    client, _ = api
    client.post("/api/projects", json={"name": "Empty"})
    empty = next(item for item in client.get("/api/dashboard").json() if item["name"] == "Empty")
    assert (empty["photos"], empty["cover_image_id"], empty["latest"]) == (0, None, None)
