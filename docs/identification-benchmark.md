# 1:N identification on SD302 (H75)

How long the system takes to find a finger among many, and how often it finds the right one, measured on NIST
SD302 with the system's own server, storage and engines. Run on 2026-12-10 to 2026-12-12; aggregate numbers only.

## Setup

- **Instance:** a separate benchmark instance on the system's PC, made as the offscreen check makes its own: a
  PostgreSQL cluster and keys of its own (keys held only in memory), removed after the run. The researcher's
  database was not used, and no SD302 image entered git. System commit 5923f43, with Dense CNN at research version
  7071229 (H74).
- **Subjects:** the 100 test subjects of the research's split (its C1). The other 100 trained Dense CNN or chose its
  checkpoint, so they stay out. Twenty test subjects, chosen by the research's keyed hash, are strangers: none of
  their fingers is enrolled.
- **Gallery:** the other 80 subjects, one account each. Each finger is enrolled with three impressions, as the system
  enrols three placements: the two rolled ones (U and V) and one plain one (J where the finger has it). Every image is
  cut or padded to 1000 x 1000 around the print's centre, without resampling. The enrolments go through the system's
  own storage, with OpenCV SIFT's and Dense CNN's templates from its engines; the scanner's checks are skipped. In
  all 714 fingers and 2,142 templates.
- **Searches:** each one through the server's API, as the client sends it, with a stand-in scanner that hands over
  the prepared image. An enrolled finger is searched with its second plain impression (R or Q), signed in as its
  owner, so that the answer names the finger found; a stranger with each plain impression, signed in as another
  enrolled account, since only an enrolled account may search. Fixed shares ran in the full gallery (the research's
  keyed order): 260 of the 519 enrolled fingers' searches and 154 of the 308 strangers' searches.
- **Quality:** each probe's NFIQ 2 score is kept. The system's gate (35, H33) was off during the run, so every probe
  was searched; below, the results with the gate are given beside those without it.
- **Growth:** the gallery was enrolled in three stages (10, 40 and 80 subjects), with the same 40 searches (30
  enrolled fingers, 10 strangers) at the first two.
- **Machine:** the system's PC (24 logical processors, an RTX 5080 Laptop GPU). A time is the whole search as the
  client waits for it: the quality check, the probe's template, the comparisons, the match drawing of the searcher's
  own finger and the stored attempt.

Windows restarted the PC for an update after 324 of the full gallery's searches. The run resumed with the gallery
enrolled anew and only the missing searches; every score is deterministic, so the two parts join.

## Dense CNN

| Gallery | Searches | Right finger first | Strangers named at 5 / 7 / 10 | Time per search, median (95th) |
| --- | --- | --- | --- | --- |
| 10 subjects, 92 fingers, 276 templates | 40 | 30 of 30 | 0 / 0 / 0 of 10 | 8.2 s (8.8 s) |
| 40 subjects, 352 fingers, 1,056 templates | 40 | 30 of 30 | 0 / 0 / 0 of 10 | 29.4 s (31.8 s) |
| 80 subjects, 714 fingers, 2,142 templates | 414 | 260 of 260 | 17 / 5 / 0 of 154 | 58.7 s (67.0 s) |

- **Accuracy:** every search of an enrolled finger found it first, with no tie at the top. The median score was 523
  and the lowest 25, against a highest stranger score of 10.
- **Strangers:** a stranger is named when the best of the 2,142 comparisons is above the threshold. At the system's
  threshold of 5, set for one comparison (H74), 17 of 154 strangers (11.0 %) were named; at 7, 5 (3.2 %); at 10,
  none. The more templates a search compares, the higher a stranger's best score goes, so 1:N needs a threshold of
  its own, set for the gallery's size. With 154 strangers, none at 10 bounds that rate below about 2 % (95 %).
- **With the system's quality gate:** 113 of the 414 probes score below 35 (R 55, Q 49, J 9) and would be refused,
  the user asked to place the finger again. Of the probes it accepts, 182 of 182 enrolled fingers were found first,
  and 17 of 119 strangers (14.3 %) were named at 5, 5 (4.2 %) at 7, none at 10. The 78 enrolled fingers it would
  refuse were all found first too. Of the gallery's 2,142 placements, 677 score below 35 (median 48).
- **Time:** a search grows in step with the gallery, about 27 ms per stored template, since it compares the probe
  with every template in turn.

## SIFT + geometry

