# System specification

Approved on 2026-10-20 (H11–H20 in `docs/decisions.md`),
from the draft of 2026-10-19 as revised on 2026-10-20, and amended with his
approval since (H24 to H69). Every decision is cited by its ID; a change needs
the researcher's approval and a new entry in the decision record.

## 1. Purpose and scope

The identification system of Stage B (H1): a user logs in with email or
username and password, then uses fingerprint (the primary modality), face and
voice, each with enrolment, 1:1 verification and 1:N identification. For each
modality the user chooses the algorithm from short descriptions of its
accuracy, speed and way of working, written for a simple but curious user;
the interface is in English by default, with Hebrew as the other choice
(H31), and verification and identification are built as an impressive,
interactive experience (H6).

Out of scope: liveness detection (H6), SD302 images in the system's databases
(H6), access from other machines or the internet, mobile devices.

One PC runs everything (H11): the researcher's PC with the HiScan PRO, its
integrated camera and its microphones (all present on 2026-10-19 and reported
OK by Windows; the camera and microphones are first tried in their
increments). A USB camera serves too, and the client chooses between the
cameras itself (H48), and between the microphones (H54). The server listens on 127.0.0.1 only.

## 2. Accounts and roles (H12)

- **User account:** registered in the client with the national ID (H3); it
  signs in, enrols each modality, verifies (1:1) and identifies (1:N).
- **Administrator account:** separate and administrative only, with no
  national ID and no biometric data, so privileged work never runs from an
  everyday account (as NIST SP 800-53 AC-6(2) requires). It signs in on the
  same login screen and gets the administration area instead of the
  biometric screens (section 6).
- **Creating administrators:** the first one by a server command on the PC;
  further ones by an administrator in the client, with a one-time password
  that must be changed at the first sign-in.
- **Disabling:** an administrator can disable an account and enable it again;
  a disabled account cannot sign in and leaves the 1:N gallery. The last
  active administrator cannot be disabled.
- **Enforcement:** the server checks the role on every request and refuses
  whatever the role is not given (HTTP 403); the client only shows each role
  its own screens. The separation therefore holds even when someone calls the
  server directly.
- **Re-authentication and audit:** every administrative change (accounts,
  thresholds, the combined test's policy, deleting attempts) asks for the
  administrator's password again and is written to an audit log (time,
  administrator, action, target, and for a threshold or a policy's version what
  changed, H63, H64; for attempts deleted how many and which, H65; for an
  account deleted what went with it, H66) that the client can read but not
  change.

## 3. Architecture (H4)

```
Electron client: React + TypeScript, English or Hebrew (H31)
        │  HTTP on 127.0.0.1, session token; live progress as streamed JSON lines (H33)
FastAPI server: Python 3.12, its own environment
        ├── accounts database (PostgreSQL): accounts, sessions, identity link, audit log
        ├── biometric database (PostgreSQL + pgvector): keyed only by random identifiers
        ├── scanner: ScannerCapture (C#, x86; OEM route H8, guided placements H9,
        │            acquisition mode for the server H33)
        └── engines, one process per method in its own environment (H4):
              fingerprint: OpenCV SIFT, Pore SIFT, Pore CNN
                           (research code through the pinned link, H10),
                           and NFIQ 2's quality score of every capture (H33)
              face: YuNet detection + SFace recognition (H48, its own environment)
              voice: SpeechBrain ECAPA-TDNN (H54, its own environment)
```

- The client starts the local server when it opens and stops it when it
  closes (H67): it runs `python -m mbs serve` with the server environment's
  python, which `python -m mbs setup` records in local/server.toml, holds the
  server's standard input open, and the server stops when that input closes,
  however the client ends. A server already running is used and left
  running; one server runs at a time. The server starts PostgreSQL under the
  user's own account when it is not running, so it needs no Windows service
  and no administrator rights (H19).
- The client's main process is its only network client and keeps the
  session token; the page, sandboxed and without Node.js, reaches it only
  through a preload bridge that offers a fixed list of routes (H26).
- Before any route, the server refuses a request addressed to a host other
  than 127.0.0.1 or localhost, and a body larger than its route takes, which
  it never reads beyond that limit: 64 KiB, or for the face and voice routes
  that take images and recordings what their models allow (H58).
- Live progress during capture (place the finger, placement kept, "lift the
  finger") comes as a streamed HTTP answer of JSON lines, one event each
  (H33, amending this section's WebSocket messages); closing the connection
  cancels the enrolment and stops the scanner. OpenCV SIFT 1:N uses the same
  authenticated event stream for completed-comparison progress (H41).
- The engines are long-running child processes of the server (H13). Each
  message on their standard input and output is a JSON header followed by
  its binary data (images, templates), since one template can take several
  megabytes (5.1). An engine loads its models once and keeps no data between
  requests: the server sends the templates each request needs. For 1:N the
  CPU engines compare in parallel worker processes. Engines need only the
  standard library beyond their method, so the research environments get no
  new packages.
- The acquisition mode of ScannerCapture (`oem-acquire`, H33) returns the
  image and its checks to the server on standard output and writes no file,
  so a raw sample exists on disk only encrypted (H13). It also reports when
  the finger is lifted. Closing a validated OEM channel switches the
  capture illumination off before restoring the prior DPI (H37).

## 4. Data and security (H3, H4, H14)

### Databases

| Database | Tables |
| --- | --- |
| accounts | account (username, email, mobile phone (H29), password hash, role, status, theme (H24), language (H31), created), national ID HMAC (unique; user accounts only), identity link (encrypted random identifier; user accounts only), session, password reset link (H32), audit log |
| biometric | subject (random identifier), algorithm (method, version, threshold), enrolment (subject, modality, finger position, created, replaced), sample (a finding: one encrypted raw capture), template (one per finding and method: encrypted for fingerprints, a vector for face and voice), attempt (section 7) |

The two databases share no key: only the encrypted identity link connects an
account to its subject, and rows of the biometric database name people only
by their subject identifiers. The exact tables, with every column, key and
encrypted value, are in `docs/data-model.md` (H25).

A face image or a voice recording taken from a file (H27) is recognised by its
content, never by its name or stated type, and decoded in its engine; only the
normalised finding is kept, sealed like a capture from the device, so neither
the original file, its metadata nor its name is stored.

### Cryptography (the `cryptography` package for every primitive, H4)

- **National ID (H3):** checked with the Israeli ID check digit, then turned
  into HMAC-SHA256 under its own key for the duplicate check, so a second
  account with the same ID is refused. The number itself is never stored or
  logged.
- **Keys per record (H3, H14):** HKDF-SHA256 of the master secret with a
  random 32-byte salt per record and a label per use. The function is ours;
  the primitives are standard.
- **Encryption (H14):** AES-256-GCM for the identity link (a random 128-bit
  subject identifier), raw samples, the captures of attempts and fingerprint
  templates (templates are only read by the engines); an attempt's outcome
  stays unencrypted so that its history can be filtered (H25). Each
  ciphertext records the version of the key that sealed it, so keys can be
  replaced later, and is bound to its row as associated data, so it cannot
  be moved to another row; in the biometric database it is also bound to its
  subject, so it cannot be moved to another person (H25).
- **Passwords (H14):** Argon2id at RFC 9106's second recommended option (3
  passes, 4 lanes, 64 MiB, 128-bit salt, 256-bit tag); `cryptography`
  documents Argon2id from version 44.0.0 (checked on 2026-10-20; it is tried
  out when the server environment is built). Repeated failed sign-ins are
  slowed down. A new password has 8 to 32 characters with an uppercase
  letter and a digit (H30).
- **Password recovery (H32):** links with a random token stored only as its
  hash, working once and for 30 minutes, with the same answer whether the
  details belong to an account or not.
- **Sessions (H14):** random tokens, stored only as their hashes, that expire
  after inactivity.
- **Face and voice embeddings (H4, H14):** pgvector columns, since pgvector
  cannot search encrypted vectors; like every template they are stored only
  under the subject identifier.
- **Keys (H3, H14):** outside the databases and the code, in a key file
  outside the repository that only the Windows user can read, loaded when the
  server starts. Without it the stored data can be neither read nor linked to
  its accounts, so the researcher keeps a backup copy of it.

Logs never contain national IDs, samples or templates.

## 5. Modalities

Verification and identification in a modality need the user's own enrolment
in it. Otherwise the system says that the modality is not available yet and
offers to enrol now or to return to the home screen (H15, the supervisor's
flow of 2026-10-18).

### 5.1 Fingerprint (primary)

- **Capture:** HiScan PRO at native 1000 ppi through the OEM route (H8), each
  image checked by H7's four checks. A run that fails with OEM status 110 (2
  of 32 runs in H9, each followed by a successful retry) is retried once.
  Every capture then gets NIST's NFIQ 2.3 quality score, computed on a 500
  ppi copy in memory; below the provisional minimum of 35 it is not kept and
  the finger is placed again (H33).
