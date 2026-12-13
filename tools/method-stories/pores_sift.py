"""H78: the Pore SIFT part of the pore stories' builder (pores.py), run in Pore SIFT's own environment.

    PORE_SIFT_PYTHON tools/method-stories/pores_sift.py SETTINGS_JSON JOB_JSON OUT_DIR

The engine's PoreSift class (engines/pore_sift.py) runs unchanged on synthetic prints: the survey detector and its NMS,
Dahia's SIFT descriptors, and matching.basic at 0.7 for each pair's score, with the counted correspondences observed as
the engine's match view observes them. For the prints the job names it also keeps the detector's own probability map
before NMS. SETTINGS_JSON is the engine's verified settings (engines/pore_sift.py --settings, run by pores.py in the
research project environment, which checks the research pin first).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "engines"), str(ROOT / "methods")]


def main(settings_path: str, job_path: str, out: str) -> None:
    import torch
    torch.set_num_threads(4)
    import pore_sift
    settings = json.loads(Path(settings_path).read_text(encoding="utf-8"))
    job = json.loads(Path(job_path).read_text(encoding="utf-8"))
    folder = Path(out)
    method = pore_sift.PoreSift(settings)
    for stem, path in job["images"].items():
        png = Path(path).read_bytes()
        points, descriptors = method.extract(png)
        np.savez(folder / f"sift-{stem}.npz", points=np.asarray(points, np.int32).reshape(-1, 2),
                 descriptors=np.asarray(descriptors, np.float32).reshape(-1, 128))
        if stem in job.get("heat", []):
            pixels = method.up.cv2.imdecode(np.frombuffer(png, np.uint8), method.up.cv2.IMREAD_GRAYSCALE)
            with torch.no_grad():
                prediction = method.model(method.to_tensor(pixels).unsqueeze(dim=0).float()).detach().cpu().numpy()[0, 0]
            full = np.zeros((1000, 1000), np.float32)
            full[8:8 + prediction.shape[0], 8:8 + prediction.shape[1]] = prediction  # the border its valid convolutions use
            np.save(folder / f"heat-{stem}.npy", full)
    rows = []
    for probe, reference in job["pairs"]:
        with np.load(folder / f"sift-{probe}.npz") as a, np.load(folder / f"sift-{reference}.npz") as b:
            ta = pore_sift.template_bytes(a["points"], a["descriptors"])
            tb = pore_sift.template_bytes(b["points"], b["descriptors"])
        score, raw = method.compare_with_pairs(ta, tb)
        assert method.compare(ta, tb) == score
        rows.append({"probe": probe, "reference": reference, "score": int(score),
                     "pairs": np.frombuffer(raw, "<f4").reshape(-1, 4).round(2).tolist()})
    (folder / "sift-scores.json").write_bytes(json.dumps({"version": settings["version"], "rows": rows}).encode())
    print(f"Pore SIFT: {len(job['images'])} prints, {len(rows)} pairs")


if __name__ == "__main__":
    main(*sys.argv[1:4])
