from pytest import approx


def test_hourly_view_follows_selection_and_withholds_only_incomplete_hours(client):
    data = client.get("/api/session?view=estate&bootstrap=1&resolution=hourly").json()["overview"]
    points = data["hourly"]
    assert len(points) == 7 * 24
    assert [p["hour"] for p in points[:24]] == list(range(24))
    assert sum(p["received"] for p in points) == data["metrics"]["received"]
    assert [p["hour"] for p in points if p["grid"] is None] == [10, 14]
    assert sum(p["load"] for p in points) == approx(data["metrics"]["load"])
    for day in data["chart"]:
        samples = [p for p in points if p["date"] == day["date"]]
        assert len(samples) == 24
        if day["grid"] is not None:
            assert sum(p["grid"] for p in samples) == approx(day["grid"])

    selected = client.get("/api/estate/overview", params={
        "town": "Bishan", "resolution": "hourly", "from": data["to"], "to": data["to"],
    }).json()
    assert len(selected["hourly"]) == 24
    assert all(p["received"] == 8 for p in selected["hourly"])
    assert sum(p["grid"] for p in selected["hourly"]) == approx(selected["metrics"]["grid"])
    assert "hourly" not in client.get("/api/estate/overview").json()


def test_town_limits_forecast_and_anomalies(client):
    forecast = client.get("/api/estate/ml/forecast?town=Bishan").json()
    assert {b["block_id"] for b in forecast["blocks"]} == {"B03", "B04"}
    cases = client.get("/api/estate/ml/anomalies?town=Bishan").json()
    assert all(a["town"] == "Bishan" for a in cases["anomalies"])
    assert client.get("/api/estate/ml/forecast?town=Bishan&block=B01").status_code == 404
