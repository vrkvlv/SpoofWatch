from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parents[2] / "math"))

from detector import Detector, siem_alert
from backend.siem.wazuh import send_to_wazuh

DEFAULT_OSCILLATOR = "ocxo"
DEFAULT_SECTOR = "energy"
MAX_EVENTS_HISTORY = 100

app = FastAPI(
    title="SpoofWatch Backend API",
    description="Receives GNSS measurements, evaluates timing trust, and dispatches SIEM alerts.",
    version="0.1.0",
)

# TODO: change to frontend origin 
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class MeasurementIn(BaseModel):
    site_id: str
    site_name: str= "" 
    sector: str = DEFAULT_SECTOR      # energy / telecom / port
    osc: str = DEFAULT_OSCILLATOR     # clock type
    lat: float                        # latitude for the map
    lon: float                        #  longitude for the map
    time_error: float                 # GNSS vs local clock difference in seconds
    cn0_std: float       # signal strength spread across satellites in dB-Hz
    pos_jump: float      # position jump of static receiver in meters
    osnma_ok: int      # 1 if Galileo OSNMA passed, 0 if failed


detectors = {}    # site_id -> Detector
sites_state = {}  # site_id -> last state
events_log = []   # list of alerts


def get_or_create_detector(site_id, osc, sector):
    """Called by receive_measurement; gets or creates a detector for the site"""
    if site_id not in detectors:
        safe_sector = sector if sector in ("energy", "telecom") else DEFAULT_SECTOR
        safe_osc = osc if osc in ("tcxo", "ocxo", "rubidium") else DEFAULT_OSCILLATOR
        detectors[site_id] = Detector(osc=safe_osc, sector=safe_sector)
    return detectors[site_id]


def send_alert(site_id, verdict):
    """Called by receive_measurement; builds SIEM alert JSON and sends to Wazuh."""
    alert_payload = siem_alert(site_id, verdict)
    sent = send_to_wazuh(alert_payload)
    print(f"[SIEM] Sent to Wazuh ({sent}): {alert_payload}")
    

# API routes
@app.get("/health")
def health_check():
    """Returns server status."""
    return {"status": "ok"}


@app.post("/measurements")
def receive_measurement(data: MeasurementIn):
    """Runs detector step, updates site state, triggers SIEM alert if needed."""
    detector = get_or_create_detector(data.site_id, data.osc, data.sector)

    verdict = detector.step(
        time_error=data.time_error,
        cn0_std=data.cn0_std,
        pos_jump=data.pos_jump,
        osnma_ok=data.osnma_ok,
    )

    site_record = {
        "site_id": data.site_id,
        "site_name": data.site_name,
        "sector": data.sector,
        "lat": data.lat,
        "lon": data.lon,
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "time_error_s": data.time_error,
        "osnma_ok": data.osnma_ok,
        **verdict,
    }
    sites_state[data.site_id] = site_record

    if verdict["verdict"] != "trust":
        events_log.insert(0, site_record)
        del events_log[MAX_EVENTS_HISTORY:]
        send_alert(data.site_id, verdict)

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