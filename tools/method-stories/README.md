# Method stories

The data of the client's animated "how it works" stories of the fingerprint methods (H78), computed from synthetic
prints only. The client draws the stories from these files and computes nothing itself.

| Builder | Story | Writes |
| --- | --- | --- |
| `sift.py` | OpenCV SIFT and SIFT + geometry (stage 1) | `client/src/renderer/src/stories/sift/data/`: `story.json` and the display images |
| `pores.py` | Pore SIFT and Pore CNN (stage 2) | `client/src/renderer/src/stories/pores/data/`: `story.json` and the display images |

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

`pores.py` runs in the research project environment as well, and runs two helpers in the research's own method
environments: `pores_sift.py` in Pore SIFT's (OpenCV 3.4.18, as the engine) and `pores_cnn.py` in the GPU one (PyTorch):

```
python -I tools/method-stories/pores.py --set SET_DIR --example EXAMPLE_JSON --truth TRUTH_DIR --states STATES_DIR --probe PROBE_JSON [--sample]
```

- `TRUTH_DIR` holds, for each synthetic image, where the generator's pores of that finger lie in it (each placement
  replayed exactly). The story uses it to tell a real pore found twice from the same spot of skin and from a chance
  look-alike; the methods never see it.
- `STATES_DIR` holds the saved states of a repeat of Pore CNN's training (approved on 2026-12-13), kept apart from the
  model the system uses, which stays the pinned one. Its start is rebuilt by the training's own code and seed;
  `PROBE_JSON` is the check that the start rebuilds identically and how far two short runs from it differ on the same
  GPU. The story names these states as a repeat of the training, never as the run that made the model.
- Every count the stories draw is the engines' own pairs and is asserted equal to their score; Pore SIFT's
  description of the pore the story follows is replayed with `sift_replica.py` and asserted equal to OpenCV's own
  values; the pose that lays one print on the other is SIFT + geometry's for the same pair, asserted equal to its
  score.
- No SD302 image, window, description or per-sample value enters the data: the training record (loss and validation
  errors by round) and the results on SD302 are the research's aggregates, quoted with their set and size.
