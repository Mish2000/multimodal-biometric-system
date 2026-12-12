"""H75: the 1:N benchmark on SD302, run against the system itself in the multimodal-server environment.

A throwaway instance, made as the offscreen check makes its own (tools/client-check/throwaway_server.py): its own
PostgreSQL cluster in RUN_DIR, keys held only in memory, free ports, never the real cluster or key file. The plan
of prepare.py is enrolled by the server's own enrolment storage (fingerprint._save, with OpenCV SIFT's and Dense
CNN's templates from the real engines and NFIQ 2's score kept with each placement), one account per enrolled
subject, in stages of a growing gallery. Every search goes through the server's API as the client sends it, with a
stand-in scanner that hands over the prepared image: a search of an enrolled finger signed in as its owner, so the
answer names the finger it found; a stranger's search signed in as another enrolled account, since only an enrolled
account may search. Results go to RUN_DIR/results.jsonl and RUN_DIR/summary.json; the cluster is removed at the end.

Every probe is searched: the quality gate is set to --quality-minimum (0 by default), and each probe's NFIQ 2 score
is kept, so that the summary reports the system's own gate (35, H33) as the share of probes it would refuse and the
accuracy of those it accepts, beside the accuracy on every probe. At the last stage a fixed share of the searches
runs (--full-sample, ordered by a keyed hash of the image), since one search compares the probe with every stored
template; RUN_DIR/stop ends the run after the current search, with its summary. With --resume, a run that was
interrupted (the cluster's keys lived only in its memory, so its database cannot be opened again) enrols the gallery
anew and runs only the searches RUN_DIR/results.jsonl lacks; every score is deterministic, so the rows join.

    python tools/identification-benchmark/benchmark.py RUN_DIR [--stages 10,40,80] [--stage-sample 30,10]
                                                              [--full-sample 260,154] [--sift-sample 3,2]
                                                              [--quality-minimum 0] [--limit N] [--resume]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import socket
import statistics
import sys
import threading
import time
import urllib.error
import urllib.request
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "server"))

import uvicorn  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from mbs import accounts, postgres  # noqa: E402
from mbs import config as settings  # noqa: E402
from mbs import fingerprint as fp  # noqa: E402
from mbs import keys as keyring  # noqa: E402
from mbs.api import create_app  # noqa: E402
from mbs.db import migrate, open_databases  # noqa: E402
from mbs.engines import Engine, Scanner, conda_environment  # noqa: E402
from mbs.models import Algorithm  # noqa: E402
from mbs.outbox import Outbox  # noqa: E402

PASSWORD = "Benchmark password 1"
THRESHOLDS = (5, 7, 10, 13, 15, 20, 25, 30, 40)  # H77: Dense CNN's 128 window scores on a higher scale
GATE = fp.QUALITY_MINIMUM  # the system's own NFIQ 2 gate (H33)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def national_id(number: int) -> str:
    """A valid synthetic Israeli ID: eight digits and their check digit (weights 1 and 2, digits of products summed)."""
    digits = f"{number:08d}"
    total = sum((v - 9 if v > 9 else v) for v in (int(d) * (1 + i % 2) for i, d in enumerate(digits)))
    return digits + str((10 - total % 10) % 10)


def service_for(config, script: Path) -> fp.FingerprintService:
    python, learned = settings.research_python(), settings.learned_python()
    if python is None or learned is None or config.nfiq2_bin is None:
        sys.exit("the research environments or NFIQ 2 are not set up (local/research.toml, local/server.toml)")
    engines, env = ROOT / "engines", conda_environment(python)
    fakes = ROOT / "server" / "tests" / "fakes"
    return fp.FingerprintService(
        scanner=Scanner([sys.executable, str(fakes / "fake_scanner.py"), "--script", str(script)]),
        quality=Engine("nfiq2", [str(python), "-I", str(engines / "nfiq2_quality.py"), str(config.nfiq2_bin)], env),
        sift=Engine(fp.OPENCV_SIFT, [str(python), "-I", str(engines / "opencv_sift.py")], env),
        dense=Engine(fp.DENSE_CNN, [str(learned), "-I", "-B", str(engines / "dense_cnn.py")], conda_environment(learned)),
    )


def enrol(service, databases, keys, subject, finger: int, pngs: list[bytes], version: str) -> list[int | None]:
    """One finger, as an enrolment stores its three placements (H33, H74), without the scanner's checks."""
    chosen, dense, scores = [], [], []
    for placement, png in enumerate(pngs, 1):
        score, checks = fp.capture_quality(service, {"checks": []}, png)
        reply, parts = service.sift.request({"op": "extract"}, [png])
        chosen.append(fp.Kept(placement, datetime.now(UTC), png, checks, score or 0, parts[0], reply["keypoints"],
                              parts[1], parts[2]))
        dense.append(fp.extract_native(service, fp.DENSE_CNN, png))
        scores.append(score)
    fp._save(databases, keys, subject, finger, chosen, version, None, None, dense)
    return scores


