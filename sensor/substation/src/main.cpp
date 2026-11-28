// SpoofWatch substation mock-up (ESP32-S3, no extra modules).
//
// Gets the verdict for its site in two ways (whichever is available):
//   - polls GET BACKEND_URL/sites/SITE_ID every second (needs nothing from the backend team),
//   - accepts POST /alert with the SIEM alert JSON {"verdict", "p_attack", "reasons", "holdover_min"},
//     only with the header X-SpoofWatch-Token = ALERT_TOKEN (threat model T2: otherwise one request
//     with "verdict": "trust" would silence the alarm). No token configured -> /alert is disabled.
// The board then:
//   - shows the verdict on the on-board RGB LED (green / yellow / blinking red),
//   - on "distrust" switches the substation to its own clock (the ESP32 crystal) and counts the
//     remaining N95 locally (the server repeats the same holdover_min every second),
//   - goes back to GNSS only after REACQUIRE_MS without "distrust" (a real substation does not
//     re-lock on one good second; this also rides out a flapping verdict),
//   - serves a web page at / with the verdict and a big countdown.
// The BOOT button cycles trust -> suspect -> distrust -> trust for a demo without the server;
// while the demo is on, backend updates are ignored so they do not overwrite it.

#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <HTTPClient.h>
#include <ESPmDNS.h>
#include <math.h>
#include "config.h"
#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif
#ifndef BACKEND_URL      // older secrets.h without the polling settings
#define BACKEND_URL ""
#endif
#ifndef SITE_ID
#define SITE_ID ""
#endif
#ifndef ALERT_TOKEN      // no token configured -> POST /alert stays disabled
#define ALERT_TOKEN ""
#endif

// ================================ state ================================

enum class Verdict { Unknown, Trust, Suspect, Distrust };

struct State {
  Verdict  verdict = Verdict::Unknown;
  double   pAttack = NAN;
  String   reasons = "";
  double   holdoverMin = NAN;   // N95 at the moment the substation went on its own clock
  uint32_t holdoverStartMs = 0;
  uint32_t lastMsgMs = 0;
  String   source = "none";     // "server" or "button"
};

static State     g_state;
static bool      g_demoActive = false;  // BOOT-button demo pauses backend polling
static uint32_t  g_calmSinceMs = 0;     // first non-distrust message while on own clock, 0 = none
static WebServer g_server(80);

// Name of a verdict for JSON and logs. Called by: handleState, setVerdict.
static const char* verdictName(Verdict v) {
  switch (v) {
    case Verdict::Trust:    return "trust";
    case Verdict::Suspect:  return "suspect";
    case Verdict::Distrust: return "distrust";
    default:                return "unknown";
  }
}

// Seconds of holdover left, NAN when not on own clock. Called by: updateLed, handleState.
static double remainingS() {
  if (g_state.verdict != Verdict::Distrust || isnan(g_state.holdoverMin)) return NAN;
  double left = g_state.holdoverMin * 60.0 - (millis() - g_state.holdoverStartMs) / 1000.0;
  return left > 0 ? left : 0;
}

// Applies a new verdict; starts the local countdown only on entering distrust.
// Called by: handleAlert, checkButton.
static void setVerdict(Verdict v, double pAttack, double holdoverMin, const String& reasons,
                       const char* source) {
  // On own clock: stay there until GNSS has looked fine for REACQUIRE_MS (button demo excepted).
  if (g_state.verdict == Verdict::Distrust && strcmp(source, "button") != 0) {
    if (v == Verdict::Distrust) {
      g_calmSinceMs = 0;
    } else {
      if (g_calmSinceMs == 0) {
        g_calmSinceMs = millis();
        Serial.printf("server says %s, staying on own clock for %lu s before re-locking to GNSS\n",
                      verdictName(v), (unsigned long)(REACQUIRE_MS / 1000));
      }
      if (millis() - g_calmSinceMs < REACQUIRE_MS) { g_state.lastMsgMs = millis(); return; }
    }
  }
  g_calmSinceMs = 0;
  bool entering = v == Verdict::Distrust && g_state.verdict != Verdict::Distrust;
  if (entering) {
    g_state.holdoverMin = holdoverMin;
    g_state.holdoverStartMs = millis();
  } else if (v != Verdict::Distrust) {
    g_state.holdoverMin = NAN;
  } else if (isnan(g_state.holdoverMin) && !isnan(holdoverMin)) {
    g_state.holdoverMin = holdoverMin;  // first distrust message came without N95
    g_state.holdoverStartMs = millis();
  }
  if (v != g_state.verdict)
    Serial.printf("verdict %s -> %s (from %s)\n", verdictName(g_state.verdict), verdictName(v), source);
  g_state.verdict = v;
  g_state.pAttack = pAttack;
  g_state.reasons = reasons;
  g_state.lastMsgMs = millis();
  g_state.source = source;
}

