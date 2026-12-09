"""H71: SIFT + geometry, the system's own comparison of OpenCV SIFT's stored templates, through the real API and
database with the fake engines (fakes/fake_engine.py answers `compare_geometry`: 40 for the same finger, otherwise 2)."""

import base64
import struct

from sqlalchemy import select
from sqlalchemy.orm import Session

from mbs.models import Attempt, Template
from test_api import auth
from test_capture_reuse import identify, verify
from test_fingerprint import finger, fp_client, plan, script, service  # noqa: F401
from test_identification import other_enrolled
from test_verification import enrolled

PAIR = struct.pack("<4f", 12, 22, 32, 42)


def templates(databases):
    with Session(databases.biometric) as db:
        return sorted((row.algorithm, str(row.id)) for row in db.scalars(select(Template)))


def test_verification_decides_on_the_stored_sift_templates_with_its_own_threshold(fp_client, script, databases):
    token = enrolled(fp_client, script)
    before = templates(databases)
    assert {code for code, _ in before} == {"opencv-sift"}
    for probe, score, accepted in (("q60:A4", 40, True), ("q60:B1", 2, False)):
        plan(script, finger(probe))
        events = verify(fp_client, token, "sift-geometry")
        result = events[-1]
        assert events[0]["algorithm"] == "sift-geometry" and events[0]["threshold"] == 10
        assert (result["type"], result["algorithm"], result["score"], result["accepted"]) == (
            "verified", "sift-geometry", score, accepted)
        assert (result["threshold"], result["threshold_provisional"]) == (10, False)
        assert result["threshold_origin"] == "the highest H70 different-finger score; SD302 development FAR 0 % (RxJ), 0.015 % (QxJ)"
        assert [c["score"] for c in result["comparisons"]] == [score] * 3
        # the drawn pairs are the ones the geometry counted
        view = result["match_view"]
        assert view["count"] == score and base64.b64decode(view["pairs"]) == PAIR * score
    # no template of its own: the enrolment's OpenCV SIFT templates are read, unchanged
    assert templates(databases) == before
    with Session(databases.biometric) as db:
        rows = db.scalars(select(Attempt).order_by(Attempt.at)).all()
        assert [(a.algorithm, a.score, a.threshold, a.accepted) for a in rows] == [
            ("sift-geometry", 40, 10, True), ("sift-geometry", 2, 10, False)]


def test_the_research_count_is_still_offered_beside_it(fp_client, script, databases):
    token = enrolled(fp_client, script)
    methods = fp_client.get("/api/fingerprint/methods", headers=auth(token)).json()["methods"]
    assert [(m["code"], m["threshold"], m["threshold_provisional"], m["available"]) for m in methods][:2] == [
        ("opencv-sift", 57, False, True), ("sift-geometry", 10, False, True)]
    plan(script, finger("q60:A4"))
    research = verify(fp_client, token, "opencv-sift")[-1]
    assert (research["algorithm"], research["score"], research["threshold"]) == ("opencv-sift", 90, 57)


def test_the_same_capture_is_compared_again_with_the_other_sift(fp_client, script, databases):
    token = enrolled(fp_client, script)
    plan(script, finger("q60:A4"))
    first = verify(fp_client, token, "opencv-sift")[-1]
    events = verify(fp_client, token, "sift-geometry", first["attempt_id"])
    assert events[0]["reused"] is True and "place" not in [e["type"] for e in events]
    second = events[-1]
    assert (second["algorithm"], second["score"], second["capture"]["attempt_id"]) == (
        "sift-geometry", 40, first["attempt_id"])
    again = verify(fp_client, token, "sift-geometry", second["attempt_id"])[-1]
    assert (again["type"], again["error"]) == ("failed", "same_method")


def test_identification_searches_the_gallery_with_its_own_threshold(fp_client, script, service, databases):
    token = enrolled(fp_client, script)
    other_enrolled(fp_client, script)
    plan(script, finger("q60:A4"))
    result = identify(fp_client, token, "sift-geometry")[-1]
    assert (result["type"], result["algorithm"], result["accepted"], result["threshold"]) == (
        "identified", "sift-geometry", True, 10)
    assert [c["score"] for c in result["candidates"]] == [40, 2]
    view = result["match_view"]
    assert view["count"] == 40 and base64.b64decode(view["pairs"]) == PAIR * 40
    with Session(databases.biometric) as db:
        attempt = db.scalars(select(Attempt)).one()
        assert (attempt.mode, attempt.algorithm, attempt.gallery_size, attempt.threshold) == (
            "identify", "sift-geometry", 6, 10)


def test_a_template_of_another_version_is_refused_before_capture(fp_client, script, databases):
    token = enrolled(fp_client, script)
    with Session(databases.biometric) as db, db.begin():
        template = db.scalars(select(Template)).first()
        assert template is not None
        template.version = "older"
    assert verify(fp_client, token, "sift-geometry")[-1]["error"] == "template_version_mismatch"
    assert identify(fp_client, token, "sift-geometry")[-1]["error"] == "template_version_mismatch"
