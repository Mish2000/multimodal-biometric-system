"""Stand-ins for the NFIQ 2 and OpenCV SIFT engines in the tests, speaking the engines' real protocol
(engines/protocol.py). A fake capture is b"FAKEPNG:q<score>:<finger><n>": its quality is the score (255 for
"not computed"), and two captures match (score 90) when their labels start with the same finger letter,
otherwise score 5. H71: OpenCV SIFT's engine also answers `compare_geometry`, SIFT + geometry's comparison of the
same templates (40 for the same finger letter, otherwise 2). H73: the quality engine also measures the print's
brightness, 128 unless the label sets it after the score (b"FAKEPNG:q64b200:A1"), and answers `brightness` alone.
H74: Dense CNN's templates hold their points, so its comparison returns the pairs it counts (80 for the same finger
letter, otherwise 4). H76: Dense CNN's engine keeps a 1:N gallery's templates (begin, search, hold, end, as the real
one); --log FILE appends a line per kept template and per search, so that a test can count what the server handed
over. H77: only Dense CNN is told that a capture is a probe ("probe": true in extract's header), and with --log each
of its extractions appends "extract probe" or "extract reference". Every research engine reports the pinned research
version (methods/research-pin.toml).

    python fake_engine.py quality|sift|pore|learned|dense
"""

import struct
import sys
import time
import tomllib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "engines"))
import protocol  # noqa: E402

KEYPOINTS = 3
PORE = sys.argv[1] == "pore"
LEARNED = sys.argv[1] == "learned"
DENSE = sys.argv[1] == "dense"
with open(Path(__file__).resolve().parents[3] / "methods" / "research-pin.toml", "rb") as pinned:
    VERSION = tomllib.load(pinned)["repository"]["commit"]


def label(data: bytes) -> tuple[int, str]:
    text = data.decode()
    assert text.startswith("FAKEPNG:q"), text
    measured, name = text[len("FAKEPNG:q"):].split(":", 1)
    return int(measured.partition("b")[0]), name


def brightness(data: bytes) -> float:
    """H73: the print's brightness, 128 unless the label sets it after the score: FAKEPNG:q64b200:A1."""
    label(data)
    return float(data.decode()[len("FAKEPNG:q"):].split(":", 1)[0].partition("b")[2] or 128)


def quality(_header, parts):
    score, _ = label(parts[0])
    valid = 0 <= score <= 100
    return {"score": score if valid else None, "valid": valid, "code": score, "brightness": brightness(parts[0])}, b""


def press(_header, parts):
    return {"brightness": brightness(parts[0])}, b""


def extract(_header, parts):
    hang = f"--hang-{_header['op']}"
    if hang in sys.argv:
        Path(sys.argv[sys.argv.index(hang) + 1]).write_text("extracting", encoding="utf-8")
        time.sleep(120)
    _, name = label(parts[0])
    assert DENSE or "probe" not in _header, "only Dense CNN describes a probe apart (H77)"
    if PORE:
        # As the real engine: the template, then where its pores are, float32 x, y (H22, flow 3).
        return {"keypoints": KEYPOINTS}, [b"PORE:" + name.encode(), struct.pack("<6f", 11, 21, 31, 41, 51, 61)]
    if LEARNED:
        assert parts[1] == b"PORE:" + name.encode(), "must use this capture's shared pores"
        return {}, b"LEARNED:" + name.encode()
    if DENSE:
        assert len(parts) == 1, "Dense CNN describes the capture alone"
        probe = _header.get("probe", False)
        assert isinstance(probe, bool), "the probe flag is a boolean"
        log(f"extract {'probe' if probe else 'reference'}")
        return {}, b"DENSE:" + name.encode()
    points = struct.pack("<6f", 10, 20, 30, 40, 50, 60)
    descriptors = bytes(range(KEYPOINTS * 128 % 256)) + bytes(KEYPOINTS * 128 - KEYPOINTS * 128 % 256)
    return {"keypoints": KEYPOINTS}, [b"TEMPLATE:" + name.encode(), points, descriptors]


