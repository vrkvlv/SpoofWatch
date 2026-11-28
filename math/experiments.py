"""Experiments on simulated data: holdover N95, its validation, CUSUM detection, ROC, fusion."""
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from spoofmath import *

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
        print(f"{osc:9s} {sector:8s} N95 = {n/60:8.1f} min")

# 2. Validation: is N95 honest? Count runs where real error > tolerance at N95
print("\n== Validation of N95 (ocxo, energy) ==")
osc, tol = "ocxo", TOLERANCE["energy"]
F, Q = clock_model(osc)
fails, runs = 0, 200
for _ in range(runs):
    total = 3600 + 4 * 3600
    xt = true_clock(osc, total)
    est, P, _ = train(osc, xt[:3600])
    n = holdover_n95(P.copy(), F, Q, tol)
    predicted = est[0] + est[1] * n
    real = xt[min(3599 + n, total - 1)]
    fails += abs(real - predicted) > tol
print(f"runs where error > tolerance at N95: {fails}/{runs} = {fails/runs:.1%} (target about 5%)")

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

# 5. ROC for CUSUM: false alarms per hour (clean) vs detection within 2 min (0.1 ns/s pull)
print("\n== ROC (CUSUM threshold h) ==")
H = [4, 6, 8, 10, 15, 20, 30, 40]
clean_z = [train(osc, true_clock(osc, T))[2] for _ in range(40)]
att_z = []
for _ in range(40):
    xt = true_clock(osc, T); spoof = np.zeros(T); spoof[t0:] = np.arange(T - t0) * 0.1e-9
    att_z.append(train(osc, xt, spoof)[2])
fa, pd = [], []
for h in H:
    alarms = 0
    for zs in clean_z:
        su = sd = 0.0
        for z in zs:
            su, sd = cusum_update(su, sd, z)
            if max(su, sd) > h: alarms += 1; su = sd = 0.0
    det = 0
    for zs in att_z:
        su = sd = 0.0; hit = False
        for i, z in enumerate(zs):
            su, sd = cusum_update(su, sd, z)
            if max(su, sd) > h:
                if t0 <= i + 1 <= t0 + 120: hit = True; break
                su = sd = 0.0
        det += hit
    fa.append(alarms / len(clean_z)); pd.append(det / len(att_z))
    print(f"h={h:3d}: false alarms/hour {fa[-1]:.2f}, detected within 2 min {pd[-1]:.0%}")
plt.figure(figsize=(6, 4))
plt.plot(fa, pd, "o-")
for h, a, b in zip(H, fa, pd): plt.annotate(f"h={h}", (a, b), textcoords="offset points", xytext=(5, -10))
plt.xlabel("false alarms per hour (clean data)"); plt.ylabel("attacks detected within 2 min")
plt.title("ROC: CUSUM on clock surprises (very slow 0.1 ns/s pull)")
plt.grid(alpha=.3); plt.tight_layout(); plt.savefig("roc_cusum.png", dpi=130)

# 6. Fusion example
print("\n== Attack probability ==")
cases = {
    "nothing fired": dict(osnma_fail=False, cn0_uniform=False, position_jump=False, cusum_alarm=False),
    "only C/N0":     dict(osnma_fail=False, cn0_uniform=True,  position_jump=False, cusum_alarm=False),
    "OSNMA + CUSUM": dict(osnma_fail=True,  cn0_uniform=False, position_jump=False, cusum_alarm=True),
    "all fired":     dict(osnma_fail=True,  cn0_uniform=True,  position_jump=True,  cusum_alarm=True),
}
for name, c in cases.items():
    print(f"{name:14s} P(attack) = {attack_probability(c):.4f}")
