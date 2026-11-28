#pragma once
// All tunables of the sensor live here (AGENTS.md: no magic numbers inside code).
#include <stdint.h>

// ---- Pins (ESP32-S3-DevKitC-1; avoids strapping pins 0/3/45/46 and USB pins 19/20) ----
constexpr int PIN_GNSS_RX = 18;  // ESP32 RX  <- GNSS TX
constexpr int PIN_GNSS_TX = 17;  // ESP32 TX  -> GNSS RX (optional)
constexpr int PIN_PPS     = 4;   // GNSS PPS / TIMEPULSE, rising edge = top of GNSS second
constexpr int PIN_RTC_SQW = 5;   // DS3231 SQW, open drain, captured on the sharp falling edge
constexpr int PIN_I2C_SDA = 8;
constexpr int PIN_I2C_SCL = 9;

constexpr uint32_t GNSS_BAUD   = 9600;  // u-blox factory default
constexpr uint8_t  DS3231_ADDR = 0x68;

// ---- Measurement ----
constexpr int    REF_FIX_SECONDS  = 60;   // average this many fixes to get the fixed reference point
constexpr double REF_LAT_DEG      = 0.0;  // set both non-zero to use a known point instead
constexpr double REF_LON_DEG      = 0.0;
constexpr int    MIN_SATS_FOR_CN0 = 4;    // fewer SNR values than this -> cn0_std = null
constexpr uint32_t SQW_TIMEOUT_S  = 2;    // no RTC edge for this many PPS -> RTC considered lost
constexpr double TICKS_EMA_ALPHA  = 1.0 / 16;  // smoothing of the ESP32 timebase calibration

// ---- Network ----
constexpr const char* SITE_ID        = "sensor-kai-window";  // same id as on the map
constexpr const char* SITE_NAME      = "KAI DHUB Live Window Sensor";
constexpr const char* SECTOR         = "energy";
constexpr const char* OSC            = "tcxo";   // DS3231 is a temperature-compensated XO
constexpr uint32_t    HTTP_TIMEOUT_MS = 400;
constexpr int         HTTP_QUEUE_LEN  = 10;  // measurements waiting to be sent; oldest dropped