// ========================= minimal JSON field readers =========================
// The server JSON is flat and small, so no JSON library is needed.

// Value of "key": "..." or empty. Called by: handleAlert.
static String jsonString(const String& body, const char* key) {
  String k = String("\"") + key + "\"";
  int i = body.indexOf(k);
  if (i < 0) return "";
  i = body.indexOf(':', i + k.length());
  int a = body.indexOf('"', i + 1);
  int b = a < 0 ? -1 : body.indexOf('"', a + 1);
  return (i < 0 || b < 0) ? "" : body.substring(a + 1, b);
}

// Value of "key": number, NAN for null or missing. Called by: handleAlert.
static double jsonNumber(const String& body, const char* key) {
  String k = String("\"") + key + "\"";
  int i = body.indexOf(k);
  if (i < 0) return NAN;
  i = body.indexOf(':', i + k.length());
  if (i < 0) return NAN;
  while (++i < (int)body.length() && body[i] == ' ') {}
  if (i >= (int)body.length() || body[i] == 'n') return NAN;
  return body.substring(i).toDouble();
}

// Raw content of "key": [ ... ]. Called by: handleAlert.
static String jsonArray(const String& body, const char* key) {
  String k = String("\"") + key + "\"";
  int i = body.indexOf(k);
  int a = i < 0 ? -1 : body.indexOf('[', i);
  int b = a < 0 ? -1 : body.indexOf(']', a);
  return b < 0 ? "" : body.substring(a + 1, b);
}

// ================================ web ================================