- **Enrolment:** the user chooses the finger; it is captured in three
  separate placements, the finger lifted between them (H6, H9). Templates are
  made for every algorithm from every capture (H6), so a change of algorithm
  needs no new enrolment. Quality check (H15): the enrolment is kept only
  when every pair of its three captures matches with OpenCV SIFT at its
  threshold; otherwise one more placement is asked for. In H10, OpenCV SIFT
  matched 28 of 30 such pairs and none of 405 different-finger pairs.
  OpenCV SIFT is the fixed referee, the later capture as the probe; of more
  than three kept captures, the three whose lowest pair score is highest are
  kept, and after 6 kept placements or 12 captures the enrolment ends unsaved
  (H33). Its progress streams to the client: each placement, its check, the
  kept or refused capture with its pair scores, the three that match as soon
  as they are found, the other methods' templates as they are made, and the
  saved enrolment, which also carries where Pore SIFT found the pores of each
  kept capture (H22, 2026-11-30). At its end the client shows how the
  template is stored (section 6).
  A user can also delete a finger's enrolment, which erases it and the
  enrolments it replaced with their findings and templates (H34).
- **Algorithms:** from the research, unchanged, through the pinned link
  (H10): OpenCV SIFT, Pore SIFT and Pore CNN (its second
  training, H6). Pore SIFT and Pore CNN share one pore detection per
  capture, as in H10. H60 replaces H6's fusion of the three methods by the
  combined test of every modality (5.4).
- **Verification (1:1, H15):** the user picks one of the enrolled fingers;
  the new capture is compared with its three templates, and the highest score
  decides. Implemented with OpenCV SIFT (H35), including the quality gate of
  H33, live progress, cancellation and retry. The result is sent after its
  attempt and encrypted probe are stored. A replaced or deleted enrolment
  invalidates an in-progress comparison before storage. Deleting a finger
  also erases the attempts and probes of all its enrolments (H35).
  H38 adds Pore SIFT and the choice of comparison method, with its provisional
  threshold above 37. New enrolments prepare both methods when available;
  existing ones get missing Pore SIFT templates from their stored captures
  before the first verification in that method. The fixed enrolment referee
  remains OpenCV SIFT. Preparation and storage are atomic and version-checked.
  H39 adds Pore CNN, the research's trained pore network, accepting strictly above the
  provisional threshold of 21. New enrolments share Pore SIFT's detected
  coordinates; existing samples reuse stored coordinates when available.
  Native Pore CNN templates are float16 NPY arrays, as in H10. Method choice
  sits inside verification, before an explicit capture start. Enrolment's
  completion labels its OpenCV SIFT demonstration and shows the other
  methods' three placement-pair scores for illustration, separately from
  the fixed referee's approval.
  A matched result offers a method-change shortcut that keeps the finger;
  the next capture still requires an explicit start (H40).
  H59 offers the shortcut after every result, and with another method the
  same capture can be compared again for ten minutes from when it was taken,
  without the scanner: the server opens it from the earlier attempt's sealed
  probe, so a fingerprint still enters only from the scanner, and NFIQ 2 is
  not repeated. The user chooses between that and a new scan.
  H43 adds an OpenCV SIFT illustration from the same comparison that produced
  the score. The result shows the new capture, the caller's highest-scoring
  stored capture and its counted inlier pairs. Equal scores use the earliest
  stored placement. The server validates the coordinates and count, and
  sends the illustration with the committed result. It lives in the page
  while that result is open, with pointer and keyboard pair selection.
  H44 extends it to Pore SIFT and Pore CNN: the lines join
  the pore pairs that their score counts, mutual nearest descriptors that
  pass the 0.7 ratio check without a geometric check, and the page says so.
  Pore CNN templates hold descriptors only, so the winning comparison is
  repeated once with the pores both templates were described from, and
  its score must equal the deciding one.
- **Identification (1:N, H15):** the new capture is compared with every
  enrolled fingerprint template; candidates are ranked by their highest
  score, and the top one is reported only when it passes the threshold, else
  the result is "not found". The search time grows with the number of
  enrolled templates and is shown to the user.
  H41 implements OpenCV SIFT identification over current enrolments of active
  users. It extracts the probe once and compares references in groups of at
  most four independent engine processes. Gallery membership and threshold
  are fixed at the beginning. Before saving, every participating account,
  enrolment and template membership is rechecked. A changed gallery ends
  the attempt with an error. The client sees the five leading enrolments,
  their scores and the total gallery size. Equal leaders are marked as a
  tie, with deterministic ordering for storage. Results identify the caller's
  own fingers and keep other candidates anonymous (H18).
  H42 extends identification to Pore SIFT and Pore CNN.
  H59 lets another method search the same capture again, as in verification.
  The user chooses the method before starting. Missing templates are prepared
  from sealed captures before the scanner is requested and commit together
  for each enrolled finger. The client reports progress and allows cancellation.
  Completed preparations are reused on retry. Pore SIFT compares in bounded
  CPU groups, and Pore CNN uses one comparison runtime.
  H45 draws the matches of the caller's highest-ranked own print among the
  shown candidates, never another user's: its winning comparison is
  repeated once with the pairs (for Pore CNN, with its pores,
  as H44), and the repeated score must equal the ranked score.
