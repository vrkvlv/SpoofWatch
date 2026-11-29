"""Experiments on simulated data: holdover N95, its validation, CUSUM detection, ROC,
the step detectable across a loss of lock, fusion."""
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from spoofmath import *          # noqa: F403 - this is a scratch-pad script
from detector import GAP_Z, INIT_S      # thresholds the detector actually runs with

rng = np.random.default_rng(1)


def true_clock(osc, seconds, y0=2e-9):
    """Simulated real clock error (what the oscillator really does)."""
    q1, q2 = OSCILLATORS[osc]["q1"], OSCILLATORS[osc]["q2"]
    x = np.zeros(seconds); y = y0
    for t in range(1, seconds):
        y += rng.normal(0, np.sqrt(q2))
        x[t] = x[t - 1] + y + rng.normal(0, np.sqrt(q1))
    return x


def train(osc, x_true, spoof=None):
    """Runs Kalman on GNSS measurements; returns state, covariance and z-scores."""
    F, Q = clock_model(osc)
    x = np.array([0.0, 0.0]); P = np.diag([1e-12, 1e-16])
    zs = []
    for t in range(1, len(x_true)):
        m = x_true[t] + rng.normal(0, np.sqrt(R_GNSS)) + (spoof[t] if spoof is not None else 0)
        x, P, z = kalman_step(x, P, m, F, Q)
        zs.append(z)
    return x, P, np.array(zs)


# 1. Holdover N95 for each oscillator
print("== N95 (after 1 h of trusted GNSS) ==")
for osc in OSCILLATORS:
    F, Q = clock_model(osc)
    _, P, _ = train(osc, true_clock(osc, 3600))
    for sector, tol in TOLERANCE.items():
        n = holdover_n95(P.copy(), F, Q, tol)
        if n >= HOLDOVER_MAX_S:      # the search stopped at its ceiling: report a bound
            print(f"{osc:9s} {sector:8s} N95 >= {n/86400:.0f} days (search ceiling, not measured)")
        else:
            print(f"{osc:9s} {sector:8s} N95 = {n/60:8.1f} min")

# 2. Validation: is N95 honest? Count runs where real error > tolerance at N95
print("\n== Validation of N95 (ocxo, energy) ==")
# The simulated horizon has to outlast N95, otherwise a run proves nothing. Runs that would
# need a longer horizon are skipped and counted, never clamped to the last available sample.
# This is also why rubidium cannot be validated here: its N95 is days, not hours.
osc, tol = "ocxo", TOLERANCE["energy"]
F, Q = clock_model(osc)
TRAIN_S, HORIZON_S, runs = 3600, 6 * 3600, 100
fails = valid = skipped = 0
for _ in range(runs):
    xt = true_clock(osc, HORIZON_S)
    est, P, _ = train(osc, xt[:TRAIN_S])
    n = holdover_n95(P.copy(), F, Q, tol)
    if TRAIN_S - 1 + n >= HORIZON_S:
        skipped += 1
        continue
    predicted = est[0] + est[1] * n
    fails += abs(xt[TRAIN_S - 1 + n] - predicted) > tol
    valid += 1
rate = fails / valid
ci = 1.96 * np.sqrt(rate * (1 - rate) / valid)        # every number gets an error bar
print(f"error exceeded tolerance at N95 in {fails}/{valid} runs = "
      f"{rate:.1%} +/- {ci:.1%} (target 5%)")
print(f"runs skipped because N95 outlasted the {HORIZON_S/3600:.0f} h horizon: {skipped}")
print("below target = N95 is conservative, it errs toward safety")

# 3. Holdover cone picture
F, Q = clock_model("ocxo")
_, P, _ = train("ocxo", true_clock("ocxo", 3600))
ts, sig = [], []
Pc = P.copy()
for t in range(1, 3 * 3600):
    Pc = F @ Pc @ F.T + Q
    if t % 30 == 0:
        ts.append(t / 60); sig.append(1.96 * np.sqrt(Pc[0, 0]) * 1e6)
