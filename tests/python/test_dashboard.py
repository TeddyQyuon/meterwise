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


def test_optional_profile_is_scoped_and_distinguishes_days(client, monkeypatch):
    import sys

    monkeypatch.setitem(sys.modules, "backend.ml.service", None)
    path = "/api/estate/ml/forecast"
    data = client.get(path + "?town=Bishan&horizon_hours=48").json()
    assert data["degraded"] and data["model_type"] == "hourly_profile"
    assert {b["block_id"] for b in data["blocks"]} == {"B03", "B04"}
    hours = data["blocks"][0]["hourly"]
    assert len({p["timestamp"] for p in hours}) == 48
    assert hours[0]["hour"] == hours[24]["hour"] == 0
    assert hours[0]["predicted_load_kwh"] > 0
    assert hours[0]["predicted_solar_kwh"] == 0
    assert client.get(path + "?horizon_hours=0").status_code == 400
    assert client.get("/api/estate/ml/anomalies").json()["degraded"]
    client.post("/api/session?view=estate", json={"role": "tenant"})
    assert client.get(path + "?town=Bishan").status_code == 404
    assert client.get(path + "?block=B03").status_code == 404
    assert len(client.get(path).json()["blocks"]) == 2


def test_add_controls_protect_existing_ids_and_viewer_inventory(client):
    assert client.post("/api/estate/blocks", json={"id": "B01"}).status_code == 409
    assert client.post("/api/estate/meters", json={"id": "B01-LIGHTING"}).status_code == 409
    client.post("/api/session?view=estate", json={"role": "tenant"})
    meters = client.get("/api/estate/meters").json()
    assert {m["block_id"] for m in meters} == {"B01", "B02"}


def test_model_replaces_isolated_gaps_only_in_training_data(client):
    forecast = client.get("/api/estate/ml/forecast?block=B05").json()
    assert forecast["imputed_readings"] == 1
    assert len(forecast["blocks"][0]["hourly"]) == 24
    data = client.get("/api/estate/overview?block=B05").json()
    assert data["metrics"]["expected"] - data["metrics"]["received"] == 1
    assert data["metrics"]["grid"] is None


def test_anomaly_range_uses_singapore_midnight(client, monkeypatch):
    from backend.core import singapore_date
    from backend.ml.anomaly import EstateAnomalyDetector

    selected = client.get("/api/estate/overview").json()["to"]
    seen = []

    def capture(self, readings, **kwargs):
        seen.extend(readings)
        return []

    monkeypatch.setattr(EstateAnomalyDetector, "detect_anomalies", capture)
    response = client.get("/api/estate/ml/anomalies", params={"from": selected, "to": selected, "block": "B03"})
    assert response.status_code == 200
    assert len(seen) == 24 * 4
    assert all(singapore_date(row["recorded_at"]) == selected for row in seen)
