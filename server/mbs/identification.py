"""Fingerprint 1:N with the selected research method (H13, H15, H18, H25, H41, H42, H45).

A gallery snapshots current enrolments of active user accounts. Only metadata spans the full gallery.
At most four encrypted references are opened and compared at once, each in its own engine process.
The probe is extracted once. The final transaction rechecks gallery membership and account status.
Results expose only per-attempt ranks, scores and the caller's own finger positions. H45 adds the
match illustration of the caller's own highest-ranked print among the shown candidates, never another
user's: its winning comparison is repeated once with `view`, and the repeated score must equal it.
"""

from __future__ import annotations

import logging
import threading
import time
import uuid
from collections.abc import AsyncGenerator, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import partial

import anyio
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from . import fingerprint as fp
from . import keys as keyring
from .db import Databases, account_gone
from .engines import MAX_DATA, Engine, EngineError, ScannerError, ScannerRun
from .keys import Keys
from .models import (
    ACTIVE,
    USER,
    Account,
    Algorithm,
    Attempt,
    Enrolment,
    IdentityLink,
    Sample,
    Template,
    threshold_changed,
    threshold_of,
)

logger = logging.getLogger("mbs.identification")
SHOWN_CANDIDATES = 5  # the leading enrolments an answer shows, for every modality (H41, H50, H56)
QUEUE_PER_WORKER = 8  # H76: references per CPU worker between two progress events
HELD_CHUNK = 400  # H76: references per search request to an engine that keeps the gallery (its header stays small)
HOLD_BYTES = 48 << 20  # H76: templates per request that hands them to that engine, under its MAX_DATA
OPENING = 8  # H76: templates opened at once from the database when that engine lacks them


class IdentificationError(Exception):
    """An expected refusal, expressed as a client error code."""


@dataclass(frozen=True)
class Owner:
    account_id: uuid.UUID
    subject_id: uuid.UUID
    sealed_link: bytes


@dataclass(frozen=True)
class Candidate:
    id: uuid.UUID
    subject_id: uuid.UUID
    finger: int | None  # set for every fingerprint enrolment


@dataclass(frozen=True)
class Reference:
    enrolment_id: uuid.UUID
    sample_id: uuid.UUID
    placement: int
    template_id: uuid.UUID | None
    version: str | None
    size: int | None


@dataclass
class Gallery:
    owners: list[Owner]
    candidates: list[Candidate]
    references: list[Reference]
    threshold: float
    origin: str
    provisional: bool
    version: str
    algorithm: str = fp.OPENCV_SIFT
    changed_at: str | None = None  # H63: when an administrator set the threshold, read with it


def _reference_rows(db: Session, enrolments: list[uuid.UUID], algorithm: str = fp.OPENCV_SIFT) -> list[Reference]:
    source = fp.template_code(algorithm)  # H71: SIFT + geometry reads OpenCV SIFT's templates
    rows = db.execute(select(Sample.enrolment_id, Sample.id, Sample.placement, Template.id,
                             Template.version, func.octet_length(Template.data)).outerjoin(
        Template, (Template.sample_id == Sample.id) & (Template.algorithm == source)).where(
        Sample.enrolment_id.in_(enrolments)).order_by(Sample.enrolment_id, Sample.placement)).all()
    return [Reference(*row) for row in rows]


def _validate_reference(reference: Reference, version: str) -> None:
    if reference.version != version:
        raise IdentificationError("template_version_mismatch")
    if reference.size is None or reference.size <= keyring.HEADER_BYTES + 16 or reference.size > MAX_DATA:
        raise IdentificationError("stored_template_unreadable")


def active_owners(databases: Databases, keys: Keys) -> list[Owner]:
    """The active user accounts and their subjects, through their sealed identity links (H3, H41); face and voice
    identification (H50, H56) fix their galleries from the same list."""
    with Session(databases.accounts) as db:
        rows = db.execute(select(Account.id, IdentityLink.subject).join(IdentityLink).where(
            Account.role == USER, Account.status == ACTIVE).order_by(Account.id)).all()
    return [Owner(account_id, uuid.UUID(bytes=keyring.open_sealed(
        keys, keyring.IDENTITY_LINK, account_id.bytes, sealed)), sealed) for account_id, sealed in rows]


