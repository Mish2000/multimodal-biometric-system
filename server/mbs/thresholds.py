"""H63: a method's threshold as a setting of the administration area. A new value is checked on its method's scale (whole
pairs from 1 to 10,000 for the fingerprint methods, a similarity from 0.001 to 0.999 with at most three decimals for the
face and the voice), with where it comes from, kept as typed, and whether it is provisional.

A preview counts the method's stored comparisons of their own that the new value would have decided otherwise, each by
its own decision, so those decided by an earlier threshold count by theirs; a comparison made inside a combined test is
left out, as the method's report leaves it out (H62). A preview changes nothing and is not audited.

Saving asks for the administrator's password again (H12). It is refused when another administrator changed the threshold
since it was read, and when it would change nothing. The audit entry is committed first, while the method's row is
locked, so no change takes effect unaudited. New attempts and new enrolments follow the new value; an attempt or an
enrolment already running keeps the value it started with, and every stored attempt keeps its own threshold and
decision."""

from __future__ import annotations

import math
import unicodedata
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import and_, func, not_, select
from sqlalchemy.orm import Session

from . import accounts
from .db import Databases
from .models import Algorithm, Attempt, threshold_changed

PAIRS, SIMILARITY = "pairs", "similarity"
SCALE_OF = {"opencv-sift": PAIRS, "sift-geometry": PAIRS, "pore-sift": PAIRS, "learned-pore": PAIRS, "dense-cnn": PAIRS,
            "sface": SIMILARITY, "ecapa-voxceleb": SIMILARITY}
LIMITS = {PAIRS: (1.0, 10_000.0), SIMILARITY: (0.001, 0.999)}
ORIGIN_LONGEST = 120  # as the algorithm table keeps it
MODES = ("verify", "identify")


class ThresholdError(Exception):
    """An expected refusal, answered as its code."""

    def __init__(self, code: str, status: int = 400):
        super().__init__(code)
        self.code, self.status = code, status


def checked(code: str, value: float) -> float:
    """A new threshold on its method's scale, as it will be stored."""
    scale = SCALE_OF.get(code)
    if scale is None:
        raise ThresholdError("unknown_method", 404)
    low, high = LIMITS[scale]
    value = float(value)
    if not (math.isfinite(value) and low <= value <= high):
        raise ThresholdError("invalid_threshold")
    if scale == PAIRS:
        if not value.is_integer():
            raise ThresholdError("invalid_threshold")
        return value
    thousandths = round(value * 1000)
    if abs(value * 1000 - thousandths) > 1e-6:
        raise ThresholdError("invalid_threshold")
    return thousandths / 1000


def checked_origin(text: str) -> str:
    """Where a new value comes from, as typed: 1 to 120 characters on one line, without the spaces around them."""
    origin = text.strip()
    if not 1 <= len(origin) <= ORIGIN_LONGEST or any(unicodedata.category(c) == "Cc" for c in origin):
        raise ThresholdError("invalid_origin")
    return origin


def state(algorithm: Algorithm) -> dict[str, Any]:
    """A method's threshold as the clients show it, with where it comes from and when it was last set."""
    return {"code": algorithm.code, "threshold": algorithm.threshold,
            "threshold_provisional": algorithm.threshold_provisional, "threshold_origin": algorithm.threshold_origin,
            "threshold_changed_at": threshold_changed(algorithm)}


def preview(databases: Databases, code: str, value: float) -> dict[str, Any]:
    """How many of the method's stored comparisons the new value would have decided otherwise, in each mode and each
    direction: accepted (found, in 1:N) and no longer above it, or rejected and now above it."""
    new = checked(code, value)
    above = Attempt.score > new
    with Session(databases.biometric) as db:
        found = {row.mode: row for row in db.execute(
            select(Attempt.mode, func.count().label("n"),
                   func.count().filter(and_(Attempt.accepted, not_(above))).label("to_rejected"),
                   func.count().filter(and_(not_(Attempt.accepted), above)).label("to_accepted"))
            .where(Attempt.algorithm == code, Attempt.fused_attempt_id.is_(None))
            .group_by(Attempt.mode))}
    modes = {}
    for mode in MODES:
        row = found.get(mode)
        modes[mode] = {"n": row.n if row else 0, "to_rejected": row.to_rejected if row else 0,
                       "to_accepted": row.to_accepted if row else 0}
    return {"code": code, "threshold": new, "n": sum(each["n"] for each in modes.values()), **modes}


def change(databases: Databases, administrator_id: uuid.UUID, password: str, code: str, expected: float,
           value: float, origin: str, provisional: bool) -> dict[str, Any]:
    """Sets the method's threshold, where it comes from and whether it is provisional; `expected` is the threshold the
    administrator saw. Answers the method's new state."""
    new, text = checked(code, value), checked_origin(origin)
    with Session(databases.accounts) as records, Session(databases.biometric, expire_on_commit=False) as db:
        accounts.reauthenticate(records, administrator_id, password)
        algorithm = db.get(Algorithm, code, with_for_update=True)
        if algorithm is None:
            raise ThresholdError("unknown_method", 404)
        if algorithm.threshold != expected:
            raise ThresholdError("threshold_changed", 409)  # another administrator changed it since it was read
        if (algorithm.threshold, algorithm.threshold_origin, algorithm.threshold_provisional) == (new, text, provisional):
            raise ThresholdError("nothing_changed")
        accounts.audit(records, administrator_id, "change_threshold", code,
                       {"from": algorithm.threshold, "to": new, "provisional": provisional, "origin": text})
        records.commit()  # the audit entry first: no change takes effect unaudited
        algorithm.threshold, algorithm.threshold_origin = new, text
        algorithm.threshold_provisional, algorithm.threshold_changed_at = provisional, datetime.now(UTC)
        db.commit()
        return state(algorithm)
