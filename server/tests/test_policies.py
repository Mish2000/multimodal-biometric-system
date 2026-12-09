"""H64: a new version of the combined test's policy as a setting of the administration area, against a real
PostgreSQL: who may preview and save one, the bounds and the rule that a photo and a recording never pass without a
matching finger, a preview that recomputes every stored test exactly under its own version and counts what a new one
would decide otherwise (an identification's finger by the comparisons its evidence tells, or as unknown when its
evidence reached its cap), the password asked again, a version saved by another administrator meanwhile, a save that
changes nothing, the audit entry, the stored tests unchanged, and the next test following the new version while a
running one keeps its own."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from mbs import fusion, policies
from mbs.models import AuditEntry, FusedAttempt, FusionPolicy
from test_api import NEW_PASSWORD, administrator, auth, error, register, sign_in
from test_face import faces
from test_fingerprint import finger, plan, script, service
from test_fusion import all_client, person, stored, verify
from test_history import METHOD, T0, THRESHOLD, attempt, world
from test_reports import read, report_of
from test_voice import voices

PREVIEW = "/api/admin/fusion/preview"
SAVE = "/api/admin/fusion/policy"
FIRST = {"fingerprint": 55, "face": 25, "voice": 20}
SECOND = {"fingerprint": 70, "face": 15, "voice": 15}
FINGER_LED = {"fingerprint": 90, "face": 5, "voice": 5}
ORIGIN = "Measured on this office's own combined tests"
LATEST = 2  # H72's version, with the first's weights and threshold and SIFT + geometry's curve for the finger


def preview(client, token, weights: dict, threshold: float):
    return client.post(PREVIEW, json={"weights": weights, "threshold": threshold}, headers=auth(token))


def save(client, token, weights: dict, threshold: float, *, expected: int = LATEST, origin: str = ORIGIN,
         password: str = NEW_PASSWORD):
    return client.post(SAVE, headers=auth(token), json={"password": password, "expected": expected, "weights": weights,
                                                        "threshold": threshold, "origin": origin})


def versions(databases) -> list[FusionPolicy]:
    with Session(databases.biometric) as db:
        return list(db.scalars(select(FusionPolicy).order_by(FusionPolicy.id)).all())


def audited(databases) -> list[AuditEntry]:
    with Session(databases.accounts) as db:
        return list(db.scalars(select(AuditEntry).where(AuditEntry.action == "change_fusion_policy")
                               .order_by(AuditEntry.id)).all())


def combined_test(db: Session, subject: uuid.UUID, scores: dict[str, float], *, mode: str = "verify", fingers: int = 1,
         links: dict[str, uuid.UUID] | None = None) -> FusedAttempt:
    """A combined test as H60 saves it under the first version. In 1:N its finger compared three templates of each of
    the leader's fingers, and `links` name the leader's enrolments."""
    policy = fusion.policy_of(db.get_one(FusionPolicy, 1))
    compared = {m: 3 * fingers if (m, mode) == ("fingerprint", "identify") else 3 for m in scores}
    parts = {m: fusion.part(policy, m, METHOD[m], s, THRESHOLD[METHOD[m]], compared[m]) for m, s in scores.items()}
    score = fusion.score_of(policy, {m: p.evidence for m, p in parts.items()})
    named = links or {}
    row = FusedAttempt(id=uuid.uuid4(), at=T0, subject_id=subject, mode=mode, policy_id=1,
                       fingerprint_enrolment_id=named.get("fingerprint") if mode == "verify" else None,
                       face_enrolment_id=named.get("face") if mode == "verify" else None,
                       voice_enrolment_id=named.get("voice") if mode == "verify" else None,
                       gallery_size=2 if mode == "identify" else None, score=score, threshold=policy.threshold,
                       accepted=score > policy.threshold, evidence=sum(p.evidence for p in parts.values()),
                       duration_ms=900)
    db.add(row)
    db.flush()
    for m, piece in parts.items():
        attempt(db, subject, T0, modality=m, mode=mode, score=piece.score, enrolment_id=named.get(m),
                top=named.get(m), gallery=6, fused=row.id, evidence=piece.evidence)
    return row


@pytest.fixture
def stored_tests(databases, world) -> list[FusedAttempt]:
    """Five tests of noa's, as hand-worked with the first version's calibration: the typical one, one that a weak
    finger passes on the face and the voice, one that a strong finger fails on a poor face, an identification led by
    noa's own enrolments (four fingers), and one led by dana's whose finger's evidence reached its cap."""
    noa, enrolled = world["noa"], world["enrolled"]
    with Session(databases.biometric) as db, db.begin():
        made = [
            combined_test(db, noa, {"fingerprint": 383, "face": 0.73, "voice": 0.75}, links=enrolled["noa"]),  # 95.1, accepted
            combined_test(db, noa, {"fingerprint": 30, "face": 0.73, "voice": 0.75}, links=enrolled["noa"]),  # 75.4, accepted
            combined_test(db, noa, {"fingerprint": 601, "face": 0.30, "voice": 0.75}, links=enrolled["noa"]),  # 73.7, rejected
            combined_test(db, noa, {"fingerprint": 383, "face": 0.73, "voice": 0.75}, mode="identify", fingers=4,
                 links=enrolled["noa"]),  # 90.1, found
            combined_test(db, noa, {"fingerprint": 2000, "face": 0.30, "voice": 0.20}, mode="identify",
                 links=enrolled["dana"]),  # 55.0, not found; the finger at its cap
        ]
        for row in made:
            db.expunge(row)
    return made


