// SpoofWatch live sensor firmware (ESP32-S3).
//
// Every GNSS second (PPS edge) it produces one measurement:
//   offset_ns    phase of the DS3231 RTC 1 Hz edge relative to the GNSS PPS edge (unwrapped)
//   time_error   offset relative to the first sample, in seconds (what Detector.step() expects)
//   cn0_std      sample std of satellite SNR (dB-Hz) from NMEA GSV
//   pos_jump     distance of the GGA fix from a fixed reference point, m
//   osnma_ok     null: this receiver does not verify OSNMA
// JSON fields follow docs/contracts/measurement.json (missing value = null, never 0 or -1).
//
// Output:
//   Serial  "CLK,<second>,<offset_ns>"  -> sensor/logs/clock_log.csv for math/analyze_clock.py
//   Serial  "MEAS,<json>"               -> same JSON that goes to the server
//   HTTP    POST <json> to SERVER_URL   (separate task, never blocks the measurement loop)
//
// Timing: both edges are timestamped in hardware by the MCPWM capture timer (80 MHz, 12.5 ns),
// not by interrupts + micros(). The ESP32 crystal itself is calibrated against PPS every second.

#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <math.h>
#include "driver/mcpwm_cap.h"
#include "driver/gpio.h"
#include "config.h"
#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif

// ============================ hardware edge capture ============================

enum : uintptr_t { CH_PPS = 0, CH_SQW = 1 };

static mcpwm_cap_timer_handle_t   g_capTimer = nullptr;
static mcpwm_cap_channel_handle_t g_ppsChan  = nullptr;
static mcpwm_cap_channel_handle_t g_sqwChan  = nullptr;
static uint32_t g_capHz = 0;  // nominal capture clock

static portMUX_TYPE g_mux = portMUX_INITIALIZER_UNLOCKED;
static volatile uint32_t g_ppsTick = 0, g_sqwTick = 0;    // capture counter at the last edge
static volatile uint32_t g_ppsCount = 0, g_sqwCount = 0;  // number of edges seen

// Capture ISR. Called by: MCPWM driver on every captured edge. Calls: nothing.
static bool IRAM_ATTR onEdge(mcpwm_cap_channel_handle_t, const mcpwm_capture_event_data_t* ev,
                             void* arg) {
  portENTER_CRITICAL_ISR(&g_mux);
  if ((uintptr_t)arg == CH_PPS) { g_ppsTick = ev->cap_value; g_ppsCount = g_ppsCount + 1; }
  else                          { g_sqwTick = ev->cap_value; g_sqwCount = g_sqwCount + 1; }
  portEXIT_CRITICAL_ISR(&g_mux);
  return false;
}

// Creates one capture channel on a GPIO. Called by: setupCapture. Calls: MCPWM driver.
static void addChannel(int gpio, bool rising, uintptr_t id, mcpwm_cap_channel_handle_t* out) {
  mcpwm_capture_channel_config_t cfg = {};
  cfg.gpio_num = gpio;
  cfg.prescale = 1;
  cfg.flags.pos_edge = rising;
  cfg.flags.neg_edge = !rising;
  ESP_ERROR_CHECK(mcpwm_new_capture_channel(g_capTimer, &cfg, out));
  gpio_pullup_en((gpio_num_t)gpio);  // SQW is open drain; harmless on the push-pull PPS line
  mcpwm_capture_event_callbacks_t cbs = {};
  cbs.on_cap = onEdge;
  ESP_ERROR_CHECK(mcpwm_capture_channel_register_event_callbacks(*out, &cbs, (void*)id));
  ESP_ERROR_CHECK(mcpwm_capture_channel_enable(*out));
}

// Starts the shared capture timer with PPS and SQW channels. Called by: setup.
static void setupCapture() {
  mcpwm_capture_timer_config_t tcfg = {};
  tcfg.group_id = 0;
  tcfg.clk_src = MCPWM_CAPTURE_CLK_SRC_DEFAULT;
  ESP_ERROR_CHECK(mcpwm_new_capture_timer(&tcfg, &g_capTimer));
  addChannel(PIN_PPS, true, CH_PPS, &g_ppsChan);
  addChannel(PIN_RTC_SQW, false, CH_SQW, &g_sqwChan);
  ESP_ERROR_CHECK(mcpwm_capture_timer_enable(g_capTimer));
  ESP_ERROR_CHECK(mcpwm_capture_timer_start(g_capTimer));
  ESP_ERROR_CHECK(mcpwm_capture_timer_get_resolution(g_capTimer, &g_capHz));
}

