# SpoofWatch — Operator Web Console (`frontend/`)

**12th CASSINI Hackathon · Challenge #1: Cybersecurity for space-based strategic enablers**  
Shared GNSS spoofing & time-integrity map for Grid (`IEEE C37.118`), 5G Telecom (`ITU-T G.8271`), and Maritime Ports using **Galileo OSNMA** + Kalman Clock Holdover ($N_{95}$).

---

## Cold Start (< 30 seconds)

```bash
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173`**.

- Works **100% standalone** in `MODE: MOCK` (`public/mock/sites.json` + `public/mock/events.json`) with zero backend dependencies.
- Includes an **offline radar vector grid + Ukraine boundary fallback** if venue Wi-Fi drops and OpenStreetMap tiles cannot load.

---

## Pitch Click Script (0:00–3:00 Stage Cue Sheet)

| Pitch Time | Speaker | Your Action on UI |
| --- | --- | --- |
| **0:00–0:30** | **D** (Problem & user quote) | Keep console open in **all-green `TRUST` state** (`Kyiv 330kV Substation #01` selected). |
| **0:30–0:40** | **A** (SpoofWatch intro) | Show **All Ukraine** shared threat picture across Grid, 5G, Ports, and Live Window Sensor. |
| **0:40–0:55** | **A** (Galileo OSNMA role) | Click **`▶ Run Scenario: FGI Targeted Spoofing · Kyiv`** (or press `1`). Watch Kyiv cluster turn amber → **red (`DO NOT TRUST`)** with the Shared Threat Zone. |
| **0:55–1:05** | **A** (Math & confidence intervals) | Point to **`P(attack) = 0.97`**, **`Galileo OSNMA ✗`**, **`Δt = 4.1 ± 0.3 µs`**, **`Holdover N₉₅ = 11.0 ± 1.5 min`**, and the **Kalman Clock Error Cone** crossing `1.0 µs`. |
| **1:05–1:15** | **A / Robotics** | Point to **`RTC Holdover ENGAGED`** badge & **`Wazuh SIEM ✓`** event row (or click `SIEM JSON` if jury asks). |
| **Rehearsal** | — | Click **`Reset`** (or press `R`) to return instantly to all-green state. |

### Stage Keyboard Shortcuts
- `1` — Run **FGI Targeted Synchronous Spoofing (Kyiv Cluster)**
- `2` — Run **FGI Gradual Clock Ramp (CUSUM Early Warning)**
- `3` — Run **FGI Meaconing Replay (Black Sea / Odesa Port)**
- `R` — **Reset** all nodes to nominal `TRUST`

---

## Backend Integration Contract (with Cyber B — FastAPI)

Toggle **`MODE: MOCK` → `MODE: LIVE API`** in the top-right header (or set `VITE_API_BASE_URL=http://localhost:8000`). If the backend goes offline during demo, SpoofWatch automatically displays a non-blocking fallback banner and preserves the last known / mock state.

- `GET /sites` → `SiteTelemetry[]` (matches `public/mock/sites.json`)
- `GET /sites/{id}` → `SiteTelemetry`
- `GET /events?limit=20` → `SpoofEvent[]` (matches `public/mock/events.json`)
- `POST /scenarios/run` → `{ "scenario_id": "fgi_targeted_1" }`
- `POST /scenarios/reset` → resets scenario state

---

## Design Palette Tokens

| Role | Color | HEX |
| --- | --- | --- |
| Main Background | Deep Space Navy / Graphite | `#0B1120` |
| Cards & Panels | Dark Slate (border `#1E293B`) | `#151E32` |
| Brand Accent | Galileo Cyan / Electric | `#0EA5E9` |
| Status: Trusted | Emerald | `#10B981` |
| Status: Suspicious | Amber | `#F59E0B` |
| Status: Do Not Trust | Signal Red | `#EF4444` |
| Primary / Muted Text | Cold White / Slate Grey | `#F8FAFC` / `#94A3B8` |