def test_only_administrators_preview_or_save_a_version(client, world):
    register(client, username="other", email="other@example.org", national_id="000000026", phone="050-123-4569")
    other = sign_in(client, "other")
    assert error(preview(client, other, SECOND, 78)) == (403, "forbidden")
    assert error(save(client, other, SECOND, 78)) == (403, "forbidden")
    assert error(client.post(PREVIEW, json={})) == (401, "not_signed_in")
    assert error(client.post(SAVE, json={})) == (401, "not_signed_in")


@pytest.mark.parametrize(("weights", "threshold", "valid"), [
    ((55, 25, 20), 75, True), ((70, 15, 15), 78, True), ((90, 5, 5), 56, True), ((55, 25, 20), 73, True),
    # A photo and a recording reach 50 + (face + voice) / 2 without a matching finger: it must stay below.
    ((55, 25, 20), 72, False), ((50, 30, 20), 75, False), ((50, 30, 20), 76, True), ((90, 5, 5), 55, False),
    ((5, 5, 90), 95, False),
    # Whole weights from 5 to 90 that sum to 100, and a whole threshold from 55 to 95.
    ((91, 5, 4), 80, False), ((4, 48, 48), 95, False), ((55, 25, 25), 80, False), ((55.5, 24.5, 20), 80, False),
    ((70, 15, 15), 75.5, False), ((70, 15, 15), 96, False), ((90, 5, 5), 54, False)])
def test_each_version_keeps_the_bounds_and_the_finger_rule(client, databases, weights, threshold, valid):
    shares = dict(zip(("fingerprint", "face", "voice"), weights, strict=True))
    answer = preview(client, administrator(client, databases), shares, threshold)
    if valid:
        assert answer.status_code == 200, answer.text
        found = answer.json()
        assert (found["weights"], found["threshold"]) == (shares, float(threshold))
        assert found["without_finger"] == 50 + (weights[1] + weights[2]) / 2
        assert found["ratio"] == pytest.approx(10 ** (0.12 * (threshold - 50)))
    else:
        assert error(answer) == (400, "invalid_policy")


def test_a_version_names_every_modality(client, databases):
    assert preview(client, administrator(client, databases), {"fingerprint": 55, "face": 45}, 80).status_code == 422


def test_each_stored_test_is_recomputed_exactly_under_its_own_version(client, databases, world, stored_tests):
    with Session(databases.biometric) as db:
        loaded = policies._stored(db)
        own = policies._policies(db)[1]
    assert sorted(policies._scores(own, own, each) for each in loaded) == \
        sorted((row.score, row.score) for row in stored_tests)
    # So the first version's values change no decision, and the bars are the report's own.
    same = preview(client, world["token"], FIRST, 75).json()
    nothing = {"to_accepted": 0, "to_rejected": 0, "unknown": 0}
    assert (same["n"], same["verify"], same["identify"]) == (5, {"n": 3, **nothing}, {"n": 2, **nothing})
    assert same["bars"] == report_of(read(client, world["token"]), "combined")["bars"]


def counts(answer: dict) -> tuple[dict, dict]:
    return answer["verify"], answer["identify"]