// ================================ DS3231 RTC ================================

// Switches DS3231 SQW pin to a 1 Hz square wave. Called by: setup. Calls: Wire.
static bool setupRtcSquareWave() {
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Wire.beginTransmission(DS3231_ADDR);
  Wire.write(0x0E);  // control register
  Wire.write(0x00);  // oscillator on, RS2:RS1 = 00 (1 Hz), INTCN = 0 (square wave), alarms off
  return Wire.endTransmission() == 0;
}

// ================================ NMEA parsing ================================

struct Fix {
  bool   valid = false;
  double lat = NAN, lon = NAN;  // degrees
  int    sats = 0;
  char   utc[12] = "";
  char   date[8] = "";  // ddmmyy from the last RMC; GGA carries only the time
};

static Fix    g_fix;
static float  g_snr[96];  // SNR values collected since the last PPS
static int    g_nSnr = 0;
static char   g_line[160];
static size_t g_len = 0;

// Called by: handleNmea. Calls: nothing.
static bool nmeaChecksumOk(const char* s) {
  const char* star = strchr(s, '*');
  if (!star || s[0] != '$') return false;
  uint8_t c = 0;
  for (const char* p = s + 1; p < star; ++p) c ^= (uint8_t)*p;
  return strtol(star + 1, nullptr, 16) == c;
}

// Splits in place at ',' and '*', keeping empty fields. Called by: handleNmea.
static int splitFields(char* s, char* f[], int maxF) {
  int n = 0;
  f[n++] = s;
  for (char* p = s; *p && n < maxF; ++p)
    if (*p == ',' || *p == '*') { *p = '\0'; f[n++] = p + 1; }
  return n;
}

// ddmm.mmmm + hemisphere -> signed degrees. Called by: handleNmea.
static double nmeaToDeg(const char* v, const char* hemi) {
  if (!*v) return NAN;
  double x = atof(v);
  int deg = (int)(x / 100);
  double d = deg + (x - deg * 100) / 60.0;
  return (*hemi == 'S' || *hemi == 'W') ? -d : d;
}

// Handles one complete NMEA sentence (GGA and GSV of any talker). Called by: readGnss.
static void handleNmea(char* s) {
  if (!nmeaChecksumOk(s)) return;
  char* f[40];
  int n = splitFields(s, f, 40);
  if (strlen(f[0]) != 6) return;
  const char* type = f[0] + 3;

  if (!strcmp(type, "GGA") && n >= 8) {
    g_fix.valid = atoi(f[6]) > 0;
    g_fix.lat = nmeaToDeg(f[2], f[3]);
    g_fix.lon = nmeaToDeg(f[4], f[5]);
    g_fix.sats = atoi(f[7]);
    strlcpy(g_fix.utc, f[1], sizeof g_fix.utc);
  } else if (!strcmp(type, "RMC") && n >= 10 && strlen(f[9]) == 6) {
    strlcpy(g_fix.date, f[9], sizeof g_fix.date);
  } else if (!strcmp(type, "GSV")) {
    // groups of 4 from field 4: PRN, elevation, azimuth, SNR (empty SNR = not tracked)
    for (int i = 4; i + 3 < n; i += 4)
      if (*f[i + 3] && g_nSnr < (int)(sizeof g_snr / sizeof g_snr[0]))
        g_snr[g_nSnr++] = atof(f[i + 3]);
  }
}

// Reads all available GNSS bytes. Called by: loop. Calls: handleNmea.
static void readGnss() {
  while (Serial1.available()) {
    char c = (char)Serial1.read();
    if (c == '\n' || c == '\r') {
      if (g_len) { g_line[g_len] = '\0'; handleNmea(g_line); g_len = 0; }
    } else if (g_len < sizeof g_line - 1) {
      g_line[g_len++] = c;
    } else {
      g_len = 0;  // overlong garbage line
    }
  }
}

// ============================== measurement ==============================

static double g_ticksPerSec = 0;      // ESP32 capture ticks per GNSS second (calibrated)
static bool   g_haveOffset = false;
static double g_offsetNs = 0, g_offset0Ns = 0;
static double g_refLat = REF_LAT_DEG, g_refLon = REF_LON_DEG;
static double g_sumLat = 0, g_sumLon = 0;
static int    g_nRef = 0;

