# 1:N benchmark on SD302 (H75)

Measures how long the system takes to find a finger among many and how often it finds the right one, with the
system's own server, storage and engines, on NIST SD302's test subjects. The results are in
[docs/identification-benchmark.md](../../docs/identification-benchmark.md).

- `prepare.py` runs in the research's project environment (the pinned link of `methods/`): it takes the research's
  test subjects and split, keeps some as strangers, chooses each finger's three enrolment impressions and its search
  impressions, and writes the images, cut or padded to 1000 x 1000 without resampling, with `plan.json`.
- `benchmark.py` runs in the server's environment: a throwaway instance (its own PostgreSQL cluster, keys only in
  memory, removed at the end), the enrolments through the system's storage, and every search through the server's
  API with a stand-in scanner. It writes `results.jsonl` (one line per search) and `summary.json`.

```bash
python tools/identification-benchmark/prepare.py local/benchmark/NAME
python tools/identification-benchmark/benchmark.py local/benchmark/NAME [--stages 10,40,80] [--full-sample 260,154]
```

The run folder must be under the git-ignored `local/`: SD302's images never enter git. `RUN_DIR/stop` ends a run
after the current search, with its summary; `--resume` continues an interrupted one.
