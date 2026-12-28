import numpy as np
import pytest

from app.schemas.image import Component
from app.services.catalog import load_catalog, materials_by_id
from app.services.overlay import compose

MATERIALS = materials_by_id()
PAINT = {"material_id": "exterior-emulsion", "option_id": "terracotta"}


def box(id, type, left, top, right, bottom):
    polygon = [(left, top), (right, top), (right, bottom), (left, bottom)]
    return Component(id=id, type=type, label=id, polygon=polygon)


def photo():
    image = np.full((300, 400, 3), 180, np.uint8)
    image[:, 200:] = 90  # right half in shadow
    return image


WALL = box("wall", "wall", 0.25, 0.2, 0.75, 0.8)
WINDOW = box("window", "window", 0.4, 0.4, 0.6, 0.6)


def test_changes_only_the_selected_surface():
    before = photo()
    after = compose(before, [WALL, WINDOW], {"wall": PAINT}, MATERIALS)
    outside = np.ones(before.shape[:2], bool)
    outside[58:243, 98:303] = False
    assert np.array_equal(after[outside], before[outside])
    assert np.array_equal(after[125:175, 165:235], before[125:175, 165:235])  # window kept
    assert not np.array_equal(after[80, 120], before[80, 120])


def test_keeps_the_shadows():
    after = compose(photo(), [WALL], {"wall": PAINT}, MATERIALS)
    assert after[100, 120].sum() > after[100, 280].sum()


@pytest.mark.parametrize("material", load_catalog().materials, ids=lambda material: material.id)
def test_every_material_renders_repeatably(material):
    surface = box("s", material.surfaces[0], 0, 0, 1, 1)
    selections = {"s": {"material_id": material.id, "option_id": material.options[0].id}}
    first = compose(photo(), [surface], selections, MATERIALS)
    assert first.shape == (300, 400, 3)
    assert not np.array_equal(first, photo())
    assert np.array_equal(first, compose(photo(), [surface], selections, MATERIALS))


def test_window_paint_stays_on_the_frame():
    before = photo()
    before[120:180, 160:240] = (200, 200, 40)  # turquoise frame
    before[135:165, 180:220] = (20, 20, 20)  # dark opening
    before[140:160, 190:210] = (40, 190, 230)  # someone in a yellow shirt
    enamel = {"material_id": "enamel-paint", "option_id": "walnut"}
    after = compose(before, [WINDOW], {"window": enamel}, MATERIALS)
    assert not np.array_equal(after[125, 165], before[125, 165])
    assert np.array_equal(after[137:163, 183:217], before[137:163, 183:217])
