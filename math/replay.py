"""Replay a track CSV through the detector, second by second, and report what happened.

Takes the output of data/pipeline/fgi_to_track.py (role C) or of make_test_data.py.
Columns: second, time_error_s, cn0_std, pos_jump_m, osnma_ok.

Two things this handles that a plain loop over the rows does not:

  gaps        A real receiver loses lock. The FGI run is 347 seconds long but has only
              322 rows. The clock model advances one second per step, so a missing row
              must be fed as a second with no measurements (predict only), not skipped -
              otherwise 25 seconds of clock drift silently disappear.
  no data     cn0_std is nan where no RINEX epoch matched, osnma_ok is -1 when the run
              carries no OSNMA. Both mean "not measured", which the detector keeps out
              of the probability instead of reading as "check passed".

Usage:
    python replay.py ../data/processed/gnss_track_fgi.csv --osc tcxo --sector energy
    python replay.py gnss_track.csv --attack-start 1800

Called by: you from the command line. Calls: detector, spoofmath, numpy.
"""
import argparse

import numpy as np

from detector import Detector, siem_alert
from spoofmath import allan_deviation, fit_q1_q2

ADEV_TAUS = (8, 16, 32, 64)   # below tau = 8 s the Allan deviation of this data is dominated
                              # by measurement noise, which the two-parameter clock model
                              # (q1/tau + q2*tau/3) cannot represent - fitting there inflates q1

COLUMNS = ("second", "time_error_s", "cn0_std", "pos_jump_m", "osnma_ok")
BLIND_ROW = {"time_error_s": None, "cn0_std": None, "pos_jump_m": None, "osnma_ok": None}


def load_track(path):
    """Reads the CSV and yields one dict per second, gaps filled with blind seconds.
    Called by: replay. Calls: numpy."""
    data = np.genfromtxt(path, delimiter=",", names=True)
    missing = [c for c in COLUMNS if c not in data.dtype.names]
    if missing:
        raise SystemExit(f"{path}: columns missing: {', '.join(missing)}")

    seconds = data["second"].astype(int)
    expected = seconds[0]
    for row, second in zip(data, seconds):
        while expected < second:                 # receiver lost lock here
            yield expected, dict(BLIND_ROW), True
            expected += 1
        yield second, {c: float(row[c]) for c in COLUMNS[1:]}, False
        expected = second + 1


def calibrate(path, clean_until):
    """Estimates this receiver's own numbers from a stretch known to be clean, and prints
    the flags to replay it with. Run this first on every new recording from C: the
    defaults in Detector suit a good timing receiver, and a software receiver is not one.
    Called by: __main__ with --calibrate. Calls: numpy."""
    data = np.genfromtxt(path, delimiter=",", names=True)
    seconds = data["second"].astype(int)
    clean = seconds < clean_until
    te, pos = data["time_error_s"][clean], data["pos_jump_m"][clean]
    sec = seconds[clean]

    good = np.abs(te - np.median(te)) < 1e-3          # drop single-epoch reconvergence spikes
    te, sec = te[good], sec[good]
    contiguous = np.diff(sec) == 1
    first = np.diff(te)[contiguous]                   # drift, s/s
    second_diff = np.diff(first)                      # cancels the drift, leaves noise
    sigma_s = np.sqrt(np.var(second_diff) / 6)        # var of a 2nd difference = 6 * R

    print(f"clean stretch: seconds 0..{clean_until - 1}, {len(te)} usable rows")
    print(f"clock drift:        {first.mean() * 1e9:+9.1f} ns/s "
          f"({first.mean() * 1e6:+.3f} ppm)")
    print(f"time noise sigma:   {sigma_s * 1e9:9.1f} ns   (Detector default: 20 ns)")
    print(f"position scatter:   median {np.median(pos):.1f} m, max {pos.max():.1f} m "
          f"(Detector default threshold: 10 m)")

    q1, q2 = fit_clock(path, clean_until)
    print(f"clock noise fitted: q1 = {q1:.3e}, q2 = {q2:.3e} "
          f"(catalogue tcxo: 1e-18, 3e-21)")
    print()
    print("suggested flags:")
    print(f"  --sigma-ns {sigma_s * 1e9:.0f} --pos-jump-m {max(10, 3 * pos.max()):.0f} "
          f"--q1 {q1:.3e} --q2 {q2:.3e}")
    print("note: in a software-receiver recording this clock is the host machine's, not a")
    print("substation oscillator. Use it for detection metrics, not as a substation N95.")


