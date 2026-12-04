"""H66: an account deleted, by its user or by an administrator, against a real PostgreSQL: the passwords asked, every
enrolment with its sealed samples and templates and every attempt and combined test of the subject going with it, the
sessions ended, another user's search that it led kept with the link emptied, the national ID free to register again,
the audit entry of an administrator's deletion, administrator accounts refused, a deletion cut short completed when
repeated, and a save that meets its account deleted keeping nothing."""

from __future__ import annotations

import base64
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from mbs import accounts, deletion
from mbs.db import account_gone
from mbs.models import (
    DISABLED,
    Account,
    Attempt,
    AuditEntry,
    Enrolment,
    FusedAttempt,
    IdentityLink,
    Sample,
    Subject,
    Template,
)
from test_api import NEW_PASSWORD, PASSWORD, auth, error, register, sign_in
from test_face import face_client, faces, raw, taken
from test_history import METHOD, T0, attempt, combined, world


def stored(db: Session, enrolment_id: uuid.UUID, algorithm: str = "opencv-sift") -> None:
    """One sealed sample of an enrolment with one template, as placeholders: the deletion never opens them."""
    sample = Sample(id=uuid.uuid4(), enrolment_id=enrolment_id, placement=1, captured_at=T0, media_type="image/png",
                    data=b"NOT-A-REAL-SAMPLE")
    db.add(sample)
    db.flush()
    db.add(Template(id=uuid.uuid4(), sample_id=sample.id, algorithm=algorithm, version="v", created_at=T0,
                    data=b"NOT-A-REAL-TEMPLATE"))
    db.flush()


def account_id(databases, username: str) -> uuid.UUID:
    with Session(databases.accounts) as db:
        return db.scalars(select(Account.id).where(Account.username == username)).one()


def left(databases, subject: uuid.UUID) -> dict[str, int]:
    """What the biometric database still holds of a subject."""
    with Session(databases.biometric) as db:
        enrolments = select(Enrolment.id).where(Enrolment.subject_id == subject)
        samples = select(Sample.id).where(Sample.enrolment_id.in_(enrolments))

        def count(query) -> int:
            return db.scalar(select(func.count()).select_from(query.subquery())) or 0

        return {"subject": count(select(Subject.id).where(Subject.id == subject)), "enrolments": count(enrolments),
                "samples": count(samples), "templates": count(select(Template.id).where(Template.sample_id.in_(samples))),
                "attempts": count(select(Attempt.id).where(Attempt.subject_id == subject)),
                "tests": count(select(FusedAttempt.id).where(FusedAttempt.subject_id == subject))}


def deletions_audited(databases) -> list[AuditEntry]:
    with Session(databases.accounts) as db:
        return list(db.scalars(select(AuditEntry).where(AuditEntry.action == "delete_account").order_by(AuditEntry.id)))


@pytest.fixture
def data(databases, world):
    """Noa's data: samples and templates, a verification, a combined test, and Dana's search that Noa's print led."""
    noa, dana, enrolled = world["noa"], world["dana"], world["enrolled"]
    with Session(databases.biometric) as db, db.begin():
        for modality in ("fingerprint", "face", "voice"):
            stored(db, enrolled["noa"][modality], METHOD[modality])
        attempt(db, noa, T0, enrolment_id=enrolled["noa"]["fingerprint"])
        combined(db, noa, T0 + timedelta(minutes=1), {"fingerprint": 383, "face": 0.73, "voice": 0.75},
                 enrolments=enrolled["noa"])
        led = attempt(db, dana, T0 + timedelta(minutes=2), mode="identify", score=12.0, gallery=6,
                      top=enrolled["noa"]["fingerprint"]).id
        kept = attempt(db, dana, T0 + timedelta(minutes=3), enrolment_id=enrolled["dana"]["fingerprint"]).id
    return {"led": led, "kept": kept}


