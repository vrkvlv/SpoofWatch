"""Makes test data so you can work before the robotics log and FGI data arrive.
Produces two CSV files:
  clock_log.csv    - imitates the robotics ESP log (one row per second)
  gnss_track.csv   - imitates processed FGI measurements (clean part, then an attack)
Replace both with real data when it arrives; the columns stay the same.
"""
import numpy as np

rng = np.random.default_rng(42)

Q1, Q2 = 1e-22, 3e-25       # true clock noise we secretly use to build the log (ocxo-like)


def make_clock_log(seconds=3 * 3600, path="clock_log.csv"):
    """Writes clock_log.csv: second, offset_ns.
    offset_ns = how far the clock has drifted from GNSS time, measured each second
    by a time-interval counter against the PPS pulse (this is how real Allan data is taken).
    Called by: __main__. Calls: numpy, file write."""
    x, y = 0.0, 2e-9         # x = accumulated time error (s), y = frequency error (relative)
    rows = []
    for s in range(seconds):
        y += rng.normal(0, np.sqrt(Q2))              # frequency slowly walks (q2)
        x += y + rng.normal(0, np.sqrt(Q1))          # time error accumulates, with jitter (q1)
        rows.append((s, x * 1e9))                    # store in nanoseconds
    np.savetxt(path, rows, fmt=["%d", "%.4f"], delimiter=",",
               header="second,offset_ns", comments="")
    print(f"wrote {path}: {seconds} rows")


def make_gnss_track(clean=1800, attack=1800, pull_ns=3.0, path="gnss_track.csv"):
    """Writes gnss_track.csv: second, time_error_s, cn0_std, pos_jump_m, osnma_ok.
    Clean part first, then a slow time-pull spoofing attack.
    Called by: __main__. Calls: numpy, file write."""
    total = clean + attack
    x, y = 0.0, 2e-9
    rows = []
    for s in range(total):
        y += rng.normal(0, np.sqrt(Q2))
        x += y + rng.normal(0, np.sqrt(Q1))
        meas = x + rng.normal(0, 20e-9)              # GNSS time error measurement (+20 ns noise)
        cn0_std, pos_jump, osnma_ok = 3.5, 0.4, 1    # healthy signal values
        if s >= clean:                               # attack is running
            meas += (s - clean) * pull_ns * 1e-9     # time pulled a few ns per second
            cn0_std = 0.4                            # signals become suspiciously uniform
            osnma_ok = 0                             # Galileo signature fails
        rows.append((s, meas, cn0_std, pos_jump, osnma_ok))
    np.savetxt(path, rows, fmt=["%d", "%.12e", "%.3f", "%.3f", "%d"],
               delimiter=",", header="second,time_error_s,cn0_std,pos_jump_m,osnma_ok",
               comments="")
    print(f"wrote {path}: {total} rows (attack starts at second {clean})")


if __name__ == "__main__":
    make_clock_log()
    make_gnss_track()
