"""H74: Dense CNN through the real API and database with the fake engine (fakes/fake_engine.py dense: 80 for the
same finger letter, otherwise 4): its catalog entry at the pinned version, its templates at enrolment and on first use,
1:1 with the matched points, and 1:N."""

import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from mbs import keys as keyring
from mbs.engines import Engine
from mbs.models import Algorithm, Attempt, Template
from test_api import auth
from test_fingerprint import FAKES, PINNED, PYTHON, finger, fp_client, plan, script, service, subject_of, user  # noqa: F401
from test_identification import identify, other_enrolled
from test_verification import enrolled


def add_dense(service):
    service.dense = Engine("dense-cnn", [PYTHON, str(FAKES / "fake_engine.py"), "dense"])
    return service.dense


def verify(client, token, algorithm="dense-cnn"):
    response = client.post("/api/fingerprint/verifications", json={"finger": 7, "algorithm": algorithm}, headers=auth(token))
    assert response.status_code == 200
    return [json.loads(line) for line in response.iter_lines() if line]


def dense_rows(databases):
    with Session(databases.biometric) as db:
        return db.scalars(select(Template).where(Template.algorithm == "dense-cnn")).all()


def test_the_catalog_offers_dense_cnn_once_its_engine_is_set_up(fp_client, service, databases):
    token = user(fp_client)
    methods = fp_client.get("/api/fingerprint/methods", headers=auth(token)).json()["methods"]
    assert [m["code"] for m in methods] == ["opencv-sift", "sift-geometry", "dense-cnn", "learned-pore", "pore-sift"]
    dense = methods[2]
    assert (dense["threshold"], dense["threshold_provisional"], dense["available"]) == (5, True, False)
    add_dense(service)
    assert fp_client.get("/api/fingerprint/methods", headers=auth(token)).json()["methods"][2]["available"] is True
    with Session(databases.biometric) as db:
        assert db.get_one(Algorithm, "dense-cnn").version == PINNED  # H10: the pinned research version
        assert db.get_one(Algorithm, "opencv-sift").version == PINNED  # moved with it: its code did not change


def test_a_new_enrolment_makes_dense_templates_and_1_to_1_shows_the_matched_points(fp_client, script, service,
                                                                                  databases, keys):
    add_dense(service)
    token = enrolled(fp_client, script)
    subject = subject_of(fp_client, databases, keys, token)
    rows = dense_rows(databases)
    assert len(rows) == 3 and all(row.version == PINNED for row in rows)
    for row in rows:
        sealed = keyring.open_sealed(keys, keyring.TEMPLATE, row.id.bytes + subject.bytes + b"dense-cnn", row.data)
        assert sealed.startswith(b"DENSE:A")
    plan(script, finger("q60:A4"))
    events = verify(fp_client, token)
    assert not any(e["type"] == "preparing_templates" for e in events)
    result = events[-1]
    assert (result["algorithm"], result["score"], result["threshold"], result["accepted"]) == ("dense-cnn", 80, 5, True)
    assert result["threshold_provisional"] is True and result["match_view"]["count"] == 80
    plan(script, finger("q60:B4"))
    assert verify(fp_client, token)[-1]["accepted"] is False  # another finger scores 4, not above 5


def test_an_earlier_enrolment_gets_its_dense_templates_once_on_first_use(fp_client, script, service, databases):
    token = enrolled(fp_client, script)  # enrolled before Dense CNN was set up
    add_dense(service)
    plan(script, finger("q60:A4"))
    first = verify(fp_client, token)
    assert [e["completed"] for e in first if e["type"] == "preparing_templates"] == [0, 1, 2, 3]
    ids = {row.id for row in dense_rows(databases)}
    assert len(ids) == 3
    plan(script, finger("q60:A5"))
    assert not any(e["type"] == "preparing_templates" for e in verify(fp_client, token))
    assert {row.id for row in dense_rows(databases)} == ids


def test_1_to_n_with_dense_cnn_ranks_the_own_finger_first(fp_client, script, service, databases):
    add_dense(service)
    token = enrolled(fp_client, script)
    other_enrolled(fp_client, script)
    plan(script, finger("q60:A4"))
    result = identify(fp_client, token, algorithm="dense-cnn")[-1]
    assert result["type"] == "identified" and result["accepted"] is True
    assert [c["score"] for c in result["candidates"]] == [80, 4] and result["candidates"][0]["own"] is True
    with Session(databases.biometric) as db:
        attempt = db.scalars(select(Attempt)).one()
        assert (attempt.algorithm, attempt.threshold) == ("dense-cnn", 5)
