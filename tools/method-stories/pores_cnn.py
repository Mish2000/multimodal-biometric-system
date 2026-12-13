"""H78: the Pore CNN part of the pore stories' builder (pores.py), run in the research's GPU environment.

    GPU_PYTHON tools/method-stories/pores_cnn.py JOB_JSON OUT_DIR

For the synthetic prints and pairs the job names, at the pores Pore SIFT's detector found:
- the system's engine (engines/learned_pore.py, the pinned second training) describes every print and scores every pair,
  with the rows its count keeps;
- the same is done with every saved state of the approved rerun of that training (local, out of git: round 0 is its
  start, round 7,000 the state it kept) and with a fresh initialisation of the design under this tool's own seed (an
  untrained network); scores by the research's batched_scores and the engine's counted_pairs, unchanged;
- the look-alike question for the probe pores whose same spot was detected in the reference (the job's partner lists,
  from the generator's truth): each state's nearest reference description, and whether it is that spot;
- one training round built as the research builds one, from the research's labels on the example pair: the job's 8
  window pairs, augmented by the research's augment() with a fixed generator, described by each state; the 8 x 8
  squared distances between the two views and the research's triplet semi-hard loss on the 16 windows;
- the trained network's activations for the followed pore's window, layer by layer.
"""

from __future__ import annotations

import io
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "engines"), str(ROOT / "methods")]


