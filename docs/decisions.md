# Decision record

Decisions for the system, approved by Michael Sirkovich. Changes are appended
below with date and reason; existing entries are not rewritten.

## 2026-10-18/19: carried over from the research repository

The system was specified in the decision record of the research repository
[fingerprint-level3-recognition-research](https://github.com/Mish2000/fingerprint-level3-recognition-research)
(`docs/decisions.md`, group H and G4) before this repository existed. Those
decisions keep their IDs and bind this repository; new system decisions
continue group H here.

- **H1** Stage B is a system build only. It embeds the research's fingerprint
  methods and replaces the 2026-10-10 task list. Fingerprint is the primary
  modality, face and voice the further ones; face and voice may use
  ready-made SDKs, while the research's D1 keeps binding the fingerprint
  methods (native ≥1000 ppi input, no reduction). The system offers
  enrolment, 1:1 verification and 1:N identification.
- **H2** Every method keeps its native template and comparison: the
  fingerprint methods compare sets of local descriptors, face and voice one
  embedding each. Templates are stored at enrolment and only the new sample
  is processed at verification or identification. Each method's template and
  comparison are described briefly to the user.
- **H3** National ID: asked once at registration, validated by its check
  digit and never stored. A keyed hash (HMAC) serves duplicate checks and
  lookups; the account links to a random identifier stored encrypted
  (AES-GCM) under a key that our own function derives from a master secret
  and a per-record random value. Keys stay outside the databases and the
  code; only standard cryptographic primitives are used. The supervisor left
  the design of this function to us.
- **H4** Stack: a React + TypeScript client packaged with Electron; a FastAPI
  server (Python 3.12); one engine process per method in its own
  environment; PostgreSQL with pgvector in two databases (accounts and
  identity link; biometric data keyed only by the random identifier); raw
  samples and the attempt history stored encrypted; OpenCV SFace with YuNet
  for face; SpeechBrain ECAPA-TDNN for voice; the Python `cryptography`
  package for every cryptographic primitive.
- **H5** Scanner: Biometrika HiScan PRO at 1000 ppi (it outputs 500 ppi
  unless 1000 is selected). The integration is designed anew; the Stage A
  TWAIN helper is not reused. It goes through TWAIN with 1000 ppi set
  programmatically and no driver dialog; the vendor's FxISO SDK (now offered
  by DigitalPlatforms) is requested in parallel and used only if it arrives.
- **H6** Defaults for the system specification, open to change there:
  templates for every algorithm of a modality at enrolment, the algorithm
  chosen at verification or identification; the user chooses the finger,
  captured three times as a quality check; the learned pore descriptor's
  second training; each algorithm decides at FAR 0.1 % with a threshold from
  SD302 development pairs until it is checked on the HiScan PRO; fusion with
  recommended weights or user weights summing to 100; every attempt stored
  (time, modality, algorithm, score, threshold, decision, duration, encrypted
  sample) with an administrator screen that shows no national IDs; SD302
  images never enter the system; no liveness detection; a Hebrew interface;
  1:1 and 1:N built as an impressive, interactive experience with texts for
  a simple but curious user.
- **G4** The system lives in this public repository,
  `C:\multimodal-biometric-system`.
- Stage B proceeds one step at a time; each step is reported to the
  researcher before the next starts.

## 2026-10-19: scanner prototype

- **H7** Approved on 2026-10-19, together with the download
  of NTwain: the repository skeleton and a console capture tool in C# for
  .NET Framework 4.8, x86 (the TWAIN data source and `twain_32.dll` are
  32-bit), with NTwain 3.7.6 from NuGet (MIT; the latest stable release, as
  4.0 is still in beta), pinned by content hash in `packages.lock.json`. The
  tool sets 1000 ppi through the TWAIN capabilities, captures without the
  driver dialog, waits 1.5 s after enabling the source before the transfer
  (the Stage A helper found that this source needs it for a good image),
  stores each capture as a lossless 8-bit gray PNG marked 1000 ppi with a
  JSON metadata file, and keeps it only if it passes four checks: size
  1000x1000, 1000 ppi reported by the source, ridge texture in the centre
  (spread of at least 20 gray levels), and fine detail of a native 1000 ppi
  image. The fine-detail check is the 2026-10-18 analysis of the
  researcher's first captures: a 1000 -> 500 -> 1000 ppi round trip keeps at
  most 0.40 of the energy above 0.25 cycles/pixel (the ten first captures:
  0.179–0.212; the same captures enlarged from 500 ppi: linear 0.476–0.954,
  cubic 0.602–0.721), and fewer than half of the 2x2 blocks in textured areas
  are constant (the captures: 0.018–0.044; pixel replication: 1.000).
  Planned fallback: the driver's saved settings (TWAIN custom DS data).
- **H7** Probe of the same day, without scanning: the driver ("TWAIN
  Biometrika Driver" 2.2, TWAIN 2.1) offers only 500 ppi through TWAIN
  (resolution, native resolution and 100 % scaling are its only values) and
  refuses 1000 (BadValue); it supports no saved settings and no
  settings-only dialog, and no custom capability in 0x8000–0x81FF answers.
  Its own window offers "Save 1000 DPI..." and shows "Real size" and "Half
  size"; internally it calls the vendor's OEM library (`fxoemdll.dll`,
  FXOEM_SetOutputDPI), for which no documentation is available. Neither the
  approved route nor its fallback can deliver 1000 ppi with this driver; the
  next route awaits the researcher's decision. All probed settings were
  returned to the driver's defaults.

## 2026-10-19: independent native-resolution capture

- **H8** The researcher reports that the vendor declined the SDK request:
  the scanner is too old and no longer supported. He authorizes reverse
  engineering of the supplied driver and UMPI diagnostic-tool binaries to
  develop an independent application that connects, captures and saves
  native 1000 ppi images automatically, bypassing the TWAIN limitation.
  Investigate the existing local OEM and FxISO libraries and their actual
  call sequences; do not treat a DPI label or upsampling as native detail.
  Retain H7's image checks and record what is established by static analysis
  separately from what is verified on the scanner. This replaces waiting
  for the vendor SDK as the next integration step; H1-H6 otherwise remain
  unchanged. Local binary-analysis artifacts belong under ignored local/;
  captures and derived data remain under ignored captures/. Report each
  completed step before starting the next.
- **H8** Implementation and validation on the same day: the supplied x86 OEM
  3.3 runtime accepts 1000 DPI for HiScan PRO (model type 8). Reverse
  engineering its TWAIN caller recovered the required sensor-activation
  operation and acquisition ABI. `oem-probe` verifies the connection and DPI;
  `oem-capture` automatically saves lossless Gray8 PNG/JSON frames using the
  unchanged H7 checks. A hardware test succeeded, followed by three accepted
  captures after reopening; the researcher observed the scanner's red light.
  Blank first frames remain rejected and recorded. The implementation pins
  the three runtime DLL hashes, restores prior settings, isolates native calls
  in a bounded worker and keeps biometric evidence out of git. See
  `docs/scanner-native-capture.md` for the evidence and remaining limits.
- **H8** Correction approved on 2026-10-19: the OEM transfer
  fills rows bottom-up, as in a Windows DIB (`twBiometrika.ds` builds a
  positive-height 8-bit DIB of the returned size and copies the buffer into
  it unchanged), but `oem-capture` stored them top-down, so its first images
  were vertical mirror images of the vendor's own save. Against the
  researcher's first left-index capture (control panel, "Save 1000 DPI"),
  counting OpenCV SIFT matches consistent with one similarity transform
  (RANSAC, 20 px): the four earlier left-index captures gave 6–7 as saved,
  the level of different fingers (6–9), and 19–50 after a vertical flip.
  `oem-capture` now reverses the rows before the checks and saving and
  records this in its JSON files. The H7 checks do not depend on row order,
  so the earlier validation stands; the earlier test images are kept
  unchanged and are mirrored. A new left-index capture with the corrected
  tool gave 29 consistent matches with the first capture as saved and 8–9
  mirrored; two other fingers of the first set gave 8–13.

## 2026-10-19: second capture set