def owners_unchanged(db: Session, owners: list[Owner]) -> bool:
    """Lock the gallery's accounts, before any enrolment is locked, and tell whether each is still the same
    active user account (H41, H50, H56)."""
    rows = db.execute(select(Account.id, Account.status, Account.role, IdentityLink.subject).join(
        IdentityLink).where(Account.id.in_([owner.account_id for owner in owners])).order_by(
        Account.id).with_for_update()).all()
    return list(rows) == [(owner.account_id, ACTIVE, USER, owner.sealed_link) for owner in owners]


def _load_gallery(databases: Databases, keys: Keys, subject: uuid.UUID, code: str = fp.OPENCV_SIFT) -> Gallery:
    owners = active_owners(databases, keys)
    with Session(databases.biometric) as db:
        candidates = [Candidate(*row) for row in db.execute(select(Enrolment.id, Enrolment.subject_id,
            Enrolment.finger).where(Enrolment.modality == fp.FINGERPRINT, Enrolment.replaced_at.is_(None),
            Enrolment.subject_id.in_([owner.subject_id for owner in owners])).order_by(Enrolment.id))]
        if not any(candidate.subject_id == subject for candidate in candidates):
            raise IdentificationError("not_enrolled")
        algorithm = db.get_one(Algorithm, code)
        source = fp.template_code(code)
        stored_as = algorithm if source == code else db.get_one(Algorithm, source)
        references = _reference_rows(db, [candidate.id for candidate in candidates], code)
        counts = dict.fromkeys((candidate.id for candidate in candidates), 0)
        for reference in references:
            counts[reference.enrolment_id] += 1
            if reference.template_id is None:
                if source == fp.OPENCV_SIFT:
                    raise IdentificationError("gallery_templates_unavailable")
            else:
                _validate_reference(reference, stored_as.version)
        if any(count != fp.PLACEMENTS for count in counts.values()):
            raise IdentificationError("gallery_templates_unavailable")
        participating = {candidate.subject_id for candidate in candidates}
        return Gallery([owner for owner in owners if owner.subject_id in participating], candidates, references,
                       threshold_of(algorithm), algorithm.threshold_origin, algorithm.threshold_provisional,
                       stored_as.version, code, threshold_changed(algorithm))


def _open_reference(databases: Databases, keys: Keys, candidate: Candidate, reference: Reference,
                    algorithm: str = fp.OPENCV_SIFT) -> bytes:
    algorithm = fp.template_code(algorithm)  # H71: the stored template's own method
    with Session(databases.biometric) as db:
        row = db.execute(select(Template.data, Template.version).join(Sample).join(Enrolment).where(
            Template.id == reference.template_id, Template.sample_id == reference.sample_id,
            Template.algorithm == algorithm, Sample.enrolment_id == candidate.id,
            Enrolment.subject_id == candidate.subject_id, Enrolment.replaced_at.is_(None))).first()
        if row is None:
            raise IdentificationError("gallery_changed")
        if row.version != reference.version or len(row.data) != reference.size:
            raise IdentificationError("gallery_changed")
    assert reference.template_id is not None  # only references with a stored template are opened
    return keyring.open_sealed(keys, keyring.TEMPLATE,
        reference.template_id.bytes + candidate.subject_id.bytes + algorithm.encode("ascii"), row.data)


def _preparation_source(databases: Databases, keys: Keys, candidate: Candidate, reference: Reference,
                         gallery: Gallery) -> tuple[bytes, bytes | None]:
    """H42: open one sealed capture, reusing its pinned pore coordinates when available."""
    with Session(databases.biometric) as db:
        sample = db.scalar(select(Sample).join(Enrolment).where(
            Sample.id == reference.sample_id, Sample.enrolment_id == candidate.id,
            Sample.placement == reference.placement, Enrolment.subject_id == candidate.subject_id,
            Enrolment.replaced_at.is_(None)))
        if sample is None:
            raise IdentificationError("gallery_changed")
        png = keyring.open_sealed(keys, keyring.SAMPLE, sample.id.bytes + candidate.subject_id.bytes, sample.data)
        pores = None
        if gallery.algorithm == fp.LEARNED_PORE:
            stored = db.scalar(select(Template).where(Template.sample_id == sample.id, Template.algorithm == fp.PORE_SIFT))
            if stored is not None:
                if stored.version != gallery.version:
                    raise IdentificationError("template_version_mismatch")
                if stored.data is None:
                    raise keyring.KeysError("missing pore template")
                pores = keyring.open_sealed(keys, keyring.TEMPLATE,
                    stored.id.bytes + candidate.subject_id.bytes + fp.PORE_SIFT.encode("ascii"), stored.data)
        return png, pores


