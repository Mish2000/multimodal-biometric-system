"""Fingerprint enrolment (H6, H7, H15, H25, H33).

The user chooses a finger and places it on the scanner, lifting it between placements. Every capture
passes H7's checks in the scanner and NFIQ 2's quality minimum here; a capture below it is not kept and
the finger is placed again. A kept capture gets its OpenCV SIFT template, and every pair of kept captures
is compared (the later one as probe, the earlier as reference, as in H10) by SIFT + geometry, on those
templates (H72; OpenCV SIFT's count until then). The enrolment keeps three captures whose three pairs are
all above SIFT + geometry's threshold (H15); when no three do, one more placement is asked for. OpenCV
SIFT's own count of the three is shown beside the other methods'. The kept captures and their templates
are sealed, each bound to its row and its subject (H25); a new enrolment of the same finger replaces the
old one, which stays.

The data the template screen shows is sent once, from memory, to the user who enrols; no stored template
is opened for it, since only the engines read templates (H14). Since flow 3 of H22 (2026-11-30) the stream
also says when a capture is being checked, which three placements matched, and, with the saved enrolment,
where Pore SIFT found the pores of each kept capture.
"""

from __future__ import annotations

import base64
import itertools
import json
import logging
import math
import os
import struct
import threading
import time
import uuid
from collections.abc import AsyncGenerator, Awaitable, Callable, Mapping, Sequence
from contextlib import aclosing
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import cast

import anyio
from sqlalchemy import CursorResult, delete, select, update
from sqlalchemy.orm import Session as DbSession
from starlette.concurrency import run_in_threadpool

from . import keys as keyring
from .config import REPOSITORY, Config, learned_python, pore_python, research_python
from .db import Databases, account_gone
from .engines import Engine, EngineError, Scanner, ScannerError, ScannerRun, conda_environment
from .keys import Keys
from .models import Algorithm, Attempt, Enrolment, Sample, Template, sealed_data, threshold_changed

logger = logging.getLogger("mbs.fingerprint")
FINGERPRINT = "fingerprint"
OPENCV_SIFT = "opencv-sift"
SIFT_GEOMETRY = "sift-geometry"  # H71: the system's own comparison of OpenCV SIFT's templates
PORE_SIFT = "pore-sift"
LEARNED_PORE = "learned-pore"
DENSE_CNN = "dense-cnn"  # H74: the research's learned dense descriptor
METHODS = (OPENCV_SIFT, SIFT_GEOMETRY, PORE_SIFT, LEARNED_PORE, DENSE_CNN)  # what 1:1 and 1:N accept
# H72: the method that checks an enrolment's placements are one finger (H33): SIFT + geometry, at its own threshold.
# No pair of different fingers within one sitting passed it in H70, where OpenCV SIFT's count let two through.
REFEREE = SIFT_GEOMETRY
PLACEMENTS = 3  # H6, H9, H15
QUALITY_MINIMUM = 35  # NFIQ 2.3, provisional (H33): none of the researcher's 40 captures scored below it
# H73: the print's brightness (the quality engine's mean gray of its textured blocks, 0 black to 255 white) shows the
# press: a firmer press gives a darker print. An enrolment keeps a placement only between these, and a rejected 1:1
# verification whose print is this far from the enrolment's says how to press. Provisional, from H70 (one person,
# 50 verifications on the HiScan PRO): every rejection there came from a press far from the enrolment's.
PRESS_DARKEST, PRESS_FAINTEST = 90.0, 180.0
PRESS_GAP = 45.0
MOST_KEPT = 6  # placements kept while looking for three that match each other (H33)
MOST_CAPTURES = 12  # captures, kept or not, in one enrolment (H33)
FINGER_WAIT_S = 60
LIFT_WAIT_S = 30
PORE_METHODS = (PORE_SIFT, LEARNED_PORE)  # templates an enrolment makes besides OpenCV SIFT's, when set up (H38, H39)
# H74: every template an enrolment makes besides OpenCV SIFT's, when set up; a missing one is made on first use.
EXTRA_METHODS = (*PORE_METHODS, DENSE_CNN)
CAPTURE_REUSE = timedelta(minutes=10)  # H59: how long, from the capture, it may be compared again
SEARCH_RESERVE = 2  # H76: logical processors a search leaves to the server, the database and the client


def machine_workers() -> int:
    """H76: a 1:N search's CPU workers, one per logical processor of this computer less the reserve, at least one
    (H41 and H42 had four on every computer)."""
    return max(1, (os.cpu_count() or 1) - SEARCH_RESERVE)


@dataclass
class Kept:
    placement: int
    captured_at: datetime
    png: bytes
    checks: list
    quality: int
    template: bytes
    keypoints: int
    points: bytes  # float32 x, y per keypoint, for the template screen
    descriptors: bytes  # uint8, 128 per keypoint


