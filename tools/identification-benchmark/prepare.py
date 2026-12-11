"""H75: the images and the plan of the 1:N benchmark on SD302, made in the research's project environment.

Only the research's 100 test subjects take part (its split C1: the other 100 trained Dense CNN or chose its
checkpoint). Twenty of them, chosen by the research's keyed hash, stay strangers: none of their fingers is enrolled,
and each of their plain impressions is searched. Each other subject's fingers are enrolled from three impressions,
as the system enrols three placements: the two rolled ones (U and V) and one plain one, the Morpho J where the finger
has it; a finger that has J and a second plain impression (R or Q) is searched with that one. Every image is cut or
padded to 1000 x 1000 around the print's centre, white outside it, without resampling (native 1000 ppi, the
research's D1). The images stay in RUN_DIR, which must be under the git-ignored local/.

    python tools/identification-benchmark/prepare.py RUN_DIR [--strangers 20]
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "methods"))

import research_link  # noqa: E402

SIZE = 1000
PLAIN = ("J", "R", "Q")  # the plain impressions, the one to enrol first


def centred(image, geometry, np):
    """A SIZE x SIZE window of the image whose centre is the print's (the centroid of its blocks with ridge texture),
    white where the window leaves the image."""
    area = geometry.print_area(image)
    rows, cols = np.nonzero(area)
    if len(rows):
        cy, cx = (rows.mean() + 0.5) * geometry.BLOCK, (cols.mean() + 0.5) * geometry.BLOCK
    else:
        cy, cx = image.shape[0] / 2, image.shape[1] / 2
    top, left = int(round(cy)) - SIZE // 2, int(round(cx)) - SIZE // 2
    out = np.full((SIZE, SIZE), 255, np.uint8)
    y0, x0 = max(top, 0), max(left, 0)
    y1, x1 = min(top + SIZE, image.shape[0]), min(left + SIZE, image.shape[1])
    out[y0 - top:y1 - top, x0 - left:x1 - left] = image[y0:y1, x0:x1]
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("run", type=Path)
    parser.add_argument("--strangers", type=int, default=20)
    args = parser.parse_args()
    run = args.run.resolve()
    if (ROOT / "local") not in run.parents:
        sys.exit("RUN_DIR must be under local/ (git-ignored): SD302 images never enter git")
    link = research_link.load()
    research_link.verify(link)
    sys.path.insert(0, str(link.repository / "src"))
    import cv2
    import numpy as np
    from fpl3.data.samples import development_subjects
    from fpl3.data.sampling import keyed_rank
    from fpl3.dense import geometry
    from fpl3.experiments.common import load_toml, read_images

    research_link.verify_package(link, geometry.__file__)
    protocol = load_toml("protocol.toml")
    seed, root = protocol["randomness"]["master_seed"], Path(protocol["dataset"]["root"])
    images = read_images()
    development, _ = development_subjects(images, seed, protocol["split"]["dev_fraction"])
    usable = [r for r in images if r["excluded"] == "0" and r["subject"] not in development]
    test = sorted({r["subject"] for r in usable})
    strangers = set(keyed_rank(test, seed, "identification-benchmark:strangers", str)[:args.strangers])
    by_finger: dict[tuple[str, int], dict[str, dict]] = defaultdict(dict)
    for r in usable:
        by_finger[(r["subject"], int(r["frgp"]))][r["set"]] = r

    gallery, probes, needed = [], [], {}
    for (subject, finger), sets in sorted(by_finger.items()):
        plains = [sets[code] for code in PLAIN if code in sets]
        if subject in strangers:
            for row in plains:
                probes.append({"image": row["image_id"], "subject": subject, "finger": finger, "set": row["set"],
                               "mated": False})
                needed[row["image_id"]] = row
            continue
        if not ({"U", "V"} <= sets.keys() and plains):
            continue  # three impressions are needed for an enrolment
        enrolled = [sets["U"], sets["V"], plains[0]]
        gallery.append({"subject": subject, "finger": finger, "images": [row["image_id"] for row in enrolled]})
        needed.update({row["image_id"]: row for row in enrolled})
        for row in plains[1:]:
            probes.append({"image": row["image_id"], "subject": subject, "finger": finger, "set": row["set"],
                           "mated": True})
            needed[row["image_id"]] = row

    folder = run / "images"
    folder.mkdir(parents=True, exist_ok=True)
    for count, (image_id, row) in enumerate(sorted(needed.items()), 1):
        target = folder / f"{image_id}.png"
        if not target.exists():
            image = cv2.imread(str(root / row["relpath"]), cv2.IMREAD_GRAYSCALE)
            if image is None:
                sys.exit(f"cannot read {row['relpath']}")
            cv2.imwrite(str(target), centred(image, geometry, np))
        if count % 500 == 0:
            print(f"  {count} of {len(needed)} images", flush=True)
    # The order in which they are enrolled, stage by stage: by the research's keyed hash, so that the first stage's
    # subjects are a fair sample (sorted IDs put subjects without a second plain impression first).
    enrolled_subjects = keyed_rank({entry["subject"] for entry in gallery}, seed, "identification-benchmark:order", str)
    plan = {"research_commit": link.commit, "size": SIZE, "test_subjects": len(test),
            "enrolled_subjects": enrolled_subjects, "strangers": sorted(strangers), "gallery": gallery, "probes": probes}
    (run / "plan.json").write_text(json.dumps(plan, indent=1), encoding="utf-8")
    mated = sum(p["mated"] for p in probes)
    print(f"{len(test)} test subjects: {len(enrolled_subjects)} enrolled with {len(gallery)} fingers, {len(strangers)}"
          f" strangers; {mated} searches of enrolled fingers, {len(probes) - mated} of strangers; {len(needed)} images")


if __name__ == "__main__":
    main()
