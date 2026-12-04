"""H65: an administrator deletes attempts from the attempt history; H66: an account is deleted (at the end).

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

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from . import accounts, history, passwords
from . import keys as keyring
from .accounts import AccountError
from .db import Databases
from .keys import Keys
from .models import (
    ADMIN,
    DISABLED,
    Account,
    Attempt,
    Enrolment,
    FusedAttempt,
    IdentityLink,
    Sample,
    Subject,
    Template,
)
from .models import Session as SignIn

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


# H66: an account deleted, by its user or by an administrator. Administrator accounts are only disabled: the audit log
# names its administrator by the account's row, and it takes inserts only.
#
# The account is disabled and its sessions ended first (with the administrator's audit entry, in one transaction), then
# the subject's biometric data goes in one transaction, then the account's row with its sessions, reset links and
# identity link (the national ID's HMAC too, so the person may register again). A deletion cut short leaves the account
# disabled with its identity link, and deleting it again completes it. Other users' 1:N attempts that one of its
# enrolments led stay, their link to it emptied (H41); the audit log keeps its entries. A save of the account's still
# running when its subject goes fails on the subject's foreign key and keeps nothing (db.account_gone).

def _counts(databases: Databases, subject: uuid.UUID | None) -> dict[str, int]:
    """What goes with the account, as the administration counts it: its enrolments (current and replaced), and its
    attempts as the history lists them, a combined test as one."""
    if subject is None:
        return {"enrolments": 0, "attempts": 0}
    with Session(databases.biometric) as db:
        enrolments = db.scalar(select(func.count()).select_from(Enrolment).where(Enrolment.subject_id == subject)) or 0
        singles = db.scalar(select(func.count()).select_from(Attempt)
                            .where(Attempt.subject_id == subject, Attempt.fused_attempt_id.is_(None))) or 0
        tests = db.scalar(select(func.count()).select_from(FusedAttempt).where(FusedAttempt.subject_id == subject)) or 0
    return {"enrolments": enrolments, "attempts": singles + tests}


def _erase_subject(databases: Databases, subject: uuid.UUID) -> None:
    """The subject's combined tests (their comparisons with them), attempts, templates, samples and enrolments, and the
    subject, in one transaction. The subject is locked first, so a save naming it waits and then fails; when it is gone
    already (a deletion repeated), nothing is left to do."""
    with Session(databases.biometric) as db, db.begin():
        if db.get(Subject, subject, with_for_update=True) is None:
            return
        enrolments = select(Enrolment.id).where(Enrolment.subject_id == subject)
        samples = select(Sample.id).where(Sample.enrolment_id.in_(enrolments))
        db.execute(delete(FusedAttempt).where(FusedAttempt.subject_id == subject))
        db.execute(delete(Attempt).where(Attempt.subject_id == subject))
        db.execute(delete(Template).where(Template.sample_id.in_(samples)))
        db.execute(delete(Sample).where(Sample.enrolment_id.in_(enrolments)))
        db.execute(delete(Enrolment).where(Enrolment.subject_id == subject))
        db.execute(delete(Subject).where(Subject.id == subject))


def _delete(databases: Databases, keys: Keys, account_id: uuid.UUID, password: str,
            administrator_id: uuid.UUID | None) -> None:
    with Session(databases.accounts) as records:
        if administrator_id is not None:
            accounts.reauthenticate(records, administrator_id, password)
        account = records.get(Account, account_id, with_for_update=True)
        if account is None:
            raise AccountError("no_such_account", 404)
        if administrator_id is None and not passwords.verify_password(password, account.password_hash):
            raise AccountError("wrong_password", 403)
        if account.role == ADMIN:
            raise AccountError("administrator_account", 409)
        link = records.get(IdentityLink, account_id)
        subject = None if link is None else uuid.UUID(
            bytes=keyring.open_sealed(keys, keyring.IDENTITY_LINK, account_id.bytes, link.subject))
        account.status = DISABLED
        records.execute(delete(SignIn).where(SignIn.account_id == account_id))
        if administrator_id is not None:
            accounts.audit(records, administrator_id, "delete_account", account.username, _counts(databases, subject))
        records.commit()  # disabled, signed out and audited before anything is deleted
    if subject is not None:
        _erase_subject(databases, subject)
    with Session(databases.accounts) as records, records.begin():
        records.execute(delete(Account).where(Account.id == account_id))


def delete_own_account(databases: Databases, keys: Keys, account_id: uuid.UUID, password: str) -> None:
    """A user deletes their own account with their password. Not audited: the log keeps administrators' changes."""
    _delete(databases, keys, account_id, password, None)


def delete_account(databases: Databases, keys: Keys, administrator_id: uuid.UUID, password: str,
                   account_id: uuid.UUID) -> None:
    """An administrator deletes a user account, with the administrator's password; audited with what went."""
    _delete(databases, keys, account_id, password, administrator_id)