def _store_prepared(databases: Databases, keys: Keys, candidate: Candidate, gallery: Gallery,
                    references: list[Reference], generated: dict[uuid.UUID, bytes]) -> list[Reference]:
    """H42: commit missing templates per enrolment, reusing a concurrent complete preparation."""
    with Session(databases.biometric) as db, db.begin():
        enrolment = db.scalar(select(Enrolment).where(
            Enrolment.id == candidate.id, Enrolment.subject_id == candidate.subject_id).with_for_update())
        if enrolment is None or enrolment.replaced_at is not None:
            raise IdentificationError("gallery_changed")
        current = _reference_rows(db, [candidate.id], gallery.algorithm)
        if [(r.sample_id, r.placement) for r in current] != [(r.sample_id, r.placement) for r in references]:
            raise IdentificationError("gallery_changed")
        for expected, actual in zip(references, current, strict=True):
            if expected.template_id is not None:
                if actual != expected:
                    raise IdentificationError("gallery_changed")
            elif actual.template_id is None:
                stored = Template(id=uuid.uuid4(), sample_id=actual.sample_id, algorithm=gallery.algorithm,
                                  version=gallery.version, created_at=datetime.now(UTC))
                stored.data = keyring.seal(keys, keyring.TEMPLATE,
                    stored.id.bytes + candidate.subject_id.bytes + gallery.algorithm.encode("ascii"), generated[actual.sample_id])
                db.add(stored)
            else:
                _validate_reference(actual, gallery.version)
        db.flush()
        return _reference_rows(db, [candidate.id], gallery.algorithm)


async def _engine_call(engine: Engine, work: Callable):
    """Cancel computation promptly and join its thread before releasing the shared scanner lock."""
    stopped, started, finished = threading.Event(), threading.Event(), threading.Event()

    def execute():
        if stopped.is_set():
            return None
        started.set()
        try:
            if not stopped.is_set():
                return work()
        finally:
            finished.set()

    try:
        return await anyio.to_thread.run_sync(execute, abandon_on_cancel=True)
    finally:
        stopped.set()
        if started.is_set() and not finished.is_set():
            with anyio.CancelScope(shield=True):
                while not finished.is_set():
                    engine.interrupt()
                    await anyio.sleep(0.02)


async def _start_all(engines: list[Engine]) -> list[dict]:
    """H76: a search's engines start together; a computer with many workers would otherwise wait for each in turn."""
    readies: list[dict | None] = [None] * len(engines)

    async def start(index: int, engine: Engine) -> None:
        readies[index] = await _engine_call(engine, engine.start)

    async with anyio.create_task_group() as group:
        for index, engine in enumerate(engines):
            group.start_soon(start, index, engine)
    return [ready for ready in readies if ready is not None]


