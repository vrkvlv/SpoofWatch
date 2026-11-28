"""Convert gnss-sdr outputs of an FGI-SpoofRepo run into gnss_track.csv for math/.

Called by: a person from the command line (data pipeline, role C).
Calls: h5py (pvt.mat), a small RINEX 3 parser (C/N0), numpy.

Usage:
    python3 fgi_to_track.py --pvt ~/spoof/run_full/pvt.mat \
        --rinex ~/spoof/run_full/GSDR332r02.26O --out gnss_track.csv
    Other datasets (e.g. TEXBAT, reference point not published):
        ... --ref-from-first 60      # reference = mean of the first 60 s (must be clean)
        ... --ref-lat 30.28 --ref-lon -97.73 --ref-h 150   # or a known point

Output columns (same as math/make_test_data.py):
    second        s, seconds since the first valid fix (1 row per second)
    time_error_s  s, receiver clock offset from gnss-sdr PVT (proxy, agree with A)
    cn0_std       dB-Hz, sample std (n-1) of C/N0 across tracked satellites; nan if < 4
    pos_jump_m    m, HORIZONTAL distance from the reference point (FGI by default)
    osnma_ok      nan = no OSNMA data (not 0: 0 means "signature failed")
"""
import argparse
import datetime as dt
import math

import h5py
import numpy as np

# True (reference) receiver position, from FGI-SpoofRepo metadata
REF_LAT_DEG = 60.18226
REF_LON_DEG = 24.82844
REF_H_M = 47.248

# WGS84 ellipsoid
WGS84_A = 6378137.0
WGS84_F = 1 / 298.257223563
WGS84_E2 = WGS84_F * (2 - WGS84_F)

MIN_SATS = 4            # fewer satellites -> no fix, no cn0_std (contract)
OSNMA_UNKNOWN = float("nan")  # no OSNMA data -> None in math/detector.py
SECONDS_PER_DAY = 86400

# RINEX 3 observation record layout
RINEX_SAT_W = 3         # "G05", "E24"
RINEX_FIELD_W = 16      # 14 chars value + LLI + signal strength flag
RINEX_VALUE_W = 14


def geodetic_to_ecef(lat_deg, lon_deg, h_m):
    """Called by: main. Calls: nothing. Returns ECEF X, Y, Z in metres (WGS84)."""
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    n = WGS84_A / math.sqrt(1 - WGS84_E2 * math.sin(lat) ** 2)
    x = (n + h_m) * math.cos(lat) * math.cos(lon)
    y = (n + h_m) * math.cos(lat) * math.sin(lon)
    z = (n * (1 - WGS84_E2) + h_m) * math.sin(lat)
    return x, y, z


def ecef_offset_to_enu(dx, dy, dz, lat_deg, lon_deg):
    """Called by: main. Calls: nothing. Rotates ECEF offsets (m) into East, North, Up (m)."""
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    east = -math.sin(lon) * dx + math.cos(lon) * dy
    north = (-math.sin(lat) * math.cos(lon) * dx
             - math.sin(lat) * math.sin(lon) * dy
             + math.cos(lat) * dz)
    up = (math.cos(lat) * math.cos(lon) * dx
          + math.cos(lat) * math.sin(lon) * dy
          + math.sin(lat) * dz)
    return east, north, up


def read_pvt(path):
    """Called by: main. Calls: h5py. Returns dict of 1-D arrays with valid fixes only."""
    with h5py.File(path, "r") as f:
        def col(name):
            return np.array(f[name]).ravel()
        pvt = {
            "tow_s": col("RX_time"),             # s, GPS time of week
            "x": col("pos_x"), "y": col("pos_y"), "z": col("pos_z"),   # m, ECEF
            "clk_s": col("user_clk_offset"),     # s
            "sats": col("valid_sats"),
            "lat": col("latitude"), "lon": col("longitude"),             # deg
        }
    ok = (pvt["sats"] >= MIN_SATS) & np.isfinite(pvt["x"]) & (pvt["x"] != 0)
    return {k: v[ok] for k, v in pvt.items()}


def first_epoch_per_second(tow_s):
    """Called by: main. Calls: numpy. Returns indices of the first epoch in each whole second."""
    _, idx = np.unique(np.floor(tow_s), return_index=True)
    return idx


def gps_tow_seconds(year, month, day, hour, minute, sec):
    """Called by: read_rinex_cn0. Calls: datetime. GPS time of week in s (Sunday = day 0)."""
    dow = (dt.date(year, month, day).weekday() + 1) % 7
    return dow * SECONDS_PER_DAY + hour * 3600 + minute * 60 + sec


