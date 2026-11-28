"""Position-jump threshold sweep on real tracks: false alarms on clean seconds vs detection.

Called by: a person from the command line (role C, numbers for results/real_data_metrics.md).
Calls: numpy.

Usage:
    python3 threshold_sweep.py \
        --clean ~/spoof/run_full/gnss_track.csv:0:95 \
        --clean ~/spoof/osnma_clean/gnss_track_fgi_clean460.csv \
        --attack ~/spoof/run_full/gnss_track.csv:106:

    PATH[:FROM[:UNTIL]]  takes rows with FROM <= second < UNTIL (both optional, in s).
"""
import argparse

import numpy as np

THRESHOLDS_M = (10, 12, 15, 20, 25, 30, 34, 40, 50, 60, 70)


def load(spec):
    """Called by: main. Calls: numpy. Returns pos_jump_m (m) of the rows selected by spec."""
    path, _, rng = spec.partition(":")
    lo, _, hi = rng.partition(":")
    d = np.genfromtxt(path, delimiter=",", names=True)
    s = d["second"]
    keep = np.ones(len(d), bool)
    if lo:
        keep &= s >= float(lo)
    if hi:
        keep &= s < float(hi)
    return d["pos_jump_m"][keep]


def main():
    """Called by: command line. Calls: load."""
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--clean", action="append", required=True, help="PATH[:FROM[:UNTIL]]")
    ap.add_argument("--attack", action="append", required=True, help="PATH[:FROM[:UNTIL]]")
    args = ap.parse_args()

    clean = np.concatenate([load(s) for s in args.clean])
    attack = np.concatenate([load(s) for s in args.attack])
    print(f"clean seconds: {len(clean)}, max pos_jump {clean.max():.1f} m")
    print(f"attack seconds: {len(attack)}, min pos_jump {attack.min():.1f} m")
    print("threshold_m  false_alarms  detected")
    for t in THRESHOLDS_M:
        print(f"{t:11d}  {int((clean > t).sum()):5d}/{len(clean)}  {int((attack > t).sum()):5d}/{len(attack)}")


if __name__ == "__main__":
    main()