def test_a_user_deletes_their_own_account_and_everything_biometric_goes(client, databases, keys, world, data):
    noa, dana = world["noa"], world["dana"]
    token = sign_in(client, "noa.b")
    assert error(client.post("/api/me/delete", json={"password": "not the password"}, headers=auth(token))) == \
        (403, "wrong_password")
    assert left(databases, noa) == {"subject": 1, "enrolments": 3, "samples": 3, "templates": 3, "attempts": 4,
                                    "tests": 1}
    assert client.post("/api/me/delete", json={"password": PASSWORD}, headers=auth(token)).status_code == 204
    assert left(databases, noa) == {"subject": 0, "enrolments": 0, "samples": 0, "templates": 0, "attempts": 0, "tests": 0}
    assert error(client.get("/api/me", headers=auth(token))) == (401, "not_signed_in")
    assert error(client.post("/api/login", json={"login": "noa.b", "password": PASSWORD})) == (401, "wrong_credentials")
    with Session(databases.accounts) as db:
        assert db.scalar(select(func.count()).select_from(Account).where(Account.username == "noa.b")) == 0
        assert db.scalar(select(func.count()).select_from(IdentityLink)) == 1  # Dana's
    with Session(databases.biometric) as db:
        assert db.get_one(Attempt, data["led"]).top_enrolment_id is None  # Dana's search stays, its leader gone (H41)
        assert db.get(Attempt, data["kept"]) is not None
    assert left(databases, dana)["enrolments"] == 3
    assert deletions_audited(databases) == []  # a user's own deletion is not an administrator's change
    # The person may register again with the same national ID.
    again = register(client, username="noa.again", email="noa.again@example.org", national_id="123456782",
                     phone="050-123-4567")
    assert again.status_code == 201, again.text


def test_an_administrator_deletes_a_user_account_and_the_audit_log_says_what_went(client, databases, keys, world, data):
    token, dana = world["token"], world["dana"]
    dana_id = account_id(databases, "Dana")
    route = f"/api/admin/accounts/{dana_id}/delete"
    assert error(client.post(route, json={"password": "not the password"}, headers=auth(token))) == (403, "wrong_password")
    assert left(databases, dana)["enrolments"] == 3 and deletions_audited(databases) == []
    dana_token = sign_in(client, "Dana")
    assert client.post(route, json={"password": NEW_PASSWORD}, headers=auth(token)).status_code == 204
    assert left(databases, dana) == {"subject": 0, "enrolments": 0, "samples": 0, "templates": 0, "attempts": 0,
                                     "tests": 0}
    assert error(client.get("/api/me", headers=auth(dana_token))) == (401, "not_signed_in")
    (entry,) = deletions_audited(databases)
    assert (entry.target, entry.detail) == ("Dana", {"enrolments": 3, "attempts": 2})
    shown = client.get("/api/admin/audit", headers=auth(token)).json()["entries"][0]
    assert (shown["action"], shown["target"], shown["detail"]) == ("delete_account", "Dana", entry.detail)
    assert [a["username"] for a in client.get("/api/admin/accounts", headers=auth(token)).json()["accounts"]] == \
        ["noa.b", "admin"]  # by when they were made
    assert left(databases, world["noa"])["attempts"] == 4  # Noa's own data is untouched
    assert error(client.post(route, json={"password": NEW_PASSWORD}, headers=auth(token))) == (404, "no_such_account")