- **Thresholds (H16):** settings per algorithm, kept in the biometric
  database; a comparison is accepted when its score is above its threshold.
  Administrators can change them in the client, each change enters the audit
  log, and every attempt records the threshold it used. At the SD302
  thresholds (RxJ), OpenCV SIFT accepted none of the researcher's 405
  different-finger pairs in H10, but Pore SIFT accepted 71 and Pore CNN 28. The initial values:

  | Algorithm | Accept above | Origin | H10 same finger | H10 different fingers |
  | --- | --- | --- | --- | --- |
  | OpenCV SIFT | 57 | SD302 plain vs plain, FAR 0.1 % (RxJ) | 28 of 30 | 0 of 675 |
  | Pore SIFT | 37 | provisional: the highest H10 different-finger score | 13 of 30 | 0 of 675 |
  | Pore CNN | 21 | provisional: the highest H10 different-finger score | 24 of 30 | 0 of 675 |

  "Same finger" counts the 30 placement pairs of the second set (H10, A);
  "different fingers" counts both comparisons of H10 (A and B). They are
  single comparisons of one person's fingers, the same-finger pairs from one
  session, so they claim no FAR, and the interface marks the pore thresholds
  as provisional. Against the first set, saved six weeks earlier through the
  vendor's window (H10, B), the same thresholds accepted 1, 1 and 11 of 30
  same-finger pairs. Taking the highest of three scores (1:1) accepts at
  least as often as one comparison, for the same finger and for different
  fingers alike.

  The combined test decides by its own rule (5.4, H60). Calibration with other people is not part of
  the build: if the supervisor asks for accuracy on the HiScan PRO, it is a
  separate step (about 10 people for a claim at FAR 1 % and about 20 at FAR
  0.1 %, as estimated on 2026-10-18), after which the thresholds change in
  the administration area with no change to the code.
- **Speed and size (H10, medians):** OpenCV SIFT 0.25 s per capture and
  0.15 s per comparison, with a 4.3 MB template; the pore methods 3.1 s per
  capture, almost all of it pore detection on one CPU thread (the system may
  use more threads), then 32 ms (Pore SIFT) or 0.5 ms (Pore CNN,
  GPU) per comparison, with templates of 0.83 MB and 0.41 MB.

### 5.2 Face

- **Capture:** the PC's cameras, through the client (H48): the built-in one
  or a USB camera, chosen by the client. A camera is known by the USB model in
  its label; the built-in one faces the user (Windows' panel location). With
  the lid closed Windows turns the built-in screen off, and the built-in
  camera, still listed, sends a flat dark picture: it is then tried last, and a
  second of flat frames marks any camera as covered. Cameras plugged in or out
  are followed at once. The order is the user's last choice, then a USB
  camera, then the built-in one; a selector appears when more than one can be
  used. Both are asked for 1280 x 720 at 30 frames a second. The live view is
  mirrored and sends a 320-pixel copy of a frame about five times a second for
  YuNet's face box; frames are never stored. A taken image is the camera's
  frame as a PNG, unmirrored.
- **Checks (H48):** exactly one face, YuNet's score of at least 0.9 (its
  demo's threshold), the whole face inside the image, and at least 112 pixels
  wide (SFace's input, so no face is enlarged); no standard face quality score
  is used yet.
- **Files (H27, H51):** for 1:1 and 1:N only, never for enrolment: JPEG or
  PNG up to 10 MB, at least 240 pixels on the short side and at most 50
  million pixels, with exactly one face; kept as its pixels, as PNG. The
  server reads the kind and the size from the file's header before the
  engine decodes it; OpenCV refuses more than 50 million pixels before
  decoding and turns a photo upright by its EXIF orientation; an image whose
  longer side is above 1920 pixels is detected on and kept as a copy scaled
  down to 1920, and compared on its own pixels (H52). The attempt records
  `source = file`.
- **Face sizes (H52):** YuNet finds faces of about 10 to 300 pixels. When it
  finds none at the image's own size, it looks on smaller copies (960, 640,
  480, 320 pixels); a face found on any copy is found again on the image's own
  pixels, scaled to about 200 pixels wide, and checked, aligned and described
  there. Faces from 112 pixels wide to the whole frame are used; a smaller
  face is refused rather than enlarged.
- **Models:** YuNet for detection (MIT) and SFace for recognition (Apache
  2.0), from OpenCV Zoo, pinned by SHA-256 and run with OpenCV 5.0.0 in the
  face environment (H48). SFace gives an embedding of 128 values, read from
  the model; OpenCV's sample decides "same person" at cosine similarity 0.363
  or more. OpenCV Zoo reports 99.4 % accuracy for SFace in its own evaluation.
- **Enrolment (H17, H48):** three images whose three pairs are all above the
  threshold, as H15 does for fingerprints: another image is taken until six
  pass or twelve are taken. The server keeps nothing between requests and
  checks every image again before it saves. Every face score is pgvector's
  cosine similarity.
- **1:1 (H49):** after SFace's card and an explicit start, one taken image
  that passes the checks is compared with the user's three current embeddings;
  the highest cosine similarity decides, strictly above the threshold, and
  equal scores go to the earliest image. A rejected image makes no attempt and
  ends on its outcome screen (H53). The result shows the new aligned face beside the
  closest enrolled one, whose stored image is extracted again for its owner
  only and must give its stored embedding. The answer also carries the two
  embeddings shown, the new one and the owner's own, so the result can sum
  their products, which is the score; never another user's (H18; H22,
  2026-12-01). The enrolment's answer carries each kept image's embedding.
- **1:N (H50):** after SFace's card and an explicit start, one taken image
  that passes the checks is compared with the current face enrolments of the
  active user accounts, fixed with the threshold when the image arrives. One
  SQL statement ranks the enrolments by their highest cosine similarity, an
  exact pgvector search without an index; the leader is found only strictly
  above the threshold, and equal leaders are marked as a tie. Before the save,
  the accounts, enrolments and templates are checked again, and a changed
  gallery ends the search unsaved. The result shows the five leading
  enrolments, other users anonymous (H18), and the caller's own closest
  enrolled face beside the new one when it is among them.

### 5.3 Voice

- **Capture (H54):** the PC's microphones, through the client, which chooses
  one: the user's last choice, then a camera's own microphone (one device
  group in Chromium), then Windows' default microphone, then the others, USB
  ones first; a microphone that sends only digital silence is passed over, and
  a selector appears when more than one can be used. The sound is taken as it
  is, without the browser's echo cancellation, noise suppression and automatic
  gain, and recorded for five seconds as 16 kHz mono 16-bit PCM in a WAV.
