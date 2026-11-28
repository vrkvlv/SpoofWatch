"""Phone GNSS -> SpoofWatch server bridge. Uses only the Python standard library.

An Android app (e.g. GPSd Forwarder) sends the phone's NMEA over UDP to this laptop.
Once per fix (GGA) we build one measurement for the server:
  cn0_std      spread of satellite SNR (dB-Hz) from GSV since the previous fix
  pos_jump     distance from the reference point: --ref-lat/--ref-lon if given (preferred),
               else the average of the first REF_FIXES fixes (threat model T6: if an attack is
               already running at start, that average is poisoned and pos_jump stays near 0)
  time_error   null: a phone has no PPS, its NMEA time jitters by tens of ms
  osnma_ok     null: the phone does not report OSNMA
  lat, lon     reference point (or current fix until it exists), for the map

Run:   python3 phone_bridge.py --server http://<backend>:8000/measurements --ref-lat 50.4647 --ref-lon 30.5190
Test:  python3 phone_bridge.py --replay sample.nmea
"""
import argparse
import json
import math
import socket
import statistics
import sys
import time
import urllib.error
import urllib.request

UDP_PORT = 5005
REF_FIXES = 60            # fixes averaged into the fixed reference point
MIN_SATS_FOR_CN0 = 4      # fewer SNR values -> cn0_std = null
HTTP_TIMEOUT_S = 0.5
EARTH_RADIUS_M = 6371000.0
SITE_NAME = "KAI DHUB Live Window Sensor"
SECTOR = "energy"
OSC = "tcxo"              # irrelevant while time_error is null, kept for the backend schema


def checksum_ok(line):
    """True if the NMEA checksum matches. Called by: Bridge.feed. Calls: nothing."""
    if not line.startswith("$") or "*" not in line:
        return False
    body, _, cs = line[1:].partition("*")
    calc = 0
    for ch in body:
        calc ^= ord(ch)
    try:
        return int(cs[:2], 16) == calc
    except ValueError:
        return False