def test_the_preview_counts_each_decision_a_version_would_change(client, databases, world, stored_tests):
    token = world["token"]
    # 70, 15 and 15 above 75: the weak finger is no longer carried (67.9), the strong one now is (76.2).
    assert counts(preview(client, token, SECOND, 75).json()) == (
        {"n": 3, "to_accepted": 1, "to_rejected": 1, "unknown": 0}, {"n": 2, "to_accepted": 0, "to_rejected": 0, "unknown": 0})
    # Above 85 the identification led by noa's four fingers falls (82.6): its finger compared twelve templates, which
    # its stored evidence tells; three would have given 87.6.
    assert counts(preview(client, token, SECOND, 85).json()) == (
        {"n": 3, "to_accepted": 0, "to_rejected": 1, "unknown": 0}, {"n": 2, "to_accepted": 0, "to_rejected": 1, "unknown": 0})
    # 90, 5 and 5: the capped finger of dana's lead gives between 72.5 and 80.6, so above 75 it is unknown, above 70
    # found, and then led by another registered user.
    led = preview(client, token, FINGER_LED, 75).json()
    assert counts(led) == ({"n": 3, "to_accepted": 1, "to_rejected": 1, "unknown": 0},
                           {"n": 2, "to_accepted": 0, "to_rejected": 1, "unknown": 1})
    lower = preview(client, token, FINGER_LED, 70).json()
    assert counts(lower) == ({"n": 3, "to_accepted": 1, "to_rejected": 1, "unknown": 0},
                             {"n": 2, "to_accepted": 1, "to_rejected": 0, "unknown": 0})
    assert sum(bar["other"] for bar in lower["bars"]) == 1
    assert sum(bar["accepted"] + bar["rejected"] for bar in lower["bars"]) == 5
    assert lower["bars"][0]["k"] < 0 < lower["bars"][-1]["k"] and all(bar["low"] < bar["high"] for bar in lower["bars"])
    assert any(bar["high"] == 70 for bar in lower["bars"])  # the new threshold is an edge
    # A preview changes nothing.
    assert [v.id for v in versions(databases)] == [1, LATEST] and audited(databases) == []


def test_a_stored_comparison_keeps_the_curve_of_the_method_that_made_it(databases, world, stored_tests):
    """H72: under a version that compares the finger by SIFT + geometry, a finger compared by OpenCV SIFT counts by
    OpenCV SIFT's curve, from the test's own version; the face and the voice by the new version's."""
    with Session(databases.biometric) as db:
        loaded = policies._stored(db)
        known = policies._policies(db)
    first, latest = known[1], known[LATEST]
    assert policies._curve(first, latest, "fingerprint") == first.calibration["fingerprint"]
    assert policies._curve(first, latest, "face") == latest.calibration["face"]
    assert policies._curve(latest, latest, "fingerprint") == latest.calibration["fingerprint"]
    weak = next(t for t in loaded if t.mode == "verify" and t.parts["fingerprint"][0] == 30)
    assert policies._evidence(first, latest, weak, "fingerprint") == pytest.approx(
        (fusion.evidence(first, "fingerprint", 30, 3),) * 2)
    # Read by SIFT + geometry's curve, OpenCV SIFT's 30 pairs would have counted as x988 instead of x6.6.
    assert fusion.evidence(latest, "fingerprint", 30, 3) > fusion.evidence(first, "fingerprint", 30, 3) + 2
    # So the first version's values, which the latest keeps, change no stored decision (as in the test above).
    same = policies.preview(databases, FIRST, 75)
    assert (same["verify"]["to_accepted"], same["verify"]["to_rejected"]) == (0, 0)


def test_a_version_needs_the_password_the_version_seen_and_a_difference(client, databases, world):
    token = world["token"]
    assert error(save(client, token, SECOND, 78, password="not the right one")) == (403, "wrong_password")
    assert error(save(client, token, SECOND, 78, expected=1)) == (409, "policy_changed")  # no longer the latest
    assert error(save(client, token, FIRST, 75)) == (400, "nothing_changed")
    assert error(save(client, token, {"fingerprint": 50, "face": 30, "voice": 20}, 75)) == (400, "invalid_policy")
    for origin in ("   ", "x" * 121, "two\nlines"):
        assert error(save(client, token, SECOND, 78, origin=origin)) == (400, "invalid_origin")
    assert [v.id for v in versions(databases)] == [1, LATEST] and audited(databases) == []