async def _compare_batch(engines: list[Engine], databases: Databases, keys: Keys,
                         candidates: dict[uuid.UUID, Candidate], references: list[Reference], probe: bytes,
                         algorithm: str = fp.OPENCV_SIFT) -> list[int]:
    """H41, H76: each engine takes the next reference as soon as it is free, so that no comparison waits for a slower
    one of the same round."""
    results: list[int | Exception | None] = [None] * len(references)
    pending = iter(range(len(references)))  # shared by the engines' tasks, on one event loop
    operation = fp.compare_operation(algorithm)

    async def work(engine: Engine) -> None:
        for index in pending:
            reference = references[index]
            try:
                native = await run_in_threadpool(_open_reference, databases, keys, candidates[reference.enrolment_id],
                                                 reference, algorithm)
                if len(probe) + len(native) > MAX_DATA:
                    raise EngineError("comparison exceeds the engine message limit")
                result, _ = await _engine_call(
                    engine, lambda native=native: engine.request({"op": operation}, [probe, native]))
                results[index] = fp.comparison_score(result)
            except Exception as error:
                results[index] = error
                return

    async with anyio.create_task_group() as group:
        for engine in engines[:len(references)]:
            group.start_soon(work, engine)
    for result in results:
        if isinstance(result, Exception):
            raise result
    scores: list[int] = []
    for result in results:
        assert isinstance(result, int)  # every reference was compared, or an error was raised above
        scores.append(result)
    return scores


async def _open_all(databases: Databases, keys: Keys, candidates: dict[uuid.UUID, Candidate],
                    references: list[Reference], algorithm: str) -> list[bytes]:
    natives: list[bytes | None] = [None] * len(references)
    limiter = anyio.CapacityLimiter(OPENING)

    async def open_one(index: int, reference: Reference) -> None:
        async with limiter:
            natives[index] = await run_in_threadpool(_open_reference, databases, keys, candidates[reference.enrolment_id],
                                                     reference, algorithm)

    async with anyio.create_task_group() as group:
        for index, reference in enumerate(references):
            group.start_soon(open_one, index, reference)
    return [native for native in natives if native is not None]


async def _search_held(engine: Engine, databases: Databases, keys: Keys, candidates: dict[uuid.UUID, Candidate],
                       references: list[Reference], probe: bytes, workers: int, algorithm: str) -> list[int]:
    """H76: the engine compares the probe with the gallery's templates it keeps between searches (Dense CNN, on the
    GPU); the server opens and hands over only those it lacks, then asks again."""
    ids = [reference.template_id.hex for reference in references if reference.template_id is not None]
    if len(ids) != len(references):
        raise IdentificationError("gallery_templates_unavailable")
    for _ in range(2):
        reply, _ = await _engine_call(
            engine, lambda: engine.request({"op": "search", "ids": ids, "workers": workers}, [probe]))
        missing = reply.get("missing")
        if not missing:
            scores = reply.get("scores")
            if not isinstance(scores, list) or len(scores) != len(ids):
                raise EngineError("invalid search reply")
            return [fp.comparison_score({"status": "ok", "score": value}) for value in scores]
        lacking = set(missing)
        absent = [reference for reference in references if reference.template_id is not None
                  and reference.template_id.hex in lacking]
        if len(absent) != len(lacking):
            raise EngineError("invalid search reply")
        natives = await _open_all(databases, keys, candidates, absent, algorithm)
        group: list[tuple[str, bytes]] = []
        for reference, native in zip(absent, natives, strict=True):
            if group and sum(len(data) for _, data in group) + len(native) > HOLD_BYTES:
                await _hold(engine, group)
                group = []
            assert reference.template_id is not None
            group.append((reference.template_id.hex, native))
        if group:
            await _hold(engine, group)
    raise EngineError("the engine did not keep the gallery's templates")


async def _hold(engine: Engine, group: list[tuple[str, bytes]]) -> None:
    await _engine_call(engine, lambda: engine.request({"op": "hold", "ids": [key for key, _ in group]},
                                                      [data for _, data in group]))


