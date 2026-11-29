"""SpoofWatch math module (prototype). Units: time in seconds."""
import numpy as np

# Noise of each oscillator class: q1 = white frequency noise, q2 = random walk of frequency
OSCILLATORS = {
    "tcxo":     {"q1": 1e-18, "q2": 3e-21},
    "ocxo":     {"q1": 1e-22, "q2": 3e-25},
    "rubidium": {"q1": 1e-22, "q2": 3e-30},
}
TOLERANCE = {"energy": 1e-6, "telecom": 1.5e-6}
R_GNSS = (20e-9) ** 2  # GNSS time measurement noise: 20 ns


def clock_model(osc, dt=1.0, q=None):
    """Matrices of the clock model: state = [time error x, frequency error y].
    q = (q1, q2) overrides the catalogue entry with numbers measured on the real clock
    (fit_q1_q2 on its Allan deviation). A catalogue oscillator is a guess about someone
    else's hardware; the fitted pair describes the receiver actually in front of us."""
    q1, q2 = q if q is not None else (OSCILLATORS[osc]["q1"], OSCILLATORS[osc]["q2"])
    F = np.array([[1.0, dt], [0.0, 1.0]])
    Q = np.array([[q1 * dt + q2 * dt**3 / 3, q2 * dt**2 / 2],
                  [q2 * dt**2 / 2,           q2 * dt]])
    return F, Q


def kalman_step(x, P, measured, F, Q, R=R_GNSS):
    """One second of the Kalman filter. Returns new state, covariance and z-score of the surprise."""
    x_pred = F @ x
    P_pred = F @ P @ F.T + Q
    innovation = measured - x_pred[0]
    S = P_pred[0, 0] + R
    z = innovation / np.sqrt(S)
    K = P_pred[:, 0] / S
    x_new = x_pred + K * innovation
    P_new = P_pred - np.outer(K, P_pred[0, :])
    return x_new, P_new, z


def kalman_predict(x, P, F, Q):
    """One second with no usable GNSS time measurement: propagate only, no correction.
    Called by: Detector.step when time_error is None (a phone sensor has no PPS).
    Calls: only numpy."""
    return F @ x, F @ P @ F.T + Q


HOLDOVER_MAX_S = 7 * 24 * 3600   # ceiling of the search; a returned value equal to it is censored


def holdover_n95(P, F, Q, tolerance, max_seconds=HOLDOVER_MAX_S):
    """Seconds until the 95% bound of the time error reaches the tolerance (no GNSS updates)."""
    for t in range(1, max_seconds):
        P = F @ P @ F.T + Q
        if 1.96 * np.sqrt(P[0, 0]) >= tolerance:
            return t
    return max_seconds


def cusum_update(s_up, s_down, z, k=0.5):
    """Two-sided CUSUM: collects small steady shifts of z in both directions."""
    s_up = max(0.0, s_up + z - k)
    s_down = max(0.0, s_down - z - k)
    return s_up, s_down


# Each check: (P(check fired | attack), P(check fired | no attack))
CHECKS = {
    "time_jump":     (0.50, 0.005),   # one epoch far off the prediction: a hard time step,
                                      # but also what a receiver does when it reacquires
    "osnma_fail":    (0.90, 0.01),
    "cn0_uniform":   (0.80, 0.05),
    "position_jump": (0.60, 0.01),
    "cusum_alarm":   (0.95, 0.002),
    "gap_jump":      (0.75, 0.015),   # the clock came back from a loss of lock somewhere
                                      # else than the model predicted. P(clean) is the only
                                      # weight in this table with a number behind it:
                                      # gap_false_alarms.py cuts outages out of clean real
                                      # recordings and counts the alarms, 0 in 230 honest
                                      # reacquisitions, whose 95% upper bound is 1.3%. We
                                      # use 1.5%, i.e. the pessimistic end of what the data
                                      # allows, because a receiver is allowed to re-solve
                                      # its clock bias on reacquisition and ours may simply
                                      # be a polite one. The pair is also a deliberate
                                      # threshold choice: a lone gap_jump gives p = 0.3356,
                                      # i.e. suspect - a clock that returns somewhere else
                                      # than predicted is worth an operator's attention by
                                      # itself, while distrust still needs a second check.
}


EVIDENCE_ONLY = True
"""Whether a check that did NOT fire counts as evidence that nothing is wrong.

It used to. The weights in CHECKS say things like "CUSUM fires in 95% of attacks", so a
silent CUSUM divided the odds by about 20, and the same for every other quiet check. The
assumption behind that is one homogeneous kind of attack that moves everything at once.
Real spoofing is not like that: the FGI TG_SFMC recording moves the position by 67 m and
leaves the clock alone, so the time checks are correctly silent - and under the old rule
their silence outvoted the position check and the site read "trust" while it was being
spoofed. Measured: p = 0.0032 with the old rule, p = 0.3774 counting only evidence.

Counting only what fired costs nothing on the clean data we have (0 extra non-trust
seconds over 1800 s of synthetic and 95 s of real clean recording) and is the conservative
direction for a safety system. Set to False to reproduce the old numbers."""


def attack_probability(fired, prior=0.01, evidence_only=EVIDENCE_ONLY):
    """Combines checks with log-likelihood ratios.
    fired = dict name -> True (fired) / False (did not fire) / None (sensor cannot measure it).
    A None check is skipped entirely: missing data is not evidence that nothing is wrong.
    Counting it as "did not fire" would push the probability down for every second the
    phone sensor runs, and the site would stay green for the wrong reason.
    A False check is skipped too while evidence_only is set - see the note above it."""
    log_odds = np.log(prior / (1 - prior))
    for name, is_fired in fired.items():
        if is_fired is None:
            continue
        p_att, p_clean = CHECKS[name]
        if is_fired:
            log_odds += np.log(p_att / p_clean)
        elif not evidence_only:
            log_odds += np.log((1 - p_att) / (1 - p_clean))
    return 1 / (1 + np.exp(-log_odds))


# ---- Task 1: clock quality from the robotics log (Allan deviation) ----

def allan_deviation(y, taus):
    """Allan deviation of a frequency series y for each averaging time tau.
    Called by: your analysis script, after the robotics log is parsed.
    Calls: only numpy."""
    out = []
    for tau in taus:
        n = len(y) // tau
        means = y[:n * tau].reshape(n, tau).mean(axis=1)
        out.append(np.sqrt(0.5 * np.mean(np.diff(means) ** 2)))
    return np.array(out)


def fit_q1_q2(taus, adev):
    """Fit the two clock-noise numbers q1, q2 from the Allan deviation curve.
    Model: adev(tau)^2 = q1/tau + q2*tau/3.
    Called by: your analysis script, right after allan_deviation.
    Calls: numpy least squares. Result goes into OSCILLATORS for clock_model."""
    A = np.column_stack([1 / taus, taus / 3])
    q1, q2 = np.linalg.lstsq(A, adev ** 2, rcond=None)[0]
    return max(q1, 0.0), max(q2, 0.0)