// Standard deviation of SNRs, or NAN if too few. Called by: onSecond.
static double cn0Std() {
  if (g_nSnr < MIN_SATS_FOR_CN0) return NAN;
  double m = 0, v = 0;
  for (int i = 0; i < g_nSnr; ++i) m += g_snr[i];
  m /= g_nSnr;
  for (int i = 0; i < g_nSnr; ++i) v += (g_snr[i] - m) * (g_snr[i] - m);
  return sqrt(v / (g_nSnr - 1));
}

// Distance of the current fix from the reference point, NAN until it exists. Called by: onSecond.
static double posJumpM() {
  if (!g_fix.valid || isnan(g_fix.lat)) return NAN;
  bool fixedRef = REF_LAT_DEG != 0.0 && REF_LON_DEG != 0.0;
  if (!fixedRef && g_nRef < REF_FIX_SECONDS) {  // still averaging the reference point
    g_sumLat += g_fix.lat; g_sumLon += g_fix.lon;
    if (++g_nRef == REF_FIX_SECONDS) { g_refLat = g_sumLat / g_nRef; g_refLon = g_sumLon / g_nRef; }
    return NAN;
  }
  double dLat = (g_fix.lat - g_refLat) * DEG_TO_RAD;
  double dLon = (g_fix.lon - g_refLon) * DEG_TO_RAD * cos(g_refLat * DEG_TO_RAD);
  return 6371000.0 * sqrt(dLat * dLat + dLon * dLon);
}

// ================================ HTTP sender ================================

struct Msg { char json[512]; };
static QueueHandle_t     g_queue = nullptr;
static volatile uint32_t g_httpFails = 0;

// Sends queued measurements so a slow server never delays the PPS loop.
// Called by: FreeRTOS (task). Calls: HTTPClient.
static void httpTask(void*) {
  Msg m;
  HTTPClient http;
  for (;;) {
    if (xQueueReceive(g_queue, &m, portMAX_DELAY) != pdTRUE) continue;
    if (WiFi.status() != WL_CONNECTED) { g_httpFails = g_httpFails + 1; continue; }
    http.begin(SERVER_URL);
    http.setTimeout(HTTP_TIMEOUT_MS);
    http.addHeader("Content-Type", "application/json");
    int code = http.POST((uint8_t*)m.json, strlen(m.json));
    if (code < 200 || code >= 300) g_httpFails = g_httpFails + 1;
    http.end();
  }
}

// Puts a measurement in the send queue, dropping the oldest if full. Called by: onSecond.
static void enqueue(const char* json) {
  if (!g_queue) return;
  Msg m;
  strlcpy(m.json, json, sizeof m.json);
  if (xQueueSend(g_queue, &m, 0) != pdTRUE) {
    Msg old;
    xQueueReceive(g_queue, &old, 0);
    xQueueSend(g_queue, &m, 0);
  }
}

// Writes a JSON number, or null for NAN. Called by: onSecond.
static void jsonNum(char* out, size_t len, const char* fmt, double v) {
  if (isnan(v)) strlcpy(out, "null", len); else snprintf(out, len, fmt, v);
}

// =============================== per-second work ===============================

static uint32_t g_prevPpsTick = 0;
static uint32_t g_lastSqwCount = 0, g_sqwMissing = 0;

