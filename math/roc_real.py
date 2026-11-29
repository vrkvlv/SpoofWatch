"""Sensitivity and false alarms with the receiver's own noise, without a new recording.

We have two real attack recordings and no way to make more: another one means tens of
gigabytes of I/Q through gnss-sdr. Two points are not a curve. But the two halves of a ROC
need different things, and only one of them needs an attack:

  false alarms   needs clean data, and we have 614 s of it from three receivers;
  detection      needs an attack of a known size, and that we can inject.

So this is record-and-inject: the noise, the drift, the position scatter and the C/N0 are
the receiver's own, straight out of C's tracks; the attack is a time pull we add on top at a
rate we choose. It is not a claim about how a real spoofer behaves - it is a statement about
what the detector can see above this receiver's noise floor, which is what a sensitivity
curve is.

The thing it found, which is why this file exists: on a real receiver the filter's
innovations have standard deviation 0.3-0.5 instead of 1, so the detector runs several times
less sensitive than its thresholds suggest - and tuning the filter until they are white
(replay.fit_consistency) makes CUSUM fire 14 times in 435 s of clean data. The two-state
clock model can fit this host clock's short-term noise or its slow wander, not both, and the
Allan fit at tau >= 8 s deliberately fits the slow end - the end CUSUM lives at. Sections 2
and 3 price both sides of that choice instead of asserting one.

Usage:
    python roc_real.py              # all sections
    python roc_real.py --quick      # shorter bootstrap

Called by: you from the command line. Calls: detector, spoofmath, replay, numpy.
"""
import argparse
import os

import numpy as np

from detector import Detector, CUSUM_H, INIT_S
from replay import load_track
from spoofmath import cusum_update

rng = np.random.default_rng(7)

FGI_CLEAN = os.path.join("..", "data", "processed", "gnss_track_fgi_clean460.csv")
TGS = os.path.join("..", "data", "processed", "gnss_track_fgi.csv")
TEXBAT = os.path.join("..", "data", "processed", "gnss_track_texbat_ds3_259.csv")

# Each recording with the two calibrations replay.py --calibrate prints for it: the Allan
# one we actually run, and the one that makes the innovations white.
RECORDS = [
    ("FGI clean 435 s", FGI_CLEAN, 434, [
        ("Allan  (running)", dict(r_gnss=(15e-9) ** 2, pos_jump_m=32,
                                  q=(5.515e-16, 2.539e-18))),
        ("white-z (fitted)", dict(r_gnss=(11.5e-9) ** 2, pos_jump_m=32,
                                  q=(1.744e-18, 8.030e-21))),
    ]),
    ("FGI TG_SFMC 95 s", TGS, 94, [
        ("Allan  (running)", dict(r_gnss=(14e-9) ** 2, pos_jump_m=34,
                                  q=(1.483e-15, 8.550e-19))),
        ("white-z (fitted)", dict(r_gnss=(8.1e-9) ** 2, pos_jump_m=34,
                                  q=(2.613e-18, 2.325e-20))),
    ]),
    ("TEXBAT ds3 84 s", TEXBAT, 83, [
        ("Allan  (running)", dict(r_gnss=(4e-9) ** 2, pos_jump_m=28, q=(2.320e-16, 0.0))),
        ("white-z (fitted)", dict(r_gnss=(1.0e-9) ** 2, pos_jump_m=28, q=(5.0e-17, 0.0))),
    ]),
]
WARM_S = 40          # innovations before this are start-up, not steady state
WINDOW_S = 120       # an attack has to be caught within this to count as caught
RATES_NS = (1.0, 3.0, 10.0, 30.0, 100.0, 300.0)
BOOT_DAYS = 11.6     # same horizon as experiments.py 5.2, so the tables compare
BLOCK_S = 60         # block bootstrap keeps whatever autocorrelation the real z has
STEPS_NS = (50, 100, 200, 400, 800, 1600, 3200)
ROC_RATES = (1.0, 3.0, 10.0, 30.0, 100.0)   # coarser grid for the curve in section 5


