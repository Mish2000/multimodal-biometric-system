# Method stories

The data of the client's animated "how it works" stories of the fingerprint methods (H78), computed from synthetic
prints only. The client draws the stories from these files and computes nothing itself.

| Builder | Story | Writes |
| --- | --- | --- |
| `sift.py` | OpenCV SIFT and SIFT + geometry (stage 1) | `client/src/renderer/src/stories/sift/data/`: `story.json` and the display images |

`sift.py` runs in the research project environment (`methods/research-pin.toml` names the pinned research commit):

```
python -I tools/method-stories/sift.py --set SET_DIR --example EXAMPLE_JSON [--sample]
```

- `SET_DIR` is a synthetic set from the system's generator (PNG images at 1000 ppi with their JSON descriptions);
  `EXAMPLE_JSON` names the stored print, the new capture and the other finger, chosen by a rule fixed before any
  method's result was seen. With `--sample` the example's place among the set's sample of pairs is computed as well.
- Every comparison is replayed with the steps the story draws and asserted equal to the engine's own result, so a story
  ends on the score the system gives the same pair. `sift_replica.py` replays OpenCV's orientation vote and descriptor
  for the keypoint the story follows; the builder asserts its angle and all 128 values against OpenCV's own.
- Computation runs on the native 1000 x 1000 images; only the display images are reduced (640 px).
- `story.json` names the source of every part (`sources`), the synthetic inputs by their SHA-256, the thresholds with
  their origin, the example's rule and percentiles, and the research commit, the libraries and the build
  (`provenance`). The real-capture counts it quotes are H71's published aggregates, not samples.
