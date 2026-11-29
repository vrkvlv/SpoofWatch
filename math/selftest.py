"""Regression checks for the math module. Run locally or in CI after make_test_data.py.

Guards the five things that actually broke or could break silently:
  1. the attack on gnss_track.csv is still detected, and fast;
  2. no distrust verdict on the clean part (no false alarm before second 1800);
  3. a sensor that cannot measure time or OSNMA does not crash and does not go green
     for the wrong reason (the phone sensor sends None for those fields);
  4. the Allan deviation chain still recovers the clock noise it was given;
  5. a time push hidden inside a loss of lock is flagged by a time check (TEXBAT ds3 and
     its synthetic twin), and an honest reacquisition on the FGI recording is not.

Called by: you from the command line, before every merge into main.
Calls: spoofmath, detector, numpy.
"""
import os
import sys

import numpy as np

from detector import Detector, siem_alert
from gap_false_alarms import CLEAN, clean_rows, one_trial
from replay import load_track
from spoofmath import allan_deviation, fit_q1_q2

# Real FGI recording, converted by data/pipeline/fgi_to_track.py. Not in git (data never is),
# so this part is skipped when the file is not there.
FGI_TRACK = os.path.join("..", "data", "processed", "gnss_track_fgi.csv")
FGI_CLEAN_UNTIL = 95     # the receiver loses lock here and the spoofed position takes over
FGI_SETTINGS = dict(osc="tcxo", sigma_ns=14, pos_jump_m=34, q=(1.483e-15, 8.550e-19))

# Real TEXBAT ds3 run, the one the gap check was written for. Not in git either.
TEXBAT_TRACK = os.path.join("..", "data", "processed", "gnss_track_texbat_ds3_259.csv")
TEXBAT_CLEAN_UNTIL = 84      # the spoofer takes over here
TEXBAT_BACK_S = 196          # first second with a fix after the 65 s outage
TEXBAT_SETTINGS = dict(osc="tcxo", sigma_ns=4, pos_jump_m=28, q=(2.320e-16, 0.0))

GAP_TRACK = "gnss_track_gap.csv"     # make_test_data.make_gap_track
GAP_START_S = 120            # where the receiver loses lock in that track
GAP_BACK_S = 185             # first second with a fix again (120 + 65 blind)
GAP_FLAG_S = 15              # the clock state is refitted from 10 samples, so the
                             # comparison lands about ten seconds after the fix returns

ATTACK_START_S = 1800        # where make_test_data.py starts the time pull
MAX_DETECT_S = 60            # we claim seconds, not minutes
TRUE_Q1, TRUE_Q2 = 1e-22, 3e-25      # what make_test_data.py builds clock_log.csv with
OSNMA_NO_DATA_CODES = (float("nan"), -1)   # both spellings of "no OSNMA in this run"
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
        r = det.step(row["time_error_s"], row["cn0_std"], row["pos_jump_m"], row["osnma_ok"])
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

    # A CSV carries "no data" as nan, and the old converter wrote -1. Neither may be read
    # as a passed OSNMA check, and neither may reach int().
    for code in OSNMA_NO_DATA_CODES:
        try:
            r = Detector().step(1e-9, 3.5, 0.4, code)
            ok = "osnma_fail" not in r["checks_used"]
            detail = f"checks_used={r['checks_used']}"
        except Exception as exc:                               # noqa: BLE001
            ok, detail = False, f"{type(exc).__name__}: {exc}"
        check(f"osnma_ok={code} counts as no data", ok, detail)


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


