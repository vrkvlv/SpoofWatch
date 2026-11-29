# SpoofWatch — Operator Web Console (`frontend/`)

**12th CASSINI Hackathon · Challenge #1: Cybersecurity for space-based strategic enablers**  
Shared GNSS spoofing & time-integrity console for Grid (`IEEE C37.118`), 5G Telecom (`ITU-T G.8271`), and Maritime Ports using Kalman Clock Holdover ($N_{95}$), multi-check fusion (`position_jump`, `time_jump`, `gap_jump`, `cusum_alarm`, `cn0_uniform`, `osnma_fail`), and Wazuh SIEM alerts.

---

## Cold Start (< 30 seconds)

```bash
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173`**.

- Automatically detects a running FastAPI backend (`GET http://localhost:8000/health`) and switches to **`LIVE API`** mode.
- If the backend is offline, falls back cleanly to standalone **`DEMO / MOCK`** mode (`public/mock/sites.json` + `public/mock/events.json`) with offline vector Ukraine map fallback.

---

## Demo & Real Data Behavior

- **Real FGI-SpoofRepo replay (`TG_SFMC`, `TGS_L1_E1.dat`, 347 s):**
  - Clean segment (`0–94 s`): **95/95 `trust`** (**0 false alarms**).
  - Blind seconds (loss of lock): **25 s `suspect` (`no_data`)**.
  - Attack segment (`227 s` with fix): **`suspect`** with **`position_jump`** (`67.0 m` median, `108.5 m` max, threshold `34 m`, `p_attack = 0.3774`). Clock drift (`−1.532 ppm`) is unchanged (position spoofing, not time push), `OSNMA` is `no data`, and substation $N_{95}$ is `null` (`Немає даних`).
- **Live Hardware / Synthetic Time-Push Demo (`sensor/substation/test_feed.py`):**
  - Run `python sensor/substation/test_feed.py --server http://127.0.0.1:8000 --site substation-kyiv-01` to feed 90 clean seconds + 60 time-push attack seconds into the live backend. The console transitions `Kyiv 330kV Substation #01` from `trust` → `distrust` with real Kalman $N_{95}$ holdover and `OSC: OCXO`.

### Keyboard Shortcuts
- `1` — **FGI `TG_SFMC`** (real position-spoofing replay parameters)
- `2` — **TEXBAT ds3 (Model)** (simulated time push + CUSUM)
- `3` — **FGI Meaconing (Model)** (simulated dual-band RF replay)
- `R` — **Reset** (60 calm seconds in LIVE API to clear `distrust` hysteresis)
- `M` — Slide between workspace and **Threat Map**

---

## Backend Integration Contract (`backend/app/main.py` & `docs/contracts/`)

Default API base: `VITE_API_BASE_URL` or `http://localhost:8000`.

- `GET /health` → `{"status": "ok"}`
- `GET /sites` → `BackendVerdictRecord[]` (`docs/contracts/verdict.json`, includes `osc`, `checks_used`, `holdover_min`, `gap_jump_s`)
- `GET /events` → recent `suspect` / `distrust` events
- `POST /measurements` → `MeasurementIn` (`docs/contracts/measurement.json`)

Contract rules enforced in UI (`src/services/api.ts`):
- A check not in `checks_used` (e.g. `osnma_ok: null`) is always shown as **`no data`**, never `VALID` or `FAIL`.
- Missing `holdover_min: null` is shown as **`Немає даних`** / **`—`**, never substituted with a default number or `0.0m`.

---

## Design Palette Tokens

| Role | Color | HEX |
| --- | --- | --- |
| Outer Shell | Pure Obsidian Black | `#000000` |
| Surfaces & Panels | Deep Violet-Black | `#090711` / `#130E20` |
| Brand Accent | Electric Amethyst | `#A855F7` / `#C084FC` |
| Status: Trust | Emerald | `#10B981` |
| Status: Suspect | Amber | `#F59E0B` |
| Status: Distrust | Signal Red | `#EF4444` |
| Primary / Muted Text | Soft White / Lavender Grey | `#F7F5FF` / `#9E95B3` |