class Client:
    """The API as the client calls it: a session per account, and a search as one stream of JSON lines."""

    def __init__(self, url: str, script: Path):
        self.url, self.script, self.tokens = url, script, {}

    def _post(self, path: str, body: dict, token: str | None = None):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        request = urllib.request.Request(self.url + path, data=json.dumps(body).encode(), headers=headers, method="POST")
        return urllib.request.urlopen(request, timeout=3600)

    def token(self, username: str, fresh: bool = False) -> str:
        if fresh or username not in self.tokens:
            with self._post("/api/login", {"login": username, "password": PASSWORD}) as response:
                self.tokens[username] = json.loads(response.read())["token"]
        return self.tokens[username]

    def search(self, username: str, method: str, image: Path) -> tuple[float, list[dict]]:
        self.script.write_text(json.dumps([{"wait": "finger", "file": str(image)}]), encoding="utf-8")
        for attempt in (0, 1):
            try:
                started, events = time.perf_counter(), []
                with self._post("/api/fingerprint/identifications", {"algorithm": method},
                                self.token(username, fresh=attempt == 1)) as response:
                    for line in response:
                        event = json.loads(line)
                        event.pop("image", None)
                        event.pop("match_view", None)
                        events.append(event)
                return time.perf_counter() - started, events
            except urllib.error.HTTPError as error:
                if error.code != 401 or attempt == 1:
                    raise
        raise AssertionError("unreachable")


def outcome(probe: dict, method: str, stage: int, wall: float, events: list[dict]) -> dict:
    last = events[-1] if events else {}
    row = {"stage": stage, "method": method, "image": probe["image"], "subject": probe["subject"],
           "finger": probe["finger"], "set": probe["set"], "mated": probe["mated"], "wall_s": round(wall, 3),
           "status": last.get("type"), "error": last.get("error")}
    quality = next((e for e in events if e.get("type") in ("captured", "rejected")), None)
    if quality is not None:
        check = next((c for c in quality.get("checks", []) if c.get("name") == "quality"), {})
        row["quality"] = check.get("score")
    if last.get("type") == "identified":
        top = last["candidates"][0] if last["candidates"] else {}
        row.update({"duration_ms": last["duration_ms"], "gallery_size": last["gallery_size"],
                    "enrolments": last["enrolments"], "score": last["score"], "threshold": last["threshold"],
                    "accepted": last["accepted"], "tied": last["tied_leaders"],
                    "top_own": top.get("own"), "top_finger": top.get("finger"),
                    "correct": bool(probe["mated"] and top.get("own") and top.get("finger") == probe["finger"]),
                    "own_rank": next((c["rank"] for c in last["candidates"]
                                      if c.get("own") and c.get("finger") == probe["finger"]), None)})
    return row


