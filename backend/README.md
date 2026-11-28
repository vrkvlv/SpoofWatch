# SpoofWatch Backend & SIEM Integration

FastAPI service that ingests GNSS receiver telemetry, evaluates timing trust using the mathematical `Detector` module (`../math/detector.py`), maintains live site state for the frontend map, and forwards `suspect` / `distrust` alerts to **Wazuh SIEM** over UDP Syslog.

## Directory Structure

```text
backend/
├── __init__.py
├── README.md
├── requirements.txt
├── app/
│   └── main.py              # FastAPI endpoints & detector orchestration
└── siem/
    ├── __init__.py
    ├── wazuh.py             # UDP Syslog JSON sender (port 514)
    └── local_rules.xml      # Custom Wazuh detection rules (IDs 100500–100502)
```

---

## 1. Running the FastAPI Backend

Run all commands from the **repository root** (`SpoofWatch/`):

```bash
# Activate virtual environment (if used)
source venv/bin/activate

# Install dependencies
pip install -r backend/requirements.txt

# Start the API server
uvicorn backend.app.main:app --reload --host 0.0.0.0 --port 8000
```

- **Interactive API Docs (Swagger):** `http://127.0.0.1:8000/docs`
- **Health Check:** `GET http://127.0.0.1:8000/health`

### API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Service status check |
| `POST` | `/measurements` | Ingest GNSS telemetry, run `Detector.step()`, trigger SIEM alert if verdict != `trust` |
| `GET` | `/sites` | Current status of all monitored sites (for the frontend map) |
| `GET` | `/sites/{site_id}` | Latest telemetry and verdict for a specific site |
| `GET` | `/events` | History of recent `suspect` and `distrust` events (last 100) |

---

## 2. Setting Up & Running Wazuh SIEM (Docker)

Wazuh runs locally as a single-node Docker stack outside the `SpoofWatch` repository.

### Prerequisites
- Docker Engine + Docker Compose v2 (`>= 6 GB` RAM allocated to Docker)
- **Linux only:** set virtual memory map limit required by Wazuh Indexer:
  ```bash
  sudo sysctl -w vm.max_map_count=262144
  ```

### First-Time Deployment
```bash
# 1. Clone official Wazuh Docker repo outside SpoofWatch
cd ~
git clone https://github.com/wazuh/wazuh-docker.git -b v4.14.6
cd wazuh-docker/single-node

# 2. Generate internal TLS certificates
docker compose -f generate-indexer-certs.yml run --rm generator
```

### Enable UDP Syslog Input
Edit `config/wazuh_cluster/wazuh_manager.conf` and add the Syslog `<remote>` block next to the existing `<remote>` block inside `<ossec_config>`:

```xml
  <remote>
    <connection>syslog</connection>
    <port>514</port>
    <protocol>udp</protocol>
    <allowed-ips>0.0.0.0/0</allowed-ips>
  </remote>
```

Verify that port `"514:514/udp"` is mapped under `wazuh.manager` in `docker-compose.yml`, then start the stack:

```bash
docker compose up -d
```

- **Wazuh Dashboard:** `https://localhost` (default credentials: `admin` / `SecretPassword`)

### Install Custom SpoofWatch Rules
From the `wazuh-docker/single-node` directory, copy `backend/siem/local_rules.xml` into the running manager and restart it (adjust `/path/to/SpoofWatch` to your local clone path):

```bash
docker compose cp /path/to/SpoofWatch/backend/siem/local_rules.xml wazuh.manager:/var/ossec/etc/rules/local_rules.xml
docker compose exec wazuh.manager chown wazuh:wazuh /var/ossec/etc/rules/local_rules.xml
docker compose exec wazuh.manager /var/ossec/bin/wazuh-control restart
```

---

## 3. End-to-End Verification

Send a simulated GNSS spoofing measurement to the backend:

```bash
curl -s -X POST http://127.0.0.1:8000/measurements \
  -H "Content-Type: application/json" \
  -d '{
    "site_id": "substation-kyiv-01",
    "seq": 128,
    "gnss_utc": "2023-10-03T14:21:50Z",
    "time_error": 0.0080374,
    "cn0_std": 3.30,
    "pos_jump": 65.56,
    "osnma_ok": null,
    "fix": true,
    "sats": 11,
    "lat": 60.18226,
    "lon": 24.82844,
    "sector": "energy"
  }'
```

1. **Backend console** logs: `[SIEM] Sent to Wazuh (True): {'site': 'substation-kyiv-1', 'verdict': 'distrust', ...}`
2. **Wazuh Dashboard** (`https://localhost` → **Threat Hunting** → **Events**, filter `rule.groups:spoofwatch`) displays a **Level 12** alert (`Rule 100502`):
   `SpoofWatch: GNSS SPOOFING, DISTRUST at site substation-kyiv-1, p_attack=0.977600, holdover 0 min`

---

## Environment Variables (Optional)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `WAZUH_HOST` | `127.0.0.1` | Target IP/hostname of the Wazuh Manager |
| `WAZUH_SYSLOG_PORT` | `514` | UDP Syslog port on the Wazuh Manager |