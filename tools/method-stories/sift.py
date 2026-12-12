"""H78: the data file of the story of OpenCV SIFT and SIFT + geometry, computed with the system's engine code and the
pinned research on synthetic prints only, for the client (client/src/renderer/src/stories/sift/data/).

    python -I tools/method-stories/sift.py --set SET_DIR --example EXAMPLE_JSON [--sample]

Run in the research project environment. SET_DIR holds a synthetic set (PNG images with their JSON descriptions, from
the local generator); EXAMPLE_JSON names the reference, the probe and the other finger, chosen by a rule fixed before
any method's result. With --sample the example's percentiles are computed on the set's reference sample: every pair
of one finger across sittings (3 x 3 per finger) and every second-sitting placement 1 against another finger's
first-sitting placement 1, accepted above the server's thresholds.

Every comparison is replayed with the steps the story draws and asserted equal to the engine's own result, so the
story ends on the score the system gives the same pair. Display images are reduced from the native 1000 x 1000 ones;
nothing is computed on them.
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import math
import subprocess
import sys
import tomllib
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "engines"), str(ROOT / "methods"), str(Path(__file__).resolve().parent)]
OUT = ROOT / "client" / "src" / "renderer" / "src" / "stories" / "sift" / "data"
DISPLAY = 640
SCHEMA = 2
TRIAL_SEED = 20261212  # the trial poses drawn: pairs of mutual matches with this seed, in order (fixed with the storyboard)
TRIALS = 12
THRESHOLDS = {  # the server's values and origins (migrations biometric_0002 and biometric_0009); accepted above them
    "opencv-sift": {"value": 57, "provisional": False, "origin": "SD302 plain vs plain, FAR 0.1 % (RxJ)"},
    "sift-geometry": {"value": 10, "provisional": False,
                      "origin": "the highest H70 different-finger score; SD302 development FAR 0 % (RxJ), 0.015 % (QxJ)"},
}
# Published aggregates the closing scene draws (not samples): H71 in docs/decisions.md, one person's HiScan PRO captures.
AGGREGATES = {
    "source": "H71 (docs/decisions.md): HiScan PRO captures of one person (H70), pairs whose finger is certain",
    "same": {"opencv-sift": {"accepted": 12, "of": 180}, "sift-geometry": {"accepted": 149, "of": 180}},
    "different": {"opencv-sift": {"accepted": 2, "of": 2997}, "sift-geometry": {"accepted": 0, "of": 2997}},
}
# The blurs of the detection scene: one image at the middle of each octave's scales, at a side that keeps its detail.
BLUR_SIDES = [640, 640, 320, 320, 160, 160, 160, 160]
CROP = 360  # native pixels around the described spot, for the deepest views of the dive


def link():
    import research_link
    found = research_link.load()
    research_link.verify(found)
    import fpl3
    research_link.verify_package(found, fpl3.__file__)
    return found


def centroid(pixels: np.ndarray) -> tuple[float, float]:
    """The print area's centre: the mean of its 16 px blocks with ridge texture."""
    h, w = pixels.shape
    blocks = pixels[:h // 16 * 16, :w // 16 * 16].astype(np.float32).reshape(h // 16, 16, w // 16, 16).std(axis=(1, 3))
    ys, xs = np.nonzero(blocks > 12.0)
    return float((xs.mean() + 0.5) * 16), float((ys.mean() + 0.5) * 16)


class Observe:
    """The research comparison unchanged; only what it passes to findHomography and gets back is kept."""

    def __init__(self, opencv):
        self.opencv, self.source, self.destination, self.mask, self.transform = opencv, None, None, None, None

    def __getattr__(self, name):
        return getattr(self.opencv, name)

    def findHomography(self, source, destination, *args, **kwargs):
        transform, mask = self.opencv.findHomography(source, destination, *args, **kwargs)
        self.source, self.destination = source.reshape(-1, 2), destination.reshape(-1, 2)
        self.mask = mask.reshape(-1).astype(bool) if mask is not None else np.zeros(len(self.source), bool)
        self.transform = transform
        return transform, mask


def r2(values) -> list:
    return np.round(np.asarray(values, np.float64), 2).tolist()


def plain(research, seed, probe, reference) -> dict:
    """OpenCV SIFT (the research's compare), replayed: the ratio test at 0.7 and the homography RANSAC found at 5 px."""
    (points_a, desc_a), (points_b, desc_b) = probe, reference
    observe = Observe(cv2)
    original = research.cv2
    try:
        research.cv2 = observe
        result = research.compare(probe, reference, seed)
    finally:
        research.cv2 = original
    cv2.setRNGSeed(seed)
    matcher = cv2.FlannBasedMatcher(dict(algorithm=research.FLANN_INDEX_KDTREE, trees=research.FLANN_TREES),
                                    dict(checks=research.FLANN_CHECKS))
    good = [(m.queryIdx, m.trainIdx) for m, n in matcher.knnMatch(desc_a, desc_b, k=2) if m.distance < research.RATIO * n.distance]
    assert len(good) == result["good"], "OpenCV SIFT: the replayed ratio test disagrees with the research's compare"
    rows = np.array([(*points_a[q], *points_b[t]) for q, t in good], np.float64).reshape(-1, 4)
    out = {"pairs": r2(rows), "counted": [False] * len(rows), "score": int(result["score"] or 0), "homography": None}
    if observe.source is not None:
        assert np.allclose(rows[:, :2], observe.source) and np.allclose(rows[:, 2:], observe.destination)
        assert int(observe.mask.sum()) == out["score"], "OpenCV SIFT: the observed inliers disagree"
        out["counted"] = observe.mask.tolist()
        h = observe.transform
        if h is not None:
            moved = cv2.perspectiveTransform(rows[:, :2].reshape(-1, 1, 2), h).reshape(-1, 2)
            out["homography"] = np.round(h / h[2, 2], 10).tolist()
            out["residual"] = r2(np.hypot(*(moved - rows[:, 2:]).T))
            out["determinant"] = round(float(np.linalg.det(h[:2, :2] / h[2, 2])), 6)
            corners = np.float64([[0, 0], [1000, 0], [1000, 1000], [0, 1000]]).reshape(-1, 1, 2)
            out["corners"] = r2(cv2.perspectiveTransform(corners, h).reshape(-1, 2))
    groups: dict[tuple[int, int], list[int]] = {}
    for n, row in enumerate(rows):
        groups.setdefault((int(round(row[2])), int(round(row[3]))), []).append(n)
    out["shared"] = [members for members in groups.values() if len(members) > 1]
    return out


def geometry(engine, probe, reference) -> dict:
    """SIFT + geometry (the engine's compare_geometry), replayed with the steps it does not return: the look-alikes at
    0.8, the return check, each place used once, the similarity RANSAC found at 20 px, every pair's distance from its
    partner under it, and trial poses drawn as RANSAC draws them."""
    (points_a, desc_a), (points_b, desc_b) = probe, reference
    product, _ = engine.compare_geometry(probe, reference)
    a = np.ascontiguousarray(desc_a, np.float32)
    b = np.ascontiguousarray(desc_b, np.float32)
    cv2.setRNGSeed(engine.GEOMETRY_SEED)
    matcher = cv2.FlannBasedMatcher(dict(algorithm=1, trees=5), dict(checks=50))
    knn = matcher.knnMatch(a, b, k=2)
    backward = {p[0].queryIdx: p[0].trainIdx for p in matcher.knnMatch(b, a, k=1) if p}
    forward = [p for p in knn if len(p) == 2 and p[0].distance < engine.GEOMETRY_RATIO * p[1].distance]
    rows, fates, used_a, used_b, index = [], [], set(), set(), []
    for m, _ in sorted(forward, key=lambda p: p[0].distance):
        line = [*points_a[m.queryIdx], *points_b[m.trainIdx]]
        if backward.get(m.trainIdx) != m.queryIdx:
            fates.append(line + [1])  # one-sided: the stored spot's own look-alike is another spot
            continue
        key_a = tuple(np.round(points_a[m.queryIdx]).astype(int))
        key_b = tuple(np.round(points_b[m.trainIdx]).astype(int))
        if key_a in used_a or key_b in used_b:
            fates.append(line + [2])  # a place already taken by a more distinctive pair
            continue
        used_a.add(key_a)
        used_b.add(key_b)
        rows.append(line)
        index.append((m.queryIdx, m.trainIdx))
        fates.append(line + [0])  # mutual
    rows = np.asarray(rows, np.float32).reshape(-1, 4)
    assert np.array_equal(rows, engine.mutual_matches(probe, reference)), "mutual matches differ from the engine's"
    out = {"forward": [r2(f[:4]) + [f[4]] for f in fates], "mutual": r2(rows), "kept": [False] * len(rows),
           "score": int(product["score"]), "rotation": product["rotation"], "scale": product["scale"], "model": None,
           "plausible": False, "inliers": 0, "_index": index}
    if len(rows) < 3:
        return out
    cv2.setRNGSeed(engine.GEOMETRY_SEED)
    model, mask = cv2.estimateAffinePartial2D(np.ascontiguousarray(rows[:, :2]), np.ascontiguousarray(rows[:, 2:]),
                                              method=cv2.RANSAC, ransacReprojThreshold=engine.GEOMETRY_DISTANCE,
                                              maxIters=engine.GEOMETRY_ITERATIONS, confidence=engine.GEOMETRY_CONFIDENCE)
    if model is not None:
        kept = mask.reshape(-1).astype(bool)
        scale = float(np.hypot(model[0, 0], model[1, 0]))
        plausible = engine.GEOMETRY_SCALES[0] <= scale <= engine.GEOMETRY_SCALES[1]
        assert (int(kept.sum()) if plausible else 0) == product["score"], "SIFT + geometry: the replay disagrees"
        moved = rows[:, :2].astype(np.float64) @ model[:, :2].T + model[:, 2]
        out.update({"model": np.round(model, 10).tolist(), "kept": kept.tolist(), "plausible": plausible,
                    "inliers": int(kept.sum()), "residual": r2(np.hypot(*(moved - rows[:, 2:]).T))})
    rng = np.random.default_rng(TRIAL_SEED)
    trials = []
    while len(trials) < TRIALS:
        i, j = (int(v) for v in rng.choice(len(rows), size=2, replace=False))
        p, q = rows[[i, j], :2].astype(np.float64), rows[[i, j], 2:].astype(np.float64)
        if np.allclose(p[0], p[1]):
            continue
        z1, z2, w1, w2 = complex(*p[0]), complex(*p[1]), complex(*q[0]), complex(*q[1])
        ca = (w1 - w2) / (z1 - z2)
        cb = w1 - ca * z1
        moved = rows[:, 0] * ca.real - rows[:, 1] * ca.imag + cb.real, rows[:, 0] * ca.imag + rows[:, 1] * ca.real + cb.imag
        agree = int((np.hypot(moved[0] - rows[:, 2], moved[1] - rows[:, 3]) <= engine.GEOMETRY_DISTANCE).sum())
        trials.append({"pairs": [i, j], "scale": round(abs(ca), 6), "rotation": round(math.degrees(math.atan2(ca.imag, ca.real)), 4),
                       "shift": [round(cb.real, 3), round(cb.imag, 3)], "agree": agree})
    out["trials"] = trials
    return out


def blur_series(pixels: np.ndarray) -> list[dict]:
    """The print blurred at the middle of each octave's scales (sigma in native pixels): the detection scene's sweep.
    A keypoint found in octave o has a size from 2 sigma0 2^o to twice that."""
    from sift_replica import SIGMA
    out = []
    for n, octave in enumerate(range(-1, 7)):
        sigma = SIGMA * 2.0 ** (octave + 0.5)
        blurred = cv2.GaussianBlur(pixels.astype(np.float32), (0, 0), sigma, sigmaY=sigma)
        side = BLUR_SIDES[n]
        small = cv2.resize(blurred, (side, side), interpolation=cv2.INTER_AREA)
        name = f"blur{n}.png"
        cv2.imwrite(str(OUT / name), np.clip(np.rint(small), 0, 255).astype(np.uint8))
        out.append({"octave": octave, "sigma": round(sigma, 3), "file": name, "side": side})
    return out


def warp(pixels: np.ndarray, h: list | None, name: str) -> str | None:
    """A print carried by one of OpenCV SIFT's homographies into the stored print's frame, at display size, white
    outside (cv2.warpPerspective with the engine's own matrix)."""
    if h is None:
        return None
    k = DISPLAY / 1000.0
    scale = np.diag([k, k, 1.0])
    hd = scale @ np.array(h) @ np.linalg.inv(scale)
    small = cv2.resize(pixels, (DISPLAY, DISPLAY), interpolation=cv2.INTER_AREA)
    alpha = cv2.warpPerspective(255 - small, hd, (DISPLAY, DISPLAY), flags=cv2.INTER_LINEAR, borderValue=0)
    cv2.imwrite(str(OUT / name), (255 - alpha).astype(np.uint8))
    return name


def nearest_two(descriptors_a, descriptors_b, seed: int, index: dict, search: dict) -> dict[int, tuple]:
    """Each probe keypoint's two most alike stored keypoints, as a method's own FLANN search finds them."""
    cv2.setRNGSeed(seed)
    matcher = cv2.FlannBasedMatcher(index, search)
    pairs = matcher.knnMatch(np.ascontiguousarray(descriptors_a, np.float32), np.ascontiguousarray(descriptors_b, np.float32), k=2)
    return {p[0].queryIdx: (p[0].trainIdx, float(p[0].distance), p[1].trainIdx, float(p[1].distance)) for p in pairs if len(p) == 2}


def ratio_examples(research, engine, seed, tpl, dive_probe: int, kept_probe: set[int]) -> dict:
    """The look-alike scene's spots, by a rule fixed with the storyboard: the probe spot nearest the dive's that both
    methods keep (a ratio under 0.7 in OpenCV SIFT's search, and counted by SIFT + geometry), and the probe spot nearest
    the dive's whose two best candidates are nearly as alike (a ratio of at least 0.95 in OpenCV SIFT's search). Each
    method's own search gives its own nearest and second."""
    (pa, da), (pb, db) = tpl["probe"], tpl["reference"]
    searches = {
        "opencv-sift": nearest_two(da, db, seed, dict(algorithm=research.FLANN_INDEX_KDTREE, trees=research.FLANN_TREES),
                                   dict(checks=research.FLANN_CHECKS)),
        "sift-geometry": nearest_two(da, db, engine.GEOMETRY_SEED, dict(algorithm=1, trees=5), dict(checks=50)),
    }
    plain_search = searches["opencv-sift"]
    near = lambda q: float(np.hypot(*(pa[q] - pa[dive_probe])))  # noqa: E731
    clear = min((q for q, r in plain_search.items() if q != dive_probe and q in kept_probe and r[1] < research.RATIO * r[3]), key=near)
    tie = min((q for q, r in plain_search.items() if q != dive_probe and r[3] > 0 and r[1] / r[3] >= 0.95), key=near)
    examples = []
    for kind, q in (("clear", clear), ("tie", tie)):
        entry = {"kind": kind, "probe": int(q), "probe_xy": r2(pa[q]), "probe_descriptor": [int(v) for v in da[q]], "methods": {}}
        for method, search in searches.items():
            n1, d1, n2, d2 = search[q]
            entry["methods"][method] = {"nearest": int(n1), "nearest_xy": r2(pb[n1]), "d1": round(d1, 3),
                                        "second": int(n2), "second_xy": r2(pb[n2]), "d2": round(d2, 3),
                                        "ratio": round(d1 / d2, 4), "nearest_descriptor": [int(v) for v in db[n1]],
                                        "second_descriptor": [int(v) for v in db[n2]]}
        examples.append(entry)
    for method, ratio in (("opencv-sift", research.RATIO), ("sift-geometry", engine.GEOMETRY_RATIO)):
        assert examples[0]["methods"][method]["ratio"] < ratio, f"the clear example does not pass {method}'s ratio test"
        assert examples[1]["methods"][method]["ratio"] >= ratio, f"the near tie passes {method}'s ratio test"
    return {"rule": "the probe spot nearest the described one that both methods keep, and the probe spot nearest it whose "
                    "two best candidates have a distance ratio of at least 0.95 (OpenCV SIFT's search)", "examples": examples}


def git_commit() -> dict:
    try:
        head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
        dirty = bool(subprocess.run(["git", "status", "--porcelain", "--", "tools/method-stories"], cwd=ROOT,
                                    capture_output=True, text=True, check=True).stdout.strip())
        return {"commit": head, "builder_changed": dirty}
    except (OSError, subprocess.CalledProcessError):
        return {"commit": None, "builder_changed": None}


def sample(research, engine, seed, set_dir: Path, chosen: dict, templates) -> dict:
    stems = sorted(p.stem for p in set_dir.glob("*_synthetic.png"))
    meta = {s: json.loads((set_dir / f"{s}.json").read_text(encoding="utf-8")) for s in stems}
    by = {(m["finger"], m["sitting"], m["placement"]): s for s, m in meta.items()}
    fingers = sorted({m["finger"] for m in meta.values()})
    tpl = {}

    def t(stem):
        if stem not in tpl:
            tpl[stem] = templates(stem)
        return tpl[stem]

    def scores(probe, reference):
        return (research.compare(t(probe), t(reference), seed)["score"] or 0, engine.compare_geometry(t(probe), t(reference))[0]["score"])

    across, different = [], []
    for f in fingers:
        for a in (1, 2, 3):
            for b in (1, 2, 3):
                across.append(scores(by[(f, 2, b)], by[(f, 1, a)]))
        for g in fingers:
            if g != f:
                different.append(scores(by[(f, 2, 1)], by[(g, 1, 1)]))
    same = scores(chosen["probe"], chosen["reference"])
    other = scores(chosen["other"], chosen["reference"])
    out = {"rule": "every pair of one finger across sittings (3 x 3 per finger); every second-sitting placement 1 against "
                   "another finger's first-sitting placement 1", "accepted": "above the threshold"}
    for name, rows, ex in (("across", across, same), ("different", different, other)):
        out[name] = {}
        for k, method in enumerate(("opencv-sift", "sift-geometry")):
            values = np.array([r[k] for r in rows])
            v = ex[k]
            out[name][method] = {"pairs": len(rows), "median": float(np.median(values)),
                                 "accepted": int((values > THRESHOLDS[method]["value"]).sum()), "example": int(v),
                                 "percentile": round(100 * ((values < v).sum() + 0.5 * (values == v).sum()) / len(values), 1)}
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--set", required=True, type=Path)
    parser.add_argument("--example", required=True, type=Path)
    parser.add_argument("--sample", action="store_true")
    args = parser.parse_args()
    found = link()
    from fpl3.algorithms import opencv_sift as research

    import opencv_sift as engine
    with open(found.repository / "configs" / "protocol.toml", "rb") as f:
        seed = research.rng_seed(tomllib.load(f)["randomness"]["master_seed"])
    research.init_worker(seed)
    example = json.loads(args.example.read_text(encoding="utf-8"))
    stems = {"reference": example["example"]["reference"], "probe": example["example"]["probe"], "other": example["other"]["probe"]}

    def read(stem: str) -> np.ndarray:
        pixels = cv2.imread(str(args.set / f"{stem}.png"), cv2.IMREAD_GRAYSCALE)
        assert pixels is not None and pixels.shape == (1000, 1000), stem
        return pixels

    def templates(stem: str):
        return engine.extract_png((args.set / f"{stem}.png").read_bytes())

    OUT.mkdir(parents=True, exist_ok=True)
    pixels, tpl, images, keypoints = {}, {}, {}, {}
    for role, stem in stems.items():
        meta = json.loads((args.set / f"{stem}.json").read_text(encoding="utf-8"))
        assert meta.get("synthetic") is True, f"{stem} is not marked synthetic"
        pixels[role] = read(stem)
        tpl[role] = templates(stem)
        kps, _ = cv2.SIFT_create().detectAndCompute(pixels[role], None)
        assert np.array_equal(np.float32([k.pt for k in kps]), tpl[role][0]), "keypoints differ from the engine's template"
        keypoints[role] = kps
        small = cv2.resize(pixels[role], (DISPLAY, DISPLAY), interpolation=cv2.INTER_AREA)
        cv2.imwrite(str(OUT / f"{role}.png"), small)
        images[role] = {"file": f"{role}.png", "sha256": hashlib.sha256((args.set / f"{stem}.png").read_bytes()).hexdigest(),
                        "set": meta["set"], "seed": meta["seed"], "finger": meta["finger"], "sitting": meta["sitting"],
                        "placement": meta["placement"], "pattern": meta["pattern"], "generator": meta["generator"],
                        "keypoints": len(kps), "centre": [round(v, 1) for v in centroid(pixels[role])]}
    data = {
        "schema": SCHEMA, "story": "sift", "display_side": DISPLAY, "native_side": 1000, "images": images,
        "thresholds": THRESHOLDS,
        "example": {"rule": example.get("rule"), "stems": stems},
        "plain": {"same": plain(research, seed, tpl["probe"], tpl["reference"]),
                  "other": plain(research, seed, tpl["other"], tpl["reference"]),
                  "ratio": research.RATIO, "tolerance": research.RANSAC_REPROJ_THRESHOLD},
        "geometry": {"same": geometry(engine, tpl["probe"], tpl["reference"]),
                     "other": geometry(engine, tpl["other"], tpl["reference"]),
                     "ratio": engine.GEOMETRY_RATIO, "tolerance": engine.GEOMETRY_DISTANCE, "scales": list(engine.GEOMETRY_SCALES),
                     "iterations": engine.GEOMETRY_ITERATIONS, "trial_seed": TRIAL_SEED},
        "sources": {
            "images": "the synthetic set's images, reduced to 640 px for display (cv2.INTER_AREA)",
            "plain": "fpl3.algorithms.opencv_sift.compare at the pinned research commit, observed and replayed",
            "geometry": "engines/opencv_sift.py compare_geometry and mutual_matches, replayed; trial poses computed as one "
                        "RANSAC trial each, from pairs of mutual matches drawn with trial_seed",
            "thresholds": "the server's algorithm table (accepted above the value); the client prefers the server's current one",
        },
        "provenance": {"research_commit": found.commit, "opencv": cv2.__version__, "numpy": np.__version__,
                       "builder": "tools/method-stories/sift.py", **git_commit(),
                       "built": datetime.datetime.now(datetime.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")},
    }
    from sift_replica import dive, unpack
    same = data["geometry"]["same"]
    index = same.pop("_index")
    data["geometry"]["other"].pop("_index")
    # the detection scene: the stored print's keypoints (x, y, size, octave) and the blur at each octave
    data["keypoints"] = [[round(k.pt[0], 1), round(k.pt[1], 1), round(k.size, 2), unpack(k)[0]] for k in keypoints["reference"]]
    octaves = [unpack(k)[0] for k in keypoints["reference"]]
    data["per_octave"] = {str(o): octaves.count(o) for o in sorted(set(octaves))}
    data["detection"] = blur_series(pixels["reference"])
    # the dive, by the rule of the visual direction: of the pairs SIFT + geometry keeps, the one whose stored point lies
    # nearest the stored print's centre; its new capture's partner is described the same way
    cx, cy = images["reference"]["centre"]
    kept = [n for n, k in enumerate(same["kept"]) if k]
    pick = min(kept, key=lambda n: (same["mutual"][n][2] - cx) ** 2 + (same["mutual"][n][3] - cy) ** 2)
    probe_index, reference_index = index[pick]
    data["dive"] = {"pair": int(pick), "rule": "of the pairs SIFT + geometry keeps, the stored point nearest the stored print's centre"}
    for role, idx in (("reference", reference_index), ("probe", probe_index)):
        described, crop = dive(pixels[role], keypoints[role][idx], tpl[role][1][idx])
        cv2.imwrite(str(OUT / f"octave-{role}.png"), np.clip(np.rint(crop), 0, 255).astype(np.uint8))
        described["crop"]["file"] = f"octave-{role}.png"
        # the native print around the spot, for the views deeper than the display image allows
        x0 = int(np.clip(round(described["x"]) - CROP // 2, 0, 1000 - CROP))
        y0 = int(np.clip(round(described["y"]) - CROP // 2, 0, 1000 - CROP))
        cv2.imwrite(str(OUT / f"native-{role}.png"), pixels[role][y0:y0 + CROP, x0:x0 + CROP])
        described["native"] = {"file": f"native-{role}.png", "x0": x0, "y0": y0, "side": CROP}
        described["index"] = int(idx)
        data["dive"][role] = described
    data["dive"]["distance"] = round(float(np.linalg.norm(tpl["probe"][1][probe_index].astype(np.float64)
                                                          - tpl["reference"][1][reference_index])), 3)
    kept_probe = {index[n][0] for n in kept}
    data["ratio"] = ratio_examples(research, engine, seed, tpl, probe_index, kept_probe)
    for which, role in (("same", "probe"), ("other", "other")):
        data["plain"][which]["warp"] = warp(pixels[role], data["plain"][which]["homography"], f"warp-{which}.png")
    data["aggregates"] = AGGREGATES
    data["sources"].update({
        "keypoints": "cv2.SIFT_create().detectAndCompute on the native image, asserted equal to the engine's template",
        "detection": "cv2.GaussianBlur of the native image at SIFT's middle scale of each octave, reduced for display",
        "dive": "tools/method-stories/sift_replica.py: OpenCV 4.13's pyramid, orientation vote and descriptor, replayed and "
                "asserted equal to OpenCV's angle and to all 128 stored values",
        "ratio": "each method's own FLANN search (OpenCV SIFT's with the research seed, SIFT + geometry's with its seed)",
        "warps": "cv2.warpPerspective with OpenCV SIFT's own homography, at display size",
        "aggregates": AGGREGATES["source"],
    })
    if args.sample:
        data["example"]["sample"] = sample(research, engine, seed, args.set, stems, templates)
    (OUT / "story.json").write_bytes(json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))
    g = data["geometry"]["same"]
    print(json.dumps({"out": str(OUT.relative_to(ROOT)), "bytes": (OUT / "story.json").stat().st_size,
                      "geometry": {"forward": len(g["forward"]), "mutual": len(g["mutual"]), "score": g["score"],
                                   "trials": [t["agree"] for t in g["trials"]]},
                      "plain": {k: data["plain"][k]["score"] for k in ("same", "other")},
                      "other_geometry": {"score": data["geometry"]["other"]["score"], "scale": data["geometry"]["other"]["scale"],
                                         "inliers": data["geometry"]["other"]["inliers"],
                                         "trials": [t["agree"] for t in data["geometry"]["other"].get("trials", [])]},
                      "per_octave": data["per_octave"],
                      "dive": {r: {k: data["dive"][r][k] for k in ("x", "y", "size", "angle", "octave")}
                               | {"window_mm": data["dive"][r]["descriptor"]["window_mm"],
                                  "samples": [len(data["dive"][r]["orientation"]["samples"]), len(data["dive"][r]["descriptor"]["samples"])]}
                               for r in ("reference", "probe")},
                      "dive_distance": data["dive"]["distance"],
                      "ratio": [{m: e["methods"][m]["ratio"] for m in e["methods"]} for e in data["ratio"]["examples"]],
                      "determinant": {k: data["plain"][k].get("determinant") for k in ("same", "other")},
                      "sample": data["example"].get("sample", {}).get("across")}, indent=1))


if __name__ == "__main__":
    main()
