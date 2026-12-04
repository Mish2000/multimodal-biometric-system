"""H65: an administrator deletes attempts from the attempt history, against a real PostgreSQL: who may delete, the
password asked again, one attempt with its sealed probe and nothing else, a combined test whole and never one of its
comparisons alone, a capture compared again (H59) that keeps itself, every attempt the filters match when they still
match the number seen, and the audit entry that records how many and which, never a sample."""

from __future__ import annotations

import json
import uuid
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from mbs.models import Attempt, AuditEntry, Enrolment, FusedAttempt
from test_api import NEW_PASSWORD, auth, error, register, sign_in
from test_history import PROBE, SEARCH, T0, attempt, combined, read, world

ONE = "/api/admin/attempts/delete"
MATCHING = "/api/admin/attempts/delete-matching"


def delete_one(client, token, kind: str, row_id, password: str = NEW_PASSWORD):
    return client.post(ONE, json={"password": password, "kind": kind, "id": str(row_id)}, headers=auth(token))


def delete_matching(client, token, expected: int, password: str = NEW_PASSWORD, **filters):
    return client.post(MATCHING, json={"password": password, "expected": expected, **filters}, headers=auth(token))


def audited(databases) -> list[AuditEntry]:
    with Session(databases.accounts) as db:
        return list(db.scalars(select(AuditEntry).where(AuditEntry.action == "delete_attempts")
                               .order_by(AuditEntry.id)).all())


def counts(databases) -> tuple[int, int, int]:
    """Attempts, combined tests and enrolments in the biometric database."""
    with Session(databases.biometric) as db:
        return (db.scalar(select(func.count()).select_from(Attempt)) or 0,
                db.scalar(select(func.count()).select_from(FusedAttempt)) or 0,
                db.scalar(select(func.count()).select_from(Enrolment)) or 0)


def test_only_administrators_delete_attempts(client, databases, world):
    with Session(databases.biometric) as db, db.begin():
        row = attempt(db, world["noa"], T0, enrolment_id=world["enrolled"]["noa"]["fingerprint"]).id
    register(client, username="other", email="other@example.org", national_id="000000026", phone="050-123-4569")
    other = sign_in(client, "other")
    assert error(delete_one(client, other, "attempt", row)) == (403, "forbidden")
    assert error(delete_matching(client, other, 1)) == (403, "forbidden")
    assert error(client.post(ONE, json={})) == (401, "not_signed_in")
    assert error(client.post(MATCHING, json={})) == (401, "not_signed_in")
    assert counts(databases)[0] == 1 and audited(databases) == []


def test_one_attempt_goes_with_its_probe_and_nothing_else(client, databases, world):
    noa, dana, enrolled = world["noa"], world["dana"], world["enrolled"]
    token = world["token"]
    with Session(databases.biometric) as db, db.begin():
        gone = attempt(db, noa, T0, mode="identify", score=12.0, gallery=6, top=enrolled["dana"]["fingerprint"]).id
        kept = attempt(db, dana, T0 + timedelta(minutes=1), modality="face", score=0.712,
                       enrolment_id=enrolled["dana"]["face"]).id
    assert error(delete_one(client, token, "attempt", gone, password="not the right one")) == (403, "wrong_password")
    assert counts(databases) == (2, 0, 6) and audited(databases) == []

    response = delete_one(client, token, "attempt", gone)
    assert response.status_code == 200 and response.json() == {"deleted": 1}
    with Session(databases.biometric) as db:
        assert db.get(Attempt, gone) is None and db.get(Attempt, kept) is not None
    assert counts(databases) == (1, 0, 6)  # the enrolments, the leader's too, stay
    (entry,) = audited(databases)
    assert (entry.target, entry.detail) == ("attempts", {"count": 1, "attempt": {
        "kind": "attempt", "at": T0.isoformat(), "user": "noa.b", "type": "fingerprint", "mode": "identify",
        "method": "opencv-sift", "accepted": False}})
    assert PROBE.decode() not in json.dumps(entry.detail)
    shown = client.get("/api/admin/audit", headers=auth(token)).json()["entries"][0]
    assert (shown["action"], shown["target"], shown["detail"]) == ("delete_attempts", "attempts", entry.detail)
    assert read(client, token)["total"] == 1
    assert error(delete_one(client, token, "attempt", gone)) == (404, "no_such_attempt")
    assert error(delete_one(client, token, "attempt", uuid.uuid4())) == (404, "no_such_attempt")
    assert len(audited(databases)) == 1


def test_a_combined_test_goes_whole_and_never_one_comparison_alone(client, databases, world):
    noa, enrolled = world["noa"], world["enrolled"]
    token = world["token"]
    with Session(databases.biometric) as db, db.begin():
        test = combined(db, noa, T0, {"fingerprint": 383, "face": 0.73, "voice": 0.75}, enrolments=enrolled["noa"])
        test_id, accepted = test.id, test.accepted
        part = db.scalars(select(Attempt.id).where(Attempt.fused_attempt_id == test.id)).first()
        alone = attempt(db, noa, T0 + timedelta(minutes=1), enrolment_id=enrolled["noa"]["fingerprint"]).id
    assert counts(databases) == (4, 1, 6)
    assert error(delete_one(client, token, "attempt", part)) == (404, "no_such_attempt")
    assert error(delete_one(client, token, "combined", alone)) == (404, "no_such_attempt")
    assert counts(databases) == (4, 1, 6)

    assert delete_one(client, token, "combined", test_id).json() == {"deleted": 1}
    assert counts(databases) == (1, 0, 6)  # its three comparisons went with it
    (entry,) = audited(databases)
    assert entry.detail == {"count": 1, "attempt": {"kind": "combined", "at": T0.isoformat(), "user": "noa.b",
                                                    "type": "combined", "mode": "verify", "method": None,
                                                    "accepted": accepted}}