- **H9** Approved on 2026-10-19: the second capture set of
  his ten fingers (session `live002`) takes three separate placements per
  finger, the finger lifted off the glass between them, as in H6's enrolment
  default of three captures per finger. Frames taken back to back from one
  placement (H8's `--attempts`) are nearly identical and are not separate
  impressions: the three frames of H8's repeat test, about 2 s apart, have a
  pixel correlation of 0.94–0.99 without any alignment, against 0.20–0.49
  between separate placements of the same finger. A guided command,
  `oem-guided`, asks for each finger and
  placement in turn and runs the unchanged H8 worker for one accepted image
  per placement; it records the placement in the file name and JSON and
  resumes an interrupted session after the highest kept placement. Running
  the research's methods on these captures is a separate later step.

## 2026-10-19: the research methods on HiScan PRO captures

- **H10** Approved on 2026-10-19: the two repositories stay
  separate. The system uses the research's methods through a pinned, checked
  link (`methods/research-pin.toml`): the research checkout must be at the
  pinned commit with no change to tracked files, its artefacts outside git
  (the learned descriptor's second training, the plain vs plain evaluation)
  must match their SHA-256, and the `fpl3` package each research environment
  imports must come from that checkout. The research code is never copied or
  changed, nothing is written into the research repository, and a new
  research version enters only by a new pin with a recorded decision; machine
  paths stay in the ignored `local/research.toml`. The research repository's
  G4 (it stays the research home and the source of the methods) stands.
- **H10** The first use of the link, approved the same day: OpenCV SIFT, Pore
  SIFT and the learned pore descriptor (second training) run unchanged, each
  in its research environment, on the second set (H9) and on the first set:
  (A) placements of the second set against each other, the earlier capture as
  reference (30 same-finger and 405 different-finger pairs), and (B) the first
  set as reference against the second set (30 and 270), each counted at the
  plain vs plain operational thresholds at FAR 0.1 % (RxJ and QxJ), with pore
  counts, single-thread timings (the learned descriptor on the GPU) and
  template sizes. Fusions are left out for now. The different-finger pairs
  are one person's other fingers, so they cannot confirm FAR 0.1 %. Results
  are in `docs/hiscan-methods.md`.

## 2026-10-20: the system specification

Approved on 2026-10-20 together with
`docs/specification.md`, which holds the details. After H10 he asked to stop
the comparison experiments and build the system; the draft of 2026-10-19 was
revised before the approval, because conda-forge's Windows build of pgvector
0.8.6 needs PostgreSQL 16.15 rather than 18.6, attempts must name people only
by subject identifiers, and the camera and microphones had only been found
present. He left the open questions to the specification.

- **H11** One PC runs the whole system: the researcher's PC with the HiScan
  PRO, its integrated camera and its microphones. The server listens on
  127.0.0.1 only.
- **H12** User accounts are registered in the client with the national ID
  and hold the biometric functions. Administrator accounts are separate and
  administrative only, with no national ID and no biometric data
  (privileged work apart from everyday accounts, as in NIST SP 800-53
  AC-6(2)). The first administrator is created by a server command; at the
  researcher's request the administration also lives in the client, so the
  separation can be shown in use: administrators sign in on the same login
  screen and get the administration area (accounts, attempt history,
  thresholds, audit log), create further administrators with a one-time
  password that is changed at the first sign-in, and disable or re-enable
  accounts, never the last active administrator. The server checks the role
  on every request and refuses by default; administrative changes ask for
  the password again and enter an audit log.
- **H13** Engines are long-running child processes of the server that keep
  no data between requests; each message on standard input and output is a
  JSON header followed by its binary data, and the CPU engines compare 1:N in
  parallel worker processes. They need only the standard library beyond
  their method, so the research environments stay unchanged. A new
  acquisition mode of ScannerCapture returns each image and its checks on
  standard output and writes no file.
- **H14** Cryptography, all from the `cryptography` package: HMAC-SHA256 of
  the national ID under its own key; per-record keys from HKDF-SHA256 of the
  master secret with a random 32-byte salt and a label per use; AES-256-GCM
  for the identity link, raw samples, attempts and fingerprint templates,
  each ciphertext marked with its key version and bound to its row as
  associated data; passwords with Argon2id at RFC 9106's second recommended
  option (3 passes, 4 lanes, 64 MiB, 128-bit salt, 256-bit tag), with failed
  sign-ins slowed down; random session tokens stored only as hashes; face and
  voice embeddings in pgvector columns under subject identifiers only. Keys
  live in a file outside the repository that only the Windows user can read,
  with a backup kept by the researcher.
- **H15** Verification and identification in a modality need the user's own
  enrolment in it; otherwise the system offers to enrol now or to return to
  the home screen (the supervisor's flow of 2026-10-18). A fingerprint
  enrolment is kept only when its three captures match pairwise with OpenCV
  SIFT at its threshold, else one more placement is asked for. 1:1 compares
  the new capture with the three templates of the finger the user picks, and
  the highest score decides; 1:N compares it with every enrolled template,
  and the top candidate is reported only when it passes the threshold, else
  "not found".
- **H16** Thresholds are settings that administrators can change in the
  client, each change audit-logged. Initial values: OpenCV SIFT above 57
  (SD302 plain vs plain, FAR 0.1 %, RxJ); provisional Pore SIFT above 37 and
  learned descriptor above 21, just above the highest different-finger
  scores of H10. In H10 these values accept 28, 13 and 24 of 30 same-finger
  pairs and none of 675 different-finger pairs, which claims no FAR. Fusion
  thresholds are set by the same rule from H10's saved scores when fusion is
  built. Calibration with other people is not part of the build; it is a
  separate step if the supervisor asks for accuracy on the HiScan PRO.
- **H17** Face and voice enrolment take three images or three recordings of
  about four seconds.
- **H18** For the drawings the engines also return matched coordinates; only
  the research score decides. In 1:N results other users appear as "another
  registered user", and drawings use only the user's own prints. The
  algorithm choice shows OpenCV SIFT first (the only threshold that is not
  provisional on the HiScan PRO, the best HiScan result and the fastest 1:1),
  then the learned pore descriptor, Pore SIFT and the fusions. Until the
  thresholds are calibrated with other people, the cards show the SD302
  plain vs plain results as the accuracy, since that sample is far larger
  than H10's (the researcher's choice).
- **H19** PostgreSQL 16.15 with pgvector 0.8.6 from conda-forge, started by
  the server under the user's account, so no Windows service and no
  administrator rights are needed; Docker's `pgvector/pgvector` image is the
  fallback.
- **H20** The build proceeds in six increments, each working end to end with
  automated tests and approved and reported on its own: the foundation with
  accounts, roles and login; fingerprint enrolment and 1:1 with OpenCV SIFT;
  all fingerprint algorithms, the choice, 1:N and the drawings; face; voice;
  the rest of the administration area, fusion and the finished experience.

## 2026-10-20: documentation changes in the research repository

- **H21** Approved on 2026-10-20, amending H10's check so
  that the research repository's documentation can change without a new pin: the research
  checkout must descend from the pinned commit, and every tracked file outside
  its documentation (`README.md` and `docs/`) must be the pinned
  commit's, committed or not; the pinned artefacts keep their SHA-256 check
  and `fpl3` must still come from that checkout. A research commit that
  changes only documentation therefore needs no new pin, while a change to
  code, configurations, environments, manifests or tests still needs a new
  pin and a recorded decision. The pin keeps naming the commit that produced
  H10's results.

## 2026-10-20/21: the server of increment 1

- **H23** Approved on 2026-10-21 with the server of
  increment 1 (H20), within H3, H4, H12, H14 and H19. He approved the
  downloads on 2026-10-20; the component library left that list for H22.
  - Environments: `multimodal-server` and `multimodal-postgres`, conda-forge
    only, each with an explicit lock (SHA-256 per package) in `environments/`;
    the client's npm packages in `client/package-lock.json`. Every version is
    the newest stable one published at least 14 days earlier, transitive npm
    packages included (resolved with `--before`).
  - PostgreSQL: one cluster in `local/postgres/data` on localhost:55432 with
    SCRAM passwords, started by `pg_ctl` under the user's account. The
    databases `mbs_accounts` and `mbs_biometric` each have their own login
    role and are closed to every other role; pgvector is in the biometric one.
    libpq's GSSAPI encryption is switched off, as it crashes the process with
    libpq 18.6 from conda-forge on this PC.
  - The key file is `%LOCALAPPDATA%\multimodal-biometric-system\keys.json`,
    with inherited permissions removed and only the current user allowed; it
    is never replaced automatically.
  - Parameters: passwords of 12 to 256 characters after NFKC normalisation,
    with no composition rules; sessions end after 30 minutes without use and
    after 12 hours at most; after five failed sign-ins for one name, each try
    waits 2, 4, 8 ... seconds, at most five minutes; usernames of 3 to 32
    letters or digits of any script, with `.`, `_` and `-` inside; usernames
    and emails unique regardless of case.
  - Subjects carry no creation time, so they cannot be matched to accounts by
    it; a trigger keeps the audit log insert-only; the API answers errors as
    codes that the client turns into Hebrew text.

## 2026-10-21: light and dark themes

- **H24** Approved on 2026-10-21: the researcher and the supervisor want
  users to choose between a light and a dark look. As in large current
  systems, the client's settings menu offers three themes: light, dark, and
  Windows' setting, which is the default. The choice is saved per account, so
  each user of the PC keeps their own, and it applies at once; the sign-in
  and registration screens, before anyone has signed in, follow Windows'
  setting. Every screen is designed in both themes, so the choice of design
  direction (H22) does not depend on it.

## 2026-10-21: the exact data model

- **H25** Approved on 2026-10-21, for the supervisor's
  request of an exact table structure that holds several findings per
  person: `docs/data-model.md` gives every table, column, type, key and
  sealed value of both databases, refining section 4 of the specification.
  A person is one subject; each finger, the face and the voice is an
  enrolment of it; each enrolment holds its findings, the samples, which are
  sealed raw captures; and each finding has one template per method. Within
  H3, H14 and H15–H17:
  - The thresholds live in an `algorithm` table, the catalogue of the
    methods with their versions, in place of the specification's threshold
    table.
  - One template table serves the three modalities: sealed bytes for
    fingerprints, an unsealed pgvector embedding for face and voice (H14).
  - Enrolling the same finger, face or voice again marks the old enrolment
    as replaced instead of deleting it, so its findings and the attempts that
    used them stay.
  - An enrolment keeps only its three captures that pass the checks; a
    capture that H15's pairwise check rejects is not kept.
  - An attempt seals its capture, while its outcome (score, threshold,
    decision, times) stays unsealed so that the administration area can
    filter the history; this is how H14's sealed attempts are read.
  - In 1:N the attempt keeps the top candidate's enrolment, and so its
    subject and finger.
  - Every sealed value is bound to its person: the subject identifier is
    part of the associated data, so a finding or template moved to another
    subject does not open.
  - Findings come only from the PC's scanner, camera and microphone; taking
    them from files would add a `source` column.

## 2026-10-22: the client's skeleton

- **H26** Approved on 2026-10-22: the client's skeleton is
  built before the supervisor chooses the design direction and the component
  library (H22), so that increment 1 works end to end in the client:
  sign-in, registration, the replacement of a one-time password, the home
  screen, the administration area of increment 1 and the settings, in a
  neutral look that the chosen direction replaces. Within H4, H11, H12, H14
  and H24:
  - The main process is the client's only network client and keeps the
    session token, which never reaches the page. The page runs sandboxed,
    isolated and without Node.js, and reaches the main process only through
    a preload bridge that offers named routes from a fixed list and the
    theme; its Content Security Policy keeps it from connecting anywhere
    itself. The window cannot be navigated away or open other windows, and
    every permission request (camera, microphone, ...) is refused until a
    modality needs one.
  - The screens use hash navigation and read the account's role and
    one-time password only to choose what to show; the server decides every
    request (H12).
  - During development the server runs on its own (`python -m mbs serve`),
    at 127.0.0.1:55433 unless `MBS_SERVER_URL` names another address. The
    client's start and stop of the server (specification, section 3) follow
    as a step of their own: the client will start the server only when it
    does not answer, and stop only a server it started.
  - `serve` brings the tables up to date before it answers, so a newer
    server, such as this one with the account's theme (H24), upgrades the
    databases when it first starts.

## 2026-10-23: findings from files

- **H27** Approved on 2026-10-23, answering H25's open
  question (on 2026-10-22 he said that findings may also come from files): a
  face image or a voice recording may be taken from a file as the new
  finding of a 1:1 verification or a 1:N identification. Within H6, H14, H17
  and H25:
  - Face and voice only. A fingerprint always comes from the scanner, whose
    captures H7 checks; a file cannot show that it was captured natively at
    1000 ppi (D1).
  - Verification and identification only. Enrolment, the reference that
    every later comparison relies on, takes its findings from the PC's
    camera and microphone alone: without liveness detection (out of scope,
    H6), an enrolment from a file would let anyone enrol another person from
    a picture or a recording.
  - The files accepted: faces as JPEG or PNG, up to 10 MB, at least 240
    pixels on the short side and at most 50 million pixels (OpenCV's
    `OPENCV_IO_MAX_IMAGE_PIXELS`), with exactly one face found; voices as
    WAV, MP3 or OGG, up to 10 MB and 3 to 30 seconds long, decoded with
    libsndfile and converted to 16 kHz mono. M4A (AAC) and HEIC would need
    further decoders (FFmpeg, a HEIF library) and are not accepted. The
    exact libraries come with the download lists of increments 4 and 5.
  - The server recognises a file by its content, never by its name or the
    type the client states, checks its size before reading it whole, and
    decodes it in the modality's engine. Only the normalised finding is
    kept, sealed like a capture from the device: the image's pixels as PNG,
    which drops metadata such as a GPS position or a camera's serial number,
    and the recording as 16 kHz mono WAV. Neither the original file nor its
    name is kept.
  - The attempt records where its finding came from: `attempt.source`,
    `device` (the default) or `file`, created with the table in increment 2,
    and a check in the database keeps fingerprint attempts to `device`.
    `sample` is unchanged, since enrolment takes no files.
  - The upload stays out of sight until someone looks for it, the
    progressive disclosure that large products use for rare alternatives:
    the capture from the device is the only prominent action, and no
    button, link or drop area for files shows by default. A small "more
    options" button (⋯) beside the device's view opens a menu whose one item
    takes a file, with a line saying that a file can also be dragged onto
    the window; a file dragged over the window shows the drop target only
    while it is dragged. Enrolment's pages offer neither. The result names
    its source, and the administration's history can filter by it.

## 2026-10-24: the password in the settings

- **H28** Approved on 2026-10-24: a screen of its own for changing the
  password is needless: as in large products, an account
  changes its password in the settings. Their first area keeps the theme
  (H24); the second, security, asks for the current password and the new
  one twice, and says that the change signs the account's other sessions
  out. The bar after sign-in no longer links to a password screen. A screen
  of its own stays only for the one-time password, which an account must
  replace before anything else (H12); once it is replaced, the route sends
  the account to its landing, where the old address of that screen leads
  too.

## 2026-10-24: wording of process notes

- Wording of process notes edited for publication; no decision, design or
  result changed.

## 2026-11-04: sign-up, sign-in and password recovery

Approved on 2026-11-04, from the supervisor's meeting of that day, before
increment 2 starts: the sign-up and sign-in screens are brought to what a
current product offers, and nothing else changes.

- **H29** Registration asks for a mobile phone number, where the SMS of H32
  goes. The server keeps it in E.164 form (a plus sign and 8 to 15 digits),
  unique like the email. A number written the national way (05X-XXXXXXX) is
  taken as an Israeli mobile, as the national ID is Israeli too (H3), and an
  Israeli number in international form must be a mobile as well.
  Administrator accounts have no phone (H12), and accounts registered
  before H29 have none, so they recover their password by email only.
- **H30** Replacing the password parameters of H23 (12 to 256 characters,
  no composition rules): a password has 8 to 32 characters after NFKC
  normalisation, with at least one uppercase letter and at least one digit.
  Lowercase letters and other characters (punctuation, symbols, spaces) are
  optional and make it stronger. Every new password (registration, the
  settings' security area, the replacement of a one-time password and
  recovery) shows a meter that changes with every character typed, in the
  supervisor's four levels: invalid (a rule is broken), weak (neither
  optional kind), medium (one of the two) and strong (both); letters without
  case, such as Hebrew ones, count as neither. Under it the three rules and
  the two options are listed and marked. The server checks the rules; the
  meter is the client's alone. Every password field has an eye that shows or
  hides what is typed. Passwords set before H30 keep working until they are
  changed.
- **H31** Amending section 1 of the specification, where the interface was
  Hebrew: the client is in English by default, with Hebrew, right to left,
  as the other choice. Before sign-in, the sign-in and registration screens
  have a switch. Registration saves the screen's language in the account; a
  sign-in saves a language chosen on the sign-in screen, and without one the
  account keeps its own. Signed in, the settings change it, like the theme
  (H24). After sign-out the screens stay in the last language, and a new
  start of the client is in English.
- **H32** An account that is signed out can recover its password. A line
  under the sign-in button leads to the recovery screen, where the user
  chooses an SMS to the registered mobile phone or an email to the
  registered address, and types that number or address. As OWASP's Forgot
  Password Cheat Sheet advises, the answer is the same whether the details
  belong to an account or not; the link carries a random 256-bit token,
  stored only as its SHA-256, that works once and for 30 minutes, and only
  an account's newest link works; an account gets at most one message a
  minute; the new password follows H30, with its meter; afterwards every
  session of the account ends, and the user signs in as usual. The link is
  the client's own type, `mbs://reset-password`, which the client registers
  for the current Windows user, so a click opens the client at the screen
  of the new password; the main process keeps the link's token as it keeps
  the session's (H26). The message is in the language of the screen that
  asked for it, and so is that screen. No SMS provider or mail server is
  chosen yet (the researcher's choice of 2026-11-04): every message is
  written as an HTML page to the git-ignored `local/outbox/`, and the
  server's window names each new file. Real sending can later replace the
  outbox without changing the screens; a link opened on a phone cannot reach
  this system, whose server listens on 127.0.0.1 only (H11), so a real SMS
  will need a code or a reachable address instead.

## 2026-11-05: fingerprint enrolment and its quality check

Approved on 2026-11-05: the first step of increment 2 is the enrolment alone;
verification (1:1) follows as its own step.

- **H33** A fingerprint enrolment is generic, as H6 asks: it keeps the three
  raw captures of the finger, sealed, and every method makes its templates
  from them, so a method added later needs no new enrolment. In this step
  only OpenCV SIFT makes templates; Pore SIFT and the learned descriptor make
  theirs from the same captures in increment 3.
  - **The same finger (H15):** OpenCV SIFT is the fixed referee, not a choice
    of the user, since its threshold is the only one on the HiScan PRO that
    is not provisional (H16) and it did best there (H10). Every pair of the
    three captures must score above its threshold, the later capture as the
    probe and the earlier as the reference, as in H10. When no three of the
    captures kept so far do, one more placement is asked for, and the three
    whose lowest pair score is highest are kept. After 6 kept placements or
    12 captures without three that match, the enrolment ends unsaved.
  - **Quality:** every capture that passes H7's checks is scored with NIST's
    NFIQ 2.3.0, the reference implementation of ISO/IEC 29794-4, from 0 to
    100. NFIQ 2 is defined for 500 ppi, so the score is computed on a copy
    reduced by the mean of every 2 x 2 block, in memory and for the score
    only; the methods keep the native 1000 ppi capture (the research's D1).
    A capture scoring below 35, or one NFIQ 2 cannot score, is not kept, and
    the finger is placed again. The minimum is provisional: the researcher's
    40 captures scored 39 to 91 (median 64.5), so none falls below it, while
    synthetic damage to copies of them put 4 of 40 blurred copies and 11 of
    39 partial ones below it, and one partial copy got no score. The score
    is kept with H7's checks in the sample's `checks`.
  - **NFIQ 2's build:** the released 2.3.0 C interface cannot load the 2.3
    model (a stale checksum, NIST's issue 409, fixed in its source on
    2026-09-30 without a release), and the released command-line tool reads
    only files, which H13 rules out. The system therefore uses NIST's v2.3.0
    source with only that fix (commit 6ebcd52, one line), built as a library
    without the command-line tool, so of the tag's components only OpenCV
    4.10.0, FingerJet FX OSE and digestpp are needed (`engines/README.md`).
    Nothing is installed into Windows. From memory the build gave exactly the
    released tool's scores on all 40 captures and on the damaged copies.
  - **Acquisition (H13):** `ScannerCapture oem-acquire` waits either for a
    placed finger, returning its checked image, or for the finger to be
    lifted, which it reports after two frames in a row without ridge
    texture, since a new connection's first frame can be blank (H8). It
    writes JSON lines to standard output, an image's PNG right after its
    line, and no file. The server is its watchdog, stops it when an
    enrolment is cancelled, and retries a run that fails with OEM status 110
    once (H9).
  - **Engines (H10, H13):** `engines/opencv_sift.py` runs the research's
    OpenCV SIFT through the pinned link, its comparison and seeding
    unchanged. The research's extraction reads a file, so the engine decodes
    the PNG in memory and makes the same OpenCV call; a test shows equal
    points and descriptors, and on the second set (H9) the engine gave H10's
    scores on all 435 pairs. `engines/nfiq2_quality.py` runs NFIQ 2. Both run
    in the research project environment, which has numpy, and add nothing to
    it; the server's environment does not change.
  - **Live progress:** amending section 3 of the specification, an
    enrolment's progress comes as a streamed HTTP answer of JSON lines, not
    WebSocket messages: once started, the flow goes one way, and the session
    token and the route's role check stay those of every other request
    (H12, H26). Closing the connection cancels the enrolment and stops the
    scanner.
  - **The stored template:** at the end of an enrolment the client shows how
    it is stored, in six steps: the captures with their checks; OpenCV SIFT's
    points; one point's 128 numbers in SIFT's own layout (4 x 4 cells of 8
    orientation bins), as a strip and as numbers; the whole template as a
    picture; the template's row with its sealed value split into its parts;
    and the pair scores against the threshold. The server sends this once,
    from its memory before sealing, only to the user who enrolled; no stored
    template is opened for it, as only engines read templates (H14), and the
    page keeps it only while the screen is open. Showing it again later
    would need a decision of its own.
  - **Tables (H25):** `algorithm` (the four fingerprint rows with H16's
    values; face and voice join when their models are pinned), `enrolment`,
    `sample` and `template` are built as in `docs/data-model.md`; `attempt`
    comes with verification. A new enrolment of the same finger replaces the
    old one, which stays with its findings. Administrator accounts cannot
    enrol (H12).

## 2026-11-05: deleting a fingerprint enrolment

Approved on 2026-11-05.

- **H34** On the fingerprint screen, a user who chooses an enrolled finger
  can delete its enrolment as well as enrol it again, and is not made to
  enrol it again. After a confirmation, every enrolment of that finger of
  the user, the current one and those it replaced (H33), is erased from the
  biometric database with its sealed captures and templates, so nothing of
  that finger stays; the finger counts as not enrolled until it is enrolled
  again. Other fingers and other people are untouched. The route is
  `DELETE /api/fingerprint/fingers/{finger}`, for user accounts only (H12).
  Attempts do not exist yet; verification will settle what an attempt keeps
  when its enrolment is deleted.

## 2026-11-06: fingerprint verification

Approved on 2026-11-06: implement the next fingerprint step, verification
(1:1), with a guided functional client. The visual direction follows the
functional build. The deletion rule below was approved explicitly the same day.

- **H35** A user chooses an enrolled finger and takes one new capture. The
  same H7 checks and NFIQ 2 minimum of 35 from H33 apply. A rejected capture
  asks for a lift and another placement, with at most 12 captures per run.
  NFIQ 2 uses its in-memory 500 ppi copy only; matching uses native 1000 ppi.
  - The server opens that finger's three current OpenCV SIFT templates,
    checks their version against the engine, and compares the new template
    with each. Only the new capture is extracted. The highest score decides,
    strictly above the threshold read at the start of the attempt (H15, H16).
    The research's defined comparison failures count as zero, as in H10;
    scanner, engine, encryption and storage errors end the run with an error.
  - Migration `biometric_0003` creates `attempt` as in H25 and H27. Every
    completed comparison, accepted or rejected, stores its score, threshold,
    decision, processing time and probe. The probe is sealed under
    `mbs/probe/v1`, bound to the attempt and its subject. Processing time
    starts when the accepted capture arrives, includes quality, extraction
    and comparison, and ends before storage. Quality-rejected captures and
    cancelled or failed runs have no comparison outcome and create no attempt.
  - `POST /api/fingerprint/verifications` is for user accounts only, with the
    same authenticated streamed JSON-line response as enrolment. Both flows
    share the scanner lock. Cancellation stops the scanner. Before storing,
    the server checks that the compared enrolment is still current; a deletion
    or replacement during the run invalidates it. A completed result is sent
    only after storage commits. A connection lost at completion can leave a
    saved attempt whose result did not reach the client.
  - The client shows the chosen finger, real capture, quality and comparison
    progress, cancellation, retries and the saved result. The result gives
    all three scores, the deciding score and threshold, and processing time;
    capture checks are available in its details. An unenrolled finger offers
    enrolment or a return home (H15). The screens work in English and Hebrew
    and in both themes, using the existing neutral appearance. Match drawings
    remain in increment 3 and the administrative history screen in increment 6.
  - Amending H34's open question: deleting a finger erases the verification
    attempts of its current and replaced enrolments, including their sealed
    probes. The foreign key uses `ON DELETE CASCADE`. Re-enrolment still keeps
    the earlier enrolment and its attempts. The deletion confirmation states
    this scope. The retention of identification attempts is settled when 1:N
    is implemented.

Validation on 2026-11-06 uses throwaway databases, synthetic protocol inputs
and the real engines on existing HiScan captures. Manual validation of the
integrated flow with a finger on the scanner follows separately.

## 2026-11-07: scanner connection recovery and cancellation cleanup

Approved on 2026-11-07: investigate a scanner that stopped responding in both
enrolment and verification, and correct the handling to prevent recurrence.

- **H36** The device was present and healthy according to Windows, while
  `FXOEM_OpenChannel` returned OEM status 110. The unchanged acquisition code
  from the last published version reproduced the error directly, including
  its retry. Restarting the USB device through Windows did not recover it;
  physically disconnecting and reconnecting it restored successful opening
  and lift detection. The user then confirmed it was working again.
- The initiating event could not be established. Five controlled forced
  cancellations followed by reopening did not reproduce the stuck state.
  However, cancellation used an immediate process kill, which skips native
  disposal and can leave scanner settings and its channel unclosed. H35 made
  disconnect cancellation immediate, exposing that existing cleanup risk.
- The server now requests cancellation by closing the worker's standard
  input. `oem-acquire --cancel-stdin yes` observes this between native calls,
  restores the settings and closes the channel before exiting with code 4.
  All native calls and disposal stay on one thread. A 10-second cleanup
  watchdog forces termination only when the worker cannot finish.
- Persistent open-channel status 110 is reported distinctly and logged as an
  operation/status pair. No software reset that recovered the observed stuck
  state was established; physical reconnection remains the recovery for that
  state if graceful cleanup cannot prevent it. The diagnostic message says so.

## 2026-11-07: switch off the scanner at the end of acquisition

Approved on 2026-11-07: restore the scanner's idle illumination behavior.

- **H37** The red illumination remained on with no acquisition worker running.
  The connected HiScan PRO returned `0x80` from capture register `0x32` at
  open, compared with `0x00` in the healthy H8 probe. Cleanup in the published
  version and the local build restored the saved value. Once a run started
  with `0x80`, every completed run restored the enabled state. The event that
  first left the register enabled was not observed.
- The vendor's TWAIN data source writes `0x00` through
  `FXOEM_SensorConfiguration` before closing the channel (`twBiometrika.ds`
  RVA `0x2B533`). The OEM tool now uses that shutdown write on a validated
  HiScan PRO channel before restoring the prior DPI and closing the channel.
  The value read at open remains available in the probe for diagnosis.
- On the connected scanner, the first corrected close cleared `0x80` to
  `0x00`, and the red illumination was confirmed off. Completing a lift
  wait, cancelling it through standard input and letting it time out each
  left the register at `0x00` and allowed the next open to reach 1000 DPI.
  All 15 scanner self-tests passed.

## 2026-11-07: live fingerprint verification check

The OpenCV SIFT 1:1 verification flow (H35) passed a manual check on the
connected HiScan PRO after H36 and H37. A read-only check of the local
biometric database confirmed saved verification outcomes with sealed probes.

## 2026-11-07: Pore SIFT verification and method choice

Approved on 2026-11-07: the first task of increment 3 adds Pore SIFT to 1:1
verification and lets the user choose between it and OpenCV SIFT.

- **H38** Both methods use the generic enrolment of H33. OpenCV SIFT remains
  the fixed same-finger referee for enrolment. When the Pore SIFT runtime is
  configured, a new enrolment creates its three Pore SIFT templates after the
  referee has chosen the three captures. Both methods' templates and the
  samples commit together, so a failed extraction preserves the prior enrolment.
- An existing enrolment gets missing Pore SIFT templates at its first
  verification with that method. The server opens the three sealed samples
  in memory and shows preparation progress before asking for a new capture.
  The new templates commit together, under their method's label and version.
  A retry reuses prepared templates. A deletion or replacement before the
  preparation commits invalidates the operation. Preparation is serialized
  with capture through the existing service lock and rechecked under a row
  lock, including when another process prepares the same enrolment.
- The Pore SIFT engine imports the research worker and its upstream code
  from the pinned checkout, in its existing Python 3.10 environment. A short
  startup check in the research project Python verifies the pin, upstream
  revisions and tracked files, and resolves the configuration. The model's
  SHA-256 and loading checks remain those of the research worker.
  Detection, NMS, coordinate ordering, preprocessing, descriptors and the
  basic matcher keep their research functions and parameters. NMS image
  output is discarded and its coordinate text is held in memory. The engine
  adds no dependency and keeps no sample or template between requests.
- Templates retain the research's native NPZ layout, with integer pore
  coordinates and float32 descriptors, sealed in the existing template table.
  Verification extracts only the new capture and compares it with the three
  stored templates of the selected method. The highest score decides. The
  attempt records the selected algorithm and its threshold. H16's initial
  Pore SIFT threshold remains provisional, accepting strictly above 37.
- The client defaults to OpenCV SIFT. Its method choices describe accuracy
  on SD302, estimated processing time and how the method works, with the
  current threshold from the server. SD302 accuracy refers to other scanners
  at the research thresholds. The Pore SIFT result marks the local threshold
  provisional and names the score as matched pores. Preparation, cancellation,
  retry and results work in both languages and themes. The template screen
  identifies which methods' templates were prepared. Its detailed point/vector
  demonstration continues to show OpenCV SIFT.

Validation uses stored HiScan captures and synthetic inputs. All 30 second-set
templates have exactly the research's points and descriptors; all 435 pair
scores equal H10. Live scanner validation of the new method follows separately.

## 2026-11-07: learned pore verification and generic enrolment clarity

Approved on 2026-11-07: add the second trained pore descriptor to 1:1
verification and clarify the separate roles of enrolment and method choice.

- **H39** The learned descriptor imports the pinned research's second model,
  window selection, description and matching functions in its existing GPU
  environment. The model and research pin are verified before use. Native
  templates remain NPY arrays of 128-value float16 descriptors, as in H10.
  Extraction uses the same detected pores as Pore SIFT. No dependency is
  downloaded and no research source or model is changed.
- New enrolments prepare all available methods after the unchanged OpenCV
  SIFT referee chooses the three captures. Pore SIFT's extracted coordinates
  feed the learned descriptor directly, without another detection. Each
  additional method compares the three placement pairs for illustration;
  these scores do not decide whether to accept the enrolment. All captures
  and templates commit together, preserving the previous enrolment on failure.
- Existing enrolments receive missing learned templates before their first
  verification with that method. When a sample already has a current Pore
  SIFT template, its coordinates are reused; otherwise the shared detector
  returns coordinates from memory. Preparation is atomic, version-checked,
  cancellable and invalidated by deletion or replacement, following H38.
- Learned verification compares the new capture with the three stored
  learned templates, taking the highest score. H16's provisional threshold
  remains strictly above 21. The selected method, threshold, result and
  sealed probe enter the existing attempt table, following H35.
- The client places method choice inside verification, with an explicit
  start before capture. Enrolment explains its fixed referee and its generic
  templates. The completion screen labels the OpenCV SIFT template
  demonstration and separates the enrolment check from the other methods'
  placement-pair scores, each with its own threshold and provisional flag.
  Both languages and themes retain the existing functional appearance.

Validation uses synthetic inputs and existing HiScan captures; the integrated
scanner flow is left for the manual check after implementation.

The process protocol also releases request-local input and output references
before waiting for the next message, including error replies (H13, H39).
The learned adapter reproduced all 30 second-set templates exactly and all
435 H10 pair scores. Automated validation passed 141 server tests, including
both real-engine enrolment shapes, 84 client tests, 9 engine tests, 7
research-link tests and 63 offscreen client checks. Type checking and the
client build passed. Offscreen checks covered all three methods, old-template
preparation, new generic enrolment, the method labels and pair-score
separation, both languages and themes, and cancellation. No live scanner
test was run during this validation.

## 2026-11-07: manual fingerprint check and method-change shortcut

The H39 implementation passed a manual check on the connected HiScan PRO.

Approved on 2026-11-07.

- **H40** A matched 1:1 result offers `Change method` between `Verify again`
  and `Back to the fingers`. It opens the existing method selection while
  keeping the chosen finger and the previous method selected. The catalog
  is refreshed, and a new capture starts only after `Start verification`.
  The new attempt has a fresh run identifier; late events from the earlier
  attempt cannot change its screen. Labels are English or Hebrew and use
  the existing light and dark styles.

The existing bilingual verification checks now cover the action order, the
preserved finger, the explicit capture start and isolation from earlier
events. All 84 client tests, type checking and the build passed.
The shortcut also passed a manual check on the connected HiScan PRO.

## 2026-11-07: fingerprint identification with OpenCV SIFT

Approved on 2026-11-07: implement OpenCV SIFT 1:N before face and voice,
following H20. On the same date, identification history and its sealed
probes were explicitly retained when a leading enrolment is deleted.

- **H41** A signed-in user with at least one enrolled finger starts an
  identification without choosing a finger. The gallery contains the
  current fingerprint enrolments of active user accounts, resolved through
  their encrypted identity links. Each enrolment must have three complete,
  version-compatible OpenCV SIFT templates. Gallery metadata and the
  method's threshold are fixed at the beginning of the attempt.
- Capture uses H7 and H33, including the NFIQ 2 minimum of 35 and at most
  12 captures. The new accepted capture is extracted once. Up to four
  independent instances of the pinned OpenCV SIFT engine compare it with
  stored native templates. Each group opens at most four references in
  memory. Each enrolment receives its highest score, and the highest gallery
  score decides, strictly above the snapshotted threshold (initially 57).
  Defined comparison failures score zero. Technical failures end the run
  with an error and create no comparison record.
- The search uses the gallery fixed for that attempt. Additions are included
  in the next search. Before saving, the server locks and rechecks all
  participating accounts and enrolments, including template membership and
  version. A completed deletion, replacement or account deactivation
  invalidates the result. The scanner lock is shared with enrolment and
  verification. Cancellation interrupts computation and waits for worker
  cleanup before releasing the lock. Progress reports completed comparisons.
- Every completed search, including a non-match, stores an identification
  attempt with the caller's subject, leading enrolment, number of compared
  templates, score, threshold, decision, processing time and sealed probe.
  The result reaches the client after the transaction commits. The client
  receives the five highest-ranked enrolments and the total count. It sees
  only the caller's own finger names. Other candidates have a rank for this
  attempt and the label `Another registered user`.
- Equal highest scores are reported explicitly as tied leaders. Enrolment
  UUID orders ties deterministically for storage and ranking. The client
  indicates that a unique candidate has not been selected. UUIDs of gallery
  subjects, accounts, enrolments and templates stay on the server.
- Migration `biometric_0004` changes `attempt.top_enrolment_id` to
  `ON DELETE SET NULL`. Deleting an enrolment keeps identification attempts,
  their outcomes and their sealed probes, including attempts made by other
  users, and removes the link to the deleted enrolment. H35 continues to
  delete that enrolment's verification attempts. The deletion confirmation
  describes both rules.
- The client offers an explicit start, real capture and search progress,
  cancellation, retry, a ranked result and capture details in English and
  Hebrew, with both themes. Search progress uses a visual pass over the
  gallery driven by completed comparisons. The detailed match drawings
  remain a later task of increment 3.

Validation passed 168 server tests, including migration of existing attempts,
parallel-search cancellation and equality with serial OpenCV SIFT comparison
of stored HiScan templates. All 93 client tests, type checking and the build
passed. The offscreen client passed 64 checks with a two-account throwaway
database, real engines and existing captures. It covers own and other-user
matches, no match, cancellation and retry, both languages and themes, the
minimum window width and correct 1:N notation in Hebrew. Manual validation
with the scanner follows separately.

## 2026-11-07: live OpenCV SIFT identification check

The OpenCV SIFT 1:N identification flow (H41) passed a manual check on the
connected HiScan PRO.

## 2026-11-07: fingerprint identification with pore methods

Approved on 2026-11-07. Extend H41 identification to Pore SIFT and the
learned pore descriptor, including method selection and preparation of
missing gallery templates from sealed captures.

- **H42** The identification screen lists the available methods before an
  explicit capture start. It uses the same method catalog as verification.
  Its accuracy figures describe SD302 pair comparisons. The time estimates
  describe extraction and one comparison from H10. OpenCV SIFT is the default.
  The result uses the selected method's score label and threshold, including
  the provisional status of the pore thresholds. Changing the method returns
  to the choice screen and requires an explicit start for the next attempt.
- The search fixes its gallery and selected threshold at the start. When
  selected pore templates are missing, the server opens the enrolment's
  sealed captures in memory before requesting a new scan. Learned templates
  reuse pinned Pore SIFT coordinates when present. Otherwise the pinned
  detector produces the coordinates. The new templates keep the research
  format and are sealed to their row, subject and method (H39).
- Preparation reports progress across the gallery. It commits missing
  templates together for each enrolled finger. Cancellation or failure leaves
  completed enrolments available to the next search. A changed or removed
  enrolment invalidates preparation for that finger. Deletion and template
  storage lock the enrolment before writing or deleting related rows.
- OpenCV SIFT and Pore SIFT compare bounded groups with up to four CPU
  processes. The learned descriptor uses one runtime for comparison and the
  shared detector for extraction. Identification compares the selected
  method's templates and records that method and its threshold. Acceptance
  remains strictly above the snapshotted threshold (H16). H41 applies to
  ranking, anonymity, timing, consistency checks and attempt retention.

The full server run passed 197 tests with existing captures. Prepared pore
templates matched the H10 reference templates, and the tested rankings matched
serial comparisons. A concurrent deletion test reproduced a database deadlock.
After the lock order fix, all 27 focused server tests passed, including the new
concurrency test. All 101 client tests, type checks and build passed. The built
client passed 73 offscreen checks with both languages and themes, a two-account
gallery, real engines and existing captures. Manual scanner validation follows.

## 2026-11-08: live pore identification check

Pore SIFT and learned pore 1:N identification (H42) passed manual checks
on the connected HiScan PRO.

## 2026-11-08: OpenCV SIFT verification match illustration

Approved on 2026-11-08. Add a functional illustration of the OpenCV SIFT 1:1
comparison, with the new capture, the highest-scoring stored capture and
the point pairs included in that score (H18, H35).

- **H43** The engine observes the pinned comparison's call to OpenCV and
  its returned RANSAC mask. A scoped OpenCV binding delegates the calls and
  records the coordinates selected by that mask. The original binding is
  restored on exit. The comparison's returned score determines the result.
  With `view = true`, the response includes one little-endian float32 row
  per counted inlier, containing probe x/y and reference x/y coordinates.
- Verification requests this data for its three OpenCV SIFT comparisons.
  It keeps the highest-scoring set of pairs. Equal scores use the earliest
  stored placement. The server validates the pair count against the score
  and validates the coordinates in the native 1000-pixel frames. It opens
  the corresponding sealed sample only from the caller's current enrolment.
  Technical or encryption failures follow H35's failed-run handling.
- The final response includes the stored image and match pairs after the
  attempt commits. The illustration is available for both matches and
  completed non-matches. A zero score shows the two images with an empty
  set of counted pairs. The page keeps the illustration for the current
  result and clears it on retry, method change or navigation.
- The client shows the two native image frames side by side, with all
  counted connections and one highlighted pair. A pointer over either
  image selects its nearest matched point. A keyboard-accessible slider
  selects a pair, and a checkbox controls the full set of lines. The image
  coordinate frames run left to right in both interface languages. The
  controls use the existing light and dark themes, following H35.

Validation reproduced all 435 second-set H10 scores. Each comparison's
reported pair count equalled its score, and every reported coordinate
belonged to the corresponding native template. The full server run passed
206 tests. After the processing-time boundary adjustment, 26 focused
verification tests passed. All 11 engine tests, 107 client tests, type
checks and the build passed. The offscreen client passed 69 checks with
real engines and stored captures, including the match illustration in both
languages and themes. Manual scanner validation follows separately.

## 2026-11-08: live OpenCV SIFT match illustration check

The OpenCV SIFT 1:1 match illustration (H43) passed a manual check on the
connected HiScan PRO.

## 2026-11-08: pore match illustrations in verification

Approved on 2026-11-08. Extend the H43 illustration to Pore SIFT and the
learned pore descriptor in 1:1 verification (H18, H43).

- **H44** Both pore scores count mutual nearest descriptor pairs that pass
  the 0.7 distance ratio check, without a geometric check. The illustration
  shows exactly those pairs at their native pores, and the page states the
  counting rule of each method, so crossing pore lines are read correctly.
- Pore SIFT templates hold their points. With `view = true`, a scoped
  binding observes the list that the pinned matcher's
  `find_correspondences` returns and its score counts, and is restored on
  exit. The list's length must equal the score. Each tuple's probe and
  reference indices map to (row, column) pores, sent as x and y.
  Verification asks for this in each scoring comparison, as H43 does.
- Learned templates hold descriptors only. After the three scoring
  comparisons, the server repeats the winning one once with the pores that
  each template was described from: the probe's from this run's detection,
  and the stored capture's from this run's preparation, its Pore SIFT
  template (H39, H42), or the pinned detector on that capture. The engine
  scores with the unchanged `batched_scores`, recomputes the counted rows
  with the same operations for that one reference, and maps the rows to
  pores by running the research's `image_patches` on an image of pixel
  positions. The pair count must equal the score, the described pores must
  match the template rows, and the repeated score must equal the deciding
  score. Otherwise the run fails before saving, as in H43.
- The server validates the pairs as in H43 and sends the illustration with
  the committed result, for matches and non-matches. The client names
  pores or points by method and adds one sentence with the method's
  counting rule, OpenCV SIFT's RANSAC requirement included.

Validation reproduced all 435 second-set H10 scores for both pore methods
with the illustration requested. Every pair count equalled its score, and
every coordinate lay on a native pore of its template: 10,087 Pore SIFT
pairs and 9,128 learned pairs. The full server run passed 211 tests,
including the four local checks with stored captures. All 15 engine tests,
including the real pore engines on synthetic images, 109 client tests, type
checks and the build passed. The built client passed 71 offscreen checks
with real engines and stored captures, including both pore illustrations
and the Hebrew page. Manual scanner validation follows separately.

## 2026-11-08: live pore match illustration check

The Pore SIFT and learned pore 1:1 match illustrations (H44) passed a
manual check on the connected HiScan PRO.

## 2026-11-08: 1:N match illustration of the caller's own print

Approved on 2026-11-08. Draw a 1:N result's matches for the caller's own
print only, completing the match drawings of increment 3 (H18, H41, H42).

- **H45** The illustrated candidate is the caller's highest-ranked own
  enrolment among the five shown candidates. Another user's capture is never
  opened for presentation or sent; when no own print is shown, the page says
  that there is no drawing and why.
- The search records each enrolment's earliest highest-scoring placement.
  After ranking, the server repeats that one comparison with `view = true`,
  for all three methods, and requires the repeated score to equal the
  ranked score. For the learned descriptor it supplies the pores both
  templates were described from, as H44 does: the probe's detection in this
  run, and for the stored capture this run's preparation of the caller's own
  captures, its Pore SIFT template, or the pinned detector. Pairs are
  validated as in H43. A failure ends the run before saving.
- The result carries the illustration with its rank, finger and placement,
  sent with the committed attempt. The page names the finger and rank above
  the H43/H44 drawing, which keeps the method's counting rule. The search,
  ranking, anonymity and attempt retention of H41 and H42 are unchanged; the
  processing time still ends after the ranking.

The full server run passed 217 tests, including the four local checks with
stored captures. All 112 client tests, type checks and the build passed.
The built client passed 71 offscreen checks with the real OpenCV SIFT engine
in a two-account gallery of stored captures: the caller's leading print is
drawn, and when the other account leads, only the caller's own print at
rank 2 is drawn. Manual scanner validation follows separately.

## 2026-11-09: live 1:N match illustration check

The 1:N match illustration of the caller's own print (H45) passed a manual
check on the connected HiScan PRO. Increment 3 is complete: all three
fingerprint methods in 1:1 and 1:N, with their match drawings (H20).

## 2026-11-09: Pore CNN as the display name of the learned pore descriptor

Approved on 2026-11-09. Call the research's learned pore descriptor "Pore
CNN" in every text that people read, in both interface languages (H2, H6).

- **H46** The name states what distinguishes the method. It uses the same
  detected pores as Pore SIFT, and a small convolutional neural network
  trained in the research describes the window around each pore, where Pore
  SIFT uses SIFT. Like OpenCV SIFT and Pore SIFT, it reads the same in
  English and Hebrew.
- Earlier records keep their wording: "learned pore descriptor", "learned
  descriptor" and "second trained pore descriptor" in H6 to H45 name the
  same method.
- Identifiers do not change. The code `learned-pore` is stored in every
  template and attempt row and bound into the encryption of stored
  templates, and engine and test file names keep it. The research's code,
  the labels its results pages generate and its method document's file name
  also stay: a research change outside README.md and docs/ would be a new
  research version (H21).

## 2026-11-09: copyright notice and an independent archive

Approved on 2026-11-09. State the rights in both repositories explicitly,
and keep a dated copy of each outside GitHub.

- **H47** Both repositories stay public, so that the work can be read,
  evaluated and cited. Their code and documentation are under copyright, all
  rights reserved: any use, copying, modification or distribution needs prior
  written permission. Neither repository had a license before, so the same
  default applied without being stated.
- This repository has a `LICENSE` file with that text, a License section in
  the README and a `CITATION.cff` file for citing. The client's
  `package.json` already declared `UNLICENSED`. Third-party software, models
  and data keep their own licenses and terms.
- The research repository states the same in its README only. A license
  file in its root would be a research change outside README.md and docs/,
  that is, a new research version (H21); the pin stays at 606c8d3.
- After the push, each repository is saved once to Software Heritage, the
  public archive of source code, as a dated copy held by a third party. The
  archive keeps what it saves permanently, which suits repositories that stay
  public.

## 2026-11-09: face enrolment from the PC's cameras

Approved on 2026-11-09. Enrol the face from the PC's own cameras, the first
step of increment 4 (H17, H20); verification, identification and the files of
H27 follow as steps of their own.

- **H48** The face engine runs in a new environment, `multimodal-face`, from
  conda-forge: Python 3.12.16, numpy 2.5.4 and OpenCV 5.0.0 without its GUI,
  each the newest version published at least 14 days earlier (H23). YuNet
  (MIT) finds faces and SFace (Apache 2.0) describes one. Both come from OpenCV
  Zoo and are pinned by SHA-256 (`engines/README.md`); SFace's embedding of 128
  values is read from the model.
- The page owns the camera. Its live view is mirrored and sends a 320-pixel
  copy of a frame about five times a second, so the face box it draws comes
  from the detector that decides; frames are never stored. A taken image is
  the camera's frame as a PNG. It must have exactly one face with YuNet's score
  of at least 0.9 (its demo's threshold), wholly inside the image and at least
  112 pixels wide (SFace's input, so no face is enlarged). No standard face
  quality score is used in this step.
- As H15 does for fingerprints, the enrolment keeps three images whose three
  pairs are all above SFace's threshold of 0.363, and another image is taken
  until six pass or twelve are taken. Every face score is pgvector's cosine
  similarity, the computation that 1:1 and 1:N will use. The images are sealed
  with their checks in `sample.checks`; the embeddings are unsealed `vector`
  values under the model's SHA-256 (H14). The server keeps nothing between
  requests and checks every image again before it saves. A new enrolment
  replaces the current one, and the face's enrolments can be deleted, as H34
  does for a finger. Migration `biometric_0005` adds SFace's row.
- The client chooses the camera itself. A camera is known by the USB model in
  its label, so a choice survives another port; the built-in camera is the one
  that faces the user (Windows' panel location). With the laptop's lid closed
  Windows turns the built-in screen off, which the main process reports; the
  built-in camera, still listed and sending a flat dark picture, is then tried
  last, and a second of flat frames marks any camera as covered. Cameras
  plugged in or out are followed at once. The order is the user's last choice,
  then a USB camera, then the built-in one; a selector appears when more than
  one camera can be used. Both are asked for 1280 x 720 at 30 frames a second.
  The camera is granted to the app's own page, for video only.

Checked on 2026-11-09 with the laptop's lid closed: the USB camera (a
Microsoft LifeCam HD-3000) gave 1280 x 720 at 30 frames a second; the
built-in camera, which reaches 2560 x 1440, opened but sent a flat picture
(a luma spread of 1.2, against 51 to 72 for a room), and Windows reported
only the two external monitors. OpenCV 5.0.0 ran both models: YuNet found
one face on the USB camera, at a score of 0.928 and 223 pixels wide, and
SFace returned 128 values. The full server run passed 237 tests, including
the four local checks with stored captures; all 126 client tests, type checks
and the build passed, and 21 engine tests. The built client passed 78
offscreen checks with the real face engine and Chromium's synthetic camera,
in both languages and themes. Enrolment of a real face is checked by hand on
both cameras.

## 2026-11-09: live face enrolment check

The face enrolment (H48) passed a manual check on the researcher's PC. The
local database holds one face enrolment with three sealed 1280 x 720 images
of about 1 MB each, every check passed (YuNet scores of 0.945 to 0.948, faces
230 to 235 pixels wide), and three SFace embeddings of 128 values under the
pinned model's SHA-256.

## 2026-11-09: face verification

Approved on 2026-11-09. Verify the face with one image from the PC's cameras,
the second step of increment 4 (H15, H20), as H35 does for a finger.

- **H49** After SFace's card, without a choice, and an explicit start (H40),
  the camera of H48 takes one image that must pass H48's four checks; a
  rejected image is taken again and makes no attempt, at most twelve per run.
  In one SQL statement, pgvector's cosine similarity compares it with the
  user's three current embeddings; the highest decides, strictly above 0.363,
  and equal scores go to the earliest image (H43). Templates of another model
  version are refused.
- Every completed comparison, match or not, is saved as H35's attempt:
  `face`, `verify`, `sface`, the enrolment compared, the score and the
  threshold used, the decision, the time from the image's receipt through
  the comparisons, `source = device`, and the image sealed under
  `mbs/probe/v1`. It is saved while the enrolment is locked and still
  current; a new enrolment or a deletion meanwhile ends the run unsaved.
  The answer is sent only after the save. Deleting the face erases its
  verification attempts; a new enrolment keeps the earlier ones.
- The result shows the new aligned face beside the closest enrolled one, the
  similarity with its threshold, the decision, the time and all three scores.
  The winning stored image is opened for its owner only and extracted again,
  and its embedding must equal the stored one; SFace gave the same 128 values
  in five repeats and in two processes. Otherwise the run ends unsaved.

The full server run passed 247 tests, including the four local checks with
stored captures; all 130 client tests, type checks and the build passed. The
built client passed 79 offscreen checks, among them verification before an
enrolment, which offers the enrolment first. Verification of a real face is
checked by hand.

## 2026-11-09: live face verification check

Face verification (H49) passed a manual check on the researcher's PC: six
attempts, all matches, with similarities of 0.570 to 0.894 against the
threshold of 0.363 and 66 to 83 ms of processing, each saved with its image
sealed (about 1 MB).

## 2026-11-09: face identification

Approved on 2026-11-09. Identify the face with one image from the PC's
cameras, the third step of increment 4 (H15, H20), as H41 does for a finger.

- **H50** After SFace's card, without a choice, and an explicit start (H40),
  the camera of H48 takes one image that must pass H48's four checks; a
  rejected image is taken again and makes no attempt, at most twelve per run.
  Without the caller's own face enrolment, the message of H15 is shown.
- The gallery is the current face enrolments of the active user accounts,
  found through their sealed identity links, each with three SFace embeddings
  of the pinned model; it and the threshold are fixed when the image arrives.
  One SQL statement ranks the enrolments by their highest pgvector cosine
  similarity, an exact search without an index. The leader is found only
  strictly above the threshold, and equal leaders are ordered by enrolment
  identifier and reported as a tie. Before the save, the accounts, then the
  enrolments and their templates are locked and checked again; a deletion, a
  new enrolment, a disabled account or a changed template ends the search
  unsaved.
- Every completed search, found or not, is saved as H41's attempt: `face`,
  `identify`, `sface`, the leading enrolment even below the threshold, the
  number of embeddings searched, the score and the threshold used, the
  decision, the time from the image's receipt through every comparison,
  `source = device`, and the image sealed under `mbs/probe/v1`. The answer is
  sent only after the save. Deleting a face keeps the identification attempts
  that it led, with their link emptied (H41), and erases its verification
  attempts (H49); the confirmation says both.
- The result shows the five leading enrolments with their similarities. The
  caller's own enrolment is named; the others are "another registered user",
  without a picture, a name or an identifier (H18). When the caller's
  enrolment is among the five, its winning image is extracted again as in H49
  and its aligned face is shown beside the new one; otherwise the page says
  why no face is shown. The gallery's size and the processing time follow.
- The search takes a few milliseconds, so the specification's pass over the
  gallery plays once, for about 0.6 s, when the answer arrives; the time
  shown stays the server's processing time, and the pass is skipped when
  Windows' animation effects are off.

The full server run passed 265 tests, including the four local checks with
stored captures; all 137 client tests, type checks and the build passed. The
built client passed 81 offscreen checks, among them identification before an
enrolment, which offers the enrolment first. Identification of real faces is
checked by hand.

## 2026-11-10: live face identification check

Face identification (H50) passed a manual check on the researcher's PC with
two accounts, the second enrolled for this check: four searches, all found,
each led by the caller's own enrolment, with similarities of 0.607 to 0.884
against the threshold of 0.363 and 62 to 123 ms of processing, over
galleries of three and six embeddings, each saved with its image sealed
(about 0.77 MB).

## 2026-11-10: face images from files

Approved on 2026-11-10. Let an image file take the camera's place in face
verification and identification, the fourth and last step of increment 4,
within H27 (H20, H49, H50).

- **H51** The file stays out of sight. On the 1:1 and 1:N camera screens
  only, also when no camera is connected, a small "more options" button
  beside the camera opens a menu with one item that takes a file, with a line
  saying that an image can also be dragged onto the window; a file dragged
  over the window shows the drop target only while it is dragged. Enrolment
  offers neither. One file at a time; the page checks only its size and sends
  its content alone, never its name, and a file counts toward the twelve
  images of a run.
- The two routes take the image's source, `device` (up to 8 MB) or `file`
  (up to 10 MB). Before the engine reads a file, the server takes its kind
  from its first bytes (JPEG or PNG, nothing else) and its width and height
  from its header: at least 240 pixels on the shorter side and at most 50
  million pixels. A file that fails is answered as a rejected image with its
  checks and makes no attempt; the face checks of H48 follow for a file that
  passes.
- The face engine sets OpenCV's own limit of 50 million pixels before OpenCV
  loads, so a small file that would decode to more is refused before any
  memory is taken for it, and it reports that as an unreadable image. OpenCV
  turns a photo upright by its EXIF orientation as it decodes. An image whose
  longer side is above 1920 pixels is scaled down to 1920, never up, and the
  detection, the alignment, the embedding and the stored image all use that
  copy, so the stored image is the one compared. The camera's images are
  unchanged, and the replies give the size as decoded and as used.
- The attempt records `source = file` and keeps the scaled copy's pixels as
  PNG, sealed as before; the original file, its name and its metadata are not
  kept. Both result screens name the source and, for a file, its size.

Checked on 2026-11-10 with OpenCV 5.0.0 on synthetic images only: a JPEG
with EXIF orientation 6 was decoded upright; a 0.17 MB PNG of 56 million
pixels was refused in 3 ms instead of being decoded to 168 MB; a 24 million
pixel, 9.7 MB JPEG took 97 ms to decode and 13 ms to scale, YuNet took 50 ms
on the scaled copy against 485 ms at full size, and the copy's PNG was 3.7 MB.

The full server run passed 276 tests, including the four local checks with
stored captures; all 24 engine tests, 142 client tests, type checks and the
build passed. The built client passed 86 offscreen checks with the real face
engine: with an enrolment of synthetic numbers, the menu stays closed until
it is opened, a dragged file shows the drop target, a dropped image without a
face is refused with its checks, 1:N offers the same menu and enrolment none.
Images of real faces from files are checked by hand.

## 2026-11-10: large and small faces

Approved on 2026-11-10. The manual check of H51 found a clear 1080 x 1080
photo in which no face was found: YuNet detects faces of "around 10x10 to
300x300" pixels (OpenCV Zoo's model notes), and that face was about 430 x 595.
Faces are now found at every size from 112 pixels wide to the whole frame,
and compared on the image's own pixels (H48, H51).

- **H52** A face is detected on the image, or on its copy of 1920 pixels
  (H51), at its own size, as before. Only when none is found there, the face
  engine detects again on smaller copies, whose longer side is 960, 640, 480
  and 320 pixels, and stops at the first copy with a face.
- A face found on a smaller copy, or on a copy smaller than the image, is
  found again on the image's own pixels: the region around it is cut from the
  image and scaled so that the face is about 200 pixels wide, never enlarged,
  and detected once more. Its box and landmarks are given in the image's own
  pixels, and the checks of H48 (inside the image, at least 112 pixels wide),
  the alignment and the embedding use the image's own pixels. A face under 112
  pixels wide in the image itself is still refused: SFace's input is 112 x 112,
  and an enlarged face would cost accuracy.
- An image whose face is found at its own size and that is not larger than
  1920 pixels is read exactly as before, which holds for every camera frame and
  every stored enrolment, so H49's repeated extraction is unaffected. A file
  larger than 1920 pixels is still stored as its copy of 1920 (H51), so its
  stored image is a smaller copy of the compared one; the result names both
  sizes.

Measured on 2026-11-10 on the researcher's photo, in memory only: the face was
found on the copy of 640 pixels and again on the photo's own pixels at a score
of 0.942; landmarks mapped back from the copy alone differed by up to 10.7
pixels, and their embedding was only 0.961 like the one from the landmarks
found again, which is why the face is found again before alignment. The same
photo made small inside a grey 6000 x 4000 frame gave a face 71 pixels wide on
the 1920 copy, refused before H52, and 234 pixels wide on the frame's own
pixels, with an embedding 0.975 like the close photo's.

The full server run passed 276 tests, including the four local checks with
stored captures; all 27 engine tests, three of them new with a stand-in
detector, 142 client tests, type checks and the build passed, and the built
client passed 86 offscreen checks. Faces of every size from files are checked
by hand.

## 2026-11-10: live check of face images from files

Face images from files (H51) and faces of every size (H52) passed a manual
check on the researcher's PC: 31 verifications and 2 identifications from
files, each saved with `source = file` and its image sealed (0.23 to 5.2 MB),
in 16 to 239 ms of processing. Sixteen verifications matched, with
similarities of 0.386 to 0.751 against the threshold of 0.363, and fifteen
did not (0.019 to 0.362); one identification found the leading enrolment at
0.431, and one found none. The close photo of H52, refused before that
decision, matched. Increment 4 is complete: the face from the PC's cameras
and from files, in enrolment, 1:1 and 1:N (H20).

## 2026-11-10: a choice between the camera and an existing image

Approved on 2026-11-10. Separate the face's live capture from the upload of
an existing image, and end every attempt with a way back to that choice
(H27, H40, H49 to H51).

- **H53** After "Verify my face (1:1)" or "Identify (1:N)", SFace's card
  offers two choices in place of the start button: "Live verification" or
  "Live identification", which opens the camera, still only on this explicit
  choice (H40), and "Upload an existing image", a screen of its own with a
  visible drop zone and a button that chooses a file. The camera screen takes
  no file. For the face this replaces the hidden menu of H27 and H51 with a
  visible, secondary choice; enrolment still takes its images from the camera
  only.
- Every attempt ends on an outcome screen: the result of H49 or H50, a refused
  image or file with its checks, or a failure. Each offers "Verify again" or
  "Identify again", which returns to the choice, and "Back". A refused image
  no longer leaves the camera open for another take, so a run takes one image
  and the twelve images of a run no longer apply.
- The server, the checks of H48 and H51 and the stored attempts are unchanged.

All 142 client tests, type checks and the build passed, and the built client
passed 89 offscreen checks: verification and identification open on the
choice without a camera, the camera screen takes no file, the file screen
shows its drop zone, a dropped image without a face ends on its outcome screen
whose "Verify again" returns to the choice, and enrolment offers no file. The
server is unchanged since its 276 tests passed for H52.

## 2026-11-10: live check of the choice between the camera and an existing image

The choice of H53 passed a manual check on the researcher's PC: live and
uploaded images in verification and identification, refused images on their
outcome screen, and "again" returning to the choice.

## 2026-11-11: voice enrolment from the PC's microphones

Approved on 2026-11-11. Enrol the voice from the PC's own microphones, the first step of increment 5 (H17,
H20); verification, identification and the recordings from files of H27 follow as steps of their own.

- **H54** The voice engine runs in a new environment, `multimodal-voice`. From conda-forge come Python
  3.12.16, PyTorch 2.13.0 for the CPU, torchaudio 2.11.0, libsndfile 1.2.2 and the packages SpeechBrain
  needs, each the newest version published at least 14 days earlier that works with the others (H23):
  torchaudio's builds of that age are made for PyTorch 2.13, and conda-forge's torchaudio brings kaldi and
  torchcodec, pinned to CPU builds. SpeechBrain 1.1.2 and HyperPyYAML 1.2.3 are not on conda-forge; they come
  from PyPI, pinned by SHA-256 and installed without dependencies (`environments/voice-pip.txt`).
- The model is SpeechBrain's ECAPA-TDNN, `speechbrain/spkrec-ecapa-voxceleb` (Apache 2.0), at a pinned Hugging
  Face commit. Its five files are pinned by SHA-256 (`engines/README.md`) and loaded with SpeechBrain's own
  interface from their folder, without the network. The embedding of 192 values is read from the model and
  computed as SpeechBrain's verification does; the engine always uses eight threads, since PyTorch gives
  exactly the same values in every run only with the same number of threads.
- The page owns the microphone, and the client chooses it: the user's last choice, then a camera's own
  microphone (one device group in Chromium), then Windows' default microphone, then the others, USB ones
  first. A microphone that sends nothing but digital silence is passed over, and a selector appears when more
  than one can be used. The microphone is granted to the app's own page, for audio only, never with the camera
  in one request, and its sound is taken as it is, without the browser's echo cancellation, noise suppression
  and automatic gain. Each recording lasts five seconds and starts on an explicit "Record"; a sentence of about
  four seconds is shown in the interface's language, a different one each time, with a level meter and a
  timer. The page sends the recording as a WAV of 16 kHz, one channel and 16-bit PCM.
- A recording must be 3 to 30 seconds long, hold at least two seconds of speech that stands at least 15 dB
  above the room's noise (the level of its quietest tenth, in windows of 25 ms every 10 ms, with pauses of up
  to 0.2 s counted as speech), and have at most 0.1 % of its samples at the 16-bit limits. No standard voice
  quality score is used in this step.
- As H48 does for the face, the enrolment keeps three recordings whose three pairs are all above SpeechBrain's
  threshold of 0.25, by pgvector's cosine similarity, and another recording is made until six pass or twelve
  are made. The recordings are sealed as WAV made by the engine from their samples, with their checks in
  `sample.checks`; the embeddings are unsealed `vector` values under the embedding model's SHA-256 (H14). The
  server keeps nothing between requests and checks every recording again before it saves. A new enrolment
  replaces the current one, and the voice's enrolments can be deleted. Migration `biometric_0006` adds the
  model's row.

Checked on 2026-11-11, without recording anyone. Chromium names the LifeCam's microphone with its model
(045e:0779) and gives it the LifeCam camera's device group; Windows' default microphone on the researcher's PC
was a USB audio adapter (1b3f:2008), and the laptop's own microphone array has no model; all three deliver 48
kHz. SpeechBrain 1.1.2 loaded the model from its folder without the network and without linking or copying a
file; a five-second recording took 80 to 150 ms with 24 and 8 threads, and its 192 values were the same in
every repeat and in another process with the same number of threads, while 1, 8 and 12 threads each gave
values slightly unlike those of 2, 4, 6, 16 and 24.

The full server run passed 297 tests, including the four local checks with stored captures; all 37 engine
tests (ten of them for the voice, on synthetic recordings), 160 client tests, type checks and the build
passed. The built client passed 63 offscreen checks with the real face and voice engines and Chromium's
synthetic microphone, playing a synthetic recording of tones in bursts, never a person's voice: three of its
recordings passed the checks (4.0 seconds of speech, 35 dB above the noise) and matched each other at 0.94 to
0.97, so the synthetic voice was enrolled, shown and deleted again. Enrolment of a real voice is checked by
hand.

## 2026-11-11: live voice enrolment check

Voice enrolment (H54) passed a manual check on the researcher's PC. The local database holds one voice
enrolment with three sealed five-second recordings of about 160 KB each, every check passed (3.05 to 3.64
seconds of speech, 21 to 23 dB above the room's noise, no clipped samples), and three ECAPA-TDNN embeddings of
192 values under the pinned model's SHA-256; their three pairs are 0.795 to 0.810 alike, against the threshold
of 0.25.

## 2026-11-11: voice verification

Approved on 2026-11-11. Verify the voice with one recording from the PC's microphones, the second step of
increment 5 (H15, H20), as H49 does for the face.

- **H55** "Verify my voice (1:1)" leads, without a voice enrolment, to the message of H15; with one, to
  ECAPA-TDNN's card, which offers "Live verification" and "Back" as H53 does for the face (an existing recording
  joins this choice with the files of H27). The microphone of H54 opens only on that choice (H40), and one
  recording of five seconds, reading the last of the sentences, must pass H54's checks; a refused recording
  makes no attempt.
- In one SQL statement, pgvector's cosine similarity compares it with the user's three current embeddings; the
  highest decides, strictly above 0.25, and equal scores go to the earliest recording (H43). Templates of
  another model version are refused. The winning stored recording is opened for its owner only and described
  again, and its embedding must equal the stored one, which the engine's fixed number of threads makes exact;
  otherwise the run ends unsaved.
- Every completed comparison, match or not, is saved as H49's attempt: `voice`, `verify`, `ecapa-voxceleb`,
  the enrolment compared, the score and the threshold used, the decision, the time from the recording's
  receipt through the comparisons, `source = device`, and the engine's WAV of the recording sealed under
  `mbs/probe/v1`. It is saved while the enrolment is locked and still current, and the answer is sent only after
  the save. Deleting the voice erases its verification attempts; a new enrolment keeps the earlier ones.
- Every attempt ends on an outcome screen, as H53 has it: the result, a refused recording with its checks, or a
  failure, each with "Verify again", which returns to the choice, and "Back". The result shows the decision, the
  new recording beside the closest enrolled one, each as a waveform that can be played, the similarity against
  the threshold, the time and all three scores.

The full server run passed 307 tests, including the four local checks with stored captures; all 166 client
tests, type checks and the build passed, and the 37 engine tests are unchanged. The built client passed 67
offscreen checks: the synthetic voice of H54's check, enrolled through the real engine, was verified with a
recording of the same synthetic microphone at 0.954 to 0.996, and "Verify again" returned to the choice.
Verification of a real voice is checked by hand.

## 2026-11-12: live voice verification check

Voice verification (H55) passed a manual check on the researcher's PC: the local database holds one voice
verification attempt, a match with a similarity of 0.749 against the threshold of 0.25 and 127 ms of processing,
saved against the current enrolment with its recording sealed (about 160 KB). A refused recording makes no
attempt, so the database does not show whether one was tried.

## 2026-11-12: voice identification

Approved on 2026-11-12. Identify the voice with one recording from the PC's microphones, the third step of increment 5
(H15, H20), as H50 does for the face.

- **H56** "Identify (1:N)" leads, without a voice enrolment, to the message of H15; with one, to ECAPA-TDNN's card,
  which offers "Live identification" and "Back" as H55 does for verification. The microphone of H54 opens only on that
  choice (H40), and one recording of five seconds, reading the last of the sentences, must pass H54's checks; a
  refused recording makes no attempt and ends on its outcome screen.
- The gallery is the current voice enrolments of the active user accounts, found through their sealed identity links,
  each with three ECAPA-TDNN embeddings of the pinned model; it and the threshold are fixed when the recording
  arrives. One SQL statement ranks the enrolments by their highest pgvector cosine similarity, an exact search without
  an index. The leader is found only strictly above 0.25, and equal leaders are ordered by enrolment identifier and
  reported as a tie. Before the save, the accounts, then the enrolments and their templates are locked and checked
  again; a deletion, a new enrolment, a disabled account or a changed template ends the search unsaved. The gallery,
  the ranking and the locked save are now one implementation for the face and the voice, given the modality and its
  model, and the face's behaviour is unchanged.
- Every completed search, found or not, is saved as H50's attempt: `voice`, `identify`, `ecapa-voxceleb`, the leading
  enrolment even below the threshold, the number of embeddings searched, the score and the threshold used, the
  decision, the time from the recording's receipt through every comparison, `source = device`, and the engine's WAV of
  the recording sealed under `mbs/probe/v1`. The answer is sent only after the save. Deleting a voice keeps the
  identification attempts that it led, with their link emptied (H41), and erases its verification attempts (H55); the
  confirmation says both.
- The result shows the five leading enrolments with their similarities. The caller's own enrolment is named; the
  others are "another registered user", without a recording, a name or an identifier (H18). When the caller's
  enrolment is among the five, its winning recording is described again as in H55 and shown beside the new one, each
  as a waveform that can be played; otherwise the page says why no recording is shown. The pass over the gallery of
  H50 plays once when the answer arrives; the gallery's size, the processing time and the source follow, and
  "Identify again" returns to the choice.

The full server run passed 326 tests, including the four local checks with stored captures and the face's 18
identification tests, unchanged; all 175 client tests, type checks and the build passed, and the 37 engine tests are
unchanged. The built client passed 72 offscreen checks: the synthetic voice of H54's check, enrolled through the real
engine, was identified from a recording of the same synthetic microphone at 0.982, its own enrolment first and its
closest recording beside the new one, and "Identify again" returned to the choice. Identification of real voices is
checked by hand.

## 2026-11-12: live voice identification check

Voice identification (H56) passed a manual check on the researcher's PC with two accounts, the second enrolled for this
check: the local database holds two voice identifications, both made from the second account over a gallery of six
embeddings (two enrolments), both found, with similarities of 0.789 and 0.733 against the threshold of 0.25 and 81 and
78 ms of processing; the first was led by the other account's enrolment and the second by the caller's own, each saved
with its recording sealed (about 160 KB). A refused recording makes no attempt, so the database does not show whether
one was tried.

## 2026-11-12: two corrections of voice verification

Approved on 2026-11-12, found while H56 was built; no decision changed (H15, H55).

- On the live screen of voice verification, the empty status line under the microphone showed as a tinted strip, 18
  pixels high, until the comparison started; it now takes no room, as on the enrolment's and identification's screens.
- Before a voice enrolment, the "Home" of H15's message returned to the voice page; it now returns to the home screen,
  as H15 says and the face's messages do. Verification and identification share that message.

All 175 client tests, one of them extended, type checks and the build passed, and the built client passed 74 offscreen
checks, two of them new: they measure the empty status line of live verification (18 pixels high before the
correction, none after) and of live identification. The server is unchanged.

## 2026-11-12: voice recordings from files

Approved on 2026-11-12. Let a recording file take the microphone's place in voice verification and identification, the
fourth and last step of increment 5, within H27 (H20, H53, H55, H56).

- **H57** ECAPA-TDNN's card in 1:1 and 1:N offers "Upload an existing recording" beside the live choice and "Back", as
  H53 does for the face: a screen of its own with a visible drop zone, a button that chooses a file and the rules. The
  microphone does not open there, and enrolment still takes its recordings from the microphone only. One file at a
  time; the page checks only its size, up to 10 MB, and sends its content alone, never its name.
- Both routes take the recording's source, `device` (up to 1 MB, as before) or `file` (up to 10 MB). The server takes
  a file's kind from its first bytes: a WAV, an OGG or an MP3 (an ID3 tag or an MPEG frame of Layer III); any other
  file is answered as a refused recording with its check and makes no attempt.
- The voice engine reads the file's header with libsndfile, from memory, before anything is decoded: a WAV (any
  encoding libsndfile reads, the extended WAV included), an OGG of Vorbis or Opus, or an MP3; a sample rate of 16 to
  192 kHz, since resampling cannot add the band that a slower recording lacks (SpeechBrain's own note) and the upper
  bound keeps a header from asking for an unbounded read; one or two channels; and 3 seconds to two minutes, which
  replaces H27's thirty seconds. Only a file within these limits is decoded, then converted as SpeechBrain's own `load_audio` converts a file (torchaudio's sinc
  resampler takes every channel to 16 kHz, then the channels are averaged) and made 16-bit PCM. The checks of H54 and
  ECAPA-TDNN then run on that recording exactly as on one from the microphone.
- The attempt records `source = file`, and its sealed probe is the engine's WAV of the converted recording, so the
  recording stored is the one compared; the original file, its name and its metadata are not kept. The answer adds
  what was read from the header and the converted recording, the caller's own, so the result shows and plays it
  beside the enrolled one and names its source; a refused file ends on the outcome screen with its checks.

ECAPA-TDNN describes a recording whole, and its time and memory grow with the length. Measured on 2026-11-12 in the
engine, on synthetic signals, the time and the process's peak memory were 0.8 s and 0.9 GB at thirty seconds, 1.8 s
and 2.3 GB at two minutes, 3.9 s and 5.5 GB at five minutes, and 7.8 s and 9.9 GB at ten, on a PC of 31.4 GB with
11.5 GB free at the time; the synthetic voice gave 0.988 to 0.990 alike embeddings at every length. Thirty seconds was
a cautious bound rather than a need of the model, so a file is compared whole up to two minutes, and a longer one is
refused by its header. The limit of 10 MB of H27 stays: a WAV of 48 kHz and two channels reaches it after about 55
seconds, an MP3 or OGG of two minutes takes 1 to 2 MB.

Checked on 2026-11-12 with synthetic signals only, in the voice environment: its libsndfile 1.2.2 is built with
mpg123, LAME, libvorbis and libopus and reads WAV, OGG and MP3 from memory, so no download was needed. The header gave
the rate, the channels and the length in under a millisecond, and an MP3 of 3.3 MB held 600 seconds, which is why the
length is read before decoding. Against a lossless WAV of the same signal, ECAPA-TDNN found the MP3 0.996 to 0.999
alike, the Vorbis 0.980 to 0.994 and the Opus 0.997; an 8 kHz copy brought back to 16 kHz was only 0.907 alike its 16
kHz original. A 30-second MP3 of 44.1 kHz and two channels was decoded in 33 ms and converted in 18 ms. Writing the
test files showed two faults of libsndfile's encoders, which the system never uses: its MP3 encoder garbled 16-bit
stereo samples and its Vorbis encoder overflowed the stack on twelve seconds in one call, so the tests write floats in
blocks.

The full server run passed 341 tests, including the four local checks with stored captures; all 39
engine tests, among them two new ones in which every format is converted exactly as SpeechBrain's `load_audio` converts
it, 179 client tests, type checks and the build passed. The built client passed 78 offscreen checks with the real
engines: the synthetic voice of H54's check, as an MP3 of 44.1 kHz and two channels, was verified at 0.958 and
identified with its own enrolment first, and an 8 kHz copy was refused by its header. Recordings of a real voice from
files are checked by hand.

## 2026-11-12: live check of voice recordings from files

Voice recordings from files (H57) passed a manual check on the researcher's PC: the local database holds four attempts
from files, all made from his own account and all matches. Three are verifications: a recording of about 18 seconds,
twice, at a similarity of 0.690 in 212 and 292 ms, and one of about 35 seconds, longer than the thirty seconds that
H57 replaced, at 0.283 in 491 ms; the fourth identified that second recording, led by his own enrolment among two, at
0.283 in 454 ms. Each was saved with `source = file` and its converted recording sealed (about 0.58 and 1.12 MB). The
files' formats are not kept, and a refused file makes no attempt, so the database does not show which formats or which
refused files were tried. Increment 5 is complete: the voice from the PC's microphones and from files, in enrolment,
1:1 and 1:N (H20).

## 2026-11-13: corrections of the documents before increment 6

Approved on 2026-11-13, from a reading of the documents against the code before increment 6; no decision changed (H20,
H26, H31).

- `README.md` listed fusion among the fingerprint methods, in its highlights and in its table of modalities. Fusion
  belongs to increment 6 and is not built, so both now say that it follows in increment 6. Its list of folders named
  only the fingerprint engines under `engines/`; it now names the face and voice engines too (H48, H54).
- `client/package.json` described "The Hebrew desktop client"; the client is in English or Hebrew (H31).
- Section 3 of the specification said in the present tense that the client starts and stops the server. H26 left that
  to a later step, and the server is still started on its own; the section now says so.
- Section 9 of the specification named "the Hebrew client shell" in increment 1; it now names both languages (H31).

The README's screenshots are still the design prototypes of October, among them one that shows Pore CNN under its
earlier name beside a fusion card; screenshots of the real client replace them when the final design is built (H35).
No code changed.

## 2026-11-14: a fingerprint enrolment ends with its page

Approved on 2026-11-14, from a reading of the code before increment 6; no decision changed (H33, H35, H41).

- Leaving the fingerprint screen already cancelled an enrolment, but reloading the page, or the page losing its
  process, did not. The client's main process kept the enrolment's request open, so the scanner went on waiting, up
  to 60 seconds for each placement, for an enrolment that no screen showed; a finger placed meanwhile still counted
  toward it, and every new capture was refused as busy until it ended. The main process now cancels an enrolment
  when its page reloads, loses its process or is closed, as H35 and H41 made it do for verification and
  identification, and the server stops the scanner as when the user cancels.
- The three streamed captures, enrolment, verification and identification, now share one implementation of that
  rule in the main process.

All 194 client tests passed, 15 of them new: each of the three captures is cancelled when its own page is closed,
starts loading again or loses its process, and not when another page does; its events reach only its page; and only
the window's top frame can start or cancel it. Against the previous main process the three enrolment cases failed and
the other twelve passed. Type checks and the build passed. The built client passed 68 offscreen checks with the real
NFIQ 2 and OpenCV SIFT engines and stored placements through a stand-in scanner: after a reload during an enrolment
that waited for a finger, the server closed the stand-in scanner 15 to 17 ms later in three runs, and an enrolment
started right after the reload completed. The server is unchanged. It passed a manual check on the HiScan PRO on
2026-11-14.

## 2026-11-14: corrections of the server's fingerprint code

Approved on 2026-11-14, from a reading of the code before increment 6; no decision changed (H10, H33, H35, H41).

- The enrolment's referee read OpenCV SIFT's score straight from the engine's reply, while verification and
  identification read it through one check (H10, H35). So a defined comparison failure reached the screen without a
  score, which it showed as zero, and a reply with an invalid score counted as a non-match while the enrolment went
  on. The referee now uses the same check: a defined failure scores zero, and an invalid reply ends the enrolment as
  the engine's failure, with nothing saved.
- Two names that other modules used from inside the fingerprint module are now public: the scanner's lock, which
  lets enrolment, verification and identification take the scanner one at a time, and the helper that writes data as
  Base64 text. The number of candidates a 1:N answer shows is defined once for fingerprints, faces and voices (H41,
  H50, H56), and the methods whose templates an enrolment makes besides OpenCV SIFT's (H38, H39) no longer carry a
  name from before increment 3.
- The server's own messages, which Python printed without their time, level or source and below WARNING not at all,
  now carry all three on standard error, from INFO up; uvicorn's own lines are unchanged.

All 344 server tests passed, three of them new, including the four local checks with stored captures and the real
engines. Against the previous code the two new tests of the referee failed: the failed pair had no score, and the
invalid reply let the enrolment go on until the stand-in scanner had no placement left. The client and the engines
are unchanged. It passed a manual check on the HiScan PRO on 2026-11-14.

## 2026-11-14: a message instead of an empty window

Approved on 2026-11-14, from a reading of the code before increment 6; no decision changed (H26, H31).

- A screen of the client that failed while it was drawn left the window empty until the page was reloaded. The
  client now shows a short message instead, in the screen's language (H31), with a way back to the main screen:
  inside the frame, which keeps its bar, and on the screens before sign-in. Any move to a screen, even the same one,
  shows it again, and React still reports the error to the client's console.

All 198 client tests passed, four of them new: a screen made to fail shows the message inside the frame, with its
bar, and before sign-in, in English and in Hebrew, and comes back after a move to it; without the change all four
failed, the window left empty. Type checks and the build passed, and the built client passed the offscreen checks
unchanged: 68 with the fingerprint engines and the 1:N gallery, and 78 with the face and voice engines. The server is
unchanged. It passed a manual check in the client on 2026-11-14.

## 2026-11-14: the local API answers only its own host names and bounded bodies

- **H58** Approved on 2026-11-14. Before any route runs, the server refuses a request whose Host header names
  anything but 127.0.0.1 or localhost, with 400 `invalid_host`, and a request body larger than its route takes, with
  413 `body_too_large`: 64 KiB for every route, except the nine face and voice routes that take images or recordings,
  whose limits are exactly what their models already allowed, with 1 KiB for the JSON around each image or recording
  (H48, H51, H54, H57). The body is checked by its declared length and again while it arrives, and is read into
  memory only within the limit; the route then gets exactly the body that was read. Each refusal is logged as a
  warning.

The server listens on 127.0.0.1 only (H11), yet a web page open in any browser on this PC can send it requests.
Through DNS rebinding such a page could reach the routes that need no sign-in (registration, sign-in, password
recovery) under a host name of its own, and any request could make the server read a body of any size before its
route refused it. The client addresses the server as 127.0.0.1 and checks the size of every file it sends, so nothing
changes for it. FastAPI 0.142.2 offers no body limit per route, and Starlette's own limit answers in plain text, so the
server has one small layer of its own (`server/mbs/guard.py`). The tests now address the server as 127.0.0.1, as the
client does.

All 350 server tests passed, six of them new, including the four local checks with stored captures: a request to
another host is refused while this PC's names pass with a port and in any case, a body one byte above its route's
limit is refused while the largest image file still reaches its route, a body without a declared length is counted
as it arrives, and every larger limit names a route of the API. Without the layer, the three of them that send
requests through the API failed. One earlier test now expects the new refusal: a live view frame of 2 MiB, which the
model refused before, is now refused before its route, while a frame a little longer than the model takes is still
refused by the model. The client and the engines are unchanged, and the built client passed its offscreen checks
against the guarded server without a refusal: 68 with the fingerprint engines and 78 with the face and voice engines,
images and recordings from files included. It passed a manual check on 2026-11-14.

## 2026-11-14: the API's routes by area

Approved on 2026-11-14, from a reading of the code before increment 6; no decision changed (H12, H58).

- `server/mbs/api.py` held all 33 routes inside one function of about 300 lines, with their request models and the
  policy, in a file of 532 lines, and increment 6 adds more. The routes now live by area in `server/mbs/routes/` (one's own account, fingerprints,
  faces, voices and the administration), each module with its request models, and read the databases, the keys and
  the services from the application's state. `api.py` only assembles them, with the guard (H58), the answers to
  refused requests and the health route. Who may call a route is still declared on it and checked on every request
  by one policy, the application's own dependency (H12).
- Behaviour is unchanged. A new test pins every route's path, method, name, status, roles and request model, the
  last by a short SHA-256 of its JSON schema; it passed against the previous code and passes now, and it checks that
  the policy is every route's first dependency. FastAPI 0.142.2 keeps the routes of included routers out of the
  application's route list until a request needs them, so the tests that list routes, among them the check that
  every route declares who may call it, now read them through FastAPI's own `iter_route_contexts`.

All 351 server tests passed, one of them new, including the four local checks with stored captures, and the built
client passed its offscreen checks against the new server unchanged: 68 with the fingerprint engines and 78 with the
face and voice engines. The client and the engines are unchanged. It passed a manual check on 2026-11-14.

## 2026-11-14: one implementation of the face's and the voice's flows

Approved on 2026-11-14, from a reading of the code before increment 6; no decision changed (H48 to H57).

- `server/mbs/face.py` and `server/mbs/voice.py` held the same enrolment and its save, deletion, verification and
  identification twice, apart from names, and copies drift apart, as two of the client's voice screens had before the
  corrections of 2026-11-12. The flows now live once in `server/mbs/embeddings.py`, next to the 1:N search they
  already shared (H56), with the modalities' common refusal and engine service. Each modality module describes itself
  in one object (its names, its rules and its own steps, such as how a finding is checked, what of it is sealed and
  what the result screen shows) and keeps what is truly its own: the engine's answers, the checks of an image, a
  recording or a file, and the face's live view. The functions the routes and the tests call keep their names.
- Behaviour is unchanged. The face's and the voice's tests passed without a change, among them the tests that replace
  a modality's extraction or repeated view meanwhile: the shared flows look those steps up in the modality's module
  at each call.

All 351 server tests passed, including the four local checks with stored captures, and the built client passed its
offscreen checks against the new server unchanged: 78 with the face and voice engines, in which a synthetic voice was
enrolled, verified and identified live and from an MP3 file, and deleted, through the real engine, and a synthetic
face enrolment was saved through the face's own save, and 68 with the fingerprint engines. The client and the engines
are unchanged. It passed a manual check on 2026-11-14.

## 2026-11-14: lint and type checks of the Python

Approved on 2026-11-14, from a reading of the code before increment 6; no decision changed (H23).

- The system's Python had neither a linter nor a type checker. The server's environment now has ruff 0.17.3 and mypy
  2.4.1 from conda-forge, each the newest version published at least 14 days earlier (H23): seven packages of
  21,715,031 bytes in all, added to its lock with nothing else changed (ca-certificates and certifi stay at
  2026.10.19).
- ruff checks the system's 88 Python files (the server, the engines and the methods) as `ruff.toml` at the root sets
  it: pycodestyle, Pyflakes, import order, flake8-bugbear and pyupgrade, for Python 3.12, and 3.10 for the Pore SIFT
  engine and its protocol, which run in the research's Pore SIFT environment. Two rules are set aside: line length
  (201 lines are longer than 120 characters, and wrapping them adds nothing a reader needs) and, in the server's tests,
  redefinitions, since the tests share pytest fixtures by importing them and every test that takes one would be
  reported. The seven imported fixtures are named in the configuration.
- mypy checks the server and its tests (71 files) as `server/pyproject.toml` sets it, functions without annotations
  included. The engines and the methods run in other environments (numpy, OpenCV, PyTorch) and are checked by ruff
  only.
- The first runs reported 362 findings of ruff and 225 errors of mypy; none is left. Most were mechanical: import
  order, `datetime.UTC`, four unused imports, and values that the database or the flow guarantees while their types
  allowed None, such as a row that must exist, a template's sealed value, a method's threshold or the image of a
  capture. Such rows are now read with SQLAlchemy's `get_one`, three small helpers state a guarantee once
  (`threshold_of`, `sealed_data`, `acquire_finger`), and the remaining cases are asserted where they hold. The routes
  take the signed-in account through one annotated dependency, as they already took the databases and the keys, and
  every `zip` whose sequences must be equally long now says so.
- Behaviour is unchanged: what the types now exclude could not happen before either, and such a state would now end
  with a clear error instead of a missing attribute. The server's README, which still counted 247 tests, counts 351.

All 351 server tests passed, including the four local checks with stored captures, as did the 39 engine tests and
the research link's 7 tests, and the built client passed its offscreen checks against the new server unchanged: 68
with the fingerprint engines and 78 with the face and voice engines. The server's environment was built again from its
lock in a temporary folder without the network and listed exactly the lock. It passed a manual check on 2026-11-14.

## 2026-11-14: a lint for the client

Approved on 2026-11-14, from a reading of the code before increment 6; no decision changed (H23).

- The client had no linter, while four of its files carried `eslint-disable` comments for one. ESLint itself would
  do, but typescript-eslint, which gives it a TypeScript parser, supports TypeScript only up to 6.0 in its newest
  release (8.72.2), and the client is on TypeScript 7.0.2. The client therefore uses oxlint 1.90.0 (MIT), the newest
  version published at least 14 days earlier (H23). It has no dependencies; its package and its Windows program
  weigh 379,152 and 5,880,580 bytes. The lock gained oxlint and its 19 programs for other platforms, of which npm
  installs only this PC's, and nothing else changed.
- `npm run lint` checks the client's 75 source files as `client/.oxlintrc.json` sets it: every correctness rule of
  oxlint's default plugins and of its React plugin, with React's two hook rules, and warnings fail too. oxlint reads
  the four existing comments under the rule name they already give, so they stay as they are.
- React Compiler's two newer rules, on reading a ref while rendering and on setting state inside an effect, are
  turned off for now. Twelve places in ten files, among them the camera, microphone, fingerprint and sign-in
  screens, use these patterns and work as written; changing them changes when those screens render, so they belong
  to the client's dependency refresh, which checks these screens again.
- The first run reported nine findings of the dependency rule; none is left. Two effects that move the focus to a
  result's heading named three conditions inline in their dependency list and now name them as constants first; the
  sign-in screen's server check is a stable callback, so the effect that runs it once can list it; and the camera's
  cleanup releases the video element it started with, as the rule asks, instead of whatever the ref holds by then.
  The camera's stream is stopped as before.

The 198 client tests, the type checks and the build passed, and the built client passed its offscreen checks: 68 with
the fingerprint engines and 78 with the face and voice engines, among them a camera stopped by cancelling. The server
is unchanged. It passed a manual check on 2026-11-14.

## 2026-11-14: checks on every push

Approved on 2026-11-14, from a reading of the code before increment 6; no decision changed (H23).

- Until now the repository was checked only by runs on this PC, and the README's build badge was a fixed image.
  Every push to `main` and every pull request to it now runs `.github/workflows/checks.yml` on GitHub's Windows
  Server 2025 runners, with read access to the repository only, in three jobs. The client job installs the client
  from its lock with Node 24.18.0, as on this PC, without Electron's own program, which the checks and the build do
  not start, then runs its type checks, its lint, its 198 tests and its build. The server job builds the server's and
  the database's environments from their locks with the runner's Miniconda, then runs ruff, mypy and the 351 server
  tests, of which the four local checks are skipped without the captures. The scanner job builds the capture tool
  from its NuGet lock with the runner's .NET SDK 10 and its .NET Framework 4.8 targeting pack, then runs its 15
  self-tests.
- The engines, the research methods and the local checks stay on this PC: they need the models, the captures and
  the scanner, which never leave it.
- The workflow uses two published actions, each pinned by its commit: actions/checkout 7.0.1 and actions/setup-node
  7.1.0, the newest releases published at least 14 days earlier (H23). The runner's own .NET SDK and Miniconda
  replace the two further actions considered on 2026-11-13.
- conda refuses to create an environment when no one is at the keyboard while Anaconda's default channels are
  configured and their terms are not accepted, even from a lock that names only conda-forge. The workflow therefore
  names conda-forge as the only channel, and so do the commands in the READMEs and in the environment files.
- The README shows the workflow's own status in place of the fixed build badge; the increments' progress keeps a
  badge of its own, named so.

Before the first push, the three jobs ran on a clean copy of the repository on this PC, without its local folder,
from environments built again from the locks without the network, and in an elevated process, as on GitHub's
runners: the client's type checks, lint, 198 tests and build passed; ruff and mypy found nothing and 347 server tests
passed with the four local checks skipped; the scanner tool built and its 15 self-tests passed.

The first run on GitHub (run 43611040900) passed the client's and the scanner's jobs, and the server's job found two
things that this PC had not shown:

- PostgreSQL's initdb could not read its password file. On the runner the folders Python makes private (mode 0o700,
  as pytest's and tempfile's are) belonged to the Administrators group alone, which initdb gives up when it starts.
  The tests now grant the current user those folders as well, when they run elevated on Windows
  (`server/tests/conftest.py`); the server itself is unchanged in this.
- The key file's folder kept permissions for SYSTEM, the Administrators group and the owner beside the user's,
  because `keys.restrict` removed only inherited permissions, while that folder had its own: those of a private
  folder. It now removes every earlier permission, inherited or the path's own, before it grants the user full
  control, so the key file and its folder are the user's alone whatever they started with (H14). A folder made
  private beforehand now ends with the user's permission alone, as a new folder already did; the key file on this
  PC, made by `setup` on 2026-10-21, is not touched.

The second run on GitHub (run 43612459808, about 17 minutes) passed all three jobs: the client's lint, 198 tests and
build with Node 24.18.0; ruff, mypy and 347 server tests, with the four local checks skipped; and the scanner tool
with the runner's .NET SDK 10.0.403 and its 15 self-tests. It passed a manual check on 2026-11-14.

## 2026-11-14: the offscreen check in the repository

Approved on 2026-11-14, from a reading of the code before increment 6, with a fourth job of the checks on GitHub; no
decision changed (H23, H26).

- The end-to-end check of the built client, which has followed every increment since H26, lived only on this PC
  (`local/tools/client-check`), so no one else could run it, and it named one session of captures in its code. It is
  now in `tools/client-check/`, with synthetic data only: made-up accounts, Chromium's own synthetic camera (H48) and
  a synthetic voice that `voice_files.py` computes, as the microphone's WAV, as the same sound in an MP3 file at
  44.1 kHz in two channels, and at 8 kHz, which the server refuses (H54, H57). The microphone's WAV is, byte for
  byte, the one the check used before.
- Fingerprint captures are a person's, so none is in the repository: `--captures` names a git-ignored folder of
  ScannerCapture's captures, and the check picks its files by finger position and placement, as ScannerCapture names
  them (H9), instead of by the name of a session.
- One command, `python tools/client-check/run.py NAME`, starts the throwaway server, runs the check in Electron and
  stops the server; its options add the engines. It replaces this PC's own scripts and launcher, which held a
  Windows user's identifier. Everything it writes stays in the git-ignored `local/client-check/`.
- The workflow's fourth job, Offscreen, runs the check without engines on GitHub's runners with every push:
  registration, sign-in, password recovery, settings, both languages and themes, and the administration.
- The server writes initdb's password file into a private temporary folder, which initdb could not read on an
  elevated machine, as the server's tests showed on GitHub. `postgres.initialize`, which `setup` and the throwaway
  server share, now grants the current user that folder as well.

From its new place the check passed 37 of 37 without engines, 68 of 68 with the fingerprint engines and the stored
captures of the second set, and 78 of 78 with the face and voice engines. All 351 server tests passed with the
change to `postgres.initialize`, including the four local checks with stored captures.

The first run of the four jobs on GitHub (run 43638940686) passed the client's, the server's and the scanner's jobs,
while the offscreen one found no Electron program: since Electron 44 its package downloads the program, checked
against its checksums, the first time it is needed rather than when npm installs the package, and `run.py` looked
for the file directly. `run.py` now asks the package for its program, which downloads it on a new machine.

The second run (43640816943) found the program, but the check's log, which holds Hebrew, could not be printed in the
runner's console; `run.py` now prints it in UTF-8. The third run (43642828473) passed all four jobs: the offscreen
check passed 37 of 37 in about two minutes, while the server's job took about 17. A push or pull request that changes
only documentation, `docs/` or Markdown files, no longer starts the checks: they would find what they found before.
Approved on 2026-11-14.

## 2026-11-15: Electron 45

Approved on 2026-11-15 as the first part of the client's dependency refresh, which was set on 2026-11-13 to come before
the design work; no decision changed (H23, H26).

- The client moves from Electron 44.5.1 to 45.2.1, the newest release published at least 14 days earlier (H23). It
  brings Chromium 156.0.8078.48 in place of 152, with Node 24.22.0 and V8 15.6 in the main process. The package
  weighs 210,128 bytes; the program it downloads from Electron's releases the first time it is needed, checked
  against the checksums the package carries, weighs 158,187,314. Nothing else in the lock changed.
- Electron 45's breaking changes were read against the client. Sandboxed preload scripts lose the `events`, `timers`
  and `url` modules and the `Buffer`, `setImmediate` and `clearImmediate` globals, and a request to capture the
  screen now reaches the permission handler as `display-capture`. The client's preload uses only `contextBridge` and
  `ipcRenderer`, and the window grants the camera or the microphone alone (H48, H54), so no code changed. The other
  changes concern workers, extensions, content tracing, files inside ASAR archives, `window.open` and `safeStorage`,
  which the client does not use.

The type checks, the lint, the 198 client tests and the build passed, and the built client passed its offscreen checks
in Electron 45.2.1: 68 of 68 with the fingerprint engines and the stored captures of the second set, 1:N with a second
account among them, and 78 of 78 with the face and voice engines.

## 2026-11-15: Vite 8 and the client's tools

Approved on 2026-11-15 as the second part of the client's dependency refresh; no decision changed (H23, H26).

- The client is built with Vite 8.3.5 in place of 7.3.6, electron-vite 6.0.0 and React's plugin 6.1.2, and tested with
  Vitest 5.0.5 and jsdom 30.1.3; the types of Node are 24.19.2. Each is the newest version published at least 14 days
  earlier, and npm resolved the packages they bring with the same date (H23).
- Vite 8 bundles with Rolldown and transforms with Oxc instead of esbuild and Rollup, and React's plugin no longer
  needs Babel, so the lock lost 90 entries (two versions of esbuild and Rollup, with their programs for every
  platform, Babel's two React plugins and React Refresh's package) and gained 30 (Rolldown and Lightning CSS with
  their programs). This PC downloaded 23 packages, 16,120,271 bytes, the largest Rolldown's and Lightning CSS's
  programs for Windows, 8,914,933 and 3,706,526 bytes.
- Vite 8 renames `build.rollupOptions` to `build.rolldownOptions`, and the two in `electron.vite.config.ts` now carry
  the new name. Nothing else changed: React's plugin takes no options here, the recorder's worklet is still imported
  as a file of its own (`?url&no-inline`, H54), and the offscreen check's development server finds both packages as
  before.
- The build gives the same files: the main process's three entries, the preload as CommonJS that loads only
  `electron`, and the page's script, with its style sheet and the worklet byte for byte the same as Vite 7 made them.

The type checks, the lint, the 198 client tests and the build passed, and the built client passed its offscreen checks:
68 of 68 with the fingerprint engines and the stored captures of the second set, and 78 of 78 with the face and voice
engines. The development server's page, as `npm run dev` serves it with React's refresh under the page's Content
Security Policy, passed the 37 checks that need no engine.

## 2026-11-15: React 19.3.1 and React's two remaining lint rules

Approved on 2026-11-15 as the third part of the client's dependency refresh; no decision changed (H23, H26).

- React and React DOM move from 19.3.0 to 19.3.1, whose one change is in Server Components, which the client does not
  use, and React Router from 8.4.0 to 8.5.1, which fixes data routers and deprecates its own view transition options
  in favour of React's; the client uses neither. Each is the newest version published at least 14 days earlier (H23);
  together they weigh 2,094,468 bytes.
- The two rules of React's compiler that the client's lint left off on 2026-11-14 are on: no ref is read or written
  while a screen renders, and no state is set synchronously inside an effect. Their twelve places in ten files now
  follow the patterns React documents, and the screens do what they did:
  - The camera's and the microphone's views and the two drop zones for files kept their latest handlers in refs
    written while rendering; they now call them through `useEffectEvent`, React's way for an effect to reach the
    latest handler. The session keeps the signed-in account for its requests in a ref updated once each change is
    committed.
  - The camera's and the microphone's views reset their state at the start of the effect that opens the device, while
    each view is already built afresh for another device, by its key. The resets are gone, and the microphone view's
    key now names the recording rate too, so that a new rate also starts it afresh, as before.
  - A link that opened the client went through state for an effect to act on; it is now acted on when it arrives. The
    sign-in screen's first server check, the administration's two lists and the fingerprint methods are asked for
    without setting state before the answer; the buttons that check or ask again still show it at once. The template
    screen lets go of its chosen point when another placement's tab is chosen, instead of in an effect.
- A client test now chooses a point on the template screen and checks that another placement's tab lets go of it while
  its own tab keeps it; it fails when the tab does not let go.

The type checks, the lint with its 128 rules, the 198 client tests and the build passed, and the built client passed
its offscreen checks: 68 of 68 with the fingerprint engines and the stored captures of the second set, and 78 of 78
with the face and voice engines.

The first run on GitHub with Vite 8 (run 43692782610) passed the client's and the scanner's jobs, while the offscreen
check passed 36 of its 37 checks: on the runner's slower machine it counted the home screen's modalities before the
home screen's own request to the server had answered, as the greeting comes first. The check now waits up to ten seconds
for the modalities, as it already waited for the greeting; the client is unchanged, and the check passed 37 of 37 on
this PC with the change.

## 2026-11-15: the client's last JavaScript files become TypeScript

Approved on 2026-11-15; no decision changed (H23, H26, H54).

- Three files were still JavaScript, outside the type checks, and two of them outside the lint: the recorder's worklet
  in the client (H54), and the offscreen check with its development server in `tools/client-check/`. All three are
  TypeScript now, so every file of the client and of its check passes the same strict type check and the same lint.
- The worklet, `recorder-worklet.ts`, declares the two names of an audio worklet's own scope that it uses, since
  TypeScript's libraries describe the page's side only. The page imports it as a worker's address (`?worker&url`), so
  Vite compiles it to a file of its own, as the page's Content Security Policy needs (H26). The built file does what
  the JavaScript did.
- The check and its development server, `check.mts` and `dev_server.mts`, run as they are: Electron 45 and Node.js 24
  remove the types when they load a file, so nothing is compiled first. The client's `npm run typecheck` checks their
  types through `tools/client-check/tsconfig.json`, with the client's own TypeScript and packages. The check takes the
  types of the client's bridge and window from their sources, so a change there that the check does not follow now
  fails the type check. `npm run lint` lints both files with the client's rules, 77 files in all.
- No package was added.

The type checks, the lint, the 198 client tests and the build passed. The offscreen check, run from `check.mts`,
passed 37 of 37 without engines, 68 of 68 with the fingerprint engines and the stored captures of the second set, and
78 of 78 with the face and voice engines, where the voice is recorded through the worklet. The development server's
page, served by `dev_server.mts`, passed the same 78.

## 2026-11-15: the design direction and its libraries

- **H22** Approved on 2026-11-15. The client gets one design direction, "the sample in the middle". The interface is
  a quiet light table, and the biometric sample is the one thing that stands out on it: in every flow one stage holds
  the sample through all the steps, and the steps change the sample (image, template, comparison, result) instead of
  changing the page. Only the system's own data moves: the points and pores a method found, the matched pairs, the
  score against its threshold, the ranking of a gallery. Other users stay anonymous in motion too, as plates without
  an image or a name (H18).
- Colours, each in the light theme and in the dark one, which is its negative, with ink and paper exchanged (H24):

  | Role | Light | Dark |
  | --- | --- | --- |
  | Canvas | `#F4F6FA` | `#111337` |
  | Surface: the stage, cards | `#FFFFFF` | `#1A1D50` |
  | Ink: text, ridges, the main button | `#171A4A` | `#F4F6FA` |
  | Second ink: supporting text | `#555A86` | `#A7AED6` |
  | Mist: rails, dividers, anonymous users | `#D5DBE8` | `#2C3070` |
  | Mark: what a method found | `#0C97A6`, as text `#086C77` | `#45D2DE` |
  | Sensor: a device capturing now | `#D92F25` | `#FF6253` |

  The sensor red has one meaning: a device is capturing the user now. The scanner's own light is red (H37), and the
  camera and the microphone are marked the same way. It is never an error colour. A non-match is a result, not a
  failure: it is said in plain ink, in words and by the score's place against the threshold. Contrast ratios (WCAG):
  text 15.1 in the light theme and 16.6 in the dark one, supporting text 6.1 and 8.3, text in the mark colour 5.7
  and 9.8.
- Type: IBM Plex Sans for Latin and IBM Plex Sans Hebrew for Hebrew (H31), one family designed for both scripts,
  under the SIL Open Font License 1.1. Display headings are Light at 56 to 72 pixels, text is Regular at 16, emphasis
  and buttons are SemiBold, and numbers use tabular figures. Six font files (Light, Regular and SemiBold of each) are
  copied into the client from version 1.1.0 of the packages `@ibm/plex-sans` and `@ibm/plex-sans-hebrew`
  (2024-11-11), with the licence text. The packages themselves are not installed, because both run a telemetry tool
  when they are installed. The page's Content Security Policy allows only the client's own files, so the fonts ship
  inside the client (H26).
- Layout: in a flow, a column of text beside the stage; in a result, the stage takes nearly the full width and the
  text becomes one heading with the score. The daily screens (sign-in, registration, settings, administration) are
  one quiet column without a stage.
- Motion has two paces. The daily screens stay under 300 ms and never stagger. The few showcase moments (the scan,
  the image turning into a relief with its points, the threads between matched pairs in 1:1, the pass over the
  gallery in 1:N, the sample changing between modalities) last about one second, play once, and follow these rules:
  the verdict is shown the moment the count decides it, not when the motion ends; one thing leads at a time; a press
  plays out at once whatever is left; with reduced motion the result appears with a fade and nothing travels;
  three-dimensional drawing lives on the stage only, and without WebGL 2 the same data is drawn flat. No
  three-dimensional model of a face is drawn: the system has no depth data, so it would be invented.
- Libraries (H23): `three` 0.187.0 (2026-10-30, MIT, no dependencies, no install script) draws the stage and is the
  one package the running client gains. `@types/three` 0.187.0 gives its types during development and brings six
  packages of types and their helpers. The lock gained eight entries, 7,812,283 bytes of packages, none with an
  install script. No animation library is added: the client's React 19.3.1 has view transitions, and with CSS
  transitions they cover what enters, leaves and stays between steps. The library for the reports' charts is decided
  with the reports.

The direction replaces the three prototype directions of October 2026, from which none was chosen before the design
was postponed to the end of the functional build (H35). It was tried first as a prototype of one screen outside the
repository, the result of a fingerprint 1:1 verification on synthetic prints, whose motion was reviewed, corrected
and approved on 2026-11-15. The client's screens are rebuilt in this direction one flow at a time, starting with that
screen. Until then the client keeps its neutral look (H26), and the README keeps its earlier screenshots until
screenshots of the real client replace them.

After the installation the type checks, the lint, the 198 client tests and the build passed. The built page is
unchanged, since no screen uses the library yet.

## 2026-11-15: the fingerprint 1:1 result on its stage

Approved on 2026-11-15 as the first screen built in the design direction (H22); it updates one sentence of that
decision.

- H22 said the client keeps its neutral look until each flow is rebuilt. The base colours and the typeface now apply
  to every screen at once: the canvas, the surface, ink, second ink and mist in both themes, and IBM Plex Sans with
  IBM Plex Sans Hebrew, whose six font files and licence text are in `client/src/renderer/src/fonts/`. The buttons
  and the layout of the other screens stay as they were until their flows are rebuilt.
- The result of a fingerprint 1:1 verification is shown on a stage drawn with `three`. The new capture lies on the
  left and the highest-scoring stored capture on the right, as in the earlier drawing (H43), each as a relief made
  from its own image: the area the finger darkens rises as a dome, and the ridges are shaded from the image's own
  grey levels. A thread joins each pair the method counted, for all three methods (H43, H44). Nothing drawn is
  invented: the two images and the counted pairs are the comparison's own data.
- The moment follows H22's rules. The captures tilt and rise in 600 ms, the threads start when that is nearly done
  and sweep across the new capture, each counted when it lands, and the verdict's words enter the moment the count
  passes the threshold; for a non-match they enter when the last pair is counted. A press or Escape plays out at
  once whatever is left. With reduced motion the result appears with a fade. A comparison of hundreds of pairs is
  drawn with lighter marks, so the prints stay readable.
- Under the stage a rail shows the count against the threshold, and after the moment the pointer or the arrow keys
  follow one pair, whose places in the two native images are written out. The slider and the "show all" switch of
  the earlier drawing are not on this screen. The three comparisons, the capture's details and the buttons are
  unchanged, and a non-match is said in plain ink, never in red.
- Where the page cannot draw the stage (no WebGL 2), the result is shown as before, with the earlier flat drawing.
  Identification (1:N) keeps that drawing until its own flow is rebuilt.
- The page's script grew from 1.0 MB to 2.2 MB with `three`.

The client has 211 tests (13 new: the moment's times and curves, and the result screen through a stand-in for the
stage, since the test environment draws nothing). The type checks, the lint and the build passed. The offscreen check
passed 37 of 37 without engines and 75 of 75 with the fingerprint engines and the stored captures of the second set,
where the real stage ran in Electron: it played to its end, showed the verdict, counted the deciding score, and
followed pairs by the keys and by the pointer, for a match, a non-match and in Hebrew. The pore methods and the face
and voice flows were not run offscreen for this change. The manual check with the HiScan PRO passed on 2026-11-15.

After the commit, on 2026-11-15, the offscreen check ran what it had left out. With the stored captures of the second
set, Pore SIFT and Pore CNN in 1:1, their stages included, passed 75 of 75, and the three methods in 1:N passed 84 of
84; the face and the voice passed 78 of 78. Three steps of the check itself were corrected first: four of its expected
texts still named Pore CNN by its former name (H46); its wait for the stage took the count of 0 that is shown before
the moment begins for the moment's end, which a Pore SIFT non-match checked at once exposed; and one 1:N step returned
a page element, which Electron cannot pass back to the check.

## 2026-11-15: the result's motion after its review

Approved on 2026-11-15, after a review of the motion of the fingerprint 1:1 result found 13 points; all of them were
corrected. Two of the corrections change what the earlier entry describes, and the rest refine it.

- A result after an earlier one on the same screen ("Verify again") starts from the captures' reliefs: the tilt is
  skipped and only the threads are drawn, so that moment lasts at most 800 ms. The first result on a screen keeps the
  whole moment, which now lasts at most 1.2 s, as H22 sets: the threads start over 420 ms instead of 450 ms.
- The words that explain the verdict enter with it, as one movement: the heading first, the explanation 50 ms later
  and the notes (a provisional threshold, the hint after a non-match) 40 ms after that, all within 300 ms. Before, the
  explanation gave the final score at once, while the count was still climbing and the heading was still hidden.
- The stage enters as one: its first frame and its labels fade in over 160 ms once both captures are decoded, while
  before the captures appeared in one frame after an empty box with its labels. The stage's three shader programs
  compile in 56 ms the first time on this laptop's graphics card, measured in Chromium.
- Each thread's bright head settles as the thread lands, instead of going out in one frame at its end, and the points
  grow on the threads' own ease-out curve.
- Escape or a press anywhere on the page plays out the rest of the moment, also when it comes before the stage is
  drawn. Before, only the stage listened, and the page moves the focus to its title when a result arrives.
- A key that chooses a pair dims the other threads at once; the pointer keeps the gradual dimming.
- The stage writes the count and the rail in the frame that draws their threads, and only the verdict and the end of
  the moment go through React, which before showed the count one frame after its thread.
- A screen reader hears the verdict and its explanation once, from a status line of their own, and not the climbing
  count. Before, the count sat inside the result's status region, which is read in full on every change.
- With reduced motion the result is drawn finished and fades in at once, without the earlier wait of 160 ms, and the
  lines that explain it appear with the verdict by their fade alone.
- In the other fingerprint screens, the template screen's steps enter on the strong ease-out curve and keep their fade
  with reduced motion, and the colour of the kept placements and the 1:N progress cells change on CSS's `ease`, as
  colour changes do; the placements' colour now also changes with reduced motion.
- Checked and left as it was: the stage sets the canvas's size on every frame. On this laptop's graphics card, setting
  the size the canvas already has keeps its image and costs 0.341 ms a frame, against 0.328 ms without it.

The client has 218 tests (7 new); 15 of the result's and the timeline's tests failed against the code before the
corrections. The type checks, the lint and the build passed. The offscreen check gained four checks: the stage fades
in and the explanation enters with the verdict, which alone is read out; Escape on the page ends the moment at once
(213 to 218 ms after it, where the moment takes 800 ms); and with reduced motion the result is drawn finished and its
lines neither rise nor wait, which failed on Pore CNN's note on its provisional threshold before that note's rule was
corrected. It passed 37 of 37 without engines, 79 of 79 with OpenCV SIFT in 1:1 and 1:N, 82 of 82 with Pore SIFT and
Pore CNN in 1:1, 88 of 88 with the three methods in 1:N, and 78 of 78 with the face and the voice. The manual check
with the HiScan PRO passed on 2026-11-15.

## 2026-11-15: the page's direction changes before it is painted

The client set the page's language, direction and title in an effect that runs after the browser has painted, so a
screen could show the words of a new language in the other direction for one frame, for example after a reload of an
account in Hebrew. A client test that reads the direction as soon as the Hebrew words appear failed once on GitHub's
runner for that reason (run 43762378926), and passed here. The three are now set while the page is updated, before it
is painted. The client's 218 tests, the type checks, the lint and the build passed, and the offscreen check passed 37
of 37 without engines and 79 of 79 with the fingerprint engines. Nothing visible changes beyond that one frame, so no
manual check was asked for.

## 2026-11-21: every screen in the design system of H22

Approved on 2026-11-21. Every screen of the client takes one design system, built on H22 and first proposed on
2026-11-17 outside the repository, together with key screens of the fingerprint verification approved as images on
2026-11-21: its tokens, its type scale and eight components. Each screen keeps its layout and its behaviour; the
layouts of the approved key screens are built afterwards, one flow at a time.

- Tokens beside H22's colours: `edge` for a control's boundary (`#7D83AA` light, `#6D74B8` dark, 3:1 or more
  against its ground, where the old line was 1.4:1), `alert` for a problem to act on (`#A0520A` light, `#F2A65A`
  dark), and `ink-hover`, `on-ink` and `wash` for the states of buttons and rows. The blue accent, the error red, the
  success green and the strength meter's orange, yellow and green leave the client. Red is the sensor's alone: a
  device capturing now (H22, H37).
- Type and space: display 60 px for the verdict of a result (48 px below a 1100 px window), headline 36 for a
  screen's title, title 24 for a section, heading 18 for a card, a method or a table, text 16 (it was 15), label 15
  and small 13. A 4 px spacing scale, three radii (6 px, 12 px and a pill), content at most 1120 px wide in 48 px
  margins (24 px below a 900 px window), and controls 44 px high.
- Components:
  - Button: one primary action per screen, in ink; the other actions outlined; going back or cancelling quiet;
    erasing outlined in alert, always after a confirmation (H34).
  - Field: the label above the control, the edge boundary, an ink focus line; the password's strength meter in ink
    bars, with only an invalid password in alert, and its rules marked by a ring or a check.
  - Notice: information, something done, a problem (alert), a device capturing now (the sensor's red dot) and a
    step under way (a turning ring). It replaces the tinted message boxes.
  - Steps: a bar and a word per step, on one line.
  - MethodCard: each fingerprint method with its accuracy and its speed as figures, its threshold and, where it is
    provisional, a tag. The figures came out of their sentences; one note under the cards says what they are.
  - SamplePlate: a capture drawn in ink from its own grey levels, as the 1:1 stage draws it from above, so the dark
    theme shows its negative; a refused capture is faded. The raw grey image is no longer shown.
  - ScoreMeter: a score against its threshold. A count's rail runs to four times the threshold or a little beyond
    the score, a similarity's from 0 to 1. A score at or below its threshold is said in ink; on the 1:1 stage a
    non-match's threads and points are drawn in ink too.
  - DataTable: a surface panel with hairlines between rows, numbers at the end, and the deciding comparison and the
    caller's own row in semibold.
- What stays: the layouts, the flows and the behaviour; the texts, except the method cards and the short threshold
  label of the face's and the voice's rails, in both languages; the 1:1 stage and its motion; the camera view and the
  microphone panel, whose colours alone change (a recording is framed in the sensor's red, a level too loud for the
  recording is alert).
- The offscreen check: `run.py --shots` also takes every screenshot in both themes at 1280 x 820 and at the smallest
  window, 1024 x 680, and lists what runs off the window or is cut. Its fingerprint runs can take synthetic prints
  through the stand-in scanner, so its screenshots show no person's fingerprint.

The client had 229 tests (11 new, for the components). The type checks, the lint and the build passed, and a review
of the changed screens against the Web Interface Guidelines added balanced line breaks to headings and
`touch-action` to buttons. The offscreen check passed 37 of 37 without engines, 79 of 79 with OpenCV SIFT in 1:1 and
1:N, 82 of 82 with Pore SIFT and Pore CNN in 1:1, 88 of 88 with the three methods in 1:N, and 78 of 78 with the face
and the voice, the fingerprint runs on synthetic prints; none of its 976 screenshots, in both themes and both window
sizes, runs off the window or cuts its text.

## 2026-11-22: the design system's motion after its review

Approved on 2026-11-22, after a review of the motion of the design system's styles and components found 12 points;
all of them were corrected.

- A notice that appears busy shows only after 200 ms. The face's and the voice's checks answer in about 60 to 130 ms,
  so their notice came and went within that time and the actions below it jumped. Longer work shows its turning ring
  as before, and a notice that turns busy stays on the screen.
- Nothing chosen or typed from the keyboard animates: the password's strength meter follows the typing at once, a
  field's focus and hover change at once, and a method chosen with the arrow keys changes at once, while a method
  chosen with the pointer keeps its 150 ms.
- A notice that is part of its screen's content (the message to enrol first, the template's lead, an engine that is
  unavailable, a provisional threshold under a result) appears with its screen; only a notice that arrives later
  enters.
- The plate's develop state, which no screen used, is removed. The scan screen will bring the develop of its key
  screen, starting once the print is drawn.
- The pass over a face or voice gallery and the fingerprint 1:N progress fade a layer in, instead of repainting the
  cells' background on every frame.
- The chosen method's dot settles from 90 % of its size instead of growing from nothing, and a control's colour
  changes on CSS's `ease`, as the kept placements' did before.
- A change of theme repaints every colour at once: for its frame nothing eases, so the controls no longer follow the
  page 150 ms late.
- Hover effects need a precise pointer, as the 1:1 stage's do, and with reduced motion the busy ring pulses instead
  of standing still.

The client has 233 tests (4 new). The type checks, the lint and the build passed. The offscreen check passed 37 of 37
without engines, 79 of 79 with OpenCV SIFT in 1:1 and 1:N, 82 of 82 with Pore SIFT and Pore CNN in 1:1, 88 of 88
with the three methods in 1:N, and 78 of 78 with the face and the voice, again with no finding in its 976
screenshots. A first run with OpenCV SIFT stopped at 40 of 41, when "Try again" right after a cancellation was
refused because the scanner was still held, as on 2026-11-15; the run again passed. The manual check in the client,
with the HiScan PRO, the camera and the microphone, in both themes and in Hebrew, passed on 2026-11-22, for this entry
and the one before.

## 2026-11-23: the same capture with another method

Approved on 2026-11-22, after the supervisor asked that a user who tries another method after a fingerprint result
may choose between the same capture and a new scan. Its screens were approved as images on 2026-11-23.

- **H59** After a fingerprint result, of a verification or an identification, "Change method" opens the methods,
  now after every result and not only after a match as H40 had it. When another method is chosen and the result's
  capture was taken at most ten minutes earlier, the user chooses between comparing the same capture again and a new
  scan. A method that already compared that capture starts a new scan, and "Verify again" or "Identify again"
  always scans.
- The capture does not come back from the client: the request names the earlier attempt (`capture_from`), and the
  server opens that attempt's sealed probe. It accepts only the caller's own attempt, in the same mode, for another
  method than that attempt's, at most ten minutes after the capture was taken (an attempt that compared a capture
  again leads to the one that took it), and in 1:1 only one that compared the finger's current enrolment. Otherwise
  it answers `capture_unavailable`, `capture_expired` or `same_method` and saves nothing. A fingerprint still enters
  only from the scanner (D1, H27), and NFIQ 2 is not repeated, since the capture passed it when it was taken.
- The new attempt is stored like any other, with `source = device` and its own sealed copy of the capture, and the
  new column `attempt.capture_attempt_id` names the attempt that took the capture (migration `biometric_0007`,
  `ON DELETE SET NULL`; a check keeps it to fingerprint attempts and never to the row itself). Its time runs from
  the request through the comparison. The answer names the capture (the attempt that took it, when, and whether it
  was compared again), and the result says, for example, "The same capture as at 14:32 (OpenCV SIFT)."
- A comparison of an earlier capture takes the same lock as a scan, so it never shares the engines with one.
- The method choice shows the capture on its plate beside the words that offer it, with when it was taken and the
  last method's verdict and score, and marks the methods that already compared it. While it is compared again, the
  steps start at the comparison and the scanner stays off.

The server has 356 tests (5 new: a verification and a search of the same capture again without the scanner, the
refusals, and an earlier attempt deleted after its capture was compared again). The test that upgrades attempts
saved before H41 now makes them at the current schema and takes them down to `biometric_0003` and up again, since
the current code writes a column the older schemas lack. ruff and mypy passed. The client has 239 tests (6 new),
and the type checks, the lint and the build passed. The offscreen check gained two steps that compare the same
capture again, after a Pore SIFT non-match in 1:1 and after a Pore SIFT search in 1:N, and check that the stand-in
scanner was not used. It passed 37 of 37 without engines and 78 of 78 with the face and the voice, and on the final
build 79 of 79 with OpenCV SIFT in 1:1 and 1:N, 84 of 84 with Pore SIFT and Pore CNN in 1:1 and 90 of 90 with the
three methods in 1:N, with no finding in their screenshots. A first run of the 1:N methods stopped at 58 of 59
because the check's own record of each search did not pass the earlier attempt on. The manual check in the
client with the HiScan PRO passed on 2026-11-23, in 1:1 and in 1:N.

## 2026-11-23: the combined test of every enrolled modality

- **H60** Approved on 2026-11-23, at the supervisor's request of 2026-11-22: one test over every modality the user
  enrolled, in 1:1 and in 1:N, ending in one score out of 100 of how strongly the evidence points to the user.
  Replaces H6's fusion of the three fingerprint methods, which was never built: its weight columns and its
  `fusion` method are removed (migration `biometric_0008`).
  - Each modality compares as it does alone, with its best comparison: OpenCV SIFT for the fingerprint, SFace for
    the face, ECAPA-TDNN for the voice. The pore methods stay out until they are calibrated on the HiScan PRO.
  - Each score becomes evidence, the log10 of its likelihood ratio (how many times more likely the score is for
    the same person than for another; Nandakumar et al., IEEE TPAMI 2008). The fingerprint's curve, ln LR =
    -5.5696 + 2.1718 ln(1 + pairs), was fitted by prior-weighted logistic regression on SD302's plain vs plain
    development pairs (626 same-finger, 61,974 different-person); on the test half none of 64,251
    different-person pairs reaches a ratio of 1,000, and in H10 the highest different-finger pair (17 pairs)
    gives 2. The face's and the voice's curves are provisional until other people's samples exist: ln LR =
    k (s - t), neutral at the model's threshold (0.363, 0.25), with k from the published accuracy under the
    equal-variance normal model (SFace 99.60 % on LFW at 0.363 in OpenCV's tutorial, k = 38.8; ECAPA-TDNN EER
    0.80 % on VoxCeleb1-O on its model card, 0.25 taken as its point, k = 46.4).
  - The best of k comparisons counts its ratio divided by k, so taking the best adds no evidence.
  - Weights 55 (fingerprint), 25 (face) and 20 (voice) share six orders of magnitude: each modality's evidence
    is capped at 0.06 x its weight (x2,000, x32 and x16). A modality earns weight x (1 + evidence / cap) / 2
    points, half of its weight when it says nothing either way; the score is their sum, 50 + 50 x the total
    evidence / 6. A test is accepted above 75, which is a combined ratio above 1,000: when the curves are
    calibrated and the modalities independent, at most one impostor test in 1,000 passes. With the fingerprint
    saying nothing either way, the camera and the microphone together reach at most 72.5, so no test passes
    without the fingerprint's support: a photo and a
    recording of the user with another finger are refused unless that finger gives 29 pairs or more, which none
    of H10's 405 different-finger pairs did (0.28 % of SD302's different-person pairs).
  - A test needs a fingerprint enrolment and at least one more modality, and takes every modality the user
    enrolled; the face and the voice come from the PC's devices only, taken for the test at most 10 minutes
    earlier and checked before the scanner starts. The scan comes last; the test is compared, fused and saved
    in that one request.
  - 1:N searches the active users enrolled in every modality of the test, ranks them by their combined score
    and names only the user's own finger (H18); equal leaders are marked.
  - Each comparison is saved as an attempt of its own, with its sealed sample and its own decision, pointing to
    the combined test with the evidence it gave; the test records its score, threshold, decision, total
    evidence, duration and the policy version it used. A versioned policy table holds the weights, the shared
    evidence, the threshold and each calibration with its origin; changing it from the administration area
    comes with the thresholds' settings (H16). Deleting a compared modality erases the 1:1 tests that used it
    with every comparison (as H35); 1:N tests stay with their links emptied (as H41).
  - Amends H6 (fusion of the fingerprint methods with user weights), H16 (fusion thresholds from H10's saved
    scores) and H18 (fusions in the method choice). The key screens were designed and approved as images before
    any code, the face's and the voice's first designed screens.