Five searches in the full gallery: the 3 enrolled fingers were found first (295, 163 and 84 points), and the 2
strangers' best scores were 10 and 9, not above its threshold of 10. A search took 299 to 476 s (median 307 s).

## Where the time goes

Measured in one process on these images, a Dense CNN comparison takes about 4 ms: about 3 ms of distances between
2,300 and 15,000 points on the GPU, and 1 to 5 ms of the geometric check on the processor. In a search it costs about
27 ms: for every stored template the server reads it from the database (2.4 to 3.9 MB here) and opens its seal, then
passes it and the probe's template to the engine's process, which parses both before comparing. Most of a search is
moving and parsing the same data again.

## After H76

H76 (2026-12-11) changed the search without changing a score: Dense CNN's engine keeps the gallery's templates
between searches and compares them in four threads on the GPU, and the CPU methods use one worker per logical
processor less two (22 here). Run again in the same full gallery with the same tools (60 Dense CNN searches of the
same probes, 40 of enrolled fingers and 20 of strangers, and 5 with SIFT + geometry):

| Method | Time per search, median (longest) | Before H76 |
| --- | --- | --- |
| Dense CNN | 3.1 s (4.5 s), after a first search of 28.7 s that hands the gallery to the engine | 58.7 s (67.0 s) |
| SIFT + geometry | 132 s (168 s) | 307 s (476 s) |

Every one of the 60 Dense CNN scores equals the score of the same probe before H76.

## Dense CNN's window of 128 (H77)

H77 (2026-12-11) gave Dense CNN the research's window of 128 (its F8, research version 0e6a1d5), a probe described at
the 16 px grid points a comparison reads, and one threshold for 1:1 and 1:N set by this benchmark. Run on 2026-12-12
with the same plan (`prepare.py` again for the new research version: the same subjects, gallery and probes) in the
full gallery at once (80 subjects, 714 fingers, 2,142 templates), with every search of both kinds, Dense CNN only:

| | Dense CNN, window 128 |
| --- | --- |
| Enrolled fingers found first | 519 of 519, no tie at the top (median score 774, lowest 46) |
| Strangers named above 13 / 20 / 25 / 27 | 83 / 11 / 1 / 0 of 308 |
| Highest stranger score | 27 |
| Time per search, median (95th, longest) | 3.06 s (4.25 s, 6.16 s), after a first search of 29.8 s that hands the gallery to the engine |

- **The threshold:** different-finger scores run higher with the 128 window (13 would name 27 % of the strangers),
  and a search compares the probe with every stored template, so the system's threshold for Dense CNN, for 1:1 and
  1:N alike, is 27: the highest stranger score here, provisional. With 308 strangers and none above it, the share
  named is below about 1 % (95 %); the lowest enrolled finger, 46, stays well above it.
- **One comparison at a time:** on the research's SD302 test pairs, above 27 the 128 window accepts 99.10 % of the
  2,109 same-finger pairs (99.24 % above 13) and 2 of the 208,791 different-subject pairs, two QxJ pairs that very
  likely join one finger filed under two subjects (the research's `docs/methods/dense-descriptor.md`).
- **With the system's quality gate:** 208 of the 827 probes score below 35 (R 91, Q 94, J 23) and would be refused;
  of the rest, 376 of 376 enrolled fingers were found first, and the strangers' best was again 27.
- **Time:** a search takes what it took with the 64 window after H76 (3.1 s): the probe is described at its 16 px grid
  only, and a comparison and a template cost as before.

## Limits

- SD302's subjects were captured on one day, so no search crosses sittings; H70 measures that on the HiScan PRO.
- The probes are plain impressions searched against rolled and plain ones, the usual setting of identification, from
  SD302's scanners, not the HiScan PRO.
- One machine and one gallery size per stage; in H75 the fixed shares left the other searches of each kind unrun
  (H77 ran every search in the full gallery).

## Reproduce

```bash
# the research's project environment: the plan and the images, under the git-ignored local/
python tools/identification-benchmark/prepare.py local/benchmark/h75
# the server environment: the instance, the enrolments, the searches; --resume after an interruption
python tools/identification-benchmark/benchmark.py local/benchmark/h75
# H77: the same plan for the research version 0e6a1d5, and every Dense CNN search in the full gallery
python tools/identification-benchmark/prepare.py local/benchmark/h77
python tools/identification-benchmark/benchmark.py local/benchmark/h77 --stages 80 --full-sample 519,308 --sift-sample 0,0
```
