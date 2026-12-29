import base64

import cv2
import httpx
import numpy as np
import pytest

from app.core.config import get_settings
from app.schemas.image import Component
from app.services import enhance as service
from app.services.catalog import materials_by_id
from tests.test_designs import PAINT, api  # noqa: F401  (pytest fixture)


def jpeg(value: int, width: int = 800, height: int = 600) -> bytes:
    return cv2.imencode(".jpg", np.full((height, width, 3), value, np.uint8))[1].tobytes()


def component(id: str, type: str, left: float, right: float) -> Component:
    polygon = [[left, 0.2], [right, 0.2], [right, 0.8], [left, 0.8]]
    return Component(id=id, type=type, label=id, polygon=polygon)


@pytest.fixture
def configured(monkeypatch):
    monkeypatch.setattr(get_settings(), "cloudflare_account_id", "account")
    monkeypatch.setattr(get_settings(), "cloudflare_api_token", "token")


def reply(monkeypatch, status: int, body: dict) -> list:
    sent = []

    def post(url, **kwargs):
        sent.append((url, kwargs))
        return httpx.Response(status, json=body)

    monkeypatch.setattr(service.httpx, "post", post)
    return sent


def test_keeps_the_model_output_only_on_surfaces_with_a_material(monkeypatch, configured):
    sent = reply(monkeypatch, 200, {"success": True, "result": {"image": base64.b64encode(jpeg(250)).decode()}})
    components = [component("wall", "wall", 0.1, 0.6), component("window", "window", 0.2, 0.3)]

    data = service.enhance(jpeg(40), components, {"wall": PAINT}, materials_by_id())

    result = service.decode(data)
    assert result.shape == (600, 800, 3)
    assert abs(int(result[300, 400, 0]) - 250) <= 3  # the painted wall
    assert abs(int(result[300, 200, 0]) - 40) <= 3  # the window in front of it
    assert abs(int(result[300, 700, 0]) - 40) <= 3  # outside every outline
    files = sent[0][1]["files"]
    for name in ("input_image_0", "input_image_1"):
        assert max(service.decode(files[name][1]).shape[:2]) < 512
    assert sent[0][1]["data"]["width"] == "1024"
    assert sent[0][1]["data"]["height"] == "768"


@pytest.mark.parametrize("status, expected", [(429, 429), (401, 503), (500, 502)])
def test_reports_service_failures(monkeypatch, configured, status, expected):
    reply(monkeypatch, status, {"success": False})
    with pytest.raises(service.EnhanceError) as error:
        service.generate("text", b"", b"", (1024, 768))
    assert error.value.status_code == expected


def test_needs_credentials(monkeypatch):
    monkeypatch.setattr(get_settings(), "cloudflare_api_token", None)
    with pytest.raises(service.EnhanceError) as error:
        service.generate("text", b"", b"", (1024, 768))
    assert error.value.status_code == 503


def test_makes_each_picture_once_until_the_materials_change(api, monkeypatch):  # noqa: F811
    client, image_id = api
    files = {"x.jpg": jpeg(40)}
    calls = []
    monkeypatch.setattr("app.services.storage.read", lambda _, name: files.get(name))
    monkeypatch.setattr("app.services.storage.write", lambda _, name, data: files.__setitem__(name, data))
    monkeypatch.setattr("app.services.storage.delete", lambda _, name: files.pop(name, None))
    monkeypatch.setattr("app.api.routes.designs.enhance", lambda *_: calls.append(1) or b"picture")
    design = client.post(f"/api/images/{image_id}/designs", json={"name": "A", "selections": {"c1": PAINT}}).json()
    url = f"/api/designs/{design['id']}/enhance"

    assert client.post(url).content == b"picture"
    client.put(f"/api/designs/{design['id']}", json={"name": "Renamed", "selections": {"c1": PAINT}})
    assert client.post(url).content == b"picture"
    assert len(calls) == 1

    other = {"material_id": "exterior-emulsion", "option_id": load_other_option()}
    client.put(f"/api/designs/{design['id']}", json={"name": "A", "selections": {"c1": other}})
    assert list(files) == ["x.jpg"]  # the outdated picture is removed
    client.post(url)
    assert len(calls) == 2

    client.delete(f"/api/designs/{design['id']}")
    assert list(files) == ["x.jpg"]


def load_other_option() -> str:
    return next(o.id for o in materials_by_id()["exterior-emulsion"].options if o.id != PAINT["option_id"])