Checks: the server's 364 tests with the live captures (8 new in test_fusion.py: the policy's arithmetic, its card,
an accepted test with its sealed comparisons, another finger with the same face and voice refused, a refused face
before the scanner, the modalities and samples a test needs, deletion, and 1:N over the people enrolled in every
modality), ruff and mypy; the client's 247 tests (8 new), type checks, lint and build; the offscreen check
without engines 38 of 38 (the combined test's page in both themes and both window sizes, 84 screenshots
without layout findings), the fingerprint with OpenCV SIFT 80 of 80, and the face and the voice 79 of 79.
The manual check on the HiScan PRO, the camera and the microphone passed on 2026-11-23: a combined 1:1 test, a
placement of the fingertip only, another finger that is not enrolled with the same face and voice, which was refused,
and 1:N.

## 2026-11-24: the attempt history in the administration area

- **H61** Approved on 2026-11-23, its key screens on 2026-11-24: the administration area gets its sections as tabs
  under the bar (accounts, attempt history, audit log), and the attempt history shows administrators every comparison
  by every user, the first step of increment 6's administration area.
  - Newest first, 50 rows at a time with "Show more", read on after the last row by its time and identifier (keyset
    paging), so attempts saved meanwhile shift no page; the rows are grouped by day.
  - Filters: the dates (today, the last 7 or 30 days), a part of the username in any case, the type (fingerprint,
    face, voice or combined), 1:1 or 1:N, the method, the result and the source. They travel in the body of `POST
    /api/admin/attempts/search`, for administrators only: the client's routes carry no query string, and a username in
    an address would be written to the server's access log.
  - A row gives the time, the username (a disabled account marked), the type and mode, the method, the score against
    its own threshold (a provisional threshold marked), the decision, the processing time and the source; in 1:N also
    the gallery searched and whose enrolment led. The leader is never named: the user's own enrolment, another
    registered user's, or one no longer enrolled, as H18 shows other users to a user; a search that found another
    registered user above the threshold is marked, since an administrator must notice it. A capture compared again
    (H59) names when it was taken.
  - A combined test (H60) is one row with its points out of 100, threshold, decision and policy version; it opens to
    its comparisons, each with its own threshold and decision, its evidence (capped evidence marked) and its points of
    the weight, under the verdict and the stacked points. Its comparisons are not listed again on their own.
  - Only outcomes are read: no sample, probe, template or embedding is loaded, and the one sealed value opened is each
    user account's identity link, which turns subject identifiers into usernames. Reading the history is not a change,
    so it is not audited (H12). No table, column or index is added, and nothing was downloaded.
  - The key screens were designed and approved as images before any code (five frames in both languages, both themes
    and both window sizes).