@dataclass
class FingerprintService:
    scanner: Scanner
    quality: Engine
    sift: Engine
    quality_minimum: int = QUALITY_MINIMUM
    pore: Engine | None = None  # H38: the research's separate Pore SIFT runtime
    learned: Engine | None = None  # H39: Pore CNN, in its research runtime
    dense: Engine | None = None  # H74: Dense CNN, in the same GPU research runtime
    search_workers: int = field(default_factory=machine_workers)  # H76: the CPU methods' processes in a 1:N search
    scanner_lock: threading.Lock = field(default_factory=threading.Lock)  # one capture at a time (H33, H35, H41)
    _search_peers: dict[str, list[Engine]] = field(default_factory=dict)

    def search_engines(self, algorithm: str = OPENCV_SIFT) -> list[Engine]:
        """H41, H42, H76: one CPU worker per search worker of this computer, or one GPU runtime, under the shared
        capture lock."""
        engine = engine_for(self, algorithm)
        if engine is None:
            raise EngineError("method is unavailable")
        if algorithm in (LEARNED_PORE, DENSE_CNN):  # one GPU runtime each
            return [engine]
        key = template_code(algorithm)  # H71: both SIFT comparisons share the OpenCV SIFT processes
        if key not in self._search_peers:
            self._search_peers[key] = [engine.peer() for _ in range(max(0, self.search_workers - 1))]
        return [engine, *self._search_peers[key]]

    def warm_up(self) -> None:
        """Start both engines in the background, so the first enrolment does not wait for them."""
        def start():
            for engine in (self.quality, self.sift):
                try:
                    engine.start()
                except EngineError:
                    pass  # reported when an enrolment needs it
        threading.Thread(target=start, daemon=True).start()

    def close(self) -> None:
        self.quality.close()
        self.sift.close()
        if self.pore is not None:
            self.pore.close()
        if self.learned is not None:
            self.learned.close()
        if self.dense is not None:
            self.dense.close()
        for peers in self._search_peers.values():
            for engine in peers:
                engine.close()


def from_config(config: Config) -> tuple[FingerprintService | None, str]:
    """The service with this machine's scanner, engines and NFIQ 2 build, or None and what is missing."""
    python = research_python()
    missing = [name for name, ok in (
        ("scanner_driver_dir in local/server.toml", config.scanner_driver_dir and config.scanner_driver_dir.exists()),
        ("the built ScannerCapture.exe", config.scanner_exe.exists()),
        ("nfiq2_bin in local/server.toml", config.nfiq2_bin and (config.nfiq2_bin / "Nfiq2Api.dll").exists()),
        ("project_python in local/research.toml", python and python.exists()),
    ) if not ok]
    if missing:
        return None, "missing: " + ", ".join(missing)
    assert python is not None  # checked above
    env = conda_environment(python)
    engines = REPOSITORY / "engines"
    pore = pore_python()
    learned = learned_python()
    return FingerprintService(
        scanner=Scanner([str(config.scanner_exe), "oem-acquire", "--driver-dir", str(config.scanner_driver_dir)]),
        quality=Engine("nfiq2", [str(python), "-I", str(engines / "nfiq2_quality.py"), str(config.nfiq2_bin)], env),
        sift=Engine(OPENCV_SIFT, [str(python), "-I", str(engines / "opencv_sift.py")], env),
        pore=Engine(PORE_SIFT, [str(pore), "-I", "-B", str(engines / "pore_sift.py"), str(python)], conda_environment(pore))
             if pore and pore.exists() else None,
        learned=Engine(LEARNED_PORE, [str(learned), "-I", "-B", str(engines / "learned_pore.py")],
                       conda_environment(learned)) if pore and pore.exists() and learned and learned.exists() else None,
        dense=Engine(DENSE_CNN, [str(learned), "-I", "-B", str(engines / "dense_cnn.py")], conda_environment(learned))
              if learned and learned.exists() else None,
    ), ""


def _db(engine) -> DbSession:
    return DbSession(engine, expire_on_commit=False)


def enrolled_fingers(databases: Databases, subject: uuid.UUID) -> list[int]:
    with _db(databases.biometric) as db:
        rows = db.scalars(select(Enrolment.finger).where(Enrolment.subject_id == subject, Enrolment.modality == FINGERPRINT,
                                                         Enrolment.replaced_at.is_(None)).order_by(Enrolment.finger))
        return [finger for finger in rows if finger is not None]  # always set for fingerprints


