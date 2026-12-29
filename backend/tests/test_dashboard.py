from tests.test_designs import PAINT, api  # noqa: F401  (pytest fixture)


def test_counts_match_the_guided_flow(api):  # noqa: F811
    client, image_id = api
    url = f"/api/images/{image_id}/designs"
    assert client.post(url, json={"name": "Empty", "selections": {}}).status_code == 201

    summary = client.get("/api/dashboard").json()[0]
    assert (summary["analyzed"], summary["designs"], summary["designed"]) == (1, 1, 0)

    assert client.post(url, json={"name": "Painted", "selections": {"c1": PAINT}}).status_code == 201
    summary = client.get("/api/dashboard").json()[0]
    assert (summary["designs"], summary["designed"]) == (2, 1)


def test_latest_estimate_carries_its_date(api):  # noqa: F811
    client, image_id = api
    saved = client.post(f"/api/images/{image_id}/designs", json={"name": "Painted", "selections": {"c1": PAINT}}).json()
    size = {"corners": [[0, 0], [1, 0], [1, 1], [0, 1]], "width_ft": 20, "height_ft": 10, "overrides": {}}
    assert client.put(f"/api/images/{image_id}/measurement", json=size).status_code == 200

    latest = client.get("/api/dashboard").json()[0]["latest"]
    assert latest["total"] > 0
    assert latest["updated_at"] == saved["updated_at"]