Checks: the server's 382 tests with the live captures (18 new in test_history.py: who may read the history, its rows
newest first with nothing sealed in the answer, every filter, keyset paging with an attempt saved meanwhile, a combined
test with its comparisons and points, the 1:N leader never named, a capture compared again, a disabled account, and
refused filters), ruff and mypy; the client's 250 tests (3 new), type checks, lint and build; the
offscreen check without engines 41 of 41 (the history and the area's tabs in both themes and both window sizes,
92 screenshots without layout findings), the fingerprint with OpenCV SIFT 83 of 83, and the face and the voice 82 of
82. Its first face and voice run found that rows answering the filters before a change stayed on screen until the
new answer came; the list is now marked busy meanwhile, and fades a little when the answer is slow.
The manual check in the client passed on 2026-11-24, on the steps asked for: the server and the client restarted,
the history of the real attempts since H35 with a combined test opened to its comparisons, the filters, Hebrew and
the dark theme, and the accounts and the audit log in their tabs.

## 2026-11-25: the reports in the administration area

- **H62** Approved on 2026-11-25, with its key screens: the administration area gets a fourth section, Reports,
  between the attempt history and the audit log, with one report for each method (OpenCV SIFT, Pore SIFT, Pore CNN,
  SFace, ECAPA-TDNN) and one for the combined test (H60), listed beside the chosen one.
  - The filters are the history's: the dates (today, the last 7 or 30 days, or since the first attempt), 1:1 or 1:N,
    and the source. A report counts exactly the attempts the history lists under the same filters, and "Show in the
    history" opens the history with them.
  - A report gives the current threshold with where it comes from (a provisional one marked); the attempts accepted
    and rejected in 1:1, found and not found in 1:N with whose enrolment led a found search (the user's own, another
    registered user's, marked, or one no longer enrolled; never a name); the processing time's median and, from 10
    attempts on, its 90th percentile, for each mode; every score in bars over the results' rail, aligned so that the
    threshold is an edge between two bars (fingerprint pairs doubling from bar to bar, which is ln(1 + pairs), the
    axis H60 calibrated the fingerprint on; similarities by 0.05; points by 5), so a score equal to the threshold lies
    left of it as its decision does; and the attempts of each day of the PC's clock (of each hour today, of each week
    in a range longer than 62 days). "Above the threshold" is each attempt's decision, not an accuracy: some attempts
    are deliberate tests.
  - The combined test's report adds its policy version, the face's and the voice's provisional scales, and how often
    the test overruled the fingerprint alone: rescued (the fingerprint comparison not above its threshold, the test
    accepted) and stopped (the other way round). The comparisons inside a combined test count there and not in their
    methods' reports, as the history lists them inside their test; in 1:N their score is that of the person the
    combined score ranked first.
  - Attempts decided by an earlier threshold or policy version (possible once thresholds and the policy become
    settings) keep their own decision and colour, and a line says how many.
  - `POST /api/admin/reports`, for administrators only, takes the filters and the PC's time zone in its body; the zone
    is checked against PostgreSQL's own list, so each day starts at the PC's midnight, also when the clock changes.
    All six reports come in one answer, counted in PostgreSQL in one snapshot (the counts, `percentile_cont`, each
    score's bar corrected against the bar's own edges, the days by `AT TIME ZONE`), and only sums leave it: no
    sample, probe, template, embedding or identity link is read, and there is no filter by user. Reading the reports
    is not a change, so it is not audited. No table, column or index is added, and nothing was downloaded.
  - The client draws both charts by hand as SVG, left to right in both languages as charts are; a bar is read out by
    pointing at its column or with the arrow keys, and screen readers get the bars as a list and the busiest day in
    words. The three marks keep Light Table's meanings (mark above the threshold, alert where another registered
    user led, ink not above it); checked with a palette validator, they stay apart for colour-blind readers (at least
    17 in OKLab units) with a contrast of at least 3:1 in both themes.
  - The key screens were designed and approved as images before any code. A first version looked like a generic
    dashboard beside the user screens, so the approved one speaks their language: the head as a result's (a context
    line, the report's name as a light headline, the threshold as the lead, one light figure), the scores on the
    results' rail with its labelled threshold tick, and light figures without frames.
  - The attempt history (H61) opens with the filters a report passes it.