- **Checks (H54):** 3 to 30 seconds long; at least two seconds of speech
  standing at least 15 dB above the room's noise (the recording's quietest
  tenth, in windows of 25 ms every 10 ms, pauses of up to 0.2 s counted as
  speech); at most 0.1 % of the samples at the 16-bit limits. No standard
  voice quality score is used yet.
- **Files (H27, H57):** for 1:1 and 1:N only, never for enrolment: WAV, MP3
  or OGG up to 10 MB, chosen as a recording file in Verify's or Identify's menu
  (as H53). The server takes the kind from the first bytes; the engine
  reads the header with libsndfile before decoding: a WAV (any encoding it
  reads), an OGG of Vorbis or Opus, or an MP3; 16 to 192 kHz, since resampling
  cannot add a band a slower recording lacks; one or two channels; 3 seconds
  to 2 minutes, which replaces H27's 30 seconds (the model's memory grows
  with the length: about 2.3 GB at 2 minutes, 9.9 GB at 10). Only such a file
  is decoded and converted as SpeechBrain's own
  `load_audio` converts it (every channel to 16 kHz, then the channels
  averaged), then made 16-bit PCM; the checks and the model then use it as a
  recording from the microphone. The attempt records `source = file`.
- **Model:** SpeechBrain's ECAPA-TDNN trained on VoxCeleb
  (`speechbrain/spkrec-ecapa-voxceleb`, Apache 2.0): a 192-value embedding
  compared by cosine similarity; SpeechBrain's verification threshold is 0.25,
  and the model card reports an EER of 0.80 % on VoxCeleb1. Its five files
  are pinned by SHA-256 at a Hugging Face commit and run with SpeechBrain
  1.1.2 and PyTorch 2.13.0 for the CPU in the voice environment, always on
  eight threads, so the same recording gives the same values (H54).
- **Enrolment (H17, H54):** three recordings of about four seconds, the user
  reading a sentence shown in the interface's language (H31), another one for
  each recording; the model does not depend on the text. As for the face, the
  three recordings' three pairs must all be above the threshold: another is
  made until six pass or twelve are made, and every score is pgvector's cosine
  similarity. The server keeps nothing between requests and checks every
  recording again before it saves.
- **1:1 (H55):** after the choice of the microphone in Verify's menu (H53, a
  menu since H22, 2026-12-01), one recording that passes the checks is compared with the user's
  three current embeddings; the highest cosine similarity decides, strictly
  above the threshold, and equal scores go to the earliest recording. A
  refused recording makes no attempt and ends on its outcome screen. The
  result shows the new recording beside the closest enrolled one, whose stored
  recording is described again for its owner only and must give its stored
  embedding. As for the face, the answer also carries the two embeddings shown,
  never another user's, and the enrolment's answer each kept recording's (H22,
  2026-12-01).
- **1:N (H56):** after the choice of the microphone in Identify's menu, one
  recording that passes the checks is compared with the
  current voice enrolments of the active user accounts, fixed with the
  threshold when the recording arrives, by the face's one SQL statement (H50);
  the leader is found only strictly above the threshold, and equal leaders are
  marked as a tie. A refused recording makes no attempt, and a changed gallery
  ends the search unsaved. The result shows the five leading enrolments, other
  users anonymous (H18), and the caller's own closest enrolled recording beside
  the new one when it is among them.

Model files are downloaded only with the researcher's approval and pinned by
SHA-256.

### 5.4 The combined test (H60)

- **What it is:** one test over every modality the user enrolled, in 1:1 and
  in 1:N, ending in one score out of 100 of how strongly the evidence points
  to the user. It needs a fingerprint enrolment and at least one more
  modality. The face and the voice come from the PC's devices only, taken for
  the test at most 10 minutes earlier and checked by their own routes before
  the scanner starts; the scan comes last, and the server compares, fuses and
  saves the whole test in that one request.
- **Evidence:** each modality compares as it does alone (OpenCV SIFT, SFace,
  ECAPA-TDNN) and its best score becomes the log10 of its likelihood ratio.
  The fingerprint's curve, ln LR = -5.5696 + 2.1718 ln(1 + pairs), was fitted
  on SD302's plain vs plain development pairs; the face's and the voice's are
  provisional, ln LR = k (s - t), neutral at the model's threshold, with k
  from the published accuracy (38.8 for SFace, 46.4 for ECAPA-TDNN). The best
  of k comparisons counts its ratio divided by k.
- **Points and decision:** the first version's weights 55, 25 and 20 share six orders of
  magnitude: each modality's evidence is capped at 0.06 x its weight, and it
  earns weight x (1 + evidence / cap) / 2 points, half of its weight when it
  says nothing either way. The score is their sum, 50 + 50 x the total
  evidence / 6, accepted above 75, a combined ratio above 1,000. With the
  fingerprint saying nothing, the camera and the microphone reach at most
  72.5.
- **1:N:** the active users enrolled in every modality of the test are ranked
  by their combined score; only the user's own finger is named (H18).
- **Stored:** each comparison is an attempt of its own with its sealed sample
  and its own decision, pointing to the combined test, which records its
  score, threshold, decision, total evidence, duration and policy version
  (section 7). The policy (weights, shared evidence, threshold, calibration
  with its origins) is a versioned table; an administrator makes a new
  version in the combined test's report (H64, section 7), and every stored
  test keeps the version it used and its decision.
- **Screens (H22, 2026-12-02):** the page's plate holds the policy's shares as
  three arcs; the samples are taken before one glass that passes from the
  camera to the microphone to the scanner, over a tray that keeps them; the
  result pours each part's points into one rail of 100 against 75, a part not
  enrolled standing as half of its weight (section 6).

## 6. User experience (H6)