def _save(databases: Databases, keys: Keys, subject: uuid.UUID, gallery: Gallery,
          best: Candidate, score: int, png: bytes, at: datetime, duration_ms: int,
          capture_attempt_id: uuid.UUID | None = None) -> Attempt:
    attempt = Attempt(id=uuid.uuid4(), at=at, subject_id=subject, modality=fp.FINGERPRINT, mode="identify",
                      algorithm=gallery.algorithm, top_enrolment_id=best.id, gallery_size=len(gallery.references),
                      score=score, threshold=gallery.threshold, accepted=score > gallery.threshold,
                      duration_ms=duration_ms, source="device", capture_attempt_id=capture_attempt_id)
    attempt.probe = keyring.seal(keys, keyring.PROBE, attempt.id.bytes + subject.bytes, png)
    # Lock accounts first, then enrolments. Capture and comparison hold neither transaction open.
    with Session(databases.accounts) as accounts_db, accounts_db.begin():
        if not owners_unchanged(accounts_db, gallery.owners):
            raise IdentificationError("gallery_changed")
        with Session(databases.biometric, expire_on_commit=False) as db, db.begin():
            ids = [candidate.id for candidate in gallery.candidates]
            current = db.execute(select(Enrolment.id, Enrolment.subject_id, Enrolment.finger, Enrolment.replaced_at).where(
                Enrolment.id.in_(ids)).order_by(Enrolment.id).with_for_update()).all()
            if list(current) != [(candidate.id, candidate.subject_id, candidate.finger, None) for candidate in gallery.candidates]:
                raise IdentificationError("gallery_changed")
            if _reference_rows(db, ids, gallery.algorithm) != gallery.references:
                raise IdentificationError("gallery_changed")
            db.add(attempt)
    return attempt


async def identify(service: fp.FingerprintService, databases: Databases, keys: Keys,
                   subject: uuid.UUID, algorithm: str = fp.OPENCV_SIFT,
                   capture_from: uuid.UUID | None = None) -> AsyncGenerator[dict, None]:
    # The lock also keeps a search with an earlier capture (H59) from sharing the engines with a scan.
    if not service.scanner_lock.acquire(blocking=False):
        yield {"type": "failed", "error": "scanner_busy"}
        return
    run = ScannerRun()
    try:
        async for event in _identify(service, databases, keys, subject, run, algorithm, capture_from):
            yield event
    except (IdentificationError, fp.CaptureUnavailable) as error:
        yield {"type": "failed", "error": str(error)}
    except ScannerError as error:
        yield {"type": "failed", "error": error.code}
    except EngineError:
        yield {"type": "failed", "error": "engine_unavailable"}
    except keyring.KeysError:
        yield {"type": "failed", "error": "stored_template_unreadable"}
    except Exception as error:
        logger.error("fingerprint identification failed (%s)", type(error).__name__)
        yield {"type": "failed", "error": "account_deleted" if account_gone(error) else "unexpected"}
    finally:
        run.cancel()
        service.scanner_lock.release()


async def _quality(service: fp.FingerprintService, header: dict, png: bytes) -> tuple[int | None, list[dict]]:
    """NFIQ 2 on a capture of a search, interruptible like its comparisons."""
    return await _engine_call(service.quality, partial(fp.capture_quality, service, header, png))


async def _extract(service: fp.FingerprintService, algorithm: str, png: bytes, pores: bytes | None = None,
                   probe: bool = False) -> bytes:
    engine = fp.engine_for(service, algorithm)
    assert engine is not None  # the search checks its method's engine before it starts
    if algorithm == fp.LEARNED_PORE and pores is None:
        pore = service.pore
        assert pore is not None  # engine_for finds Pore CNN only with the shared detector
        _, detected = await _engine_call(pore, lambda: pore.request({"op": "detect"}, [png]))
        if not detected or not detected[0]:
            raise EngineError("missing pore coordinates")
        pores = detected[0]
    return await _engine_call(engine, lambda: fp.extract_native(service, algorithm, png, pores, probe))


async def _detect(service: fp.FingerprintService, png: bytes) -> bytes:
    pore = service.pore
    assert pore is not None  # only Pore CNN detects pores here, and it needs the shared detector
    return await _engine_call(pore, lambda: fp.detect_pores(service, png))


