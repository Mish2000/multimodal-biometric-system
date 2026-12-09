"""H71: SIFT + geometry, the system's own comparison of OpenCV SIFT templates. Synthetic ridge images only."""

import cv2
import numpy as np

from test_engines import ask, needs_research, opencv_sift, png, protocol, ridges, run_engine


def turned(image: np.ndarray, angle: float, scale: float = 1.0, shift: tuple[float, float] = (0.0, 0.0)) -> np.ndarray:
    transform = cv2.getRotationMatrix2D((500.0, 500.0), angle, scale)
    transform[:, 2] += shift
    return cv2.warpAffine(image, transform, (1000, 1000), flags=cv2.INTER_LINEAR, borderValue=255)


def features(image: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    return opencv_sift.extract_png(png(image))


def test_a_turned_and_shifted_capture_of_one_pattern_agrees_with_one_similarity_transform():
    image = ridges(seed=4)
    result, pairs = opencv_sift.compare_geometry(features(turned(image, 35, shift=(30, -20))), features(image))
    assert result["status"] == "ok" and result["score"] > 100
    assert result["good"] >= result["score"]
    assert abs(result["scale"] - 1.0) < 0.02 and abs(abs(result["rotation"]) - 35) < 1.5
    rows = np.frombuffer(pairs, "<f4").reshape(-1, 4)
    assert len(rows) == result["score"]
    # every counted pair is one keypoint of each capture, used once
    assert len({tuple(r[:2]) for r in rows}) == len(rows) and len({tuple(r[2:]) for r in rows}) == len(rows)


def test_the_same_comparison_always_gives_the_same_score():
    image = ridges(seed=5)
    probe, reference = features(turned(image, -20, shift=(-15, 25))), features(image)
    first = opencv_sift.compare_geometry(probe, reference)
    assert all(opencv_sift.compare_geometry(probe, reference) == first for _ in range(3))


def test_different_patterns_find_no_transform():
    result, pairs = opencv_sift.compare_geometry(features(ridges(seed=6)), features(ridges(seed=7, shift=(140, 90))))
    assert result["score"] <= 9 and len(pairs) == result["score"] * 16


def test_a_transform_of_an_implausible_scale_counts_nothing():
    image = ridges(seed=8)
    result, pairs = opencv_sift.compare_geometry(features(turned(image, 0, scale=0.6)), features(image))
    if result["scale"] is not None and not 0.8 <= result["scale"] <= 1.25:
        assert result["score"] == 0 and pairs == b""
    else:
        assert result["score"] <= 9


def test_too_few_descriptors_score_zero():
    empty = (np.zeros((0, 2), np.float32), np.zeros((0, 128), np.float32))
    result, pairs = opencv_sift.compare_geometry(empty, features(ridges(seed=9)))
    assert result == {"status": "ok", "score": 0, "good": 0, "scale": None, "rotation": None} and pairs == b""


@needs_research
def test_the_engine_serves_the_geometry_comparison_with_its_pairs():
    engine = run_engine("opencv_sift.py")
    try:
        ready, _ = protocol.read_message(engine.stdout)
        assert ready["ok"]
        image = ridges(seed=10)
        templates = []
        for picture in (turned(image, 25, shift=(20, 10)), image):
            reply, parts = ask(engine, {"op": "extract"}, png(picture))
            templates.append(parts[0])
        reply, parts = ask(engine, {"op": "compare_geometry", "view": True}, templates)
        assert reply["ok"] and reply["status"] == "ok" and reply["score"] > 50
        assert reply["matches"] == reply["score"] and len(parts) == 1 and len(parts[0]) == reply["score"] * 16
        plain, rest = ask(engine, {"op": "compare_geometry"}, templates)
        assert plain["score"] == reply["score"] and "matches" not in plain and rest == [b""]
        # the research's own comparison is still served, unchanged
        assert ask(engine, {"op": "compare"}, templates)[0]["ok"]
    finally:
        engine.stdin.close()
        assert engine.wait(30) == 0