def methods(databases: Databases, service: FingerprintService | None) -> list[dict]:
    """H38: only implemented methods are offered. Their decision settings come from the database."""
    with _db(databases.biometric) as db:
        catalog = []
        for code in (OPENCV_SIFT, SIFT_GEOMETRY, DENSE_CNN, LEARNED_PORE, PORE_SIFT):
            algorithm = db.get(Algorithm, code)
            if algorithm is not None:
                catalog.append({"code": code, "threshold": algorithm.threshold,
                                "threshold_provisional": algorithm.threshold_provisional,
                                "threshold_origin": algorithm.threshold_origin,
                                "threshold_changed_at": threshold_changed(algorithm),  # H63
                                "available": service is not None and engine_for(service, code) is not None})
        return catalog


def template_code(code: str) -> str:
    """H71: the method whose stored templates a method compares. SIFT + geometry compares OpenCV SIFT's own
    templates, so it needs no template of its own and every enrolment has them."""
    return OPENCV_SIFT if code == SIFT_GEOMETRY else code


def compare_operation(code: str) -> str:
    """H71: the engine operation that scores a method's comparison; the research's methods use `compare`."""
    return "compare_geometry" if code == SIFT_GEOMETRY else "compare"


def engine_for(service: FingerprintService, code: str) -> Engine | None:
    """H39: the selected descriptor's runtime; Pore CNN extraction also needs the shared detector. H71: SIFT +
    geometry runs in OpenCV SIFT's engine."""
    if code in (OPENCV_SIFT, SIFT_GEOMETRY):
        return service.sift
    if code == PORE_SIFT:
        return service.pore
    if code == LEARNED_PORE and service.pore is not None:
        return service.learned
    if code == DENSE_CNN:
        return service.dense
    return None


def detect_pores(service: FingerprintService, png: bytes) -> bytes:
    """H39: the shared detector's points for one capture, without computing SIFT descriptors."""
    engine = engine_for(service, LEARNED_PORE)
    if engine is None:
        raise EngineError("method is unavailable")
    pore = service.pore
    assert pore is not None  # engine_for finds Pore CNN only with the shared detector
    if pore.start()["version"] != engine.start()["version"]:
        raise EngineError("detector and descriptor versions differ")
    _, detected = pore.request({"op": "detect"}, [png])
    if not detected or not detected[0]:
        raise EngineError("missing pore coordinates")
    return detected[0]


def extract_native(service: FingerprintService, code: str, png: bytes, pores: bytes | None = None,
                   probe: bool = False) -> bytes:
    """H39: reuse Pore SIFT's points when present, otherwise detect once without computing SIFT. H77: `probe` for
    a capture compared as the probe (1:1, 1:N, the combined test), never one kept as a reference."""
    return extract_native_with_points(service, code, png, pores, probe)[0]


def extract_native_with_points(service: FingerprintService, code: str, png: bytes, pores: bytes | None = None,
                               probe: bool = False) -> tuple[bytes, bytes | None]:
    """The native template, and for Pore SIFT also where it found the pores, as little-endian float32 x, y in
    the capture's pixels (H22, flow 3: the template screen draws them); None when the engine sends none.
    H77: Dense CNN describes a probe at the 16 px grid points a comparison reads, a quarter of its windows."""
    engine = engine_for(service, code)
    if engine is None:
        raise EngineError("method is unavailable")
    parts = [png]
    if code == LEARNED_PORE:
        if pores is None:
            pores = detect_pores(service, png)
        parts.append(pores)
    _, native = engine.request({"op": "extract", "probe": True} if probe and code == DENSE_CNN else {"op": "extract"},
                               parts)
    if not native or not native[0]:
        raise EngineError("missing native template")
    points = native[1] if code == PORE_SIFT and len(native) > 1 else None
    if points is not None and len(points) % 8:
        raise EngineError("malformed pore coordinates")
    return native[0], points


def match_pairs(reply: dict, parts: list[bytes], score: int) -> bytes:
    """H43, H44, H45: exactly one native-coordinate pair per point or pore counted in the score."""
    if type(reply.get("matches")) is not int or reply["matches"] != score or len(parts) != 1 or len(parts[0]) != score * 16:
        raise EngineError("invalid match illustration")
    if any(not math.isfinite(value) or not 0 <= value < 1000
           for pair in struct.iter_unpack("<4f", parts[0]) for value in pair):
        raise EngineError("invalid match coordinates")
    return parts[0]


def comparison_score(result: dict) -> int:
    """H10, H35, H39: defined comparison failures score zero; invalid replies are technical errors."""
    if result.get("status") not in ("ok", "failure"):
        raise EngineError("invalid comparison status")
    value = 0 if result["status"] == "failure" else result.get("score")
    if (isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0
            or int(value) != value):
        raise EngineError("invalid comparison score")
    return int(value)