async def _match_view(service, engine: Engine, databases, keys, gallery: Gallery, candidate: Candidate,
                      reference: Reference, rank: int, score: int, probe: bytes, probe_pores: bytes | None,
                      described_from: dict[uuid.UUID, bytes]) -> dict:
    """H18, H45: the caller's own print only. Its winning comparison is repeated once with `view` and, for
    Pore CNN, the pores both templates were described from (H44)."""
    png, stored_pores = await run_in_threadpool(_preparation_source, databases, keys, candidate, reference, gallery)
    native = await run_in_threadpool(_open_reference, databases, keys, candidate, reference, gallery.algorithm)
    parts = [probe, native]
    if gallery.algorithm == fp.LEARNED_PORE:
        reference_pores = described_from.get(reference.sample_id) or stored_pores
        if reference_pores is None:
            reference_pores = await _detect(service, png)
        assert probe_pores is not None  # detected for Pore CNN before the search
        parts += [probe_pores, reference_pores]
    operation = fp.compare_operation(gallery.algorithm)
    result, data = await _engine_call(engine, lambda: engine.request({"op": operation, "view": True}, parts))
    if fp.comparison_score(result) != score:
        raise EngineError("the repeated comparison changed its score")
    pairs = fp.match_pairs(result, data, score)
    return {"rank": rank, "finger": candidate.finger, "placement": reference.placement,
            "reference_image": fp.base64_text(png), "count": score, "pairs": fp.base64_text(pairs)}


async def _prepare_gallery(service, databases, keys, gallery: Gallery, subject: uuid.UUID | None = None,
                           described_from: dict[uuid.UUID, bytes] | None = None) -> AsyncGenerator[dict, None]:
    missing = sum(reference.template_id is None for reference in gallery.references)
    if not missing:
        return
    yield {"type": "preparing_templates", "algorithm": gallery.algorithm, "completed": 0, "total": missing}
    by_enrolment: dict[uuid.UUID, list[Reference]] = {candidate.id: [] for candidate in gallery.candidates}
    for reference in gallery.references:
        by_enrolment[reference.enrolment_id].append(reference)
    completed = 0
    for candidate in gallery.candidates:
        references = by_enrolment[candidate.id]
        generated = {}
        for reference in references:
            if reference.template_id is None:
                png, pores = await run_in_threadpool(_preparation_source, databases, keys, candidate, reference, gallery)
                if gallery.algorithm == fp.LEARNED_PORE and pores is None:
                    pores = await _detect(service, png)
                    if described_from is not None and candidate.subject_id == subject:
                        # H45: only the caller's own detected points, for a possible illustration.
                        described_from[reference.sample_id] = pores
                generated[reference.sample_id] = await _extract(service, gallery.algorithm, png, pores)
                completed += 1
                yield {"type": "preparing_templates", "algorithm": gallery.algorithm, "completed": completed, "total": missing}
        if generated:
            by_enrolment[candidate.id] = await run_in_threadpool(
                _store_prepared, databases, keys, candidate, gallery, references, generated)
    gallery.references = [reference for candidate in gallery.candidates for reference in by_enrolment[candidate.id]]


