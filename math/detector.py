"""The online detector: the thing the server (Cyber B) calls each second.
Ties together Kalman + CUSUM + checks + N95. Reads the test CSVs so it runs on its own.
"""
import numpy as np
from spoofmath import (clock_model, kalman_step, cusum_update,
                       attack_probability, holdover_n95, TOLERANCE, OSCILLATORS)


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

    def step(self, time_error, cn0_std, pos_jump, osnma_ok):
        """Processes one second of measurements, returns a verdict dict.
        Called by: the server each second. Calls: spoofmath functions."""
        self.x, self.P, z = kalman_step(self.x, self.P, time_error, self.F, self.Q)
        self.s_up, self.s_down = cusum_update(self.s_up, self.s_down, z)
        cusum_alarm = max(self.s_up, self.s_down) > self.cusum_h

        if self.s_up == 0 and self.s_down == 0:        # calm: remember this clean clock state
            self.P_before = self.P.copy()

        fired = {
            "osnma_fail":    osnma_ok == 0,
            "cn0_uniform":   cn0_std < 1.0,
            "position_jump": pos_jump > 10.0,
            "cusum_alarm":   cusum_alarm,
        }
        p = attack_probability(fired)
        verdict = "trust" if p < 0.30 else "suspect" if p < 0.90 else "distrust"

        n95 = None
        if verdict == "distrust":
            secs = holdover_n95(self.P_before.copy(), self.F, self.Q, self.tol)
            n95 = round(secs / 60, 1)                   # minutes of holdover left

        return {"z": round(float(z), 2), "p_attack": round(float(p), 4),
                "verdict": verdict, "reasons": [k for k, v in fired.items() if v],
                "holdover_min": n95}


def siem_alert(site, result):
    """Builds the JSON line the server sends to the SIEM (Wazuh).
    Called by: the server when verdict != trust. Calls: nothing."""
    return {"site": site, "verdict": result["verdict"], "p_attack": result["p_attack"],
            "reasons": result["reasons"], "holdover_min": result["holdover_min"]}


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