n95 = holdover_n95(P.copy(), F, Q, 1e-6) / 60
plt.figure(figsize=(7, 4))
plt.fill_between(ts, [-s for s in sig], sig, alpha=0.3, label="95% bound of time error")
plt.axhline(1, color="r", ls="--", label="tolerance 1 µs (energy)")
plt.axhline(-1, color="r", ls="--")
plt.axvline(n95, color="k", ls=":", label=f"N95 = {n95:.0f} min")
plt.xlabel("minutes without GNSS"); plt.ylabel("time error, µs")
plt.title("OCXO holdover: how long can the substation trust its own clock")
plt.legend(); plt.tight_layout(); plt.savefig("holdover_cone.png", dpi=130)

# 4. CUSUM detection of a slow time-pull attack (OCXO, attack starts at 30 min)
print("\n== CUSUM vs simple threshold, slow attack ==")
# h = 8 below is illustrative, to compare the two methods on equal footing. The threshold
# we would actually ship is calibrated in 5.2 by false alarms per day.
osc = "ocxo"; T = 3600; t0 = 1800
for rate_ns in [1, 3, 10, 50]:
    delays_c, delays_s = [], []
    for _ in range(50):
        xt = true_clock(osc, T)
        spoof = np.zeros(T); spoof[t0:] = np.arange(T - t0) * rate_ns * 1e-9
        _, _, zs = train(osc, xt, spoof)
        su = sd = 0.0; dc = ds = None
        for i, z in enumerate(zs):
            t = i + 1
            su, sd = cusum_update(su, sd, z)
            if t >= t0 and dc is None and max(su, sd) > 8: dc = t - t0
            if t >= t0 and ds is None and abs(z) > 4: ds = t - t0
        delays_c.append(dc if dc is not None else np.nan)
        delays_s.append(ds if ds is not None else np.nan)
    print(f"pull {rate_ns:3d} ns/s: CUSUM median {np.nanmedian(delays_c):6.0f} s, "
          f"detected {np.mean(~np.isnan(delays_c)):.0%} | threshold |z|>4 median "
          f"{np.nanmedian(delays_s) if not np.all(np.isnan(delays_s)) else float('nan'):6.0f} s, "
          f"detected {np.mean(~np.isnan(delays_s)):.0%}")

# 5. Operating point: how many false alarms a day, and the smallest attack we still catch.
# The old version of this section asked whether a 0.1 ns/s pull is caught within 2 min.
# That pull accumulates 12 ns in 120 s against 20 ns of GNSS measurement noise (R_GNSS),
# so it sits below the noise floor by construction and the answer could only be "no".
# What an operator actually needs is the pair: false alarms per day, and minimum
# detectable pull rate at that setting.

print()
print("== 5.1 are the clock surprises well behaved on clean data? ==")
# A correctly specified Kalman filter produces white, unit-variance innovations. Checking
# this is what lets 5.2 measure long-run false alarms on plain N(0,1) draws instead of
# simulating weeks of the full filter.
zs_clean = np.concatenate([train(osc, true_clock(osc, 3600))[2][600:] for _ in range(10)])
lag1 = np.corrcoef(zs_clean[:-1], zs_clean[1:])[0, 1]
print(f"z over {len(zs_clean)} clean seconds: mean {zs_clean.mean():+.3f}, "
      f"std {zs_clean.std():.3f} (expect 1.0), lag-1 autocorrelation {lag1:+.3f} (expect 0)")

print()
print("== 5.2 false alarms per day vs CUSUM threshold h (clean data) ==")
CLEAN_S = 1_000_000          # about 11.6 days of clean seconds
H = [6, 8, 10, 12, 14, 16]
z_long = rng.standard_normal(CLEAN_S)
fa_day = {}
for h in H:
    su = sd = 0.0
    alarms = 0
    for v in z_long:
        su, sd = cusum_update(su, sd, v)
        if max(su, sd) > h:
            alarms += 1
            su = sd = 0.0
    days = CLEAN_S / 86400
    rate = alarms / days
    err = np.sqrt(alarms) / days if alarms else 3.0 / days   # 0 events -> Poisson 95% bound
    fa_day[h] = rate
    shown = f"{rate:.2f} +/- {err:.2f}" if alarms else f"< {err:.2f} (0 alarms seen)"
    print(f"h = {h:2d}: {alarms:4d} false alarms in {days:.1f} days -> {shown} per day")

H_OP = min(h for h in H if fa_day[h] <= 1.0)
print(f"operating point: h = {H_OP} (first threshold at or below 1 false alarm per day)")