async def _identify(service, databases, keys, subject, run, algorithm, capture_from=None) -> AsyncGenerator[dict, None]:
    if algorithm not in fp.METHODS:
        raise IdentificationError("unknown_method")
    if fp.engine_for(service, algorithm) is None:
        raise IdentificationError("method_unavailable")
    reused = None
    if capture_from is not None:
        # H59: the earlier search's capture, searched again with another method instead of a new scan.
        reused = await run_in_threadpool(fp.reused_capture, databases, keys, subject, capture_from, "identify", algorithm)
    gallery = await run_in_threadpool(_load_gallery, databases, keys, subject, algorithm)
    total = len(gallery.references)
    yield {"type": "started", "algorithm": algorithm, "threshold": gallery.threshold,
           "quality_minimum": service.quality_minimum, "gallery_size": total, "enrolments": len(gallery.candidates),
           "reused": reused is not None}
    engines = service.search_engines(algorithm)[:total]
    startup = [*engines, service.pore] if algorithm == fp.LEARNED_PORE else engines
    for ready in await _start_all(startup):
        if ready["version"] != gallery.version:
            raise IdentificationError("template_version_mismatch")
    if reused is None:
        await _engine_call(service.quality, service.quality.start)
    described_from: dict[uuid.UUID, bytes] = {}
    async for event in _prepare_gallery(service, databases, keys, gallery, subject, described_from):
        yield event
    if reused is not None:
        # H59: no scanner and no new quality check: the capture passed NFIQ 2 when it was taken.
        png, at, started = reused.png, datetime.now(UTC), time.perf_counter()
        captured_at, capture_attempt_id = reused.at, reused.attempt_id
        yield {"type": "captured", "image": fp.base64_text(png), "checks": [],
               "reused": {"attempt_id": str(reused.attempt_id), "at": reused.at.isoformat()}}
    else:
        capture = fp.NewCapture()
        async for event in fp.capture_new(service, run, capture, IdentificationError, partial(_quality, service)):
            yield event
        png, at, started = capture.png, capture.at, capture.started
        captured_at, capture_attempt_id = at, None
    yield {"type": "extracting"}
    probe_pores = await _detect(service, png) if algorithm == fp.LEARNED_PORE else None
    probe = await _extract(service, algorithm, png, probe_pores, probe=True)  # H77
    candidates = {candidate.id: candidate for candidate in gallery.candidates}
    scores = dict.fromkeys(candidates, 0)
    winners: dict[uuid.UUID, Reference] = {}  # H45: each enrolment's earliest highest-scoring placement
    yield {"type": "searching", "completed": 0, "total": total}
    # H76: Dense CNN's engine keeps the gallery's templates between searches; a search marks those it uses, and its
    # end drops the rest (a replaced enrolment's, a deleted one's).
    held = algorithm == fp.DENSE_CNN
    if held:
        await _engine_call(engines[0], lambda: engines[0].request({"op": "begin"}, []))
    step = HELD_CHUNK if held else len(engines) * QUEUE_PER_WORKER
    for offset in range(0, total, step):
        batch = gallery.references[offset:offset + step]
        if held:
            results = await _search_held(engines[0], databases, keys, candidates, batch, probe, service.search_workers,
                                         algorithm)
        else:
            results = await _compare_batch(engines, databases, keys, candidates, batch, probe, algorithm)
        for reference, value in zip(batch, results, strict=True):
            if reference.enrolment_id not in winners or value > scores[reference.enrolment_id]:
                winners[reference.enrolment_id] = reference
            scores[reference.enrolment_id] = max(scores[reference.enrolment_id], value)
        yield {"type": "searching", "completed": offset + len(batch), "total": total}
    if held:
        await _engine_call(engines[0], lambda: engines[0].request({"op": "end"}, []))
    # UUID orders equal scores deterministically. The response reports ties explicitly.
    ranked = sorted(gallery.candidates, key=lambda candidate: (-scores[candidate.id], candidate.id))
    best, score = ranked[0], scores[ranked[0].id]
    duration_ms = round((time.perf_counter() - started) * 1000)
    shown = ranked[:SHOWN_CANDIDATES]
    own = next(((rank, candidate) for rank, candidate in enumerate(shown, 1) if candidate.subject_id == subject), None)
    match_view = None
    if own is not None:
        rank, candidate = own
        match_view = await _match_view(service, engines[0], databases, keys, gallery, candidate, winners[candidate.id],
                                       rank, scores[candidate.id], probe, probe_pores, described_from)
    yield {"type": "saving"}
    attempt = await run_in_threadpool(_save, databases, keys, subject, gallery, best, score, png, at, duration_ms,
                                      capture_attempt_id)
    yield {"type": "identified", "attempt_id": str(attempt.id), "at": attempt.at.isoformat(),
           # H59: the capture this search used: taken now, or an earlier search's searched again.
           "capture": {"attempt_id": str(capture_attempt_id or attempt.id), "at": captured_at.isoformat(),
                       "reused": capture_attempt_id is not None},
           "algorithm": algorithm, "score": score, "threshold": attempt.threshold,
           "threshold_origin": gallery.origin, "threshold_provisional": gallery.provisional,
           "threshold_changed_at": gallery.changed_at,
           "accepted": attempt.accepted, "duration_ms": duration_ms, "gallery_size": total,
           "enrolments": len(ranked), "tied_leaders": sum(scores[c.id] == score for c in ranked),
           "candidates": [{"rank": rank, "own": candidate.subject_id == subject,
                           "finger": candidate.finger if candidate.subject_id == subject else None,
                           "score": scores[candidate.id], "accepted": scores[candidate.id] > attempt.threshold}
                          for rank, candidate in enumerate(shown, 1)],
           **({"match_view": match_view} if match_view is not None else {})}
