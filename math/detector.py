"""The online detector: the thing the server (Cyber B) calls each second.
Ties together Kalman + CUSUM + checks + N95. Reads the test CSVs so it runs on its own.
"""
import numpy as np
from spoofmath import (clock_model, kalman_step, kalman_predict, cusum_update,
                       attack_probability, holdover_n95, R_GNSS, TOLERANCE, OSCILLATORS)

# docs/contracts/measurement.json: osnma_ok is 1 (passed), 0 (signature failed) or null
# (not available). In a CSV "null" arrives as nan. -1 was the first converter's code for
# "no data" and is still accepted so older exports replay unchanged.
OSNMA_NO_DATA = -1
Z_CLIP = 10.0       # CUSUM never sees a surprise larger than this, see below
WARMUP_S = 60       # seconds of trusted GNSS time before N95 means anything
P_SUSPECT = 0.30    # above this: suspect
P_DISTRUST = 0.90   # above this: do not trust GNSS
CN0_UNIFORM_DB = 1.0    # dB-Hz: spread this small means all satellites are equally strong
POS_JUMP_M = 10.0       # m: jump of a receiver that is supposed to stand still


def measured(value, no_data=()):
    """Normalises one input field. None, NaN and an agreed no-data code all mean the same
    thing: this sensor did not measure it this second.
    NaN arrives from real data (C/N0 rows with no RINEX match), the codes from the FGI
    converter. Treating either as a number would read "no data" as "check passed".
    Called by: Detector.step. Calls: numpy."""
    if value is None:
        return None
    value = float(value)
    if np.isnan(value) or value in no_data:
        return None
    return value