def compare(_header, parts):
    if "--hang-compare" in sys.argv:
        Path(sys.argv[sys.argv.index("--hang-compare") + 1]).write_text("comparing", encoding="utf-8")
        time.sleep(120)
    view = _header.get("view") is True
    if PORE:
        assert len(parts) == 2 and all(part.startswith(b"PORE:") for part in parts)
    if LEARNED:
        assert len(parts) == (4 if view else 2) and all(part.startswith(b"LEARNED:") for part in parts[:2])
    if DENSE:
        assert len(parts) == 2 and all(part.startswith(b"DENSE:") for part in parts)
    probe, reference = (p.decode().split(":", 1)[1] for p in parts[:2])
    if LEARNED and view:
        # H44: the pores each Pore CNN template was described from, the probe's first.
        assert parts[2:] == [b"PORE:" + probe.encode(), b"PORE:" + reference.encode()], parts[2:]
    same, other = (30, 2) if LEARNED else (45, 3) if PORE else (80, 4) if DENSE else (90, 5)
    score = same if probe[0] == reference[0] else other
    reply = {"status": "ok", "reason": "", "score": score, "good": 12}
    if view:
        return {**reply, "matches": score}, struct.pack("<4f", 10, 20, 30, 40) * score
    return reply, b""


KEPT: dict[str, bytes] = {}
USED: set[str] = set()


def log(line: str) -> None:
    if "--log" in sys.argv:
        with open(sys.argv[sys.argv.index("--log") + 1], "a", encoding="utf-8") as f:
            f.write(line + "\n")


def begin(_header, _parts):
    assert DENSE
    USED.clear()
    return {}, b""


def hold(header, parts):
    assert DENSE and len(header["ids"]) == len(parts) and all(part.startswith(b"DENSE:") for part in parts)
    for key, part in zip(header["ids"], parts, strict=True):
        KEPT[key] = part
        USED.add(key)
        log(f"hold {key}")
    return {"kept": len(KEPT)}, b""


def search(header, parts):
    assert DENSE and len(parts) == 1 and parts[0].startswith(b"DENSE:") and header["workers"] >= 1
    missing = [key for key in header["ids"] if key not in KEPT]
    if missing:
        return {"missing": missing}, b""
    USED.update(header["ids"])
    log(f"search {len(header['ids'])}")
    return {"scores": [compare({}, [parts[0], KEPT[key]])[0]["score"] for key in header["ids"]]}, b""


def end(_header, _parts):
    assert DENSE
    for key in [key for key in KEPT if key not in USED]:
        del KEPT[key]
        log(f"drop {key}")
    return {"kept": len(KEPT)}, b""


def compare_geometry(header, parts):
    assert not PORE and not LEARNED and not DENSE and len(parts) == 2 and all(part.startswith(b"TEMPLATE:") for part in parts)
    probe, reference = (p.decode().split(":", 1)[1] for p in parts)
    score = 40 if probe[0] == reference[0] else 2
    reply = {"status": "ok", "score": score, "good": 50, "scale": 1.0, "rotation": 0.0}
    if header.get("view") is True:
        return {**reply, "matches": score}, struct.pack("<4f", 12, 22, 32, 42) * score
    return reply, b""


if sys.argv[1] == "quality":
    protocol.serve({"engine": "nfiq2", "version": "2.3.0", "model_hash": "fake"}, {"quality": quality, "brightness": press})
else:
    protocol.serve({"algorithm": "learned-pore" if LEARNED else "pore-sift" if PORE else "dense-cnn" if DENSE else "opencv-sift",
                    "version": VERSION},
                   {"extract": extract, "detect": extract, "compare": compare, "compare_geometry": compare_geometry,
                    "begin": begin, "search": search, "hold": hold, "end": end})
