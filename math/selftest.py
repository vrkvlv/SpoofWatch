"""Regression checks for the math module. Run locally or in CI after make_test_data.py.

Guards the four things that actually broke or could break silently:
  1. the attack on gnss_track.csv is still detected, and fast;
  2. no distrust verdict on the clean part (no false alarm before second 1800);
  3. a sensor that cannot measure time or OSNMA does not crash and does not go green
     for the wrong reason (the phone sensor sends None for those fields);
  4. the Allan deviation chain still recovers the clock noise it was given.

Called by: you from the command line, before every merge into main.
Calls: spoofmath, detector, numpy.
"""
import sys

import numpy as np

from detector import Detector, siem_alert
from spoofmath import allan_deviation, fit_q1_q2

ATTACK_START_S = 1800        # where make_test_data.py starts the time pull
MAX_DETECT_S = 60            # we claim seconds, not minutes
TRUE_Q1, TRUE_Q2 = 1e-22, 3e-25      # what make_test_data.py builds clock_log.csv with
FIT_TOLERANCE = 5.0          # q1/q2 recovered within this factor is fine for a 3 h log
PRIOR = 0.01                 # attack_probability default prior, see spoofmath

failures = []


def check(name, ok, detail=""):
    """Records one check. Called by: the checks below. Calls: nothing."""
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  -- {detail}" if detail else ""))
    if not ok:
        failures.append(name)


def check_detection():
    """Replays gnss_track.csv and checks when the detector first stops trusting GNSS."""
    data = np.genfromtxt("gnss_track.csv", delimiter=",", names=True)
    det = Detector()
    first_alarm, clean_alarms = None, 0
    for row in data:
        r = det.step(row["time_error_s"], row["cn0_std"], row["pos_jump_m"], int(row["osnma_ok"]))
        second = int(row["second"])
        if second < ATTACK_START_S:
            clean_alarms += r["verdict"] == "distrust"
        elif r["verdict"] == "distrust" and first_alarm is None:
            first_alarm = second

    check("attack is detected", first_alarm is not None)
    if first_alarm is not None:
        delay = first_alarm - ATTACK_START_S
        check(f"detected within {MAX_DETECT_S} s", delay <= MAX_DETECT_S, f"{delay} s")
    check("no false distrust on the clean part", clean_alarms == 0, f"{clean_alarms} alarms")


def check_sensor_without_time():
    """The phone sensor has no PPS: time_error and osnma_ok are always None, and pos_jump
    is None until its reference point is averaged. None must mean 'no data', not 'passed'."""
    det = Detector()
    try:
        blind = det.step(time_error=None, cn0_std=None, pos_jump=None, osnma_ok=None)
        partial = det.step(time_error=None, cn0_std=6.19, pos_jump=0.02, osnma_ok=None)
    except Exception as exc:                                   # noqa: BLE001
        check("sensor with missing fields does not crash", False, f"{type(exc).__name__}: {exc}")
        return

    check("sensor with missing fields does not crash", True)
    check("nothing measurable is not reported as trust",
          blind["verdict"] != "trust", f"verdict={blind['verdict']}, reasons={blind['reasons']}")
    check("no holdover number without a time reference", blind["holdover_min"] is None)
    check("checks_used reports what was actually measured",
          partial["checks_used"] == ["cn0_uniform", "position_jump"], str(partial["checks_used"]))
    # The point of the fix: with nothing measured the probability must stay at the prior.
    # If a missing check were counted as "did not fire", it would be read as evidence of
    # innocence and every blind second would push the probability further down.
    check("missing data leaves the probability at the prior",
          abs(blind["p_attack"] - PRIOR) < 1e-9, f"p_attack={blind['p_attack']}, prior={PRIOR}")
    check("siem_alert still builds", "checks_used" in siem_alert("phone-window", partial))


def check_allan_chain():
    """clock_log.csv -> Allan deviation -> q1, q2 must land near the values it was built with."""
    data = np.genfromtxt("clock_log.csv", delimiter=",", names=True)
    y = np.diff(data["offset_ns"] * 1e-9)
    taus = np.array([1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024])
    q1, q2 = fit_q1_q2(taus, allan_deviation(y, taus))
    for name, got, want in (("q1", q1, TRUE_Q1), ("q2", q2, TRUE_Q2)):
        ratio = got / want
        check(f"{name} recovered within x{FIT_TOLERANCE:.0f}",
              1 / FIT_TOLERANCE <= ratio <= FIT_TOLERANCE,
              f"{got:.3e} vs {want:.3e} (x{ratio:.2f})")


if __name__ == "__main__":
    check_detection()
    check_sensor_without_time()
    check_allan_chain()
    print()
    if failures:
        print(f"{len(failures)} check(s) failed: {', '.join(failures)}")
        sys.exit(1)
    print("all checks passed")
