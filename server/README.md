# Server (increments 1 to 5 of H20, and increment 6 in part)

The FastAPI server of the system: the local PostgreSQL cluster, the key file, registration with the
national ID and the mobile phone, sign-in, password recovery, roles and the accounts part of the
administration (H3, H11, H12, H14, H19, H29 to H32), fingerprint enrolment (H33)
and 1:1 verification with OpenCV SIFT, Pore SIFT and Pore CNN
(H35, H38, H39) and 1:N identification (H41, H42) with all three methods, and face enrolment (H48),
1:1 verification (H49) and 1:N identification (H50), also from image files (H51), and voice enrolment
(H54), 1:1 verification (H55) and 1:N identification (H56), also from recording files (H57), the
combined test of every enrolled modality (H60) and the administration's attempt history (H61), reports
(H62), the methods' thresholds (H63), the combined test's policy versions (H64), deleting attempts from the
history (H65) and deleting accounts (H66). The client starts and stops it (H67). It runs
with the `multimodal-server` environment and
starts PostgreSQL from the `multimodal-postgres` environment (`environments/`); the face engine runs in
`multimodal-face` and the voice engine in `multimodal-voice`.

```powershell
conda create --override-channels -c conda-forge -n multimodal-server --file environments/server-win-64.lock
conda create --override-channels -c conda-forge -n multimodal-postgres --file environments/postgres-win-64.lock
conda create --override-channels -c conda-forge -n multimodal-face --file environments/face-win-64.lock   # and the two models: engines/README.md
conda create --override-channels -c conda-forge -n multimodal-voice --file environments/voice-win-64.lock # with voice-pip.txt and the model: engines/README.md
cd server
$python = '<conda envs>\multimodal-server\python.exe'
& $python -m mbs setup        # key file, local/server.toml, cluster, both databases (safe to rerun)
& $python -m mbs create-admin --username <name> --email <address>   # prints a one-time password
& $python -m mbs serve        # the API on 127.0.0.1; starts and stops PostgreSQL with it
                              # the client starts it itself: serve --stop-when-stdin-closes (H67)
& $python -m mbs db status    # or start / stop
& $python -m pytest           # 489 tests against a throwaway cluster (four need MBS_LIVE_CAPTURES); MBS_SHARD=k/N
                              # runs the k-th of N balanced parts, MBS_TEST_ORDER=reverse the reverse order (H80)
& $python -m mypy             # type checks of mbs/ and tests/ (pyproject.toml)
& '<conda envs>\multimodal-server\Library\bin\ruff.exe' check ..   # lint of all the system's Python (../ruff.toml)
```

## Machine settings

`setup` writes the git-ignored `local/server.toml` with this machine's defaults:

| Setting | Default |
| --- | --- |
| `postgres_bin` | `Library/bin` of the `multimodal-postgres` environment |
| `data_dir` | `local/postgres/data` |
| `database_port` | 55432, on localhost only |
| `key_file` | `%LOCALAPPDATA%\multimodal-biometric-system\keys.json` |
| `server_port` | 55433, on 127.0.0.1 only |
| `server_python` | the `python.exe` that ran `setup`: the client starts the server with it (H67); `setup` adds it to a file written before |
| `scanner_driver_dir` | none: the supplied `fx_hs_windows_10_driver_v3.3` folder (H8), for fingerprint enrolment |
| `scanner_exe` | `scanner/ScannerCapture/bin/Release/net48/ScannerCapture.exe`, built from `scanner/` |
| `nfiq2_bin` | `local/nfiq2/2.3.0-fix/bin` when it holds `Nfiq2Api.dll`: the NFIQ 2 build of `engines/README.md` |
| `face_python` | `python.exe` of the `multimodal-face` environment beside the server's, when it exists (H48) |
| `face_models` | `local/models/face` when it exists: YuNet and SFace, pinned by SHA-256 (`engines/README.md`) |
| `voice_python` | `python.exe` of the `multimodal-voice` environment beside the server's, when it exists (H54) |
| `voice_models` | `local/models/voice` when it exists: the five files of ECAPA-TDNN, pinned by SHA-256 (`engines/README.md`) |

Fingerprint enrolment also needs the research project environment of `local/research.toml` (H10),
which runs the engines (`engines/`). Without any of these the server runs as before, says at its start
what is missing, and answers enrolment requests with `fingerprint_unavailable`. The face settings fall back
to their defaults when `local/server.toml` does not name them; without them the face routes answer
`face_unavailable`. The voice settings do the same, and without them the voice routes answer
`voice_unavailable`.