def delete_finger(databases: Databases, subject: uuid.UUID, finger: int) -> bool:
    """H34: the user deletes a finger's enrolment. Every enrolment of that finger, the current one and those
    it replaced, is erased with its sealed captures and templates; False when the finger is not enrolled."""
    with _db(databases.biometric) as db, db.begin():
        # H42: preparation holds the enrolment before writing templates. Take the same lock before deleting samples.
        rows = db.execute(select(Enrolment.id, Enrolment.replaced_at).where(
            Enrolment.subject_id == subject, Enrolment.modality == FINGERPRINT, Enrolment.finger == finger
        ).order_by(Enrolment.id).with_for_update()).all()
        if not any(replaced_at is None for _, replaced_at in rows):
            return False
        enrolments = [enrolment_id for enrolment_id, _ in rows]
        samples = select(Sample.id).where(Sample.enrolment_id.in_(enrolments))
        db.execute(delete(Template).where(Template.sample_id.in_(samples)))
        db.execute(delete(Sample).where(Sample.enrolment_id.in_(enrolments)))
        db.execute(delete(Enrolment).where(Enrolment.id.in_(enrolments)))
    return True


def best_three(kept: Sequence[object], scores: Mapping[tuple[int, int], float], threshold: float) -> tuple[int, int, int] | None:
    """Three kept captures whose three pairs are all above the threshold (H15): of those, the three with the
    highest lowest score, and the earliest when equal. `scores` holds (earlier, later) indexes into `kept`."""
    best: tuple[int, int, int] | None = None
    best_low: float | None = None
    for trio in itertools.combinations(range(len(kept)), 3):
        values = [scores[pair] for pair in itertools.combinations(trio, 2) if pair in scores]
        if len(values) < 3 or any(v <= threshold for v in values):
            continue
        if best_low is None or min(values) > best_low:
            best, best_low = trio, min(values)
    return best


def base64_text(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def _check(name: str, passed: bool, detail: str, **extra) -> dict:
    return {"name": name, "passed": passed, "detail": detail, **extra}


async def enrol(service: FingerprintService, databases: Databases, keys: Keys, subject: uuid.UUID,
                finger: int) -> AsyncGenerator[dict, None]:
    """The enrolment as a series of events for the client; it ends with `saved` or `failed`."""
    if not service.scanner_lock.acquire(blocking=False):
        yield {"type": "failed", "error": "scanner_busy"}
        return
    run = ScannerRun()
    try:
        async for event in _enrol(service, databases, keys, subject, finger, run):
            yield event
    except Exception as error:
        logger.exception("fingerprint enrolment failed")
        yield {"type": "failed", "error": "account_deleted" if account_gone(error) else "unexpected"}
    finally:
        run.cancel()  # the client went away or the enrolment ended: no scanner run outlives it
        service.scanner_lock.release()


def _quiet(_header: dict) -> None:
    """The scanner's own progress (frames without a finger) is not forwarded."""


async def acquire(service: FingerprintService, wait: str, run: ScannerRun) -> tuple[dict, bytes | None]:
    """H35: a disconnect must interrupt a blocking scanner wait, then finish its cleanup before another
    operation takes the scanner. Used by both enrolment and verification."""
    started, finished = threading.Event(), threading.Event()

    def capture():
        started.set()
        try:
            seconds = FINGER_WAIT_S if wait == "finger" else LIFT_WAIT_S
            return service.scanner.acquire(wait, seconds, _quiet, run)
        finally:
            finished.set()

    try:
        return await anyio.to_thread.run_sync(capture, abandon_on_cancel=True)
    finally:
        if not finished.is_set():
            run.cancel()
            if started.is_set():
                with anyio.CancelScope(shield=True):
                    await anyio.to_thread.run_sync(finished.wait)


async def acquire_finger(service: FingerprintService, run: ScannerRun) -> tuple[dict, bytes]:
    """The next capture of a finger: the capture tool sends an image with every finger it reports (H33)."""
    header, png = await acquire(service, "finger", run)
    if png is None:
        raise ScannerError("scanner_failed")
    return header, png


def capture_quality(service: FingerprintService, header: dict, png: bytes) -> tuple[int | None, list[dict]]:
    """H33, H35: the same quality gate for every capture. Invalid NFIQ values never pass. H73: the quality check also
    carries the print's brightness, which gates only an enrolment's placements."""
    reply, _ = service.quality.request({"op": "quality"}, [png])
    score = reply.get("score")
    if not (reply.get("valid") is True and type(score) is int and 0 <= score <= 100):
        score = None
    quality = _check("quality", score is not None and score >= service.quality_minimum,
                     f"NFIQ 2 score {score if score is not None else 'not computed'} "
                     f"(at least {service.quality_minimum})", score=score, brightness=brightness_of(reply))
    return score, [*header.get("checks", []), quality]


def brightness_of(reply: dict) -> float | None:
    """H73: the print's brightness as the quality engine answered it; None when it found no print or sent none, and a
    value that is not a gray level is the engine's failure."""
    value = reply.get("brightness")
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value) or not 0 <= value <= 255:
        raise EngineError("invalid brightness")
    return float(value)


