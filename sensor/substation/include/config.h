#pragma once
// All tunables of the substation mock-up (AGENTS.md: no magic numbers inside code).
#include <stdint.h>

constexpr uint8_t  PIN_RGB    = 48;  // on-board WS2812 of ESP32-S3-DevKitC-1 v1.0; v1.1 boards use 38
constexpr uint8_t  PIN_BUTTON = 0;   // on-board BOOT button, cycles demo states without the server
constexpr uint8_t  LED_LEVEL  = 40;  // 0..255, the on-board LED is blinding at full power

constexpr const char* MDNS_NAME = "substation";  // -> http://substation.local/
constexpr uint32_t DEBOUNCE_MS       = 250;
constexpr double   DEMO_HOLDOVER_MIN = 1.0;      // N95 used by the BOOT-button demo
constexpr uint32_t WIFI_RETRY_MS     = 10000;
constexpr uint32_t REACQUIRE_MS      = 10000; // back on GNSS only after this long without distrust
constexpr uint32_t POLL_INTERVAL_MS  = 1000;  // how often to ask the backend for the site state
constexpr uint32_t POLL_TIMEOUT_MS   = 400;   // keeps the web page responsive if the backend hangs
