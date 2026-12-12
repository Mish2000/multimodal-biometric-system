"""H78: OpenCV SIFT's own steps for one keypoint, replayed in numpy so that the story can draw them: the octave image
the keypoint was found in, the orientation vote (calcOrientationHist and the peak rule of findScaleSpaceExtrema) and the
descriptor (calcSIFTDescriptor: the 4 x 4 x 8 histogram, its cap at 0.2 and its scaling to whole numbers), as OpenCV
4.13's sift.dispatch.cpp and sift.simd.hpp compute them, in float32 where OpenCV uses it. sift.py asserts the replica
against OpenCV's own angle and stored 128 values for the keypoints it draws.
"""

from __future__ import annotations

import math

import cv2
import numpy as np

# OpenCV SIFT's defaults (cv2.SIFT_create()), as its source uses them.
SIGMA, LAYERS, FIRST = 1.6, 3, -1
ORI_BINS, ORI_SIG, ORI_RADIUS, ORI_PEAK = 36, 1.5, 4.5, 0.8
D, N, DESCR_SCL, DESCR_MAG_THR, INT_DESCR_FCTR = 4, 8, 3.0, 0.2, 512.0
FLT_EPSILON = np.float32(np.finfo(np.float32).eps)
PX_PER_MM = 1000 / 25.4


def cvround(value: float) -> int:
    return int(np.rint(value))


def unpack(keypoint) -> tuple[int, int, float]:
    """The octave (from -1), the layer within it and the sub-layer offset OpenCV packs into KeyPoint.octave."""
    octave = keypoint.octave & 255
    layer = (keypoint.octave >> 8) & 255
    octave = octave if octave < 128 else (-128 | octave)
    xi = ((keypoint.octave >> 16) & 255) / 255.0 - 0.5
    return octave, layer, xi


