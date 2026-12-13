# Offscreen check of the client

An end-to-end check of the built client (H26) against a throwaway server: the real page, preload, bridge and window
security in Electron, offscreen, and the real API with its own PostgreSQL cluster, keys held only in memory and free
ports. It never touches the real cluster or key file, and it opens nothing on the desktop.

It uses synthetic data only: the accounts are made up, the camera is Chromium's own synthetic one (H48), and the
microphone plays a recording that `voice_files.py` computes (H54). Fingerprint captures are a person's, so none is in
the repository: `--captures` names a git-ignored folder of ScannerCapture's captures (H9), whose files the check picks
by finger position and placement.

```bash
# from the repository root, with the multimodal-server environment, after `npm run build` in client/
python tools/client-check/run.py NAME                                  # what needs no engine
python tools/client-check/run.py NAME --captures DIR --identify       # the fingerprint engines, 1:1 and 1:N
python tools/client-check/run.py NAME --face --voice                   # the face and voice engines
```

Without options it checks the screens before sign-in while the client starts its server and after a start that failed
(H67: a stand-in tells the page what the client's launcher would, since the throwaway server runs already),
registration with the mobile phone and the password meter, sign-in, sign-out, password recovery through the outbox, the theme and the language in both directions, the administrator's one-time password,
disabling an account and a new administrator, and the stories of OpenCV SIFT and SIFT + geometry (H78: opened from a
method card, each scene's words and fit, one size of the stage through every change of scene, a pause, jumps from
the pointer and the keyboard, reduced motion, the count against the server's threshold, Escape and the sibling's
story) and of Pore SIFT and Pore CNN (their data's own chunk, the first frame, each scene's words and fit, one size of
the stage, each count against the server's threshold, the sibling's story and Escape). The options add the engines, each found as the server finds it
(`local/server.toml`): `--captures DIR` with `--identify`, `--pore`, `--learned`, `--match-view` and
`--identify-methods` for the fingerprint methods, and `--face` and `--voice` for the other modalities; `--page URL`
checks the development server's page (`dev_server.mts`) instead of the built one. `--shots`, for the review of a
visual change, also takes every screenshot in both themes at the client's default window (1280 x 820) and its
smallest (1024 x 680), in `shots-NAME/matrix/`, and lists in `shots-NAME/layout.json` whatever runs off the window or
is cut. The captures may be synthetic prints, named as ScannerCapture names them.

Everything the check writes goes to the git-ignored `local/client-check/`: `NAME-server.log`, `NAME-check.log`,
`shots-NAME/` and `run-NAME/`, whose throwaway cluster is removed at the end. The check without options also runs on
GitHub's runners with every push that changes the client, the server, their environments or this check
(`.github/workflows/checks.yml`, H79).

| File | What it does |
| --- | --- |
| `run.py` | starts the throwaway server, runs the check in Electron, then stops the server |
| `throwaway_server.py` | the server with its own cluster, as the server's tests make theirs |
| `check.mts` | the check itself, in Electron's main process |
| `voice_files.py` | the synthetic recordings: the microphone's WAV, the same as an MP3 file and at 8 kHz |
| `dev_server.mts` | the renderer's development server without Electron |
| `tsconfig.json` | the type check of the two TypeScript files, run by the client's `npm run typecheck` |

`check.mts` and `dev_server.mts` are TypeScript that Electron and Node.js run as it is, removing the types when they
load a file. The client's `npm run typecheck` checks those types, against the types of the client's own bridge and
window, and its `npm run lint` lints both files.
