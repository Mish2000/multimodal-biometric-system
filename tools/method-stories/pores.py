"""H78: the data file of the stories of Pore SIFT and Pore CNN, computed with the system's engine code and the pinned
research on synthetic prints only, for the client (client/src/renderer/src/stories/pores/data/).

    python -I tools/method-stories/pores.py --set SET_DIR --example EXAMPLE_JSON --truth TRUTH_DIR --states STATES_DIR [--sample]

Run in the research project environment. SET_DIR holds a synthetic set (PNG images with their JSON descriptions, from
the local generator); EXAMPLE_JSON names the reference, the probe and the other finger, chosen by a rule fixed before
any method's result; TRUTH_DIR holds, for every print, the generator's own pores carried into it by the placement's map
(the generator replayed exactly), so the story can say which pairs join the same spot of skin and which pores are real;
STATES_DIR holds the saved states of the approved rerun of Pore CNN's second training (learned weights, local and out of
git), with its verify.json. With --sample the example's place among the set's sample of pairs is computed as well.

Pore SIFT runs in its own environment (pores_sift.py) and Pore CNN in the research's GPU environment (pores_cnn.py),
both through the system's engines; every score the story ends on is asserted equal to the engine's. Display images
are reduced from the native 1000 x 1000 ones; nothing is computed on them.
"""

from __future__ import annotations

import os

# numpy's linear algebra in this environment is MKL's; its Intel threading layer fails to load here (0xC06D007F)
os.environ.setdefault("MKL_THREADING_LAYER", "SEQUENTIAL")

import argparse  # noqa: E402
import datetime  # noqa: E402
import hashlib  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402
import subprocess  # noqa: E402
import sys  # noqa: E402
import tempfile  # noqa: E402
import tomllib  # noqa: E402
from pathlib import Path  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "engines"), str(ROOT / "methods"), str(Path(__file__).resolve().parent)]
OUT = ROOT / "client" / "src" / "renderer" / "src" / "stories" / "pores" / "data"
DISPLAY = 640
SCHEMA = 1
SPOT = 4.0          # px (0.10 mm): two detections are the same spot of skin when their places on the finger lie this close
ON_PORE = 3.0       # px (0.076 mm): a detection sits on a pore of the generator within this distance
FRESH_SEED = 20261213  # the untrained network's own initialisation (fixed with the storyboard)
ROUND_SEED = 20261213  # the training round: its pairs (keyed rank) and its augmentation's generator
ROUND_PURPOSE = "story-batch:20261213"
STATES = [0, 1, 10, 50, 100, 200, 300, 500, 700, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000]
THRESHOLDS = {  # the server's values and origins (migration biometric_0002); accepted above them
    "pore-sift": {"value": 37, "provisional": True, "origin": "the highest H10 different-finger score"},
    "learned-pore": {"value": 21, "provisional": True, "origin": "the highest H10 different-finger score"},
}
# Published aggregates the stories quote (not samples): docs/methods/learned-pore-descriptor.md and docs/research-projects.md
# of the pinned research, and its training record of the system's model.
PUBLISHED = {
    "source": "the research's docs/methods/learned-pore-descriptor.md (second training, plain vs plain test pairs, FAR 0.1 %)",
    "rxj": {"pore-sift": 77.9, "learned-pore": 95.1}, "qxj": {"pore-sift": 78.5, "learned-pore": 93.4},
    "rxj_pairs": [226, 29628], "training": {"windows": 1064023, "pores": 453149, "subjects": 80, "validation_subjects": 20},
}


def link():
    import research_link
    found = research_link.load()
    research_link.verify(found)
    import fpl3
    research_link.verify_package(found, fpl3.__file__)
    return found


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def r1(values) -> list:
    return np.round(np.asarray(values, np.float64), 1).tolist()


