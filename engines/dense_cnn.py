"""Dense CNN, the research's learned dense descriptor, in the GPU research runtime (H10, H13, H74, H77).

The research's matcher (fpl3.dense.matcher, pinned) describes a native 1000 by 1000 capture at every point of an
8 px grid inside the print, from a window turned along the local ridges (128 x 128 since H77, the research's F8; the
matcher reads the side from the pinned model), and compares two such templates: the probe's 16 px grid against the
reference's full grid, mutual nearest descriptors with a spatial ratio test, then the inliers of one similarity
transform. The native template is the research's NPZ of grid points and float16 descriptors. H77: a probe is
described at its 16 px grid points only, all that a comparison reads of it (a quarter of the windows, the same
scores); an enrolment's references keep the full grid. No capture survives a request. H76 (amending H13 for this
engine): the 1:N gallery's templates stay in the engine's memory between searches, on the GPU while it has room and
in the processor's memory otherwise, never on disk; a search compares the probe with them in a few threads, each on
its own CUDA stream, with the research's own comparison, so every score equals compare's.

Operations (engines/protocol.py):
  extract  data: a PNG capture; header probe (bool, H77) -> the native template, a probe's with probe
  compare  data: the probe's and the reference's templates; header view (bool) -> score, and with view the
           counted pairs of points as float32 x1, y1, x2, y2 (probe, then reference; H43, H44)
  begin    a 1:N search starts: no kept template is marked as used yet (H76)
  search   data: the probe's template; header ids (the kept templates to compare, by the server's template id),
           workers -> scores in the order of ids, or missing: the ids it does not keep (H76)
  hold     data: templates; header ids, one per template -> kept, and marked as used (H76)
  end      the search ended: kept templates it did not use are dropped (a replaced or deleted enrolment's; H76)
"""

from __future__ import annotations

import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "engines"), str(ROOT / "methods")]
ALGORITHM = "dense-cnn"
GPU_THREADS = 4  # H76: measured on 150 SD302 templates: 3.3 ms a comparison in one thread, 2.5 in four, no gain at 8
GPU_MARGIN = 2 << 30  # H76: GPU memory left free when a kept template is placed (the rest goes to processor memory)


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
        import torch

        self.version, self.m, self.torch = link.commit, matcher, torch
        self.matcher = matcher.DenseMatcher(link.files["dense_model"][0])
        self.kept: dict[str, dict] = {}
        self.used: set[str] = set()
        self.pool = ThreadPoolExecutor(GPU_THREADS)
        self.local = threading.local()

    def extract(self, png: bytes, probe: bool = False) -> bytes:
        import cv2
        import numpy as np
        pixels = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_GRAYSCALE)
        if pixels is None or pixels.shape != (1000, 1000):
            raise ValueError("expected a native 1000 by 1000 fingerprint")
        return self.m.template_bytes(self.matcher.describe(pixels, probe=probe))

    def compare(self, probe: bytes, reference: bytes) -> tuple[int, bytes]:
        score, pairs = self.matcher.matches(self.m.template_from(probe), self.m.template_from(reference))
        return score, pairs.astype("<f4").tobytes()

    def begin(self) -> None:
        self.used = set()

    def hold(self, ids: list[str], templates: list[bytes]) -> int:
        torch = self.torch
        for key, data in zip(ids, templates, strict=True):
            device = self.m.DEVICE
            if device.type == "cuda" and torch.cuda.mem_get_info()[0] < GPU_MARGIN + 2 * len(data):
                device = torch.device("cpu")
            self.kept[key] = self.m.template_from(data, device)
            self.used.add(key)
        return len(self.kept)

    def search(self, ids: list[str], probe: bytes, workers: int) -> dict:
        missing = [key for key in ids if key not in self.kept]
        if missing:
            return {"missing": missing}
        torch, template = self.torch, self.m.template_from(probe)
        if self.m.DEVICE.type == "cuda":
            torch.cuda.synchronize()  # the probe was placed on the default stream; the threads use their own
        self.used.update(ids)
        threads = max(1, min(GPU_THREADS, workers))
        references = [self.kept[key] for key in ids]
        if threads == 1:
            return {"scores": [self._score(template, reference) for reference in references]}
        chunks = [references[i::threads] for i in range(threads)]
        parts = list(self.pool.map(lambda chunk: [self._score(template, reference) for reference in chunk], chunks))
        scores = [0] * len(references)
        for i, part in enumerate(parts):
            scores[i::threads] = part
        return {"scores": scores}

    def _score(self, probe: dict, reference: dict) -> int:
        torch = self.torch
        if self.m.DEVICE.type != "cuda":
            return self.matcher.compare(probe, reference)
        stream = getattr(self.local, "stream", None)
        if stream is None:
            stream = self.local.stream = torch.cuda.Stream()
        with torch.cuda.stream(stream):
            if reference["desc"].device != self.m.DEVICE:
                reference = {**reference, "desc": reference["desc"].to(self.m.DEVICE)}
            return int(self.matcher.compare(probe, reference))

    def end(self) -> int:
        for key in [key for key in self.kept if key not in self.used]:
            del self.kept[key]
        if self.m.DEVICE.type == "cuda":
            self.torch.cuda.empty_cache()
        return len(self.kept)


def main() -> None:
    import protocol
    with redirect_stdout(sys.stderr):
        method = DenseCnn()

    def extract(header: dict, parts: list[bytes]):
        probe = header.get("probe", False)
        if len(parts) != 1:
            raise ValueError("extract needs one capture")
        if not isinstance(probe, bool):
            raise ValueError("invalid probe")
        return {}, method.extract(parts[0], probe)

    def compare(header: dict, parts: list[bytes]):
        if len(parts) != 2:
            raise ValueError("compare needs two templates")
        score, pairs = method.compare(parts[0], parts[1])
        if header.get("view") is True:
            return {"status": "ok", "score": score, "matches": score}, pairs
        return {"status": "ok", "score": score}, b""

    def begin(_header: dict, _parts: list[bytes]):
        method.begin()
        return {}, b""

    def hold(header: dict, parts: list[bytes]):
        ids = header.get("ids")
        if not isinstance(ids, list) or len(ids) != len(parts) or not all(isinstance(key, str) for key in ids):
            raise ValueError("hold needs one id per template")
        return {"kept": method.hold(ids, parts)}, b""

    def search(header: dict, parts: list[bytes]):
        ids, workers = header.get("ids"), header.get("workers", 1)
        if len(parts) != 1 or not isinstance(ids, list) or not all(isinstance(key, str) for key in ids):
            raise ValueError("search needs the probe's template and the ids to compare")
        if isinstance(workers, bool) or not isinstance(workers, int) or workers < 1:
            raise ValueError("invalid workers")
        return method.search(ids, parts[0], workers), b""

    def end(_header: dict, _parts: list[bytes]):
        return {"kept": method.end()}, b""

    protocol.serve({"algorithm": ALGORITHM, "version": method.version},
                   {"extract": extract, "compare": compare, "begin": begin, "search": search, "hold": hold, "end": end})


if __name__ == "__main__":
    main()