// One GNSS second. Called by: loop on each new PPS edge. Calls: everything above.
static void onSecond(uint32_t second, uint32_t ppsTick, uint32_t sqwTick, uint32_t sqwCount) {
  // 1. calibrate the ESP32 timebase against GNSS (removes the ESP crystal error from offset_ns)
  if (second > 1) {
    double t = (double)(uint32_t)(ppsTick - g_prevPpsTick);
    if (fabs(t / g_capHz - 1.0) < 1e-3)  // ignore gaps / glitches
      g_ticksPerSec = g_ticksPerSec == 0 ? t : g_ticksPerSec + TICKS_EMA_ALPHA * (t - g_ticksPerSec);
  }
  g_prevPpsTick = ppsTick;

  // 2. RTC phase relative to GNSS, unwrapped so it is continuous over hours
  g_sqwMissing = (sqwCount == g_lastSqwCount) ? g_sqwMissing + 1 : 0;
  g_lastSqwCount = sqwCount;
  bool rtcOk = g_ticksPerSec > 0 && sqwCount > 0 && g_sqwMissing < SQW_TIMEOUT_S;
  double timeErrorS = NAN;
  if (rtcOk) {
    double d = (double)(int32_t)(sqwTick - ppsTick) * 1e9 / g_ticksPerSec;  // ns
    double ref = g_haveOffset ? g_offsetNs : 0.0;
    while (d - ref > 0.5e9)  d -= 1e9;
    while (d - ref < -0.5e9) d += 1e9;
    g_offsetNs = d;
    if (!g_haveOffset) { g_offset0Ns = d; g_haveOffset = true; }
    timeErrorS = (g_offsetNs - g_offset0Ns) * 1e-9;
    Serial.printf("CLK,%lu,%.3f\n", (unsigned long)second, g_offsetNs);
  }

  // 3. signal and position checks
  double cn0 = cn0Std();
  g_nSnr = 0;
  double jump = posJumpM();

  // ISO 8601 UTC from GGA time + RMC date, null until both are known
  char utc[32] = "null";
  if (strlen(g_fix.utc) >= 6 && strlen(g_fix.date) == 6)
    snprintf(utc, sizeof utc, "\"20%.2s-%.2s-%.2sT%.2s:%.2s:%.2sZ\"", g_fix.date + 4, g_fix.date + 2,
             g_fix.date, g_fix.utc, g_fix.utc + 2, g_fix.utc + 4);

  // map position: the reference point once known, else the current fix
  bool refReady = (REF_LAT_DEG != 0.0 && REF_LON_DEG != 0.0) || g_nRef >= REF_FIX_SECONDS;
  double lat = refReady ? g_refLat : g_fix.lat, lon = refReady ? g_refLon : g_fix.lon;

  char te[24], cs[16], pj[16], la[20], lo[20], json[512];
  jsonNum(te, sizeof te, "%.6e", timeErrorS);
  jsonNum(cs, sizeof cs, "%.2f", cn0);
  jsonNum(pj, sizeof pj, "%.2f", jump);
  jsonNum(la, sizeof la, "%.7f", lat);
  jsonNum(lo, sizeof lo, "%.7f", lon);
  snprintf(json, sizeof json,
           "{\"site_id\":\"%s\",\"site_name\":\"%s\",\"sector\":\"%s\",\"osc\":\"%s\","
           "\"seq\":%lu,\"gnss_utc\":%s,\"time_error\":%s,\"cn0_std\":%s,\"pos_jump\":%s,"
           "\"osnma_ok\":null,\"fix\":%s,\"sats\":%d,\"lat\":%s,\"lon\":%s}",
           SITE_ID, SITE_NAME, SECTOR, OSC, (unsigned long)second, utc, te, cs, pj,
           g_fix.valid ? "true" : "false", g_fix.sats, la, lo);
  Serial.printf("MEAS,%s\n", json);
  enqueue(json);

  if (second % 60 == 0)
    Serial.printf("# wifi=%d http_fails=%lu ticks_per_s=%.1f\n", WiFi.status() == WL_CONNECTED,
                  (unsigned long)g_httpFails, g_ticksPerSec);
}

// ================================== main ==================================

static uint32_t g_lastPpsCount = 0;
static uint32_t g_lastPpsMs = 0;

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("# SpoofWatch sensor starting");

  Serial1.begin(GNSS_BAUD, SERIAL_8N1, PIN_GNSS_RX, PIN_GNSS_TX);
  Serial.printf("# DS3231 1 Hz: %s\n", setupRtcSquareWave() ? "ok" : "NOT FOUND (check I2C)");
  setupCapture();
  Serial.printf("# capture clock: %lu Hz\n", (unsigned long)g_capHz);

  if (strlen(WIFI_SSID)) {
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    g_queue = xQueueCreate(HTTP_QUEUE_LEN, sizeof(Msg));
    xTaskCreatePinnedToCore(httpTask, "http", 8192, nullptr, 1, nullptr, 0);
  } else {
    Serial.println("# no WIFI_SSID: serial only");
  }
  g_lastPpsMs = millis();
}

void loop() {
  readGnss();

  uint32_t ppsCount, ppsTick, sqwTick, sqwCount;
  portENTER_CRITICAL(&g_mux);
  ppsCount = g_ppsCount; ppsTick = g_ppsTick; sqwTick = g_sqwTick; sqwCount = g_sqwCount;
  portEXIT_CRITICAL(&g_mux);

  if (ppsCount != g_lastPpsCount) {
    g_lastPpsCount = ppsCount;
    g_lastPpsMs = millis();
    onSecond(ppsCount, ppsTick, sqwTick, sqwCount);
  } else if (millis() - g_lastPpsMs > 5000) {
    Serial.println("# no PPS for 5 s (no fix yet, or PPS not wired)");
    g_lastPpsMs = millis();
  }
}