| Screen | Content |
| --- | --- |
| Registration | username, email, mobile phone (H29), password with its strength meter (H30), national ID, with the promise that the ID is never stored; an ID already registered is refused; the language switch (H31). In three steps, each a sub-screen: the details, the password, the national ID; a field the server refuses brings its step back with the reason (H22, 2026-12-02) |
| Login | email or username, password; a user account opens the home screen, an administrator account the administration area; the language switch (H31); under the button, the way to password recovery (H32). The screens before sign-in are a column beside a stage with the system's mark, under a top line with the system's name and the language; signing in takes the mark into the bar (H22, 2026-12-02). While the client starts the server, these screens say so as the mark turns; a start that failed says why, with a new start (H67) |
| Password recovery (H32) | an SMS to the registered mobile phone or an email to the registered address, with the same answer either way; the link opens the screen of the new password, with the strength meter; a link that no longer works offers a new one |
| Frame (H22) | after sign-in, a bar at the top of every screen: the system's mark and name, the places (home, or the administration area, and the settings) and the account's menu with its name, its role and the sign-out; a one-time password's replacement shows no places |
| Home | the greeting and one line; a tile per modality (fingerprint, face, voice) and one for the combined test, each one control with its state: the fingerprint's shows the enrolled fingers on two small hands, which fly into the fingers' screen as it opens (H22, 2026-11-30) |
| Settings (H24) | the theme: light, dark, or Windows' setting (the default), saved per account and applied at once; sign-in and registration follow Windows' setting. The language, English or Hebrew, saved per account (H31). The password's change (H28), on a screen that opens from the settings; a screen of its own for replacing a one-time password (H12). For a user, deleting the account on a screen of its own, with the password (H66). They fit the smallest window without scrolling (H22, 2026-12-02) |
| Modality | enrol, verify (1:1), identify (1:N); before enrolment, verify and identify lead to the message of section 5; an enrolled finger can be enrolled again or its enrolment deleted, after a confirmation (H34). The fingerprint's fingers are chosen on two hands, as they lie on the scanner; a finger not enrolled offers its enrolment only (H22, 2026-11-30). The face's and the voice's pages are a column beside their ring, which flies in from the home's tile; verify and identify are offered only when the modality is enrolled, each opening a glass menu of the device or a file (H53), and the model's card is behind an info control (H22, 2026-12-01) |
| Algorithm choice | one card per algorithm: accuracy, speed, what its template holds and how two templates are compared (H2), in two or three sentences with a small drawing, and whether its threshold is provisional; OpenCV SIFT first, then Pore CNN and Pore SIFT (H18); face and voice have one model each, shown on its card without a choice. The fingerprint's methods are cards beside a column that names the mode and, for verification, the finger, whose name flies there from the fingers' screen; what each card only explains is behind its info control (H22, 2026-11-30) |
| Fingerprint capture | scanner status, finger and placement guide, "lift the finger" between placements, the captured print and its checks with its NFIQ 2 score (H33), the pair scores of the kept placements. Verification's and identification's scan is a column beside the scanner's glass, whose rim is the sensor's red while it waits for the finger; the capture develops on it, and its checks are behind its info control (H22, 2026-11-30). The enrolment's glass is the chosen fingertip, grown from the fingers' screen; each kept capture flies to its place in a tray under the glass, OpenCV SIFT's pair scores are arcs between the places, and the three that match light together (H22, 2026-11-30) |
| Stored template (H33) | after an enrolment, once: the captures with their checks, the pores Pore SIFT found, OpenCV SIFT's points, one point's 128 numbers in SIFT's 4 x 4 x 8 layout, the whole template as a picture, its row with the sealed value's parts, and the pair scores against the threshold; sent from the server's memory before sealing, kept by the page only while the screen is open. Shown as glass layers over the capture that rise from it as the screen opens; a layer chosen from the list turns to face the reader, and a point chosen on the points opens its values; the pair scores and the other methods' are behind an info control (H22, 2026-11-30) |
| Face capture | live camera view with the detected face box and what to do next; the camera chosen by the client, with a selector when more than one can be used; after an enrolment, the three aligned faces and their pair scores (H48). Since 2026-12-01 (H22) the face's capture is a column beside the camera's glass, the page's ring grown into it, whose headline is the camera's guidance and whose rim is the sensor's red while it is live; a refused image dims with its reason, its checks behind the glass's info control. Each kept face lifts from where it lay in the picture and flies to a tray under the glass, the pair similarities are arcs between the places, and the three that match fly on to the stored enrolment, each inside a ring of its own 128 values |
| Voice capture | the sentence to read in the interface's language, a level meter and a timer; the microphone chosen by the client, with a selector when more than one can be used; after an enrolment, the three recordings as waveforms with playback, their checks and their pair scores (H54). Since 2026-12-01 (H22) the voice's capture is a column beside the microphone's glass, the page's ring grown into it, whose headline is the sentence to read; the glass draws the recording as a row of bars, left to right in both languages, its rim the sensor's red while it records, and before that its first bar follows the microphone's level; a refused recording dims with its reason, its checks behind the glass's info control. Each kept recording flies to a tray under the glass as a round plate of its bars, the pair similarities are arcs between the places, and the three that match fly on to the stored enrolment, each a plate that can be played inside a ring of its own 192 values |
| 1:1 result | the new print beside the enrolled one with lines between matched points or pores, the new aligned face beside the closest enrolled one (H49), or the new recording beside the closest enrolled one as waveforms that can be played (H55), a score gauge marked with the threshold, the decision and the time it took. For the face and the voice, the new sample flies from the glass to the first plate, each sample inside the ring of its values (a recording can be played), and between them the products of the two are swept around their own ring while their running sum counts up to the score on a rail with the threshold; the details are behind an info control (H22, 2026-12-01). For the fingerprint the capture flies from the scanner's glass to the result's stage, lands flat beside the stored one, and the stage tilts both into reliefs and draws the pairs; the three comparisons, the time, the threshold's origin and the capture's checks are behind an info control (H22, 2026-11-30) |
| 1:N result | an animated pass over the enrolled gallery, the ranked candidates with their scores, the top one marked when it passes the threshold; for the face the search takes milliseconds, so the pass plays once, for about 0.6 s, when the answer arrives (skipped when Windows' animation effects are off), and the caller's own closest enrolled face is shown beside the new one when it is among the five candidates (H50); the voice does the same, with its own closest enrolled recording beside the new one, both of which can be played (H56; plates in rings since H22, 2026-12-01). For the fingerprint, small anonymous plates, one per enrolment, light as the search reaches them; the result names the verdict and who leads, lists the five leading candidates and draws the caller's own print on the stage when it is among them (H22, 2026-11-30) |
| Combined test (H60) | a column beside the test's plate, the home tile's three arcs flown in, each as long as its part's share of the 100 points; Verify a glass menu of the enrolled fingers, Identify, the rules behind an info control. The samples as the capture screens: one glass passing from the camera to the microphone to the scanner over a tray that keeps what was taken, each sample flying to its place. The result: the samples on their plates, the face and the recording in the rings of their values, each part's points poured in turn into one rail of 100 against 75, the verdict after; in 1:N the leading people as short rails, others without a name (H18); the details behind an info control (H22, 2026-12-02) |
| Administration area (H12) | its sections as tabs under the bar (H61): accounts with role and status, new administrators, disabling and enabling, deleting a user account (H66); the attempt history with filters (H61), where one attempt, a combined test whole or every attempt the filters match can be deleted (H65); the reports per method and for the combined test (H62); each method's threshold, changed in its own report (H63); a new version of the combined test's policy, made in its report (H64); the audit log; never national IDs or samples |

OpenCV SIFT comes first because its threshold is the only one that is not
provisional on the HiScan PRO, it did best there (28 of 30 same-finger pairs,
none of 675 different-finger pairs) and its 1:1 is the fastest (0.4 s);
Pore CNN, the research's own method, comes next.

Accuracy shown for fingerprint algorithms (H18): the SD302 plain vs plain
test result, measured on other scanners at the SD302 thresholds (TAR at FAR
0.1 %: Pore CNN 95.1 % and 93.4 %, Pore SIFT 77.9 % and 78.5 %,
OpenCV SIFT 70.8 % and 68.1 %, RxJ and QxJ), in plain words, because its
sample is far larger than the HiScan check of H10. It stays so until the
thresholds are calibrated with other people (H16); the cards still mark the
provisional thresholds. For the drawings, the engines also
return the matched coordinates; only the research score decides (H18). In 1:N
results, other users appear as "another registered user", without their
names, and drawings use only the user's own prints (H18).

Files for face and voice (H27) stay out of sight until someone looks for
them: the capture from the device is the only prominent action; a small "more
options" button (⋯) beside the device's view opens a menu that takes a file,
and a file dragged onto the window shows the drop target only while it is
dragged. Enrolment offers neither, and a result names its source. For the
face, H53 replaced that menu with a visible choice before 1:1 and 1:N, between
the camera and an existing image, each on a screen of its own; one file at a
time, whose name never leaves the page. Every attempt ends on an outcome
screen whose "again" returns to the choice. The voice offers the same choice
between the microphone and an existing recording (H57).

## 7. Attempts and audit (H6, H12)

Every attempt is stored in the biometric database: time, modality, algorithm,
mode (1:1 or 1:N), score, threshold, decision, duration, the encrypted sample,
the subject of the logged-in user and, in 1:N, the top candidate's enrolment,
and so its subject (H25). Only subject identifiers are stored; the
administration area turns them into usernames through the identity link.

Fingerprint verification stores completed comparisons, accepted or rejected
(H35). Captures rejected by the quality gate, cancelled runs and technical
failures create no comparison record. Its processing time covers quality,
extraction and the three comparisons, excluding the wait for the finger and
database storage. The administration area shows them in the attempt history (H61).

Face verification follows the same rules (H49): a completed comparison is
stored with its sealed image, a rejected image is not, the time runs from the
image's receipt through the comparisons, and deleting the face erases its
verification attempts.

Fingerprint identification follows the same quality and attempt-storage rules
(H41, H42), with the selected method and processing time from receipt of the
accepted scan through all gallery comparisons. Deleting a
leading enrolment sets `top_enrolment_id` to null and retains the attempt,
its score and its sealed probe. This includes identification attempts made
by other users. Re-enrolment retains the previous enrolment and its history.

Face identification follows the same rules (H50): a completed search is
stored, found or not, with its leading enrolment, the number of embeddings
searched and its sealed image; a rejected image is not; the time runs from the
image's receipt through every comparison; and deleting a face keeps the
identification attempts that it led, with their link emptied. An image from
a file (H51) is stored the same way, with `source = file`; a file refused by
its own checks makes no attempt.

Voice verification follows the face's rules (H55): a completed comparison is
stored with its sealed recording, a refused recording is not, the time runs
from the recording's receipt through the comparisons, and deleting the voice
erases its verification attempts.

Voice identification follows the face's rules (H56): a completed search is
stored, found or not, with its leading enrolment, the number of embeddings
searched and its sealed recording; a refused recording is not; the time runs
from the recording's receipt through every comparison; and deleting a voice
keeps the identification attempts that it led, with their link emptied.
A recording from a file (H57) is stored the same way, with `source = file`
and the converted recording as its probe; a file refused by its own checks
makes no attempt.

Administrative changes are stored in the audit log of the accounts database:
time, administrator, action and target (an account, the algorithm whose
threshold changed, the combined test whose policy has a new version, or the
attempts deleted); a
threshold's change also keeps what changed: the earlier and the new value,
whether it is provisional, and where it comes from (H63); a new version keeps
both versions' number, weights and threshold, and where it comes from (H64);
a deletion of attempts keeps how many and which: the one attempt's outcome or
the filters, never a sample (H65); an account deleted keeps how many
enrolments and attempts went with it (H66).

The attempt history (H61) shows administrators every comparison by every
user, newest first, 50 rows at a time, read on after the last row by its time
and identifier, so attempts saved meanwhile shift no page. Its filters are the
dates, a part of the username, the type (fingerprint, face, voice or
combined), 1:1 or 1:N, the method, the result and the source, and they travel
in the request's body, never in its address. A row gives the time, the
username (a disabled account marked), the type and mode, the method, the score
against its own threshold, the decision, the processing time and the source;
in 1:N also the gallery searched and whose enrolment led: the user's own,
another registered user's, or one no longer enrolled, never another person's
name; a capture compared again (H59) names when it was taken. Since Light
Table 3 (H22) each row is one line: the gallery, the leader, a capture
compared again and a provisional threshold are behind the row's details, and
only another registered user found in a search stays on the line. A combined test
is one row with its points, threshold, decision and policy version, which
opens to its comparisons, each with its own threshold and decision, its
evidence and its points. The history reads outcomes only: no sample, probe,
template or embedding is loaded, and the one sealed value opened is each user
account's identity link, which turns subject identifiers into usernames.
Reading it is not a change, so it is not audited.

An administrator may delete attempts from the history (H65): one attempt of
its own, a combined test whole with its comparisons (never one comparison
alone), or every attempt the filters match while they still match the number
the administrator saw. An attempt goes with its sealed sample and nothing
else: enrolments, templates and accounts stay, and a later attempt that
compared the same capture again (H59) keeps itself. Deleting asks for the
password again, and the audit log records how many and which, by the
attempt's outcome or by the filters, never a sample. Until such a deletion an
attempt stays as H35 and H41 keep it.

An account is deleted by its user or by an administrator (H66); an
administrator account is only disabled. The account goes with its sessions,
reset links and identity link, so the person may register again, and the
biometric database loses every enrolment of its subject with the sealed
samples and templates, every attempt and combined test of the subject, and
the subject. Other users' 1:N attempts that it led stay, showing it as no
longer enrolled. The account is disabled and signed out first, so a deletion
cut short is completed by deleting it again; a save of the account still
running meanwhile keeps nothing and says the account was deleted.

The reports (H62) sum the same attempts per method and for the combined test,
under the history's filters of dates, 1:1 or 1:N, and source: each report
counts exactly the attempts the history lists under the same filters, and
leads to them. A method's report counts its comparisons of their own; the
comparisons inside a combined test count in the combined test's report, as
the history lists them inside their test. A report gives the current threshold
with where it comes from (a provisional one marked); the attempts accepted and
rejected in 1:1, found and not found in 1:N with whose enrolment led a found
search (the user's own, another registered user's, or one no longer enrolled,
never a name); the processing time's median and, from 10 attempts on, its 90th
percentile, for each mode; every score in bars over the results' rail, aligned
so that the threshold is an edge between two bars (fingerprint pairs doubling
from bar to bar, which is ln(1 + pairs), similarities by 0.05, points by 5),
each attempt marked by its own decision; and the attempts of each day of the
PC's clock (of each hour today, of each week in a range longer than 62 days).
The combined test's report adds its policy version and how often the test
overruled the fingerprint alone: rescued (the fingerprint comparison not
above its threshold, the test accepted) and stopped (the other way round).
Attempts decided by an earlier threshold or policy keep their own decision,
and a line says how many. Everything is counted in PostgreSQL in one snapshot
and only sums leave it: no sample, probe, template, embedding or identity link
is read. The days start at the PC's own midnight, in the time zone the client
names, which the server checks against PostgreSQL's list. Reading the reports
is not a change, so it is not audited.

A method's threshold (H63) is an administrator's setting, changed in the
method's own report, on its rail: the threshold is a handle there, and the
new value is set by dragging it, by the arrow keys or typed in the editor
that grows out of it (Light Table 3, H22), on the method's scale (whole
pairs from 1 to 10,000; a similarity from 0.001 to 0.999 in thousandths),
with where the new value comes from (1 to 120 characters, kept as typed) and
whether it is provisional. While it is changed the report's filters are
cleared, and a preview counts the method's stored comparisons of their own
that the new value would have decided otherwise, in each mode and each
direction, each by its own decision; a comparison inside a combined test is
left out, as in the report. Saving asks for the administrator's password
again; it is refused when another administrator changed the threshold since
it was read, or when it changes nothing. The audit entry is committed before
the change takes effect, so no change is unaudited. New attempts and new
enrolments follow the new value (OpenCV SIFT's also decides every fingerprint
enrolment, as H33's referee); an attempt or an enrolment already running
keeps the value it started with, and stored attempts keep their own threshold
and decision. In a combined test each method's own decision follows its
threshold as the test starts, while its points and the test's decision come
from the policy's calibration. Once an administrator set a threshold, the
screens name where it comes from, as typed, and the day it was set, in place
of the texts written for the installed thresholds.

A new version of the combined test's policy (H64) is made in the combined
test's report, on its rail of 0 to 100, as a method's threshold is: the three
weights, whole numbers from 5 to 90 that sum to 100, set by two dividers of
one bar, and the threshold, whole points from 55 to 95, with where the
version comes from; the shared evidence and the calibration are copied from
the version before. A version is refused when a photo and a recording could
pass without a matching finger: 50 + (face + voice) / 2 must stay below the
threshold. While it is made, a preview recomputes every stored combined test
under it from the scores its comparisons stored and counts the decisions that
would differ from each test's own; a verification is recomputed exactly, an
identification by its stored leader alone, and one whose finger's evidence
reached its cap is counted apart when the new threshold falls inside the
range it could have. Saving asks for the administrator's password again; it
is refused when another administrator saved a version since, or when it
changes nothing, and the audit entry is committed first. New tests follow the
new version, a running test keeps the one it started with, and stored tests
keep theirs.

## 8. Repository and environments

```
client/    Electron + React + TypeScript (npm, lock file)
server/    FastAPI application
engines/   engine processes: fingerprint (through methods/) and NFIQ 2 (H33), face (H48) and voice (H54)
methods/   pinned research link (H10)
scanner/   ScannerCapture (H7–H9) and its acquisition mode for the server
docs/      this specification, decisions, validations
```

New environments, each with exact versions: the server (Python 3.12,
FastAPI, a PostgreSQL driver, `cryptography`), face (OpenCV;
`environments/face.yml`, H48), voice (SpeechBrain with PyTorch;
`environments/voice.yml` and `voice-pip.txt`, H54), PostgreSQL with pgvector, and the client's npm
packages. Node.js 24 is installed (24.18.0); PostgreSQL is not. PostgreSQL
and pgvector come from conda-forge, like the research environments (H19). The
only Windows build of pgvector 0.8.6, its newest version, is built for
PostgreSQL 16.15 (it requires libpq 16.15), which conda-forge also builds for
Windows, so the pair is PostgreSQL 16.15 with pgvector 0.8.6 (checked on
2026-10-20). Docker's `pgvector/pgvector` image is the fallback (Docker
Desktop is installed). Every download needs the researcher's approval. The
research environments stay unchanged.

