"""SpoofWatch -> Wazuh transport: sends SIEM alerts as one-line JSON over syslog/UDP."""
import json
import os
import socket

WAZUH_HOST = os.getenv("WAZUH_HOST", "127.0.0.1")
WAZUH_SYSLOG_PORT = int(os.getenv("WAZUH_SYSLOG_PORT", "514"))
APP_TAG = "spoofwatch"


def send_to_wazuh(alert: dict) -> bool:
    """Called by backend/app/main.send_alert; calls socket.sendto (UDP to Wazuh manager remoted).

    Returns True if the datagram was sent, False on socket error.
    UDP has no delivery ack: True does not guarantee Wazuh received it.
    """
    payload = dict(alert)
    payload["app"] = APP_TAG
    
    message = json.dumps(payload, separators=(",", ":"), default=str)
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.sendto(message.encode("utf-8"), (WAZUH_HOST, WAZUH_SYSLOG_PORT))
        return True
    except OSError as exc:
        print(f"[SIEM] Wazuh send failed: {exc}")
        return False