static const char PAGE[] PROGMEM = R"HTML(<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Substation</title>
<style>body{font-family:system-ui,sans-serif;background:#111;color:#eee;text-align:center;margin:0;padding:2em}
#v{font-size:3em;font-weight:700;padding:.4em;border-radius:12px}#t{font-size:5em;font-variant-numeric:tabular-nums}
.trust{background:#1b5e20}.suspect{background:#8d6e00}.distrust{background:#b71c1c}.unknown{background:#333}
small{color:#999}</style></head><body>
<div id="v" class="unknown">…</div><p id="clk"></p><div id="t"></div><p id="r"></p><small id="m"></small>
<script>
async function tick(){try{const s=await (await fetch('/state')).json();
const v=document.getElementById('v');v.textContent=s.verdict.toUpperCase();v.className=s.verdict;
document.getElementById('clk').textContent=s.clock=='own'?'Clock: own oscillator (GNSS not trusted)':'Clock: GNSS';
const t=document.getElementById('t');
if(s.remaining_s===null){t.textContent='';}else{const r=Math.ceil(s.remaining_s);
t.textContent=r>0?String(Math.floor(r/60)).padStart(2,'0')+':'+String(r%60).padStart(2,'0'):'TOLERANCE EXCEEDED';}
document.getElementById('r').textContent=s.reasons?('reasons: '+s.reasons):'';
document.getElementById('m').textContent='P(attack) '+(s.p_attack??'–')+' · source '+s.source+' · last message '+s.age_s+' s ago';
}catch(e){document.getElementById('m').textContent='no connection to the board';}}
setInterval(tick,500);tick();
</script></body></html>)HTML";

// GET / — the countdown page. Called by: WebServer.
static void handleRoot() { g_server.send_P(200, "text/html", PAGE); }

// GET /state — current state as JSON for the page and the frontend. Called by: WebServer.
static void handleState() {
  char num[3][24];
  const double vals[3] = {remainingS(), g_state.holdoverMin * 60.0, g_state.pAttack};
  const char* fmts[3] = {"%.1f", "%.1f", "%.4f"};
  for (int i = 0; i < 3; ++i) {
    if (isnan(vals[i])) strcpy(num[i], "null");
    else snprintf(num[i], sizeof num[i], fmts[i], vals[i]);
  }
  String reasons = g_state.reasons;
  reasons.replace("\"", "");
  String json = String("{\"verdict\":\"") + verdictName(g_state.verdict) + "\"," +
                "\"clock\":\"" + (g_state.verdict == Verdict::Distrust ? "own" : "gnss") + "\"," +
                "\"remaining_s\":" + num[0] + ",\"holdover_total_s\":" + num[1] + "," +
                "\"p_attack\":" + num[2] + ",\"reasons\":\"" + reasons + "\"," +
                "\"source\":\"" + g_state.source + "\"," +
                "\"age_s\":" + String((millis() - g_state.lastMsgMs) / 1000) + "}";
  g_server.sendHeader("Access-Control-Allow-Origin", "*");  // frontend may read it directly
  g_server.send(200, "application/json", json);
}

// Applies a verdict JSON from the backend; returns false if it has no verdict.
// Called by: handleAlert, pollBackend.
static bool applyServerJson(const String& body) {
  String v = jsonString(body, "verdict");
  Verdict verdict = v == "trust" ? Verdict::Trust : v == "suspect" ? Verdict::Suspect
                  : v == "distrust" ? Verdict::Distrust : Verdict::Unknown;
  if (verdict == Verdict::Unknown) return false;
  setVerdict(verdict, jsonNumber(body, "p_attack"), jsonNumber(body, "holdover_min"),
             jsonArray(body, "reasons"), "server");
  return true;
}

static const char* TOKEN_HEADER = "X-SpoofWatch-Token";

// Compares the request token with ALERT_TOKEN in constant time. Called by: handleAlert.
static bool tokenOk(const String& got) {
  const char* want = ALERT_TOKEN;
  size_t n = strlen(want);
  if (n == 0 || got.length() != n) return false;
  uint8_t diff = 0;
  for (size_t i = 0; i < n; ++i) diff |= (uint8_t)got[i] ^ (uint8_t)want[i];
  return diff == 0;
}

// POST /alert — verdict pushed by the server (same JSON as the SIEM alert). Called by: WebServer.
static void handleAlert() {
  g_server.sendHeader("Access-Control-Allow-Origin", "*");
  if (!strlen(ALERT_TOKEN)) { g_server.send(403, "text/plain", "alert endpoint disabled: set ALERT_TOKEN"); return; }
  if (!tokenOk(g_server.header(TOKEN_HEADER))) {
    Serial.printf("rejected /alert from %s: bad or missing token\n", g_server.client().remoteIP().toString().c_str());
    g_server.send(401, "text/plain", "unauthorized");
    return;
  }
  if (g_demoActive) { g_server.send(409, "text/plain", "demo mode, press BOOT to return"); return; }
  if (!applyServerJson(g_server.arg("plain"))) { g_server.send(400, "text/plain", "missing verdict"); return; }
  g_server.send(200, "text/plain", "ok");
}

// Asks the backend for this site's state once per POLL_INTERVAL_MS. Called by: loop.
// Calls: HTTPClient, applyServerJson.
static void pollBackend() {
  static uint32_t lastMs = 0;
  static int lastCode = 0;
  if (!strlen(BACKEND_URL) || !strlen(SITE_ID) || g_demoActive) return;
  if (WiFi.status() != WL_CONNECTED || millis() - lastMs < POLL_INTERVAL_MS) return;
  lastMs = millis();

  HTTPClient http;
  http.begin(String(BACKEND_URL) + "/sites/" + SITE_ID);
  http.setTimeout(POLL_TIMEOUT_MS);
  http.setConnectTimeout(POLL_TIMEOUT_MS);
  int code = http.GET();
  if (code == 200) applyServerJson(http.getString());
  if (code != lastCode)  // log only changes: 200 ok, 404 = site not seen by backend yet, <0 = no connection
    Serial.printf("poll %s/sites/%s -> %d\n", BACKEND_URL, SITE_ID, code);
  lastCode = code;
  http.end();
}

// ================================ LED / button ================================

// Drives the on-board RGB LED from the state. Called by: loop.
static void updateLed() {
  uint32_t ms = millis();
  uint8_t r = 0, g = 0, b = 0;
  switch (g_state.verdict) {
    case Verdict::Trust:   g = LED_LEVEL; break;
    case Verdict::Suspect: r = LED_LEVEL; g = LED_LEVEL / 2; break;
    case Verdict::Distrust: {
      double rem = remainingS();
      uint32_t period = (!isnan(rem) && rem <= 0) ? 250 : 1000;  // fast blink once tolerance is gone
      r = (ms % period) < period / 2 ? LED_LEVEL : 0;
      break;
    }
    default: b = (ms % 2000) < 1000 ? LED_LEVEL / 4 : 0;  // slow blue: no verdict yet
  }
  static uint32_t last = 0xFFFFFFFF;
  uint32_t rgb = (r << 16) | (g << 8) | b;
  if (rgb != last) { rgbLedWrite(PIN_RGB, r, g, b); last = rgb; }
}

// BOOT button cycles demo verdicts. Called by: loop.
static void checkButton() {
  static bool prev = true;
  static uint32_t lastMs = 0;
  bool now = digitalRead(PIN_BUTTON);
  if (prev && !now && millis() - lastMs > DEBOUNCE_MS) {
    lastMs = millis();
    switch (g_state.verdict) {
      case Verdict::Trust:
        g_demoActive = true;
        setVerdict(Verdict::Suspect, 0.5, NAN, "\"demo\"", "button");
        break;
      case Verdict::Suspect:
        g_demoActive = true;
        setVerdict(Verdict::Distrust, 0.99, DEMO_HOLDOVER_MIN, "\"demo\"", "button");
        break;
      default:  // back to trust ends the demo and resumes polling
        g_demoActive = false;
        setVerdict(Verdict::Trust, 0.01, NAN, "", "button");
        break;
    }
  }
  prev = now;
}

// ================================ main ================================

void setup() {
  Serial.begin(115200);
  delay(300);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  rgbLedWrite(PIN_RGB, 0, 0, 0);

  // Always start the network stack: WebServer and HTTPClient crash (assert in xQueueSemaphoreTake)
  // if lwIP was never initialised, which only WiFi.mode() does.
  WiFi.mode(WIFI_STA);
  if (strlen(WIFI_SSID)) {
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    Serial.printf("connecting to %s", WIFI_SSID);
    for (uint32_t t0 = millis(); WiFi.status() != WL_CONNECTED && millis() - t0 < WIFI_RETRY_MS;) {
      delay(250); Serial.print('.');
    }
    Serial.println();
    if (WiFi.status() != WL_CONNECTED)
      Serial.println("Wi-Fi not connected yet, will keep trying; BOOT button demo still works");
  } else {
    Serial.println("no WIFI_SSID: BOOT button demo only");
  }

  g_server.on("/", HTTP_GET, handleRoot);
  g_server.on("/state", HTTP_GET, handleState);
  g_server.on("/alert", HTTP_POST, handleAlert);
  const char* headers[] = {TOKEN_HEADER};
  g_server.collectHeaders(headers, 1);  // WebServer drops custom headers unless asked to keep them
  g_server.begin();
}

void loop() {
  g_server.handleClient();
  checkButton();
  pollBackend();
  updateLed();

  static bool wasConnected = false;
  bool connected = WiFi.status() == WL_CONNECTED;
  if (connected && !wasConnected) {  // first connection or reconnect
    String ip = WiFi.localIP().toString();
    Serial.printf("IP: %s  ->  http://%s/  or  http://%s.local/\n", ip.c_str(), ip.c_str(), MDNS_NAME);
    MDNS.end();
    if (MDNS.begin(MDNS_NAME)) MDNS.addService("http", "tcp", 80);
  }
  wasConnected = connected;
}
