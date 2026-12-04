<p align="center">
  <img src="docs/assets/banner.svg" alt="Multimodal Biometric System: enrolment, 1:1 verification and 1:N identification by fingerprint, face and voice" width="100%">
</p>

<p align="center">
  <img alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-0.142-009688?logo=fastapi&logoColor=white">
  <img alt="PostgreSQL 16 with pgvector" src="https://img.shields.io/badge/PostgreSQL-16%20%2B%20pgvector-4169E1?logo=postgresql&logoColor=white">
  <img alt="Electron 45" src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white">
  <img alt=".NET Framework 4.8" src="https://img.shields.io/badge/.NET_Framework-4.8-512BD4?logo=dotnet&logoColor=white">
</p>
<p align="center">
  <img alt="Tests" src="https://img.shields.io/badge/tests-466%20server%20%C2%B7%20286%20client%20%C2%B7%2015%20scanner%20%C2%B7%2039%20engines-2EA44F">
  <img alt="Cryptography" src="https://img.shields.io/badge/crypto-AES--256--GCM%20%C2%B7%20Argon2id%20%C2%B7%20HMAC-7C3AED">
  <a href="https://github.com/Mish2000/multimodal-biometric-system/actions/workflows/checks.yml"><img alt="Checks" src="https://github.com/Mish2000/multimodal-biometric-system/actions/workflows/checks.yml/badge.svg?branch=main"></a>
  <img alt="Progress" src="https://img.shields.io/badge/progress-increment%205%20of%206%20complete-F59E0B">
</p>