def run_track(path, until, inject=None, **kw):
    """Runs the detector over a stretch, optionally adding inject(second) to time_error.
    Returns (seconds, z, non-trust count, reasons seen).
    Called by: every section. Calls: Detector, load_track."""
    det = Detector(osc="tcxo", sector="energy", **kw)
    seconds, zs, bad, seen = [], [], 0, set()
    for second, row, _ in load_track(path):
        if second > until:
            break
        te = row["time_error_s"]
        if inject is not None and te is not None and not np.isnan(te):
            te = te + inject(second)
        r = det.step(te, row["cn0_std"], row["pos_jump_m"], row["osnma_ok"])
        bad += r["verdict"] != "trust"
        seen.update(r["reasons"])
        if r["z"] is not None:
            seconds.append(second)
            zs.append(r["z"])
    return np.array(seconds), np.array(zs), bad, seen


def available():
    """Records that are on disk. Calls: os.path."""
    return [r for r in RECORDS if os.path.exists(r[1])]


def section1():
    """Are the real innovations white and unit-variance? experiments.py 5.2 measures false
    alarms per day on N(0,1) draws, which only describes this receiver if they are."""
    print("== 1. innovations of the filter on real clean data ==")
    pooled = []
    for name, path, until, cals in available():
        for cal, kw in cals:
            sec, z, _, _ = run_track(path, until, **kw)
            z = z[sec >= min(WARM_S, max(15, (until + 1) // 3))]
            if len(z) < 20:
                continue
            lag1 = float(np.corrcoef(z[:-1], z[1:])[0, 1])
            print(f"   {name:17s} {cal}  n={len(z):4d}  std {z.std():.3f} (want 1.0)  "
                  f"lag-1 {lag1:+.3f} (want 0)")
            if cal.startswith("Allan"):
                pooled.append(z)
    print("   The Allan rows are the filter we run. std well under 1 means it believes it is")
    print("   more uncertain than it is, so z - which CUSUM feeds on, and which the operator")
    print("   sees - is scaled down by that factor.")
    return np.concatenate(pooled) if pooled else None


def false_alarms(path, until, boot_z, quick, **kw):
    """False alarms of one calibration: counted on the real clean seconds, and extrapolated
    by resampling 60 s blocks of its own z (which keeps the autocorrelation).
    Called by: section2. Calls: run_track, cusum_update."""
    sec, z, bad, seen = run_track(path, until, **kw)
    total = int(BOOT_DAYS * 86400) // (10 if quick else 1)
    z_warm = z[sec >= min(WARM_S, max(15, (until + 1) // 3))]
    if len(z_warm) < BLOCK_S + 5:
        return bad, seen, float("nan"), 0.0
    starts = rng.integers(0, len(z_warm) - BLOCK_S, size=total // BLOCK_S + 1)
    series = np.concatenate([z_warm[s:s + BLOCK_S] for s in starts])[:total]
    su, sd, alarms = 0.0, 0.0, 0
    for v in series:
        su, sd = cusum_update(su, sd, v)
        if max(su, sd) > CUSUM_H:
            alarms += 1
            su = sd = 0.0
    return bad, seen, alarms / (total / 86400), total / 86400


def section2(quick):
    """What each calibration costs in false alarms on data known to be clean."""
    print()
    print(f"== 2. false alarms on real clean data, CUSUM h = {CUSUM_H} ==")
    for name, path, until, cals in available():
        for cal, kw in cals:
            bad, seen, per_day, days = false_alarms(path, until, None, quick, **kw)
            shown = "stretch too short to bootstrap" if np.isnan(per_day) else (
                f"{per_day:8.1f} false alarms/day"
                if per_day else f"0 in {days:.1f} bootstrapped days")
            print(f"   {name:17s} {cal}: {bad:3d} non-trust seconds of {until + 1}, "
                  f"reasons {sorted(seen) if seen else '[]'}, {shown}")
    print("   The white-z calibration is the one with honest z, and it is unusable: the host")
    print("   clock's slow wander is real, and a filter that does not model it reports the")
    print("   wander as a steady bias, which is exactly what CUSUM is built to find.")


def detect_fraction(rate_ns, path, until, step=10, **kw):
    """Share of injection points where CUSUM alarms within WINDOW_S of the attack start.
    Called by: section3. Calls: run_track, cusum_update."""
    hits, delays, runs = 0, [], 0
    for t0 in range(WARM_S + INIT_S, until - WINDOW_S, step):
        runs += 1
        _, z, _, _ = run_track(path, until,
                               inject=lambda s, t0=t0: max(0, s - t0) * rate_ns * 1e-9, **kw)
        su = sd = 0.0
        for i, v in enumerate(z):
            su, sd = cusum_update(su, sd, v)
            if max(su, sd) > CUSUM_H:
                if t0 <= i <= t0 + WINDOW_S:
                    hits += 1
                    delays.append(i - t0)
                    break
                su = sd = 0.0            # alarm before the attack: keep watching
    return (hits / runs if runs else float("nan"),
            float(np.median(delays)) if delays else float("nan"), runs)


def section3():
    """Smallest injected time pull this receiver's noise lets us catch."""
    print()
    print(f"== 3. smallest time pull caught within {WINDOW_S} s (injected into real noise) ==")
    for name, path, until, cals in available():
        if until < WARM_S + INIT_S + WINDOW_S + 20:
            print(f"   SKIP {name} (too short to inject and then watch {WINDOW_S} s)")
            continue
        for cal, kw in cals:
            curve = {}
            for rate in RATES_NS:
                frac, med, runs = detect_fraction(rate, path, until, **kw)
                curve[rate] = (frac, med)
            caught = [r for r in RATES_NS if curve[r][0] >= 0.90]
            best = f"{min(caught):.0f} ns/s" if caught else f"> {max(RATES_NS):.0f} ns/s"
            detail = "  ".join(f"{r:.0f}:{curve[r][0]:.0%}" for r in RATES_NS)
            print(f"   {name:17s} {cal}: {detail}   -> {best}")
    print(f"   experiments.py 5.3 gets 0.3 ns/s on a modelled OCXO. The difference is the")
    print(f"   clock, not the algorithm: these recordings time-stamp against the host PC of a")
    print(f"   software receiver, whose fitted q1 is a million times an OCXO's.")


def section4():
    """Smallest step across an outage that gap_jump calls, with real noise.
    The model-based version of this table is experiments.py 5.5."""
    print()
    print("== 4. smallest step across an outage that gap_jump calls (injected) ==")
    for name, path, until, cals in available():
        rows = [(second, row) for second, row, _ in load_track(path) if second <= until]
        kw = cals[0][1]                      # the calibration we actually run
        gap_at = WARM_S + 20
        for length in (10, 20, 30, 65):
            if gap_at + length + INIT_S + 2 > until:
                continue
            found = None
            for step_ns in STEPS_NS:
                det = Detector(osc="tcxo", sector="energy", **kw)
                fired = False
                for second, row in rows:
                    if gap_at <= second < gap_at + length:
                        det.step(None, None, None, None)
                        continue
                    te = row["time_error_s"]
                    if te is not None and second >= gap_at + length:
                        te = te + step_ns * 1e-9
                    r = det.step(te, row["cn0_std"], row["pos_jump_m"], row["osnma_ok"])
                    fired = fired or "gap_jump" in r["reasons"]
                if fired:
                    found = step_ns
                    break
            print(f"   {name:17s} outage {length:3d} s: "
                  + (f"calls a step from {found:5d} ns"
                     if found else f"nothing up to {max(STEPS_NS)} ns (past N95, no compare)"))


def section5(quick):
    """The ROC we can actually build from one clean recording.

    A ROC needs a knob to sweep. The usual one is the CUSUM threshold h, and on real data it
    barely moves anything: with std(z) = 0.35 the sums never reach any h, and with white z
    they reach every h. The knob that matters on a real receiver is how much of the clock's
    wander the filter is told to expect - q1. Sweeping it traces the real curve: a filter
    that believes the clock wanders absorbs an attack as clock noise (safe, blunt), one that
    does not reports the clock's own wander as an attack (sharp, noisy).

    Both axes are measured on the same real recording, which is the point: false alarms from
    its clean seconds, detection from the same seconds with a pull injected.

    Called by: __main__. Calls: false_alarms, detect_fraction, matplotlib."""
    print()
    print("== 5. ROC on the 435 s clean record: assumed clock noise as the knob ==")
    name, path, until, cals = RECORDS[0]
    if not os.path.exists(path):
        print("   SKIP (FGI clean track not present)")
        return
    base = dict(cals[0][1])
    q1_base, q2_base = base["q"]
    rows = []
    for scale in (1.0, 0.3, 0.1, 0.03, 0.01, 0.003):
        kw = dict(base, q=(q1_base * scale, q2_base * scale))
        bad, _, per_day, days = false_alarms(path, until, None, quick, **kw)
        curve = {r: detect_fraction(r, path, until, step=20, **kw)[0] for r in ROC_RATES}
        caught = [r for r in ROC_RATES if curve[r] >= 0.90]
        best = min(caught) if caught else float("nan")
        rows.append((scale, per_day, bad, best, curve))
        print(f"   q1 x{scale:<6g}: {bad:3d} non-trust s of {until + 1} clean, "
              f"{per_day:9.1f} false alarms/day, caught from "
              + (f"{best:5.0f} ns/s" if caught else "  none"))
    print(f"   (false alarms per day from {days:.1f} bootstrapped days of this receiver's z)")
    print("   The knee is around q1 x0.03-0.1: three times the sensitivity of what we ship,")
    print("   still nothing on 435 s of clean data. Below that the cost arrives abruptly.")
    print("   One clean recording, one receiver - confirm on another before making it default.")

    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        return
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11, 4.2))
    fa = [max(r[1], 1e-2) for r in rows]
    sens = [r[3] for r in rows]
    ax1.plot(fa, sens, "o-")
    for scale, per_day, _, best, _ in rows:
        ax1.annotate(f"q1 x{scale:g}", (max(per_day, 1e-2), best),
                     textcoords="offset points", xytext=(6, 4), fontsize=8)
    ax1.set_xscale("log"); ax1.set_yscale("log")
    ax1.set_xlabel("false alarms per day (from this receiver's clean seconds)")
    ax1.set_ylabel("smallest pull caught in 120 s, ns/s")
    ax1.set_title("ROC on real data: FGI clean 435 s")
    ax1.grid(alpha=.3, which="both")
    for scale, _, _, _, curve in rows:
        ax2.plot(ROC_RATES, [curve[r] for r in ROC_RATES], "o-", label=f"q1 x{scale:g}")
    ax2.axhline(0.90, color="r", ls="--", lw=1)
    ax2.set_xscale("log")
    ax2.set_xlabel("injected pull rate, ns/s")
    ax2.set_ylabel("caught within 120 s")
    ax2.set_title("Sensitivity, real noise + injected pull")
    ax2.legend(fontsize=8); ax2.grid(alpha=.3, which="both")
    plt.tight_layout(); plt.savefig("roc_real.png", dpi=130)
    print("   wrote roc_real.png")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--quick", action="store_true", help="shorter bootstrap")
    args = ap.parse_args()
    section1()
    section2(args.quick)
    section3()
    section4()
    section5(args.quick)
