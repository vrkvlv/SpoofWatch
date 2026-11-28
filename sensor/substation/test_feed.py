"""Feeds the backend a short clean-then-attack track for one site, so the substation
mock-up goes green -> red with an N95 countdown. Uses only the Python standard library.

The numbers are synthetic (OCXO-like clock, 20 ns GNSS noise, 30 ns/s time pull during the
attack). This is a hardware test of the mock-up, not a result for the pitch.

Run:  python3 test_feed.py --server http://127.0.0.1:8000 --site substation-kyiv-01
"""
import argparse
import json
import random
import time
import urllib.error
import urllib.request

CLEAN_S = 90          # clean seconds first; the detector needs 60 trusted time fixes for N95
ATTACK_S = 60         # then this many seconds of attack
NOISE_S = 20e-9       # GNSS time measurement noise, s
DRIFT = 2e-9          # clock frequency offset, s/s
PULL = 30e-9          # spoofer pulls time by this much per second during the attack


def post(server, meas):
    """POSTs one measurement, returns the backend's site record or None.
    Called by: main. Calls: urllib."""
    req = urllib.request.Request(server + "/measurements", data=json.dumps(meas).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=2) as r:
            return json.load(r).get("site")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code}: {e.read()[:200].decode(errors='ignore')}")
    except Exception as e:
        print(f"no connection to {server}: {e}")
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--server", default="http://127.0.0.1:8000")
    ap.add_argument("--site", default="substation-kyiv-01")
    ap.add_argument("--rate", type=float, default=10, help="measurements per real second")
    args = ap.parse_args()

    rng = random.Random(7)
    last = None
    for t in range(CLEAN_S + ATTACK_S):
        attack = t >= CLEAN_S
        te = DRIFT * t + rng.gauss(0, NOISE_S) + (PULL * (t - CLEAN_S) if attack else 0.0)
        meas = {"site_id": args.site, "seq": t, "time_error": te,
                "cn0_std": 0.4 if attack else 4.0 + rng.gauss(0, 0.3),
                "pos_jump": 0.5, "osnma_ok": 0 if attack else 1,
                "lat": 50.4501, "lon": 30.5234, "sector": "energy", "osc": "ocxo",
                "site_name": "Kyiv 330kV Substation #01"}
        site = post(args.server, meas)
        if site is None:
            return
        state = site["verdict"]
        if state != last:
            phase = "ATTACK" if attack else "clean "
            print(f"[{phase}] t={t:3d}s  verdict={site['verdict']:8s} p={site['p_attack']:.3f}  "
                  f"N95={site.get('holdover_min')} min  reasons={site.get('reasons')}")
            last = state
        time.sleep(1 / args.rate)
    print("done. The mock-up should be red with a countdown; send a clean run again to reset.")


if __name__ == "__main__":
    main()
