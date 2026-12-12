"""H74: Dense CNN through the real API and database with the fake engine (fakes/fake_engine.py dense: 80 for the
same finger letter, otherwise 4): its catalog entry at the pinned version, its templates at enrolment and on first use,
1:1 with the matched points, and 1:N. H76: in 1:N its engine keeps the gallery's templates between searches. H77: its
threshold on the 128 window's scale, and only a capture compared as the probe is described as one."""

import json
import os

from sqlalchemy import select
from sqlalchemy.orm import Session

from mbs import keys as keyring
from mbs.engines import Engine
from mbs.models import Algorithm, Attempt, Template
from test_api import auth
from test_fingerprint import FAKES, PINNED, PYTHON, finger, fp_client, plan, script, service, subject_of, user  # noqa: F401
from test_identification import identify, other_enrolled
from test_verification import enrolled

THRESHOLD = 27  # H77: Dense CNN's threshold on the 128 window's scale (biometric_0012)


def add_dense(service, log=None):
    service.dense = Engine("dense-cnn", [PYTHON, str(FAKES / "fake_engine.py"), "dense",
                                         *(["--log", str(log)] if log else [])])
    return service.dense


def logged(log, *kinds):
    """The fake engine's log lines of these kinds: by default what a 1:N search handed over (H76)."""
    lines = log.read_text(encoding="utf-8").splitlines() if log.exists() else []
    return [line for line in lines if line.split()[0] in (kinds or ("hold", "search", "drop"))]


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
    assert (dense["threshold"], dense["threshold_provisional"], dense["available"]) == (THRESHOLD, True, False)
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
    assert (result["algorithm"], result["score"], result["threshold"], result["accepted"]) == ("dense-cnn", 80,
                                                                                               THRESHOLD, True)
    assert result["threshold_provisional"] is True and result["match_view"]["count"] == 80
    plan(script, finger("q60:B4"))
    assert verify(fp_client, token)[-1]["accepted"] is False  # another finger scores 4, not above the threshold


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
        assert (attempt.algorithm, attempt.threshold) == ("dense-cnn", THRESHOLD)


def test_1_to_n_hands_the_gallery_to_dense_cnn_once_and_drops_what_a_search_no_longer_uses(fp_client, script, service,
                                                                                            databases, tmp_path):
    log = tmp_path / "dense.log"
    add_dense(service, log)
    token = enrolled(fp_client, script)
    other = other_enrolled(fp_client, script)
    plan(script, finger("q60:A4"))
    assert identify(fp_client, token, algorithm="dense-cnn")[-1]["candidates"][0]["score"] == 80
    first = logged(log)
    assert sum(line.startswith("hold ") for line in first) == 6 and first[-1] == "search 6"
    plan(script, finger("q60:A5"))
    result = identify(fp_client, token, algorithm="dense-cnn")[-1]
    assert [c["score"] for c in result["candidates"]] == [80, 4]
    assert logged(log)[len(first):] == ["search 6"]  # nothing handed over again
    # The other user's finger is deleted: the next search uses three templates, and its end drops the other three.
    assert fp_client.delete("/api/fingerprint/fingers/2", headers=auth(other)).status_code == 204
    plan(script, finger("q60:A6"))
    assert [c["score"] for c in identify(fp_client, token, algorithm="dense-cnn")[-1]["candidates"]] == [80]
    third = logged(log)[len(first) + 1:]
    assert third[0] == "search 3" and sorted(line.split()[0] for line in third[1:]) == ["drop"] * 3


def test_a_restarted_dense_engine_is_handed_the_gallery_again(fp_client, script, service, tmp_path):
    log = tmp_path / "dense.log"
    engine = add_dense(service, log)
    token = enrolled(fp_client, script)
    plan(script, finger("q60:A4"))
    assert identify(fp_client, token, algorithm="dense-cnn")[-1]["accepted"] is True
    engine.close()  # its process ends, and with it the kept templates
    plan(script, finger("q60:A5"))
    assert identify(fp_client, token, algorithm="dense-cnn")[-1]["accepted"] is True
    assert sum(line.startswith("hold ") for line in logged(log)) == 6


def test_only_a_capture_compared_as_the_probe_is_described_as_one(fp_client, script, service, tmp_path):
    """H77: Dense CNN describes a probe at the 16 px grid points a comparison reads; the references it keeps, made at
    enrolment or on first use, have the full grid."""
    token = enrolled(fp_client, script)  # before Dense CNN was set up: its references are made on first use
    log = tmp_path / "dense.log"
    add_dense(service, log)
    plan(script, finger("q60:A4"))
    assert verify(fp_client, token)[-1]["accepted"] is True
    assert logged(log, "extract") == ["extract reference"] * 3 + ["extract probe"]
    plan(script, finger("q60:A5"))
    assert identify(fp_client, token, algorithm="dense-cnn")[-1]["accepted"] is True
    assert logged(log, "extract")[4:] == ["extract probe"]
    other_enrolled(fp_client, script)
    assert logged(log, "extract")[5:] == ["extract reference"] * 3


def test_the_upgrade_drops_the_64_windows_templates_and_moves_the_rest(fp_client, script, service, databases):
    """H77: biometric_0012 deletes Dense CNN's templates (made again on first use), moves the other fingerprint
    templates and rows from 7071229 to the pinned commit, and gives Dense CNN its threshold on the new scale."""
    from alembic import command
    from alembic.config import Config

    from mbs.db import MIGRATIONS, migrate

    add_dense(service)
    token = enrolled(fp_client, script)
    migration = Config()
    migration.set_main_option("script_location", str(MIGRATIONS / "biometric"))
    migration.attributes["engine"] = databases.biometric
    command.downgrade(migration, "biometric_0011")
    earlier = "7071229885115bb5f4976b714ce10fa7f9520828"
    with Session(databases.biometric) as db:
        assert db.get_one(Algorithm, "dense-cnn").threshold == 5 and dense_rows(databases) == []
        assert db.get_one(Algorithm, "opencv-sift").version == earlier
        assert {row.version for row in db.scalars(select(Template).where(Template.algorithm == "opencv-sift"))} == {earlier}
    migrate(databases)
    with Session(databases.biometric) as db:
        dense = db.get_one(Algorithm, "dense-cnn")
        assert (dense.threshold, dense.threshold_provisional, dense.version) == (THRESHOLD, True, PINNED)
        assert {row.version for row in db.scalars(select(Template).where(Template.algorithm == "opencv-sift"))} == {PINNED}
    plan(script, finger("q60:A4"))
    first = verify(fp_client, token)
    assert [e["completed"] for e in first if e["type"] == "preparing_templates"] == [0, 1, 2, 3]
    assert first[-1]["accepted"] is True and len(dense_rows(databases)) == 3


def test_search_workers_follow_the_computer(monkeypatch, script):
    from mbs import fingerprint as fp
    from test_fingerprint import service_for
    monkeypatch.setattr(os, "cpu_count", lambda: 24)
    assert fp.machine_workers() == 22
    monkeypatch.setattr(os, "cpu_count", lambda: 2)
    assert fp.machine_workers() == 1
    monkeypatch.setattr(os, "cpu_count", lambda: None)
    assert fp.machine_workers() == 1
    service = service_for(script)
    service.search_workers = 6
    try:
        engines = service.search_engines()
        assert len(engines) == 6 and service.search_engines("sift-geometry") == engines  # H71: shared processes
    finally:
        service.close()