print()
print("== 5.3 smallest pull rate caught within 2 min at h = {} ==".format(H_OP))
T, t0, WINDOW, RUNS = 1800, 900, 120, 50
RATES = [0.1, 0.3, 1.0, 3.0, 10.0, 30.0]


def detect_fraction(h, rate_ns, runs=RUNS):
    """Share of runs where CUSUM alarms within WINDOW seconds of the attack start.
    Called by: sections 5.3 and 5.4. Calls: true_clock, train, cusum_update."""
    hits, delays = 0, []
    for _ in range(runs):
        spoof = np.zeros(T)
        spoof[t0:] = np.arange(T - t0) * rate_ns * 1e-9
        _, _, zs = train(osc, true_clock(osc, T), spoof)
        su = sd = 0.0
        for i, v in enumerate(zs):
            t = i + 1
            su, sd = cusum_update(su, sd, v)
            if max(su, sd) > h:
                if t0 <= t <= t0 + WINDOW:
                    hits += 1
                    delays.append(t - t0)
                    break
                su = sd = 0.0        # false alarm before the attack: keep watching
    return hits / runs, (np.median(delays) if delays else float("nan"))


det_by_rate = {}
for rate_ns in RATES:
    frac, med = detect_fraction(H_OP, rate_ns)
    det_by_rate[rate_ns] = frac
    print(f"pull {rate_ns:5.1f} ns/s: detected within {WINDOW} s in {frac:5.0%} of runs, "
          f"median delay {med:6.1f} s")
catchable = [r for r in RATES if det_by_rate[r] >= 0.90]
if catchable:
    print(f"minimum detectable pull at h = {H_OP}: {min(catchable)} ns/s "
          f"(>= 90% within {WINDOW} s, at most 1 false alarm per day)")
else:
    print(f"no tested pull rate reaches 90% within {WINDOW} s at h = {H_OP}")

print()
# 3 ns/s is caught at every threshold, so that ROC would be a flat line at 100%.
# The trade-off lives just below the sensitivity limit found in 5.3.
ROC_RATE = 0.2
print(f"== 5.4 ROC: false alarms per day vs detection, pull {ROC_RATE} ns/s ==")
roc_fa, roc_pd = [], []
for h in H:
    frac, _ = detect_fraction(h, ROC_RATE)
    roc_fa.append(fa_day[h])
    roc_pd.append(frac)
    print(f"h = {h:2d}: {fa_day[h]:6.2f} false alarms/day, detected {frac:5.0%}")

fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11, 4))
ax1.plot(roc_fa, roc_pd, "o-")
for h, a, b in zip(H, roc_fa, roc_pd):
    ax1.annotate(f"h={h}", (a, b), textcoords="offset points", xytext=(6, -10))
ax1.axvline(1.0, color="r", ls="--", label="1 false alarm per day")
ax1.set_xscale("symlog", linthresh=0.1)
ax1.set_xlim(left=0)              # a negative number of false alarms is not a thing
ax1.set_xlabel("false alarms per day (clean data)")
ax1.set_ylabel(f"attacks detected within {WINDOW} s")
ax1.set_title(f"ROC, time pull {ROC_RATE} ns/s")
ax1.legend(); ax1.grid(alpha=.3)

ax2.plot(RATES, [det_by_rate[r] for r in RATES], "o-")
ax2.axhline(0.90, color="r", ls="--", label="90% detection")
ax2.set_xscale("log")
ax2.set_xlabel("time pull rate, ns/s")
ax2.set_ylabel(f"detected within {WINDOW} s")
ax2.set_title(f"Sensitivity at h = {H_OP} (<= 1 false alarm/day)")
ax2.legend(); ax2.grid(alpha=.3, which="both")
plt.tight_layout(); plt.savefig("roc_cusum.png", dpi=130)

