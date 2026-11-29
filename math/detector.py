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
Z_GATE = 6.0        # a single measurement further than this from the prediction is rejected
GATE_GIVE_UP = 5    # after this many rejected in a row, the clock really did move: restart
RELEASE_S = 60      # calm seconds needed to leave distrust (stops the verdict flapping)
INIT_S = 10         # time measurements fitted with a straight line to start the clock state
INIT_SPIKE_S = 1e-3  # a start-up sample this far from the window median is a reconvergence
                     # spike, not the clock: dropped before the line is fitted
INIT_MIN = 6         # fewer than this left after dropping spikes: keep collecting
GAP_RESET_S = 10    # blind seconds after which the clock state is no longer believed
GAP_Z = 6.0         # reacquired clock further than this from the pre-gap prediction: jump
GAP_HOLD_S = 60     # seconds the reacquisition check keeps reporting its result
GAP_FREQ_TRIGGERS = False
"""Whether a frequency residual on its own may raise gap_jump.

It looked like the better half of the check: a receiver re-solving its clock bias moves the
phase and leaves the frequency alone, so a frequency that changed across an outage has no
innocent explanation. Measured, it is the worse half. gap_false_alarms.py cuts outages out
of clean recordings and counts the alarms: the phase residual gives 0 in 230 honest
reacquisitions, the frequency residual gives 2, both on the TEXBAT host clock, differing by
4.6 ns/s against a sigma of 0.69 ns/s.

The reason is the model, not the data. replay.py --calibrate fits q2 = 0 on that receiver
(the Allan fit returns a negative number and it is clamped), and q2 = 0 asserts that the
clock's frequency never wanders at all - so the filter's frequency variance keeps shrinking
and any real wander reads as many sigmas. The frequency residual is only as good as q2, and
on these recordings q2 is not resolved.

So it is computed and reported, but does not fire. It costs nothing in detection: on the
real TEXBAT ds3 time push the phase residual is +9.2 sigma on its own. Set to True once a
recording lets us fit q2 honestly - the check it enables is the one a receiver quirk cannot
fake."""
CUSUM_H = 12.0      # operating point from experiments.py 5.2: 0.26 +/- 0.15 false alarms per
                    # day. The old default of 8 gave about 10 a day, so the number on the
                    # slide described a detector we were not running.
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

    def __init__(self, osc="ocxo", sector="energy", cusum_h=CUSUM_H,
                 r_gnss=R_GNSS, pos_jump_m=POS_JUMP_M, cn0_uniform_db=CN0_UNIFORM_DB,
                 q=None):
        """The three thresholds are per receiver, not universal. Measured on the FGI
        TG_SFMC run: time noise 54 ns (not 20), clean position scatter up to 11.5 m while
        the spoofed position sits at 60-108 m. Defaults suit a good timing receiver;
        for a given recording set them from its own clean stretch."""
        self.r_gnss = r_gnss
        self.pos_jump_m = pos_jump_m
        self.cn0_uniform_db = cn0_uniform_db
        self.osc = osc        # N95 is only as good as this assumption: 225 min for an
        self.F, self.Q = clock_model(osc, q=q)   # OCXO against 10 min for a plain TCXO
        self.x = np.array([0.0, 0.0])
        self.P = np.diag([1e-12, 1e-16])
        self.s_up = self.s_down = 0.0
        self.cusum_h = cusum_h
        self.tol = TOLERANCE[sector]
        self.P_before = self.P.copy()      # clock state from before any suspicion (for honest N95)
        self.time_fixes = 0                # calm seconds of trusted GNSS time seen so far
        self.started = False               # has the clock state been initialised from data
        self.init_fixes = []               # first time measurements, fitted to start the filter
        self.gated = 0                     # measurements rejected in a row as outliers
        self.blind = 0                     # seconds in a row with no time measurement
        self.verdict = "trust"             # the held verdict, with hysteresis
        self.calm_streak = 0               # consecutive calm seconds while holding a verdict
        self.held_n95 = None               # N95 as computed when distrust began
        self.gap_pred = None               # clock predicted across a gap, awaiting comparison
        self.gap_s = 0                     # length of that gap, s
        self.gap_fired = None              # result of the reacquisition check: True/False/None
        self.gap_offset = None             # time step found across the gap, s
        self.gap_hold = 0                  # seconds left of reporting that result

    def start_clock(self, time_error):
        """Starts the clock state from a straight line fitted to the first INIT_S
        measurements. A real receiver reports a clock bias of milliseconds, not of
        nanoseconds (gnss-sdr gives the raw user_clk_offset), so starting the filter at
        zero makes the first second look like a 20000-sigma surprise, which saturates
        CUSUM and stops N95 from ever being reported.

        An earlier version used only the first two samples. On the FGI run the very first
        interval is -1.3 us against -1.5 us for every one after it, so the frequency
        started 7 sigma out and the first seven seconds read as an attack. Ten points make
        that one odd sample harmless.

        Ten points averaged are not enough on their own, though: a receiver reacquiring
        emits a single epoch tens of milliseconds out, and the TEXBAT ds3 259 s run has
        exactly that as the FIRST sample after its 65 s outage (-80 ms at second 196).
        Least squares does not survive an outlier six orders of magnitude past the noise -
        it put the fitted clock 11 ms away from the truth and inflated the residual
        variance so far that compare_across_gap could not call a 1.2 us step. So samples
        further than INIT_SPIKE_S from the median of the window are dropped first, the way
        replay.calibrate already does it, and the line is fitted to the rest at their own
        epochs.

        Called by: step, until INIT_S measurements are in. Calls: numpy."""
        self.init_fixes.append(time_error)
        if len(self.init_fixes) < INIT_S:
            return

        t_all = np.arange(len(self.init_fixes), dtype=float)
        y_all = np.array(self.init_fixes)
        keep = np.abs(y_all - np.median(y_all)) < INIT_SPIKE_S
        if keep.sum() < INIT_MIN:
            # Too few sane samples to start from. Keep collecting instead of fitting
            # something that would have to be unlearnt; a new gap clears the window anyway.
            return
        t, y = t_all[keep], y_all[keep]
        slope, intercept = np.polyfit(t, y, 1)
        # the clock state belongs to this second, which is the last sample collected
        self.x = np.array([intercept + slope * t_all[-1], slope])

        # scatter around the fitted line, floored at the measurement noise
        residual_var = max(float(np.var(y - (intercept + slope * t), ddof=2)), self.r_gnss)
        # Variance of the slope of a least-squares line, residual_var / sum((t - mean)^2).
        # Written out rather than as 12/(n(n^2-1)) because dropped spikes leave the kept
        # samples unevenly spaced. The frequency noise of the clock over the window is
        # Q[1, 1]; the earlier version added Q[0, 0] here, which is a phase variance and on
        # a receiver with a fitted q1 is ~1e-16, i.e. a starting frequency uncertainty of
        # 15 ns/s. That made the clock state so vague that a 1.2 us step across a gap sat
        # inside 1.3 sigma of the prediction and no comparison could ever flag it.
        var_slope = residual_var / float(np.sum((t - t.mean()) ** 2)) + self.Q[1, 1]
        self.P = np.diag([residual_var, var_slope])
        self.P_before = self.P.copy()
        self.started = True
        if self.gap_pred is not None:
            self.compare_across_gap()

    def compare_across_gap(self):
        """Compares the clock measured after a loss of lock with what the clock model
        predicted through it. This is the only check that sees a time attack which happens
        while the receiver has no fix.

        Why it is needed: after GAP_RESET_S blind seconds step() stops believing the old
        clock state and measures it again, because a receiver re-solves its clock bias on
        reacquisition and predicting straight through a gap made honest reacquisitions read
        as attacks. The cost of that was silence in the opposite case. On the TEXBAT ds3
        259 s run the receiver loses lock for 65 s (seconds 131-195) and comes back 1.22 us
        away from the pre-gap model, then drifts a further +17 ns/s against -0.1 ns/s
        before - past the 1 us energy tolerance, with time_jump and cusum_alarm both quiet,
        because each of them only looks one second back and the new state had already
        absorbed the shift.

        What the model can explain over a 65 s gap is ~0.1 us (q1 = 2.3e-16 fitted on that
        receiver); the deterministic part is 65 s x -0.1 ns/s = -7 ns. So the comparison is
        a z-score, not a fixed threshold: the longer the outage, the larger a step has to be
        before we call it one.

        Two residuals are computed, but only the phase one fires - see GAP_FREQ_TRIGGERS,
        which has the measured reason. The frequency residual is reported because it says
        what kind of attack this is: on TEXBAT ds3 the drift goes from -0.1 to +18 ns/s,
        i.e. the spoofer keeps pulling after the step.

        The kept prediction is only ever taken from a clock state that was started and
        believed - the stash in step() is guarded by self.started - so a receiver that
        drops out again before it has given us INIT_S clean seconds does not overwrite it
        with a state fitted on who knows what. That is what the FGI run does: 11 blind
        seconds, 7 with a fix, 13 blind again, and the one comparison spans all 43 s.

        Returns the two z-scores, or None if no comparison was made (the caller is
        start_clock, which ignores them; replay and experiments print them).
        Called by: start_clock, once the post-gap clock state is fitted.
        Calls: numpy."""
        x_pred, P_pred = self.gap_pred
        self.gap_pred = None
        if 1.96 * np.sqrt(P_pred[0, 0]) >= self.tol:
            # The prediction is already vaguer than the tolerance we are protecting - this
            # is N95 expiring. Past that point the clock model cannot tell a 1 us step from
            # its own uncertainty, and saying nothing is the honest answer.
            return

        d_time = float(self.x[0] - x_pred[0])
        d_freq = float(self.x[1] - x_pred[1])
        z_time = d_time / np.sqrt(P_pred[0, 0] + self.P[0, 0])
        z_freq = d_freq / np.sqrt(P_pred[1, 1] + self.P[1, 1])

        self.gap_fired = bool(abs(z_time) > GAP_Z
                              or (GAP_FREQ_TRIGGERS and abs(z_freq) > GAP_Z))
        self.gap_offset = d_time
        self.gap_hold = GAP_HOLD_S
        return z_time, z_freq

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

        if self.gap_pred is not None:
            # The clock we stopped believing keeps being propagated beside the live filter,
            # one second per step whether or not this second had a measurement, so it stays
            # aligned with the epoch the post-gap line fit will land on.
            self.gap_pred = kalman_predict(*self.gap_pred, self.F, self.Q)
            self.gap_s += 1          # how far the kept prediction has been carried, s
        if self.gap_hold:
            self.gap_hold -= 1
            if not self.gap_hold:
                self.gap_fired, self.gap_offset = None, None

        if time_error is None:
            self.x, self.P = kalman_predict(self.x, self.P, self.F, self.Q)
            self.blind += 1
            # start_clock fits a line assuming one second between samples, so the samples
            # it collects have to be consecutive. A gap during start-up would otherwise be
            # fitted as if it were not there, and the resulting slope is wrong by enough to
            # make the next twenty seconds look like an attack.
            self.init_fixes = []
            z = None
            cusum_alarm = None                         # CUSUM feeds on clock surprises
        elif not self.started or self.blind >= GAP_RESET_S:
            # A receiver that lost lock re-solves its clock bias on reacquisition, and the
            # new solution does not have to continue the old ramp. The FGI run loses lock
            # for 12 and 14 seconds; predicting straight through those gaps made the
            # returning measurements look like a time attack for tens of seconds, which is
            # the whole reason the clock check appeared to fire on a recording where the
            # time was never touched. After a long blind stretch we admit we no longer know
            # the clock and measure it again.
            if self.blind >= GAP_RESET_S and self.started:
                # Keep what the old state predicts for this second before dropping it:
                # compare_across_gap is the only thing that will ever see a step that
                # happened while the receiver was blind.
                self.gap_pred = kalman_predict(self.x, self.P, self.F, self.Q)
                self.gap_s = self.blind + 1    # from the last trusted fix to this second
                self.started, self.init_fixes, self.time_fixes = False, [], 0
                self.s_up = self.s_down = 0.0
            self.blind = 0
            self.start_clock(time_error)               # first INIT_S fixes set the clock state
            z = None
            cusum_alarm = None
        else:
            x_try, P_try, z = kalman_step(self.x, self.P, time_error,
                                          self.F, self.Q, self.r_gnss)
            if abs(z) > Z_GATE and self.gated < GATE_GIVE_UP:
                # One epoch far from the prediction is almost always the receiver
                # reconverging, not the clock moving: the FGI run has a single 80 ms spike
                # while it recovers from a loss of lock. Absorbing it corrupts the state for
                # hundreds of seconds, and every one of those seconds then reads as a time
                # attack. Reject the sample, keep the prediction, and say so.
                self.gated += 1
                self.x, self.P = kalman_predict(self.x, self.P, self.F, self.Q)
            else:
                # Either the sample is sane, or it has been far off GATE_GIVE_UP times in a
                # row - then the clock really did move and refusing to follow it is worse.
                self.x, self.P = x_try, P_try
                self.gated = 0
            self.blind = 0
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
            "time_jump":     None if time_error is None else self.gated > 0,
            "osnma_fail":    None if osnma_ok is None else osnma_ok == 0,
            "cn0_uniform":   None if cn0_std is None else cn0_std < self.cn0_uniform_db,
            "position_jump": None if pos_jump is None else pos_jump > self.pos_jump_m,
            "cusum_alarm":   cusum_alarm,
            "gap_jump":      self.gap_fired,
        }
        checks_used = [k for k, v in fired.items() if v is not None]
        p = attack_probability(fired)
        reasons = [k for k, v in fired.items() if v]

        # gap_jump describes the clock as it came back from the last outage, not this
        # second, and it keeps answering for GAP_HOLD_S seconds. So it does not count
        # towards "did this second measure anything": without this, a blind second inside
        # that minute had a check with data, lost its no_data reason, and a site that was
        # green stayed green with nothing being measured at all.
        measured_now = [k for k in checks_used if k != "gap_jump"]
        if not measured_now:       # nothing measurable this second: never show green
            raw, reasons = "suspect", reasons + ["no_data"]
        else:
            raw = ("trust" if p < P_SUSPECT else
                   "suspect" if p < P_DISTRUST else "distrust")

        # Hysteresis. Without it the verdict flaps every second (CUSUM resets after firing,
        # so the next second often reads clean) and the substation mock-up restarts its N95
        # countdown on every new distrust. Once distrusted, stay distrusted until the site
        # has been calm for a full minute.
        if raw == "distrust":
            if self.verdict != "distrust" and self.time_fixes >= WARMUP_S:
                secs = holdover_n95(self.P_before.copy(), self.F, self.Q, self.tol)
                self.held_n95 = round(secs / 60, 1)     # computed once, when distrust begins
            self.verdict, self.calm_streak = "distrust", 0
        elif raw == "trust":
            self.calm_streak += 1
            if self.calm_streak >= RELEASE_S or self.verdict == "trust":
                self.verdict, self.held_n95 = "trust", None
        else:                                            # suspect, or no data at all
            self.calm_streak = 0
            if self.verdict != "distrust":
                self.verdict = "suspect"

        return {"z": None if z is None else round(float(z), 2),
                "p_attack": round(float(p), 4),
                "verdict": self.verdict, "reasons": reasons,
                "holdover_min": self.held_n95, "checks_used": checks_used,
                "gap_jump_s": None if self.gap_offset is None else round(self.gap_offset, 12),
                "osc": self.osc}


def siem_alert(site, result):
    """Builds the JSON line the server sends to the SIEM (Wazuh).
    Called by: the server when verdict != trust. Calls: nothing."""
    return {"site": site, "verdict": result["verdict"], "p_attack": result["p_attack"],
            "reasons": result["reasons"], "holdover_min": result["holdover_min"],
            "checks_used": result["checks_used"], "gap_jump_s": result["gap_jump_s"],
            "osc": result["osc"]}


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