def fit_clock(path, clean_until):
    """Allan deviation of the receiver clock, fitted to the two numbers the model uses.
    Only seconds before clean_until are used. An earlier version took the longest unbroken
    stretch instead, which on the FGI run is seconds 128-346 - entirely inside the attack.
    The drift happens to be the same there (-1535 vs -1536 ns/s), but the noise is not:
    q1 comes out 3x larger, so the filter was being tuned on the thing it has to detect.
    Called by: calibrate. Calls: spoofmath."""
    data = np.genfromtxt(path, delimiter=",", names=True)
    seconds = data["second"].astype(int)
    clean = seconds < clean_until
    seconds, te = seconds[clean], data["time_error_s"][clean]
    breaks = np.where(np.diff(seconds) != 1)[0]
    bounds = np.concatenate([[0], breaks + 1, [len(seconds)]])
    i, j = max(zip(bounds[:-1], bounds[1:]), key=lambda b: b[1] - b[0])
    y = np.diff(te[i:j])
    taus = np.array([t for t in ADEV_TAUS if t * 2 <= len(y)])
    return fit_q1_q2(taus, allan_deviation(y, taus))


def replay(path, osc, sector, attack_start=None, verbose=False, **thresholds):
    """Runs the detector over the whole track and prints a summary.
    Called by: __main__. Calls: load_track, Detector.step, siem_alert."""
    det = Detector(osc=osc, sector=sector, **{k: v for k, v in thresholds.items() if v})
    counts, blind, first_alarm, first_distrust = {}, 0, None, None
    holdovers, alarm_example, gaps = [], None, []

    for second, row, is_blind in load_track(path):
        blind += is_blind
        pending = det.gap_pred is not None
        result = det.step(row["time_error_s"], row["cn0_std"],
                          row["pos_jump_m"], row["osnma_ok"])
        if pending and det.gap_pred is None and det.gap_hold:
            # the clock has been measured again and compared with what the model predicted
            gaps.append((second, det.gap_s, result["gap_jump_s"],
                         "gap_jump" in result["reasons"]))
        counts[result["verdict"]] = counts.get(result["verdict"], 0) + 1
        if result["holdover_min"] is not None:
            holdovers.append(result["holdover_min"])
        if result["verdict"] != "trust" and first_alarm is None:
            first_alarm, alarm_example = second, siem_alert("FGI-replay", result)
        if result["verdict"] == "distrust" and first_distrust is None:
            first_distrust = second
        if verbose:
            print(f"{second:5d} {result['verdict']:9s} p={result['p_attack']:.4f} "
                  f"z={result['z']} {result['reasons']}")

    total = sum(counts.values())
    print(f"file: {path}")
    print(f"seconds replayed: {total} ({blind} of them with no measurements, "
          f"filled from the clock model)")
    print(f"clock: {osc}, sector: {sector}, tolerance {det.tol*1e6:.1f} us")
    print(f"verdicts: {counts}")
    print(f"first non-trust second: {first_alarm}, first distrust: {first_distrust}")
    if attack_start is not None and first_alarm is not None:
        print(f"attack starts at {attack_start} -> detected in {first_alarm - attack_start} s")
    if holdovers:
        print(f"holdover reported {len(holdovers)} times, "
              f"min {min(holdovers):.1f} min, max {max(holdovers):.1f} min")
    else:
        print("holdover: never reported (clock state never settled long enough)")
    for second, gap_s, offset, fired in gaps:
        print(f"clock remeasured at second {second} after {gap_s} s without a trusted fix: "
              f"{offset * 1e9:+.0f} ns from the model -> "
              f"{'TIME JUMP' if fired else 'consistent, no alarm'}")
    if alarm_example:
        print(f"first SIEM alert: {alarm_example}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("path", help="track CSV")
    ap.add_argument("--osc", default="tcxo", help="clock model: tcxo, ocxo, rubidium")
    ap.add_argument("--sector", default="energy", help="energy or telecom")
    ap.add_argument("--attack-start", type=int, help="second the attack starts, if known")
    ap.add_argument("--verbose", action="store_true", help="print every second")
    ap.add_argument("--sigma-ns", type=float,
                    help="time measurement noise of this receiver, ns (default 20)")
    ap.add_argument("--pos-jump-m", type=float,
                    help="position offset that counts as a jump, m (default 10)")
    ap.add_argument("--cusum-h", type=float, help="CUSUM threshold (default 8)")
    ap.add_argument("--q1", type=float, help="measured clock white-frequency noise")
    ap.add_argument("--q2", type=float, help="measured clock frequency random walk")
    ap.add_argument("--calibrate", type=int, metavar="SECOND",
                    help="estimate this receiver's settings from seconds 0..SECOND-1 and exit")
    args = ap.parse_args()
    if args.calibrate:
        calibrate(args.path, args.calibrate)
        raise SystemExit
    replay(args.path, args.osc, args.sector, args.attack_start, args.verbose,
           r_gnss=(args.sigma_ns * 1e-9) ** 2 if args.sigma_ns else None,
           pos_jump_m=args.pos_jump_m, cusum_h=args.cusum_h,
           q=(args.q1, args.q2) if args.q1 is not None else None)
