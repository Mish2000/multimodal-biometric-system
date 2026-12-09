"""H64: a new version of the combined test's policy (H60) as a setting of the administration area. A version holds the
three weights, whole numbers from 5 to 90 that sum to 100, and the score's threshold, a whole number of points from 55
to 95; the calibration and the evidence they share are copied from the version before. A version is never changed: a
change is a new version, and every stored test keeps the version it used and its own decision.

A version is refused when a photo and a recording could pass without a matching finger: at full points, with the
finger saying nothing (half its weight), they reach 50 + (face + voice) / 2 points, which must stay below the threshold.

A preview recomputes every stored combined test under the new version from the scores its comparisons stored, and
counts the decisions that would differ from each test's own. A verification (1:1) is recomputed exactly: each modality
compared its three templates. An identification (1:N) stored its leader alone, so only the leader's score is
recomputed; its finger compared three templates of each of the leader's fingers, which is not stored, but follows from
the evidence stored unless that evidence reached its cap. Then the new score is known only within a range (one to ten
fingers), and the test is counted apart as unknown when the new threshold falls inside it. A stored comparison counts
by the curve of the method that made it (H72: a finger compared by OpenCV SIFT keeps OpenCV SIFT's curve under a version
that compares by SIFT + geometry). A preview changes nothing and is not audited.

Saving asks for the administrator's password again (H12). It is refused when another administrator saved a version
since this one was read, and when it would change nothing. The audit entry is committed first, so no version takes
effect unaudited. New tests follow the new version; a test already running keeps the version it started with, as the
server reads it once at each test's start."""

from __future__ import annotations

import math
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from . import accounts, fusion
from . import fingerprint as fp
from .db import Databases
from .fusion import MODALITIES, OTHERS, Policy
from .models import Attempt, Enrolment, FusedAttempt, FusionPolicy
from .reports import Scale
from .thresholds import ThresholdError, checked_origin

WEIGHT_LIMITS = (5, 90)
THRESHOLD_LIMITS = (55, 95)
FINGERS = 10  # a person's enrolled fingers at most: an identification's finger compared 3 to 30 templates
MODES = ("verify", "identify")
CAPPED = 1e-9  # evidence this close to its cap reached it


class PolicyError(ThresholdError):
    """An expected refusal of a new version, answered as its code by the thresholds' handler."""


def without_finger(weights: dict[str, int]) -> float:
    """The most a photo and a recording reach without a matching finger: both in full, the finger saying nothing."""
    return 50 + (weights["face"] + weights["voice"]) / 2


def ratio(budget: float, threshold: float) -> float:
    """The combined likelihood ratio a threshold means: 75 points is 1,000 when the evidence shares six orders."""
    return 10 ** ((threshold - 50) * budget / 50)