def pyramid(pixels: np.ndarray, octaves: int) -> list[np.ndarray]:
    """buildGaussianPyramid from the image doubled first (FIRST = -1)."""
    gray = pixels.astype(np.float32)
    doubled = cv2.resize(gray, (gray.shape[1] * 2, gray.shape[0] * 2), interpolation=cv2.INTER_LINEAR)
    sig_diff = math.sqrt(max(SIGMA * SIGMA - 0.5 * 0.5 * 4, 0.01))
    base = cv2.GaussianBlur(doubled, (0, 0), sig_diff, sigmaY=sig_diff)
    k = 2.0 ** (1.0 / LAYERS)
    sig = [SIGMA] + [math.sqrt((k ** i * SIGMA) ** 2 - (k ** (i - 1) * SIGMA) ** 2) for i in range(1, LAYERS + 3)]
    levels: list[np.ndarray] = []
    for o in range(octaves):
        for i in range(LAYERS + 3):
            if o == 0 and i == 0:
                level = base
            elif i == 0:
                source = levels[(o - 1) * (LAYERS + 3) + LAYERS]
                level = cv2.resize(source, (source.shape[1] // 2, source.shape[0] // 2), interpolation=cv2.INTER_NEAREST)
            else:
                level = cv2.GaussianBlur(levels[o * (LAYERS + 3) + i - 1], (0, 0), sig[i], sigmaY=sig[i])
            levels.append(level)
    return levels


_P = [np.float32(v * 180.0 / math.pi) for v in (0.9997878412794807, -0.3258083974640975, 0.1555786518463281,
                                                -0.04432655554792128)]


def fast_atan2(y: np.ndarray, x: np.ndarray) -> np.ndarray:
    """cv::hal::fastAtan2 in degrees, in float32 as OpenCV computes it."""
    y = y.astype(np.float32)
    x = x.astype(np.float32)
    ax, ay = np.abs(x), np.abs(y)
    eps = np.float32(np.finfo(np.float64).eps)
    big = ax >= ay
    c = np.where(big, ay / (ax + eps), ax / (ay + eps)).astype(np.float32)
    c2 = c * c
    a = ((((_P[3] * c2 + _P[2]) * c2 + _P[1]) * c2 + _P[0]) * c).astype(np.float32)
    a = np.where(big, a, np.float32(90.0) - a)
    a = np.where(x < 0, np.float32(180.0) - a, a)
    a = np.where(y < 0, np.float32(360.0) - a, a)
    return a.astype(np.float32)


def orientation(img: np.ndarray, cx: int, cy: int, scl: float) -> dict:
    """calcOrientationHist and the peak rule, at an integer point of the octave image."""
    radius = cvround(ORI_RADIUS * scl)
    sigma = ORI_SIG * scl
    expf = np.float32(-1.0 / (2.0 * sigma * sigma))
    rows, cols = img.shape
    samples = []
    for i in range(-radius, radius + 1):
        y = cy + i
        if y <= 0 or y >= rows - 1:
            continue
        for j in range(-radius, radius + 1):
            x = cx + j
            if x <= 0 or x >= cols - 1:
                continue
            samples.append((i, j, img[y, x + 1] - img[y, x - 1], img[y - 1, x] - img[y + 1, x]))
    s = np.asarray(samples, np.float64)
    i, j = s[:, 0], s[:, 1]
    dx, dy = s[:, 2].astype(np.float32), s[:, 3].astype(np.float32)
    w = np.exp(((i * i + j * j) * expf).astype(np.float32)).astype(np.float32)
    ori = fast_atan2(dy, dx)
    mag = np.sqrt(dx * dx + dy * dy).astype(np.float32)
    bins = np.rint(np.float32(ORI_BINS / 360.0) * ori).astype(int) % ORI_BINS
    temp = np.zeros(ORI_BINS, np.float32)
    for b, v in zip(bins, (w * mag).astype(np.float32), strict=True):
        temp[b] += v
    t = np.concatenate([temp[-2:], temp, temp[:2]])
    hist = ((t[0:ORI_BINS] + t[4:ORI_BINS + 4]) * np.float32(1 / 16) + (t[1:ORI_BINS + 1] + t[3:ORI_BINS + 3])
            * np.float32(4 / 16) + t[2:ORI_BINS + 2] * np.float32(6 / 16)).astype(np.float32)
    peaks = []
    top = float(hist.max())
    for b in range(ORI_BINS):
        left, right = hist[b - 1], hist[(b + 1) % ORI_BINS]
        if hist[b] > left and hist[b] > right and hist[b] >= top * ORI_PEAK:
            at = b + 0.5 * (left - right) / (left - 2 * hist[b] + right)
            at = at + ORI_BINS if at < 0 else at - ORI_BINS if at >= ORI_BINS else at
            angle = 360.0 - (360.0 / ORI_BINS) * at
            peaks.append(0.0 if abs(angle - 360.0) < FLT_EPSILON else float(angle))
    return {"radius": radius, "sigma": sigma, "i": i.astype(int), "j": j.astype(int), "w": w, "ori": ori, "mag": mag,
            "bins": bins, "raw": temp, "hist": hist, "peaks": peaks}


def describe(img: np.ndarray, x: float, y: float, angle: float, scl: float) -> dict:
    """calcSIFTDescriptor: OpenCV's 4 x 4 x 8 histogram, its cap at 0.2 and its scaling to whole numbers."""
    ori = 360.0 - angle
    if abs(ori - 360.0) < FLT_EPSILON:
        ori = 0.0
    ori = np.float32(ori)
    pt = (cvround(x), cvround(y))
    cos_t = np.float32(math.cos(float(ori) * math.pi / 180.0))
    sin_t = np.float32(math.sin(float(ori) * math.pi / 180.0))
    bins_per_deg = np.float32(N / 360.0)
    exp_scale = np.float32(-1.0 / (D * D * 0.5))
    hist_width = np.float32(DESCR_SCL * scl)
    radius = cvround(float(hist_width) * 1.4142135623730951 * (D + 1) * 0.5)
    cos_t = np.float32(cos_t / hist_width)
    sin_t = np.float32(sin_t / hist_width)
    rows, cols = img.shape
    keep = []
    for i in range(-radius, radius + 1):
        for j in range(-radius, radius + 1):
            c_rot = np.float32(np.float32(j * cos_t) - np.float32(i * sin_t))
            r_rot = np.float32(np.float32(j * sin_t) + np.float32(i * cos_t))
            rbin = np.float32(r_rot + np.float32(D // 2) - np.float32(0.5))
            cbin = np.float32(c_rot + np.float32(D // 2) - np.float32(0.5))
            r, c = pt[1] + i, pt[0] + j
            if -1 < rbin < D and -1 < cbin < D and 0 < r < rows - 1 and 0 < c < cols - 1:
                dx = np.float32(img[r, c + 1] - img[r, c - 1])
                dy = np.float32(img[r - 1, c] - img[r + 1, c])
                keep.append((i, j, c_rot, r_rot, rbin, cbin, dx, dy, np.float32((c_rot * c_rot + r_rot * r_rot) * exp_scale)))
    s = np.asarray(keep, np.float32)
    i, j, c_rot, r_rot, rbin, cbin, dx, dy, wexp = s.T
    w = np.exp(wexp).astype(np.float32)
    oriv = fast_atan2(dy, dx)
    mag_raw = np.sqrt(dx * dx + dy * dy).astype(np.float32)
    hist = np.zeros(((D + 2) * (D + 2) * (N + 2),), np.float32)
    for k in range(len(s)):
        rb, cb = rbin[k], cbin[k]
        ob = np.float32((oriv[k] - ori) * bins_per_deg)
        mag = np.float32(mag_raw[k] * w[k])
        r0, c0, o0 = math.floor(rb), math.floor(cb), math.floor(ob)
        rb, cb, ob = np.float32(rb - r0), np.float32(cb - c0), np.float32(ob - o0)
        o0 = o0 + N if o0 < 0 else o0 - N if o0 >= N else o0
        v_r1 = np.float32(mag * rb)
        v_r0 = np.float32(mag - v_r1)
        v_rc11 = np.float32(v_r1 * cb)
        v_rc10 = np.float32(v_r1 - v_rc11)
        v_rc01 = np.float32(v_r0 * cb)
        v_rc00 = np.float32(v_r0 - v_rc01)
        v_rco111 = np.float32(v_rc11 * ob)
        v_rco110 = np.float32(v_rc11 - v_rco111)
        v_rco101 = np.float32(v_rc10 * ob)
        v_rco100 = np.float32(v_rc10 - v_rco101)
        v_rco011 = np.float32(v_rc01 * ob)
        v_rco010 = np.float32(v_rc01 - v_rco011)
        v_rco001 = np.float32(v_rc00 * ob)
        v_rco000 = np.float32(v_rc00 - v_rco001)
        idx = ((r0 + 1) * (D + 2) + c0 + 1) * (N + 2) + o0
        hist[idx] += v_rco000
        hist[idx + 1] += v_rco001
        hist[idx + (N + 2)] += v_rco010
        hist[idx + (N + 3)] += v_rco011
        hist[idx + (D + 2) * (N + 2)] += v_rco100
        hist[idx + (D + 2) * (N + 2) + 1] += v_rco101
        hist[idx + (D + 3) * (N + 2)] += v_rco110
        hist[idx + (D + 3) * (N + 2) + 1] += v_rco111
    raw = np.zeros(D * D * N, np.float32)
    for a in range(D):
        for b in range(D):
            idx = ((a + 1) * (D + 2) + (b + 1)) * (N + 2)
            hist[idx] += hist[idx + N]
            hist[idx + 1] += hist[idx + N + 1]
            raw[(a * D + b) * N:(a * D + b) * N + N] = hist[idx:idx + N]
    nrm2 = np.float32(0)
    for v in raw:
        nrm2 = np.float32(nrm2 + v * v)
    thr = np.float32(np.sqrt(nrm2) * np.float32(DESCR_MAG_THR))
    clipped = np.minimum(raw, thr).astype(np.float32)
    nrm2 = np.float32(0)
    for v in clipped:
        nrm2 = np.float32(nrm2 + v * v)
    factor = np.float32(np.float32(INT_DESCR_FCTR) / max(np.sqrt(nrm2), FLT_EPSILON))
    final = np.clip(np.rint(clipped * factor), 0, 255)
    return {"pt": pt, "radius": radius, "hist_width": float(hist_width), "c_rot": c_rot, "r_rot": r_rot, "w": w,
            "ori": oriv, "mag": mag_raw, "raw": raw, "threshold": float(thr), "clipped": clipped, "factor": float(factor),
            "final": final}


def dive(pixels: np.ndarray, keypoint, stored: np.ndarray) -> tuple[dict, np.ndarray]:
    """Replays OpenCV for one keypoint, asserts the replica against OpenCV's own angle and 128 stored values, and
    returns what the story draws, with the crop of the octave image the descriptor reads."""
    octave, layer, xi = unpack(keypoint)
    scale = 2.0 ** -octave
    levels = pyramid(pixels, octave - FIRST + 1)
    img = levels[(octave - FIRST) * (LAYERS + 3) + layer]
    ptf = (keypoint.pt[0] * scale, keypoint.pt[1] * scale)
    scl = keypoint.size * scale * 0.5
    best = None
    for dy in (0, -1, 1):
        for dx in (0, -1, 1):
            cx, cy = cvround(ptf[0]) + dx, cvround(ptf[1]) + dy
            o = orientation(img, cx, cy, scl)
            near = min((abs(((p - keypoint.angle) + 180) % 360 - 180) for p in o["peaks"]), default=999.0)
            if best is None or near < best[0]:
                best = (near, cx, cy, o)
    near, cx, cy, o = best
    assert near < 0.01, f"orientation replica: {near} degrees from OpenCV's angle"
    d = describe(img, ptf[0], ptf[1], keypoint.angle, scl)
    diff = np.abs(d["final"] - stored)
    assert diff.max() == 0, f"descriptor replica differs from OpenCV's by up to {diff.max()} in {(diff > 0).sum()} values"
    to_original = 2.0 ** octave
    half = 64
    px, py = d["pt"]
    crop = img[max(0, py - half):py + half + 1, max(0, px - half):px + half + 1]
    r3 = lambda v: round(float(v), 3)  # noqa: E731
    out = {
        "x": round(keypoint.pt[0], 3), "y": round(keypoint.pt[1], 3), "size": round(keypoint.size, 4),
        "angle": round(keypoint.angle, 4), "octave": octave, "layer": layer,
        "orientation": {
            "centre": [cx, cy], "radius": o["radius"],
            # i, j (octave pixels from the centre), weight, gradient direction (degrees), magnitude, bin
            "samples": [[int(a), int(b), round(float(w), 5), r3(t), r3(m), int(bn)]
                        for a, b, w, t, m, bn in zip(o["i"], o["j"], o["w"], o["ori"], o["mag"], o["bins"], strict=True)],
            "hist": [round(float(v), 4) for v in o["hist"]], "peaks": [round(p, 4) for p in o["peaks"]],
            "replica_error_deg": round(float(near), 6)},
        "descriptor": {
            "centre": list(d["pt"]), "hist_width": round(d["hist_width"], 4),
            "window_mm": round(4 * d["hist_width"] * to_original / PX_PER_MM, 4),
            # column and row in the spot's own frame (cells), weight, gradient direction, magnitude
            "samples": [[round(float(c), 4), round(float(r), 4), round(float(w), 5), r3(t), r3(m)]
                        for c, r, w, t, m in zip(d["c_rot"], d["r_rot"], d["w"], d["ori"], d["mag"], strict=True)],
            "raw": [round(float(v), 4) for v in d["raw"]], "threshold": round(d["threshold"], 4),
            "factor": round(d["factor"], 6), "final": [int(v) for v in d["final"]],
            "replica_differences": int((diff > 0).sum())},
        "crop": {"x0": int(max(0, px - half)), "y0": int(max(0, py - half)), "side": [int(crop.shape[1]), int(crop.shape[0])],
                 "to_original": to_original},
    }
    return out, crop