def nmea_to_deg(value, hemi):
    """ddmm.mmmm + N/S/E/W -> signed degrees, None if empty. Called by: Bridge._gga."""
    if not value:
        return None
    x = float(value)
    deg = int(x // 100)
    d = deg + (x - deg * 100) / 60.0
    return -d if hemi in ("S", "W") else d


class Bridge:
    """Turns an NMEA stream into one measurement dict per fix.
    Created by: main. Calls: nothing outside this file."""

    def __init__(self, site_id, ref=None):
        self.site_id = site_id
        self.snr = []
        self.ref_sum = [0.0, 0.0, 0]
        self.ref = ref            # (lat, lon) surveyed by hand, or None to average the first fixes
        self.seq = 0
        self.date = None          # (yyyy, mm, dd) from the last RMC, GGA carries only the time

    def feed(self, line):
        """Handles one NMEA line; returns a measurement dict on GGA, else None.
        Called by: main loop. Calls: _gga, _gsv."""
        line = line.strip()
        if not checksum_ok(line):
            return None
        fields = line[1:].split("*")[0].split(",")
        kind = fields[0][2:]
        if kind == "GSV":
            self._gsv(fields)
        elif kind == "RMC":
            self._rmc(fields)
        elif kind == "GGA":
            return self._gga(fields)
        return None

    def _gsv(self, f):
        """Collects SNR from groups of 4 (PRN, elev, az, SNR) starting at field 4."""
        for i in range(4, len(f) - 3, 4):
            if f[i + 3]:
                self.snr.append(float(f[i + 3]))

    def _rmc(self, f):
        """Remembers the UTC date (field 9, ddmmyy) so gnss_utc can be full ISO 8601."""
        if len(f) > 9 and len(f[9]) == 6:
            d = f[9]
            self.date = (2000 + int(d[4:6]), int(d[2:4]), int(d[0:2]))

    def _iso_utc(self, hhmmss):
        """GGA time + last RMC date -> '2026-11-28T14:21:50Z', None if either is missing."""
        if self.date is None or len(hhmmss) < 6:
            return None
        y, mo, d = self.date
        return f"{y:04d}-{mo:02d}-{d:02d}T{hhmmss[0:2]}:{hhmmss[2:4]}:{hhmmss[4:6]}Z"

    def _gga(self, f):
        """Builds the measurement for this fix and resets the SNR buffer."""
        self.seq += 1
        fix = len(f) > 7 and f[6] not in ("", "0")
        lat = nmea_to_deg(f[2], f[3]) if fix else None
        lon = nmea_to_deg(f[4], f[5]) if fix else None

        cn0_std = round(statistics.stdev(self.snr), 2) if len(self.snr) >= MIN_SATS_FOR_CN0 else None
        self.snr = []

        pos_jump = None
        if lat is not None:
            if self.ref is None:
                s = self.ref_sum
                s[0] += lat; s[1] += lon; s[2] += 1
                if s[2] == REF_FIXES:
                    self.ref = (s[0] / s[2], s[1] / s[2])
            else:
                dlat = math.radians(lat - self.ref[0])
                dlon = math.radians(lon - self.ref[1]) * math.cos(math.radians(self.ref[0]))
                pos_jump = round(EARTH_RADIUS_M * math.hypot(dlat, dlon), 2)

        # Fields follow docs/contracts/measurement.json (missing value = null, never 0 or -1).
        here = self.ref or ((lat, lon) if lat is not None else (None, None))
        return {"site_id": self.site_id, "site_name": SITE_NAME, "sector": SECTOR, "osc": OSC,
                "lat": here[0], "lon": here[1],
                "time_error": None, "cn0_std": cn0_std, "pos_jump": pos_jump, "osnma_ok": None,
                "seq": self.seq, "gnss_utc": self._iso_utc(f[1]), "fix": fix,
                "sats": int(f[7]) if len(f) > 7 and f[7].isdigit() else 0}


def post(url, meas):
    """POSTs one measurement; returns None on 2xx, else a short error text.
    Called by: main. Calls: urllib."""
    req = urllib.request.Request(url, data=json.dumps(meas).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT_S):
            return None
    except urllib.error.HTTPError as e:   # e.g. 422 = backend rejected a field (null)
        return f"HTTP {e.code}: {e.read()[:160].decode(errors='ignore')}"
    except Exception as e:
        return type(e).__name__


def lines_from_udp(port):
    """Yields NMEA lines from UDP datagrams (one datagram may hold several lines)."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind(("0.0.0.0", port))
    print(f"listening for NMEA on UDP :{port}")
    while True:
        data, _ = sock.recvfrom(4096)
        yield from data.decode("ascii", "ignore").splitlines()


def lines_from_file(path, rate_hz):
    """Yields NMEA lines from a recorded file, paced by GGA at rate_hz (0 = no pacing)."""
    with open(path, encoding="ascii", errors="ignore") as fh:
        for line in fh:
            yield line
            if rate_hz and line[3:6] == "GGA":
                time.sleep(1 / rate_hz)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--server", help="backend URL for measurements; omit to print only")
    ap.add_argument("--site", default="sensor-kai-window", help="site id on the map (frontend/mock/sites.json)")
    ap.add_argument("--port", type=int, default=UDP_PORT)
    ap.add_argument("--replay", help="read NMEA from a file instead of UDP")
    ap.add_argument("--rate", type=float, default=0, help="replay speed, fixes per second")
    ap.add_argument("--save", help="also append every raw NMEA line to this file")
    ap.add_argument("--ref-lat", type=float, help="reference latitude, deg (e.g. from a map)")
    ap.add_argument("--ref-lon", type=float, help="reference longitude, deg")
    args = ap.parse_args()

    if (args.ref_lat is None) != (args.ref_lon is None):
        ap.error("give both --ref-lat and --ref-lon, or neither")
    ref = (args.ref_lat, args.ref_lon) if args.ref_lat is not None else None
    if ref is None:
        print(f"no --ref-lat/--ref-lon: reference = average of the first {REF_FIXES} fixes "
              "(poisoned if an attack is already running)", file=sys.stderr)
    bridge = Bridge(args.site, ref)
    source = lines_from_file(args.replay, args.rate) if args.replay else lines_from_udp(args.port)
    raw = open(args.save, "a", encoding="ascii") if args.save else None
    fails = 0
    for line in source:
        if raw:
            raw.write(line.rstrip("\r\n") + "\n")
        meas = bridge.feed(line)
        if meas is None:
            continue
        err = post(args.server, meas) if args.server else None
        if err:
            fails += 1
        print(json.dumps(meas) + (f"   [post fails: {fails}, last: {err}]" if err else ""), flush=True)


if __name__ == "__main__":
    main()
