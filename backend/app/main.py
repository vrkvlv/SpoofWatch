from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

DEFAULT_OSCILLATOR = "ocxo"
DEFAULT_SECTOR = "energy"
MAX_EVENTS_HISTORY = 100
SIMULATED_DRIFT_THRESHOLD_S = 0.0000015 # 1.5 microseconds in seconds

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
    osnma_ok: float      # 1 if Galileo OSNMA passed, 0 if failed


detectors = {}    # site_id -> Detector
sites_state = {}  # site_id -> last state
events_log = []   # list of alerts


# TODO:  replace this MOCK by math.detector.Detector from Cyber A
class MockDetector:
    """MOCK detector used until Cyber A merges math/detector.py into main."""

    def __init__(self, osc=DEFAULT_OSCILLATOR, sector=DEFAULT_SECTOR):
        self.osc = osc
        self.sector = sector

    def step(self, time_error, cn0_std, pos_jump, osnma_ok):
        """MOCK receives measurements and determines if to trust"""
        if osnma_ok == 0 or abs(time_error) > SIMULATED_DRIFT_THRESHOLD_S:
            return {
                "z": 4.8,
                "p_attack": 0.97,
                "verdict": "distrust",
                "reasons": ["Galileo OSNMA check failed", f"Time error {time_error * 1e6:.2f} us exceeds threshold"],
                "holdover_min": 11.0,
            }
        return {
            "z": 0.2,
            "p_attack": 0.02,
            "verdict": "trust",
            "reasons": ["Galileo OSNMA verified", "Clock drift within tolerance"],
            "holdover_min": 240.0,
        }


def get_or_create_detector(site_id, osc, sector):
    """Called by receive_measurement; gets or creates a detector for the site"""
    if site_id not in detectors:
        # TODO:  replace MockDetector with  Detector
        detectors[site_id] = MockDetector(osc=osc, sector=sector)
    return detectors[site_id]


def send_alert(site_id, verdict):
    """Called by receive_measurement; sends non-trust alerts to SIEM."""
    # TODO: connect real Wazuh webhook from backend/siem/
    print(f"[SIEM] Alert for {site_id}: {verdict['verdict']} (p={verdict['p_attack']})")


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
    """Returns current state of all monitored sites."""
    return list(sites_state.values())


@app.get("/sites/{site_id}")
def get_site(site_id: str):
    """Returns single site state."""
    if site_id not in sites_state:
        raise HTTPException(status_code=404, detail="Site not found")
    return sites_state[site_id]


@app.get("/events")
def list_events():
    """Returns recent suspect/distrust events."""
    return events_log