## Keys and data

- **Key file** (H14): created once by `setup` and never replaced. Inherited permissions are removed and
  only the current Windows user has access, to the file and to its folder. It holds a master secret
  per key version, the HMAC key of national IDs and the database passwords. Keep a backup copy: without
  it nothing stored can be read or linked to its accounts.
- **Databases** (H4, H19): `mbs_accounts` and `mbs_biometric`, each owned by its own login role and
  closed to every other role; pgvector is installed in the biometric one. PostgreSQL listens on
  localhost, takes SCRAM passwords and runs under the user's account through `pg_ctl`.
- **National ID** (H3): checked by its check digit, kept only as HMAC-SHA256, never logged. A second
  account with the same ID is refused.
- **Identity link** (H3, H14): each user account has a random subject in the biometric database; the
  link is the subject identifier sealed with AES-256-GCM under a key derived by HKDF-SHA256 from the
  current master secret, a random salt per record and the label `mbs/identity-link/v1`. Each sealed
  value records its key version and is bound to its account as associated data.
- **Passwords** (H14, H30): Argon2id (3 passes, 4 lanes, 64 MiB, 128-bit salt, 256-bit tag) as PHC
  strings, after NFKC normalisation; 8 to 32 characters with at least one uppercase letter and one
  digit. Passwords set before H30 keep working until they are changed.
- **Mobile phone** (H29): kept in E.164 form and unique; 05X-XXXXXXX is read as an Israeli mobile.
- **Language** (H31): `en` (the default) or `he` per account, from registration, a sign-in that names
  one, or the settings.
- **Password recovery** (H32): a link by SMS or email, with a random token stored only as SHA-256,
  working once and for 30 minutes; the same answer whether the details belong to an account or not,
  at most one message per account a minute, and every session signed out after the change. Until a
  provider is chosen, each message is an HTML page in the git-ignored `local/outbox/`; the server's
  window names the new file, whose `mbs://` link opens the client.
- **Sessions** (H14): random tokens, stored only as SHA-256; they end after 30 minutes without use
  and 12 hours at most. Changing a password signs the account's other sessions out.
- **Fingerprint enrolment** (H15, H25, H33): the three kept captures of a finger are sealed in
  `sample` under the label `mbs/sample/v1`, bound to the sample and its subject, and their OpenCV SIFT
  templates in `template` under `mbs/template/v1`, bound to the template, its subject and its
  algorithm. Only the engines read templates; the template screen gets its data once, from memory,
  before sealing. A new enrolment of the same finger replaces the old one, which stays.
- **Sign-in** (H14): email or username, the same answer for an unknown name and a wrong password.
  After five failures for one name, each further try waits 2, 4, 8 ... seconds, at most five
  minutes (in memory: one server process on one PC, H11).

## Roles (H12)

- Every route declares who may call it; a route without a declaration is refused, and the check runs
  on the server for every request. A test fails if a route has no declaration.
- User accounts register in the client. Administrator accounts are separate: no national ID, no
  subject. The first comes from `create-admin`, further ones from an administrator in the client; each
  starts with a one-time password and can do nothing else until it is replaced.
- Creating an administrator and disabling or enabling an account ask for the administrator's password
  again and enter the audit log, which a database trigger keeps insert-only. A disabled account
  loses its sessions and cannot sign in; the last active administrator cannot be disabled.

## API

`mbs/api.py` assembles the routes of each area in `mbs/routes/` (`account`, `fingerprints`, `faces`,
`voices`, `administration`), each with its request models; who may call a route is declared on it and
checked on every request by `mbs/routes/policy.py`, the application's own dependency (H12).

