"""H63: the methods' thresholds as a setting of the administration area, against a real PostgreSQL: who may preview and
change them, the bounds of each scale, the preview's counts by each stored decision (also those made by an earlier
threshold, and without the combined test's comparisons), the password asked again, a threshold changed by another
administrator meanwhile, a save that changes nothing, the audit entry with its details, the stored attempts unchanged,
and the new value in the method's card, its report and the next attempt."""

from __future__ import annotations

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from mbs import thresholds
from mbs.models import Algorithm, Attempt, AuditEntry
from test_api import NEW_PASSWORD, administrator, auth, error, register, sign_in
from test_face import face_client, faces
from test_face_verification import enrolled, verify
from test_history import attempt, combined, world
from test_reports import T0, read, report_of

PREVIEW = "/api/admin/thresholds/{}/preview"
CHANGE = "/api/admin/thresholds/{}"
ORIGIN = "Calibrated on HiScan PRO captures of 24 people"
SIFT_ORIGIN = "SD302 plain vs plain, FAR 0.1 % (RxJ)"


def preview(client, token, code: str, value: float):
    return client.post(PREVIEW.format(code), json={"threshold": value}, headers=auth(token))


def change(client, token, code: str, value: float, *, expected: float, origin: str = ORIGIN,
           provisional: bool = False, password: str = NEW_PASSWORD):
    return client.post(CHANGE.format(code), headers=auth(token),
                       json={"password": password, "expected": expected, "threshold": value, "origin": origin,
                             "provisional": provisional})


def algorithm(databases, code: str) -> Algorithm:
    with Session(databases.biometric) as db:
        return db.get_one(Algorithm, code)


def audited(databases) -> list[AuditEntry]:
    with Session(databases.accounts) as db:
        return list(db.scalars(select(AuditEntry).where(AuditEntry.action == "change_threshold")
                               .order_by(AuditEntry.id)).all())


def test_only_administrators_preview_or_change_a_threshold(client, world):
    register(client, username="other", email="other@example.org", national_id="000000026", phone="050-123-4569")
    other = sign_in(client, "other")
    assert error(preview(client, other, "sface", 0.4)) == (403, "forbidden")
    assert error(change(client, other, "sface", 0.4, expected=0.363)) == (403, "forbidden")
    assert error(client.post(PREVIEW.format("sface"), json={"threshold": 0.4})) == (401, "not_signed_in")
    assert error(client.post(CHANGE.format("sface"), json={})) == (401, "not_signed_in")


def test_the_preview_counts_what_each_stored_decision_would_become(client, databases, world):
    noa, dana, enrolled_ = world["noa"], world["dana"], world["enrolled"]
    finger = enrolled_["noa"]["fingerprint"]
    with Session(databases.biometric) as db, db.begin():
        for score in (614, 383, 100, 58, 57, 8):  # accepted above 57: 614, 383, 100 and 58
            attempt(db, noa, T0, score=score, enrolment_id=finger)
        earlier = attempt(db, noa, T0, score=50, enrolment_id=finger)
        earlier.threshold, earlier.accepted = 40.0, True  # decided by an earlier threshold: it keeps its decision
        attempt(db, noa, T0, mode="identify", score=579, gallery=6, top=finger)
        attempt(db, dana, T0, mode="identify", score=60, gallery=6, top=finger)
        attempt(db, dana, T0, mode="identify", score=17, gallery=6)
        attempt(db, noa, T0, algorithm="pore-sift", score=90, enrolment_id=finger)  # another method's
        # A combined test's fingerprint comparison counts in the combined test only, as in the method's report (H62).
        combined(db, noa, T0, {"fingerprint": 80.0, "face": 0.7}, enrolments=enrolled_["noa"])
    token = world["token"]
    raised = preview(client, token, "opencv-sift", 100)
    assert raised.status_code == 200, raised.text
    assert raised.json() == {"code": "opencv-sift", "threshold": 100.0, "n": 10,
                             "verify": {"n": 7, "to_rejected": 3, "to_accepted": 0},
                             "identify": {"n": 3, "to_rejected": 1, "to_accepted": 0}}
    lowered = preview(client, token, "opencv-sift", 10).json()
    assert (lowered["verify"], lowered["identify"]) == ({"n": 7, "to_rejected": 0, "to_accepted": 1},
                                                        {"n": 3, "to_rejected": 0, "to_accepted": 1})
    # Today's value changes only what another threshold decided: 50 was accepted above 40 and is not above 57.
    assert preview(client, token, "opencv-sift", 57).json()["verify"] == {"n": 7, "to_rejected": 1, "to_accepted": 0}
    assert preview(client, token, "sface", 0.5).json() == {
        "code": "sface", "threshold": 0.5, "n": 0, "verify": {"n": 0, "to_rejected": 0, "to_accepted": 0},
        "identify": {"n": 0, "to_rejected": 0, "to_accepted": 0}}
    assert algorithm(databases, "opencv-sift").threshold == 57.0 and audited(databases) == []  # a preview changes nothing


