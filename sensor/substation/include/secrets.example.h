#pragma once
// Copy this file to secrets.h (secrets.h is not in git) and fill in.
// ESP32-S3 sees only 2.4 GHz networks: on a phone hotspot turn on "2.4 GHz" / "maximize compatibility".
#define WIFI_SSID ""
#define WIFI_PASS ""
// Backend of Cyber B. The board polls BACKEND_URL/sites/SITE_ID every second.
// Leave BACKEND_URL empty to only accept POST /alert and the BOOT button.
#define BACKEND_URL "http://192.168.0.10:8000"
#define SITE_ID     "Substation-12"   // which site on the map this mock-up represents