def main(job_path: str, out: str) -> None:
    import cv2
    import torch

    import learned_pore
    job = json.loads(Path(job_path).read_text(encoding="utf-8"))
    folder = Path(out)
    engine = learned_pore.LearnedPore()
    d = engine.d
    dev = d.DEVICE

    def net_for(state: str):
        if state == "trained":
            return engine.net
        if state == "untrained":
            torch.manual_seed(job["fresh_seed"])
            return d.DescriptionNet(0.3).to(dev).eval()
        n = d.DescriptionNet(None).to(dev)
        weights = torch.load(Path(job["checkpoints"]) / f"step-{int(state):05d}.pt", map_location=dev, weights_only=True)
        n.load_state_dict(weights)
        return n.eval()

    pixels = {stem: cv2.imread(path, cv2.IMREAD_GRAYSCALE) for stem, path in job["images"].items()}
    points = {}
    for stem in job["images"]:
        with np.load(folder / f"sift-{stem}.npz") as f:
            points[stem] = f["points"]
    patches = {stem: torch.from_numpy(d.image_patches(pixels[stem], points[stem].astype(int))).to(dev) for stem in job["images"]}
    described = {}
    for stem in job["images"]:
        buf = io.BytesIO()
        np.savez(buf, points=points[stem])
        described[stem] = engine.described_points(buf.getvalue()).astype(np.float64)
        engine_template = np.load(io.BytesIO(engine.extract(cv2.imencode(".png", pixels[stem])[1].tobytes(), buf.getvalue())))
        described[stem + ":engine"] = engine_template

    # the training round: the job's 8 window pairs (stored view first), augmented once with a fixed generator
    def window(img, xy):
        x, y = int(round(xy[0])), int(round(xy[1]))
        return img[y - 16:y + 16, x - 16:x + 16]

    rb = job["round"]
    raw = np.stack([window(pixels[rb["reference"]], xy) for xy in rb["reference_xy"]] + [window(pixels[rb["probe"]], xy) for xy in rb["probe_xy"]])
    batch = torch.from_numpy(raw).to(dev).float().div(255).unsqueeze(1)
    aug = d.augment(batch, torch.Generator(device=dev).manual_seed(rb["seed"]))
    gen = torch.Generator(device=dev).manual_seed(rb["seed"])
    def draw(mean: float, std: float):
        return (mean + std * torch.randn(16, generator=gen, device=dev)).cpu().numpy()

    contrast, brightness, dx, dy, theta = draw(1, 0.05), draw(0, 0.05), draw(0, 1), draw(0, 1), draw(0, 7.5)
    for k in range(16):
        cv2.imwrite(str(folder / f"round-raw-{k:02d}.png"), raw[k])
        cv2.imwrite(str(folder / f"round-aug-{k:02d}.png"), (aug[k, 0].clamp(0, 1).cpu().numpy() * 255).round().astype(np.uint8))
    labels = torch.arange(8, device=dev).repeat(2)

    states = ["trained", "untrained"] + [str(s) for s in job["steps"]]
    results = {}
    for state in states:
        net = net_for(state)
        with torch.no_grad():
            desc = {stem: d.describe(net, patches[stem]).half().float() for stem in job["images"]}
            if state == "trained":
                for stem in job["images"]:
                    assert np.array_equal(desc[stem].half().cpu().numpy(), described[stem + ":engine"]), "describe differs from the engine"
            pairs_out = {}
            for name, (probe, reference) in job["pairs"].items():
                score = int(d.batched_scores(desc[probe], [desc[reference]])[0])
                pr, rr = engine.counted_pairs(desc[probe], desc[reference])
                assert len(pr) == score
                pairs_out[name] = {"score": score, "rows": np.column_stack((pr.numpy(), rr.numpy())).tolist()}
            q = job["question"]
            pa, ra = desc[q["probe"]][q["rows"]], desc[q["reference"]]
            dist = (pa * pa).sum(1)[:, None] - 2 * pa @ ra.T + (ra * ra).sum(1)[None, :]
            answer = dist.argmin(1).cpu().numpy()
            e = net(aug)
            loss = float(d.triplet_semihard_loss(labels, e))
            cross = (2 - 2 * e[:8] @ e[8:].T).clamp(min=0).cpu().numpy()
        results[state] = {"pairs": pairs_out, "answers": answer.tolist(), "round_loss": round(loss, 4), "round_cross": np.round(cross, 4).tolist()}
        print(f"state {state}: " + ", ".join(f"{k} {v['score']}" for k, v in pairs_out.items()) + f", loss {loss:.3f}", flush=True)
        if state == "trained":
            np.savez(folder / "cnn-trained.npz", **{stem: desc[stem].cpu().numpy() for stem in job["images"]})

    # the trained network's activations for the followed window, layer by layer (mean absolute value per map)
    fw = window(pixels[job["follow"]["image"]], job["follow"]["xy"]).astype(np.float32) / 255
    layers = []
    with torch.no_grad():
        h = torch.from_numpy(fw).to(dev)[None, None]
        for module in engine.net.features:
            h = module(h)
            if isinstance(module, torch.nn.BatchNorm2d):
                layers.append(h[0].abs().cpu().numpy())
    for li, maps in enumerate(layers):
        tiles = [(255 * (m - m.min()) / (m.max() - m.min() + 1e-9)).round().astype(np.uint8) for m in maps[:16]]
        side, (hh, ww) = 4, tiles[0].shape
        mosaic = np.full((side * hh + side - 1, side * ww + side - 1), 255, np.uint8)
        for i, tile in enumerate(tiles):
            r, c = divmod(i, side)
            mosaic[r * (hh + 1):r * (hh + 1) + hh, c * (ww + 1):c * (ww + 1) + ww] = tile
        cv2.imwrite(str(folder / f"layer-{li}.png"), mosaic)
    with torch.no_grad():
        final = engine.net(torch.from_numpy(fw).to(dev)[None, None])[0].cpu().numpy()
    meta = {"version": engine.version, "states": results, "described": {stem: described[stem].round(1).tolist() for stem in job["images"]},
            "augmentation": [{"contrast": round(float(a), 4), "brightness": round(float(b), 4), "dx": round(float(x), 3), "dy": round(float(y), 3),
                              "theta": round(float(t), 3)} for a, b, x, y, t in zip(contrast, brightness, dx, dy, theta, strict=True)],
            "layers": [list(m.shape) for m in layers], "follow_numbers": np.round(final, 4).tolist()}
    (folder / "cnn.json").write_bytes(json.dumps(meta).encode())
    print(f"Pore CNN: {len(states)} states")


if __name__ == "__main__":
    main(*sys.argv[1:3])
