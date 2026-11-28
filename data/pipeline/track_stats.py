"""Clean-vs-attack statistics of a gnss_track.csv, for results/before_after.md.

Called by: a person from the command line (role C, numbers for the pitch).
Calls: numpy.

Usage:
    python3 track_stats.py ~/spoof/run_full/gnss_track.csv --clean-until 95 --attack-from 106
"""
import argparse

import numpy as np


def describe(name, rows):
    """Called by: main. Calls: numpy. Prints one line of statistics for a set of rows."""
    pos = rows["pos_jump_m"]
    cn0 = rows["cn0_std"][~np.isnan(rows["cn0_std"])]
    print(f"{name:7s} seconds={len(rows):4d}  "
          f"pos_jump_m median={np.median(pos):6.1f} max={pos.max():6.1f}  "
          f"cn0_std mean={cn0.mean():5.2f} dB-Hz")


def main():
    """Called by: command line. Calls: describe."""
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("csv", help="gnss_track.csv from fgi_to_track.py")
    ap.add_argument("--clean-until", type=int, required=True, help="s, first second of the attack")
    ap.add_argument("--attack-from", type=int, required=True,
                    help="s, first second with measurements after the takeover")
    args = ap.parse_args()

    d = np.genfromtxt(args.csv, delimiter=",", names=True)
    s = d["second"]
    total = int(s.max()) + 1
    print(f"file: {args.csv}")
    print(f"seconds in file: {total}, rows with a fix: {len(d)}, "
          f"blind seconds: {total - len(d)}")
    describe("clean", d[s < args.clean_until])
    describe("attack", d[s >= args.attack_from])


if __name__ == "__main__":
    main()