## 9. Build increments (H20)

Each increment works end to end, comes with automated tests, and is approved
and reported on its own.

H35 postpones the final visual direction until the functional build is
complete. Functional screens use the neutral client in both languages and
themes during that work.

1. Foundation: environments, PostgreSQL with pgvector, the server, the
   accounts database, registration with the national ID, login, the roles
   with the first administrator's command and the accounts part of the
   administration area, keys, and the client shell (in Hebrew at first, in
   English or Hebrew since H31) with its home screen and its settings in
   both themes (H24).
2. Fingerprint enrolment and 1:1 with OpenCV SIFT: the scanner's acquisition
   mode, the engine, encrypted storage and the attempt history.
3. All fingerprint algorithms, the algorithm choice, 1:N and the match
   drawings.
4. Face: enrolment, 1:1 and 1:N.
5. Voice: enrolment, 1:1 and 1:N.
6. The rest of the administration area (attempt history, thresholds),
   fusion and the finished experience.

## 10. Decisions

- **H11** One PC, localhost only (section 1).
- **H12** Separate administrator accounts, the first by a server command and
  the administration in the client, with role checks on the server,
  re-authentication and an audit log (2).
- **H13** Engines as child processes that keep no data between requests,
  exchanging JSON headers with binary data and comparing 1:N in parallel; the
  scanner's file-less acquisition mode (3).