def check_time_push_through_gap():
    """The case the one-second time checks cannot see: the clock is pushed while the
    receiver has no fix, so nothing is ever far from the previous second.

    This is the TEXBAT ds3 259 s run in synthetic form (results/real_data_metrics.md 3.1),
    with C/N0 and position left healthy so that only a clock check can fire. Before
    compare_across_gap existed, the whole stretch after the gap read as trust: step() had
    refitted the clock state on the spoofed time and had nothing to compare it against."""
    if not os.path.exists(GAP_TRACK):
        print(f"SKIP  time push through a gap ({GAP_TRACK} not present, run make_test_data.py)")
        return

    det = Detector(osc="ocxo", sector="energy")
    before, flagged_at, offset = 0, None, None
    for second, row, _ in load_track(GAP_TRACK):
        r = det.step(row["time_error_s"], row["cn0_std"], row["pos_jump_m"], row["osnma_ok"])
        if second < GAP_START_S:
            before += r["verdict"] != "trust"
        elif "gap_jump" in r["reasons"] and flagged_at is None:
            flagged_at, offset = second, r["gap_jump_s"]

    check("gap: clean part before the outage is trusted", before == 0, f"{before} seconds")
    check("gap: the hidden time push is flagged by a clock check", flagged_at is not None)
    if flagged_at is None:
        return
    delay = flagged_at - GAP_BACK_S
    check(f"gap: flagged within {GAP_FLAG_S} s of the fix returning",
          delay <= GAP_FLAG_S, f"{delay} s after the fix returned")
    check("gap: the reported step is the one that was injected",
          offset is not None and 1.0e-6 < abs(offset) < 1.6e-6,
          f"gap_jump_s = {offset * 1e9:.0f} ns, injected 1220 ns + 17 ns/s")
    check("gap: the site is not trusted after the push", det.verdict != "trust",
          f"verdict={det.verdict}")

    # gap_jump answers for GAP_HOLD_S seconds after the comparison, which once made a
    # blind second look like a second with data: it lost its no_data reason and a green
    # site stayed green while nothing was being measured.
    blind = det.step(None, None, None, None)
    check("gap: a blind second inside the hold window still reports no data",
          blind["verdict"] != "trust" and "no_data" in blind["reasons"],
          f"verdict={blind['verdict']}, reasons={blind['reasons']}")


def check_texbat_track():
    """The real run the gap check exists for: TEXBAT ds3, 259 s of recording, 65 s without
    a fix (seconds 131-195), and the clock comes back 1.26 us from where the model said it
    would be, then drifts +18 ns/s against +0.1 ns/s before.

    Two things are checked, and both of them failed at some point today: that the step is
    called at all (the first sample after the outage is a -80 ms reconvergence epoch, which
    least squares cannot absorb), and that the clean stretch is still quiet."""
    if not os.path.exists(TEXBAT_TRACK):
        print(f"SKIP  real TEXBAT ds3 track ({TEXBAT_TRACK} not present)")
        return

    det = Detector(osc=TEXBAT_SETTINGS["osc"], sector="energy",
                   r_gnss=(TEXBAT_SETTINGS["sigma_ns"] * 1e-9) ** 2,
                   pos_jump_m=TEXBAT_SETTINGS["pos_jump_m"], q=TEXBAT_SETTINGS["q"])
    clean_bad, flagged_at, offset = 0, None, None
    for second, row, _ in load_track(TEXBAT_TRACK):
        r = det.step(row["time_error_s"], row["cn0_std"], row["pos_jump_m"], row["osnma_ok"])
        if second < TEXBAT_CLEAN_UNTIL:
            clean_bad += r["verdict"] != "trust"
        elif "gap_jump" in r["reasons"] and flagged_at is None:
            flagged_at, offset = second, r["gap_jump_s"]

    check("TEXBAT: nothing fires on the clean stretch", clean_bad == 0,
          f"{clean_bad} of {TEXBAT_CLEAN_UNTIL} seconds")
    check("TEXBAT: the time push through the 65 s outage is flagged",
          flagged_at is not None)
    if flagged_at is None:
        return
    check("TEXBAT: flagged within 15 s of the fix returning",
          flagged_at - TEXBAT_BACK_S <= 15, f"second {flagged_at}")
    # 1.26 us measured against the model, and C reports 1.22 us against a fit on the first
    # 60 s. Either way it is past the 1 us the energy sector is allowed.
    check("TEXBAT: the reported step is about 1.2 us and past the energy tolerance",
          offset is not None and 1.0e-6 < offset < 1.5e-6, f"gap_jump_s = {offset * 1e9:.0f} ns")