Checks: the server's 404 tests with the live captures (22 new in test_reports.py: who may read the reports; every
number against known values; the bars at their edges, the threshold among them, against their definition for every
edge and the next number above it; the days around midnight and the clock change of 25 October 2026 in Israel, by
day and by the hour; weeks for a long range; the filters; the combined test's comparisons kept out of the methods'
reports, with rescued and stopped; whose enrolment led; an earlier threshold and policy; the same totals as the
history under every filter; no sealed value opened; refused zones and filters), ruff and mypy; the client's 254 tests
(4 new), type checks, lint and build; the offscreen check without engines 45 of 45 (the reports before any attempt, in
both themes and both window sizes, 96 screenshots without layout findings), the face and the voice 88 of 88 (236
screenshots: the voice's report drawn, a bar read out from the keys, and its history opened with its filters), and
the fingerprint with OpenCV SIFT on synthetic prints 89 of 89 (232 screenshots: a report with searches led by
another registered user); each run checks that every report counts exactly the history's total under four sets of
filters.
The manual check in the client passed on 2026-11-25, on the steps asked for: the server and the client restarted,
the reports of the real attempts since H35, each report with a bar read out by the pointer and the arrow keys, the
filters, the history opened from a report with the same total, Hebrew and the dark theme.

## 2026-11-27: the methods' thresholds as administrator settings

- **H63** Approved on 2026-11-25, with its key screens on 2026-11-27: each method's threshold (OpenCV SIFT, Pore SIFT,
  Pore CNN, SFace, ECAPA-TDNN) becomes a setting of the administration area, changed in the method's own report (H62)
  rather than in a fifth section, where its scores stand against it. The combined test's threshold and weights are a
  policy of their own (H60), set by a later decision.
  - The threshold is a handle on its rail, in Light Table 3 (the entry of 2026-11-28): dragged, or moved by the arrow
    keys (Shift, or Page Up and Page Down, move ten steps). Its edit icon, Enter, or letting go of a drag grows it into
    its editor, which opens beside the threshold's line. While the threshold is changed, the report's filters are
    cleared, so the rail counts every attempt, and the filters, the list of reports and the figures under the rail
    wait. In the editor the new value is typed, stepped by its two buttons, or set by dragging anywhere on the chart,
    where a knob carries it and the band between the two thresholds is shaded; where it comes from is one of a few
    answers or the administrator's own words; whether it is provisional is a chip; the preview says how many stored
    decisions would change, with the details behind its info control. A method without attempts has the same handle
    over its empty rail.
  - The scales: whole pairs from 1 to 10,000 for the fingerprint methods; a similarity from 0.001 to 0.999, in
    thousandths, for the face and the voice. Where the new value comes from is required, 1 to 120 characters on one
    line, kept and shown as typed (an answer chosen is kept in its own words); whether it is provisional starts as
    it is.
  - The preview counts the method's stored comparisons of their own that the new value would have decided otherwise,
    in each mode and each direction (accepted or found and no longer above it; rejected or not found and now above
    it), each by its own decision, so an attempt decided by an earlier threshold counts by its own; a comparison inside
    a combined test is left out, as the method's report leaves it out. It follows the knob within 0.15 s, changes
    nothing and is not audited.
  - Saving asks for the administrator's password again, in a step that slides into the same editor, with the change
    in one line (from where to where, or that the value stays) and its origin, marked if provisional. The knob stays
    while the password is asked, and Escape or the close button ends the change at any step. The server refuses the change when another administrator changed the threshold since
    it was read (409 `threshold_changed`), when it changes nothing (400 `nothing_changed`), or when the value or the
    origin is out of bounds; the method's row is locked meanwhile, and the audit entry is committed before the change
    takes effect, so no change is unaudited.
  - New attempts and new enrolments follow the new value; OpenCV SIFT's also decides every fingerprint enrolment, as
    H33's referee. An attempt or an enrolment already running keeps the value it started with, and every stored
    attempt keeps its own threshold and decision. In a combined test each method's own decision follows its threshold
    as the test starts, while its points and the test's decision come from the policy's calibration.
  - The audit log records `change_threshold` with the method as its target and, in a new `detail` column (migration
    `accounts_0004`), the earlier and the new value, whether it is provisional and the origin; its section shows the
    method's name with these details in words ("From 57 to 100 pairs, not provisional. Origin: ...").
  - After a change, the screens name where the threshold comes from, as typed, and the day it was set, in place of
    the texts written for the installed thresholds: the face's and the voice's method cards, the report's details and
    the fingerprint results' provisional notice. The combined test's result names each comparison's own threshold
    instead of 57, 0.363 and 0.25 written in. A toast says the change was saved, and a line under the report counts the
    attempts decided by an earlier threshold (H62), which its details name.
  - Server: `POST /api/admin/thresholds/{code}/preview` and `POST /api/admin/thresholds/{code}`, administrators only
    (`mbs/thresholds.py`); the method routes, the results and the reports carry `threshold_changed_at`, the reports
    also the origin. Client: the handle, the knob and the band on the rail (`admin/ReportCharts.tsx`), the editor and
    its password step (`admin/ThresholdEditor.tsx`), both languages and themes. Nothing was downloaded beyond the
    motion library of the entry of 2026-11-28.
  - Checks: the server's tests (21 new in `test_thresholds.py`: who may preview and change; each scale's bounds; the
    preview's counts by each stored decision, an earlier threshold's and without the combined test's comparisons; the
    password, a threshold changed meanwhile, a change of nothing, the origin's bounds; the audit entry and its details;
    stored attempts unchanged; the new value in the report, the method cards and the next face verification), ruff and
    mypy; the client's 258 tests (4 new: the knob and the field together, the preview, the password, the saved report
    and the audit log's details; a drag of the handle and on the rail, and a change ended by Escape; a threshold that
    another administrator changed first; Hebrew, and the face card naming a changed threshold's origin and day), type
    checks, lint and build.
  The offscreen check has a new step that changes SFace's threshold through the screen: the handle's edit icon, the
  field and the knob's keys, where the value comes from, the preview, the password, the toast, the report's details
  and the audit log's details; then it sets it back, a second entry. It also counts a report's words at rest and
  times the frames while another report is chosen. In Light Table 3: without engines 56 of 56 (108 screenshots in
  both themes and both window sizes, without layout findings), with the face and the voice 100 of 100 (248
  screenshots, without layout findings), and with the fingerprint on synthetic prints 101 of 101 (244 screenshots,
  without layout findings); a report showed at most 58 words at rest, and no frame took over 33 ms while the report
  changed. Before Light Table 3 the same step found two faults, both fixed: the field kept its typed text while the
  knob moved, and an empty report hid the saved line. The server's full run passed 425 tests, none skipped (the local
  checks included).
The manual check in the client passed on 2026-11-29, in Light Table 3 (the entry below).

## 2026-11-28: Light Table 3, calm and motion

Under H22. The threshold editor of H63 worked on 2026-11-27 but did not pass on design: too many words for the window,
an underlined action, and no motion where modern clients move. The design system gained a third version, approved on
2026-11-28 after a live catalog of its parts (local, synthetic data only). It is one language for the user screens and
the administration area; its first part in the client is the administration area's reports with the threshold editor
of H63 (the entry above).
- Words: an area says what it is with an eyebrow, one light headline and at most one line. Explanations, origins,
  notes and timings are behind an info control that opens a glass popover, and no hint stands on the screen. At most
  60 words at rest, at most 15 of them under 14 px; values in tables and charts are not counted.
- Controls: every action is a real control: pills, chips that draw their check, round icon buttons with a tooltip,
  filter pills that open their own menu, and handles on the object they change. Underlined text is never an action.
- Glass only for what floats (menus, popovers, tooltips, the threshold's editor, toasts): a translucent surface with a
  16 px backdrop blur, opening from what it acts on and closing faster than it opened.
- Motion: a press scales to 0.97 in 100 ms; colours change in 150 ms; menus open in 180 ms from 0.96 and close in
  120 ms; words change in place, 120 ms out and 240 ms in with a 4 px blur; a change of section moves the old one
  12 px away in 120 ms and brings the new one 16 px in over 220 ms (React's view transitions); a distribution on the
  same scale reshapes with a 0.35 s spring, and on a new scale its bars sink in 180 ms, the threshold moves in 420 ms
  and the new bars rise in 340 ms outward from it; digits roll with a 0.5 s spring; a toast stays 3.2 s. Springs: a
  selection 0.3 s, a highlight following the pointer 0.18 s, a change of size 0.35 s, a control growing into its
  editor 0.28 s with a small bounce, a handle let go 0.32 s. One thing leads and the rest follow within 40 to 120 ms;
  a keyboard action is instant; every motion can be interrupted. With Windows' animation effects off, only fades of
  150 to 200 ms and colour changes remain. Hebrew mirrors the layout and the directions of motion; numbers, charts and
  samples stay left to right (H43).
- The library: motion 14.14.0 (MIT), with framer-motion 14.14.0, motion-dom 14.14.0, motion-utils 14.7.0 (MIT) and
  tslib 2.9.1 (0BSD), the newest versions published at least 14 days earlier (H23): 3,910,733 bytes of tarballs,
  14.9 MB unpacked, no install script, installed on 2026-11-27 with exact versions and scripts ignored. It gives the
  springs, the exits, the moves between places and the rolling digits; React's own view transitions change the
  sections. A development build runs every animation four times slower with Ctrl+Alt+S.
- In the client: `client/src/renderer/src/motion/` (the tokens and the shared parts); the administration area's tabs
  with their sliding underline and view transition; the sections' heads; the filter pills, which the attempt history
  shares; and the reports, where the list's highlight slides, the report's words change softly, its figures roll and
  its chart reshapes, with the threshold as a handle on the rail. The inner content of the accounts, the attempt
  history and the audit log follows as a step of its own, then the user flows one by one.
- Found while building: motion resets a motion value bound to an element when the element mounts again, which React's
  strict mode does in development, so the threshold's positions are CSS variables written from motion values; the
  list's highlight hid the words of the rows it passed, until they stood above it; the editor's glass let the chart's
  colours through its chips, until it was made more opaque.
- Checks: the client's 258 tests, type checks, lint and build; the offscreen check, which now also counts a report's
  words at rest and times the frames while another report is chosen, in both themes and both window sizes.
The manual check in the client passed on 2026-11-29, with its look and motion seen live on 2026-11-28 (the
reports, the threshold's handle and editor, the tabs, the filters, both themes and Hebrew). The rest of the client is
still in the earlier look until its own steps.

## 2026-11-29: the frame and the administration area in Light Table 3

Under H22, the next step of Light Table 3 (the entry of 2026-11-28): the frame of every screen after sign-in, and the
inner content of the administration area's accounts, attempt history and audit log. Approved on 2026-11-29 as
described, with the sign-out in the account's menu rather than in a pill of its own. Every behaviour, rule and answer
of the server stays; only the look, the words and the motion change. The user flows (sign-in and registration, home,
the fingerprint, the face, the voice, the combined test and the settings) keep their content until their own steps;
around them they gain the new bar and the change of screen.
- The bar: the system's name at the start; the places in the middle, as pills on one track (home or the administration
  area, and the settings), whose thumb slides to the screen's own place in a 0.3 s spring (home holds the modality
  screens, as the administration area holds its tabs); and at the end the account's pill, with the name's initial and
  the name, which opens a menu of glass with the name, the role and the sign-out (the arrow keys, Home, End and
  Escape). The bar stays at the top of the page and turns to glass, with its hairline, once the page scrolls under it;
  its ends stand over the page's own column.
- A change of screen is one view transition (React's ViewTransition): the bar stays where it is and above what moves;
  the old screen starts to leave at once, 16 px toward its own side and blurring by 3 px over 160 ms, eased out, and
  the new one arrives 28 px from its side out of a blur of 6 px over 300 ms from 50 ms. It moves forward when it goes
  deeper or later in the bar's order (home, a modality, the settings; the administration area, the settings) and back
  when it returns; two screens at the same depth change in place; in Hebrew every direction mirrors. The four sections
  of the administration area change the same way, in their own order. With Windows' animation effects off, a 160 ms
  fade.
- Signing in and out is one view transition, the gate: the screen before steps back to 97 % of its size and blurs
  away in 200 ms, the next one rises 20 px out of a blur over 420 ms from 80 ms, and the bar comes down into place
  (360 ms from 60 ms) or rises away (180 ms). The account and the screen change together, so no empty screen shows
  between them. The screens before sign-in (sign-in, registration, password recovery and the new password) change as
  the frame's screens do.
- Scrolling, a rule of Light Table 3 since 2026-11-29: a screen scrolls only where it cannot fit. Where it must, its
  bar is thin and transparent; the thumb shows only while the area scrolls and for 0.9 s after, or while the pointer
  is over a list, easing in over 120 ms and out over 360 ms. One effect for every area that scrolls: a list's lower edge
  fades while more waits below it, its header lifts once rows pass under it, and its rows rise 14 px as they come into
  view; the page's own lower edge fades while more waits. CSS scroll timelines draw it; with the animation effects off
  the rows do not rise. The settings and the combined test, which still scroll at the smallest window, are reshaped
  with the user flows.
- A report's "Show in the history" hands over what it counted: its method, its modality and each filter it set fly from
  their places in the report to the history's pills that hold them, in 400 ms; with the animation effects off they
  cross-fade in place.
- The accounts: the head counts the administrators, the users and the disabled accounts, and its numbers roll when one
  changes. A new administrator is made in a popover of glass that grows out of its pill; the same popover then shows
  the one-time password, which only Done puts away, while the new row arrives in its place and the rows under it make
  room. The list has four columns: the account with its email under it, the role, the status and the day it was made.
  Each status is its own control, whose popover says what the change does and asks for the administrator's own
  password, with a refusal (a wrong password, the last active administrator) inside it; the administrator's own
  account has no such control.
- The attempt history: one line per attempt. How large the gallery was, whose enrolment led, a capture compared again
  and a provisional threshold are behind the row's info control; only another registered user found in a search stays
  in words on the line. A combined test opens as its own result reads (H60): its points, the parts filling the rail of
  100 in turn, and a line per modality with its method, its score against its own threshold, its evidence and its
  points; the policy that decided, and why a test without the fingerprint's support failed, are behind its info
  control. Rows that arrive fade in, and the foot's numbers roll.
- The audit log: by day, as the attempt history is; a threshold's change names its method, and what changed is behind
  the row's info control.
- The three lists lie on the page without a frame, a hairline between rows and a header that stays while the list
  scrolls under it. The popovers that change something, and the details of a row, float in the window, so a list that
  scrolls never clips them. A list's loading line shows only after 200 ms, and a problem arrives as a notice that makes
  room for itself.
- In the client: `App.tsx` (the gate, the screens before sign-in, and the page's lower edge as a layer of its own, so
  a change of screen moves under it), `session.tsx` (signing in and out in one transition, and the language's
  direction on the app's own container), `Layout.tsx`, `frame/` (the areas of the screens with the direction of a
  change, the account's menu, and the marker of an area that scrolls), `admin/Accounts.tsx` and `admin/Audit.tsx` (out
  of `pages/Admin.tsx`), `admin/History.tsx`, `admin/FilterPill.tsx` (the shared element), `admin/Reports.tsx`,
  `motion/parts.tsx` (the floating place of a popover, on its trigger's side), the screens' requests as they open (in
  `admin/` and `pages/`), the texts in both languages and the styles. Nothing was downloaded.
- Found while building: the history's provisional tag broke its threshold's cell over two lines, so it joined the
  row's details; a popover anchored at its trigger's end kept the stylesheet's start until both sides were written; an
  email in a Hebrew row took its own left to right alignment until it was isolated inside the row's direction.
- A review of the client on 2026-11-29, before this step was published, found its changes of screen sharp and old
  fashioned (in the administration area, between its sections, and at sign-in and sign-out) and its scroll bars old
  fashioned. Measured frame by frame in Electron 45.2.1, the same in English and in Hebrew: each exit played its
  entry's keyframes backwards, which also reverses their easing, so the old screen stood almost still for about 100 ms
  and vanished in the last 40 ms, and its 12 px read as a cut. The exits now have keyframes of their own, eased out,
  with the longer shift and the blur above, and signing in and out became the gate; the scroll rule above answers the
  scroll bars. The pilot's tabs (the entry of 2026-11-28) had the same exits and changed with them. React renders a
  move back or forward through the window's history at once, without a view transition; the client never moves that
  way.
- The manual check of the corrected client passed in English and found no change of screen animated in Hebrew. In
  Electron 45.2.1 a view transition under a right-to-left root runs, its animations all present, but nothing of it is
  drawn: the window stays empty until it ends and the next screen then appears at once. A root forced right to left
  does the same in English, while the scroll bar and its gutter play no part. The page's root now stays left to right
  and the language's direction is the app's own container's, drawn by React with the words; the motion still takes
  its direction from the root's language, so every direction mirrors as before. The earlier measurements had read the
  animations, not what was drawn; the offscreen check now captures a change of screen mid-way, slowed, in English and in
  Hebrew, and counts what is drawn.
- The manual check of that correction passed in both languages, and showed the screens' data arriving later than
  before, "Loading…" now in sight. React runs a new screen's passive effects only once its view transition has finished,
  and every screen asked for its data in one, so the request left about 0.4 s after the press; while Hebrew drew no
  transition, the window had stayed empty until then and the word never showed. The eleven requests a screen makes
  when it opens (the accounts, the attempt history, the reports, the audit log, the home, the fingerprint's two, the
  face, the voice, the combined test, the sign-in's look at the server and the new password's link) now start in a
  layout effect, as the screen is placed: measured in Electron with answers at once, they left 9 to 25 ms after the
  press and the data showed 23 to 77 ms after it, as without a transition, against 380 to 430 ms before.
- Checks: the client's 265 tests (7 new: the bar's thumb, a direction for every change of screen and the account's menu
  from the keyboard; the screens' areas and directions, three; a new administrator refused, with the reason inside its
  popover; an area marked while it scrolls and for a moment after, and the page's own, two; 8 rewritten for the
  account's menu, the popovers and the rows' details), type checks, lint and build.
The offscreen check follows the new frame: the sign-out through the account's menu, the status's popover with a wrong
password and then the right one, the New administrator popover whose one-time password a press outside cannot lose,
the bar's thumb, the words at rest of the accounts and the history, a row's details floating over the list, the
history's total read from its foot, the audit log's details, and a change of screen to the settings and back with its
direction and its frames. After the review it also reads the keyframes each view transition runs once it is ready:
sign-out and sign-in as one transition each with the bar's own, a screen before sign-in, the settings and back, and a
tab, each leaving at once and arriving from its side, the page's edge a layer of its own; a change of screen captured
mid-way, slowed, in English and in Hebrew, which must have drawn at least 5 % of the window (it drew 12 % in English and
11 to 12 % in Hebrew; nothing in Hebrew before the root stayed left to right); the accounts' rows showing before the
change of screen to them has ended (about 0.39 s before); and the scroll rule on the settings, which scroll in its
window: no thumb at rest, a thin one while the page scrolls, the lower edge fading until the end. Three of its waits raced the view transitions, which keep the screen before for a frame or two after a
press: two waited for words that the screen before also held, so the check now waits for the home and the settings
themselves; one waited a fixed 600 ms for a one-time password's account to come back from the administration area
asked for by address, which now takes two transitions, the second waiting for the first, so the check waits for the
replacement screen. Without engines 74 of 74 (112 screenshots in both themes and both window sizes, without layout
findings), with the face and the voice 119 of 119 (252 screenshots, without layout findings), and with the fingerprint
on synthetic prints 120 of 120 (248 screenshots, without layout findings); the accounts showed 23 words at rest, the
history at most 40 and a report at most 56, and no frame took over 34 ms while the screen changed.
The manual check in the client passed on 2026-11-29 in both languages, after the two corrections above: the changes
of screen and of section, sign-in and sign-out, the scroll rule, and the screens' data arriving at once again.
The first run of the checks on GitHub after this entry (6dc5492, on 2026-11-30) failed only its Offscreen job, 68 of
74: the hosted runner's Windows asks for reduced motion, so there every view transition ran as its 160 ms fade, which
the six checks that read the transitions' keyframes refused (sign-out, sign-in, a screen before sign-in, the settings
and back, a tab). Run here under Chromium's emulation of reduced motion, the check failed in the same six places. The
check now sets the preference itself through that emulation once its page has loaded, with no preference, which lasts
through the page's reloads, so it looks at the full motion on any machine; the step that looks at the result's reduced
motion sets it and sets it back as before. Without engines 74 of 74, with the face and the voice 119 of 119, and with
the fingerprint on synthetic prints 120 of 120.

## 2026-11-30: the home and the fingers' screen in Light Table 3

Under H22, the first of the user flows in Light Table 3, approved on 2026-11-30 as described, with the order of the six
flows: the home and the fingers' screen; the fingerprint's verification and identification; its enrolment and its
template; the face and the voice; the combined test; the settings and the screens before sign-in.

- The home: an eyebrow, the greeting as the headline and one line, with the modalities' explanation behind an info
  control; a tile for each modality and one for the combined test, each one link with its plate and its state. The
  fingerprint's plate shows the account's enrolled fingers on two small hands; the face's and the voice's show rings of
  128 and 192 strokes drawn from a formula, as many as their templates' values; the combined test's shows three arcs,
  inked for the modalities enrolled. Once after each sign-in the fingertips light and the rings draw themselves (480 ms,
  from 250 ms); with reduced motion they are simply there. About 28 words at rest, against about 63.
- The fingers' screen: a column (back to the home, the eyebrow, the chosen finger as the headline or "Choose a finger",
  its state, its actions as pills, and identification apart) beside a stage of the two hands, which lie as on the
  scanner, the left hand on the left in both languages. An enrolled fingertip carries the mark's dot and one not enrolled
  a dashed ring; the chosen one wears an ink ring that slides to the next chosen finger (a 0.3 s spring, at once from the
  keyboard), while the headline and its line change in place and the pills that change leave and arrive. The fingers are
  one tab stop, and the arrows move the choice in the order the fingers lie. A finger not enrolled offers its enrolment
  only (approved on 2026-11-30): the specification's verification picks one of the enrolled fingers, and the message of
  H15 stays for the server's answer that a finger is not enrolled and for identification without an enrolled finger. The
  deletion of H34 opens from a trash icon as a glass popover, focused on Cancel, and a toast says when it is done. What
  only explains (what one enrolment serves, what identification searches) is behind info controls. About 34 to 38 words
  at rest, against about 110.
- The motion: the two small hands fly from the home's tile to the stage's plates as shared elements (400 ms) and back;
  every change between the fingerprint screen's views (the method's choice, the scan, the enrolment, the template,
  identification) is a view transition, forward when it goes deeper and back when it returns. With reduced motion the
  hands stay in place and every change fades in 160 ms. Those views keep their look until their own flows.
- Found on the way: the fingertips' class was at first the tooltips' own, whose pointer events are off, so no fingertip
  could be pressed; the home drew "Loading..." in its first frame, so the hands had nowhere to land on the way back, and
  the screens now keep the last answer about the account's modalities and draw it at once while they ask again; a ratio
  in a pill was split by the pill's gap, so "(1:N)" read wrongly in Hebrew.
- Checks: the client's 269 tests (4 new: the home's tiles, the chosen finger and the keyboard, a change of view with its
  direction, and enrolment again after an enrolment went away; the tests that named the old cards, buttons and headings
  name the new ones), type checks, lint and build. On the pilot harness, headless, 32 pages (the home, and the fingers'
  screen with and without a chosen finger, in both window sizes, themes and languages) without overflow, scrolling, cut
  text or console errors. In Electron, in both languages, the hands flew both ways and were drawn mid-way, the ring was
  in flight 60 ms after a real press, and with reduced motion the hands stayed while every change faded in 160 ms.
The offscreen check follows the new screens: the home's tiles in place of its cards, the hands' groups and fingertips,
the pills' new names, and the deletion through its popover. It also checks the words at rest of the home and of the
fingers' screen (34 each, 1 of them small), that the hands fly to the stage and back as shared elements, and that a
finger not enrolled offers its enrolment only. One of its waits raced the view transition into the method's view,
which keeps the fingers on screen a frame or two after the press, so it now waits for that view. Without engines 79
of 79 (116 screenshots in both themes and both window sizes, without layout findings), with the face and the voice
124 of 124 (256 screenshots, without layout findings), and with the fingerprint on synthetic prints 125 of 125 (252
screenshots, without layout findings).
The manual check in the client passed on 2026-11-30: the home's tiles and their moment after sign-in, the hands flying
to the fingers' screen and back, the ring between fingers, the keyboard, the views of the fingerprint's screen coming in
from their side and going back, the info controls and the deletion's popover, in both languages and themes.

## 2026-11-30: the fingerprint's verification and identification in Light Table 3

Under H22, the second of the user flows (the entry above), approved on 2026-11-30 as described: verification first, then,
at his request, identification with it. Every behaviour, rule and answer of the server stays; only the look, the words and
the motion change.

- The method's choice, for verification and identification alike: a column (back to the fingers, the eyebrow, for
  verification the finger as the headline, which flies there from the fingers' headline as a shared element, and one line
  with the comparison's explanation behind an info control) beside the methods as cards on the stage. Each card holds its
  name, its threshold with the provisional tag and the two figures people choose by; how the method works, its QxJ figure
  and, for identification, the cost of each stored template are behind the card's info control, and where the figures come
  from behind one under the cards. An ink frame slides to the chosen card (a 0.3 s spring; from the keyboard at once).
  After a result, the capture waits in the column on its own plate (H59). About 41 words at rest, against about 150.
- The scan: a column (the eyebrow with the method, the steps, a headline that changes with the server's events, a line,
  NFIQ 2's score rolling to its value with its minimum, and Cancel) beside the scanner's glass. Its rim is the sensor's red
  while the scanner waits for the finger or for its lift; the capture develops on it in 480 ms; a refused one stays faded
  with its reason in the column; the capture's checks are behind its info control; dots count the three comparisons.
  About 18 words at rest.
- The 1:1 result: the capture flies from the glass to the result's stage (420 ms) and lands flat beside the stored one,
  where the stage's first frame draws them; only then does the stage tilt both into reliefs and draw the pairs, as before.
  The verdict and the count stand over the stage, and the rail carries the threshold with its provisional tag. The
  decision's sentence, the three comparisons, the time, the threshold's origin and the capture's checks are behind an info
  control; the saving is a toast; after a non-match the hint stays as one line. About 36 words at rest.
- Identification: the run starts as its screen opens. While the gallery is searched, the glass moves aside and a small
  anonymous plate per enrolment, at most 30, lights as the search reaches it, by the server's own progress (H18). The
  result names the verdict and who leads (the caller, another registered user, or a tie), puts the leader's score on the
  rail, lists the five leading candidates, and draws the caller's own print on the stage when it is among them (H45), the
  capture flying to it; otherwise it shows the searched gallery with a line that none of the caller's prints is among
  them. The gallery, the privacy line, the time and the threshold's origin are behind an info control. About 46 words at
  rest.
- The same capture compared again (H59): the card's plate flies to the scanner's glass and on to the result. It does not
  fly back from the result to the card, since the result draws its capture as a relief by then.
- Every change between the method's choice, the scan and the result, again and back, moves as a change of screen does;
  with reduced motion every flight is a 160 ms fade.
- In the client: `fingerprint/flow.ts` (the change of view, the shared capture, the end of a view transition),
  `Methods.tsx` and `Scan.tsx` (new), `MethodChoices.tsx`, `MatchResult.tsx` (the stage's view, with the flat plates under
  its canvas), `Verification.tsx`, `Identification.tsx`, `capture.tsx`, `relief.ts`, `ui/Plate.tsx` (drawn as it is
  placed, from the decoded capture), `pages/Fingerprint.tsx`, the texts in both languages and the styles. Nothing was
  downloaded.
- Found while building: the landing ended after about 100 ms, because an update during the view transition made React
  run the result's effects early and the stage took over mid flight; the stage now waits for the view transition to end,
  and a plate no longer updates React when it is drawn. A rule of the stage's canvas also hid the flat plates' canvases,
  so the capture landed on nothing until the rule kept to the stage's own canvas. His look at the result found the
  threshold's words and its provisional tag drawn over each other on the rail, because the rule that places the rail's
  ends placed the tag inside them too; only the ends are placed now.
- Checks: the client's 271 tests (2 new: a method's card with its info control and its frame, the glass waiting for the
  finger and a refused capture; the gallery lighting with the search, its progress read out; the verification,
  identification and H59 tests rewritten for the new screens), type checks, lint and build. In Electron, slowed four
  times, in English and in Hebrew, the finger's name flew to the method's headline, the capture flew in the landing of
  1:1, of the same capture and of identification, and every transition ran to its end (1680 ms at four times), the stage
  taking over after the landing; with reduced motion the flights were fades. On the pilot harness at 1024 x 680, every
  screen of the flow fitted without scrolling.
