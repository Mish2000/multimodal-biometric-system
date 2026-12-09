"""The OpenCV SIFT engine (H10, H13, H33), run by the server in the research project environment.

It uses the research's method through the pinned link (methods/research_link.py): the link is checked
before anything runs, the comparison is the research's `compare` with its seeded matcher and one OpenCV
thread (`init_worker`), unchanged. The research's `extract` reads an image file, and a capture never
reaches the disk unsealed (H13), so this engine decodes the PNG in memory and runs the same OpenCV call;
`engines/test_engines.py` shows that the result equals the research function's on the same image.

H71 adds the system's own comparison of the same templates, SIFT + geometry (`compare_geometry`): the
research's count is the inliers of an unconstrained homography over many-to-one matches, which on the
HiScan PRO accepts degenerate transforms between different fingers and misses the same finger on another
day; this one counts mutual one-to-one matches that agree with one similarity transform of a plausible
scale. The research's `compare` stays unchanged and is still served.

Operations (protocol.py):
  extract           data: a PNG -> keypoints, the template (the research's .npz layout) and, for the
                                   template screen, the points (float32 x, y) and the descriptors (uint8)
  compare           parts: probe, reference templates -> status, score (RANSAC inliers), good matches
  compare_geometry  parts: probe, reference templates -> status, score (H71: the inliers of one
                                   similarity transform), good (the mutual matches before the geometry),
                                   scale and rotation; with `view` the counted pairs (float32 x1, y1, x2, y2)
"""

from __future__ import annotations

import io
import sys
import tomllib
from pathlib import Path

SYSTEM_ROOT = Path(__file__).resolve().parents[1]
for folder in (SYSTEM_ROOT / "engines", SYSTEM_ROOT / "methods"):
    if str(folder) not in sys.path:
        sys.path.insert(0, str(folder))

import cv2  # noqa: E402
import numpy as np  # noqa: E402

import protocol  # noqa: E402
import research_link  # noqa: E402

ALGORITHM = "opencv-sift"


def extract_png(png: bytes) -> tuple[np.ndarray, np.ndarray]:
    """The research's `extract` (fpl3.algorithms.opencv_sift) on a PNG held in memory."""
    image = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_GRAYSCALE)
    if image is None:
        raise ValueError("the data is not an image")
    keypoints, descriptors = cv2.SIFT_create().detectAndCompute(image, None)
    points = np.float32([kp.pt for kp in keypoints]).reshape(-1, 2)
    if descriptors is None:
        descriptors = np.zeros((0, 128), np.float32)
    return points, descriptors


def template_bytes(points: np.ndarray, descriptors: np.ndarray) -> bytes:
    """The template as the research stores its features (np.savez: `points`, `descriptors`)."""
    buffer = io.BytesIO()
    np.savez(buffer, points=points, descriptors=descriptors)
    return buffer.getvalue()


def from_template(data: bytes) -> tuple[np.ndarray, np.ndarray]:
    with np.load(io.BytesIO(data), allow_pickle=False) as arrays:
        return arrays["points"], arrays["descriptors"]


def view_bytes(points: np.ndarray, descriptors: np.ndarray) -> tuple[bytes, bytes]:
    """What the template screen draws: SIFT's descriptor values are whole numbers from 0 to 255 (OpenCV
    rounds them to bytes before storing them as float32), so they travel as one byte each, unchanged."""
    if descriptors.size and (descriptors.min() < 0 or descriptors.max() > 255
                             or not np.array_equal(descriptors, np.rint(descriptors))):
        raise ValueError("descriptor values are not whole numbers from 0 to 255")
    return points.astype("<f4").tobytes(), descriptors.astype(np.uint8).tobytes()


class MatchCapture:
    """H18, H43: observe the research call's coordinates and returned inlier mask."""

    def __init__(self, opencv):
        self.opencv = opencv
        self.pairs = np.empty((0, 4), dtype="<f4")

    def __getattr__(self, name):
        return getattr(self.opencv, name)

    def findHomography(self, source, destination, *args, **kwargs):
        transform, mask = self.opencv.findHomography(source, destination, *args, **kwargs)
        if mask is not None:
            keep = mask.reshape(-1).astype(bool)
            self.pairs = np.column_stack((source.reshape(-1, 2)[keep], destination.reshape(-1, 2)[keep])).astype("<f4")
        return transform, mask


def compare_with_matches(research, probe, reference, seed):
    """H43: use the unchanged comparison, observing only the data it passes to and receives from OpenCV.

    An engine serves one request at a time. The scoped binding is restored on every exit.
    """
    original = research.cv2
    capture = MatchCapture(original)
    try:
        research.cv2 = capture
        result = research.compare(probe, reference, seed)
    finally:
        research.cv2 = original
    score = result["score"] or 0
    if len(capture.pairs) != score or not np.isfinite(capture.pairs).all():
        raise ValueError("the observed matches do not agree with the research score")
    return result, capture.pairs.tobytes()


# H71: SIFT + geometry. Lowe's ratio for a distinctive match; RANSAC's distance for one similarity transform between
# two 1000 ppi captures, loose enough for the skin's stretch; the scales two captures of one finger can differ by; a
# fixed seed, so a comparison always gives the same score. The threshold (10, in the database) is the highest of
# 2,997 different-finger pairs on the HiScan PRO (H70); on SD302's development pairs it lets 0 % (RxJ) and 0.015 % (QxJ)
# of the different fingers through.
GEOMETRY_RATIO = 0.8
GEOMETRY_DISTANCE = 20.0
GEOMETRY_ITERATIONS = 5000
GEOMETRY_CONFIDENCE = 0.999
GEOMETRY_SCALES = (0.8, 1.25)
GEOMETRY_SEED = 20261207


