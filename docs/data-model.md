# Data model

Approved on 2026-10-21 (H25 in `docs/decisions.md`): the
exact tables of the two databases of `docs/specification.md` (section 4),
with every column, type, key and sealed value, and how one person holds many
findings. Types are PostgreSQL 16's; every `uuid` is random (version 4). The
accounts database, with the account's `theme` column (H24, H26), its `phone`
and `language` columns and the `password_reset` table (H29, H31, H32), and the
biometric `subject`, `algorithm`, `enrolment`, `sample` and `template` tables
exist (H23, H33); `attempt` exists for fingerprint verification (H35) and
fingerprint identification (H41, H42), for face verification (H49) and face
identification (H50), and for voice verification (H55) and voice
identification (H56).

H38 and H39 use these tables for OpenCV SIFT, Pore SIFT and Pore CNN.
Each new finding gets one sealed template per available method.
An existing enrolment receives missing templates from its three sealed
findings at its first verification with that method. The three new templates
commit together. Pore CNN templates preserve H10's native float16 NPY format;
Pore SIFT uses integer coordinates and float32 descriptors in NPZ. Dense CNN
(H74) keeps the research's NPZ of its grid points (int16 x, y), which of them
lie on the 16 px grid, and their float16 descriptors: about 1.9 MB per
finding (1.2 to 2.7 MB on the second set's 30 captures), the same for the
128 window of H77. A probe's Dense CNN template, described at the 16 px
grid only (H77), is never stored.

## Principles

- Two databases, each with its own login role (H23). `mbs_accounts` holds
  the accounts; `mbs_biometric` holds the findings and names people only by
  random subject identifiers. They share no key: only the sealed identity
  link leads from an account to its subject (H3, H14).
- A finding is one raw capture: a fingerprint image, a face image or a voice
  recording. It is stored sealed, and every method makes its own template
  from it, so a change of method needs no new capture (H6).
- A sealed value is AES-256-GCM under a key derived for that value alone
  (HKDF-SHA256 with a random 32-byte salt and a label per use), stored as one
  `bytea`: `MBS1`, the key version (2 bytes), the salt (32), the nonce (12),
  then the ciphertext and its 16-byte tag, 66 bytes more than the plaintext.
  The header, the label and the row's identity are associated data, so a
  sealed value opens only in its own row (H14):

  | Sealed column | Label | Row identity |
  | --- | --- | --- |
  | `identity_link.subject` | `mbs/identity-link/v1` | `account_id` |
  | `sample.data` | `mbs/sample/v1` | `sample.id`, then the enrolment's `subject_id` |
  | `template.data` | `mbs/template/v1` | `template.id`, the subject's id, then the `algorithm` code |
  | `attempt.probe` | `mbs/probe/v1` | `attempt.id`, then `subject_id` |

  Because the subject is part of the row identity, a finding or template
  moved to another person no longer opens.

## Accounts database (`mbs_accounts`)

```mermaid
erDiagram
    account ||--o| identity_link : "user accounts only"
    account ||--o{ session : "signs in"
    account ||--o{ password_reset : "recovers its password"
    account ||--o{ audit_log : "administrator"
    account {
        uuid id PK
        varchar username
        varchar username_key UK
        varchar email
        varchar email_key UK
        varchar phone UK "E.164, user accounts only"
        varchar password_hash "Argon2id"
        varchar role "user or admin"
        varchar status "active or disabled"
        boolean must_change_password
        varchar theme "system, light or dark"
        varchar language "en or he"
        timestamptz created_at
    }
    identity_link {
        uuid account_id PK, FK
        bytea national_id_hmac UK
        bytea subject "sealed"
    }
    session {
        bytea token_hash PK
        uuid account_id FK
        timestamptz created_at
        timestamptz last_seen_at
        timestamptz expires_at
    }
    password_reset {
        bytea token_hash PK
        uuid account_id FK
        varchar channel "sms or email"
        timestamptz created_at
        timestamptz expires_at
    }
    audit_log {
        bigint id PK
        timestamptz at
        uuid administrator_id FK
        varchar action
        varchar target
        jsonb detail
    }
```

### `account`: a user or an administrator (H12)

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `uuid` | primary key |
| `username` | `varchar(32)` | as typed: 3 to 32 letters or digits of any script, with `.`, `_` and `-` inside (H23) |
| `username_key` | `varchar(32)` | unique: the case-folded username, used to sign in |
| `email` | `varchar(254)` | as typed |
| `email_key` | `varchar(254)` | unique: the case-folded email |
| `phone` | `varchar(16)` | unique when present: the mobile phone in E.164 form, a plus sign and 8 to 15 digits (H29); empty for administrators and for accounts registered before H29 |
| `password_hash` | `varchar(200)` | Argon2id as a PHC string (H14) |
| `role` | `varchar(8)` | `user` or `admin` |
| `status` | `varchar(8)` | `active` or `disabled`; a disabled account cannot sign in and leaves the 1:N gallery |
| `must_change_password` | `boolean` | true while an administrator's one-time password is unchanged |
| `theme` | `varchar(8)` | `system` (the default, Windows' setting), `light` or `dark` (H24) |
| `language` | `varchar(2)` | `en` (the default) or `he` (H31) |
| `created_at` | `timestamptz` | |

### `identity_link`: user accounts only (H3)

| Column | Type | Rules |
| --- | --- | --- |
| `account_id` | `uuid` | primary key; references `account.id`, deleted with it |
| `national_id_hmac` | `bytea` (32) | unique: HMAC-SHA256 of the national ID under its own key, so a second account with the same ID is refused; the number itself is never stored |
| `subject` | `bytea` | the sealed subject identifier (82 bytes) |

### `session`: a sign-in (H14)

| Column | Type | Rules |
| --- | --- | --- |
| `token_hash` | `bytea` (32) | primary key: SHA-256 of the session token, which is never stored |
| `account_id` | `uuid` | references `account.id`, deleted with it; indexed |
| `created_at` | `timestamptz` | |
| `last_seen_at` | `timestamptz` | the session ends 30 minutes after it (H23) |
| `expires_at` | `timestamptz` | 12 hours after `created_at`; the session ends then at the latest |

### `password_reset`: a link to choose a new password (H32)

| Column | Type | Rules |
| --- | --- | --- |
| `token_hash` | `bytea` (32) | primary key: SHA-256 of the link's random token, which is never stored |
| `account_id` | `uuid` | references `account.id`, deleted with it; indexed |
| `channel` | `varchar(8)` | `sms` or `email`: where the link was sent |
| `created_at` | `timestamptz` | an account gets at most one link a minute, and a new one replaces the older |
| `expires_at` | `timestamptz` | 30 minutes after `created_at`; the row is deleted once the link is used |

### `audit_log`: administrative changes (H12)

Insert-only: a trigger refuses updates, deletes and truncation.

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `bigint` | primary key, generated |
| `at` | `timestamptz` | |
| `administrator_id` | `uuid` | references `account.id` |
| `action` | `varchar(40)` | `first_administrator`, `create_administrator`, `disable_account`, `enable_account`; `change_threshold`, `change_fusion_policy`, `delete_attempts` and `delete_account` from increment 6 |
| `target` | `varchar(200)` | the account's username, the algorithm's code, `combined` for the combined test's policy, or `attempts` for attempts deleted (H65) |
| `detail` | `jsonb` | null, except for `change_threshold` (H63): `from` and `to` (the earlier and the new threshold), `provisional` and `origin` as set; and for `change_fusion_policy` (H64): `from` and `to` (each a version's number, weights and threshold) and `origin`; and for `delete_attempts` (H65): `count`, with `attempt` (its kind, time, username, type, mode, method and decision) or `filters` (the history's filters as chosen, the dates in UTC); and for `delete_account` (H66): `enrolments` and `attempts`, how many went with the account |

## Biometric database (`mbs_biometric`)

```mermaid
erDiagram
    subject ||--o{ enrolment : "enrols"
    enrolment ||--|{ sample : "holds"
    sample ||--|{ template : "yields"
    algorithm ||--o{ template : "makes"
    subject ||--o{ attempt : "makes"
    enrolment |o--o{ attempt : "compared in 1:1"
    enrolment |o--o{ attempt : "top candidate in 1:N"
    algorithm ||--o{ attempt : "decides"
    subject {
        uuid id PK "nothing else"
    }
    enrolment {
        uuid id PK
        uuid subject_id FK
        varchar modality "fingerprint, face or voice"
        smallint finger "1 to 10, fingerprints only"
        timestamptz created_at
        timestamptz replaced_at "null while current"
    }
    sample {
        uuid id PK
        uuid enrolment_id FK
        smallint placement
        timestamptz captured_at
        varchar media_type
        smallint width
        smallint height
        smallint ppi
        integer duration_ms
        jsonb checks
        bytea data "sealed"
    }
    template {
        uuid id PK
        uuid sample_id FK
        varchar algorithm FK
        varchar version
        timestamptz created_at
        bytea data "sealed, fingerprints"
        vector embedding "face and voice"
    }
    algorithm {
        varchar code PK
        varchar modality
        varchar version
        double threshold
        boolean threshold_provisional
        varchar threshold_origin
        timestamptz threshold_changed_at
    }
    attempt {
        uuid id PK
        timestamptz at
        uuid subject_id FK
        varchar modality
        varchar mode "verify or identify"
        varchar algorithm FK
        uuid enrolment_id FK "1:1"
        uuid top_enrolment_id FK "1:N"
        integer gallery_size
        double score
        double threshold
        boolean accepted
        integer duration_ms
        varchar source "device or file"
        bytea probe "sealed"
        uuid capture_attempt_id FK "H59"
        uuid fused_attempt_id FK "H60"
        double evidence "H60"
    }
    fusion_policy {
        smallint id PK
        smallint weight_fingerprint
        smallint weight_face
        smallint weight_voice
        double budget
        double threshold
        jsonb calibration
    }
    fused_attempt {
        uuid id PK
        timestamptz at
        uuid subject_id FK
        varchar mode "verify or identify"
        smallint policy_id FK
        uuid fingerprint_enrolment_id FK "1:1"
        uuid face_enrolment_id FK "1:1"
        uuid voice_enrolment_id FK "1:1"
        integer gallery_size "1:N, people"
        double score "out of 100"
        double threshold
        boolean accepted
        double evidence
        integer duration_ms
    }
```

### `subject`: a person (H3)

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `uuid` | primary key; nothing else is kept, not even a creation time (H23) |

### `algorithm`: the methods and their thresholds (H16)

| Column | Type | Rules |
| --- | --- | --- |
| `code` | `varchar(32)` | primary key: `opencv-sift`, `sift-geometry`, `dense-cnn`, `pore-sift`, `learned-pore`, `sface`, `ecapa-voxceleb` |
| `modality` | `varchar(12)` | `fingerprint`, `face` or `voice` |
| `version` | `varchar(64)` | what makes its templates: the pinned research commit for fingerprints (H10), the model file's SHA-256 for face and voice |
| `threshold` | `double precision` | a comparison is accepted when its score is above it; never null since H60 removed H6's `fusion` method |
| `threshold_provisional` | `boolean` | true while the value is not from a measured FAR |
| `threshold_origin` | `varchar(120)` | where the value comes from, shown with it |
| `threshold_changed_at` | `timestamptz` | null until an administrator changes the value; who changed it is in the audit log |

The first rows (the fingerprint ones exist since H33, SFace's since H48 and ECAPA-TDNN's since H54, migration `biometric_0006`;
SIFT + geometry's since H71, migration `biometric_0009`, with the version of the OpenCV SIFT templates it compares;
Dense CNN's since H74, migration `biometric_0011`, which also moved the fingerprint rows and every template from
the research commit 606c8d3 to 7071229, since the research changed no file of the earlier methods between them;
H77's migration `biometric_0012` moved them on to 0e6a1d5, Dense CNN's 128 window, for the same reason, deleted
Dense CNN's templates of the 64 window, which are made again from their samples on first use, and set its threshold):

| `code` | `threshold` | Provisional | Origin |
| --- | --- | --- | --- |
| `opencv-sift` | 57 | no | SD302 plain vs plain, FAR 0.1 % (RxJ) |
| `sift-geometry` | 10 | no | the highest H70 different-finger score; SD302 development FAR 0 % (RxJ), 0.015 % (QxJ) |
| `dense-cnn` | 27 | yes | the highest stranger score of SD302's 1:N test over 2,142 templates (H77); H70's highest different finger 13; SD302 RxJ 10, QxJ 11 |
| `pore-sift` | 37 | yes | the highest H10 different-finger score |
| `learned-pore` | 21 | yes | the highest H10 different-finger score |
| `sface` | 0.363 | no | OpenCV's SFace sample, cosine similarity |
| `ecapa-voxceleb` | 0.25 | no | SpeechBrain's verification threshold |

OpenCV's sample accepts a face at exactly 0.363 too; with one rule for every
method ("above"), only that exact value is decided differently.

### `enrolment`: one finger, the face or the voice of one person (H6, H15, H17)

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `uuid` | primary key |
| `subject_id` | `uuid` | references `subject.id`; indexed |
| `modality` | `varchar(12)` | `fingerprint`, `face` or `voice` |
| `finger` | `smallint` | fingerprints only, otherwise null: the ANSI/NIST-ITL finger position, as in ScannerCapture: 1 right thumb, 2 right index, 3 right middle, 4 right ring, 5 right little, 6 to 10 the left hand in the same order |
| `created_at` | `timestamptz` | |
| `replaced_at` | `timestamptz` | null while current; set when the same finger, the face or the voice is enrolled again, so the old findings and the attempts that used them stay. When the user deletes a finger's enrolment, it and the enrolments it replaced are erased with their findings and templates (H34) |

One current enrolment per subject, modality and finger: a unique index over
(`subject_id`, `modality`, `finger`) `NULLS NOT DISTINCT`, where
`replaced_at` is null.

### `sample`: a finding, one raw capture of an enrolment

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `uuid` | primary key |
| `enrolment_id` | `uuid` | references `enrolment.id` |
| `placement` | `smallint` | the order it was taken in, from 1; unique within the enrolment |
| `captured_at` | `timestamptz` | |
| `media_type` | `varchar(16)` | `image/png` for fingerprints (1000 × 1000, 8-bit gray) and faces (the camera's frame, asked for at 1280 × 720, H48); `audio/wav` for voices (16 kHz, mono, 16-bit) |
| `width`, `height` | `smallint` | images only |
| `ppi` | `smallint` | fingerprints only: 1000 (H7) |
| `duration_ms` | `integer` | voices only |
| `checks` | `jsonb` | fingerprints: H7's four checks, each with its measured value and whether it passed, then NFIQ 2's quality score against its minimum (H33) with the print's brightness, and since H73 the press: that brightness against its range of 90 to 180; faces: H48's four checks (one face, YuNet's score, the whole face inside, its width), each with its value; voices: H54's three checks (the length, the seconds of speech above the room's noise, the share of clipped samples), each with its value |
| `data` | `bytea` | the sealed file |

An enrolment keeps the three captures that pass its checks: H7's for every
fingerprint image and H15's pairwise match for the finger. When H15 asks for
one more placement, the capture it replaces is not kept, so the placements
of a fingerprint enrolment can read 1, 2 and 4.

### `template`: what one method made of one finding (H6)

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `uuid` | primary key |
| `sample_id` | `uuid` | references `sample.id` |
| `algorithm` | `varchar(32)` | references `algorithm.code`, of the sample's modality |
| `version` | `varchar(64)` | the method's version when it was made, so templates of an older version can be found and made again from their samples |
| `created_at` | `timestamptz` | |
| `data` | `bytea` | fingerprints: the sealed template, about 4.3 MB for OpenCV SIFT, 0.83 MB for Pore SIFT and 0.41 MB for Pore CNN (H10) |
| `embedding` | `vector` | faces and voices: the embedding, unsealed because pgvector cannot search sealed vectors (H14); 128 values for SFace (read from the model, H48) and 192 for ECAPA-TDNN |

Exactly one of `data` and `embedding` is set; one template per sample and
algorithm (unique). The combined test (H60) makes no template of its own: it
combines the scores of the modalities' own comparisons. The server opens the templates a
request needs and sends them to the engine, which keeps nothing (H13). A
face or voice 1:N orders the current templates of the active accounts'
subjects by pgvector's cosine distance; at this size an exact search needs
no index, and an HNSW index per model can be added without changing the
table.

### `attempt`: every comparison (section 7)

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `uuid` | primary key |
| `at` | `timestamptz` | indexed |
| `subject_id` | `uuid` | references `subject.id`: the signed-in user who made the attempt; indexed with `at` |
| `modality` | `varchar(12)` | `fingerprint`, `face` or `voice` |
| `mode` | `varchar(8)` | `verify` (1:1) or `identify` (1:N) |
| `algorithm` | `varchar(32)` | references `algorithm.code` |
| `enrolment_id` | `uuid` | 1:1 only: references the enrolment compared with; deleted with that enrolment (`ON DELETE CASCADE`, H35) |
| `top_enrolment_id` | `uuid` | 1:N only: references the top candidate's enrolment, and so its subject. Indexed, set to null when that enrolment is deleted (H41) |
| `gallery_size` | `integer` | 1:N only: the number of templates searched |
| `score` | `double precision` | the deciding score: in 1:1 the highest over the enrolment's templates, in 1:N the top candidate's |
| `threshold` | `double precision` | the threshold used (H16) |
| `accepted` | `boolean` | same person (1:1), or found (1:N) |
| `duration_ms` | `integer` | processing time from capture receipt through quality, extraction and comparison, before storage (H35, H41) |
| `source` | `varchar(8)` | `device` (the default) or `file` (H27); a check keeps fingerprint attempts to `device` |
| `probe` | `bytea` | the sealed new capture; from a file, its normalised form: a face's pixels as PNG, a voice as 16 kHz mono WAV, without the original file or its name |
| `capture_attempt_id` | `uuid` | fingerprints only: the earlier attempt that took the capture this attempt compared again with another method (H59); null for a new capture, and set to null when that attempt is deleted (`ON DELETE SET NULL`) |

The attempt's outcome stays unsealed, so the administration area can filter
the history (H12); its capture is sealed (H14). The administration area turns
subject identifiers into usernames through the identity links. Its attempt
history (H61) reads the outcome columns of `attempt` and `fused_attempt`, the
leading enrolment's subject to tell the user's own from another's, and the
taking attempt's time for H59; it never loads `probe`. It needs no new table,
column or index: the pages follow `at` and `id`, and `at` is indexed.
The reports (H62) sum the same outcome columns in PostgreSQL: the decision,
the score's bar against the current threshold of `algorithm` or of the latest
`fusion_policy`, `duration_ms` for the median and the 90th percentile, `at` in
the PC's time zone for the days, and for a combined test its fingerprint
comparison's own `accepted`; they read no identity link and add no table,
column or index.
A method's threshold changed by an administrator (H63) is written to its
`algorithm` row (`threshold`, `threshold_provisional`, `threshold_origin`,
`threshold_changed_at`) after its `audit_log` entry, which keeps the change in
`detail`. Its preview counts the method's own attempts (`fused_attempt_id` is
null) whose `accepted` differs from `score > new value`; stored attempts keep
their `threshold` and `accepted`.

Fingerprint verification stores one row for every completed comparison,
including a non-match (H35). Quality rejection, cancellation or a technical
failure produces no comparison row. H35, H38 and H39 use `mode = verify`,
`algorithm = opencv-sift`, `sift-geometry` (H71), `pore-sift`, `learned-pore` or `dense-cnn` (H74), and `source = device`; the
identification fields are null. A check enforces that `accepted`
equals `score > threshold`, and another keeps a fingerprint source to `device`.
Deleting a finger erases the attempts and probes of its current and replaced
enrolments. Re-enrolment retains the old enrolment and its attempts.

An administrator may delete attempts (H65): a row of its own or a combined
test, one at a time or every one the history's filters match, each with its
`probe`. Deleting a `fused_attempt` row erases its comparisons
(`fused_attempt_id` ON DELETE CASCADE), and a later attempt whose
`capture_attempt_id` named a deleted one keeps itself with the link set to
null. Nothing else changes: enrolments, samples and templates stay.

An account deleted (H66) takes its `account` row with its `session`,
`password_reset` and `identity_link` rows (ON DELETE CASCADE), and in the
biometric database every `fused_attempt` and `attempt` of its subject, the
`template` and `sample` rows of its enrolments, its `enrolment` rows and its
`subject`. Another user's attempt whose `top_enrolment_id` named one of its
enrolments keeps itself with the link set to null. An administrator account
is never deleted: `audit_log.administrator_id` names it.

Face verification (H49) stores the same row with `modality = face`,
`algorithm = sface` and `source = device`; its probe is the engine's PNG of
the image's pixels. Deleting the face erases its verification attempts, and
a new enrolment keeps the earlier ones with the enrolment they compared.

Face identification (H50) stores the row of fingerprint identification below
with `modality = face` and `algorithm = sface`: the leading face enrolment in
`top_enrolment_id`, also below the threshold, and the number of embeddings
searched in `gallery_size`, three for each enrolment. The search orders the
current SFace templates of the active user accounts by pgvector's cosine
distance without an index. Deleting a face keeps the identification attempts
that it led, with their link emptied.

A face verification or identification may take its new image from a file
(H51): its row has `source = file`, and its probe is the PNG of the image
after its EXIF orientation, scaled down to 1920 pixels when its longer side
is above that; the comparison uses the image's own pixels (H52). The file,
its name and its metadata are not kept.

Voice verification (H55) stores the same row with `modality = voice`,
`algorithm = ecapa-voxceleb` and `source = device`; its probe is the engine's
WAV of the recording (16 kHz, one channel, 16-bit PCM).

Voice identification (H56) stores the row of face identification with
`modality = voice` and `algorithm = ecapa-voxceleb`: the leading voice
enrolment in `top_enrolment_id`, also below the threshold, and the number of
embeddings searched in `gallery_size`, three for each enrolment; its probe is
the engine's WAV of the recording. The search is the face's, over the current
ECAPA-TDNN templates of the active user accounts. Deleting a voice keeps the
identification attempts that it led, with their link emptied.

A voice verification or identification may take its new recording from a file
(H57): its row has `source = file`, and its probe is the engine's WAV of the
recording as converted to 16 kHz, one channel and 16-bit PCM, the recording
compared. The file, its name and its metadata are not kept.

A fingerprint verification or identification may compare again, with another
method, the capture of an earlier attempt of the same person in the same mode,
for ten minutes from when it was taken (H59, migration `biometric_0007`). Its
row has `source = device`, the earlier attempt that took the capture in
`capture_attempt_id`, and its own probe: the same PNG sealed again to this row,
so deleting the earlier attempt keeps it. In 1:1 the earlier attempt must have
compared the finger's current enrolment. A check keeps the link to fingerprint
attempts, never to the row itself.

Identification uses `mode = identify`, `enrolment_id = null` and the number
of compared templates in `gallery_size` (H41). The selected method is
`opencv-sift`, `pore-sift`, `learned-pore` (H42), `sift-geometry` (H71) or `dense-cnn` (H74). It stores the
leading enrolment even below the threshold. Equal leaders use deterministic
UUID ordering, and the client marks the tie. Migration `biometric_0004`
changes the leading-enrolment foreign key to `ON DELETE SET NULL`, keeping
identification attempts, scores and sealed probes when that enrolment is
deleted, including attempts made by other users.

### `fusion_policy` and `fused_attempt`: the combined test (H60, migration `biometric_0008`; H72, `biometric_0010`)

| Table | Column | Rules |
| --- | --- | --- |
| `fusion_policy` | `id` | a version, never changed; the current policy is the highest, and an administrator adds the next (H64) with its weights, threshold and `origin`, the budget and the calibration copied. The first: weights 55, 25 and 20 (summing to 100, checked), `budget` 6 (orders of magnitude of evidence, shared by the weights), `threshold` 75 (points out of 100), `calibration` each modality's curve with its origin and whether it is provisional, `origin`. The second (H72): the values of the version before it, with the fingerprint's curve for SIFT + geometry (`linear`, `k` 0.3308, `t` 9.155), whose calibration names its method (`algorithm`, `sift-geometry`); a fingerprint calibration that names none is OpenCV SIFT's, and a test compares the finger by the method its version names |
| `fused_attempt` | `mode`, `policy_id` | 1:1 or 1:N, and the policy version it used |
| | `fingerprint_enrolment_id`, `face_enrolment_id`, `voice_enrolment_id` | 1:1 only: the enrolments compared, `ON DELETE CASCADE`, so deleting any of them erases the test; 1:N names none (checked) |
| | `gallery_size` | 1:N only: the people compared, those enrolled in every modality of the test |
| | `score`, `threshold`, `accepted`, `evidence`, `duration_ms` | the points out of 100 and the decision (`accepted` equals `score > threshold`, checked), the total log10 likelihood ratio, the time from the capture's receipt |

Each comparison of a combined test is an `attempt` row of its own modality and
mode, with its sealed sample, its own threshold and decision, and
`fused_attempt_id` (`ON DELETE CASCADE`) with the `evidence` it gave; a check
keeps both null for a comparison of its own. A 1:1 test's comparisons name the
enrolments they compared, as verification does; a 1:N test's name the
leader's enrolment in each modality and the templates searched, as
identification does. Deleting a modality erases the 1:1 tests that used it
with every comparison; 1:N tests stay with their links emptied. H6's weight
columns and its `fusion` method were removed, never used by an attempt.

## Many findings for one person

One person is one `subject`. Each finger, the face and the voice is an
`enrolment` of that subject; each enrolment holds its findings, the
`sample` rows; and each finding has one `template` per method. A user who
enrolled two fingers, the face and the voice therefore has:

| Table | Rows | Why |
| --- | --- | --- |
| `enrolment` | 4 | two fingers, the face, the voice |
| `sample` | 12 | three findings per enrolment |
| `template` | 24 | 6 fingerprint findings × 3 methods, plus 3 face and 3 voice embeddings |
| `attempt` | one per comparison | each with its sealed new capture |

A fingerprint enrolment takes about 18 MB: three captures of about 330 KB
(the mean of the second set, H9), each with templates of 5.5 MB. A voice
recording of four seconds is about 128 KB, an embedding under 1 KB; a face
image, a 1280 × 720 PNG, is about 1 MB sealed (the first face enrolment, H48).

## Limits

- Neither database alone links a finding to a name. The biometric database
  keeps the times of enrolments and attempts, which the history needs; with
  the accounts database's sign-in times, someone holding both databases
  without the key file could still guess links from matching times.
- Face and voice embeddings are unsealed (H14), so they are kept only under
  subject identifiers.
- Enrolments take their findings only from the PC's scanner, camera and
  microphone, so `sample` has no source; a face or voice attempt may take its
  new finding from a file (H27), as `attempt.source` records.