def summary(rows: list[dict]) -> dict:
    out: dict = {}
    for key in sorted({(r["method"], r["stage"]) for r in rows}):
        group = [r for r in rows if (r["method"], r["stage"]) == key]
        done = [r for r in group if r["status"] == "identified"]
        mated = [r for r in done if r["mated"]]
        strangers = [r for r in done if not r["mated"]]
        walls = sorted(r["wall_s"] for r in done)
        entry = {"searches": len(group), "identified": len(done), "not_searched": len(group) - len(done),
                 "gallery_templates": done[0]["gallery_size"] if done else None,
                 "enrolments": done[0]["enrolments"] if done else None,
                 "seconds_median": statistics.median(walls) if walls else None,
                 "seconds_95th": walls[int(0.95 * (len(walls) - 1))] if walls else None,
                 "server_ms_median": statistics.median(r["duration_ms"] for r in done) if done else None}
        if mated:
            entry["mated"] = len(mated)
            entry["rank1"] = sum(r["correct"] for r in mated) / len(mated)
            entry["fnir"] = {t: sum(not (r["correct"] and r["score"] > t) for r in mated) / len(mated) for t in THRESHOLDS}
            entry["mated_score_median"] = statistics.median(r["score"] for r in mated)
        if strangers:
            entry["strangers"] = len(strangers)
            entry["fpir"] = {t: sum(r["score"] > t for r in strangers) / len(strangers) for t in THRESHOLDS}
            entry["stranger_score_max"] = max(r["score"] for r in strangers)
        gated_mated = [r for r in mated if (r.get("quality") or 0) >= GATE]
        gated_strangers = [r for r in strangers if (r.get("quality") or 0) >= GATE]
        entry["system_gate"] = {
            "minimum": GATE, "refused": sum((r.get("quality") or 0) < GATE for r in done),
            "refused_by_set": {code: sum((r.get("quality") or 0) < GATE for r in done if r["set"] == code)
                               for code in sorted({r["set"] for r in done})},
            "mated": len(gated_mated),
            "rank1": sum(r["correct"] for r in gated_mated) / len(gated_mated) if gated_mated else None,
            "strangers": len(gated_strangers),
            "fpir": {t: sum(r["score"] > t for r in gated_strangers) / len(gated_strangers) for t in THRESHOLDS}
            if gated_strangers else None}
        out[f"{key[0]} at {key[1]} subjects"] = entry
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("run", type=Path)
    parser.add_argument("--stages", default="10,40,80", help="enrolled subjects at each stage; all searches at the last")
    parser.add_argument("--stage-sample", default="30,10", help="enrolled-finger and stranger searches at earlier stages")
    parser.add_argument("--full-sample", default="260,154", help="enrolled-finger and stranger searches at the last stage")
    parser.add_argument("--sift-sample", default="3,2", help="the same for SIFT + geometry at the last stage")
    parser.add_argument("--quality-minimum", type=int, default=0, help="the quality gate during the run (the system's is 35)")
    parser.add_argument("--limit", type=int, default=0, help="at most this many searches at the last stage (a trial)")
    parser.add_argument("--resume", action="store_true", help="keep RUN_DIR/results.jsonl and run only what it lacks")
    args = parser.parse_args()
    run = args.run.resolve()
    plan = json.loads((run / "plan.json").read_text(encoding="utf-8"))
    stages = [int(s) for s in args.stages.split(",")]
    sample_mated, sample_strangers = (int(s) for s in args.stage_sample.split(","))
    sift_mated, sift_strangers = (int(s) for s in args.sift_sample.split(","))
    full_mated, full_strangers = (int(s) for s in args.full_sample.split(","))
    subjects = plan["enrolled_subjects"]
    by_subject: dict[str, list[dict]] = {}
    for entry in plan["gallery"]:
        by_subject.setdefault(entry["subject"], []).append(entry)
    images = run / "images"
    cluster, script, stop = run / "cluster", run / "scanner.json", run / "stop"
    stop.unlink(missing_ok=True)
    if cluster.exists():
        sys.exit(f"{cluster} exists: another benchmark is running, or one did not finish")
    first = set(subjects[:stages[0]])
    sample = ([p for p in plan["probes"] if p["mated"] and p["subject"] in first][:sample_mated]
              + [p for p in plan["probes"] if not p["mated"]][:sample_strangers])
    sift_sample = ([p for p in sample if p["mated"]][:sift_mated] + [p for p in sample if not p["mated"]][:sift_strangers])

    base = settings.load() if settings.LOCAL.exists() else settings.defaults()
    config = replace(base, data_dir=cluster / "data", database_port=free_port(),
                     key_file=cluster / "never-written-keys.json", server_port=free_port())
    keys = keyring.Keys.generate()
    script.write_text("[]", encoding="utf-8")
    postgres.initialize(config, keys)
    postgres.start(config)
    service = None
    try:
        postgres.bootstrap(config, keys)
        databases = open_databases(config, keys)
        try:
            migrate(databases)
            accounts.first_administrator(databases, "admin", "admin@example.com")
            service = service_for(config, script)
            service.quality_minimum = args.quality_minimum
            with Session(databases.biometric) as db:
                version = db.get_one(Algorithm, fp.OPENCV_SIFT).version
            assert version == plan["research_commit"], (version, plan["research_commit"])
            server = uvicorn.Server(uvicorn.Config(create_app(databases, keys, Outbox(run / "outbox"), service, None, None),
                                                   host="127.0.0.1", port=config.server_port, log_level="warning"))
            client = Client(f"http://127.0.0.1:{config.server_port}", script)
            kept: list[dict] = []
            if args.resume and (run / "results.jsonl").exists():
                kept = [json.loads(line) for line in (run / "results.jsonl").read_text(encoding="utf-8").splitlines()
                        if line.strip()]
                kept = [r for r in kept if r.get("status") == "identified"]
            completed = {(r["stage"], r["method"], r["image"]) for r in kept}
            rows: list[dict] = list(kept)
            results = (run / "results.jsonl").open("w", encoding="utf-8")
            for row in kept:
                results.write(json.dumps(row) + "\n")
            results.flush()
            if kept:
                print(f"resuming: {len(kept)} searches kept from the interrupted run", flush=True)
            failure: list[BaseException] = []

            def drive() -> None:
                try:
                    while not server.started:
                        time.sleep(0.1)
                    usernames, enrolled, qualities = {}, 0, []
                    for stage in stages:
                        began = time.perf_counter()
                        for number, subject in enumerate(subjects[enrolled:stage], enrolled + 1):
                            username = f"sd302-{subject}"
                            account = accounts.register(databases, keys, username, f"{username}@example.org",
                                                        f"052{number:07d}", PASSWORD, national_id(10000000 + number))
                            owner = accounts.subject_of(databases, keys, account.id)
                            usernames[subject] = username
                            for entry in by_subject[subject]:
                                pngs = [(images / f"{image}.png").read_bytes() for image in entry["images"]]
                                qualities += enrol(service, databases, keys, owner, entry["finger"], pngs, version)
                        print(f"stage {stage}: enrolled {stage - enrolled} subjects in {time.perf_counter() - began:.0f} s",
                              flush=True)
                        enrolled = stage
                        last = stage == stages[-1]
                        pool = [p for p in plan["probes"] if not p["mated"] or p["subject"] in usernames]
                        pool.sort(key=lambda p: hashlib.sha256(f"identification-benchmark:full|{p['image']}".encode()).hexdigest())
                        pool = [p for p in pool if p["mated"]][:full_mated] + [p for p in pool if not p["mated"]][:full_strangers]
                        work = [(p, fp.DENSE_CNN) for p in (pool if last else sample)]
                        if last and args.limit:  # a trial: some of each kind
                            work = ([w for w in work if w[0]["mated"]][:args.limit - args.limit // 2]
                                    + [w for w in work if not w[0]["mated"]][:args.limit // 2])
                        if last:
                            work += [(p, fp.SIFT_GEOMETRY) for p in sift_sample]
                        operator = usernames[subjects[0]]
                        for count, (probe, method) in enumerate(work, 1):
                            if stop.exists():
                                break
                            if (stage, method, probe["image"]) in completed:
                                continue
                            image = images / f"{probe['image']}.png"
                            try:
                                wall, events = client.search(usernames[probe["subject"]] if probe["mated"] else operator,
                                                             method, image)
                                row = outcome(probe, method, stage, wall, events)
                            except Exception as error:  # recorded, and the run goes on
                                row = {"stage": stage, "method": method, "image": probe["image"], "mated": probe["mated"],
                                       "set": probe["set"], "status": "error", "error": repr(error)}
                            rows.append(row)
                            results.write(json.dumps(row) + "\n")
                            results.flush()
                            if count % 25 == 0 or count == len(work):
                                done = [r for r in rows if r["stage"] == stage and r["method"] == method
                                        and r["status"] == "identified"]
                                print(f"  stage {stage}, {method}: {count} of {len(work)} searches;"
                                      f" median {statistics.median(r['wall_s'] for r in done) if done else 0:.1f} s",
                                      flush=True)
                        if stop.exists():
                            print("stopped by RUN_DIR/stop", flush=True)
                            break
                    report = {"quality_minimum_during_run": args.quality_minimum,
                              "plan": {"enrolled_subjects": len(subjects), "enrolled_fingers": len(plan["gallery"]),
                                       "strangers": len(plan["strangers"]),
                                       "quality_of_enrolled_placements": {
                                           "median": statistics.median(q for q in qualities if q is not None),
                                           "below_35": sum(q is not None and q < 35 for q in qualities),
                                           "count": len(qualities)}},
                              "results": summary(rows)}
                    (run / "summary.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
                    print(json.dumps(report, indent=1), flush=True)
                except BaseException as error:
                    failure.append(error)
                    raise
                finally:
                    server.should_exit = True

            threading.Thread(target=drive, daemon=True).start()
            server.run()
            results.close()
            if failure:
                raise failure[0]
        finally:
            if service is not None:
                service.close()
            databases.dispose()
    finally:
        postgres.stop(config)
        shutil.rmtree(cluster, ignore_errors=True)
        print("stopped and removed the benchmark's cluster", flush=True)


if __name__ == "__main__":
    main()
