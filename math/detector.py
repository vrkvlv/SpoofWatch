"""The online detector: the thing the server (Cyber B) calls each second.
Ties together Kalman + CUSUM + checks + N95. Reads the test CSVs so it runs on its own.
"""
import numpy as np
from spoofmath import (clock_model, kalman_step, kalman_predict, cusum_update,
                       attack_probability, holdover_n95, TOLERANCE, OSCILLATORS)

WARMUP_S = 60       # seconds of trusted GNSS time before N95 means anything
P_SUSPECT = 0.30    # above this: suspect
P_DISTRUST = 0.90   # above this: do not trust GNSS
CN0_UNIFORM_DB = 1.0    # dB-Hz: spread this small means all satellites are equally strong
POS_JUMP_M = 10.0       # m: jump of a receiver that is supposed to stand still


class Detector:
    """Keeps the clock state for one receiver and judges each new second.
    Created by: the server, one per receiver.
    Uses: everything in spoofmath."""

    def __init__(self, osc="ocxo", sector="energy", cusum_h=8.0):
        self.F, self.Q = clock_model(osc)
        self.x = np.array([0.0, 0.0])
        self.P = np.diag([1e-12, 1e-16])
        self.s_up = self.s_down = 0.0
        self.cusum_h = cusum_h
        self.tol = TOLERANCE[sector]
        self.P_before = self.P.copy()      # clock state from before any suspicion (for honest N95)
        self.time_fixes = 0                # trusted GNSS time measurements seen so far

    def step(self, time_error, cn0_std, pos_jump, osnma_ok):
        """Processes one second of measurements, returns a verdict dict.
        Any input may be None, meaning "this sensor cannot measure it": the phone sensor
        has no PPS output, so time_error and osnma_ok are always None, and pos_jump is None
        until its reference point is averaged. A None input makes that check unavailable,
        never "passed" - see attack_probability.
        Called by: the server each second. Calls: spoofmath functions."""
        if time_error is None:
            self.x, self.P = kalman_predict(self.x, self.P, self.F, self.Q)
            z = None
            cusum_alarm = None                         # CUSUM feeds on clock surprises
        else:
            self.x, self.P, z = kalman_step(self.x, self.P, time_error, self.F, self.Q)
            self.s_up, self.s_down = cusum_update(self.s_up, self.s_down, z)
            cusum_alarm = max(self.s_up, self.s_down) > self.cusum_h
            if self.s_up == 0 and self.s_down == 0:    # calm: remember this clean clock state
                self.P_before = self.P.copy()
                self.time_fixes += 1

        fired = {
            "osnma_fail":    None if osnma_ok is None else osnma_ok == 0,
            "cn0_uniform":   None if cn0_std is None else cn0_std < CN0_UNIFORM_DB,
            "position_jump": None if pos_jump is None else pos_jump > POS_JUMP_M,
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
        r = det.step(row["time_error_s"], row["cn0_std"], row["pos_jump_m"], int(row["osnma_ok"]))
        s = int(row["second"])
        if r["verdict"] != "trust" and first_alarm is None:
            first_alarm = s
            print(f"second {s}: {json.dumps(siem_alert('Substation-12', r))}")
    print(f"\nattack started at 1800, first alarm at second {first_alarm} "
          f"-> detected in {first_alarm - 1800} s")