def read_rinex_cn0(path):
    """Called by: main. Calls: gps_tow_seconds. Returns {whole TOW second: C/N0 std, dB-Hz}."""
    s_index = {}          # system letter -> position of the S (signal strength) field
    cn0_std = {}
    current_tow = None
    values = []

    def flush():
        if current_tow is not None and len(values) >= MIN_SATS:
            cn0_std[int(math.floor(current_tow))] = float(np.std(values, ddof=1))

    with open(path, "r") as f:
        for line in f:                                   # header
            if "SYS / # / OBS TYPES" in line:
                system = line[0]
                types = line[7:58].split()
                for i, t in enumerate(types):
                    if t.startswith("S"):
                        s_index[system] = i
            if "END OF HEADER" in line:
                break
        for line in f:                                   # body
            if line.startswith(">"):
                flush()
                p = line[1:].split()
                current_tow = gps_tow_seconds(int(p[0]), int(p[1]), int(p[2]),
                                              int(p[3]), int(p[4]), float(p[5]))
                values = []
                continue
            system = line[0]
            if system not in s_index:
                continue
            start = RINEX_SAT_W + RINEX_FIELD_W * s_index[system]
            field = line[start:start + RINEX_VALUE_W].strip()
            if field:
                values.append(float(field))
        flush()
    return cn0_std


def main():
    """Called by: command line. Calls: read_pvt, read_rinex_cn0, geodetic/ENU helpers."""
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--pvt", required=True, help="pvt.mat from gnss-sdr")
    ap.add_argument("--rinex", required=True, help="RINEX 3 observation file (*.26O)")
    ap.add_argument("--out", default="gnss_track.csv")
    ap.add_argument("--ref-lat", type=float, default=REF_LAT_DEG, help="deg, reference latitude")
    ap.add_argument("--ref-lon", type=float, default=REF_LON_DEG, help="deg, reference longitude")
    ap.add_argument("--ref-h", type=float, default=REF_H_M, help="m, reference ellipsoidal height")
    ap.add_argument("--ref-from-first", type=int, default=0, metavar="N",
                    help="s; if > 0, reference = mean position of the first N seconds (clean part)")
    args = ap.parse_args()

    pvt = read_pvt(args.pvt)
    idx = first_epoch_per_second(pvt["tow_s"])
    tow = pvt["tow_s"][idx]
    if args.ref_from_first > 0:
        first = idx[:args.ref_from_first]
        ref = (pvt["x"][first].mean(), pvt["y"][first].mean(), pvt["z"][first].mean())
        ref_lat, ref_lon = pvt["lat"][first].mean(), pvt["lon"][first].mean()
        print(f"reference = mean of first {len(first)} s: {ref_lat:.6f}, {ref_lon:.6f}")
    else:
        ref_lat, ref_lon = args.ref_lat, args.ref_lon
        ref = geodetic_to_ecef(ref_lat, ref_lon, args.ref_h)

    cn0 = read_rinex_cn0(args.rinex)

    rows = []
    t0 = math.floor(tow[0])
    for k, i in enumerate(idx):
        e, n, u = ecef_offset_to_enu(pvt["x"][i] - ref[0], pvt["y"][i] - ref[1],
                                     pvt["z"][i] - ref[2], ref_lat, ref_lon)
        sec = int(math.floor(tow[k]))
        rows.append((sec - t0,
                     pvt["clk_s"][i],
                     cn0.get(sec, float("nan")),
                     math.hypot(e, n),
                     OSNMA_UNKNOWN))

    data = np.array(rows, dtype=float)
    np.savetxt(args.out, data, fmt=["%d", "%.12e", "%.3f", "%.3f", "%.0f"], delimiter=",",
               header="second,time_error_s,cn0_std,pos_jump_m,osnma_ok", comments="")

    missing = int(np.isnan(data[:, 2]).sum())
    print(f"rows: {len(rows)}  (GPS TOW {tow[0]:.1f} .. {tow[-1]:.1f} s)")
    print(f"pos_jump_m: first {data[0, 3]:.1f}  max {data[:, 3].max():.1f}")
    print(f"time_error_s: {data[:, 1].min():.6f} .. {data[:, 1].max():.6f}")
    print(f"cn0_std: rows without RINEX match = {missing}")
    print(f"written: {args.out}")


if __name__ == "__main__":
    main()