@pytest.mark.parametrize(("code", "value", "stored"), [
    ("opencv-sift", 1, 1.0), ("opencv-sift", 10_000, 10_000.0), ("opencv-sift", 0, None), ("opencv-sift", 10_001, None),
    ("opencv-sift", 57.5, None), ("learned-pore", 21, 21.0), ("sface", 0.001, 0.001), ("sface", 0.999, 0.999),
    ("sface", 0.4, 0.4), ("ecapa-voxceleb", 0.25, 0.25), ("sface", 0.0005, None), ("sface", 1, None),
    ("sface", 0.3631, None), ("ecapa-voxceleb", 0, None)])
def test_each_scale_keeps_its_bounds(client, world, code, value, stored):
    answer = preview(client, world["token"], code, value)
    if stored is None:
        assert error(answer) == (400, "invalid_threshold")
    else:
        assert answer.status_code == 200 and answer.json()["threshold"] == stored


def test_an_unknown_method_has_no_threshold_to_set(client, world):
    assert error(preview(client, world["token"], "fusion", 50)) == (404, "unknown_method")
    assert error(change(client, world["token"], "fusion", 50, expected=75)) == (404, "unknown_method")
    assert thresholds.SCALE_OF.keys() == {"opencv-sift", "sift-geometry", "pore-sift", "learned-pore", "dense-cnn",
                                          "sface", "ecapa-voxceleb"}  # H71, H74


def test_a_change_needs_the_password_the_value_seen_and_a_difference(client, databases, world):
    token = world["token"]
    assert error(change(client, token, "opencv-sift", 100, expected=57, password="not the right one")) == \
        (403, "wrong_password")
    assert error(change(client, token, "opencv-sift", 100, expected=58)) == (409, "threshold_changed")
    assert error(change(client, token, "opencv-sift", 57, expected=57, origin=f"  {SIFT_ORIGIN} ")) == \
        (400, "nothing_changed")
    for origin in ("   ", "x" * 121, "two\nlines"):
        assert error(change(client, token, "opencv-sift", 100, expected=57, origin=origin)) == (400, "invalid_origin")
    assert error(change(client, token, "opencv-sift", 100.5, expected=57)) == (400, "invalid_threshold")
    found = algorithm(databases, "opencv-sift")
    assert (found.threshold, found.threshold_origin, found.threshold_changed_at) == (57.0, SIFT_ORIGIN, None)
    assert audited(databases) == []