def bilinear(field: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    h, w = field.shape
    x = np.clip(x, 0, w - 1.001)
    y = np.clip(y, 0, h - 1.001)
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - x0, y - y0
    return ((1 - fx) * (1 - fy) * field[y0, x0] + fx * (1 - fy) * field[y0, x0 + 1]
            + (1 - fx) * fy * field[y0 + 1, x0] + fx * fy * field[y0 + 1, x0 + 1])


class Truth:
    """The generator's own pores in one print, and its map from the print to the finger (sampled every 8 px)."""

    def __init__(self, folder: Path, stem: str):
        with np.load(folder / f"{stem}.npz") as f:
            self.xy, self.index = f["xy"].astype(np.float64), f["master_index"]
            self.contact, self.dot = f["contact"], f["dot"]
            self.mx, self.my = f["map_x"].astype(np.float64), f["map_y"].astype(np.float64)

    def places(self, xy: np.ndarray) -> np.ndarray:
        """Each point's place on the finger (master canvas pixels)."""
        return np.column_stack((bilinear(self.mx, xy[:, 0] / 8, xy[:, 1] / 8), bilinear(self.my, xy[:, 0] / 8, xy[:, 1] / 8)))

    def pore_of(self, xy: np.ndarray) -> np.ndarray:
        """For each point, the generator pore within ON_PORE px (its master index), else -1."""
        d2 = ((xy[:, None, :] - self.xy[None, :, :]) ** 2).sum(-1)
        j = d2.argmin(1)
        return np.where(np.sqrt(d2[np.arange(len(xy)), j]) <= ON_PORE, self.index[j], -1)


def partners(ta: Truth, xa: np.ndarray, tb: Truth, xb: np.ndarray) -> np.ndarray:
    """For each probe point, the reference point at the same spot of skin (within SPOT px on the finger), else -1."""
    pa, pb = ta.places(xa), tb.places(xb)
    d2 = ((pa[:, None, :] - pb[None, :, :]) ** 2).sum(-1)
    j = d2.argmin(1)
    return np.where(np.sqrt(d2[np.arange(len(pa)), j]) <= SPOT, j, -1)


def sq(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    return (a * a).sum(1)[:, None] - 2 * a @ b.T + (b * b).sum(1)[None, :]


def centroid(pixels: np.ndarray) -> tuple[float, float]:
    """The print area's centre: the mean of its 16 px blocks with ridge texture (stage 1's rule)."""
    h, w = pixels.shape
    blocks = pixels[:h // 16 * 16, :w // 16 * 16].astype(np.float32).reshape(h // 16, 16, w // 16, 16).std(axis=(1, 3))
    ys, xs = np.nonzero(blocks > 12.0)
    return float((xs.mean() + 0.5) * 16), float((ys.mean() + 0.5) * 16)


def percentile(value: float, values) -> float:
    v = np.asarray(values, np.float64)
    return round(100.0 * (np.sum(v < value) + 0.5 * np.sum(v == value)) / len(v), 1)


def png(path: Path, image: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", image, [cv2.IMWRITE_PNG_COMPRESSION, 9])
    assert ok
    path.write_bytes(buf.tobytes())
    return path.name


def run(python: str, args: list[str], env_dir: str) -> None:
    env = dict(os.environ)
    base = Path(env_dir)
    env["PATH"] = os.pathsep.join(str(p) for p in (base, base / "Library" / "mingw-w64" / "bin", base / "Library" / "usr" / "bin",
                                                     base / "Library" / "bin", base / "Scripts", base / "bin")) + os.pathsep + env.get("PATH", "")
    env["MKL_THREADING_LAYER"] = "SEQUENTIAL"
    subprocess.run([python, "-I", *args], check=True, env=env, timeout=3600)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--set", required=True, type=Path)
    parser.add_argument("--example", required=True, type=Path)
    parser.add_argument("--truth", required=True, type=Path)
    parser.add_argument("--states", required=True, type=Path)
    parser.add_argument("--probe", type=Path, help="the determinism probe's report (two runs of 100 rounds from the start)")
    parser.add_argument("--sample", action="store_true")
    args = parser.parse_args()
    found = link()
    import sift_replica as R
    from fpl3.data.sampling import keyed_rank
    from fpl3.method import annotate
    with open(ROOT / "local" / "research.toml", "rb") as f:
        machine = tomllib.load(f)
    with open(found.repository / "configs" / "algorithms.toml", "rb") as f:
        pore_python = tomllib.load(f)["pore_sift"]["python"]
    example = json.loads(args.example.read_text(encoding="utf-8"))
    ref, prb, oth = example["example"]["reference"], example["example"]["probe"], example["other"]["probe"]
    stems = [ref, prb, oth]
    pairs = {"same": (prb, ref), "other": (oth, ref)}
    sample_pairs: list[tuple[str, str, str]] = []
    if args.sample:
        names = sorted(p.stem for p in args.set.glob("*_synthetic.png"))
        stems = sorted(set(stems) | set(names))
        fingers = sorted({int(s.split("_f")[1][:2]) for s in names})
        def s(n: int, t: int, p: int) -> str:
            return f"{names[0].split('_f')[0]}_f{n:02d}_s{t}_p{p}_synthetic"

        sample_pairs = [("across", s(n, 2, i), s(n, 1, j)) for n in fingers for i in (1, 2, 3) for j in (1, 2, 3)]
        sample_pairs += [("different", s(n, 2, 1), s(m, 1, 1)) for n in fingers for m in fingers if m != n]
    images = {stem: str(args.set / f"{stem}.png") for stem in stems}
    pixels = {stem: cv2.imread(images[stem], cv2.IMREAD_GRAYSCALE) for stem in stems}
    truth = {stem: Truth(args.truth, stem) for stem in stems}
    # the rerun is a sibling run of the system's model's training (same code, data, recipe and seed): verify.json says how
    # far its path matches the original's (the GPU's sums are not exactly repeatable); the story names it as a repeat
    verify = json.loads((args.states / "verify.json").read_text(encoding="utf-8"))
    rerun_record = json.loads((args.states / "training.json").read_text(encoding="utf-8"))
    probe = json.loads(args.probe.read_text(encoding="utf-8")) if args.probe else None

    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        # ---- Pore SIFT, in its environment ----
        settings = subprocess.run([sys.executable, "-I", "-B", str(ROOT / "engines" / "pore_sift.py"), "--settings"],
                                  capture_output=True, text=True, check=True, timeout=120).stdout
        (work / "settings.json").write_text(settings, encoding="utf-8")
        job = {"images": images, "heat": [ref], "pairs": [list(p) for p in pairs.values()] + [[a, b] for _, a, b in sample_pairs]}
        (work / "sift-job.json").write_bytes(json.dumps(job).encode())
        run(pore_python, [str(Path(__file__).with_name("pores_sift.py")), str(work / "settings.json"), str(work / "sift-job.json"), str(work)],
            str(Path(pore_python).parent))
        sift_rows = {(r["probe"], r["reference"]): r for r in json.loads((work / "sift-scores.json").read_text())["rows"]}
        sift = {}
        for stem in stems:
            with np.load(work / f"sift-{stem}.npz") as f:
                sift[stem] = (f["points"][:, ::-1].astype(np.float64), f["descriptors"].astype(np.float64))

        # ---- the detector against the generator's pores ----
        detector = {}
        for stem in (ref, prb, oth):
            xy = sift[stem][0]
            t = truth[stem]
            on = t.pore_of(xy)
            shifted = t.pore_of(xy + 40.0)
            visible = (t.contact > 0.5) & (np.nan_to_num(t.dot, nan=-99) > 12.0)
            found_ids = set(on[on >= 0].tolist())
            detector[stem] = {"spots": int(len(xy)), "on_pore": int(np.sum(on >= 0)), "chance_on_pore": int(np.sum(shifted >= 0)),
                              "visible_pores": int(visible.sum()), "visible_found": int(sum(i in found_ids for i in t.index[visible]))}

        # ---- the followed pore (rule fixed before any result: of the probe pores whose true pore is also detected in
        # the reference and whose window fits, the one nearest the probe print's centre) ----
        cx, cy = centroid(pixels[prb])
        pore_p, pore_r = truth[prb].pore_of(sift[prb][0]), truth[ref].pore_of(sift[ref][0])
        in_ref = {int(m): k for k, m in enumerate(pore_r) if m >= 0}
        def fits(xy) -> bool:
            return 16 <= xy[0] < 984 and 16 <= xy[1] < 984

        candidates = [k for k, m in enumerate(pore_p) if m >= 0 and int(m) in in_ref and fits(sift[prb][0][k]) and fits(sift[ref][0][in_ref[int(m)]])]
        follow = min(candidates, key=lambda k: math.hypot(sift[prb][0][k][0] - cx, sift[prb][0][k][1] - cy))
        follow_ref = in_ref[int(pore_p[follow])]
        d_follow = sq(sift[prb][1][follow:follow + 1], sift[ref][1])[0]
        order = np.argsort(d_follow)
        assert order[0] == follow_ref, "the followed pore's nearest SIFT description is not its twin"
        back = sq(sift[ref][1][follow_ref:follow_ref + 1], sift[prb][1])[0]
        back_order = np.argsort(back)
        rival = {"probe": int(follow), "twin": int(follow_ref), "nearest": [[int(i), float(d_follow[i])] for i in order[:8]],
                 "ratio": float(d_follow[order[0]] / d_follow[order[1]]), "median": float(np.median(d_follow)),
                 "back_nearest_is_probe": bool(back_order[0] == follow), "back_ratio": float(back[back_order[0]] / back[back_order[1]])}

        # ---- what SIFT sees around a pore: OpenCV's descriptor replayed (first octave 0, no doubling, angle -1, scale 2)
        # on the image Dahia's code describes (median blur 3, CLAHE clip 3), asserted equal to the stored values ----
        def dahia_base(stem):
            u8 = np.array(255 * (pixels[stem].astype(np.float32) / 255), dtype=np.uint8)
            u8 = cv2.createCLAHE(clipLimit=3).apply(cv2.medianBlur(u8, 3))
            s0 = math.sqrt(1.6 ** 2 - 0.5 ** 2)
            return u8, cv2.GaussianBlur(u8.astype(np.float32), (0, 0), s0, sigmaY=s0)

        clahe, base = dahia_base(prb)
        fx, fy = sift[prb][0][follow]
        dive = R.describe(base, float(fx), float(fy), -1.0, 2.0)
        assert np.array_equal(dive["final"], sift[prb][1][follow]), "the replica differs from Pore SIFT's descriptor"
        shares, equal = [], 0
        for k in [i for i, m in enumerate(pore_p) if m >= 0]:
            o = R.describe(base, float(sift[prb][0][k][0]), float(sift[prb][0][k][1]), -1.0, 2.0)
            equal += int(np.array_equal(o["final"], sift[prb][1][k]))
            px, py = np.asarray(o["c_rot"]) * o["hist_width"], np.asarray(o["r_rot"]) * o["hist_width"]
            w = np.asarray(o["mag"]) * np.asarray(o["w"])
            shares.append(float(w[np.hypot(px, py) <= 3.0].sum() / w.sum()))
        weight = np.asarray(dive["w"])
        wx, wy = np.asarray(dive["c_rot"]) * dive["hist_width"], np.asarray(dive["r_rot"]) * dive["hist_width"]
        centre_share = {"pores": len(shares), "replica_equal": equal, "median": round(float(np.median(shares)), 4),
                        "q1": round(float(np.percentile(shares, 25)), 4), "q3": round(float(np.percentile(shares, 75)), 4),
                        "weight_alone": round(float(weight[np.hypot(wx, wy) <= 3.0].sum() / weight.sum()), 4)}
        assert equal == len(shares)

        # ---- the research's own labels on the example pair (fpl3.method.annotate.register, unchanged) ----
        def features(image):
            keypoints, descriptors = cv2.SIFT_create().detectAndCompute(image, None)
            return np.float64([k.pt for k in keypoints]).reshape(-1, 2)[:, ::-1], descriptors

        pores_r_rc = sift[ref][0][:, ::-1].astype(int)
        index, positions, reg = annotate.register(pixels[ref], pixels[prb], features(pixels[ref]), features(pixels[prb]), pores_r_rc)
        lab_ref, lab_prb = sift[ref][0][index], positions[:, ::-1].astype(np.float64)
        lab_err = np.hypot(*(truth[ref].places(lab_ref) - truth[prb].places(lab_prb)).T)
        labels = {"reference": r1(lab_ref), "probe": r1(lab_prb), "right": (lab_err <= SPOT).tolist(), "stats": reg}

        # ---- the training round: 8 of those labels by a keyed rank, a fixed purpose ----
        ok = [i for i in range(len(index)) if fits(lab_ref[i]) and fits(lab_prb[i])]
        with open(found.repository / "configs" / "protocol.toml", "rb") as f:
            master_seed = tomllib.load(f)["randomness"]["master_seed"]
        chosen = keyed_rank(ok, master_seed, ROUND_PURPOSE, key=str)[:8]

        # ---- the pose that lays the new capture on the stored one: SIFT + geometry's for this pair (the engine's
        # compare_geometry, replayed for its model; the stories of stage 1 lay the same pair the same way) ----
        import opencv_sift as engine
        tp, tr = engine.extract_png(Path(images[prb]).read_bytes()), engine.extract_png(Path(images[ref]).read_bytes())
        matches = engine.mutual_matches(tp, tr)
        cv2.setRNGSeed(engine.GEOMETRY_SEED)
        model, mask = cv2.estimateAffinePartial2D(np.ascontiguousarray(matches[:, :2]), np.ascontiguousarray(matches[:, 2:]), method=cv2.RANSAC,
                                                  ransacReprojThreshold=engine.GEOMETRY_DISTANCE, maxIters=engine.GEOMETRY_ITERATIONS,
                                                  confidence=engine.GEOMETRY_CONFIDENCE)
        assert int(mask.sum()) == engine.compare_geometry(tp, tr)[0]["score"]
        pose = np.round(model, 10).tolist()

        # ---- the look-alike question: probe points whose same spot was detected in the reference ----
        part_sift = partners(truth[prb], sift[prb][0], truth[ref], sift[ref][0])
        q_sift = np.nonzero(part_sift >= 0)[0]
        d = sq(sift[prb][1][q_sift], sift[ref][1])
        sift_answer = d.argmin(1)

        # ---- Pore CNN, in the GPU environment ----
        cnn_job = {"images": images, "fresh_seed": FRESH_SEED, "checkpoints": str(args.states), "steps": STATES,
                   "pairs": {"same": list(pairs["same"]), "other": list(pairs["other"])} | {f"{g}:{a}:{b}": [a, b] for g, a, b in sample_pairs},
                   "round": {"reference": ref, "probe": prb, "seed": ROUND_SEED, "reference_xy": [lab_ref[i].tolist() for i in chosen],
                             "probe_xy": [lab_prb[i].tolist() for i in chosen]},
                   "follow": {"image": prb, "xy": sift[prb][0][follow].tolist()}}
        # the question's rows are the CNN template's rows (pores whose window fits): mapped from the described points
        described_points = {}
        for stem in (prb, ref, oth):
            xy = sift[stem][0]
            ok_rows = (xy[:, 0] >= 16) & (xy[:, 0] < 984) & (xy[:, 1] >= 16) & (xy[:, 1] < 984)
            described_points[stem] = np.nonzero(ok_rows)[0]
        cnn_p, cnn_r = sift[prb][0][described_points[prb]], sift[ref][0][described_points[ref]]
        part_cnn = partners(truth[prb], cnn_p, truth[ref], cnn_r)
        q_cnn = np.nonzero(part_cnn >= 0)[0]
        cnn_job["question"] = {"probe": prb, "reference": ref, "rows": q_cnn.tolist()}
        (work / "cnn-job.json").write_bytes(json.dumps(cnn_job).encode())
        gpu = machine["gpu_python"]
        run(gpu, [str(Path(__file__).with_name("pores_cnn.py")), str(work / "cnn-job.json"), str(work)], str(Path(gpu).parent))
        cnn = json.loads((work / "cnn.json").read_text())
        for stem in (prb, ref):
            assert np.allclose(np.asarray(cnn["described"][stem]), np.round(sift[stem][0][described_points[stem]], 1)), "rows differ"

        # ---- the engines' scores, and which counted pairs join the same spot ----
        def same_spot_flags(stem_a, xa, stem_b, xb) -> list[bool]:
            return (np.hypot(*(truth[stem_a].places(xa) - truth[stem_b].places(xb)).T) <= SPOT).tolist()

        def pore_flags(stem_a, xa, stem_b, xb) -> list[bool]:
            """Both ends on the same pore of the generator (a real pore found twice), not only the same spot."""
            ia, ib = truth[stem_a].pore_of(xa), truth[stem_b].pore_of(xb)
            return ((ia >= 0) & (ia == ib)).tolist()

        counted = {}
        for name, (a, b) in pairs.items():
            rows = np.asarray(sift_rows[(a, b)]["pairs"], np.float64).reshape(-1, 4)
            counted[f"pore-sift/{name}"] = {"score": sift_rows[(a, b)]["score"], "pairs": r1(rows),
                                            "same": same_spot_flags(a, rows[:, :2], b, rows[:, 2:]) if name == "same" else [False] * len(rows),
                                            "pore": pore_flags(a, rows[:, :2], b, rows[:, 2:]) if name == "same" else [False] * len(rows)}
            st = cnn["states"]["trained"]["pairs"][name]
            rr = np.asarray(st["rows"], int).reshape(-1, 2)
            xa = sift[a][0][described_points[a]][rr[:, 0]]
            xb = sift[b][0][described_points[b]][rr[:, 1]]
            counted[f"learned-pore/{name}"] = {"score": st["score"], "pairs": r1(np.column_stack((xa, xb))),
                                               "same": same_spot_flags(a, xa, b, xb) if name == "same" else [False] * len(rr),
                                               "pore": pore_flags(a, xa, b, xb) if name == "same" else [False] * len(rr)}

        # ---- the learning, state by state (round 0 is the rerun's start, 7,000 the state it kept = the system's model) ----
        progression = []
        def right_of(answers) -> int:
            return int(np.sum(np.asarray(answers) == part_cnn[q_cnn]))

        for state in ["untrained"] + [str(s) for s in STATES] + ["trained"]:
            st = cnn["states"][state]
            rows = np.asarray(st["pairs"]["same"]["rows"], int).reshape(-1, 2)
            xa, xb = cnn_p[rows[:, 0]], cnn_r[rows[:, 1]]
            flags = np.hypot(*(truth[prb].places(xa) - truth[ref].places(xb)).T) <= SPOT
            ia, ib = truth[prb].pore_of(xa), truth[ref].pore_of(xb)
            pores_found = (ia >= 0) & (ia == ib)
            progression.append({"state": state, "right": right_of(st["answers"]), "answers": st["answers"],
                                "score": st["pairs"]["same"]["score"], "same_spot": int(flags.sum()), "pore_pairs": int(pores_found.sum()),
                                "other": st["pairs"]["other"]["score"], "loss": st["round_loss"], "cross": st["round_cross"],
                                "counted": [[int(a), int(b), int(f), int(q)] for (a, b), f, q in zip(rows, flags, pores_found, strict=True)]})

        # ---- the sample (percentiles and the look-alike question on every pair across sittings) ----
        sample = None
        if args.sample:
            sample = {"rule": example.get("rule"), "pairs": {"across": 0, "different": 0}, "scores": {}, "accepted": {}}
            for method in ("pore-sift", "learned-pore"):
                vals = {"across": [], "different": []}
                for group, a, b in sample_pairs:
                    v = sift_rows[(a, b)]["score"] if method == "pore-sift" else cnn["states"]["trained"]["pairs"][f"{group}:{a}:{b}"]["score"]
                    vals[group].append(v)
                ex = counted[f"{method}/same"]["score"]
                ot = counted[f"{method}/other"]["score"]
                sample["scores"][method] = {"across_median": float(np.median(vals["across"])), "different_median": float(np.median(vals["different"])),
                                            "different_max": int(max(vals["different"])), "example_percentile": percentile(ex, vals["across"]),
                                            "other_percentile": percentile(ot, vals["different"])}
                thr = THRESHOLDS[method]["value"]
                sample["accepted"][method] = {"across": int(sum(v > thr for v in vals["across"])), "different": int(sum(v > thr for v in vals["different"]))}
                sample["pairs"] = {g: len(vals[g]) for g in vals}

        # ---- display images ----
        OUT.mkdir(parents=True, exist_ok=True)
        for old in OUT.glob("*.png"):
            old.unlink()
        files = {}
        for role, stem in (("reference", ref), ("probe", prb), ("other", oth)):
            files[role] = png(OUT / f"{role}.png", cv2.resize(pixels[stem], (DISPLAY, DISPLAY), interpolation=cv2.INTER_AREA))
        heat = np.load(work / f"heat-{ref}.npy")
        # stored as darkness (255 is 0, 0 is 1), so the stage tints it like any print: its strength is the probability
        files["heat"] = png(OUT / "heat.png", cv2.resize((255 - np.clip(heat * 255, 0, 255)).astype(np.uint8), (DISPLAY, DISPLAY), interpolation=cv2.INTER_AREA))
        fxi, fyi = int(round(fx)), int(round(fy))
        txi, tyi = (int(round(v)) for v in sift[ref][0][follow_ref])
        crop = pixels[ref][tyi - 80:tyi + 80, txi - 80:txi + 80]
        files["ppi1000"] = png(OUT / "ppi1000.png", crop)
        files["ppi500"] = png(OUT / "ppi500.png", cv2.resize(cv2.resize(crop, (80, 80), interpolation=cv2.INTER_AREA), (160, 160), interpolation=cv2.INTER_CUBIC))
        files["dive"] = png(OUT / "dive.png", clahe[fyi - 24:fyi + 25, fxi - 24:fxi + 25])
        def win(img, xy):
            return img[int(round(xy[1])) - 16:int(round(xy[1])) + 16, int(round(xy[0])) - 16:int(round(xy[0])) + 16]

        files["follow-probe"] = png(OUT / "follow-probe.png", win(pixels[prb], sift[prb][0][follow]))
        for k, (i, _) in enumerate(rival["nearest"]):
            files[f"near-{k}"] = png(OUT / f"near-{k}.png", win(pixels[ref], sift[ref][0][i]))
        for k in range(16):
            for kind in ("raw", "aug"):
                image = cv2.imread(str(work / f"round-{kind}-{k:02d}.png"), cv2.IMREAD_GRAYSCALE)
                files[f"round-{kind}-{k}"] = png(OUT / f"round-{kind}-{k:02d}.png", image)
        for li in range(len(cnn["layers"])):
            files[f"layer-{li}"] = png(OUT / f"layer-{li}.png", cv2.imread(str(work / f"layer-{li}.png"), cv2.IMREAD_GRAYSCALE))

        model = Path(found.files["learned_descriptor_model"][0])
        record = json.loads(model.with_name("training.json").read_text(encoding="utf-8"))
        data = {
            "schema": SCHEMA, "story": "pores", "display_side": DISPLAY, "native_side": 1000,
            "images": {role: {"file": files[role], "sha256": sha256(Path(images[stem])), "stem": stem,
                              "centre": list(centroid(pixels[stem]))} for role, stem in (("reference", ref), ("probe", prb), ("other", oth))},
            "files": files, "thresholds": THRESHOLDS,
            "example": {"rule": example.get("rule"), "stems": {"reference": ref, "probe": prb, "other": oth}, "sample": sample},
            "spots": {role: r1(sift[stem][0]) for role, stem in (("reference", ref), ("probe", prb), ("other", oth))},
            "detector": detector, "spot_px": SPOT, "on_pore_px": ON_PORE, "pose": pose,
            "follow": {"probe": int(follow), "twin": int(follow_ref), "xy": r1(sift[prb][0][follow]), "twin_xy": r1(sift[ref][0][follow_ref]),
                       "rule": "of the probe pores whose generator pore is also detected in the reference and whose windows fit, the one nearest the probe print's centre"},
            "rival": rival,
            "dive": {"hist_width": dive["hist_width"], "radius": dive["radius"],
                     "samples": [[round(float(c * dive["hist_width"]), 2), round(float(r * dive["hist_width"]), 2), round(float(a), 1), round(float(m * w), 4)]
                                 for c, r, a, m, w in zip(dive["c_rot"], dive["r_rot"], dive["ori"], dive["mag"], dive["w"], strict=True)],
                     "raw": [round(float(v), 4) for v in dive["raw"]], "threshold": float(dive["threshold"]), "final": [int(v) for v in dive["final"]],
                     "centre_share": centre_share},
            "question": {"sift": {"rows": q_sift.tolist(), "partner": part_sift[q_sift].tolist(), "answer": sift_answer.tolist(),
                                  "right": int(np.sum(sift_answer == part_sift[q_sift]))},
                         "cnn": {"probe_rows": described_points[prb].tolist(), "reference_rows": described_points[ref].tolist(),
                                 "rows": q_cnn.tolist(), "partner": part_cnn[q_cnn].tolist()}},
            "counted": counted, "labels": labels, "round": {"chosen": [int(i) for i in chosen], "augmentation": cnn["augmentation"], "seed": ROUND_SEED},
            "progression": progression, "states": STATES, "layers": cnn["layers"], "follow_numbers": cnn["follow_numbers"],
            "record": {"loss": [[e["step"], round(e["loss"], 4)] for e in record["log"] if "loss" in e],
                       "validation": [[e["step"], round(e["validation_eer"], 5)] for e in record["log"] if "validation_eer" in e],
                       "best": record["best_validation_eer"], "kept": 7000, "args": record["args"]},
            "rerun": {"probe": probe, "loss_100": verify["loss_100"], "loss_max_abs_diff": verify["loss_max_abs_diff"], "eer_identical": verify["eer_identical"],
                      "eer": [[int(k), round(v, 5)] for k, v in sorted(((int(k), v) for k, v in verify["eer_rerun"].items()))],
                      "best": rerun_record["best_validation_eer"],
                      "kept": min((e["step"] for e in rerun_record["log"] if "validation_eer" in e and e["validation_eer"] == rerun_record["best_validation_eer"]), default=None),
                      "state_7000_vs_model_max_abs_diff": verify["step_7000_vs_pinned_max_abs_diff"],
                      "loss": [[e["step"], round(e["loss"], 4)] for e in rerun_record["log"] if "loss" in e]},
            "published": PUBLISHED,
            "sources": {
                "prints": "the local synthetic generator, set C, by the stage 1 rule (example.json)",
                "truth": "the generator's own pores and maps, replayed exactly (TRUTH_DIR)",
                "spots, scores, pairs": "engines/pore_sift.py (PoreSift) and engines/learned_pore.py (LearnedPore), unchanged",
                "heat": "the survey detector's probability before NMS (PoreSift.model)",
                "dive": "sift_replica.describe, asserted equal to Pore SIFT's stored 128 values",
                "labels": "fpl3.method.annotate.register of the pinned research, unchanged",
                "states": "the approved rerun of Pore CNN's second training: verify.json shows identical validation EERs and a state at round 7,000 equal to the pinned model",
                "round": "fpl3.method.descriptor.augment and triplet_semihard_loss on 8 label pairs chosen by keyed rank (purpose story-batch:20261213)",
                "record": "the research's runs/method/repeat/training.json (validation on 20 subjects, whole-print UxV EER)",
            },
            "provenance": {"research_commit": found.commit, "learned_model_sha256": found.files["learned_descriptor_model"][1],
                           "opencv": cv2.__version__, "numpy": np.__version__, "builder": "tools/method-stories/pores.py",
                           "commit": subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip() or None,
                           "built": datetime.date.today().isoformat()},
        }
        (OUT / "story.json").write_bytes(json.dumps(data, separators=(",", ":")).encode())
        size = sum(p.stat().st_size for p in OUT.iterdir())
        print(f"pores story: Pore SIFT {counted['pore-sift/same']['score']} and {counted['pore-sift/other']['score']}, "
              f"Pore CNN {counted['learned-pore/same']['score']} and {counted['learned-pore/other']['score']}; "
              f"{len(progression)} states; {size / 1024:.0f} KB in {OUT}")


if __name__ == "__main__":
    main()