- **H14** The cryptography: HMAC for the national ID, HKDF keys per record,
  AES-256-GCM with key versions and associated data, Argon2id, hashed session
  tokens, face and voice embeddings in pgvector, a user-only key file with a
  backup (4).
- **H15** The flow without enrolment, the enrolment check, the 1:1 and 1:N
  rules (5, 5.1).
- **H16** Thresholds as audit-logged settings with their initial values, the
  rule for fusion thresholds, and calibration as a separate later step (5.1).
- **H17** Three images or recordings for face and voice enrolment (5.2, 5.3).
- **H18** Matched coordinates for the drawings, other users unnamed in 1:N
  results, the order of the algorithm cards and the SD302 accuracy on them
  (6).
- **H19** PostgreSQL 16.15 with pgvector 0.8.6 from conda-forge, started by
  the server under the user's account; Docker as the fallback (3, 8).
- **H20** The six build increments (9).
- **H24** Light, dark or Windows' theme, chosen in the settings and saved per
  account (4, 6, 9).
- **H25** The exact data model of `docs/data-model.md`: several findings per
  person, one template per finding and method, sealed values bound to their
  subject (4, 7).
- **H26** The client's main process as its only network client, keeping the
  session token, behind a preload bridge with a fixed list of routes (3).
- **H27** Face and voice findings from files, for 1:1 and 1:N only, kept
  normalised and sealed, recorded as the attempt's source and reached only
  through a "more options" menu or by dragging (4, 5.2, 5.3, 6).
- **H28** The password changed in the settings' security area; a screen of its
  own only for replacing a one-time password (6).
- **H29** The mobile phone at registration, in E.164 form and unique (4, 6).
- **H30** Passwords of 8 to 32 characters with an uppercase letter and a
  digit, the strength meter with four levels, and the eye on every password
  field (4, 6).
- **H31** English by default and Hebrew, switched before sign-in and in the
  settings, saved per account (1, 3, 4, 6).