def test_a_change_is_audited_and_only_new_decisions_follow_it(client, databases, world):
    noa, finger, token = world["noa"], world["enrolled"]["noa"]["fingerprint"], world["token"]
    with Session(databases.biometric) as db, db.begin():
        for score in (614, 58, 8):
            attempt(db, noa, T0, score=score, enrolment_id=finger)
    answer = change(client, token, "opencv-sift", 100, expected=57, origin=f" {ORIGIN} ")
    assert answer.status_code == 200, answer.text
    method = answer.json()["method"]
    assert {key: method[key] for key in ("code", "threshold", "threshold_provisional", "threshold_origin")} == \
        {"code": "opencv-sift", "threshold": 100.0, "threshold_provisional": False, "threshold_origin": ORIGIN}
    assert method["threshold_changed_at"] is not None
    (entry,) = audited(databases)
    assert (entry.target, entry.detail) == ("opencv-sift", {"from": 57.0, "to": 100.0, "provisional": False,
                                                            "origin": ORIGIN})
    shown = client.get("/api/admin/audit", headers=auth(token)).json()["entries"][0]
    assert (shown["action"], shown["target"], shown["detail"]) == ("change_threshold", "opencv-sift", entry.detail)
    # Every stored attempt keeps its threshold and its decision; the report counts them by their own.
    with Session(databases.biometric) as db:
        kept = db.execute(select(Attempt.score, Attempt.threshold, Attempt.accepted).order_by(Attempt.score)).all()
    assert [tuple(row) for row in kept] == [(8.0, 57.0, False), (58.0, 57.0, True), (614.0, 57.0, True)]
    found = report_of(read(client, token), "opencv-sift")
    assert (found["threshold"], found["origin"], found["changed_at"]) == (100.0, ORIGIN, method["threshold_changed_at"])
    assert found["earlier"] == [{"threshold": 57.0, "n": 3}] and found["verify"]["accepted"] == 2
    # The users' method cards show the new value, where it comes from and when it was set.
    user = sign_in(client, "noa.b")
    listed = {m["code"]: m for m in client.get("/api/fingerprint/methods", headers=auth(user)).json()["methods"]}
    assert (listed["opencv-sift"]["threshold"], listed["opencv-sift"]["threshold_changed_at"]) == \
        (100.0, method["threshold_changed_at"])
    assert listed["pore-sift"]["threshold_changed_at"] is None
    # Back to the installed value: a second entry, and the history of both stays.
    again = change(client, token, "opencv-sift", 57, expected=100, origin=SIFT_ORIGIN)
    assert again.status_code == 200 and again.json()["method"]["threshold"] == 57.0
    assert [e.detail for e in audited(databases)] == [entry.detail, {"from": 100.0, "to": 57.0, "provisional": False,
                                                                       "origin": SIFT_ORIGIN}]


def test_the_origin_or_the_provisional_flag_may_change_alone(client, databases, world):
    answer = change(client, world["token"], "pore-sift", 37, expected=37, provisional=False)
    assert answer.status_code == 200, answer.text
    found = algorithm(databases, "pore-sift")
    assert (found.threshold, found.threshold_provisional, found.threshold_origin) == (37.0, False, ORIGIN)
    assert audited(databases)[0].detail == {"from": 37.0, "to": 37.0, "provisional": False, "origin": ORIGIN}


def test_the_next_face_verification_follows_the_new_threshold(face_client, databases):
    token = enrolled(face_client)
    admin = administrator(face_client, databases)
    before = verify(face_client, token, variant=3).json()
    assert before["threshold"] == 0.363 and before["threshold_changed_at"] is None
    answer = change(face_client, admin, "sface", 0.999, expected=0.363, origin="A strict test value", provisional=True)
    assert answer.status_code == 200, answer.text
    card = face_client.get("/api/face/method", headers=auth(token)).json()
    assert (card["threshold"], card["threshold_provisional"], card["threshold_origin"]) == \
        (0.999, True, "A strict test value")
    assert card["threshold_changed_at"] == answer.json()["method"]["threshold_changed_at"]
    after = verify(face_client, token, variant=3).json()
    assert (after["threshold"], after["threshold_origin"], after["threshold_provisional"]) == \
        (0.999, "A strict test value", True)
    assert after["accepted"] is (after["score"] > 0.999) and after["threshold_changed_at"] is not None
    with Session(databases.biometric) as db:
        stored = db.scalars(select(Attempt.threshold).order_by(Attempt.at)).all()
    assert stored == [0.363, 0.999]  # the first attempt keeps its own