def test_a_version_is_audited_and_the_stored_tests_keep_theirs(client, databases, world, stored_tests):
    token = world["token"]
    answer = save(client, token, SECOND, 78, origin=f" {ORIGIN} ")
    assert answer.status_code == 200, answer.text
    saved = answer.json()["policy"]
    assert {key: saved[key] for key in ("id", "weights", "budget", "threshold", "origin")} == \
        {"id": 3, "weights": SECOND, "budget": 6.0, "threshold": 78.0, "origin": ORIGIN}
    _, before, made = versions(databases)
    assert (made.calibration, made.budget) == (before.calibration, before.budget)  # SIFT + geometry's curve copied
    (entry,) = audited(databases)
    assert (entry.target, entry.detail) == ("combined", {
        "from": {"version": LATEST, "weights": FIRST, "threshold": 75.0},
        "to": {"version": 3, "weights": SECOND, "threshold": 78.0}, "origin": ORIGIN})
    shown = client.get("/api/admin/audit", headers=auth(token)).json()["entries"][0]
    assert (shown["action"], shown["target"], shown["detail"]) == ("change_fusion_policy", "combined", entry.detail)
    # Every stored test keeps its version, its threshold and its decision; the report counts them by their own.
    with Session(databases.biometric) as db:
        kept = sorted(tuple(row) for row in db.execute(
            select(FusedAttempt.policy_id, FusedAttempt.threshold, FusedAttempt.accepted)))
    assert kept == [(1, 75.0, False), (1, 75.0, False), (1, 75.0, True), (1, 75.0, True), (1, 75.0, True)]
    found = report_of(read(client, token), "combined")
    assert (found["threshold"], found["policy"]["id"], found["policy"]["weights"], found["policy"]["origin"]) == \
        (78.0, 3, SECOND, ORIGIN)
    assert found["earlier"] == [{"policy": 1, "threshold": 75.0, "n": 5}]
    assert found["verify"]["accepted"] == 2 and found["identify"]["accepted"] == 1
    # Back to the first values: a fourth version and a second entry.
    again = save(client, token, FIRST, 75, expected=3, origin="Back to H60's policy")
    assert again.status_code == 200 and again.json()["policy"]["id"] == 4
    assert [(e.detail or {})["to"]["version"] for e in audited(databases)] == [3, 4]
    assert error(save(client, token, SECOND, 78, expected=3)) == (409, "policy_changed")


def test_the_next_test_follows_a_new_version_and_a_running_one_keeps_its_own(all_client, script, databases, monkeypatch):
    token = person(all_client, script, "A")
    admin = administrator(all_client, databases)
    assert save(all_client, admin, SECOND, 78).status_code == 200
    card = all_client.get("/api/fusion/method", headers=auth(token)).json()
    assert (card["policy"]["id"], card["policy"]["weights"], card["policy"]["threshold"]) == (3, SECOND, 78)
    plan(script, finger("q60:A9"))
    events = verify(all_client, token)
    assert (events[0]["weights"], events[0]["threshold"], events[-1]["policy"]) == (SECOND, 78, 3)
    parts = {p["modality"]: p for p in events[-1]["parts"]}
    assert (parts["face"]["weight"], parts["face"]["points"], parts["voice"]["points"]) == (15, 15, 15)
    assert parts["fingerprint"]["algorithm"] == "sift-geometry"  # the copied curve keeps its method (H72)
    # A version saved while a test runs: the test keeps the version it started with.
    started = fusion._thresholds

    def meanwhile(databases_, names):
        with Session(databases.biometric) as db, db.begin():
            third = db.get_one(FusionPolicy, 3)
            db.add(FusionPolicy(id=4, created_at=datetime.now(UTC), weight_fingerprint=60, weight_face=25,
                                weight_voice=15, budget=third.budget, threshold=80.0, calibration=third.calibration,
                                origin="Saved meanwhile"))
        return started(databases_, names)

    monkeypatch.setattr(fusion, "_thresholds", meanwhile)
    plan(script, finger("q60:A9"))
    events = verify(all_client, token)
    assert (events[0]["threshold"], events[-1]["policy"]) == (78, 3)
    tests_, _ = stored(databases)
    assert sorted(each.policy_id for each in tests_) == [3, 3]