class Detector:
    """Keeps the clock state for one receiver and judges each new second.
    Created by: the server, one per receiver.
    Uses: everything in spoofmath."""

    def __init__(self, osc="ocxo", sector="energy", cusum_h=8.0,
                 r_gnss=R_GNSS, pos_jump_m=POS_JUMP_M, cn0_uniform_db=CN0_UNIFORM_DB,
                 q=None):
        """The three thresholds are per receiver, not universal. Measured on the FGI
        TG_SFMC run: time noise 54 ns (not 20), clean position scatter up to 11.5 m while
        the spoofed position sits at 60-108 m. Defaults suit a good timing receiver;
        for a given recording set them from its own clean stretch."""
        self.r_gnss = r_gnss
        self.pos_jump_m = pos_jump_m
        self.cn0_uniform_db = cn0_uniform_db
        self.F, self.Q = clock_model(osc, q=q)
        self.x = np.array([0.0, 0.0])
        self.P = np.diag([1e-12, 1e-16])
        self.s_up = self.s_down = 0.0
        self.cusum_h = cusum_h
        self.tol = TOLERANCE[sector]
        self.P_before = self.P.copy()      # clock state from before any suspicion (for honest N95)
        self.time_fixes = 0                # calm seconds of trusted GNSS time seen so far
        self.started = False               # has the clock state been initialised from data
        self.first_fix = None              # first time measurement, for two-point initialisation

    def start_clock(self, time_error):
        """Two-point initialisation of the clock state from the first two time measurements.
        A real receiver reports a clock bias of milliseconds, not of nanoseconds: gnss-sdr
        gives the raw user_clk_offset. Starting the filter at zero makes the first second
        look like a 20000-sigma surprise, which saturates CUSUM for hours (it drains at
        0.5 per second) and stops N95 from ever being reported.
        Called by: step, on the first two time measurements. Calls: nothing."""
        if self.first_fix is None:
            self.first_fix = time_error
            return
        self.x = np.array([time_error, time_error - self.first_fix])
        # covariance of a two-point difference of measurements one second apart
        # Covariance of a two-point initialisation. The frequency estimate is
        # y = (m2 - m1) = y_true + (clock process noise over one second) + two measurement
        # noises, so its variance is 2R + Q[0,0]. Leaving the clock term out makes the
        # filter overconfident and the first twenty seconds look like a slow attack.
        r = self.r_gnss
        self.P = np.array([[r, r], [r, 2 * r + self.Q[0, 0]]])
        self.P_before = self.P.copy()
        self.started = True

    def step(self, time_error, cn0_std, pos_jump, osnma_ok):
        """Processes one second of measurements, returns a verdict dict.
        Any input may be None, meaning "this sensor cannot measure it": the phone sensor
        has no PPS output, so time_error and osnma_ok are always None, and pos_jump is None
        until its reference point is averaged. A None input makes that check unavailable,
        never "passed" - see attack_probability.
        Called by: the server each second. Calls: spoofmath functions."""
        time_error = measured(time_error)
        cn0_std = measured(cn0_std)
        pos_jump = measured(pos_jump)
        osnma_ok = measured(osnma_ok, no_data=(OSNMA_NO_DATA,))

        if time_error is None:
            self.x, self.P = kalman_predict(self.x, self.P, self.F, self.Q)
            z = None
            cusum_alarm = None                         # CUSUM feeds on clock surprises
        elif not self.started:
            self.start_clock(time_error)               # first two fixes set the clock state
            z = None
            cusum_alarm = None
        else:
            self.x, self.P, z = kalman_step(self.x, self.P, time_error,
                                            self.F, self.Q, self.r_gnss)
            # One bad epoch in real data can be enormous: the FGI run has a single 80 ms
            # spike while the receiver re-converges after losing lock. Unclipped, that one
            # second puts ~20000 into the CUSUM sum, which then drains at 0.5 per second,
            # so the detector would stay alarmed for 11 hours and never report N95 again.
            # Clipping keeps a real jump instantly alarming and a one-off spike short-lived.
            self.s_up, self.s_down = cusum_update(self.s_up, self.s_down,
                                                  float(np.clip(z, -Z_CLIP, Z_CLIP)))
            cusum_alarm = max(self.s_up, self.s_down) > self.cusum_h
            if cusum_alarm:
                # Reset after firing, the way the operating point in experiments.py was
                # calibrated. Without it the sums only drain at k = 0.5 per second, so one
                # startup transient keeps the check latched for minutes and the false-alarm
                # rate measured on clean data no longer describes this detector.
                self.s_up = self.s_down = 0.0
            # Requiring the CUSUM sums to be exactly zero almost never happens on real
            # noise, which kept the warm-up counter at zero and N95 from ever appearing.
            # "No suspicion building" is the honest condition.
            if max(self.s_up, self.s_down) < self.cusum_h / 2:
                self.P_before = self.P.copy()         # clean clock state to hold over from
            self.time_fixes += 1

        fired = {
            "osnma_fail":    None if osnma_ok is None else osnma_ok == 0,
            "cn0_uniform":   None if cn0_std is None else cn0_std < self.cn0_uniform_db,
            "position_jump": None if pos_jump is None else pos_jump > self.pos_jump_m,
            "cusum_alarm":   cusum_alarm,
        }
        checks_used = [k for k, v in fired.items() if v is not None]
        p = attack_probability(fired)

        if not checks_used:        # nothing measurable this second: never show green
            verdict, reasons = "suspect", ["no_data"]
        else:
            verdict = ("trust" if p < P_SUSPECT else
                       "suspect" if p < P_DISTRUST else "distrust")
            reasons = [k for k, v in fired.items() if v]

        n95 = None
        if verdict == "distrust" and self.time_fixes >= WARMUP_S:
            secs = holdover_n95(self.P_before.copy(), self.F, self.Q, self.tol)
            n95 = round(secs / 60, 1)                   # minutes of holdover left

        return {"z": None if z is None else round(float(z), 2),
                "p_attack": round(float(p), 4),
                "verdict": verdict, "reasons": reasons,
                "holdover_min": n95, "checks_used": checks_used}


def siem_alert(site, result):
    """Builds the JSON line the server sends to the SIEM (Wazuh).
    Called by: the server when verdict != trust. Calls: nothing."""
    return {"site": site, "verdict": result["verdict"], "p_attack": result["p_attack"],
            "reasons": result["reasons"], "holdover_min": result["holdover_min"],
            "checks_used": result["checks_used"]}


if __name__ == "__main__":
    import json
    data = np.genfromtxt("gnss_track.csv", delimiter=",", names=True)
    det = Detector()
    first_alarm = None
    for row in data:
        r = det.step(row["time_error_s"], row["cn0_std"], row["pos_jump_m"], row["osnma_ok"])
        s = int(row["second"])
        if r["verdict"] != "trust" and first_alarm is None:
            first_alarm = s
            print(f"second {s}: {json.dumps(siem_alert('Substation-12', r))}")
    print(f"\nattack started at 1800, first alarm at second {first_alarm} "
          f"-> detected in {first_alarm - 1800} s")
