"""Task 1 end-to-end: read the robotics clock log, get q1/q2, draw the Allan plot.
Run this when the robotics log arrives (or now on the test log).
"""
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from spoofmath import allan_deviation, fit_q1_q2


def analyze(path="clock_log.csv"):
    """Reads clock_log.csv, returns q1, q2 and saves allan.png.
    Called by: you, from the command line. Calls: spoofmath, matplotlib."""
    data = np.genfromtxt(path, delimiter=",", names=True)
    offset_s = data["offset_ns"] * 1e-9
    y = np.diff(offset_s)                       # frequency error per second
    taus = np.array([1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024])
    adev = allan_deviation(y, taus)
    q1, q2 = fit_q1_q2(taus, adev)

    model = np.sqrt(q1 / taus + q2 * taus / 3)
    plt.figure(figsize=(6, 4))
    plt.loglog(taus, adev, "o", label="measured")
    plt.loglog(taus, model, "-", label="fitted q1/tau + q2*tau/3")
    plt.xlabel("averaging time tau, s"); plt.ylabel("Allan deviation")
    plt.title("Clock stability (test clock)"); plt.legend(); plt.grid(alpha=.3, which="both")
    plt.tight_layout(); plt.savefig("allan.png", dpi=130)
    return q1, q2


if __name__ == "__main__":
    q1, q2 = analyze()
    print(f"q1 = {q1:.3e}, q2 = {q2:.3e}  -> put these into OSCILLATORS in spoofmath.py")
    print("saved allan.png")