The offscreen check follows the new screens: the method's cards and their frame, the scan's headlines, the result's
details read from behind its info control, the saving's toast, the ranking of identification and its drawing on the
stage (as many threads as the caller's own score), and every changed word in both languages; a control is found by its
words or by its accessible name. It also checks that the finger's name flies to the method's headline and the capture
from the scanner's glass to the result's stage, and the words at rest of the method's choice (45, 7 of them small, with
two methods unavailable) and of every result on the stage (at most 55, 11 of them small). Its first run with the
fingerprint stopped at 60 of 63: an unavailable method said so in a sentence of its own on its card, which made the
method's choice 65 words, 36 of them small, and is now a short tag with the reason behind the card's info control, the
figures' labels at 14 px; the check of reduced motion still looked for a line a match no longer has, and the Hebrew
identification for its former verdict. Without engines 79 of 79 (116 screenshots in both themes and both window sizes,
without layout findings), with the face and the voice 124 of 124 (256 screenshots, without layout findings), and with
the fingerprint on synthetic prints 130 of 130 (252 screenshots, without layout findings).
The manual check in the client with the HiScan PRO passed on 2026-11-30, along the steps given for it: the method's
choice with the finger's name flying to it and the cards' info controls, the scan with the sensor's rim, the capture
developing and flying to the result's stage, the result's details and its toast, the same capture compared again with
Pore CNN beside its provisional tag, a non-match, identification with its gallery, its ranking and the own drawing, a
cancellation and a new try, in both languages and themes.
The CI run of that commit failed one client test of H63, older than this flow: when another administrator has changed a
threshold first, the notice arrives as the threshold editor starts to leave, and the test looked for the editor gone at
that moment, while motion removes it on the next frame; on the hosted runner that frame came after the test looked. The
test now waits for the editor to be removed. The client's 271 tests, type checks and lint pass; nothing visible changes.

## 2026-11-30: the fingerprint's enrolment and its stored template in Light Table 3

Under H22, the third of the user flows, approved on 2026-11-30 as described, with the layer of pores. The enrolment's
rules stay (H15, H33): three placements, OpenCV SIFT as the referee above its current threshold, at most six kept
placements and twelve captures, NFIQ 2 at least 35, a template of every available method, and the sealing. Nothing
stored, compared or decided changes.

- The server's enrolment stream gains three things: `checking` as soon as the finger is captured, as verification has,
  so the glass stops showing the sensor's red once the scanner no longer waits; `matched` with the three placements
  that match each other, as soon as they are found and before the other methods' templates are made; and, with the
  saved enrolment, where Pore SIFT found the pores of each kept capture, as float32 x, y in the capture's pixels. The
  Pore SIFT engine now returns these positions beside its template; a reply whose positions are not whole pairs ends
  the enrolment as the engine's failure, and nothing is saved.
- The enrolment: flow 2's scan, a column (the eyebrow with the finger, the steps placements, match, templates and
  saved, a headline that changes with the server's events, a line, NFIQ 2's score and Cancel) beside the scanner's
  glass, which is the chosen fingertip grown from the fingers' screen (a shared element, 420 ms). Each kept capture
  develops on the glass, rests, then flies to its place in a tray under it (420 ms); OpenCV SIFT's pair scores are
  arcs between the places, each drawn in 300 ms with its score counting up, in the mark's colour above the threshold
  and in ink below it. When no three match, the tray makes room for one more placement, and the one that matched
  none is not kept. The three that match light together, and a dot on each fills as Pore SIFT and Pore CNN make its
  templates; meanwhile the line says the finger can be lifted. About 20 words at rest, against about 90.
- The stored template: the three kept captures fly from the tray to it, the first to the stack and the others to their
  plates. The capture and what the methods made of it, the pores, OpenCV SIFT's points, its table of values and the
  sealed row, are glass sheets over it, which rise from it as the screen opens: the stack tilts in 600 ms, then each
  sheet rises in 450 ms, 60 ms after the one below; a press or Escape ends it within 150 ms. A layer chosen from the
  column's list turns the stack to face the reader with that sheet in front, in 550 ms; on the points, a point chosen
  by the pointer or the arrows opens its 128 values in SIFT's 4 x 4 x 8 layout, with the numbers on request. What
  each layer is, the row's fields, the pair scores, the other methods' and a placement not kept are behind info
  controls. About 35 words at rest, against 110 to 210 on each of the six steps before.
- With reduced motion, every flight is a 160 ms fade and the stack stays flat, its pores and points over the capture.
- In the server: `fingerprint.py` (the two events, `extract_native_with_points`, the pores in the saved answer) and
  `engines/pore_sift.py` (`pore_positions`). In the client: `fingerprint/Enrolment.tsx` and `fingerprint/Template.tsx`
  (new), `fingerprint/checks.tsx` (the capture's checks, moved from `Journey.tsx`, which is removed with its styles and
  texts), `Hands.tsx` (the fingertip shared with the glass), `pages/Fingerprint.tsx`, the bridge's types, the texts in
  both languages and the styles. Nothing was downloaded.
- Found while building: the sheets lifted away and faded caught the clicks meant for the points, which now alone take
  the pointer; and a spring on the stack's turn swung it past its angle, to 112 degrees on its way from 54 to 0 (177
  when slowed four times), measured frame by frame in Electron, so the turn is a 550 ms ease-out, which never
  overshoots.
- Checks: the server's 426 tests with the live checks (1 new: positions that are not whole pairs end the enrolment and
  save nothing; the enrolment's sequences now with `checking` and `matched`), ruff and mypy; the engines' Pore SIFT
  tests, its positions equal to its template's points; the client's 272 tests (1 new: one more placement when no three
  match; the enrolment and template tests rewritten), type checks, lint and build. In Electron, slowed four times, in
  English and in Hebrew: the fingertip flew to the glass and the three placements to the stored template (1680 ms),
  frames mid-way drew 13.7 to 17.2 % of the window, the stack tilted from 0 to 54 degrees and its sheets rose after
  it; with reduced motion the flights were fades and the stack flat. On the pilot harness, with numbers from the
  system's engines on synthetic prints, both screens fitted 1024 x 680 without scrolling.
The offscreen check follows the new screens: the fingertip’s flight to the glass and the placements’ flight to the
stored template, its words at rest (35, 4 of them small), the capture’s checks behind its info control, a point’s
values, the sealed layer and the three pairs above the threshold, and, with Pore SIFT, the layer of pores (1,100 on a
synthetic capture) and the other methods’ pair scores. Its runs also found faults of the check itself, none in the
screens: a second identification read the earlier result, which says "Match found" too, before it had left; the test
server stopped waiting for the pore methods after 300 s and the check gave up after 420 s, too soon now that the
screens before them move (now the server’s own 30 minutes, and 900 s, 1500 s with screenshots); and three method
choices were looked at before their change of screen had brought them. On the final check: without engines 79 of 79,
with the face and the voice 124 of 124, with the fingerprint on synthetic prints 133 of 133 (244 screenshots in both
themes and both window sizes, without layout findings), and with Pore SIFT and Pore CNN on them 137 of 137.
The manual check in the client with the HiScan PRO passed on 2026-11-30, along the steps given for it: the fingertip
growing into the scanner’s glass, each placement checked, developing on the glass and flying to its place, the arcs of
the pair scores, the three lighting while the other methods made their templates, the stored template with its layers
of pores and points, a point’s values, another placement and why it was accepted, and the finger marked as enrolled.

## 2026-12-01: the face in Light Table 3

Under H22, the first half of the fourth user flow, approved on 2026-12-01 as described, with the embeddings' values; the
voice follows in its own step, in the same design. The face's rules stay (H48 to H53): three images from the camera, the
four checks, SFace's threshold, at most six kept and twelve taken, image files for 1:1 and 1:N only, and the sealing.
Nothing stored, compared or decided changes.

- The server's answers gain the embeddings the screens draw: an enrolment's saved answer gives each kept image's values,
  and a verification's view, like an identification's view of the caller's own enrolment, gives the new image's values
  and those of the caller's enrolled image shown beside it, never another user's (H18). The voice's answers gain the
  same, through the flows the two share.
- The face's page: a column (the modality, Enrolled or Not enrolled yet, the date, pills) beside a stage with the face's
  ring, the home tile's, which flies to it as a shared element. Verify and Identify are offered only to an enrolled face
  and open a glass menu of the camera or an image file, which takes the place of H53's screen of the choice; the camera
  still starts only after that choice (H40). SFace's card is behind an info control, and the deletion is confirmed in a
  glass popover (H34).
- The capture and the enrolment: a column (the steps, a headline that is the camera's guidance, Take, Cancel, and the
  camera's pill when there are several) beside the camera's glass, the page's ring grown into it: the live view,
  mirrored, its rim the sensor's red while it is live, with the face YuNet finds drawn over it. A taken image is held on
  the glass while it is checked; a refused one dims, with its reason in the column and its checks behind the glass's info
  control. In the enrolment each kept face lifts from where it lay in the picture and flies to a tray of three places, up
  to six; the pair similarities of the server's answer are arcs between them, in the mark's colour above the threshold;
  the three that match light together, then fly to the stored enrolment, three plates each inside a ring of its own 128
  values. An image file is dropped on a dashed plate, or chosen.
- The results: the new face flies from the glass to the result. In 1:1 it lands on the first plate beside the closest
  enrolled face, each inside its ring, and between them the products of the two embeddings, made unit long, are swept
  around a ring of their own in 700 ms while their running sum counts up on a rail with the threshold; the sum is the
  cosine similarity, so the figure it ends on is the score. The verdict follows; a press or Escape ends the moment
  within 150 ms. In 1:N the gallery's anonymous plates are passed over in 600 ms, then the verdict, who leads, the
  caller's own pair as in 1:1 when it is among the five, and the five candidates, the others "Another user" (H18). The
  comparisons, the time, the source and the threshold's origin are behind an info control; the save is a toast.
- With reduced motion every flight is a fade, the rings are drawn at once and the sum stands at the score.
- In the client: `embedding/` (the products and their sums, the rings, the pill's menu and the deletion's popover, the
  tray; shared with the voice's step), `face/CameraGlass.tsx`, `FaceCapture.tsx`, `FaceEnrol.tsx`, `FaceStored.tsx`,
  `FaceResults.tsx` and `checks.tsx` (new), `CameraView.tsx` (its glass mode), `pages/Face.tsx`, the home's face tile, the
  texts in both languages and the styles. `FaceTake.tsx`, `FaceVerification.tsx`, `FaceIdentification.tsx`,
  `FaceEnrolment.tsx` and `FaceResult.tsx` are removed. Nothing was downloaded.
- Checks: the server's 426 tests with the live checks (the face's, the voice's and the combined test's now with the values); ruff and mypy. The client's 267 tests (the face's rewritten, 3 new for the products and
  their sum), type checks, lint and build. In Electron, slowed four times, with Chromium's synthetic camera on a local
  harness that answers as the face's routes do with drawn figures, never a person's face, in English, in Hebrew and with
  reduced motion: the ring flew from the tile to the page and grew into the glass, the three kept faces flew to the
  stored enrolment and the new face to both results (1680 ms at four times, 0 s with reduced motion); words at rest: the
  page 16, the enrolment 19 to 21, the stored enrolment 17, the capture 24 to 26, the 1:1 result 22, the 1:N result 38 to
  42; nothing overflowed. Found on the way: the faces were drawn at full size over their rings, because a rule of the
  face's image outranked the plates' own, and 1:N repeated its verdict over the pair, which now keeps only its figure.
The offscreen check follows the new screens: the face tile's flight to the page and the ring's into the camera's
glass, the glass opening Chromium's synthetic camera at 1280 x 720, mirrored, its take off since no face is found in
the synthetic picture, the words at rest of the page, the enrolment and the capture, Verify's menu of the camera or an
image file with no camera before the choice, the camera's glass without a file, and a dropped image without a face
refused with its reason and its checks behind the glass's info control. Without engines 79 of 79, with the face and the
voice 124 of 124 (244 screenshots in both themes and both window sizes, without layout findings), and with the
fingerprint on synthetic prints 133 of 133.
The manual check in the client with the camera passed on 2026-12-01: the ring's flights, an enrolment of three images
with its arcs and the stored enrolment, verification from the camera and from an image file, and identification with
its gallery and its candidates. The one remark was the middle ring's label, "128 products", which said nothing to a new
user: it now reads "128 features compared", the result's info control says in one sentence that each line is one of the
model's features, outward where the two faces agree in it and inward where they differ, and the stored enrolment counts
features too.

## 2026-12-01: the voice in Light Table 3

Under H22, the second half of the fourth user flow, approved on 2026-12-01 together with the face's (the entry before):
the face's design, now for the voice. The voice's rules stay (H54 to H57): three recordings of five seconds from the
microphone, each reading another sentence, the checks, ECAPA-TDNN's threshold, at most six kept and twelve made,
recording files for 1:1 and 1:N only, and the sealing. Nothing stored, compared or decided changes, and the server is
unchanged: its answers gained the embeddings with the face's step.

- The voice's page: as the face's, a column beside a stage with the voice's ring, the home tile's, which flies to it as a
  shared element. Verify and Identify are offered only to an enrolled voice and open a glass menu of the microphone or a
  recording file, which takes the place of H53's screen of the choice; the microphone still opens only after that choice
  (H40). ECAPA-TDNN's card is behind an info control, and the deletion is confirmed in a glass popover (H34).
- The capture and the enrolment: a column (the steps, a headline that is the sentence to read, Record, Cancel, and the
  microphone's pill when there are several, named by its device) beside the microphone's glass, the page's ring grown
  into it. The glass draws the recording as a row of bars, one for each twentieth of a second, each as tall as its
  stretch's loudness on a scale of decibels, left to right in both languages as every media timeline, the dots still
  ahead beside them; its rim is the sensor's red only while it records, and before that its first bar follows the
  microphone's level. A recording is held on the glass while it is checked; a refused one dims, with its reason in the
  column and its checks behind the glass's info control. In the enrolment each kept recording rests on the glass as a
  round plate of its bars and flies to a tray of three places, up to six; the pair similarities are arcs between them,
  and the three that match light together, then fly to the stored enrolment, three plates that can be played, each
  inside a ring of its own 192 values. A recording file is dropped on a dashed plate, or chosen; its bars, decoded by the
  page for the glass only, appear while the server checks it.
- The results, as the face's, whose pair and gallery the two now share: the new recording flies from the glass to the
  first plate, the closest enrolled one beside it, both playable, and the products of the two embeddings are swept
  between them while their running sum counts up to the score, the cosine similarity. In 1:N the gallery's anonymous
  plates are passed over, then the verdict, who leads, the caller's own pair when it is among the five, and the
  candidates, the others "Another user" (H18). One recording plays at a time; what has been heard is drawn in ink.
- With reduced motion every flight is a fade, the rings are drawn at once and the sum stands at the score.
- In the client: `voice/MicrophoneGlass.tsx`, `VoicePlate.tsx`, `waveform.ts`, `player.ts`, `VoiceCapture.tsx`,
  `VoiceEnrol.tsx`, `VoiceStored.tsx`, `VoiceResults.tsx` and `checks.tsx` (new), `pages/Voice.tsx`, the home's voice
  tile, `embedding/Pair.tsx` and `Gallery.tsx` (the face's pair and gallery, now shared), the results' shared words, the
  texts in both languages and the styles. `VoiceEnrolment.tsx`, `VoiceVerification.tsx`, `VoiceIdentification.tsx`,
  `VoiceResult.tsx`, `VoiceFile.tsx`, `Recording.tsx` and `GalleryPass.tsx` are removed, with the texts of the face's and
  the voice's earlier screens that no screen read any more; `MicrophonePanel.tsx` stays for the combined test until its
  own step. Nothing was downloaded.
- Checks: the client's 256 tests (the voice's rewritten, with a stand-in microphone of made-up samples), type checks,
  lint and build. In Electron, slowed four times, with Chromium's synthetic microphone playing the synthetic recording on
  a local harness that answers as the voice's routes do with made-up values, in English, in Hebrew and with reduced
  motion: the ring flew from the tile to the page and grew into the glass, the three kept recordings flew to the stored
  enrolment and the new recording to both results (1680 ms at four times, 0 s with reduced motion); nothing overflowed
  and no console error. Words at rest, the bar's included: the page 16 to 17, the enrolment 28 to 33 with its sentence of
  up to 14 words in English, the capture 28 to 31, the stored enrolment 17 to 18, the 1:1 result 23 to 25, the 1:N result
  39 to 41. Found on the way: plates of 34 bars were solid at their size; they now hold 17, or 9 in the tray.
The offscreen check follows the new screens: the voice tile's flight to the page and the ring's into the microphone's
glass, the glass's first bar following Chromium's synthetic microphone while its rim is not red, the sentence as the
headline, the rim red and the bars drawn while it records, three recordings each reading another sentence, enrolled
through the real engine and flown to the stored enrolment, each inside its ring and playable, the stored enrolment's
pairs behind its info control, Verify's menu of the microphone or a recording file with no microphone before the choice,
the last sentence read, the synthetic voice verified and identified through the real engine from the microphone and
from an MP3 file with their source behind the result's info control, an 8 kHz file refused by its header with its
reason and its checks behind the glass's info control, Hebrew with its bars left to right, the deletion from its popover,
and the words at rest of each screen. Found on the way: the face's image file was never previewed on its plate in the
client, since the page's Content Security Policy refuses blob addresses for images (the run's console said so); the
preview is now a data address. Without engines 79 of 79, with the face and the voice 129 of 129 (300 screenshots in both
themes and both window sizes, without layout findings), and with the fingerprint on synthetic prints 133 of 133.
The look in the client with the microphone and the manual check after the offscreen runs passed on 2026-12-01: an
enrolment of three recordings and its stored enrolment, verification from the microphone and from a recording file,
identification, and the face's image file now shown on its plate.

## 2026-12-02: the combined test in Light Table 3

Under H22, the fifth user flow, approved on 2026-12-01: the combined test (H60) in the design of the flows before it.
Its rules stay: a fingerprint enrolment and the face or the voice, live devices only, the face and the voice taken for
the test and checked at once by their own routes, the scan last in one streamed request that checks them again,
compares, fuses and saves the whole test, the policy's weights and threshold. Nothing stored, compared or decided
changes, and the server is unchanged.

- The page: a column beside the combined test's plate, which holds the home tile's three arcs, flown in from the tile as
  a shared element; each arc is as long as its part's share of the 100 points (55, 25 and 20), inked when it is
  enrolled and dashed when it is not, with its points beside it. Verify opens a glass menu of the enrolled fingers (one
  finger starts at once), Identify starts at once, the rules are behind an info control, and a person not ready yet is
  offered the enrolments the test needs. The home tile's arcs take the same shares, so the same drawing flies.
- The samples: the capture screens' layout (flows 2 to 4), with the steps of the test above the column. One glass grows
  from the page's plate and passes from device to device, the camera's, the microphone's, then the scanner's; under it a
  tray holds a place per part of the test and stays where it is while the devices change. A face or a recording that
  passes its check rests on the glass and flies to its place; the next device follows. A refused one dims with its
  reason in the column and its checks behind the glass's info control, and is taken again; no attempt is made. The
  print develops on the scanner's glass and flies to the tray while the server compares. A sample the server refuses at
  the end returns the test to its step, with the other samples kept.
- The result: the face's and the voice's layout. The samples fly from the tray to their plates, the face and the
  recording inside the rings of their values, the recording playable; each part's points stand under its plate. On one
  rail of 100 each part in turn pours its points where the last one ended, the figure counts their sum, the threshold's
  tick lights once the sum passes it, and the verdict follows; a press or Escape ends it within 150 ms. A part not
  enrolled says nothing either way and stands as half of its weight, dashed: the earlier rail left it out, so it ended
  short of the score by those points. "Rescued" and "stopped" are tags beside the verdict, as in the reports. Each
  part's score against its own threshold, its decision alone and its points, how much more likely the samples together
  are the user's, the time and the policy are behind the info control. In 1:N the gallery is passed over first, and the leading people
  follow as short rails of their own, others without a name (H18). The rail fills in the reading direction, as every
  result's rail does.
- The words: every sentence written as a person would say it, after the look in the client on 2026-12-02 found one a
  first-time user would not understand; the line under a result says what the score means ("Together, your samples
  earned more than the 75 points needed to confirm your identity"), and how many times more likely the samples are the
  user's than another person's is behind the info control, in plain words.
- In the client: `fusion/shared.ts`, `fusion/FusionSteps.tsx` and `fusion/FusionResult.tsx` (new), `pages/Fusion.tsx`,
  the home's combined test tile, the arcs drawn by the policy's weights, the camera's, the microphone's and the
  scanner's glasses named by the screen that holds them, the texts in both languages and the styles.
  `face/CameraPanel.tsx`, `voice/MicrophonePanel.tsx` and `fusion/Ring.tsx` are removed, with their styles and the texts
  no screen read any more. Nothing was downloaded.
- Checks: the client's 257 tests (the combined test's rewritten with the stand-in microphone, one more), type checks,
  lint and build. In Electron, with Chromium's synthetic camera and the synthetic recording as the microphone, on a local
  harness that answers as the routes and the stream do with H60's arithmetic on synthetic prints and made-up values, the
  whole test in English and in Hebrew, at 1280 x 820 and at 1024 x 680, in 1:1 and in 1:N, with reduced motion, rescued,
  stopped, another person leading, nobody passing, and a face refused at the end: no console error, no screen that
  scrolls and nothing outside the window; words at rest on the page 15 to 18, on a step 22 to 31 with the sentence to
  read, on a result 26 to 39; in Hebrew each change of screen drawn half-way. Found on the way: a plate drawn to its
  box needs a sized box (the result's print had none), the Identify pill split its "(1:N)", and a refusal the server
  gives without checks now says that the server could not use the sample.
The offscreen check follows the new page: the combined test's tile flies to its page, the arcs carry the parts' points
(55, 25 and 20), a person not ready yet is offered the face's and the voice's enrolments, and the page keeps to its
words at rest. The check's runs never hold a finger and a voice in one account, so the whole test runs on the harness
above and in the server's tests. Its first runs stopped at the page's former "Back home" control and found that a page
not ready yet also said the engines were unavailable; that notice now shows only when a test could start. Without
engines 81 of 81, with the face and the voice 131 of 131 (240 screenshots in both themes and both window sizes, without
layout findings), and with the fingerprint on synthetic prints 135 of 135.
The look in the client and the manual check after the offscreen runs passed on 2026-12-02, with the scanner, the camera
and the microphone: the tile's flight to the page, a test of 1:1 with its points poured into the rail, its details in
the new wording and its recording played, a test of one finger chosen and another placed, which was not confirmed, and
a test of 1:N with the gallery and the leading people.

## 2026-12-02: the screens before sign-in and the settings in Light Table 3

Under H22, the sixth and last user flow, approved on 2026-12-02 with the registration in three steps: the sign-in, the
registration, the password's recovery and the screen its link opens (H29 to H32), the one-time password's replacement
(H12) and the settings (H24, H28, H31). Their rules stay: the mobile phone at registration, the password's rules and the
meter's four levels, the language per account and its switch before sign-in, the recovery's single-use link of 30
minutes with the same answer either way, the theme per account, and an account with a one-time password going nowhere
else until it is replaced. Nothing stored or decided changes, and the server is unchanged.

- The frame before sign-in: a top line as the bar after sign-in has one, the system's name at its start and the
  language as a segmented control at its end, and a column beside a stage whose glass plate holds the system's mark:
  the combined test's three arcs, one per modality, as long as their shares of the first policy (55, 25 and 20), drawn
  in ink. The first time the client shows it, its arcs draw themselves one after the other. A change between these
  screens moves the column alone, forward or back; the line and the stage stay where they are.
- Signing in and out: the column steps back and the mark flies from the stage into the bar, where it stands beside the
  name from then on, the name making room for it, while the two bars cross; signing out brings the mark back to the
  stage.
- The sign-in: a headline, one line, the two fields and the button, then the recovery and a new account as pills
  instead of underlined links. A server that does not answer says so in a notice with a pill to check again.
- The registration: three steps (the account's details; the password with its meter; the national ID, whose one-way
  code is explained behind an info control), each a sub-screen that moves forward or back while the steps' rail stays;
  what was typed stays. The server still checks everything at the end, and a field it refuses brings its own step back
  with the reason under it. The formats of the username and the mobile phone are behind info controls.
- The recovery: SMS or email as a segmented control, the field changing softly under it, then a screen that says where
  to look for the link, from which it can be sent again. The screen a link opens says it is checking only after a
  moment; a link that no longer works offers a new one; once the new password is saved, a check draws itself beside a
  pill to sign in.
- The password's fields: the meter's four segments fill from the reading direction's start as the password is typed,
  with the level's word at their end; the five rules show while the field is in use, each drawing its check once it is
  met, and fold away once the field is left with the required ones met, while a required one still missing stays, in
  alert.
- The one-time password's replacement: one quiet column; once the password is saved, the account's landing arrives from
  ahead with the bar's places.
- The settings fit the smallest window without scrolling, in three rows: the appearance and the language as segmented
  controls, and the password, changed on a screen of its own that moves forward from them and back with a toast. A
  theme chosen by the pointer spreads in a circle from the option chosen over the whole window; a new language changes
  the words in place, the old and the new crossing at once; chosen from the keyboard, either fades. While such a change
  runs, every other named part of the page joins the window's one snapshot.
- The client's start says it is loading only after a moment, and a screen that fails speaks the same design.
- The words: every line and the errors of these screens rewritten as a person would say them; the rules shortened to
  stand in two columns.
- In the client: `frame/GateFrame.tsx`, `frame/Mark.tsx`, `frame/wholeWindow.ts` and `ui/Segmented.tsx` (new),
  `App.tsx`, `session.tsx` (signing in and out as view transitions of the type `gate`), `Layout.tsx`, the six pages,
  `Field.tsx`, `PasswordField.tsx`, `PasswordForm.tsx`, `LanguageSwitch.tsx`, `ErrorBoundary.tsx` and `frame/route.ts`
  (the one-time password's replacement comes before the landing), the texts in both languages and the styles. The
  styles' underlined button, radio lists, narrow column, old meter and a card no screen used are removed; the steps'
  rail of every flow now fills a step's bar from its start. Nothing was downloaded.
- Checks: the client's 258 tests (these screens' tests rewritten, one more for a refused field), type checks, lint and
  build. In Electron, on a local harness that answers as these routes do, in English and in Hebrew, at 1024 x 680 and at
  1280 x 820 and with reduced motion, through the registration, the recovery, a link, a link that no longer works, the
  one-time password, the settings and the gate both ways: no console error, no screen that scrolls and nothing outside
  the window; words at rest on the sign-in 22 (23 in Hebrew), on a step of the registration 21 to 24, on the settings 25
  to 27; the theme's circle half-way leaves 82 % of the window in the theme before; a change of language is drawn
  half-way as at rest (29.5 % against 28.5 %), after a first version, which faded the old words out before the new ones
  in, blinked.
The offscreen check follows the new screens: the sign-in beside the stage with the mark and the language as a segmented
control; the registration's three steps, moving forward while the stage stays; the rules that stay while a required one
is missing, fold once it is met and the field is left, and come back while the field is in use; a theme chosen by the
pointer spreading in a circle from it; a language's words crossing in place; the settings' password screen; the gate
both ways, with the bars crossing and the mark flying between the stage and the bar; and the administration area
arriving from ahead once a one-time password is replaced. The sign-in, the registration's steps, the settings, the
password's screen and the one-time replacement fit 1024 x 680, with their words at rest (the sign-in 22, the
registration's steps 21 and 24, the replacement 26, the password's screen 29 with its rules shown). The settings now fit
every window the client allows, so the scroll rule is checked on them in a window 440 px high; and a change of screen
half-way is now measured against what the screen draws at rest, since the airy settings draw less of the window even
at rest (2.7 %) than the check's former fixed 5 % (half-way 3.2 %, in Hebrew 2.9 % against 2.6 %; an empty window
draws nothing). The check's window is never focused, so it gives the password field its focus as events. The first
runs stopped on those three checks of the check's own; then without engines 95 of 95, with the face and the voice 145
of 145 (240 screenshots in both themes and both window sizes, without layout findings), and with the fingerprint on
synthetic prints 149 of 149.
The look in the client and the manual check after the offscreen runs passed on 2026-12-02: signing out and in, with the
mark's flight both ways, the language changed before sign-in, the registration's three steps, a recovery link sent by
email, and in the settings the theme and the language changed and the password's screen opened and left.
On GitHub the offscreen check of 4e083a8 failed one of its 95 checks: in the change of screen to the settings, 20 of
its 21 frames came at the runner's pace of about 33 ms and one took 66.6 ms, while the check allowed none over 50 ms.
The offscreen window draws about 30 frames a second, on this PC and on the runner, which draws without a graphics
card, so that limit allowed no dropped frame at all. A change now keeps its frames when at most one is dropped at the
window's own pace: none as long as three of its usual frames, and never less than 50 ms. Looking at that change of
screen also found that the bar's name, a part of its own since this flow so that it can make room for the mark, took
part in every change of screen and stretched each from 350 to 420 ms with nothing to see, the name crossing with
itself. The name is now a part of its own only when signing in or out, and in every other change it stays inside the
bar's picture; the check looks for it in the gate both ways and for its absence in a change of screen.
Then: the client's 258 tests, type checks, lint and build, and offscreen without engines 96 of 96 (the change to the
settings in 21 frames, at a median of 33.3 ms and at most 33.4 ms), with the face and the voice 146 of 146, and with
the fingerprint on synthetic prints 150 of 150. The change of screen looks as before, so there was no manual check.

## 2026-12-02: a new version of the combined test's policy

- **H64** Approved on 2026-12-02: a new version of the combined test's policy (H60) is an administrator's setting,
  made in the combined test's own report as a method's threshold is (H63). A version holds the three weights, whole
  numbers from 5 to 90 that sum to 100, and the score's threshold, a whole number of points from 55 to 95; the evidence
  the weights share and each modality's calibration are copied from the version before. A version is never changed:
  a change is a new version, and going back is a new version with the earlier values. This is the administration of
  the weights that H60 left to a later decision.
  - The finger's rule: a version is refused when a photo and a recording could pass without a matching finger. At full
    points, with the finger saying nothing (half of its weight), they reach 50 + (face + voice) / 2 points, which must
    stay below the threshold: 55, 25 and 20 reach 72.5, and 50, 30 and 20 above 75 is refused, as H60's first weights
    of 45, 33 and 22 would have been. The editor shows the line at all times, in alert with Continue held when it is
    broken, and the server refuses such a version too.
  - What the threshold means is one line: the combined likelihood ratio 10 ^ ((threshold - 50) x the shared evidence /
    50), with the six orders of the first version 1,000 above 75, about 2,300 above 78 and about 4,000 above 80.
  - In Light Table 3 (H22): the threshold's handle on the combined test's rail of 0 to 100 grows into the editor, wider
    than a method's, which rises as much as the smallest window needs. The weights are one bar in the reading direction,
    the fingerprint first, in the result's tones, with two dividers moved by the pointer or by the arrow keys (Shift
    for five), each moving the two shares beside it; the threshold is typed, stepped, or dragged on the rail; where the
    version comes from is one of two answers or the administrator's own words, required, 1 to 120 characters; then
    the password, with the version in one line.
  - The preview recomputes every stored combined test under the new version from the scores its comparisons stored, and
    counts the decisions that would differ from each test's own, in each mode and each direction. A verification (1:1)
    is recomputed exactly: each modality compared its three templates. An identification (1:N) stored its leader
    alone, since the ranking of the others is not stored, so only the leader's decision is recomputed; its finger
    compared three templates of each of the leader's fingers, which is not stored but follows from the evidence the
    comparison stored, unless that evidence reached its cap. Then the new score is known only within a range, over one
    to ten fingers, and the test is counted apart as one that cannot be told when the new threshold falls inside it.
    While a version is made, the report's bars stand where it would place the stored tests, coloured by its
    decisions, its threshold an edge. The preview follows within 0.15 s, only for a version that keeps the finger's
    rule, changes nothing and is not audited.
  - Saving asks for the administrator's password again. The server refuses a version when another administrator saved
    one since this one was read (409 `policy_changed`), when it changes nothing (400 `nothing_changed`), or when it is
    out of bounds or breaks the finger's rule (400 `invalid_policy`); one version is saved at a time, while tests still
    read the policy, and the audit entry is committed before the version takes effect, so no version is unaudited.
  - New tests follow the new version; a test already running keeps the version it started with, which the server
    reads once at each test's start; every stored test keeps its version and its decision, and the report counts the
    tests of earlier versions by their own decisions and names them (H62). The users' combined test page and the home
    tile draw their arcs by the new shares, and the rules behind the page's info control name the threshold in use and
    its ratio, which were written in as 75 and 1,000; the system's mark keeps 55, 25 and 20. The report's details name
    a later version's day and where it comes from.
  - The audit log records `change_fusion_policy` with the combined test as its target and both versions (number,
    weights, threshold) with the origin in `detail`; its section shows them in words ("From version 1 (55, 25, 20;
    above 75) to version 2 (70, 15, 15; above 78). Origin: ...").
  - Server: `POST /api/admin/fusion/preview` and `POST /api/admin/fusion/policy`, administrators only
    (`mbs/policies.py`); the combined report's policy carries its origin and the time it was saved. Client: the editor
    and its password step (`admin/PolicyEditor.tsx`), the report (`admin/Reports.tsx`), the editor's width and rise
    on the rail (`admin/ReportCharts.tsx`), the audit log, the combined test's page, both languages and themes. No
    migration, and nothing was downloaded.
  - Checks: the server's tests (23 new in `test_policies.py`: who may preview and save; the bounds and the finger's
    rule; every stored test recomputed exactly under its own version, and the first version's values previewed with
    the report's own bars; the counts by direction for hand-worked versions, an identification's finger by the twelve
    templates its evidence tells, and one test that cannot be told; the password, a version saved meanwhile, a version
    that changes nothing, the origin's bounds; the audit entry, the stored tests unchanged, the report on the new
    version and a third version back; the next test following a new version while a running one keeps its own), ruff
    and mypy; the client's 261 tests (3 new: the shares, also by keys sent together, the threshold, the finger's
    rule, the preview with the bars of the new version, the password and the audit log's words; a version another
    administrator saved first; the combined test's rules from the version in use), type checks, lint and build. On a
    local harness with synthetic tests, in both languages at 1280 x 820 and 1024 x 680: no page scrolls and nothing
    falls outside the editor.
  The offscreen check has a new step: the edit icon on the combined test's rail opens the editor; the dividers move two
  shares at a time by keys sent together, and each share's figure rolls to its value; the finger's rule follows, a
  threshold that a photo and a recording would reach is held in alert before any preview, a valid one is previewed and
  saved with the password, the report reads the new version and the audit log both sets of values; then the first
  version's values are saved back, a third version and a second entry. Its first runs found two faults, both fixed.
  Keys sent together moved a divider once, since each started from the shares last drawn; each move now starts where
  the one before ended. A share that went down and then up before its figure arrived left a digit on its old value:
  the shared rolling figure (`motion/parts.tsx`, the entry of 2026-11-28) stopped a digit's roll when the direction
  changed and never resumed it, which any rolling figure could show; a stopped roll now goes on from where it is.
  Then: without engines 103 of 103 (124 screenshots in both themes and both window sizes, without layout findings),
  with the face and the voice 153 of 153 (248 screenshots, without layout findings), and with the fingerprint on
  synthetic prints 157 of 157. The server's full run passed 449 tests, none skipped (the local checks included).