def test_administrator_accounts_are_only_disabled_and_each_route_has_its_role(client, databases, world):
    token = world["token"]
    own = account_id(databases, "admin")
    assert error(client.post(f"/api/admin/accounts/{own}/delete", json={"password": NEW_PASSWORD},
                             headers=auth(token))) == (409, "administrator_account")
    assert error(client.post("/api/me/delete", json={"password": NEW_PASSWORD}, headers=auth(token))) == \
        (403, "forbidden")
    user = sign_in(client, "noa.b")
    noa = account_id(databases, "noa.b")
    assert error(client.post(f"/api/admin/accounts/{noa}/delete", json={"password": PASSWORD}, headers=auth(user))) == \
        (403, "forbidden")
    assert error(client.post(f"/api/admin/accounts/{uuid.uuid4()}/delete", json={"password": NEW_PASSWORD},
                             headers=auth(token))) == (404, "no_such_account")
    assert error(client.post("/api/me/delete", json={})) == (401, "not_signed_in")
    with Session(databases.accounts) as db:
        assert db.get_one(Account, own).status != DISABLED


def test_a_deletion_cut_short_is_completed_when_repeated(client, databases, keys, world, data, monkeypatch):
    token, noa = world["token"], world["noa"]
    noa_id = account_id(databases, "noa.b")
    route = f"/api/admin/accounts/{noa_id}/delete"

    def cut(databases, subject):
        raise RuntimeError("the biometric database went away")

    monkeypatch.setattr(deletion, "_erase_subject", cut)
    with pytest.raises(RuntimeError):
        client.post(route, json={"password": NEW_PASSWORD}, headers=auth(token))
    with Session(databases.accounts) as db:  # disabled and signed out, its identity link still there
        assert db.get_one(Account, noa_id).status == DISABLED
        assert db.get(IdentityLink, noa_id) is not None
    assert left(databases, noa)["enrolments"] == 3
    assert error(client.post("/api/login", json={"login": "noa.b", "password": PASSWORD})) == (403, "account_disabled")
    monkeypatch.undo()
    assert client.post(route, json={"password": NEW_PASSWORD}, headers=auth(token)).status_code == 204
    assert left(databases, noa)["subject"] == 0
    with Session(databases.accounts) as db:
        assert db.get(Account, noa_id) is None
    assert len(deletions_audited(databases)) == 2  # each try was an administrator's change

    # Cut after the biometric data went: the account's row is what remains, and deleting it again completes.
    dana = world["dana"]
    deletion._erase_subject(databases, dana)
    dana_id = account_id(databases, "Dana")
    assert client.post(f"/api/admin/accounts/{dana_id}/delete", json={"password": NEW_PASSWORD},
                       headers=auth(token)).status_code == 204
    with Session(databases.accounts) as db:
        assert db.get(Account, dana_id) is None


def test_a_save_that_meets_its_subject_deleted_keeps_nothing_and_says_so(face_client, databases, keys):
    assert register(face_client).status_code == 201
    token = sign_in(face_client)
    subject = accounts.user_subject(databases, keys, account_id(databases, "michael"))
    deletion._erase_subject(databases, subject)  # as an administrator's deletion would, while a request is running
    images = [base64.b64encode(raw(variant=v)).decode() for v in range(3)]
    answer = face_client.post("/api/face/enrolments", headers=auth(token), json=taken(*images))
    assert (answer.status_code, answer.json()) == (409, {"error": "account_deleted"})
    with Session(databases.biometric) as db:
        assert db.scalar(select(func.count()).select_from(Enrolment)) == 0
        assert db.scalar(select(func.count()).select_from(Sample)) == 0


def test_only_a_missing_subject_counts_as_an_account_deleted(databases):
    with pytest.raises(IntegrityError) as missing, Session(databases.biometric) as db, db.begin():
        db.add(Enrolment(id=uuid.uuid4(), subject_id=uuid.uuid4(), modality="face", finger=None,
                         created_at=datetime.now(UTC)))
    assert account_gone(missing.value)
    subject = uuid.uuid4()
    with Session(databases.biometric) as db, db.begin():
        db.add(Subject(id=subject))
    with pytest.raises(IntegrityError) as twice, Session(databases.biometric) as db, db.begin():
        db.add(Subject(id=subject))
    assert not account_gone(twice.value)
    assert not account_gone(RuntimeError("anything else"))