def check_gap_false_alarms():
    """Cuts outages out of clean recordings and counts gap_jump alarms: the clock really did
    keep running across the cut, so every alarm there is a false one. This is the only
    measured number behind CHECKS['gap_jump'], and the full sweep lives in
    gap_false_alarms.py - here one length is run as a regression."""
    length, trials, alarms = 20, 0, 0
    for path, until, kw in CLEAN:
        if not os.path.exists(path):
            continue
        rows = clean_rows(path, until)
        first, last = rows[0][0], rows[-1][0]
        for cut_at in range(first + 30, last - length - 12 + 1):
            got = one_trial(rows, cut_at, length, **kw)
            if got is None:
                continue
            trials += 1
            alarms += got[0]
    if not trials:
        print("SKIP  gap_jump false alarms (no clean real track present)")
        return
    check(f"gap_jump: no false alarm on an honest {length} s outage",
          alarms == 0, f"{alarms} of {trials} honest reacquisitions")


def check_fgi_track():
    """Replays the real FGI recording: no distrust while it is clean, distrust once the
    spoofed position takes over, and the gaps fed as seconds without measurements."""
    if not os.path.exists(FGI_TRACK):
        print(f"SKIP  real FGI track ({FGI_TRACK} not present)")
        return

    det = Detector(osc=FGI_SETTINGS["osc"], sector="energy",
                   r_gnss=(FGI_SETTINGS["sigma_ns"] * 1e-9) ** 2,
                   pos_jump_m=FGI_SETTINGS["pos_jump_m"], q=FGI_SETTINGS["q"])
    was_answering = False
    clean_bad, blind, attack, flagged, pos_fired, clock_fired = 0, 0, 0, 0, 0, 0
    gap_checked, gap_fired = 0, 0
    for second, row, is_blind in load_track(FGI_TRACK):
        blind += is_blind
        r = det.step(row["time_error_s"], row["cn0_std"], row["pos_jump_m"], row["osnma_ok"])
        answering = "gap_jump" in r["checks_used"]      # it answers for GAP_HOLD_S seconds
        gap_checked += answering and not was_answering
        gap_fired += "gap_jump" in r["reasons"]
        was_answering = answering
        if second < FGI_CLEAN_UNTIL:
            clean_bad += r["verdict"] != "trust"
        else:
            attack += 1
            flagged += r["verdict"] != "trust"
            pos_fired += "position_jump" in r["reasons"]
            clock_fired += bool({"cusum_alarm", "time_jump"} & set(r["reasons"]))

    check("FGI: gaps are replayed as seconds without measurements", blind == 25, f"{blind} s")

    # The other side of compare_across_gap: on a recording where the time was never touched
    # this receiver loses lock for 11 s, gets 7 seconds of fix, loses it for 13 more, and
    # the one comparison spans 43 s - coming back 261 ns, or 0.5 sigma, from the model.
    # A reacquisition on its own must not be read as a time attack; that was the original
    # bug, in the opposite direction.
    check("FGI: the clock is compared across the long gap", gap_checked == 1,
          f"{gap_checked} comparisons")
    check("FGI: an honest reacquisition does not raise a time jump", gap_fired == 0,
          f"{gap_fired} seconds")
    check("FGI: nothing fires while the recording is clean",
          clean_bad == 0, f"{clean_bad} of {FGI_CLEAN_UNTIL} seconds")
    check("FGI: the spoofed position is flagged for the whole attack",
          flagged == attack, f"{flagged} of {attack} seconds")
    check("FGI: the position check fires on every measured attack second",
          pos_fired == attack - blind, f"{pos_fired} of {attack - blind}")

    # The recording spoofs position only - the clock ramp is identical before and after.
    # Any time-check alarm here would be an artefact of the receiver reacquiring, which is
    # exactly what the gate and the gap reset exist to stop. This guards that fix.
    check("FGI: no time-check alarm on a recording where time was not touched",
          clock_fired == 0, f"{clock_fired} seconds")

    # Known gap, kept as a test so it fails loudly once the weights are calibrated on data:
    # one check out of four cannot reach distrust, so a position-only spoof stops at suspect.
    check("FGI: known gap - a position-only spoof does not reach distrust",
          det.verdict == "suspect", f"verdict={det.verdict}")


if __name__ == "__main__":
    check_detection()
    check_sensor_without_time()
    check_allan_chain()
    check_time_push_through_gap()
    check_texbat_track()
    check_gap_false_alarms()
    check_fgi_track()
    print()
    if failures:
        print(f"{len(failures)} check(s) failed: {', '.join(failures)}")
        sys.exit(1)
    print("all checks passed")
