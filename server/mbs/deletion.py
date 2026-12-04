"""H65: an administrator deletes attempts from the attempt history.

One attempt of its own, a combined test whole with its comparisons (never one of them alone, which would leave the
test partial), or every attempt the history's filters match. The attempt's row goes with its sealed probe, and nothing
else: enrolments, templates and accounts stay, and a later attempt that compared the same capture again (H59) keeps
itself and its own sealed copy, its link to the deleted one emptied by the database (ON DELETE SET NULL). A combined
test's comparisons go with it by the same means (ON DELETE CASCADE). This amends H35's and H41's retention, under
which an attempt stayed until the enrolment it compared was deleted.

Deleting asks for the administrator's password again (H12). The audit entry records how many and which: the filters
as chosen, or the one attempt's outcome (when, whose, which test, the decision), never a sample; it is committed
first, so that no deletion takes effect unaudited. A deletion by the filters is refused when the filters no longer
match the number of attempts the administrator saw, as when attempts were made or deleted meanwhile."""

from __future__ import annotations

import uuid
from datetime import UTC
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from . import accounts, history
from .accounts import AccountError
from .db import Databases
from .keys import Keys
from .models import Attempt, FusedAttempt

ATTEMPT, COMBINED = "attempt", history.COMBINED
ACTION = "delete_attempts"
TARGET = "attempts"
BATCH = 1000  # rows deleted by one statement


def _filters_detail(filters: history.Filters) -> dict[str, Any]:
    """The filters as the administrator chose them, the dates in UTC, without the ones left unset."""
    detail: dict[str, Any] = {}
    for name in ("since", "until", "user", "type", "mode", "method", "result", "source"):
        value = getattr(filters, name)
        if value is None or value == "":
            continue
        detail[name] = value.astimezone(UTC).isoformat() if name in ("since", "until") else value
    return detail


def delete_attempt(databases: Databases, keys: Keys, administrator_id: uuid.UUID, password: str, kind: str,
                   attempt_id: uuid.UUID) -> int:
    """Deletes one row of the history: an attempt of its own, or a combined test with its comparisons."""
    with Session(databases.accounts) as records, Session(databases.biometric) as db:
        accounts.reauthenticate(records, administrator_id, password)
        row: Any  # the attempt's columns, or the combined test's
        if kind == ATTEMPT:
            row = db.execute(select(Attempt.at, Attempt.subject_id, Attempt.modality, Attempt.mode, Attempt.algorithm,
                                    Attempt.accepted)
                             .where(Attempt.id == attempt_id, Attempt.fused_attempt_id.is_(None))
                             .with_for_update()).first()
        else:
            row = db.execute(select(FusedAttempt.at, FusedAttempt.subject_id, FusedAttempt.mode, FusedAttempt.accepted)
                             .where(FusedAttempt.id == attempt_id).with_for_update()).first()
        if row is None:
            raise AccountError("no_such_attempt", 404)
        person = history.people(databases, keys).get(row.subject_id)
        described = {"kind": kind, "at": row.at.astimezone(UTC).isoformat(),
                     "user": person.username if person is not None else None,
                     "type": row.modality if kind == ATTEMPT else COMBINED, "mode": row.mode,
                     "method": row.algorithm if kind == ATTEMPT else None, "accepted": row.accepted}
        accounts.audit(records, administrator_id, ACTION, TARGET, {"count": 1, "attempt": described})
        records.commit()  # the audit entry first: no deletion takes effect unaudited
        table = Attempt if kind == ATTEMPT else FusedAttempt
        db.execute(delete(table).where(table.id == attempt_id))
        db.commit()
    return 1


def delete_matching(databases: Databases, keys: Keys, administrator_id: uuid.UUID, password: str,
                    filters: history.Filters, expected: int) -> int:
    """Deletes every row of the history the filters match, when they still match the `expected` number of rows the
    administrator saw; answers how many were deleted."""
    with Session(databases.accounts) as records, Session(databases.biometric) as db:
        accounts.reauthenticate(records, administrator_id, password)
        rows = history.matching(db, history.people(databases, keys), filters)
        if len(rows) != expected:
            raise AccountError("attempts_changed", 409)
        accounts.audit(records, administrator_id, ACTION, TARGET,
                       {"count": len(rows), "filters": _filters_detail(filters)})
        records.commit()  # the audit entry first: no deletion takes effect unaudited
        for kind, table in ((ATTEMPT, Attempt), (COMBINED, FusedAttempt)):
            ids = [row_id for row_kind, row_id in rows if row_kind == kind]
            for start in range(0, len(ids), BATCH):
                db.execute(delete(table).where(table.id.in_(ids[start:start + BATCH])))
        db.commit()
    return len(rows)
