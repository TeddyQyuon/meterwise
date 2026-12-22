"""Member-bound sessions, town limits and rejection of malformed numbers."""
import pytest
from fastapi.testclient import TestClient

from backend.app import create_app

ORIGIN = "https://meterwise.test"
PASSWORD = "StrongPassword123!"


@pytest.fixture
def org(db):
    app = create_app(db)

    def browser():
        return TestClient(app, base_url=ORIGIN, headers={"Origin": ORIGIN})

    with browser() as manager:
        created = manager.post("/api/auth/register", json={
            "orgName": "Harbour Estates", "name": "First Manager", "email": "first@harbour.example", "password": PASSWORD})
        assert created.status_code == 201
        assert "memberId" not in created.json()
        yield manager, browser, created.json()


def add_member(db, browser, info, role, town, email="second@harbour.example"):
    """Add a second member directly: the product has no invitation screen yet."""
    with browser() as other:
        assert other.post("/api/auth/register", json={
            "orgName": "Temporary Org", "name": "Second Member", "email": email, "password": PASSWORD}).status_code == 201
    user = db.all("SELECT id FROM users WHERE email=?", [email])[0]["id"]
    db.run("UPDATE org_members SET org_id=?,workspace_id=?,role=?,permitted_town=? WHERE user_id=?",
           [info["orgId"], info["workspaceId"], role, town, user])
    client = browser()
    assert client.post("/api/auth/login", json={"email": email, "password": PASSWORD}).status_code == 200
    return client, user


def test_town_limit_and_actor_survive_login(db, org):
    manager, browser, info = org
    towns = {block["town"] for block in manager.get("/api/estate/blocks").json()}
    town = sorted(towns - {"Ang Mo Kio"})[0]
    viewer, user = add_member(db, browser, info, "contractor", town)
    assert {block["town"] for block in viewer.get("/api/estate/blocks").json()} == {town}
    assert {block["town"] for block in viewer.get("/api/estate/overview").json()["catalogue"]} == {town}
    assert viewer.get("/api/estate/overview?town=Ang Mo Kio").status_code == 403
    assert viewer.get("/api/auth/me").json()["actorName"] == "Second Member"
    assert manager.get("/api/auth/me").json()["actorName"] == "First Manager"

    # A member without a town sees nothing, rather than the demo's default town.
    db.run("UPDATE org_members SET permitted_town=NULL WHERE user_id=?", [user])
    assert viewer.get("/api/estate/blocks").json() == []
    assert viewer.get("/api/estate/overview").status_code == 403


def test_audit_events_name_the_signed_in_manager(db, org):
    _, browser, info = org
    second, _ = add_member(db, browser, info, "manager", None)
    order = second.post("/api/estate/orders", json={"meterId": "B03-PUMPS", "title": "Inspect pump load",
                                                      "priority": "high", "note": "Load exceeded its threshold."})
    assert order.status_code == 201
    events = second.get("/api/estate/orders/" + order.json()["id"].replace("|", "%7C")).json()["events"]
    assert events[0]["actor"] == "Second Member"


def test_removed_member_and_unbound_session_lose_access(db, org):
    manager, browser, info = org
    viewer, user = add_member(db, browser, info, "contractor", "Ang Mo Kio")
    db.run("DELETE FROM session_members WHERE member_id=(SELECT id FROM org_members WHERE user_id=?)", [user])
    assert viewer.get("/api/estate/blocks").status_code == 401
    assert manager.get("/api/estate/blocks").status_code == 200
    db.run("DELETE FROM org_members WHERE workspace_id=?", [info["workspaceId"]])
    assert manager.get("/api/estate/blocks").status_code == 401


def test_logout_removes_the_member_binding(db, org):
    manager, _, _ = org
    assert db.all("SELECT COUNT(*) AS n FROM session_members")[0]["n"] == 1
    assert manager.post("/api/auth/logout", json={}).status_code == 200
    assert db.all("SELECT COUNT(*) AS n FROM session_members")[0]["n"] == 0


BLOCK = {"id": "B09", "town": "Bedok", "block": "12", "street": "BEDOK NORTH RD", "units": 100, "floors": 12, "completed": 1990}
METER = {"id": "B01-EXTRA", "blockId": "B01", "service": "pumps", "name": "Extra pump"}


@pytest.mark.parametrize(("method", "path", "body"), [
    ("POST", "/api/estate/blocks", {**BLOCK, "units": "many"}),
    ("POST", "/api/estate/blocks", {**BLOCK, "floors": None}),
    ("POST", "/api/estate/blocks", {**BLOCK, "completed": 1990.5}),
    ("POST", "/api/estate/meters", {**METER, "thresholdKwh": "high"}),
    ("POST", "/api/estate/meters", {**METER, "multiplier": []}),
    ("POST", "/api/estate/meters", {**METER, "service": ["pumps"]}),
    ("PATCH", "/api/estate/policy", {"tariff": {}}),
    ("PATCH", "/api/estate/policy", {"solarExportRate": -1}),
    ("PATCH", "/api/estate/policy", {"peakTariff": "cheap"}),
    ("PATCH", "/api/estate/policy", {"gridFactorYear": True}),
    ("POST", "/api/estate/teams", {"name": "Night team", "contactEmail": "nowhere"}),
    ("PATCH", "/api/workspace", {"name": "Tower", "tariff": "abc"}),
    ("POST", "/api/meters", {"id": "MW-009", "name": "Riser", "location": "Level 2", "tenantId": "T01", "threshold": "x"}),
])
def test_bad_values_return_400(client, method, path, body):
    response = client.request(method, path, json=body)
    assert response.status_code == 400
    assert response.json()["error"]


def test_bad_registration_values_return_400(db):
    with TestClient(create_app(db), base_url=ORIGIN, headers={"Origin": ORIGIN}) as browser:
        good = {"orgName": "Org", "name": "Admin", "email": "a@b.example", "password": PASSWORD}
        assert browser.post("/api/auth/register", json={**good, "email": 5}).status_code == 400
        assert browser.post("/api/auth/register", json={**good, "tariff": "abc"}).status_code == 400
        assert browser.post("/api/auth/login", json={"email": ["a"], "password": PASSWORD}).status_code == 401


def test_policy_update_keeps_fields_left_out(client):
    assert client.patch("/api/estate/policy", json={"peakTariff": 0.4, "offpeakTariff": 0.2, "gridFactorYear": 2023}).status_code == 200
    saved = client.patch("/api/estate/policy", json={"tariff": 0.3}).json()
    assert (saved["tariff"], saved["peakTariff"], saved["offpeakTariff"], saved["gridFactorYear"]) == (0.3, 0.4, 0.2, 2023)
    assert client.patch("/api/estate/policy", json={"peakTariff": None}).json()["peakTariff"] is None