- **H32** Password recovery by SMS or email with a single-use link of 30
  minutes, opened in the client through `mbs://`, through a local outbox
  until a provider is chosen (4, 6).
- **H33** The generic fingerprint enrolment with OpenCV SIFT as the fixed
  referee, NFIQ 2.3's quality minimum on every capture (built from NIST's
  source with its fix), the scanner's acquisition mode, live progress as a
  streamed HTTP answer, and the screen of the stored template (3, 5.1, 6).
- **H34** Deleting a finger's enrolment, with the enrolments it replaced and
  their findings and templates, without a new enrolment (5.1, 6).
- **H35** Fingerprint verification with OpenCV SIFT, its capture quality
  gate, guided progress and saved attempts; deleting a finger also erases its
  verification attempts and probes. Final visual design follows the functional
  build (5.1, 7, 9).
- **H36** Scanner cancellation requests native cleanup, bounded by a
  10-second watchdog, and persistent open-channel status 110 is reported
  distinctly (3).
- **H37** OEM scanner cleanup explicitly switches off the capture
  illumination before closing the channel (3).
- **H38** Pore SIFT verification, comparison-method choice and native sealed
  templates for new and existing generic enrolments (5.1, 6).
- **H39** Pore CNN, shared detection, method choice
  within verification and the generic enrolment's labelled demonstrations
  and placement-pair comparisons (5.1, 6).
- **H40** A matched verification result can return to method selection for
  the same finger, with a new capture only after confirmation (5.1).
- **H41** OpenCV SIFT identification over current active enrolments, bounded
  parallel comparison, anonymous ranked results and retention of identification
  attempts after deletion of the leading enrolment (3, 5.1, 7).
- **H42** Pore SIFT and Pore CNN identification, method selection before
  capture and preparation of missing gallery templates from sealed captures
  (5.1, 7).
- **H43** OpenCV SIFT 1:1 illustration with the caller's winning stored
  capture and the inlier pairs counted in that comparison (5.1, 6).
- **H44** Pore SIFT and Pore CNN 1:1 illustrations with the pore pairs
  counted in the winning comparison (5.1, 6).
- **H45** 1:N illustration of the caller's own highest-ranked shown print,
  from its winning comparison repeated once (5.1, 6).
- **H46** "Pore CNN" as the display name of the learned pore descriptor;
  identifiers and stored data unchanged (6).
- **H48** Face enrolment from the PC's cameras: the face environment and the
  pinned models, the live view and the image checks, three images matching
  pairwise, pgvector's cosine similarity as every face score, and the camera
  chosen by the client (1, 3, 5.2, 6, 8).
- **H49** Face verification (1:1): the comparison with the three current
  embeddings, the attempt as H35's, and the result with the closest enrolled
  face (5.2, 6, 7).
- **H50** Face identification (1:N): the gallery of H41 ranked in one SQL
  statement, the attempt as H41's, anonymous candidates, the caller's own
  closest face, and the pass over the gallery when the answer arrives
  (5.2, 6, 7).
- **H51** Face images from files in 1:1 and 1:N: the hidden menu and the drop
  target, the file's checks from its header, OpenCV's pixel limit, EXIF
  orientation, scaling to 1920 pixels and `source = file` (5.2, 6, 7).
- **H52** Large and small faces: smaller copies when no face is found, the
  face found again on the image's own pixels before the checks and the
  alignment, and faces under 112 pixels still refused (5.2).
- **H53** The face's choice between the camera and an existing image before
  1:1 and 1:N, and an outcome screen whose "again" returns to it (5.2, 6).
- **H54** Voice enrolment from the PC's microphones: the voice environment and
  the pinned model, the microphone chosen by the client, the recording and its
  checks, three recordings matching pairwise, and pgvector's cosine similarity
  as every voice score (1, 3, 5.3, 6, 8).
- **H55** Voice verification (1:1): the choice before the microphone, the
  comparison with the three current embeddings, the attempt as H49's, and the
  result with the closest enrolled recording (5.3, 6, 7).
- **H56** Voice identification (1:N): the face's gallery, ranking and locked
  save as one implementation for both modalities, the attempt as H50's,
  anonymous candidates, the caller's own closest recording, and the pass over
  the gallery when the answer arrives (5.3, 6, 7).
- **H57** Voice recordings from files in 1:1 and 1:N: the visible choice of
  H53, the kind from the first bytes, the header read before decoding (WAV,
  OGG of Vorbis or Opus, MP3; 16 to 192 kHz; one or two channels; 3 seconds
  to 2 minutes), SpeechBrain's own conversion to 16 kHz and `source = file`
  (5.3, 6, 7).
- **H58** The local API answers only requests addressed to 127.0.0.1 or
  localhost, and refuses a body larger than its route takes before reading
  more of it (3).
- **H59** After a fingerprint result, another method compares or searches the
  same capture again, from the earlier attempt's sealed probe, for ten
  minutes from the capture; each such attempt keeps its own sealed copy and
  names the attempt that took the capture (5.1, 7).
- **H60** The combined test of every enrolled modality: likelihood ratios
  capped by the weights 55, 25 and 20, one score out of 100, accepted above
  75 (a combined ratio above 1,000); it replaces H6's fusion of the
  fingerprint methods (5.1, 5.4, 6, 7).
- **H61** The attempt history of the administration area, its sections as
  tabs: every comparison and combined test with its outcome, filtered and read
  in pages; the 1:N leader never named (6, 7).
- **H62** The reports per method and for the combined test: the decisions, the
  scores over the results' rail against the current threshold, the processing
  times and the attempts per day, summed in PostgreSQL under the history's
  filters and equal to its totals (6, 7).
- **H63** The methods' thresholds as administrator settings, changed in each
  method's report with a preview of the stored decisions they would change,
  the password again and an audit entry with what changed; stored attempts
  keep their own threshold and decision (6, 7).
- **H64** A new version of the combined test's policy as an administrator's
  setting, made in its report: the weights and the threshold, refused when a
  photo and a recording could pass without a matching finger, with a preview
  of the stored decisions it would change, the password again and an audit
  entry with both versions; stored tests keep their version and decision
  (5.4, 6, 7).
- **H65** Deleting attempts from the history by an administrator: one
  attempt, a combined test whole, or every attempt the filters match while
  they match the number seen, each with its sealed sample and nothing else;
  the password again and an audit entry with how many and which (6, 7).
- **H66** Deleting an account, by its user or by an administrator (an
  administrator account only disabled): the account, its sessions and its
  identity link, and every enrolment, sample, template, attempt and combined
  test of its subject; other users' searches that it led kept; an
  administrator's deletion audited with what went (6, 7).
- **H67** The client starts the local server when it opens and stops it when
  it closes, through the server's standard input; a server already running
  is used and left running, and one server runs at a time (3, 6).
- **H68** The README's screenshots of the client from synthetic data, and the
  end of increment 6 (9).
- **H69** A short video of the client above the README's screenshots, from
  synthetic data (9).
