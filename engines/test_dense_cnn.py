"""H74: Dense CNN's engine gives the research matcher's own templates and scores on synthetic images."""

import io
import struct
import subprocess

import numpy as np
import pytest

import protocol
from test_engines import ENGINES, ask, png, research_available, research_link, ridges


@pytest.mark.skipif(not research_available(), reason="the pinned research checkout is unavailable")
def test_dense_templates_and_scores_equal_the_research_matcher(tmp_path):
    link = research_link.load()
    if not link.gpu_python.exists() or "dense_model" not in link.files:
        pytest.skip("Dense CNN's runtime or model is unavailable")
    images = [png(ridges(seed=i)) for i in (1, 2)]
    for i, image in enumerate(images):
        (tmp_path / f"{i}.png").write_bytes(image)
    # An independent call of the research's matcher, not the engine.
    expected = tmp_path / "expected.py"
    expected.write_text('''import sys
from pathlib import Path
import cv2
from fpl3.dense import matcher
folder, model = Path(sys.argv[1]), sys.argv[2]
m = matcher.DenseMatcher(model)
described = [m.describe(cv2.imread(str(folder / f"{i}.png"), cv2.IMREAD_GRAYSCALE)) for i in range(2)]
for i, d in enumerate(described):
    (folder / f"{i}.npz").write_bytes(matcher.template_bytes(d))
(folder / "self.txt").write_text(str(m.compare(described[0], described[0])))
(folder / "other.txt").write_text(str(m.compare(described[1], described[0])))
''', encoding="utf-8")
    env = research_link.environment(link.gpu_python)
    subprocess.run([str(link.gpu_python), "-I", "-B", str(expected), str(tmp_path), str(link.files["dense_model"][0])],
                   env=env, capture_output=True, check=True, timeout=180)
    engine = subprocess.Popen([str(link.gpu_python), "-I", "-B", str(ENGINES / "dense_cnn.py")],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=None, env=env)
    try:
        ready, _ = protocol.read_message(engine.stdout)
        assert ready["ok"] and ready["algorithm"] == "dense-cnn" and ready["version"] == link.commit
        templates = []
        for i, image in enumerate(images):
            reply, parts = ask(engine, {"op": "extract"}, [image])
            assert reply["ok"]
            with np.load(io.BytesIO(parts[0]), allow_pickle=False) as got, np.load(tmp_path / f"{i}.npz") as want:
                assert got["descriptors"].dtype == np.float16 and got["descriptors"].shape[1] == 128
                assert all(np.array_equal(got[k], want[k]) for k in ("points", "coarse", "descriptors"))
            templates.append(parts[0])
        reply, parts = ask(engine, {"op": "compare", "view": True}, [templates[0], templates[0]])
        assert reply["ok"] and reply["score"] == int((tmp_path / "self.txt").read_text()) > 0
        pairs = list(struct.iter_unpack("<4f", parts[0]))
        assert reply["matches"] == reply["score"] == len(pairs) and all(p[:2] == p[2:] for p in pairs)
        reply, _ = ask(engine, {"op": "compare"}, [templates[1], templates[0]])
        assert reply["ok"] and reply["score"] == int((tmp_path / "other.txt").read_text())
        reply, _ = ask(engine, {"op": "extract"}, [png(np.full((500, 500), 200, np.uint8))])
        assert not reply["ok"]  # not a native 1000 by 1000 capture
    finally:
        engine.stdin.close()
        engine.wait(timeout=30)