def _press_check(brightness: float, passed: bool) -> dict:
    return _check("press", passed, f"print brightness {brightness:.0f} (between {PRESS_DARKEST:.0f} and "
                                   f"{PRESS_FAINTEST:.0f})", brightness=brightness)


def press_advice(brightness: float | None) -> str | None:
    """H73: how an enrolment's placement should be pressed again: lighter for a very dark print, firmer for a very faint
    one, None inside the range or when the brightness is not known."""
    if brightness is None:
        return None
    if brightness < PRESS_DARKEST:
        return "lighter"
    return "firmer" if brightness > PRESS_FAINTEST else None


def press_hint(service: FingerprintService, probe: bytes, enrolled: bytes) -> dict | None:
    """H73: after a rejected 1:1 verification, how the press differed from the enrolment's: the brightness of the new
    capture and of the enrolment's capture the result shows, when they are more than PRESS_GAP apart."""
    values = []
    for data in (probe, enrolled):
        reply, _ = service.quality.request({"op": "brightness"}, [data])
        values.append(brightness_of(reply))
    probe_value, enrolled_value = values
    if probe_value is None or enrolled_value is None or abs(probe_value - enrolled_value) <= PRESS_GAP:
        return None
    return {"advice": "lighter" if probe_value < enrolled_value else "firmer", "brightness": probe_value,
            "enrolment": enrolled_value}


@dataclass
class NewCapture:
    """The capture that `capture_new` kept: its PNG, its checks, when it was taken, and the clock its attempt's
    duration starts from (H35)."""
    png: bytes = b""
    checks: list[dict] = field(default_factory=list)
    at: datetime = field(default_factory=lambda: datetime.now(UTC))
    started: float = 0.0


async def capture_new(service: FingerprintService, run: ScannerRun, capture: NewCapture,
                      refused: Callable[[str], Exception],
                      quality: Callable[[dict, bytes], Awaitable[tuple[int | None, list[dict]]]]) -> AsyncGenerator[dict, None]:
    """H35, H41, H60: the finger is placed and its capture checked by NFIQ 2; a refused capture is lifted and placed
    again, at most MOST_CAPTURES times. Verification, identification and the combined test share it; `quality` runs
    the check as the caller runs its engines."""
    for number in range(1, MOST_CAPTURES + 1):
        yield {"type": "place", "capture": number, "maximum": MOST_CAPTURES}
        header, png = await acquire_finger(service, run)
        capture.at, capture.started = datetime.now(UTC), time.perf_counter()
        yield {"type": "checking"}
        score, checks = await quality(header, png)
        capture.png, capture.checks = png, checks
        if checks[-1]["passed"]:
            yield {"type": "captured", "image": base64_text(png), "checks": checks}
            return
        yield {"type": "rejected", "image": base64_text(png), "checks": checks, "score": score,
               "minimum": service.quality_minimum}
        if number == MOST_CAPTURES:
            raise refused("too_many_captures")
        yield {"type": "lift"}
        await acquire(service, "lift", run)


def _counted(service: FingerprintService, code: str, method: dict, chosen: Sequence[Kept]) -> dict:
    """H72: a method's count of the kept placements on their OpenCV SIFT templates, each later one against each earlier,
    for the template screen beside the check's own."""
    pairs = []
    for a, b in itertools.combinations(range(len(chosen)), 2):
        reply, _ = service.sift.request({"op": compare_operation(code)}, [chosen[b].template, chosen[a].template])
        value = comparison_score(reply)
        pairs.append({"probe": chosen[b].placement, "reference": chosen[a].placement, "score": value,
                      "accepted": value > method["threshold"]})
    return {"algorithm": code, "threshold": method["threshold"], "threshold_provisional": method["threshold_provisional"],
            "pairs": pairs}


