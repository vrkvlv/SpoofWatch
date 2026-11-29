"""How often does gap_jump fire on a receiver that was never attacked?

compare_across_gap is the one check whose false-alarm side cannot be argued from noise: a
receiver is allowed to re-solve its clock bias when it reacquires, and then the clock really
is somewhere else than the model said. LIMITS.md 7 puts P(fired | clean) at 0.015 on the
strength of exactly one real honest gap (FGI, 43 s, 0.5 sigma), which is one example.

This measures it instead. Take a stretch of a real recording that is known clean, cut an
outage of L seconds out of it, and let the detector reacquire on the other side: the clock
really did keep running across the cut, so any gap_jump there is a false alarm. Slide the
cut along the stretch and repeat for several lengths.

What it cannot do: invent receiver behaviour that is not in the recording. If a receiver
resets its clock bias by a millisecond on every reacquisition, these cuts will never show it
because the recording never lost lock here - the rows are simply hidden from the detector.
So this is a lower bound on the false-alarm rate, and the honest reading is "on this
receiver, a gap on its own does not move the clock enough to fire".

Usage:
    python gap_false_alarms.py                     # whatever clean stretches are present
    python gap_false_alarms.py --lengths 10 20 65  # outage lengths to try

Called by: you from the command line. Calls: detector, replay, numpy.
"""
import argparse
import os

import numpy as np

from detector import Detector, INIT_S, GAP_RESET_S

# Clean stretches we have, with the settings replay.py --calibrate produced for each.
# (path, last clean second, Detector kwargs). Missing files are skipped.
CLEAN = [
    (os.path.join("..", "data", "processed", "gnss_track_fgi.csv"), 94,
     dict(osc="tcxo", r_gnss=(14e-9) ** 2, pos_jump_m=34, q=(1.483e-15, 8.550e-19))),
    (os.path.join("..", "data", "processed", "gnss_track_texbat_ds3_259.csv"), 83,
     dict(osc="tcxo", r_gnss=(4e-9) ** 2, pos_jump_m=28, q=(2.320e-16, 0.0))),
    # C's held-out 435 s clean record (results/real_data_metrics.md 1). Not in git.
    (os.path.join("..", "data", "processed", "gnss_track_fgi_clean460.csv"), 10 ** 9,
     dict(osc="tcxo", r_gnss=(14e-9) ** 2, pos_jump_m=34, q=(4.647e-16, 4.134e-18))),
]
WARMUP_S = 30          # seconds of fix before the cut, so the clock state is settled
SETTLE_S = INIT_S + 2  # seconds of fix after it, so the comparison actually happens


def clean_rows(path, until):
    """Rows of one recording up to `until`, contiguous seconds only.
    Called by: trials. Calls: numpy."""
    data = np.genfromtxt(path, delimiter=",", names=True)
    seconds = data["second"].astype(int)
    keep = seconds <= until
    rows = [(int(s), float(r["time_error_s"]), float(r["cn0_std"]),
             float(r["pos_jump_m"]), float(r["osnma_ok"]))
            for s, r in zip(seconds[keep], data[keep])]
    out, expected = [], rows[0][0] if rows else 0
    for row in rows:                       # stop at the recording's own first gap
        if row[0] != expected:
            break
        out.append(row)
        expected += 1
    return out


def one_trial(rows, cut_at, length, **kw):
    """Replays `rows` with `length` seconds hidden from second `cut_at`.
    Returns (fired, offset_s) or None if no comparison happened.
    Called by: trials. Calls: Detector."""
    det = Detector(sector="energy", **kw)
    fired = None
    for second, te, cn0, pos, osnma in rows:
        if cut_at <= second < cut_at + length:
            det.step(None, None, None, None)           # the receiver is blind here
            continue
        r = det.step(te, cn0, pos, osnma)
        if r["gap_jump_s"] is not None and fired is None:
            fired = ("gap_jump" in r["reasons"], r["gap_jump_s"])
    return fired


def trials(lengths):
    """Slides a cut of each length along every clean stretch available.
    Called by: __main__. Calls: clean_rows, one_trial."""
    total, alarms, worst = 0, 0, 0.0
    for path, until, kw in CLEAN:
        if not os.path.exists(path):
            print(f"SKIP {path} (not present)")
            continue
        rows = clean_rows(path, until)
        first, last = rows[0][0], rows[-1][0]
        print(f"\n{os.path.basename(path)}: clean seconds {first}-{last} "
              f"({len(rows)} contiguous rows)")
        for length in lengths:
            if length < GAP_RESET_S:
                print(f"  outage {length:3d} s: shorter than GAP_RESET_S, no comparison")
                continue
            cuts = range(first + WARMUP_S, last - length - SETTLE_S + 1)
            fired_here, offsets, done = 0, [], 0
            for cut_at in cuts:
                got = one_trial(rows, cut_at, length, **kw)
                if got is None:
                    continue
                done += 1
                fired_here += got[0]
                offsets.append(abs(got[1]))
            if not done:
                print(f"  outage {length:3d} s: stretch too short for a trial")
                continue
            total, alarms = total + done, alarms + fired_here
            worst = max(worst, max(offsets))
            print(f"  outage {length:3d} s: {done:4d} honest reacquisitions, "
                  f"{fired_here} false alarms, "
                  f"largest step seen {max(offsets) * 1e9:7.1f} ns "
                  f"(median {np.median(offsets) * 1e9:6.1f} ns)")
    if total:
        print(f"\ntotal: {alarms} false alarms in {total} honest reacquisitions "
              f"= {alarms / total:.4f}")
        print(f"largest step any honest gap produced: {worst * 1e9:.0f} ns")
        print(f"CHECKS['gap_jump'] clean-side weight in spoofmath.py: 0.015")
    return total, alarms


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--lengths", type=int, nargs="+", default=[10, 15, 20, 30, 65],
                    help="outage lengths to cut, s")
    trials(ap.parse_args().lengths)