# 5.5 What a step across a loss of lock has to be before we can call it one.
# Detector.compare_across_gap tests the remeasured clock against the kept prediction at
# GAP_Z sigma, and that sigma grows with the outage - mostly through the frequency error,
# which is why how long the filter had been running before the outage matters as much as
# the outage itself. Two columns per gap: after an hour of trusted GNSS, and the worst case
# of an outage right after a restart, when the frequency is known only from the INIT_S
# samples start_clock fitted. Quote these instead of a bare "we catch time jumps".
print()
print(f"== 5.5 smallest time step detectable across a loss of lock (at {GAP_Z} sigma) ==")
GAPS_S = (10, 65, 300)
WARM_S = 3600
CLOCKS = {
    "ocxo (catalogue)":       (OSCILLATORS["ocxo"]["q1"], OSCILLATORS["ocxo"]["q2"], 20e-9),
    "tcxo (catalogue)":       (OSCILLATORS["tcxo"]["q1"], OSCILLATORS["tcxo"]["q2"], 20e-9),
    "TEXBAT ds3 host clock":  (2.320e-16, 0.0, 4e-9),       # replay.py --calibrate 60
    "FGI TG_SFMC host clock": (1.483e-15, 8.550e-19, 14e-9),
}


def fresh_fit_P(F, Q, sigma):
    """Covariance Detector.start_clock leaves behind: a line through INIT_S samples."""
    return np.diag([sigma ** 2,
                    sigma ** 2 * 12 / (INIT_S * (INIT_S ** 2 - 1)) + Q[1, 1]])


def smallest_step(q1, q2, sigma, gap, warm_s):
    """GAP_Z sigma of the prediction carried across `gap` seconds, after `warm_s` seconds
    of GNSS updates. warm_s = 0 means the outage starts right after a restart."""
    F, Q = clock_model("ocxo", q=(q1, q2))
    P = fresh_fit_P(F, Q, sigma)
    x, y = 0.0, 2e-9
    for _ in range(warm_s):                     # the filter settling on a clean clock
        y += rng.normal(0, np.sqrt(q2))
        x += y + rng.normal(0, np.sqrt(q1))
        _, P, _ = kalman_step(np.array([x, y]), P, x + rng.normal(0, sigma),
                              F, Q, R=sigma ** 2)
    P_fit = fresh_fit_P(F, Q, sigma)
    for _ in range(gap):
        P = F @ P @ F.T + Q
    return GAP_Z * np.sqrt(P[0, 0] + P_fit[0, 0])


print(f"{'clock':26s}" + "".join(f"{g:>12d} s gap" for g in GAPS_S))
for name, (q1, q2, sigma) in CLOCKS.items():
    cells = []
    for gap in GAPS_S:
        warm = smallest_step(q1, q2, sigma, gap, WARM_S)
        cold = smallest_step(q1, q2, sigma, gap, 0)
        cells.append(f"{warm * 1e9:7.0f} /{cold * 1e9:6.0f} ns")
    print(f"{name:26s}" + "".join(cells))
print(f"warm = after {WARM_S // 60} min of trusted GNSS, cold = outage right after a restart")
print(f"energy tolerance is {TOLERANCE['energy'] * 1e6:.0f} us. A substation OCXO with GNSS")
print("running resolves ~0.12 us across an outage of any length, because what the model")
print("loses over the gap is frequency and after an hour it knows the frequency well. The")
print("host clock of a software receiver is 6-30 times worse, i.e. at or above the")
print("tolerance itself: on those recordings we can only call a step of about a microsecond.")

# 6. Fusion example
print("\n== Attack probability ==")
cases = {
    "nothing fired": dict(osnma_fail=False, cn0_uniform=False, position_jump=False, cusum_alarm=False),
    "only C/N0":     dict(osnma_fail=False, cn0_uniform=True,  position_jump=False, cusum_alarm=False),
    "OSNMA + CUSUM": dict(osnma_fail=True,  cn0_uniform=False, position_jump=False, cusum_alarm=True),
    "all fired":     dict(osnma_fail=True,  cn0_uniform=True,  position_jump=True,  cusum_alarm=True),
    # the TEXBAT ds3 shape: the only thing that saw the attack is the clock coming back
    # from a loss of lock somewhere else than predicted
    "only gap_jump": dict(gap_jump=True),
    "gap + position": dict(gap_jump=True, position_jump=True),
}
for name, c in cases.items():
    print(f"{name:15s} P(attack) = {attack_probability(c):.4f}")
print("a lone gap_jump reaches suspect (0.30), not distrust (0.90): a clock that returns")
print("somewhere else than predicted needs a second check to agree - see LIMITS.md 7")
