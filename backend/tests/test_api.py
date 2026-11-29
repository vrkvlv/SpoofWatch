import pytest
from fastapi.testclient import TestClient
from backend.app import main

client = TestClient(main.app)


@pytest.fixture(autouse=True)
def reset_state():
    """Called by pytest before each test; resets memory and disk state."""
    main.detectors.clear()
    main.sites_state.clear()
    main.events_log.clear()
    if main.STATE_FILE.exists():
        main.STATE_FILE.unlink()
    yield
    if main.STATE_FILE.exists():
        main.STATE_FILE.unlink()


def test_health():
    """Called by pytest; checks GET /health."""
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_port_sector_and_metadata_persistence(monkeypatch):
    """Called by pytest; checks port sector support and lat/lon persistence across packets."""
    monkeypatch.setattr(main, "send_to_wazuh", lambda payload: True)

    r1 = client.post("/measurements", json={
        "site_id": "port-odesa-01",
        "site_name": "Port Odesa",
        "sector": "port",
        "lat": 46.48,
        "lon": 30.74,
        "time_error": 1e-8,
        "cn0_std": 3.5,
        "pos_jump": 1.0,
        "osnma_ok": 1,
    })
    assert r1.status_code == 200
    assert r1.json()["site"]["sector"] == "port"

    # Second packet without lat/lon/site_name must keep previous metadata
    r2 = client.post("/measurements", json={
        "site_id": "port-odesa-01",
        "time_error": 1e-8,
        "cn0_std": 3.5,
        "pos_jump": 1.0,
        "osnma_ok": 1,
    })
    site = r2.json()["site"]
    assert site["lat"] == 46.48
    assert site["lon"] == 30.74
    assert site["site_name"] == "Port Odesa"


def test_siem_deduplication_and_state_file(monkeypatch):
    """Called by pytest; checks SIEM alert fires only on verdict transitions and state persists on disk."""
    alerts = []
    monkeypatch.setattr(main, "send_to_wazuh", lambda payload: alerts.append(payload) or True)

    # Warm up clock (10 clean fixes)
    clean = {
        "site_id": "substation-kyiv-01",
        "site_name": "Substation Kyiv-01",
        "sector": "energy",
        "time_error": 8e-8,
        "cn0_std": 3.4,
        "pos_jump": 3.2,
        "osnma_ok": 1,
    }
    for _ in range(10):
        client.post("/measurements", json=clean)
    assert len(alerts) == 0

    # First attack -> transitions trust -> distrust -> 1 SIEM alert
    attack = {
        "site_id": "substation-kyiv-01",
        "time_error": 0.008,
        "cn0_std": 0.6,
        "pos_jump": 67.0,
        "osnma_ok": 0,
    }
    r_att1 = client.post("/measurements", json=attack)
    assert r_att1.json()["site"]["verdict"] == "distrust"
    assert len(alerts) == 1

    # Second identical attack -> still distrust -> NO duplicate SIEM alert
    client.post("/measurements", json=attack)
    assert len(alerts) == 1
    assert len(client.get("/events").json()) == 1

    # Simulate server restart: clear memory and reload from disk
    main.sites_state.clear()
    main.events_log.clear()
    main.load_state()
    assert "substation-kyiv-01" in main.sites_state
    assert main.sites_state["substation-kyiv-01"]["verdict"] == "distrust"