A desktop system that recognises a person by **fingerprint, face and voice**: enrolment once, then
**1:1 verification** or **1:N identification**, in an English or Hebrew client. It is Stage B of
[fingerprint-level3-recognition-research](https://github.com/Mish2000/fingerprint-level3-recognition-research),
an academic research project on level-3 fingerprint features such as sweat pores: the research's own
matching methods run inside the system, on native 1000 ppi captures.

> [!NOTE]
> Built in six approved increments. Accounts and roles are implemented. Fingerprint enrolment,
> 1:1 verification and 1:N identification with all three methods passed manual checks on the
> HiScan PRO, as did the match drawings of 1:1 and of the user's own print in 1:N, which
> complete increment 3. Face enrolment, 1:1 verification and 1:N identification from the
> PC's cameras, and from image files for 1:1 and 1:N, passed manual checks and complete
> increment 4. Voice enrolment, 1:1 verification and 1:N identification from the PC's
> microphones, and from recording files for 1:1 and 1:N, passed manual checks and complete
> increment 5.
> The final visual direction follows the functional build.

## Screenshots

Interactive design prototypes of the client, from the directions under review with the supervisor.
Every print, face, account and score in them is synthetic.

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/screenshots/fingerprint-bench.jpg" alt="Fingerprint verification: numbered lines join the sweat pores matched between the stored template and a new capture, next to the comparison methods with their accuracy and time">
<p><b>Fingerprint · 1:1 verification</b><br>
<sub>Matched sweat pores, numbered, between the stored template and the new capture, beside each method's accuracy on SD302 and its time.</sub></p>
</td>
<td width="50%" valign="top">
<img src="docs/assets/screenshots/fingerprint-control-room.jpg" alt="Fingerprint control room in the dark theme: the new capture aligned on the stored template with its matched pores, every method's score against its threshold, and the steps of the process">
<p><b>Fingerprint · control room</b><br>
<sub>The new capture aligned on the template with its matched pores, and every method's score against its threshold.</sub></p>
</td>
</tr>
<tr>
<td valign="top">
<img src="docs/assets/screenshots/admin-control-room.jpg" alt="Administration dashboard in the dark theme: attempts per day, a method's score distribution with a threshold being dragged, the methods, the accounts and the latest attempts">
<p><b>Administration</b><br>
<sub>Attempts per day and a method's score distribution; dragging a threshold shows which recent decisions it would change, before it is saved.</sub></p>
</td>
<td valign="top">
<img src="docs/assets/screenshots/face-identification.jpg" alt="Face identification: a search across everyone enrolled, where other users appear without a name or a picture, and the candidates ranked by similarity against the threshold">
<p><b>Face · 1:N identification</b><br>
<sub>A search across everyone enrolled, ranked by similarity against the threshold; other users appear without a name or a picture.</sub></p>
</td>
</tr>
</table>

## Highlights

<table>
<tr>
<td width="33%" valign="top">

**🔬 Fingerprint methods from the research**<br>
Keypoints and sweat pores at a native 1000 ppi, matched by three methods from the research.
A combined test fuses the fingerprint with the face and the voice into one score out of 100.

</td>
<td width="33%" valign="top">

**🛡️ Privacy by design**<br>
The national ID is never stored. Every sample and template is sealed with its own key, and the
two databases share no identifier.

</td>
<td width="33%" valign="top">

**🧩 One flow, three modalities**<br>
Fingerprint, face and voice share one experience: enrol once, then verify or identify, with a
visual result.

</td>
</tr>
<tr>
<td valign="top">

**🔌 Native capture, recovered**<br>
The scanner's driver offers only 500 ppi, so the capture tool reaches its OEM library directly for
checked 1000 ppi images.

</td>
<td valign="top">

**📜 Every decision on record**<br>
Each design choice is numbered (H1 to H67), dated, and cited in the code and the commits.

</td>
<td valign="top">

**✅ Tested end to end**<br>
Server tests run against a throwaway PostgreSQL cluster; the client's main process and its screens
have tests of their own.

</td>
</tr>
</table>

## Modalities

| | Capture | Method | Template | Decision |
| --- | --- | --- | --- | --- |
| 👆 **Fingerprint** | Biometrika HiScan PRO, native 1000 ppi | OpenCV SIFT · Pore SIFT · Pore CNN | local descriptors, sealed | score above the method's threshold |
| 🙂 **Face** | the built-in camera or a USB camera, chosen by the client | YuNet detection + SFace | 128-value embedding in pgvector | cosine similarity above 0.363 |
| 🎙️ **Voice** | the PC's microphones, chosen by the client, or a WAV, MP3 or OGG file for 1:1 and 1:N, 16 kHz mono | SpeechBrain ECAPA-TDNN | 192-value embedding in pgvector | cosine similarity above 0.25 |

Run unchanged on the scanner's own captures, OpenCV SIFT accepted 28 of 30 same-finger pairs and
none of 405 different-finger pairs within one session; across two sessions, results fell sharply
([evaluation](docs/hiscan-methods.md)).

## Architecture

```mermaid
flowchart LR
  subgraph client["Electron client · React + TypeScript · English or Hebrew"]
    page["Sandboxed page"] -- "preload bridge<br/>fixed list of routes" --> main["Main process<br/>keeps the session token"]
  end
  main -- "HTTP on 127.0.0.1" --> api["FastAPI server<br/>role check on every route"]
  api --> acc[("Accounts DB<br/>PostgreSQL 16")]
  api --> bio[("Biometric DB<br/>PostgreSQL 16 + pgvector")]
  api --> eng["Engines<br/>one process per method"]
  api --> scan["ScannerCapture<br/>C# · OEM route · 1000 ppi"]
  eng --> research["Research methods<br/>pinned commit"]
```

<sub>Everything runs on one PC, with the server listening on localhost.</sub>

## Security

- 🪪 **National ID**: checked by its check digit, kept only as an HMAC-SHA256 for duplicate checks.
- 🔐 **Sealed data**: raw samples, the captures of attempts and fingerprint templates use AES-256-GCM under a per-record
  HKDF-SHA256 key, bound to their row and to their person.
- 🧱 **Two databases**: accounts hold only an encrypted link to a random subject identifier; biometric rows
  name people by that identifier alone.
- 🔑 **Accounts**: Argon2id passwords, throttled sign-ins, session tokens stored only as hashes, and an
  insert-only audit log of every administrative action.
- 🔁 **Password recovery**: a single-use link by SMS or email that works for 30 minutes, stored only as a
  hash, with the same answer whether the details belong to an account or not.
- 🌐 **This PC only**: the API answers only requests addressed to 127.0.0.1 or localhost, and refuses a body larger
  than its route needs before reading it.
- 🚪 **Deny by default**: each API route declares its roles and is checked on every request; the client's
  page has no Node.js and never sees the session token.

## Roadmap

| | Increment | |
| --- | --- | --- |
| 🟡 | **1 · Foundation** | environments, local PostgreSQL + pgvector, accounts, roles, administration and the client's skeleton (built); final visual design follows the functional build |
| 🟢 | **2 · Fingerprint, 1:1** | enrolment, NFIQ 2 quality checks, sealed captures and templates, the stored-template screen and OpenCV SIFT verification with saved attempts. Verification passed a manual check on the scanner |
| 🟢 | **3 · Fingerprint, complete** | all three methods for verification and identification, with match drawings in 1:1 and for the user's own print in 1:N, checked on HiScan PRO |
| 🟢 | **4 · Face, complete** | enrolment, 1:1 verification and 1:N identification from the built-in or a USB camera, chosen by the client, and from image files for 1:1 and 1:N; faces of every size from 112 pixels, checked by hand |
| 🟢 | **5 · Voice, complete** | enrolment, 1:1 verification and 1:N identification from the PC's microphones, chosen by the client, and from WAV, MP3 and OGG files of up to two minutes for 1:1 and 1:N, checked by hand |
| 🟡 | **6 · Finish** | the combined test of every enrolled modality, and the attempt history, the reports, the methods' threshold settings, the combined test's policy versions, deleting attempts, deleting accounts and the client starting and stopping its server (built and checked by hand); the finished experience follows |

## Repository

```text
client/        Electron + React + TypeScript client
server/        FastAPI server, accounts, keys and the local PostgreSQL cluster
scanner/       ScannerCapture: native 1000 ppi capture (C#, .NET Framework 4.8, x86)
engines/       engine processes: the three research fingerprint methods, NIST's NFIQ 2 quality score, face (YuNet and SFace) and voice (ECAPA-TDNN)
methods/       pinned link to the research methods and their evaluation on the scanner
docs/          specification, data model, decision record and validations
environments/  locked conda environments of the server, the database and the face and voice engines
tools/         the offscreen check of the built client against a throwaway server, with synthetic data
```

<details>
<summary><b>Getting started</b> (Windows)</summary>

```bash
# The server and its database, from their locked conda environments (conda-forge only)
conda create --override-channels -c conda-forge -n multimodal-server --file environments/server-win-64.lock
conda create --override-channels -c conda-forge -n multimodal-postgres --file environments/postgres-win-64.lock
conda create --override-channels -c conda-forge -n multimodal-face --file environments/face-win-64.lock    # its two models: engines/README.md
conda create --override-channels -c conda-forge -n multimodal-voice --file environments/voice-win-64.lock  # with voice-pip.txt and its model: engines/README.md
conda activate multimodal-server
cd server
python -m mbs setup        # key file, local settings, cluster and databases
python -m mbs serve        # optional: the API on its own; the client otherwise starts it (H67)
python -m pytest           # 466 tests, including four local checks with MBS_LIVE_CAPTURES
python -m mypy             # type checks of the server and its tests
ruff check ..              # lint of all the system's Python (ruff.toml)

# The client, from its lock file
cd ../client
npm ci
npm run dev                # the app, which starts and stops the server itself
npm test                   # 286 tests
npm run lint               # oxlint (.oxlintrc.json)
npm run build && cd ..
python tools/client-check/run.py first   # the built client against a throwaway server, offscreen
```

Every push to `main` runs the client's, the server's and the scanner's checks on GitHub's Windows runners, and
the built client's [offscreen check](tools/client-check/README.md) against a throwaway server
([workflow](.github/workflows/checks.yml)); the engines, the research methods and the local checks need models,
captures and the scanner, so they run on the project's PC.

Details: [server](server/README.md) · [scanner](scanner/README.md) · [research methods](methods/README.md)
</details>

## Documentation

[Specification](docs/specification.md) · [Data model](docs/data-model.md) · [Decision record](docs/decisions.md) ·
[Native scanner capture](docs/scanner-native-capture.md) · [Methods on the scanner](docs/hiscan-methods.md)

## License

© 2026 Michael Sirkovich. All rights reserved. The source is public so that it can be read, evaluated
and cited; using, copying, modifying or distributing any part of it needs prior written permission
([LICENSE](LICENSE)). To cite it, use [CITATION.cff](CITATION.cff) or GitHub's "Cite this repository".

---

<p align="center"><sub>By <b>Michael Sirkovich</b>, Stage B of
<a href="https://github.com/Mish2000/fingerprint-level3-recognition-research">fingerprint-level3-recognition-research</a>,
under academic supervision.</sub></p>