async def _enrol(service, databases, keys, subject, finger, run) -> AsyncGenerator[dict, None]:
    # The thresholds are read once, at the start: an administrator's change (H63) applies to the next enrolment.
    catalog = {method["code"]: method for method in await run_in_threadpool(methods, databases, service)}
    referee = catalog[REFEREE]
    threshold = referee["threshold"]
    yield {"type": "started", "finger": finger, "placements": PLACEMENTS, "quality_minimum": service.quality_minimum,
           "threshold": threshold, "referee": REFEREE, "most_kept": MOST_KEPT}
    try:
        await run_in_threadpool(service.quality.start)
        ready = await run_in_threadpool(service.sift.start)
    except EngineError:
        yield {"type": "failed", "error": "engine_unavailable"}
        return
    version = ready["version"]
    kept: list[Kept] = []
    scores: dict[tuple[int, int], int] = {}
    placement = captures = 0
    while True:
        if captures >= MOST_CAPTURES:
            yield {"type": "failed", "error": "too_many_captures"}
            return
        yield {"type": "place", "placement": placement + 1, "kept": len(kept)}
        try:
            header, png = await acquire_finger(service, run)
        except ScannerError as error:
            yield {"type": "failed", "error": error.code}
            return
        captures += 1
        captured_at = datetime.now(UTC)
        yield {"type": "checking"}  # H22, flow 3: the scanner no longer waits; the capture is being checked
        try:
            score, checks = await run_in_threadpool(capture_quality, service, header, png)
        except EngineError:
            yield {"type": "failed", "error": "engine_unavailable"}
            return
        advice = press_advice(checks[-1].get("brightness")) if checks[-1]["passed"] else None
        if not checks[-1]["passed"]:
            yield {"type": "rejected", "reason": "quality", "image": base64_text(png), "checks": checks, "score": score,
                   "minimum": service.quality_minimum}
        elif advice is not None:
            # H73: a very dark or very faint print is placed again, as a low quality is, with how to press.
            yield {"type": "rejected", "reason": "press", "press": advice, "image": base64_text(png),
                   "checks": [*checks, _press_check(checks[-1]["brightness"], False)], "score": score,
                   "minimum": service.quality_minimum}
        else:
            if checks[-1].get("brightness") is not None:  # H73: the kept placement's press, with its checks
                checks = [*checks, _press_check(checks[-1]["brightness"], True)]
            placement += 1
            try:
                reply, parts = await run_in_threadpool(service.sift.request, {"op": "extract"}, [png])
            except EngineError:
                yield {"type": "failed", "error": "engine_unavailable"}
                return
            assert score is not None  # the quality check passed
            new = Kept(placement, captured_at, png, checks, score, parts[0], reply["keypoints"], parts[1], parts[2])
            pairs = []
            for index, earlier in enumerate(kept):
                try:
                    result, _ = await run_in_threadpool(service.sift.request, {"op": compare_operation(REFEREE)},
                                                        [new.template, earlier.template])
                    # As in verification and identification: a defined comparison failure scores zero, and a reply
                    # that is not a comparison ends the enrolment instead of counting as a non-match (H10, H35).
                    value = comparison_score(result)
                except EngineError:
                    yield {"type": "failed", "error": "engine_unavailable"}
                    return
                scores[(index, len(kept))] = value
                pairs.append({"probe": new.placement, "reference": earlier.placement, "score": value,
                              "accepted": value > threshold})
            kept.append(new)
            yield {"type": "kept", "placement": placement, "image": base64_text(png), "checks": checks,
                   "keypoints": new.keypoints, "pairs": pairs}
            if len(kept) >= PLACEMENTS:
                trio = best_three(kept, scores, threshold)
                if trio is not None:
                    chosen = [kept[i] for i in trio]
                    # H22, flow 3: the three that match each other, before the other methods' templates are made.
                    yield {"type": "matched", "placements": [capture.placement for capture in chosen]}
                    extra: dict[str, list[bytes]] = {}
                    pore_points: list[bytes | None] = []
                    try:
                        # H72: OpenCV SIFT's own count of the three, shown beside the other methods'.
                        comparisons = [await run_in_threadpool(_counted, service, OPENCV_SIFT, catalog[OPENCV_SIFT], chosen)]
                    except EngineError:
                        yield {"type": "failed", "error": "engine_unavailable"}
                        return
                    for code in EXTRA_METHODS:
                        engine = engine_for(service, code)
                        if engine is None:
                            continue
                        extra[code] = []
                        yield {"type": "templates", "algorithm": code, "completed": 0, "total": PLACEMENTS}
                        try:
                            method_ready = await run_in_threadpool(engine.start)
                            if method_ready["version"] != version:
                                raise EngineError("method version differs from the research pin")
                            for index, capture in enumerate(chosen):
                                pores = extra[PORE_SIFT][index] if code == LEARNED_PORE else None
                                native, points = await run_in_threadpool(extract_native_with_points, service, code,
                                                                         capture.png, pores)
                                extra[code].append(native)
                                if code == PORE_SIFT:
                                    pore_points.append(points)
                                yield {"type": "templates", "algorithm": code,
                                       "completed": len(extra[code]), "total": PLACEMENTS}
                            pairs = []
                            for a, b in itertools.combinations(range(PLACEMENTS), 2):
                                reply, _ = await run_in_threadpool(engine.request, {"op": "compare"},
                                                                  [extra[code][b], extra[code][a]])
                                value = comparison_score(reply)
                                pairs.append({"probe": chosen[b].placement, "reference": chosen[a].placement,
                                              "score": value, "accepted": value > catalog[code]["threshold"]})
                            comparisons.append({"algorithm": code, "threshold": catalog[code]["threshold"],
                                                "threshold_provisional": catalog[code]["threshold_provisional"], "pairs": pairs})
                        except EngineError:
                            yield {"type": "failed", "error": "engine_unavailable"}
                            return
                    saved = await run_in_threadpool(_save, databases, keys, subject, finger, chosen, version,
                                                    extra.get(PORE_SIFT), extra.get(LEARNED_PORE), extra.get(DENSE_CNN))
                    yield _saved_event(saved, chosen, kept, scores, trio, threshold, comparisons,
                                       referee["threshold_provisional"], pore_points)
                    return
                if len(kept) >= MOST_KEPT:
                    yield {"type": "failed", "error": "placements_do_not_match"}
                    return
                yield {"type": "another_placement", "kept": len(kept)}
        yield {"type": "lift"}
        try:
            await acquire(service, "lift", run)
        except ScannerError as error:
            yield {"type": "failed", "error": error.code}
            return