def _whole(value: Any, low: int, high: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise PolicyError("invalid_policy")
    number = float(value)
    if not (math.isfinite(number) and number.is_integer() and low <= number <= high):
        raise PolicyError("invalid_policy")
    return int(number)


def checked(weights: dict[str, Any], threshold: Any) -> tuple[dict[str, int], float]:
    """A new version's weights and threshold, as they will be stored."""
    if set(weights) != set(MODALITIES):
        raise PolicyError("invalid_policy")
    values = {modality: _whole(weights[modality], *WEIGHT_LIMITS) for modality in MODALITIES}
    if sum(values.values()) != 100:
        raise PolicyError("invalid_policy")
    points = float(_whole(threshold, *THRESHOLD_LIMITS))
    if without_finger(values) >= points:
        raise PolicyError("invalid_policy")  # a photo and a recording could pass without a matching finger
    return values, points


def state(row: FusionPolicy) -> dict[str, Any]:
    """A version as the administration area shows it."""
    policy = fusion.policy_of(row)
    return {"id": policy.id, "weights": policy.weights, "budget": policy.budget, "threshold": policy.threshold,
            "origin": row.origin, "created_at": row.created_at.isoformat()}


@dataclass
class _Test:
    mode: str
    accepted: bool
    policy: int
    subject: uuid.UUID
    parts: dict[str, tuple[float, float]]  # modality: its comparison's score and the evidence it gave
    leader: str | None = None  # 1:N: own, other or gone, as the reports tell it


def _stored(db: Session) -> list[_Test]:
    rows = db.execute(
        select(FusedAttempt.id, FusedAttempt.mode, FusedAttempt.accepted, FusedAttempt.policy_id,
               FusedAttempt.subject_id, Attempt.modality, Attempt.score, Attempt.evidence, Attempt.top_enrolment_id,
               Enrolment.subject_id.label("top_subject"))
        .join(Attempt, Attempt.fused_attempt_id == FusedAttempt.id)
        .outerjoin(Enrolment, Enrolment.id == Attempt.top_enrolment_id)
        .order_by(FusedAttempt.at, FusedAttempt.id)).all()
    tests: dict[uuid.UUID, _Test] = {}
    tops: dict[uuid.UUID, dict[str, uuid.UUID | None]] = {}
    for row in rows:
        test = tests.setdefault(row.id, _Test(row.mode, row.accepted, row.policy_id, row.subject_id, {}))
        test.parts[row.modality] = (float(row.score), float(row.evidence or 0.0))
        if row.top_enrolment_id is not None:
            tops.setdefault(row.id, {})[row.modality] = row.top_subject
    for test_id, test in tests.items():
        if test.mode != "identify":
            continue
        # As the history and the reports tell it: the first comparison that still names an enrolment.
        named = tops.get(test_id, {})
        first = next((named[m] for m in MODALITIES if m in named), None)
        test.leader = "gone" if not named else "own" if first == test.subject else "other"
    return list(tests.values())


def _compared(modality: str) -> int:
    return fp.PLACEMENTS if modality == "fingerprint" else OTHERS[modality].per_enrolment


def _curve(own: Policy, new: Policy, modality: str) -> dict[str, Any]:
    """H72: the curve that turns a stored comparison's score into evidence under the new version: the new version's,
    unless the new version compares the modality by another method than the test did, whose scores the stored one is
    not (the fingerprint: OpenCV SIFT before H72, SIFT + geometry since); then its own method's, from its version."""
    if modality == "fingerprint" and fusion.finger_method(own) != fusion.finger_method(new):
        return own.calibration[modality]
    return new.calibration[modality]


def _evidence(own: Policy, new: Policy, test: _Test, modality: str) -> tuple[float, float]:
    """The evidence a stored comparison gives under the new version, as a range: one value where it is known."""
    score, stored = test.parts[modality]
    curve = _curve(own, new, modality)
    if not (test.mode == "identify" and modality == "fingerprint"):
        value = fusion.evidence(new, modality, score, _compared(modality), curve)
        return value, value
    cap = fusion.cap(new, modality)
    own_cap = fusion.cap(own, modality)
    same = own.calibration[modality] == curve
    log10_ratio = fusion.log_ratio(curve, score) / math.log(10)
    if abs(stored) < own_cap - CAPPED:
        if same:
            value = max(-cap, min(cap, stored))  # the stored evidence was not cut: it is the comparison's own
        else:
            compared = 10 ** (fusion.log_ratio(own.calibration[modality], score) / math.log(10) - stored)
            value = max(-cap, min(cap, log10_ratio - math.log10(compared)))
        return value, value
    # Cut at its share: one to ten fingers, beyond the cap on the side it reached.
    low, high = log10_ratio - math.log10(fp.PLACEMENTS * FINGERS), log10_ratio - math.log10(fp.PLACEMENTS)
    if stored > 0:
        low = max(low, own_cap)
    else:
        high = min(high, -own_cap)
    return max(-cap, min(cap, low)), max(-cap, min(cap, high))


def _scores(own: Policy, new: Policy, test: _Test) -> tuple[float, float]:
    """The test's score under the new version, as a range; a modality not in the test says nothing."""
    ranges = {modality: _evidence(own, new, test, modality) for modality in test.parts}
    low = fusion.score_of(new, {m: r[0] for m, r in ranges.items()})
    high = fusion.score_of(new, {m: r[1] for m, r in ranges.items()})
    return low, high


def _policies(db: Session) -> dict[int, Policy]:
    return {row.id: fusion.policy_of(row) for row in db.scalars(select(FusionPolicy))}


def _latest(db: Session) -> FusionPolicy:
    row = db.scalar(select(FusionPolicy).order_by(FusionPolicy.id.desc()).limit(1))
    if row is None:
        raise PolicyError("policy_unavailable", 503)
    return row


def preview(databases: Databases, weights: dict[str, Any], threshold: Any) -> dict[str, Any]:
    """How many stored combined tests the new version would have decided otherwise, in each mode and each direction,
    with the tests' bars under it, coloured by the decisions it would make."""
    values, points = checked(weights, threshold)
    with Session(databases.biometric) as db:
        db.connection(execution_options={"isolation_level": "REPEATABLE READ"})
        latest = _latest(db)
        policies = _policies(db)
        tests = _stored(db)
    new = Policy(latest.id + 1, values, latest.budget, points, latest.calibration)
    scale = Scale("points", points)
    modes = {mode: {"n": 0, "to_accepted": 0, "to_rejected": 0, "unknown": 0} for mode in MODES}
    counts: dict[int, dict[str, int]] = {}
    for test in tests:
        low, high = _scores(policies[test.policy], new, test)
        figures = modes[test.mode]
        figures["n"] += 1
        if low > points:
            accepted: bool | None = True
        elif high <= points:
            accepted = False
        else:
            accepted = None
        if accepted is None:
            figures["unknown"] += 1
        elif accepted and not test.accepted:
            figures["to_accepted"] += 1
        elif test.accepted and not accepted:
            figures["to_rejected"] += 1
        # Each test stands at its score as far as it is known, coloured by the decision the version would make.
        shown = test.accepted if accepted is None else accepted
        bar = counts.setdefault(scale.index(low), {"accepted": 0, "other": 0, "rejected": 0})
        bar["accepted" if shown else "rejected"] += 1
        if shown and test.leader == "other":
            bar["other"] += 1
    first, last = scale.first(), scale.last(max(counts) if counts else None)
    bars = [{"k": k, "low": scale.edge(k - 1), "high": scale.edge(k),
             **counts.get(k, {"accepted": 0, "other": 0, "rejected": 0})} for k in range(first, last + 1)]
    return {"weights": values, "threshold": points, "without_finger": without_finger(values),
            "ratio": ratio(latest.budget, points), "n": len(tests), **modes, "bars": bars}


def change(databases: Databases, administrator_id: uuid.UUID, password: str, expected: int,
           weights: dict[str, Any], threshold: Any, origin: str) -> dict[str, Any]:
    """Saves a new version after the one the administrator saw (`expected`). Answers the new version."""
    values, points = checked(weights, threshold)
    words = checked_origin(origin)
    with Session(databases.accounts) as records, Session(databases.biometric, expire_on_commit=False) as db:
        accounts.reauthenticate(records, administrator_id, password)
        # One change at a time: tests still read the policy meanwhile, and the next change waits, then sees this one.
        db.execute(text("LOCK TABLE fusion_policy IN EXCLUSIVE MODE"))
        latest = _latest(db)
        if latest.id != expected:
            raise PolicyError("policy_changed", 409)  # another administrator saved a version since it was read
        before = fusion.policy_of(latest)
        if (before.weights, before.threshold) == (values, points):
            raise PolicyError("nothing_changed")
        version = latest.id + 1
        accounts.audit(records, administrator_id, "change_fusion_policy", "combined", {
            "from": {"version": before.id, "weights": before.weights, "threshold": before.threshold},
            "to": {"version": version, "weights": values, "threshold": points}, "origin": words})
        records.commit()  # the audit entry first: no version takes effect unaudited
        row = FusionPolicy(id=version, created_at=datetime.now(UTC), weight_fingerprint=values["fingerprint"],
                           weight_face=values["face"], weight_voice=values["voice"], budget=latest.budget,
                           threshold=points, calibration=latest.calibration, origin=words)
        db.add(row)
        db.commit()
        return state(row)
