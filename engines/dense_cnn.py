"""Dense CNN, the research's learned dense descriptor, in the GPU research runtime (H10, H13, H74).

The research's matcher (fpl3.dense.matcher, pinned) describes a native 1000 by 1000 capture at every point of an
8 px grid inside the print, from a 64 x 64 window turned along the local ridges, and compares two such templates:
the probe's 16 px grid against the reference's full grid, mutual nearest descriptors with a spatial ratio test, then
the inliers of one similarity transform. The native template is the research's NPZ of grid points and float16
descriptors. Only the model stays loaded; no capture or template survives a request.

Operations (engines/protocol.py):
  extract  data: a PNG capture -> the native template
  compare  data: the probe's and the reference's templates; header view (bool) -> score, and with view the
           counted pairs of points as float32 x1, y1, x2, y2 (probe, then reference; H43, H44)
"""

from __future__ import annotations

import sys
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "engines"), str(ROOT / "methods")]
ALGORITHM = "dense-cnn"


class DenseCnn:
    def __init__(self) -> None:
        import fpl3
        from fpl3.dense import matcher

        import research_link

        link = research_link.load()
        research_link.verify(link)
        research_link.verify_package(link, fpl3.__file__)
        if not Path(sys.executable).samefile(link.gpu_python):
            raise RuntimeError("Dense CNN must run in its pinned research environment")
        self.version, self.m = link.commit, matcher
        self.matcher = matcher.DenseMatcher(link.files["dense_model"][0])

    def extract(self, png: bytes) -> bytes:
        import cv2
        import numpy as np
        pixels = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_GRAYSCALE)
        if pixels is None or pixels.shape != (1000, 1000):
            raise ValueError("expected a native 1000 by 1000 fingerprint")
        return self.m.template_bytes(self.matcher.describe(pixels))

    def compare(self, probe: bytes, reference: bytes) -> tuple[int, bytes]:
        score, pairs = self.matcher.matches(self.m.template_from(probe), self.m.template_from(reference))
        return score, pairs.astype("<f4").tobytes()


def main() -> None:
    import protocol
    with redirect_stdout(sys.stderr):
        method = DenseCnn()

    def extract(_header: dict, parts: list[bytes]):
        if len(parts) != 1:
            raise ValueError("extract needs one capture")
        return {}, method.extract(parts[0])

    def compare(header: dict, parts: list[bytes]):
        if len(parts) != 2:
            raise ValueError("compare needs two templates")
        score, pairs = method.compare(parts[0], parts[1])
        if header.get("view") is True:
            return {"status": "ok", "score": score, "matches": score}, pairs
        return {"status": "ok", "score": score}, b""

    protocol.serve({"algorithm": ALGORITHM, "version": method.version}, {"extract": extract, "compare": compare})


if __name__ == "__main__":
    main()