@dataclass
class Saved:
    enrolment: Enrolment
    replaced: bool
    samples: list[Sample]
    templates: list[Template]
    pore_templates: list[Template] = field(default_factory=list)
    learned_templates: list[Template] = field(default_factory=list)
    dense_templates: list[Template] = field(default_factory=list)


def _save(databases: Databases, keys: Keys, subject: uuid.UUID, finger: int, chosen: list[Kept], version: str,
          pore_data: list[bytes] | None = None, learned_data: list[bytes] | None = None,
          dense_data: list[bytes] | None = None) -> Saved:
    now = datetime.now(UTC)
    with _db(databases.biometric) as db, db.begin():
        replaced = cast(CursorResult, db.execute(update(Enrolment).where(
            Enrolment.subject_id == subject, Enrolment.modality == FINGERPRINT, Enrolment.finger == finger,
            Enrolment.replaced_at.is_(None)).values(replaced_at=now))).rowcount
        enrolment = Enrolment(id=uuid.uuid4(), subject_id=subject, modality=FINGERPRINT, finger=finger, created_at=now)
        db.add(enrolment)
        db.flush()
        samples: list[Sample] = []
        templates: list[Template] = []
        pore_templates: list[Template] = []
        learned_templates: list[Template] = []
        dense_templates: list[Template] = []
        for index, capture in enumerate(chosen):
            sample = Sample(id=uuid.uuid4(), enrolment_id=enrolment.id, placement=capture.placement,
                            captured_at=capture.captured_at, media_type="image/png", width=1000, height=1000, ppi=1000,
                            checks=capture.checks)
            sample.data = keyring.seal(keys, keyring.SAMPLE, sample.id.bytes + subject.bytes, capture.png)
            template = Template(id=uuid.uuid4(), sample_id=sample.id, algorithm=OPENCV_SIFT, version=version, created_at=now)
            template.data = keyring.seal(keys, keyring.TEMPLATE, template.id.bytes + subject.bytes + OPENCV_SIFT.encode("ascii"),
                                         capture.template)
            db.add(sample)
            db.flush()
            db.add(template)
            for code, data, rows in ((PORE_SIFT, pore_data, pore_templates), (LEARNED_PORE, learned_data, learned_templates),
                                     (DENSE_CNN, dense_data, dense_templates)):
                if data:
                    native = Template(id=uuid.uuid4(), sample_id=sample.id, algorithm=code, version=version, created_at=now)
                    native.data = keyring.seal(keys, keyring.TEMPLATE,
                        native.id.bytes + subject.bytes + code.encode("ascii"), data[index])
                    db.add(native)
                    rows.append(native)
            samples.append(sample)
            templates.append(template)
    return Saved(enrolment, replaced > 0, samples, templates, pore_templates, learned_templates, dense_templates)


def _sealed_parts(sealed: bytes) -> dict:
    """How a sealed value is laid out (H14): MBS1, the key version, the salt, the nonce, the ciphertext, the tag."""
    header = keyring.HEADER_BYTES
    return {"length": len(sealed), "head": base64_text(sealed[:header + 48]), "tag": base64_text(sealed[-16:]),
            "magic": 4, "version": 2, "salt": keyring.SALT_BYTES, "nonce": keyring.NONCE_BYTES,
            "ciphertext": len(sealed) - header - 16, "tag_bytes": 16}


