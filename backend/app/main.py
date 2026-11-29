import json
from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional

import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parents[2] / "math"))

from detector import Detector, siem_alert
from spoofmath import TOLERANCE
from backend.siem.wazuh import send_to_wazuh

DEFAULT_OSCILLATOR = "ocxo"
DEFAULT_SECTOR = "energy"
MAX_EVENTS_HISTORY = 100
ALLOWED_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]
STATE_FILE = Path(__file__).resolve().parents[1] / "state.json"

app = FastAPI(
    title="SpoofWatch Backend API",
    description="Receives GNSS measurements, evaluates timing trust, and dispatches SIEM alerts.",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)


class MeasurementIn(BaseModel):
    site_id: str
    seq: Optional[int] = None
    gnss_utc: Optional[str] = None
    time_error: Optional[float] = None
    cn0_std: Optional[float] = None
    pos_jump: Optional[float] = None
    osnma_ok: Optional[int] = None
    fix: Optional[bool] = None
    sats: Optional[int] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    site_name: str = ""
    sector: str = DEFAULT_SECTOR
    osc: str = DEFAULT_OSCILLATOR


detectors = {}    # site_id -> Detector
sites_state = {}  # site_id -> last state
events_log = []   # list of alerts


def load_state():
    """Called at startup; loads saved sites_state and events_log from disk."""
    if not STATE_FILE.exists():
        return
    try:
        data = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        sites_state.update(data.get("sites_state", {}))
        events_log.extend(data.get("events_log", [])[:MAX_EVENTS_HISTORY])
    except Exception as exc:
        print(f"[STATE] Failed to load state: {exc}")


def save_state():
    """Called by receive_measurement; saves sites_state and events_log to disk."""
    try:
        payload = {"sites_state": sites_state, "events_log": events_log[:MAX_EVENTS_HISTORY]}
        STATE_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    except Exception as exc:
        print(f"[STATE] Failed to save state: {exc}")


def get_or_create_detector(site_id, osc, sector):
    """Called by receive_measurement; gets or creates a detector for the site"""
    if site_id not in detectors:
        valid_sectors = set(TOLERANCE.keys()) | {"energy", "telecom", "port"}
        safe_sector = sector if (sector in valid_sectors and sector in TOLERANCE) else DEFAULT_SECTOR
        safe_osc = osc if osc in ("tcxo", "ocxo", "rubidium") else DEFAULT_OSCILLATOR
        detectors[site_id] = Detector(osc=safe_osc, sector=safe_sector)
    return detectors[site_id]


def send_alert(site_id, verdict):
    """Called by receive_measurement; builds SIEM alert JSON and sends to Wazuh."""
    alert_payload = siem_alert(site_id, verdict)
    sent = send_to_wazuh(alert_payload)
    print(f"[SIEM] Sent to Wazuh ({sent}): {alert_payload}")


load_state()


# API routes
@app.get("/health")
def health_check():
    """Returns server status."""
    return {"status": "ok"}


@app.post("/measurements")
def receive_measurement(data: MeasurementIn):
    """Runs detector step, updates site state, triggers SIEM alert if needed."""
    prev = sites_state.get(data.site_id, {})
    prev_verdict = prev.get("verdict", "trust")

    effective_sector = data.sector or prev.get("sector") or DEFAULT_SECTOR
    effective_name = data.site_name if data.site_name else prev.get("site_name", "")
    effective_lat = data.lat if data.lat is not None else prev.get("lat")
    effective_lon = data.lon if data.lon is not None else prev.get("lon")

    detector = get_or_create_detector(data.site_id, data.osc, effective_sector)

    verdict = detector.step(
        time_error=data.time_error,
        cn0_std=data.cn0_std,
        pos_jump=data.pos_jump,
        osnma_ok=data.osnma_ok,
    )

    site_record = {
        "site_id": data.site_id,
        "site_name": effective_name,
        "sector": effective_sector,
        "lat": effective_lat,
        "lon": effective_lon,
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "time_error_s": data.time_error,
        "osnma_ok": data.osnma_ok,
        **verdict,
    }
    sites_state[data.site_id] = site_record

    if verdict["verdict"] != "trust" and verdict["verdict"] != prev_verdict:
        events_log.insert(0, site_record)
        del events_log[MAX_EVENTS_HISTORY:]
        send_alert(data.site_id, verdict)

    save_state()
    return {"ok": True, "site": site_record}


@app.get("/sites")
def list_sites():
    """Called by frontend map; Returns current state of all monitored sites."""
    return list(sites_state.values())


@app.get("/sites/{site_id}")
def get_site(site_id: str):
    """Returns single site state."""
    if site_id not in sites_state:
        raise HTTPException(status_code=404, detail="Site not found")
    return sites_state[site_id]


@app.get("/events")
def list_events():
    """Called by frontend event feed;Returns recent suspect/distrust events."""
    return events_log