def test_a_capture_compared_again_keeps_the_later_attempt(client, databases, world):
    noa, enrolled = world["noa"], world["enrolled"]
    finger = enrolled["noa"]["fingerprint"]
    with Session(databases.biometric) as db, db.begin():
        first = attempt(db, noa, T0, enrolment_id=finger)
        again = attempt(db, noa, T0 + timedelta(minutes=1), algorithm="pore-sift", score=44, enrolment_id=finger,
                        capture=first.id).id
        first_id = first.id
    assert delete_one(client, world["token"], "attempt", first_id).status_code == 200
    with Session(databases.biometric) as db:
        later = db.get_one(Attempt, again)
        assert later.capture_attempt_id is None and later.probe == PROBE  # its own sealed copy stays


def test_every_attempt_the_filters_match_when_they_still_match_the_number_seen(client, databases, world):
    noa, dana, enrolled = world["noa"], world["dana"], world["enrolled"]
    token = world["token"]
    with Session(databases.biometric) as db, db.begin():
        attempt(db, noa, T0, enrolment_id=enrolled["noa"]["fingerprint"])
        attempt(db, noa, T0 + timedelta(hours=1), modality="face", score=0.191, source="file",
                enrolment_id=enrolled["noa"]["face"])
        combined(db, noa, T0 + timedelta(hours=2), {"fingerprint": 383, "face": 0.73}, enrolments=enrolled["noa"])
        attempt(db, dana, T0 + timedelta(hours=3), enrolment_id=enrolled["dana"]["fingerprint"])
        attempt(db, noa, T0 - timedelta(days=2), modality="voice", score=0.6, enrolment_id=enrolled["noa"]["voice"])
    since = (T0 - timedelta(hours=1)).isoformat()
    assert read(client, token, user="NOA", since=since)["total"] == 3  # two attempts and the combined test

    assert error(delete_matching(client, token, 3, password="wrong")) == (403, "wrong_password")
    assert error(delete_matching(client, token, 2, user="NOA", since=since)) == (409, "attempts_changed")
    assert error(delete_matching(client, token, 4, user="NOA", since=since)) == (409, "attempts_changed")
    assert error(delete_matching(client, token, 1, user="nobody")) == (409, "attempts_changed")
    assert counts(databases) == (6, 1, 6) and audited(databases) == []

    response = delete_matching(client, token, 3, user="NOA", since=since)
    assert response.status_code == 200 and response.json() == {"deleted": 3}
    assert counts(databases) == (2, 0, 6)  # Dana's attempt and Noa's older voice attempt stay
    assert read(client, token, user="NOA", since=since)["total"] == 0
    assert [row["user"]["username"] for row in read(client, token)["rows"]] == ["Dana", "noa.b"]
    (entry,) = audited(databases)
    assert entry.detail == {"count": 3, "filters": {"since": since, "user": "NOA"}}

    assert delete_matching(client, token, 2).json() == {"deleted": 2}  # no filters: everything left
    assert counts(databases) == (0, 0, 6)
    assert audited(databases)[1].detail == {"count": 2, "filters": {}}


def test_the_filters_select_the_rows_the_history_lists(client, databases, world):
    noa, dana, enrolled = world["noa"], world["dana"], world["enrolled"]
    token = world["token"]
    with Session(databases.biometric) as db, db.begin():
        attempt(db, noa, T0, enrolment_id=enrolled["noa"]["fingerprint"])
        attempt(db, noa, T0, algorithm="pore-sift", score=14, enrolment_id=enrolled["noa"]["fingerprint"])
        attempt(db, dana, T0, modality="face", mode="identify", score=0.7, gallery=6, top=enrolled["dana"]["face"],
                source="file")
        attempt(db, dana, T0, modality="voice", mode="identify", score=0.7, gallery=6, top=enrolled["dana"]["voice"])
        combined(db, dana, T0, {"fingerprint": 30, "voice": 0.75}, enrolments=enrolled["dana"])
    # Each set of filters matches one row left; the combined test's two comparisons are never matched on their own.
    for body, n in (({"method": "pore-sift"}, 1), ({"type": "combined"}, 1), ({"source": "file"}, 1),
                    ({"mode": "identify"}, 1), ({"type": "fingerprint", "result": "accepted"}, 1)):
        assert read(client, token, **body)["total"] == n, body
        assert delete_matching(client, token, n, **body).json() == {"deleted": n}, body
        assert read(client, token, **body)["total"] == 0, body
    assert counts(databases) == (0, 0, 6)


def test_the_requests_are_checked(client, world):
    token = world["token"]
    assert client.post(MATCHING, json={"password": NEW_PASSWORD, "expected": 0}, headers=auth(token)).status_code == 422
    assert client.post(ONE, json={"password": NEW_PASSWORD, "kind": "enrolment", "id": str(uuid.uuid4())},
                       headers=auth(token)).status_code == 422
    assert client.post(MATCHING, json={"password": NEW_PASSWORD, "expected": 1, "type": "gait"},
                       headers=auth(token)).status_code == 422
    assert SEARCH.endswith("/search")