The look in the client passed on 2026-12-02 and the manual check on 2026-12-03: the preview over the stored combined
tests, a new version saved with the password and its audit entry, the combined test's page and rules for a user under
it with one combined test, and the first values saved back as a further version.

## 2026-12-03: deleting attempts from the history

- **H65** Approved on 2026-12-03: an administrator deletes attempts from the attempt history (H61). This amends the
  retention of H35 and H41, under which an attempt stayed until the enrolment it compared was deleted, and puts into
  effect what was agreed in principle on 2026-11-13: the administrator may delete attempts with their sealed samples.
  - What can be deleted: one attempt of its own; a combined test (H60) whole, with every comparison it holds, never one
    of its comparisons alone, which would leave the test partial; or every attempt the history's filters match, as
    many as the administrator saw. The server counts again under the same filters and refuses when the number changed
    meanwhile (409 `attempts_changed`), and the client then reads the list again.
  - What goes: the attempt's row with its sealed probe (the scan, the image or the recording). What stays: enrolments,
    templates and accounts; a later attempt that compared the same capture again (H59) keeps itself and its own sealed
    copy, its link to the deleted attempt emptied. The history and the reports then count fewer, and so do the
    previews of a threshold (H63) and of a policy's version (H64).
  - Deleting asks for the administrator's password again (H12). The audit log records `delete_attempts` with
    `attempts` as its target and, in `detail`, how many and which: the one attempt's outcome (when, whose, its type,
    mode and method, its decision) or the filters as chosen, never a sample. The entry is committed before the
    deletion, so no deletion is unaudited; its section shows "One attempt" or "20 attempts", with the attempt or the
    filters in words behind its info control.
  - In Light Table 3 (H22): each row has its own delete control at its end, after its details, shown while the
    pointer is over the row or the focus is in it, so the list stays calm; its popover of glass names what goes with
    the row (its scan, image or recording; a combined test's scan, image and recording) and asks for the password. The
    foot holds "Delete these 37 attempts", or "Delete all 412 attempts" without filters, with the same popover. A
    deleted row fades out and the rows under it close the gap, and a toast says what went. The description had put a
    row's control inside its details popover, which only some rows have.
  - Found while building and fixed: a popover of glass opened from a row of the administration's lists (an attempt's
    details, an account's status, an audit entry's change) stood lower than its control by the row's own distance from
    the window's top, off the window for the lower rows, and whatever reached past the list's lower edge was hidden.
    The rows' rise into view (the entry of 2026-11-29) is an animated translate, which made each row the popover's
    containing block, and the list's faded edge is a mask over everything in it. A row with a popover open now drops
    its rise, which has ended for a row in view, and the list keeps its edge sharp while one is open.
  - Server: `POST /api/admin/attempts/delete` (one row, by its kind and identifier; 404 `no_such_attempt`) and
    `POST /api/admin/attempts/delete-matching` (the history's filters and the number seen), administrators only
    (`mbs/deletion.py`). Client: the password's popover, shared with the accounts' status (`admin/PasswordPop.tsx`),
    the history, the audit log, both languages and themes. No migration: the database already erases a combined
    test's comparisons with it and empties a reused capture's link. Nothing was downloaded.
  - Checks: the server's tests (7 new in `test_deletion.py`: who may delete; one attempt with its probe and nothing
    else, the password, one already deleted; a combined test whole and never a comparison alone; a capture compared
    again keeping the later attempt; every attempt the filters match only while they match the number seen, and
    everything without filters; each filter selecting the rows the history lists; requests out of bounds), ruff and
    mypy; the client's 264 tests (3 new: a row deleted after the password, with its toast and the list read again, and
    a combined test's popover; a deletion by the filters refused once as changed, the list read again, then done; the
    audit log's words for an attempt and for filters), type checks, lint and build. On a local harness with synthetic
    attempts, in both languages at 1280 x 820 and 1024 x 680: the popovers stand beside their controls inside the
    window, and no page scrolls.
  The offscreen check has a new step: with attempts, the lowest row in view deletes itself from its own control after
  the password; its popover stands beside the control and inside the window, the list is read again one row shorter
  with its toast, the server lists one attempt fewer, and the audit log names the attempt in words; without attempts
  the history has no delete control. The check also asks that the accounts' status popover and an attempt's details
  stand beside their controls, inside the window and outside any mask, which guards the fault above. Then: without
  engines 105 of 105, with the face and the voice 160 of 160 (252 screenshots in both themes and both window sizes,
  without layout findings), and with the fingerprint on synthetic prints 164 of 164. The server's full run passed
  456 tests, none skipped (the local checks included).
The look on a local harness passed on 2026-12-04, and the manual check in the client the same day.

## 2026-12-04: deleting accounts

- **H66** Approved on 2026-12-03, with H65: an account can be deleted by its user or by an administrator, as agreed in
  principle on 2026-11-13. Administrator accounts are only disabled, as before: the audit log names its administrator
  by the account's row and takes inserts only, so such an account stays.
  - What goes: in the accounts database the account with its sessions, reset links and identity link, which holds the
    national ID's HMAC, so the person may register again; in the biometric database every enrolment of the subject
    (fingers, face and voice) with its sealed samples and templates, every attempt and combined test of the subject,
    and the subject. What stays: other users' 1:N attempts that one of its enrolments led, their link to it emptied, so
    they show it as no longer enrolled (H41); the audit log, whose entries keep the username they name.
  - Order: the account is locked, disabled and signed out, and an administrator's audit entry is written, all in one
    transaction committed first; then the subject's biometric data in one transaction, which locks the subject before
    it deletes; then the account's row. A deletion cut short leaves the account disabled with its identity link, and
    deleting it again completes it, whatever part had gone.
  - A save of that account still running when its subject goes (a scan, a photo, a recording or a combined test) waits
    for the lock and then fails on the subject's foreign key, keeping nothing; the server answers it as
    `account_deleted` instead of an unexpected error, in a stream and in a plain answer alike.
  - By the user: a fourth row of the settings, "Account", whose "Delete account" opens a screen of its own: what goes, in
    one line, and the password. A wrong password stays under the field; after the deletion the window goes back to
    sign-in, which says "Your account was deleted." Not audited: the log records administrators' changes.
  - By an administrator: a user row of the accounts' list has its own delete control at its end, shown while the pointer
    is over the row or the focus is in it, as an attempt's (H65); its popover names what goes and asks for the
    administrator's password; the row fades out and a toast says so. Administrator rows have none. The audit log
    records `delete_account` with the username as its target and how many enrolments and attempts went with it in
    `detail`, shown behind its info control.
  - Server: `POST /api/me/delete` (users) and `POST /api/admin/accounts/{account_id}/delete` (administrators; 409
    `administrator_account`), in `mbs/deletion.py`; `mbs/db.py` tells a save that met its account deleted. Client: the
    settings' row and screen, the accounts' control with the password's popover (H65), the audit log, both languages
    and themes. No migration, and nothing was downloaded.
  - Checks: the server's tests (6 new in `test_account_deletion.py`: a user's own deletion with everything biometric,
    the sessions ended, another user's search kept with its leader gone, the national ID registering again and no
    audit entry; an administrator's deletion with its audit entry and counts; administrator accounts refused and each
    route's role; a deletion cut short before and after the biometric data went, completed when repeated; a face
    enrolment whose subject was deleted meanwhile answered `account_deleted` with nothing kept; only a missing subject
    counting so), ruff and mypy; the client's 267 tests (3 new: an administrator's deletion with the refusal, the toast
    and the audit log's words; a user's own deletion with the refusal and the notice at sign-in; none in an
    administrator's settings), type checks, lint and build. On a local harness, in both languages at 1280 x 820 and
    1024 x 680: the settings and the deletion's screen fit without scrolling, and the popover stands beside its
    control.
  The offscreen check has a new last step: an account registered for it is deleted by the administrator from its row,
  where only user rows offer the control, its popover beside it inside the window, the row leaving with a toast and the
  audit log naming the account and what went; a second one, signed in, deletes itself from its settings, a wrong
  password refused first, the window back at sign-in saying so, the deletion's screen fitting 1024 x 680 with 38 words;
  then its national ID registers again. Its first runs stopped on the check's own error: a registration signs no one
  in, so the second account is now signed in before the window is reloaded. Then: without engines 115 of 115, with
  the face and the voice 170 of 170 (260 screenshots in both themes and both window sizes, without layout findings),
  and with the fingerprint on synthetic prints 174 of 174. The server's full run passed 462 tests, none skipped (the
  local checks included).
The look on a local harness passed on 2026-12-04, and the manual check in the client the same day, on accounts registered
for it.

## 2026-12-04: the client starts and stops the server

- **H67** Approved on 2026-12-04, completing what H26 left for a later step and section 3 of the specification
  describes: the client starts the local server when it opens and stops it when it closes, so the server is no longer
  started on its own.
  - What the user sees: while the server starts, the screens before sign-in say "Starting the system" and the system's
    mark turns on its plate, one turn in two seconds (with reduced motion it breathes instead). Once the server answers,
    the screen asked for follows as a change of screen does, and the mark keeps its pace to the last part of its turn,
    then slows to rest where it began. A start that failed says so in one line, with "Try again" and the details behind
    an info control: the command that sets the system up when it is not set up, the port when another program holds
    it, and otherwise the server's last lines and the file with its whole output. Closing the window closes the client
    at once; its server stops in the background.
  - How: `python -m mbs setup` writes the server environment's python.exe into `local/server.toml` (`server_python`,
    added to a file written earlier without touching its other lines). The main process reads it and the port there and
    asks `/api/health`: a server that already answers, started by hand, is used and left running; another program on
    the port is a failure; otherwise it starts `python -m mbs serve --stop-when-stdin-closes` from `server/`, hidden,
    with the environment's folders first on PATH as `conda activate` puts them and its output in `local/logs/` (the ten
    newest kept), and waits up to 60 s for `/api/health`. It holds the server's standard input open, and the server
    stops as Ctrl+C stops it when that input closes, so it stops with the client however the client ends: Windows
    offers no gentler signal to another process, and Node's kill() ends a process at once, before the engines, the
    databases or PostgreSQL are closed. On quitting, the client closes that input and waits up to 20 s; a server that
    has not stopped by then is ended with its children, and `python -m mbs db stop` stops PostgreSQL. A client opened
    while the last one is still stopping its server opens once the server has stopped.
  - One server at a time: a server holds a lock (`local/server.lock`) for as long as it runs, and a new one waits up to
    30 s for it. Without it, a server started while another was still stopping found PostgreSQL running, took it as
    someone else's, and lost it when the other stopped it. The system releases the lock however the process ends.
    Started by the client, the server waits at most 10 s for requests still open when it stops.
  - `MBS_SERVER_URL` still names a server the client never starts, as during development, in the offscreen check and in
    CI; the screens before sign-in then ask the server themselves, as before. `python -m mbs serve` by hand works as
    before.
  - The bridge offers three more functions (the server's state, its changes and a new start), each from the window's
    top frame only (H26). Nothing was downloaded, and no table changed.
  - Measured on this PC on 2026-12-04 with the real cluster: the server answered 2.2 s after it was started with
    PostgreSQL stopped, and stopped 0.9 s after its input closed, PostgreSQL included; a second one, started while the
    first was still stopping, waited for it, answered after 2.0 s and stopped cleanly.
  - Checks: the server's tests (4 new in `test_lifetime.py`: the stop when the input closes and not before, one server
    at a time with its wait, `setup` adding the python to an older settings file once, and a new file naming this
    python), ruff and mypy; the client's 286 tests (19 new: the launcher's start, its use of a server already running,
    its refusals, a failure with the server's lines, the time limit, the stop and the forced stop, the settings it
    reads, the environment's PATH, the health question and the logs it keeps; the bridge's two; the screens before
    sign-in while the server starts, after a failure with its details and a new start, and when the system is not set
    up or the port is taken), type checks, lint and build. On a local harness, in both languages and themes at 1280 x
    820 and 1024 x 680: every state, the details and the mark's motion, sampled frame by frame.
  The offscreen check has a new first step: while the client starts its server the gate says so and the mark moves on
  its plate; a start that failed says why, with the server's last lines and its log behind the details; "Try again"
  asks the main process for a new start, and the sign-in follows once the server answers. A stand-in tells the page
  what the launcher would, since the throwaway server runs already, and the bridge's list holds the three new
  functions. Then: without engines 118 of 118, with the face and the voice 173 of 173 (268 screenshots in both themes
  and both window sizes, without layout findings), and with the fingerprint on synthetic prints 177 of 177. The
  server's full run passed 466 tests, none skipped (the local checks included). The client's launcher itself, run in
  plain Node against this PC's server from a scratch folder, started it (an answer after 1.6 s) and stopped it in 3.0 s,
  its engines still starting, with PostgreSQL stopped after it.
The look on a local harness passed on 2026-12-04, and the manual check in the client the same day, with the server
started by the client and by hand.

## 2026-12-04: the README's screenshots of the client, and the end of increment 6

- **H68** Approved on 2026-12-04, the six images after he had seen them: the README shows six screenshots of the
  client in place of October's four design prototypes, which H35 kept until the final design was built, and
  increment 6 is recorded as complete.
  - The screens: fingerprint 1:1 verification with its match drawing, the stored template, 1:N identification, the
    choice of method, a method's report with its threshold, and the home in Hebrew; light and dark alternate.
  - How they were made: the client's own screens on the local harness, which answers for the server with synthetic
    data, in Chromium at 1280 x 820 and twice its resolution, as JPEG of 109 to 304 KB. The prints are synthetic, and
    the fingerprint figures (614 points against a threshold of 57, 1,665 pores, 7,437 points) are the system's own
    engines' on them; the administration's accounts and attempts are made up. No print, face or voice of a person
    appears.
  - The combined test's result needs a camera and a microphone, which the harness's browser does not offer, so the
    choice of method took its place; the combined test appears on the home's tile.
  - With them: the README's note, its roadmap (the foundation and the finish complete) and its progress badge
    (increment 6 of 6 complete), and the multimodal row of the research repository's overview, a change in its docs
    only, which keeps the pinned link valid (H21). No code changed, so no manual check (2026-11-15); nothing was
    downloaded.

## 2026-12-04: the progress badge removed

Approved on 2026-12-04: with all six increments complete, the README's progress badge (H68) no longer tells a
visitor anything the roadmap and its note do not, so it is removed. No decision changed (H68).

## 2026-12-04: a short video of the client in the README

- **H69** Approved on 2026-12-04, after a look at the video: a video of the client, 19 seconds long, stands at the top
  of the README's screenshots, so the motion of its design shows; the six screenshots stay (H68). One video was chosen
  over a video for each screenshot: a page of players needs a click each and plays nothing by itself.
  - What it shows, without sound and in the dark theme: the system starting and the sign-in (H67), a fingerprint 1:1
    verification to its match, the combined test's voice step and its result, and a report's threshold dragged. The
    combined test's face step is left out: the harness's camera is Chromium's test pattern, and no face of a person is
    used.
  - How it was made: the client's own screens on the local harness, with synthetic data, recorded frame by frame
    through Chromium's screencast at 1280 x 820 and twice its resolution, then cut and joined with 0.3 s fades by the
    ffmpeg 9.0.2 of the research environment (libx264): 1920 x 1230, 30 frames a second, 1.9 MB. The microphone played
    the offscreen check's synthetic recording. Nothing was downloaded.
  - Where it is kept: a video plays in a README only when it is uploaded through GitHub's editor, so it is kept there,
    outside git, and the README names it by its link. The scripts that recorded and joined it stay local.
  - No code changed, so no manual check (2026-11-15).

## 2026-12-05: a server started by hand is used without the client's settings

Approved on 2026-12-05, after the client stopped at "not set up" on this PC while a server started by hand answered.
H67 says that a server that already answers on the port is used and left running, but the client first checked that
`local/server.toml` names the server environment's python.exe, which `setup` adds since H67, and refused without it.
This PC's settings were written on 2026-11-05 and `setup` had not run since, so the client never reached sign-in.

- The client now asks the port first, and needs the python only to start a server itself. When no server answers, a
  missing python still says that the system is not set up (H67).
- This PC's settings now name the python, added as `setup` adds it.

The client's tests: 287 (1 new: a server started by hand is used when the settings name no python, or a missing one),
the type checks, the lint and the build passed. The offscreen check does not reach this code: a stand-in tells the page
the server's state (H67). The manual check passed on 2026-12-05: the client started its own server, reached sign-in
and stopped the server when it closed; with a server started by hand it reached sign-in and left that server running.

## 2026-12-06: the fingerprint methods across sittings on the HiScan PRO

- **H70** Approved on 2026-12-05: an evaluation of the three fingerprint methods on the HiScan PRO across sittings,
  after the researcher found that 1:1 passes on the day of enrolment and fails on later days, even with OpenCV SIFT.
  - What a first look at the system's own data showed (one person, his own fingers, only captures whose finger is
    certain): OpenCV SIFT accepted 40 of 42 pairs of placements from one sitting (median 381 matched points) but 3 of
    54 pairs from different sittings, one day to eight weeks apart (medians 10 to 27 against its threshold of 57), and
    the score did not fall further with more days. Across sittings the pore methods held better: an enrolment
    compared with an enrolment of the same finger from another sitting passed Pore CNN's threshold in 4 of 6
    comparisons and OpenCV SIFT's in 1 of 6. The pore methods' thresholds on the HiScan PRO (37 and 21, set from one
    sitting, H10) accepted 17 and 7 of 1,188 pairs of different fingers. H10's set A, all from one sitting, could not
    show this.
  - Protocol: the researcher's ten fingers, captured through the client, so that each capture is a real enrolment or
    1:1 verification with its quality gate (a scenario evaluation); offline, every pair of captures is compared by
    every method through the system's engines (a technology evaluation of the same captures, as ISO/IEC 19795
    separates the two). Day 0 (the night of 2026-12-05): every finger enrolled (H33). Days 1, 3, 7 and 14: two 1:1
    verifications of every finger with OpenCV SIFT. In the sittings of days 1 and 7 also the right thumb and the left
    index with a light touch, a firm press, a dry finger after washing and drying, and a slightly moistened one, two
    verifications each. A short note on the hands for every sitting. The earlier captures join as earlier sittings:
    the second set (2026-10-19, the OEM route) and November's enrolments and verifications; the first set (2026-09-09,
    the vendor's save) is reported apart.
  - Analysis: pairs of the same finger within one sitting and across sittings, by the days between them; pairs of
    different fingers for the highest score of each method. Thresholds and enrolment rules are chosen on the sittings
    up to day 3 and checked on days 7 and 14. The rules compared: today's enrolment, enrolments from two sittings, and
    a template updated after a confident match; and a check for faint captures, which every method failed in the
    first look and NFIQ 2 did not catch. Each comparison is also counted with a check of its geometry: two 1000 ppi
    captures of one finger map onto each other at a scale near 1. On day 0 the only two pairs of different fingers
    above OpenCV SIFT's threshold (63 and 59 against 57) passed through degenerate transforms, which mapped all their
    matches onto one point or one line of the other capture.
  - Data: the captures stay sealed in the system's database and are opened in memory only, by the comparison tool;
    only aggregate numbers are published, in `docs/hiscan-methods.md`, as in H10. A few samples of another person in
    the database are left out. Nothing is downloaded, and the research repository is not changed.
  - Limits: one person, whose other fingers are the different-finger pairs, so no FAR can be set from these numbers.
    What follows from them (the pore methods' thresholds on the HiScan PRO, the method that decides 1:1 after the day
    of enrolment, the enrolment rule, a check for faint captures) is decided and recorded on its own.

## 2026-12-09: SIFT + geometry, a fourth fingerprint method

- **H71** Approved on 2026-12-09, ahead of H70's days 7 and 14, after the sittings of days 1 and 3: the system adds its
  own comparison of OpenCV SIFT's stored templates, SIFT + geometry, as a fourth fingerprint method beside the
  research's three, which stay unchanged.
  - Why: OpenCV SIFT's count follows OpenCV's object-finding sample: many keypoints of one capture may match the same
    keypoint of the other, and every match that agrees with any homography counts, one that folds a print onto a point
    or a line included. In H70 (one person, his own fingers, against the enrolments of day 0) it accepted 4 of 20
    verifications on day 1 and 3 of 20 on day 3; with the count below, 16 and 18. Of the 180 pairs of one finger from
    different sittings whose finger is certain it accepted 12, the count below 149; of 2,997 pairs of different
    fingers, 2 and none. The drawings of the system's match view showed the same: lines from many places of one print
    to one place of the other.
  - The comparison: the same templates (keypoints and their 128 values, from the pinned research commit, H10); matches
    that pass Lowe's ratio test at 0.8 and are each other's nearest descriptor, each keypoint used once; one similarity
    transform (rotation, shift and one scale) fitted by RANSAC at 20 pixels with a fixed seed; the score is its number
    of inliers when its scale is between 0.8 and 1.25, otherwise 0. The pairs it counts are the ones drawn. It runs
    in OpenCV SIFT's engine as a second operation, 0.26 s per comparison (the median over the second set's 435 pairs,
    one thread), and gives on those pairs exactly the scores of the offline count H70 used.
  - Threshold: above 10, the highest of H70's 2,997 pairs of different fingers. H6's rule, FAR 0.1 % on SD302's plain
    vs plain development pairs, would give 9, where the different fingers' scores still crowd (on the HiScan PRO 98
    of the 2,997 pairs scored 8 or 9, one 10, and the offscreen check's synthetic prints reached 10 in 1:N), and a 1:N
    search compares a capture with every template of the gallery. At 10 the development pairs let 0 % (RxJ) and
    0.015 % (QxJ) of the different fingers through, and the test pairs give 96.9 % true accepts (RxJ) and 93.9 % (QxJ),
    0.4 points below the threshold of 9. The threshold is not provisional, and an administrator may change it (H63).
  - Where: 1:1 and 1:N, comparing a capture again with another method (H59), the thresholds (H63), the reports (H62)
    and the history (H61). It makes no template of its own, so every enrolment has it at once; a stored template of
    another version is refused, as for OpenCV SIFT. The enrolment's check that its placements are one finger (H33) and
    the combined test (H60), whose calibration was measured on OpenCV SIFT's scores, keep OpenCV SIFT.
  - The client: a fourth method card (96.9 % true accepts, about 1.0 s of processing after the capture), named
    SIFT + geometry, chosen when the server offers it unless another method was chosen by hand. In the reports, the
    arrow keys move among the reports the server lists.
  - H1, H2 and H10 stand for the research's methods: the research repository is not changed, and the new count is the
    system's own code on the research's templates. Whether the research records such a count as a baseline is decided
    there.
  - Tests: 6 new engine tests (synthetic prints only: a turned and shifted print, the same score every time, different
    patterns, an implausible scale, too few points, and the engine's operation with its pairs), 5 new server tests
    (verification, identification, the same capture again, the catalog beside OpenCV SIFT, a template of another
    version) and 1 new client test (the card chosen once offered, and a method chosen by hand kept). The engines' 45
    tests, the server's 471 (the four local checks with stored captures included), the client's 288, the type checks,
    the lints and the build passed.
    The offscreen check passed without engines (118 of 118) and with the fingerprint on synthetic prints (177 of 177,
    its 1:1 and 1:N now with SIFT + geometry), in 412 screenshots in both themes and both window sizes without layout
    findings; it now expects seven reports, picked by their codes, and four available methods.
    The manual check passed on 2026-12-09 in the client, on the scanner: a finger that OpenCV SIFT had rejected that day
    (the right middle) was accepted by SIFT + geometry (62 points against 10), and the same capture compared again
    with OpenCV SIFT was not (34 against 57), its pairs on the same places this time; 1:N with SIFT + geometry put that
    finger first (65, the next 8), where OpenCV SIFT found no match (29, the next 22); the reports showed the fourth
    method with its threshold.

## 2026-12-09: the enrolment's check and the combined test by SIFT + geometry

- **H72** Approved on 2026-12-09, after H71: the two places that still decided by OpenCV SIFT's count, the enrolment's
  check that its placements are one finger (H33) and the fingerprint of the combined test (H60), move to SIFT +
  geometry. Amends H33 and H60.
  - Why, measured on saved scores before any change (one person, his own fingers, H70's captures): within one sitting,
    two pairs of different fingers passed OpenCV SIFT's threshold (63 and 59 against 57, on day 0), so an enrolment
    could have kept a wrong finger; none of those 855 pairs passed SIFT + geometry's. The weakest pair of the 14 stored
    enrolments scores 105 by SIFT + geometry, so none of them would have been refused. In the combined test, with the
    face and the voice at their caps, another of his fingers passed in 16 of 1,014 tests by OpenCV SIFT (through its
    degenerate counts of 63, 59 and 48 pairs) and in none by SIFT + geometry with the curve below; his verifications
    of days 1 and 3 would have passed in 5 and 8 of 20 by OpenCV SIFT, in 15 and 16 by SIFT + geometry. His two stored
    combined tests of 2026-12-02, rejected at 73.3 and 69.7 points (OpenCV SIFT: 23 and 14 pairs), score 100 and 94.7
    by SIFT + geometry (58 and 31 pairs).
  - The enrolment: each kept placement is compared with the earlier ones by SIFT + geometry on their OpenCV SIFT
    templates, the later as the probe (0.26 s a comparison, so at most about 1.3 s at the sixth), and three are kept
    when their three pairs are above its threshold (10, an administrator's setting, H63). OpenCV SIFT's own count of
    the three is listed on the stored template's screen beside the other methods'. The enrolment's `started` and
    `saved` events name the method (`referee`).
  - The combined test: a new version of its policy, version 2 (migration `biometric_0010`), keeps the weights, the
    shared evidence and the threshold of the version before it (55, 25 and 20; six orders; above 75) and the face's
    and the voice's curves. The fingerprint's calibration names its method, SIFT + geometry, and its curve, fitted as
    H60's was, by prior-weighted logistic regression on SD302's plain vs plain development pairs (626 same finger,
    61,974 different people), which gives H60's curve for OpenCV SIFT again to four decimals: ln LR = 0.3308 (pairs -
    9.155), linear in the pairs as the face's and the voice's curves are; neutral at about 9 pairs, x7 at 15, x36 at
    20 and x1,000 at 30. A curve in ln(1 + pairs), H60's form, fits SIFT + geometry's test pairs worse (Cllr 0.172
    against 0.140) and would make the combined test stricter than the method alone: with a full face and voice it
    needs 22 pairs and with half of their evidence 154, this curve 15 and 24. On the test pairs none of the 64,251
    different-person pairs reaches a ratio of 1,000 (their mean ratio 0.09), and 3 reach 15 pairs, so a photo and a
    recording of the user with another person's finger pass in 0.005 % of them (H60's 29 pairs of OpenCV SIFT: 0.24 %);
    the finger alone reaches its cap at 36 pairs.
  - Each test compares the finger by the method its version names, read once at its start; a version that names none,
    as the first, compares by OpenCV SIFT. Stored tests keep their version and decision. A preview of a later version
    (H64) counts each stored comparison by the curve of the method that made it, from the test's own version, since
    OpenCV SIFT's pairs are not SIFT + geometry's; a version an administrator saves copies the calibration with its
    method.
  - Not changed: the method chosen for 1:1 and 1:N (H71), OpenCV SIFT as a method, and the research repository.
  - Tests: 4 new server tests (the second version's curve, with the finger's rule at 15 pairs; a version that names no
    method comparing by OpenCV SIFT; a stored comparison keeping its own method's curve in a preview; OpenCV SIFT's
    count of the three failing as any comparison does), and the tests of the enrolment, the combined test, the
    policy's versions and the reports moved to the check and the second version. The server's 475 tests passed, the
    four local checks with stored captures included, where the real engines give the enrolment's pairs exactly the
    offline count of H70 (763, 546 and 969; OpenCV SIFT 601, 384 and 562), with ruff and mypy; the client's 288 tests
    (the stored template's check and OpenCV SIFT's count among the other methods), the type checks, the lints and the
    build passed.
    The offscreen check passed without engines (118 of 118) and with the fingerprint on synthetic prints (177 of
    177): the stored template's first row is SIFT + geometry's, with its three matches, and an administrator's first
    version of the policy is now the third. Of two earlier runs with the fingerprint, each failed one timing check of
    a screen H72 does not change: choosing another report (one frame of 333 ms, with the server's tests running
    beside it) and the accounts arriving 40 ms after their change of screen.
    The manual check passed on 2026-12-09 in the client, on the scanner: an enrolment on a test account, whose
    placements SIFT + geometry checked above 10, with OpenCV SIFT's count listed beside the other methods on the
    stored template's screen; a combined 1:1 test on the main account under version 2, accepted at 100 points (SIFT +
    geometry's 141 pairs at the finger's cap, the face and the voice at theirs), where the account's two tests of
    2026-12-02 had been rejected; the attempt history named SIFT + geometry with its threshold, and the combined
    test's report showed version 2 with the earlier tests under the first.

## 2026-12-09: a press hint from the print's brightness

- **H73** Approved on 2026-12-09: the fingerprint's capture tells how hard the finger was pressed, from the print's
  brightness, and says how to press when the press is likely to fail.
  - Why, measured on H70's 50 verifications of days 1 and 3 against the enrolments of day 0 (one person, his own
    fingers): every one that SIFT + geometry rejected (6) came from a press far from the enrolment's. The left ring
    finger was enrolled with a very light press (brightness 208) and verified with a normal one (140 to 159); the right
    little finger was enrolled with a normal press (129) and verified with a very firm one (61 to 80). The median gap
    to the enrolment's brightness was 65 in the rejections and 26 in the passes. NFIQ 2 scored the very light prints
    59 to 73, well above its minimum of 35. By band, SIFT + geometry passed 16 of 19 verifications below 100 (median
    24 pairs), 19 of 19 from 100 to 140 (85), 6 of 9 from 140 to 180 (147) and 3 of 3 above 180 (14).
  - The measure: the print's brightness is the mean gray (0 black, 255 white) of its 16 x 16 pixel blocks with ridge
    texture, whose gray levels vary by more than 12, on the native capture; a firmer press gives a darker print. The
    quality engine returns it with NFIQ 2's score, and on its own for an image (`brightness`).
  - Enrolment: a placement is kept only when its brightness is between 90 and 180, besides NFIQ 2's minimum (H33);
    otherwise it is placed again, as for a low quality, with "The print is very dark: press more lightly" or "The
    print is very faint: press a little more firmly". The refused capture counts among the 12, and a kept one stores
    the press among its checks. Of the 42 placements of his stored enrolments, 6 were outside the range: 3 below it,
    and the 3 of the left ring finger above it.
  - 1:1 verification: the brightness never refuses a capture, and the comparison decides. After a rejection, the
    new capture's brightness is compared with that of the enrolment's capture the result shows (the stored one with
    the highest score); when they are more than 45 apart, the result says "You pressed much harder than when you
    enrolled this finger. Try again with a lighter touch." or its opposite, in place of the general hint. On H70's
    data all 6 rejections would have shown it, each advising a lighter touch.
  - The range and the gap are provisional, from one person on the HiScan PRO, and not yet an administrator's
    setting. 1:N and the combined test show no hint for now; existing enrolments are not changed.
  - Tests: 1 new engine test (a synthetic print on the glass: the empty glass is not counted, and a darker print reads
    lower), and the quality engine's own run answers the brightness, none for a blank image, and the `brightness`
    operation; 5 new server tests (an enrolment that places a very dark and a very faint print again with how to
    press, and stores the press of the kept ones; a rejected verification that advises a lighter or a firmer press,
    one near the enrolment's that says nothing, and an accepted one that is not measured); 3 new client tests (the
    enrolment's refusal for the press, and the hint after a non-match in both forms of the verification's result).
    The engines' 46 tests, the server's 480 (the four local checks with stored captures included), the client's 291,
    ruff, mypy, the type checks, the lints and the build passed.
    The offscreen check passed without engines (118 of 118) and with the fingerprint on synthetic prints (177 of
    177), whose brightness of 142 to 168 keeps them inside the range.
    The manual check passed on 2026-12-09 in the client, on the scanner, on a test account: a very firm first
    placement of the right index was placed again with the advice to press more lightly, and the enrolment kept
    three placements of brightness 113, 140 and 126, each with its press among its checks; then OpenCV SIFT, chosen
    for the check as the method that rejects more readily, rejected four of five verifications of that finger
    pressed very firmly (42, 15, 10 and 10 against 57) and accepted one (366), and after a rejection the advice on
    the press stood in place of the general hint.
    The CI run of that commit failed the server's type check on one line of the new enrolment test, which read the
    last check of every kept placement although the model allows a placement without checks; the type check had last
    run before that test was written. The test now asserts the checks first, as the other tests do. mypy, ruff and
    the fingerprint's 19 server tests pass; nothing visible changes.

## 2026-12-10: Dense CNN, a fifth fingerprint method