def mutual_matches(probe: tuple[np.ndarray, np.ndarray], reference: tuple[np.ndarray, np.ndarray]) -> np.ndarray:
    """Matches that pass the ratio test and are each other's nearest descriptor, each keypoint position used once,
    the most distinctive first: float32 rows of probe x, y and reference x, y."""
    (points_a, descriptors_a), (points_b, descriptors_b) = probe, reference
    if len(descriptors_a) < 3 or len(descriptors_b) < 3:
        return np.zeros((0, 4), np.float32)
    descriptors_a = np.ascontiguousarray(descriptors_a, np.float32)
    descriptors_b = np.ascontiguousarray(descriptors_b, np.float32)
    cv2.setRNGSeed(GEOMETRY_SEED)
    matcher = cv2.FlannBasedMatcher(dict(algorithm=1, trees=5), dict(checks=50))
    forward = [p for p in matcher.knnMatch(descriptors_a, descriptors_b, k=2)
               if len(p) == 2 and p[0].distance < GEOMETRY_RATIO * p[1].distance]
    backward = {p[0].queryIdx: p[0].trainIdx for p in matcher.knnMatch(descriptors_b, descriptors_a, k=1) if p}
    rows, used_a, used_b = [], set(), set()
    for match, _ in sorted(forward, key=lambda p: p[0].distance):
        if backward.get(match.trainIdx) != match.queryIdx:
            continue
        key_a = tuple(np.round(points_a[match.queryIdx]).astype(int))
        key_b = tuple(np.round(points_b[match.trainIdx]).astype(int))
        if key_a in used_a or key_b in used_b:
            continue
        used_a.add(key_a)
        used_b.add(key_b)
        rows.append((*points_a[match.queryIdx], *points_b[match.trainIdx]))
    return np.asarray(rows, np.float32).reshape(-1, 4)


def compare_geometry(probe: tuple[np.ndarray, np.ndarray], reference: tuple[np.ndarray, np.ndarray]) -> tuple[dict, bytes]:
    """H71: the inliers of one similarity transform (rotation, shift, one scale) found by RANSAC among the mutual
    matches; zero when fewer than three matches exist or the transform's scale is outside GEOMETRY_SCALES. Returns
    the result and the counted pairs."""
    matches = mutual_matches(probe, reference)
    result = {"status": "ok", "score": 0, "good": len(matches), "scale": None, "rotation": None}
    if len(matches) < 3:
        return result, b""
    cv2.setRNGSeed(GEOMETRY_SEED)
    model, mask = cv2.estimateAffinePartial2D(np.ascontiguousarray(matches[:, :2]), np.ascontiguousarray(matches[:, 2:]),
                                              method=cv2.RANSAC,
                                              ransacReprojThreshold=GEOMETRY_DISTANCE, maxIters=GEOMETRY_ITERATIONS,
                                              confidence=GEOMETRY_CONFIDENCE)
    if model is None or mask is None:
        return result, b""
    scale = float(np.hypot(model[0, 0], model[1, 0]))
    result["scale"] = round(scale, 4)
    result["rotation"] = round(float(np.degrees(np.arctan2(model[1, 0], model[0, 0]))), 2)
    if not GEOMETRY_SCALES[0] <= scale <= GEOMETRY_SCALES[1]:
        return result, b""
    kept = matches[mask.reshape(-1).astype(bool)]
    result["score"] = int(len(kept))
    return result, kept.astype("<f4").tobytes()


def main() -> None:
    link = research_link.load()
    research_link.verify(link)
    import fpl3
    from fpl3.algorithms import opencv_sift

    research_link.verify_package(link, fpl3.__file__)
    with open(link.repository / "configs" / "protocol.toml", "rb") as f:
        master_seed = tomllib.load(f)["randomness"]["master_seed"]
    seed = opencv_sift.rng_seed(master_seed)
    opencv_sift.init_worker(seed)  # one OpenCV thread, FLANN seeded before every comparison, as in H10

    def extract(_header: dict, parts: list[bytes]):
        points, descriptors = extract_png(parts[0])
        view_points, view_descriptors = view_bytes(points, descriptors)
        return {"keypoints": len(points)}, [template_bytes(points, descriptors), view_points, view_descriptors]

    def compare(_header: dict, parts: list[bytes]):
        if len(parts) != 2:
            raise ValueError("compare needs a probe and a reference template")
        probe, reference = from_template(parts[0]), from_template(parts[1])
        if _header.get("view") is True:
            result, pairs = compare_with_matches(opencv_sift, probe, reference, seed)
            return {**result, "matches": len(pairs) // 16}, pairs
        result = opencv_sift.compare(probe, reference, seed)
        return result, b""

    def geometry(header: dict, parts: list[bytes]):
        if len(parts) != 2:
            raise ValueError("compare_geometry needs a probe and a reference template")
        result, pairs = compare_geometry(from_template(parts[0]), from_template(parts[1]))
        if header.get("view") is True:
            return {**result, "matches": result["score"]}, pairs
        return result, b""

    protocol.serve({"algorithm": ALGORITHM, "version": link.commit, "opencv": cv2.__version__},
                   {"extract": extract, "compare": compare, "compare_geometry": geometry})


if __name__ == "__main__":
    main()