| Route | Who | Purpose |
| --- | --- | --- |
| `GET /api/health` | anyone | the server answers |
| `POST /api/register` | anyone | a user account |
| `POST /api/login`, `POST /api/logout` | anyone, signed in | a session (`Authorization: Bearer <token>`) |
| `GET /api/me`, `POST /api/me/password` | signed in | the account and its enrolments; a new password |
| `POST /api/me/theme`, `POST /api/me/language` | signed in | the account's theme (H24) and language (H31) |
| `POST /api/me/delete` | user | deletes the user's own account with its biometric data (`{"password"}`; H66) |
| `POST /api/password-reset` | anyone | a recovery link by SMS or email (H32), answered 202 either way |
| `POST /api/password-reset/check`, `POST /api/password-reset/complete` | anyone with a link | whether the link works; the new password |
| `POST /api/fingerprint/enrolments` | user | enrol a finger (`{"finger": 1-10}`); the answer is a stream of JSON lines, one event each (`started`, `place`, `kept`, `rejected`, `lift`, `another_placement`, then `saved` or `failed`); closing it cancels the enrolment (H33) |
| `DELETE /api/fingerprint/fingers/{finger}` | user | delete a finger's current and replaced enrolments, their captures, templates and verification attempts with their probes (H34, H35); 404 when it is not enrolled |
| `POST /api/fingerprint/verifications` | user | verify the chosen finger (`{"finger": 1-10, "algorithm": "opencv-sift"}`) against the selected method's three current templates, with H33 quality checks. Streamed events end in `verified` or `failed` (H35, H38) |
| `GET /api/fingerprint/methods` | user | implemented methods with their threshold, origin, provisional flag and local availability (H38) |
| `POST /api/fingerprint/identifications` | user | identify a new fingerprint against current active enrolments using `opencv-sift` (default), `pore-sift` or `learned-pore`, with streamed progress ending in `identified` or `failed` (H41, H42) |
| `GET /api/face/method` | user | SFace's threshold, its origin, whether the face engine is set up, and the enrolment's rules (H48) |
| `POST /api/face/detect` | user | the faces of one small frame of the live view (`{"image": base64}`, at most 1 MB): boxes, landmarks and scores; nothing is kept |
| `POST /api/face/checks` | user | one taken image (a PNG of the camera's frame, at most 8 MB): its checks and, when it passes, its aligned face; nothing is kept |
| `POST /api/face/enrolments` | user | three to six taken images with their times, in order: 201 `saved` when three match each other, otherwise 200 `another`, or `failed` after six |
| `POST /api/face/verifications` | user | verify the face with one taken image (H49): `rejected` with its checks and no attempt, or `verified` with the three scores, the decision and the two aligned faces, sent after the attempt is saved; 409 `not_enrolled` before an enrolment |
| `POST /api/face/identifications` | user | identify the face with one taken image (H50): `rejected` with its checks and no attempt, or `identified` with the five leading enrolments (the caller's own marked, others anonymous), the tie count, the gallery's size and, when the caller's enrolment is among the five, the two aligned faces, sent after the attempt is saved; 409 `not_enrolled` before an enrolment, 409 `gallery_changed` when the gallery changed during the search |
| `DELETE /api/face/enrolment` | user | delete the face's current and replaced enrolments with their images, embeddings and verification attempts; identification attempts stay, without the link; 404 when it is not enrolled |
| `GET /api/voice/method` | user | ECAPA-TDNN's threshold, its origin, whether the voice engine is set up, and the rules of an enrolment and its recordings (H54) |
| `POST /api/voice/checks` | user | one recording (`{"recording": base64}`, a WAV of 16 kHz, one channel and 16-bit PCM, at most 1 MB): its checks; nothing is kept |
| `POST /api/voice/enrolments` | user | three to six recordings with their times, in order: 201 `saved` when three match each other, otherwise 200 `another`, or `failed` after six |
| `POST /api/voice/verifications` | user | verify the voice with one recording from the microphone or a file (H55, H57): `rejected` with its checks and no attempt, or `verified` with the three scores, the decision and the closest enrolled recording (a WAV, the caller's own), sent after the attempt is saved; 409 `not_enrolled` before an enrolment |
| `POST /api/voice/identifications` | user | identify the voice with one recording from the microphone or a file (H56, H57): `rejected` with its checks and no attempt, or `identified` with the five leading enrolments (the caller's own marked, others anonymous), the tie count, the gallery's size and, when the caller's enrolment is among the five, its closest enrolled recording (a WAV), sent after the attempt is saved; 409 `not_enrolled` before an enrolment, 409 `gallery_changed` when the gallery changed during the search |
| `DELETE /api/voice/enrolment` | user | delete the voice's current and replaced enrolments with their recordings, embeddings and verification attempts; identification attempts stay, without the link; 404 when it is not enrolled |
| `GET /api/admin/accounts`, `POST /api/admin/accounts/{id}/status` | administrator | accounts; disable or enable |
| `POST /api/admin/accounts/{id}/delete` | administrator | deletes a user account with its biometric data (`{"password"}`; 409 `administrator_account`; audited, H66) |
| `POST /api/admin/administrators`, `GET /api/admin/audit` | administrator | a new administrator; the audit log |
| `POST /api/admin/attempts/search` | administrator | the attempt history: filters in the body, 50 rows a page after the last one read (H61) |
| `POST /api/admin/attempts/delete` | administrator | deletes one row of the history, an attempt of its own or a combined test with its comparisons, each with its sealed sample (`{"password", "kind", "id"}`; 404 `no_such_attempt`; audited, H65) |
| `POST /api/admin/attempts/delete-matching` | administrator | deletes every row the history's filters match while they match the number seen (the filters, `password` and `expected`; 409 `attempts_changed`; audited, H65) |
| `POST /api/admin/reports` | administrator | the six reports, each method's and the combined test's (H62): the dates, 1:1 or 1:N, the source and the PC's time zone in the body (400 `unknown_time_zone` for a zone PostgreSQL does not know); sums only, counted in one snapshot, each equal to the history's total under the same filters |
| `POST /api/admin/thresholds/{code}/preview` | administrator | how many of the method's stored comparisons of their own a new threshold would have decided otherwise, in each mode and direction, each by its own decision (H63); 400 `invalid_threshold` off the method's scale, 404 `unknown_method`; changes nothing and is not audited |
| `POST /api/admin/thresholds/{code}` | administrator | sets the method's threshold with where it comes from and whether it is provisional, the password asked again and the threshold the administrator saw (H63): 403 `wrong_password`, 409 `threshold_changed` when another administrator changed it since, 400 `nothing_changed`, `invalid_threshold` or `invalid_origin`; the audit entry with its details is committed first; answers the method's new state |
| `POST /api/admin/fusion/preview` | administrator | how many stored combined tests a new version of the policy (weights and threshold) would have decided otherwise, in each mode and direction, each against its own decision, those an identification's capped finger leaves open counted apart, with the tests' bars under it (H64); 400 `invalid_policy` out of bounds or when a photo and a recording could pass without a matching finger; changes nothing and is not audited |
| `POST /api/admin/fusion/policy` | administrator | saves the next version of the policy with where it comes from, the password asked again and the version the administrator saw (H64): 403 `wrong_password`, 409 `policy_changed` when another administrator saved one since, 400 `nothing_changed`, `invalid_policy` or `invalid_origin`; the audit entry with both versions is committed first; answers the new version |

Errors answer `{"error": "<code>"}`; the client turns codes into English or Hebrew text.
Before any route (H58, `mbs/guard.py`), a request addressed to a host other than 127.0.0.1 or
localhost is answered 400 `invalid_host`, and a body larger than its route takes 413
`body_too_large`: 64 KiB for every route, except the face and voice routes above that take images
or recordings, which take what their models allow (`BODY_LIMITS` in `mbs/routes/faces.py` and
`mbs/routes/voices.py`).

Verification uses the existing capture and engine settings. On startup, `serve`
applies the biometric migrations through `biometric_0006` (H54), preserving enrolled
fingers and attempts while updating identification retention (H41).
The highest of the three scores decides, strictly above the threshold; a result
is sent only after storage. Its probe is sealed under `mbs/probe/v1`, bound to
the attempt and its subject. Deleting a finger cascades to the verification
attempts of all its enrolments, including their probes (H35).

Verification accepts `algorithm`: `opencv-sift` (the default), `pore-sift`
(H38), or `learned-pore` (H39). Pore SIFT uses the environment named in the
checked research configuration; Pore CNN uses `gpu_python` in
`local/research.toml` and the pinned second model. New enrolments produce all
available templates together; existing ones receive missing templates from
their sealed samples before a new capture. Preparation emits
`preparing_templates` during verification and `templates` during enrolment.
Pore SIFT and learned scores must be strictly above their provisional
thresholds of 37 and 21 respectively. Every method uses the same encrypted
tables and quality gate; enrolment's fixed pairwise referee is OpenCV SIFT.
The saved enrolment event also carries `method_comparisons`, each method's
three placement-pair scores and threshold for the completion screen, without
changing the referee. Shared pore coordinates stay in memory.

OpenCV SIFT verification also returns `match_view` (H43), containing the
highest-scoring placement's sealed capture opened for the caller, the count
of inliers, and their native coordinate pairs. The pair count must equal
the deciding score. The image is restricted to the caller's current
enrolment and sent with the committed result. Its presentation data stays
in the page for that result. The processing timer ends after the comparisons,
before opening the stored image for presentation.

H44 returns `match_view` for Pore SIFT and Pore CNN too. Pore
SIFT pairs come from each scoring comparison, as in H43.
For Pore CNN, the server repeats the winning comparison once with the pores
both templates were described from: the probe's detection in this run, and
for the stored capture this run's preparation, its Pore SIFT template, or
the pinned detector. The repeated score must equal the deciding score.

Identification requires the caller to have an enrolled finger (H15). It fixes
the gallery of current enrolments belonging to active user accounts and the
threshold at the start. H42 prepares any missing templates of the selected
pore method from sealed captures before requesting a new scan. Each enrolled
finger's missing templates commit together, and retry reuses completed work.
Identification extracts the new capture once and compares its template to the
selected method's stored templates. CPU engines use groups of up to four
independent processes, and Pore CNN uses one runtime. Gallery
metadata spans the search, while the reference data is loaded for each group.
The server rechecks participating accounts, enrolments and template membership
before committing. Cancellation interrupts computation and waits for cleanup.
Events include `started`, `preparing_templates`, `place`, `checking`,
`rejected`, `lift`, `captured`, `extracting`, `searching` and `saving`.
The terminal `identified` event carries
the five leading enrolments and their scores, the total number of enrolments
and templates, and the number of equal leaders. Other candidates have only
per-attempt ranks and anonymous labels. The caller's own finger positions
are included. H45 adds `match_view` for the caller's highest-ranked own
enrolment among those five, with its rank, finger and placement: the server
repeats that enrolment's winning comparison once with `view` (Pore CNN with its pores, as in H44)
and requires the same score. No other
user's capture is opened for it. The attempt stores its leading enrolment even for a non-match.
Deleting that enrolment sets the link to null and retains the attempt and
its sealed probe, as stated in the client confirmation (H41).

To check the real engines against the existing second capture set, set
`MBS_LIVE_CAPTURES` to `../captures/live002` before running pytest. The local
checks cover enrolment, verification and identification with all three methods.
Search results must equal serial comparison of the same native templates.
Prepared pore templates are compared with the H10 reference templates.
Manual validation uses the real scanner in the client.

Face enrolment (H48) keeps nothing between requests: the page sends the images that passed their checks,
in the order they were taken, and the server checks each again (exactly one face, YuNet's score of at
least 0.9, the whole face inside the image, at least 112 pixels wide). It compares every pair by
pgvector's cosine similarity and keeps the three whose lowest pair is highest, when all three pairs are
above SFace's threshold of 0.363, as H15 does for fingerprints. The kept images are sealed under
`mbs/sample/v1` with their checks; their embeddings are `vector` values of 128 numbers, unsealed (H14),
under the SFace model's SHA-256 as their version. A face engine that reports another SFace file is refused
(`method_version_differs`). Migration `biometric_0005` adds SFace's row to the algorithm table.

Face verification (H49) compares one taken image that passes H48's checks with the caller's three
current SFace embeddings in one SQL statement (pgvector's cosine similarity). The highest score decides,
strictly above 0.363; equal scores go to the earliest image. The time runs from the image's receipt to the
end of the comparisons. The winning stored image is then opened for its owner only and extracted again:
its embedding must equal the stored one, or the run ends unsaved. The attempt is saved with its image
sealed under `mbs/probe/v1`, while the enrolment is locked and still current (otherwise
`enrolment_changed`), and only then is the answer sent.

Face identification (H50) fixes its gallery when the image arrives, as H41 does for fingerprints: the
current face enrolments of the active user accounts, through their sealed identity links, each with three
SFace embeddings of the pinned version. One SQL statement ranks the enrolments by their highest cosine
similarity, an exact search without an index; the leader is found only strictly above 0.363, and equal
leaders are ordered by enrolment and reported as a tie. When the caller's own enrolment is among the five
shown, its winning image is extracted again as in H49. The accounts, then the enrolments and their
templates are locked and checked again before the attempt is saved (otherwise `gallery_changed`); the
leading enrolment is stored even below the threshold, and its later deletion keeps the attempt (H41).

Voice enrolment (H54) keeps nothing between requests either: the page sends the recordings that passed
their checks, in the order they were made, and the server checks each again (3 to 30 seconds long, at least
two seconds of speech above the room's noise, at most 0.1 % of the samples clipped). It compares every pair by
pgvector's cosine similarity and keeps the three whose lowest pair is highest, when all three pairs are above
SpeechBrain's threshold of 0.25. The kept recordings are sealed under `mbs/sample/v1` as WAV made by the engine
from their samples, with their checks and durations; their embeddings are `vector` values of 192 numbers,
unsealed (H14), under the embedding model's SHA-256 as their version. A voice engine that reports another model
is refused (`method_version_differs`). Migration `biometric_0006` adds ECAPA-TDNN's row to the algorithm table.

Voice verification (H55) compares one recording that passes H54's checks with the caller's three current
ECAPA-TDNN embeddings in one SQL statement, as H49 does for the face: the highest score decides, strictly above
0.25, and equal scores go to the earliest recording. The winning stored recording is opened for its owner only
and described again; its embedding must equal the stored one, or the run ends unsaved. The attempt is saved with
the recording sealed under `mbs/probe/v1`, while the enrolment is locked and still current (otherwise
`enrolment_changed`), and only then is the answer sent.

Voice identification (H56) is face identification (H50) with the voice's recordings: the gallery of the current
voice enrolments of the active user accounts, fixed when the recording arrives, each with three ECAPA-TDNN embeddings
of the pinned version, the same ranking statement and the same locked save, one implementation for both modalities
(`mbs/embeddings.py`). The leader is found only strictly above 0.25; when the caller's own enrolment is among the five
shown, its winning recording is described again as in H55 and sent with the answer.

The face and the voice share all their flows, written once in `mbs/embeddings.py`: enrolment and its save,
deletion, verification and identification. `mbs/face.py` and `mbs/voice.py` each describe their modality to them
(`FACES`, `VOICES`: names, rules and own steps) and keep what is their own: the engine's answers and the checks of
an image, a recording or a file.

Both face routes take `{"image": base64, "source": "device" | "file"}` (H51): a camera image up to 8 MB, an image
file up to 10 MB. Before the engine reads a file, the server takes its kind from its first bytes (JPEG or
PNG) and its width and height from its header (at least 240 pixels on the shorter side, at most 50 million
pixels); a file that fails is answered `rejected` with these checks and makes no attempt. The engine turns
a photo upright by its EXIF orientation, finds faces from 112 pixels wide to the whole frame and compares them on the image's own pixels (H52), and stores an image above 1920 pixels as its copy of 1920; the answer gives
`source` and `size` (`decoded`, `stored`), and the attempt records the source. Enrolment and the live checks
take no files.

Both voice routes take `{"recording": base64, "source": "device" | "file"}` (H57): the page's recording up to 1 MB, a
file up to 10 MB. The server takes a file's kind from its first bytes (a WAV, an OGG, or an MP3 by its ID3 tag or an
MPEG frame of Layer III); any other file is answered `rejected` with `file_type` and makes no attempt. The engine
reads the header with libsndfile before decoding (a WAV of any encoding it reads, an OGG of Vorbis or Opus, an MP3;
16 to 192 kHz; one or two channels; 3 seconds to two minutes, compared whole) and decodes only a file within those limits, converting it as
SpeechBrain's `load_audio` does to 16 kHz, one channel and 16-bit PCM; the header's checks come before H54's in the
answer. The answer gives `source`, and for a file `file` (its format, encoding, rate, channels and seconds) and
`probe`, the converted recording, which is also the sealed probe of the attempt.

Cancellation closes the acquisition worker's standard input (H36). The worker
finishes its current native call, switches off the illumination (H37),
restores the previous DPI and closes the channel. A 10-second watchdog bounds
cleanup. Persistent
`FXOEM_OpenChannel` status 110 is logged and reported as
`scanner_connection_failed`, distinct from a generic capture failure.

## Known limits

- libpq's GSSAPI encryption is switched off for every connection: with libpq 18.6 from conda-forge it
  crashes the process on this PC, and the cluster only takes SCRAM passwords on localhost.
- Activity times in the two databases (sessions here, attempts from increment 2 on) could let someone
  who has both databases, but no key, guess which subject belongs to which account. Subjects carry no
  creation time for that reason.
- Starlette 1.9 warns that its test client prefers `httpx2` over `httpx`; the tests pass with `httpx`.