- **H74** Approved on 2026-12-10: Dense CNN, the research's learned dense descriptor (its decision F7, research
  commit 7071229), as a fifth fingerprint method, chosen first in 1:1 and 1:N when its engine is available. The
  pinned research version moves from 606c8d3 to 7071229.
  - Why: on H70's captures (one person on the HiScan PRO), both stages of SIFT fail across sittings: where its
    keypoints fall and how they are described. Within one sitting 18 points above chance of the keypoints come back
    and their descriptors find 29 % of the correspondences; across sittings 4 to 6 points and 3 to 6 %, while the
    geometry holds (138 of 180 pairs align). Small areas show it most: a 4.1 mm fragment of a capture verifies
    against the earlier capture whole in 87.5 % of the trials within a sitting and in 16.7 % across sittings with
    SIFT + geometry. A description learned for exactly what changes between sittings (many varied examples, as the
    supervisor proposed on 2026-12-09: a firmer or lighter press, dryness, the skin's stretch, turns) addresses it.
    A local pilot with a bar set before it ran (at least 75 % of 10.2 mm fragments across sittings and 151 of 180
    whole pairs, no different finger accepted) reached 96.5 % and 177; the research then took the method into its
    own code and evaluation (F7).
  - The method: a 64 x 64 window of the native capture (1.6 mm), turned along the local ridges, at every point of an
    8 px grid inside the print, described by a network of L2-Net and HardNet's layout trained from scratch on SD302's
    80 training subjects only; a comparison takes the probe's 16 px grid against the reference's full grid, mutual
    nearest descriptors with a spatial ratio test, and counts the inliers of one similarity transform as SIFT +
    geometry does (H71). Through the engine, describing a capture takes 0.23 s on this computer's GPU and a
    comparison 10 ms (medians of 12 of the second set's captures); a template (the grid's points and float16
    descriptors) is about 1.9 MB (1.2 to 2.7 MB on the second set's 30 captures).
  - Results: on SD302's test pairs (100 held-out subjects; the research's report, pinned by SHA-256), TAR at FAR
    0.1 % for UxV / RxV / RxJ / QxJ: Dense CNN 100.0 / 99.6 / 99.6 / 96.9 %, the research's checked SIFT (its F6, the
    rule of SIFT + geometry) 99.9 / 96.5 / 97.3 / 94.3 %, Pore CNN 98.1 / 88.9 / 95.1 / 93.4 %, OpenCV SIFT 64.7 /
    64.6 / 70.8 / 68.1 %. On H70's captures (`docs/hiscan-methods.md`), with no different finger accepted at the
    thresholds: whole captures of one finger across sittings 178 of 180 (SIFT + geometry 151), the 50 verifications
    of days 1 and 3 all accepted (45) and first in 1:N (45), and fragments across sittings 96.5 / 94.1 / 84.3 /
    59.3 % at 10.2 / 8.1 / 6.1 / 4.1 mm (60.4 / 51.1 / 28.3 / 16.7 %). The local pilot with only the information of
    500 ppi came within 2 points of the native one: most of the gain is the learned description and its training.
  - The system: the engine `engines/dense_cnn.py` runs the research's matcher in the research GPU environment and
    verifies the pin and the model's SHA-256. Its templates are made at enrolment and, for earlier enrolments, on
    first use (H38, H42); it serves 1:1 with the matched points, 1:N, the same capture again (H59), the
    administrator's threshold (H63), the reports and the history. Its threshold is 5 matched points, the highest
    score of 4,347 different-finger pairs of H70's captures and of the research's operational thresholds on SD302's
    plain pairs (RxJ 5, QxJ 4), provisional. The enrolment's check of its placements and the
    combined test stay on SIFT + geometry (H72): moving them needs their own calibration. With five method cards,
    a card tags a provisional threshold in one word and an unavailable method only as unavailable, so that the
    choice keeps to the words at rest (Light Table 3).
  - The version: between 606c8d3 and 7071229 the research changed no file of OpenCV SIFT, Pore SIFT or Pore CNN (it
    added `src/fpl3/dense` and its tests), so migration `biometric_0011` moves the fingerprint rows of `algorithm` and
    every stored template to 7071229 with Dense CNN's row. The pin names Dense CNN's model and its evaluation report,
    whose operational thresholds it checks (`methods/research_link.py`).
  - Tests: 1 new engine test (on synthetic prints, the engine's templates and scores equal the research matcher's
    own, with the counted pairs for the view, and a 500 ppi image is refused); 1 new test of the research link (a
    method's thresholds are checked against its own report); 4 new server tests (the catalog with Dense CNN, an
    enrolment that makes its templates and a 1:1 with the matched points, the templates of an earlier enrolment made
    on first use, and 1:N), and the live checks with stored captures now run the real engine; 1 new client test (the
    choice opens on Dense CNN once the server offers it, with its provisional tag). The engines' 47 tests, the
    server's 484 (the four local checks with stored captures included), the client's 292, the research link's 8, ruff, mypy, the type checks, the lints and the
    build passed; in the research repository its own tests passed (52 in the project environment, 13 in the GPU
    environment).
    The offscreen check passed without engines (118 of 118) and with the fingerprint on synthetic prints (177 of
    177, 272 screenshots without a layout finding). Its first run with the fingerprint failed one check: with five
    cards, the method's choice held 64 words at rest, above Light Table 3's 60; with the one-word tag and no
    provisional tag on an unavailable method it holds 58.
    The manual check passed on 2026-12-10 in the client, on the scanner, on the researcher's main account. The
    server's start moved the database to `biometric_0011` (183 fingerprint templates at 7071229). Dense CNN, offered
    first, accepted a verification of each of the ten fingers with 120 to 533 matched points against 5, and the left
    ring finger, whose day-0 enrolment had a very light press, with 9 and then 54; each finger's three templates were
    made on its first use, and a verification took 0.25 to 0.84 s. The left thumb's capture, compared again (H59),
    scored 533 with Dense CNN and 54 with SIFT + geometry (above 10), and stayed below the thresholds with Pore CNN
    (17 against 21), Pore SIFT (36 against 37) and OpenCV SIFT (15 against 57). A 1:N search with Dense CNN, which
    prepared the remaining enrolments (39 templates of 13 enrolments), named his left middle finger first with 60.
    An enrolment that makes Dense CNN's templates at once was left to the server's tests, which run it with the real
    engine on stored captures.

## 2026-12-10: a frame around each tile of the home

Approved on 2026-12-10, at the supervisor's suggestion of the same day: each of the home's four tiles (the
fingerprint, the face, the voice and the combined test) is framed as one card, so that its plate, its name and its
state read as one control. The frame is the method cards' line (1 px in the theme's mist, the edge's colour on hover),
and its corner is the plate's radius plus the padding, so that the two corners run together. Nothing else of the home
changes (H22's Light Table 3).

The client's tests (292), the type checks, the lint and the build passed. The offscreen check without engines passed
(118 of 118, 140 screenshots without a layout finding). The manual check passed on 2026-12-10: in the client,
the framed tiles were approved as they are.

## 2026-12-10: 1:N identification measured on SD302

- **H75** Approved on 2026-12-10: a measurement of 1:N identification on SD302's test subjects, run against the
  system itself in a separate benchmark instance (`tools/identification-benchmark/`,
  `docs/identification-benchmark.md`). H6's default that SD302 images never enter the system is withdrawn (Approved
  on 2026-12-10); its other defaults stand, and SD302 images still never enter git.
  - Why: the supervisor asked on 2026-12-10 how long the system takes to find a finger among many, and how often it
    finds the right one; the gallery on the HiScan PRO holds 13 enrolments.
  - How: `prepare.py`, in the research's project environment, takes the research's 100 test subjects (the other 100
    trained Dense CNN or chose its checkpoint), keeps 20 as strangers by the research's keyed hash, and cuts or pads
    each image to 1000 x 1000 around the print's centre without resampling. `benchmark.py`, in the server's
    environment, makes an instance as the offscreen check does (its own cluster, keys only in memory, removed at the
    end), enrols each finger of the other 80 subjects with three impressions (U and V rolled, one plain, J where
    present) through the system's own storage and engines, and sends every search through the server's API with a
    stand-in scanner: an enrolled finger's second plain impression (R or Q) signed in as its owner, a stranger's
    plain impressions signed in as another enrolled account. NFIQ 2's gate was off during the run and each probe's
    score kept, so the gate's effect is reported beside the rest. The gallery grew in stages of 10, 40 and 80
    subjects; fixed shares of the searches ran in the full gallery. Windows restarted the PC for an update during
    the run; it resumed with the gallery enrolled anew and only the missing searches (`--resume`), since every
    score is deterministic.
  - Results (Dense CNN; 714 fingers and 2,142 templates in the full gallery): 260 of 260 enrolled fingers found
    first (median score 523, lowest 25; 30 of 30 at 10 and at 40 subjects); strangers named at the threshold of 5:
    17 of 154 (11.0 %), at 7: 5 (3.2 %), at 10: none (highest 10); with the quality gate, 113 of 414 probes refused
    and 182 of 182 enrolled fingers found first among the rest. Time per search, median: 8.2 s at 276 templates,
    29.4 s at 1,056, 58.7 s at 2,142, about 27 ms per stored template. SIFT + geometry, 5 searches in the full
    gallery: 3 of 3 found first, the strangers' best 10 and 9 (not above 10), 307 s median.
  - What follows: the threshold of 5 is set for one comparison, and a search compares the probe with every stored
    template, so 1:N needs a threshold of its own set for the gallery's size; a later entry decides it. A search
    moves and parses every stored template again (about 4 ms of a comparison's 27 ms is the comparison itself), so
    the next step speeds the search up (H76, described separately).
  - Tests: the system's code is unchanged; the two tools pass the repository's lint (ruff). No manual check: nothing
    the researcher sees or uses changed.

## 2026-12-11: a faster 1:N search

- **H76** Approved on 2026-12-11: a 1:N search uses the computer it runs on, and Dense CNN's engine keeps the
  gallery's templates between searches. H41's and H42's four CPU workers and H13's engines without data between
  requests change as follows.
  - Why: H75 measured a search at about 27 ms per stored template (58.7 s at 2,142 templates), of which a
    comparison itself is about 4 ms: the rest is reading each template from the database, opening its seal and
    passing it, with the probe, to the engine, which parses both. On 2026-12-10 the researcher proposed splitting a
    search over every core and thread of the computer; measured on 150 SD302 templates kept in one process, a
    Dense CNN comparison takes 3.3 ms in one thread and 2.5 ms in four, with no gain at eight, while its scores stay
    exactly the research's.
  - The CPU methods (OpenCV SIFT, SIFT + geometry, Pore SIFT): one search worker per logical processor of the
    computer less two (the server, the database and the client), at least one (`fingerprint.machine_workers`; 22 on
    the researcher's PC); the workers start together, and each takes the next stored template as soon as it is free
    instead of waiting for a round of four. The tests keep four.
  - Dense CNN: its engine keeps the templates of the 1:N gallery between searches, by the server's template id, on
    the GPU while 2 GB stay free and in the processor's memory otherwise, never on disk; a search sends the probe
    once with the ids to compare, the engine names those it lacks, and the server opens and hands over only those.
    The engine compares in four threads, each on its own CUDA stream, with the research's own comparison, so every
    score equals `compare`'s. A search marks the templates it uses and its end drops the rest (a replaced or deleted
    enrolment's); a restarted engine is handed the gallery again. This amends H13 for this engine only. Pore CNN
    keeps H39's search, its comparisons being 0.5 ms.
  - Results, with H75's tool in the same full gallery (80 subjects, 714 fingers, 2,142 templates; 60 Dense CNN
    searches, 40 of enrolled fingers and 20 of strangers, and 5 with SIFT + geometry): a Dense CNN search took 3.1 s
    (median; at most 4.5 s) against H75's 58.7 s, after a first search of 28.7 s that handed the whole gallery to the
    engine; all 60 scores equal H75's for the same probes, and 40 of 40 enrolled fingers were found first. SIFT +
    geometry took 132 s (median) against 307 s, with 22 workers.
  - Tests: 3 new server tests (a 1:N search hands Dense CNN's engine the gallery once and drops what a search no
    longer uses; a restarted engine is handed it again; the workers follow the computer), the identification test's
    progress after the new rounds, and 1 new engine test (the kept gallery's scores equal `compare`'s in one thread
    and in four, and a search's end drops what it did not use). The engines' 48 tests, the server's 487 (the four
    local checks with stored captures included), ruff and mypy passed; the client is unchanged.
    The offscreen check with the fingerprint on synthetic prints passed (177 of 177), its 1:N with the computer's
    workers.
    The manual check passed on 2026-12-11 in the client, on the researcher's main account (39 templates): a 1:N
    search with Dense CNN found his left ring finger first with 47 points in 1.4 s, the first search handing the
    gallery to the engine, and with a new capture 97 points in 0.57 s. SIFT + geometry, comparing the same
    captures again (H59), named none above its threshold of 10 (7 and 8 points); that finger's enrolment was made
    with a very light press (H73).
  - Since 2026-12-11, a change whose only visible effect is speed, checked end to end by a benchmark against the
    system itself (as H75's tool does), needs no manual check, as tooling and documentation do (2026-11-15).

## 2026-12-11: Dense CNN's window of 128

- **H77** Approved on 2026-12-11: Dense CNN with the research's window of 128 (its decision F8, research commit
  0e6a1d5), a probe described at the points a comparison reads, and one threshold for 1:1 and 1:N set by H75's
  benchmark. The pinned research version moves from 7071229 to 0e6a1d5.
  - Why: on 2026-12-10 the supervisor asked whether the window's size could be a parameter, to show that 64 x 64 is
    the best or that a wider window does better. The research trained windows of 32, 64 and 128 with F7's recipe
    (each doubling adds one stride-2 convolution, so that the native 1000 ppi is kept) and chose 128 on SD302's
    validation subjects (top-1 94.7 %, FPR95 0.012 %, against 89.0 % and 0.259 % for 64). On SD302's test pairs it
    equals 64: TAR at FAR 0.1 % 100.0 / 99.6 / 99.6 / 96.9 % for UxV / RxV / RxJ / QxJ, the paired intervals of the
    difference containing 0. On H70's captures (one person on the HiScan PRO) it keeps more across sittings: all 180
    whole pairs (178 with 64) and 100 / 99.4 / 96.3 / 66.7 % of the 10.2 / 8.1 / 6.1 / 4.1 mm fragments (96.5 /
    94.1 / 84.3 / 59.3 %); its one loss is the smallest fragment within one sitting, 92.1 % against 98.6 %
    (`docs/hiscan-methods.md`).
  - The time: describing a capture takes about three times as long with 128 (653 against 207 ms on the second set's
    captures). A comparison reads only the probe's points of the 16 px grid, so a probe is now described at those
    points only (the research's F8): 204 ms with 128, with equal scores in all 3,600 comparisons of 60 R and 60 J
    SD302 test images and all 870 of the second set's 30 captures. A comparison takes the same time (2.06 against
    1.99 ms, the median of 552 pairs) and a template keeps its size, so 1:1 and 1:N take what they took with 64; an
    enrolment's three full descriptions take about 1.3 s more. Wider windows (256, 512) and networks of whole
    prints were set aside until more people are captured: SD302's misses at FAR 0.1 % are 16 for both windows, 14 of
    them the same pairs and 11 two subjects' J prints that no method accepts, and every whole pair on the HiScan PRO
    is accepted, so no data at hand could show a further gain.
  - The threshold: different-finger scores run higher with the wider window (SD302's ordinary test impostors reach 26
    with 128, against 9 with 64), so H74's threshold of 5 cannot stay; the research's operational thresholds from its
    validation subjects are 10 (RxJ) and 11 (QxJ), and the highest of the 2,997 different-finger pairs of H70's
    captures is 13. A search compares the probe with every stored template, and H75 found strangers named at a single
    comparison's threshold, so one threshold serves both: 27, the highest score of the 308 strangers' searches of
    H75's benchmark run again with 128 over 2,142 templates, provisional (13 would have named 83 of them). Above 27,
    Dense CNN accepts 99.10 % of SD302's 2,109 same-finger test pairs (99.24 % above 13) and 2 of its 208,791
    different-subject pairs, two QxJ pairs that very likely join one finger filed under two subjects; on H70's
    captures all 180 whole pairs across sittings, all 72 within one sitting and the 50 verifications of days 1 and 3
    (the lowest scoring 253), and 100 / 97.8 / 93.0 / 41.7 % of the fragments across sittings.
  - Results of H75's benchmark with 128 (`docs/identification-benchmark.md`; the same plan and full gallery, 80
    subjects, 714 fingers and 2,142 templates, and every search: 519 of enrolled fingers and 308 of strangers): 519
    of 519 enrolled fingers found first, with no tie (median score 774, lowest 46); strangers named above 13 / 20 /
    25 / 27: 83 / 11 / 1 / 0; with the quality gate, 208 of the 827 probes refused and 376 of 376 enrolled fingers
    found first among the rest; a search took 3.06 s (median; 95th 4.25 s) after a first one of 29.8 s that handed
    the gallery to the engine, as with 64 after H76.
  - The system: the engine's `extract` takes `probe`, which 1:1, 1:N, the same capture again (H59) and the combined
    test send for the capture they compare; enrolment and the templates made on first use keep the full grid, and a
    probe's template is never stored. Migration `biometric_0012` moves the fingerprint rows and the templates of
    OpenCV SIFT, Pore SIFT and Pore CNN to 0e6a1d5 (between the two commits the research changed only
    `src/fpl3/dense` and its tests), deletes Dense CNN's templates, which the 64 window's network made, so that each
    enrolment's are made again on first use (about 2 s at a finger's first verification), keeps the attempts Dense
    CNN decided, and sets its threshold, 27, and its origin, provisional. The pin names the 128 window's model and
    F8's report, whose operational thresholds it checks. The client's figures stay (the same test results and
    times); the origin of the threshold follows, and a search's time per stored template, stale since H76, reads
    about 1.5 ms. The benchmark's summary adds the thresholds 13, 25 and 40.
  - Tests: 2 new server tests (only a capture compared as the probe is described as one, whether its
    references were made at enrolment or on first use; `biometric_0012` down and up again: Dense CNN's templates
    deleted and made again on first use, the other templates and rows moved, the threshold set), and the catalog's
    and the local checks' thresholds; the engine's test extended (a probe's template holds the 16 px grid only and
    scores as the whole one; a probe flag that is not a boolean is refused). The engines' 48 tests, the server's 489
    (the four local checks with stored captures included), the research link's 8, the client's 292, ruff, mypy, the
    type checks, the lint and the build passed; in the research repository its tests passed (59 in the project
    environment, 10 in the GPU environment, 7 of them new since F7: each side's network, the side read back from saved
    weights, and a probe that scores as its whole grid).
    The offscreen check passed without engines (118 of 118, 140 screenshots without a layout finding) and
    with the fingerprint on synthetic prints (177 of 177).
    The manual check passed on 2026-12-12 in the client, on the scanner, on the researcher's main account. The
    server's start moved the database to `biometric_0012` (183 fingerprint templates at 0e6a1d5), and Dense CNN's 39
    templates of 13 enrolments were made again on first use. With its threshold of 27, Dense CNN accepted a
    verification of the left little finger with 135 points and rejected two captures of another finger (0 and 2
    points); eleven 1:N searches over the 39 templates each named his own finger first, all ten fingers among them,
    with 50 to 1,486 points and 0.34 to 0.76 s of processing.

## 2026-12-12: animated stories of how the fingerprint methods work

- **H78** Approved on 2026-12-12: an animated story of how each of the five fingerprint methods works, opened from the
  method's card, with a chapter on training for the two learned methods (Pore CNN and Dense CNN), built one stage at a
  time; each stage has its line below.
  - Why: on 2026-12-10 the supervisor asked for animated explanations of the methods and their training, clear and
    interesting for a curious first-time viewer; on 2026-12-12 the scope was widened to the five methods the client
    offers.
  - Rules: every element shown as data is computed with the pinned research code or the system's engines on synthetic
    prints only (no SD302 image and no capture of a person enters a story, its data or git), at the native 1000 ppi;
    the score a story ends on is the score the engine gives the same pair, which the builder asserts; each count is said
    against its own method's threshold, the server's; what only illustrates (the camera, the moves between computed
    states, the order of a wave) is named in each scene's details. Both languages and both themes are complete, and
    reduced motion tells each scene in key moments changed by fades. A story plays by itself and pauses while its
    details are open or the window is hidden; Space pauses, the arrows go to the scene before or after (mirrored in
    Hebrew), the rail goes to any scene and Escape closes.
  - The stages: OpenCV SIFT and SIFT + geometry, with the shared story engine; then Dense CNN and the two pore methods
    (Pore SIFT and Pore CNN), in an order set before each stage; last, the comparison of the five on one pair. Each
    stage passes a visual direction, a storyboard and a representative scene in the client before its full stories.
    Further visual polish and the wording are kept for one pass once all five stories exist (2026-12-12).
  - Stage 1, OpenCV SIFT and SIFT + geometry (approved on 2026-12-12): one story for each method, assembled from shared
    scenes (approved on 2026-12-12 in place of the storyboard's single story for both), eight scenes each: the same
    finger in two sittings; spots at every scale (7,040 in the stored print); one spot's direction (148 degrees, from
    its vote on 36 directions) and its 128 numbers, equal to those the engine stored; which spots pair at all (the ratio
    0.7, or 0.8 with each spot picking the other: 813 look-alikes, 534 chosen both ways); then each method's own way of
    counting: OpenCV SIFT's one bend of the whole print (145 pairs within 5 pixels, above its threshold of 57) and,
    against another finger, a bend that folds the print into a patch (6 pairs); SIFT + geometry's trials of one turn,
    scale and shift (12 drawn with a fixed seed, then the engine's pose: 216 pairs within 20 pixels, above its threshold
    of 10) and, against another finger, no pose that keeps a finger's size (0 pairs). The closing scene quotes H71's
    counts on one person's captures from different days (12 and 149 of 180) and opens the other method's story at its
    first scene of its own. The stories last 76.0 s (OpenCV SIFT) and 85.8 s (SIFT + geometry). The example follows a
    rule fixed before any method's result: synthetic set C, finger 3 in two sittings and finger 5 as the other finger;
    its scores lie at the 31st (OpenCV SIFT) and 35th (SIFT + geometry) percentile of 90 synthetic pairs across
    sittings. The synthetic second sitting does not reproduce the drop across real sittings (OpenCV SIFT accepts 78 of
    90 synthetic pairs, against 12 of 180 real ones), so the stories show each method's mechanism on the synthetic pair
    and tell the lesson between sittings with H71's real counts, labelled as such.
  - The system: the client's story engine (`client/src/renderer/src/stories/`: one clock for a story, each scene drawn
    from its time on a Canvas 2D stage, an exact crossing between scenes, a jump from a control fading from the picture
    shown, the data loaded when a story opens); the entry in the details of the OpenCV SIFT and SIFT + geometry cards;
    the texts in both languages; and the builder `tools/method-stories/sift.py` with `sift_replica.py`, which replays
    OpenCV 4.13's orientation vote and descriptor and is asserted equal to OpenCV's angle and all 128 values. The data
    (`stories/sift/data/`, about 1.9 MB: `story.json` and 17 display images of the synthetic prints) enters git through
    an exception in `.gitignore`.
  - Review: before the stage was shown, both stories were reviewed scene by scene and change by change, with every frame
    drawn at its exact time and the change between frames measured; that round fixed, among others, a resize of the
    stage at every change of scene and lines clipped while the plates moved.
  - Tests: 11 new client tests (the story clock, the scenes' bounds, the matching frames) and a new step of the offscreen
    check. The client's 303 tests, the type checks, the lint, the build and ruff passed.
    The offscreen check passed without engines (131 of 131, the 13 of the stories' step included: the data a chunk of
    its own, loaded when a story opens; the first frame in 0.45 s; each scene within the words at rest and fitting
    1024 x 680; a pause, jumps from the pointer and the keyboard, reduced motion, the count of 145 against the server's
    threshold of 57, Escape with the focus back on the card, and the sibling's story; 144 screenshots without a layout
    finding).
    The manual check passed on 2026-12-12 in the client: both stories, watched through after the review round.
  - The order of the next stages (approved on 2026-12-13): the two pore methods (Pore SIFT and Pore CNN) come next and
    Dense CNN after them, so that the stories follow the research's development: keypoints the image picks, then
    sweat pores with SIFT's description and with a learned one, then a learned description at every point of a grid.
    The offscreen check's story step adds one check, that the stage keeps one size through every scene and every
    change of scene (the resize that the review round fixed); without engines it passed, 132 of 132.
  - Stage 2, Pore SIFT and Pore CNN (the visual direction and the storyboard approved on 2026-12-13, with the decisions
    below): one story for each method from shared scenes, on the same synthetic pair as stage 1. Shared: the stored print
    down to its native pixels, where a lens shows the same skin at 500 ppi; the survey detector's probability (drawn
    from 10 % up; a network of eight convolutional layers published trained with the survey of pore detection, which
    the research did not train) and its spots (1,333 in the stored print, 1,309 in the new capture). Pore SIFT's own scenes: SIFT's
    tally of edge directions around one pore in 16 squares of 0.15 mm, not turned, and its 128 numbers, equal to those
    the engine stored (on 326 pores of this print the 3 pixels around the pore carry a median of 5.22 % of the tally,
    about what a disc of that size carries anywhere, 5.07 %: the description is mostly the ridge around the pore); the
    rule that a pair counts only when each side picks the other under 0.7 (the pore the story follows is let go at
    0.713 although its nearest is its twin); its count (121 pairs: 81 at the same spot of skin, 21 of them real pores
    of the generator found twice) and another finger (44, above the provisional threshold of 37). Pore CNN's own scenes:
    a window of 0.81 mm through the network's layers to 128 numbers; the model before its training (143 of 480 spots
    pick out their twin); its examples, from the research's registration of the pair (1,281 window pairs, 1,276 at the
    right spot by the generator); one training round on eight of those windows, linked to their places on the prints,
    shown through saved states of a repeat of the training (an 8 x 8 grid of likeness and a ruler of one row's twin and
    nearest stranger), with the model the system uses last; the pairs it counts on the example through the same states
    (53 at the same spot of skin before the training, 149 with the system's model, their share staying about 84 %); the
    research's training record (validation EER from 3.0 % at round 1,000 to 0.50 % at round 7,000, the state kept); its
    count (177 pairs: 149 at the same spot of skin, 38 of them real pores) and another finger (35, above the provisional
    threshold of 21). Both stories close on one comparison (the same pores and the same rule, two descriptions, with
    the research's true accepts on SD302 plain vs plain test pairs at FAR 0.1 %, RxJ: 77.9 % and 95.1 %) and open the
    other's story. The example's counts lie at the 81.7th (Pore SIFT) and 78.9th (Pore CNN) percentile of 90 synthetic
    pairs across sittings. Pore SIFT's story lasts 71.0 s, Pore CNN's 105.0 s, longer than the stories' guideline for
    its chapter on training.
  - The decisions of 2026-12-13: another finger is shown as it is, passing both thresholds; the generator's pores,
    replayed through each placement, are drawn as computed, so that a real pore found twice is told apart from the same
    spot of skin and from a chance look-alike (the methods never see them); results on HiScan PRO captures only as
    already published; and a repeat of the research's second training of Pore CNN with its states saved, in a separate
    folder outside both repositories, the model the system uses unchanged. The repeat's start rebuilds bit for bit; its
    path does not repeat on this GPU (two runs of 100 rounds from the same start end at losses of 0.7713 and 0.7787),
    and its best validation error, 0.50 %, came at round 9,000 instead of 7,000; the story names its states a repeat of
    the training, round 0 the model before its training, and draws the repeat's record beside the original's.
  - The system: the story engine takes a second kind of data (`client/src/renderer/src/stories/pores/`), the texts in
    both languages, the entry in the Pore SIFT and Pore CNN cards' details, and the builder
    `tools/method-stories/pores.py` with `pores_sift.py` and `pores_cnn.py`, which run the engines' own code and assert
    every count equal to the engine's score (data about 1.1 MB, under the same `.gitignore` exception).
  - Review: before the stage was shown, both stories were measured frame by frame in both languages and themes, at
    1280 x 820 and 1024 x 680 and with reduced motion, until only designed events remained (counters stepping by one,
    and the plates' edges crossing a pixel row as they rise); that round fixed, among others, values appearing in one
    frame, labels and figures swapping between network states within a few frames, crisp windows that flickered as they
    slid, hundreds of overlapping links stepping together as they faded, and changes of scene that dissolved one picture
    into an unrelated one (a window now returns to its print, the pore's close view hands its window and its numbers to
    the next scene, and a scene with nothing to pass on clears the stage first). Both stories then played in real time
    without a frame slower than 34 ms.
  - Tests: 5 new client tests (the scenes shared and their own, the clock, the counts equal to the engines' with their
    pairs, every scene's sentence and details in both languages). The client's 308 tests, the type checks, the lint,
    the build and ruff passed. The builder, run again, wrote the same data, file for file.
    The offscreen check passed without engines (143 of 143, the 11 of the pore stories' step included: their data a
    chunk of its own; Pore CNN's first frame in 0.46 s; each scene of both stories within the words at rest and fitting
    1024 x 680; one size of the stage through every scene and change of scene; the counts of 177 and 121 against the
    server's thresholds of 21 and 37; the sibling's story; nothing on the console).
    The manual check passed on 2026-12-13 in the client: both stories, watched through; the animations, the
    demonstrations and the changes of scene ran smoothly.
  - Stage 2, corrections (2026-12-13), checked against the research's code and records after the stage was published:
    the share of the 3 pixels around a pore in Pore SIFT's tally (5.22 %) is about the share that SIFT's weighting
    alone gives them (5.07 %), not what a disc of that size carries anywhere: the pore itself does not stand out. The
    training's loss takes, for each twin, the nearest stranger still farther than the twin (or the farthest, when none
    is), as the research's semi-hard loss does; the story's details said "the nearest stranger". The details of the
    other finger quoted the research on SD302 without a source; they now say that on one person's real captures a
    different finger reached 37, where the threshold sits (H10).

## 2026-12-14: checks that run for what changed

- **H79** Approved on 2026-12-14: each check on GitHub's runners runs only when a file it covers has changed since
  the last run on `main` that passed, so a push that changes only the client no longer waits for the server's tests.
  H23's workflow changes as follows.
  - Why: the run of the pore stories' push (3ef650a) took 25 minutes, nearly all of them the server's 489 tests, each
    with a throwaway PostgreSQL cluster (its two locked environments, ruff and mypy take about a minute), although
    that push changed no file of the server; the client's job took about a minute, the offscreen check four and the
    scanner's half a minute.
  - How: a first job lists the files changed since the commit of the last run on `main` that passed, so a cancelled
    or failed run's changes are checked again; with no such commit, an unknown one, a change of the workflow itself,
    or a run started by hand, every check runs. The client's checks run for `client/` and `tools/client-check/`;
    ruff, now in its own job, for any Python file, `ruff.toml` and the server's lock; the server's mypy and tests for
    `server/`, `engines/`, `methods/` and `environments/`; the offscreen check for the client, the server, `methods/`,
    `environments/` and `tools/client-check/`; the scanner's for `scanner/`. A skipped job counts as passed, so the
    Checks badge keeps its meaning, and a push that changes only documentation still starts nothing.
  - Checked: the first job's script, run locally over seven ranges of this repository's history. The pore stories'
    push would run the client's, ruff's and the offscreen checks, without the server and the scanner; its correction
    (6ccc93e) the client's and the offscreen checks; H76's server change ruff's, the server's and the offscreen
    checks; and a change of the workflow, no passing run, an unknown commit or a run by hand all of them.
  - A change of the continuous integration, without a manual check (2026-11-15).
  - A correction (2026-12-14): the server's tests share one throwaway PostgreSQL cluster for the whole run, and each
    test that needs the databases gets both made afresh from their templates; there is no cluster for each test.

## 2026-12-14: the server's tests in parallel parts

- **H80** Approved on 2026-12-14: the server's tests run on GitHub's runners in eight balanced parts at once, and
  their throwaway cluster no longer waits for the disk. H79's server job changes as follows.
  - Why: the server's job took 25 to 30 minutes, nearly all of it the 489 tests one after another on one runner.
  - Measured first, on the project's PC: the whole suite took 650 s, and 429 s of it was the tests' setup, a fresh
    copy of both databases for each test, flushed to disk each time; the tests themselves took 215 s, and no test took
    more than 3.4 s. The throwaway cluster now runs without fsync, synchronous commit and full page writes, and copies
    its template databases by plain file copy (PostgreSQL 16's FILE_COPY): the suite takes 412 s (a 66-test sample,
    101 s before, 79 s without fsync, 66 s with both). Nothing in that cluster outlives the run, and the server's own
    code is unchanged.
  - Independence, checked before splitting: no fixture is shared between tests but the session's cluster (one per
    process, so one per part), no test writes an environment variable, and the server keeps no module-level cache;
    the whole suite passed in reverse order (`MBS_TEST_ORDER=reverse`), and each of the eight parts passed alone.
  - The split (`server/tests/conftest.py`, `MBS_SHARD=k/N`): each test weighs its measured seconds
    (`server/tests/durations.json`), the heaviest are placed first, each on the lightest part so far, ties by name, so
    every part computes the same split; together the parts hold each of the 489 tests exactly once (checked). Each
    part prints its tests' times, from which that file is refreshed. Eight parts, because a part's fixed cost on the
    runner is about two minutes (its environments and its cluster) and beyond eight the server's parts end no sooner
    than the offscreen check (about 4.5 minutes), which runs whenever the server changes; a run then uses at most 13
    of the free plan's 20 concurrent jobs. mypy moved to the Lint job.
  - A change of the continuous integration and its tests' setup, without a manual check (2026-11-15).
  - Result: its first run (5597350, every job, the workflow having changed) took 4 minutes 16 seconds against 30
    before; the eight server parts took 1.9 to 3.4 minutes each, all ending before the offscreen check (3.9 minutes).
  - Six parts since that run (2026-12-14): by the runners' own times (519 s of tests in all, which
    `server/tests/durations.json` now holds, and a part's two environments taking 50 to 96 s), six parts are the
    fewest whose longest part, about 3.5 minutes even with the slowest environments seen, still ends before the
    offscreen check; five would leave it seconds, and eight only add runners. A run now uses at most 11 concurrent
    jobs; each of the six parts passed alone on the project's PC (73 to 76 s).
  - Result with six parts (10c7f0a, every job, the workflow having changed): all 11 jobs passed in 5 minutes 11
    seconds; the six server parts took 2.4 to 3.7 minutes each and all ended before the offscreen check, the last job
    (4 minutes 48 seconds this time).
