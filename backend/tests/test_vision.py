import json

import pytest

from app.services.vision import VisionError, parse_response


def reply(*polygons, usable=True) -> str:
    components = [{"type": "wall", "label": "Wall", "polygon": polygon} for polygon in polygons]
    return json.dumps({"usable": usable, "issues": None, "components": components})


def test_converts_and_clamps_coordinates():
    result = parse_response(reply([[0, 0], [500, -5], [1200, 1000]]))
    assert result.components[0].polygon == [(0.0, 0.0), (0.5, 0.0), (1.0, 1.0)]


def test_drops_degenerate_polygons_and_numbers_the_rest():
    result = parse_response(reply([[1, 1], [2, 2]], [[0, 0], [10, 0], [10, 10]]))
    assert [component.id for component in result.components] == ["c1"]


def test_unusable_photo_with_no_components():
    assert parse_response(reply(usable=False)).components == []


@pytest.mark.parametrize("text", [None, "not json", '{"usable": true}', reply([[1, 1]])])
def test_rejects_unreadable_replies(text):
    with pytest.raises(VisionError):
        parse_response(text)


def suggested(width_ft=40, depth_ft=2, type="pillar") -> str:
    square = [[0, 0], [1000, 0], [1000, 1000], [0, 1000]]
    return json.dumps({
        "usable": True,
        "components": [{"type": type, "label": "Part", "polygon": square, "depth_ft": depth_ft}],
        "facade": {"corners": square, "width_ft": width_ft, "height_ft": 20},
    })


def test_keeps_suggested_sizes():
    result = parse_response(suggested())
    assert (result.suggestion.width_ft, result.components[0].depth_ft) == (40, 2)


def test_drops_unusable_suggestions_only():
    result = parse_response(suggested(width_ft=-1, depth_ft=900))
    assert (result.suggestion, result.components[0].depth_ft, len(result.components)) == (None, None, 1)
    assert parse_response(suggested(type="wall")).components[0].depth_ft is None


def test_suggestions_are_optional():
    assert parse_response(reply([[0, 0], [10, 0], [10, 10]])).suggestion is None