def _saved_event(saved: Saved, chosen: list[Kept], kept: list[Kept], scores: dict, trio: tuple, threshold: float,
                 comparisons: list[dict] | None = None, provisional: bool = False,
                 pore_points: Sequence[bytes | None] = ()) -> dict:
    pores = [*pore_points, *[None] * (len(chosen) - len(pore_points))]
    pairs = []
    for a, b in itertools.combinations(trio, 2):
        score = scores.get((a, b))
        pairs.append({"probe": kept[b].placement, "reference": kept[a].placement, "score": score,
                      "accepted": score is not None and score > threshold})
    prepared = [{"algorithm": code, "templates": len(rows)} for code, rows in (
        (PORE_SIFT, saved.pore_templates), (LEARNED_PORE, saved.learned_templates), (DENSE_CNN, saved.dense_templates))
        if rows]
    return {
        "type": "saved",
        "enrolment": {"id": str(saved.enrolment.id), "finger": saved.enrolment.finger,
                      "created_at": saved.enrolment.created_at.isoformat(), "replaced_previous": saved.replaced},
        "samples": [{"id": str(s.id), "placement": s.placement, "captured_at": s.captured_at.isoformat(),
                     "media_type": s.media_type, "sealed_length": len(s.data), "quality": c.quality}
                    for s, c in zip(saved.samples, chosen, strict=True)],
        "templates": [{"id": str(t.id), "sample_id": str(t.sample_id), "placement": c.placement, "algorithm": t.algorithm,
                       "version": t.version, "created_at": t.created_at.isoformat(), "keypoints": c.keypoints,
                       "points": base64_text(c.points), "descriptors": base64_text(c.descriptors), "template_length": len(c.template),
                       "sealed": _sealed_parts(sealed_data(t)), "pores": None if p is None else base64_text(p)}
                      for t, c, p in zip(saved.templates, chosen, pores, strict=True)],
        "pairs": pairs, "threshold": threshold,
        "pending_methods": [code for code in EXTRA_METHODS if code not in {method["algorithm"] for method in prepared}],
        "prepared_methods": prepared,
        "referee": REFEREE,
        "method_comparisons": [{"algorithm": REFEREE, "threshold": threshold,
                                "threshold_provisional": provisional, "pairs": pairs}, *(comparisons or [])],
        "not_kept": [k.placement for i, k in enumerate(kept) if i not in trio],
    }


def ndjson(events: AsyncGenerator[dict, None]) -> AsyncGenerator[bytes, None]:
    async def lines():
        async with aclosing(events):
            async for event in events:
                yield (json.dumps(event, separators=(",", ":")) + "\n").encode("utf-8")
    return lines()


class CaptureUnavailable(Exception):
    """H59: an earlier capture that cannot be compared again, as a client error code."""


@dataclass
class ReusedCapture:
    """H59: the capture of an earlier attempt, opened from that attempt's sealed probe."""

    attempt_id: uuid.UUID  # the attempt that took the capture
    at: datetime  # when the capture was taken
    enrolment_id: uuid.UUID | None  # in 1:1, the enrolment the earlier attempt compared it with
    png: bytes


def reused_capture(databases: Databases, keys: Keys, subject: uuid.UUID, attempt_id: uuid.UUID, mode: str,
                   algorithm: str, now: datetime | None = None) -> ReusedCapture:
    """H59: the caller's own capture of an earlier attempt in the same mode, to be compared again with another
    method. It never comes back from the client: it is opened from that attempt's sealed probe, so a fingerprint
    still enters only from the scanner (D1, H27). An attempt that already compared a capture again leads to the
    attempt that took it, whose time bounds the reuse."""
    with DbSession(databases.biometric) as db:
        source = db.scalar(select(Attempt).where(Attempt.id == attempt_id, Attempt.subject_id == subject))
        if source is None or source.modality != FINGERPRINT or source.mode != mode:
            raise CaptureUnavailable("capture_unavailable")
        if source.algorithm == algorithm:
            raise CaptureUnavailable("same_method")
        origin = source
        if source.capture_attempt_id is not None:
            taken = db.scalar(select(Attempt).where(Attempt.id == source.capture_attempt_id,
                                                    Attempt.subject_id == subject))
            if taken is None:
                raise CaptureUnavailable("capture_unavailable")
            origin = taken
        if (now or datetime.now(UTC)) - origin.at > CAPTURE_REUSE:
            raise CaptureUnavailable("capture_expired")
        png = keyring.open_sealed(keys, keyring.PROBE, source.id.bytes + subject.bytes, source.probe)
        return ReusedCapture(origin.id, origin.at.astimezone(UTC), source.enrolment_id, png)
