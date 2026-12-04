"""The server's lifetime (H67): one server at a time on this PC, and an end with the client that started it.

The client starts the server when it opens and stops it when it closes. It holds the server's standard input open
for as long as it runs, so the input closes when the client closes or ends in any other way; the server then stops
as Ctrl+C stops it, closing the engines and the databases and stopping PostgreSQL if it started it. Windows offers
no gentler signal for another process to send: Node's kill() ends a process at once, before any of that can run.

A server that stops takes a few seconds, and a new one started meanwhile (the client opened again at once) would
find PostgreSQL still running, take it as someone else's, and lose it when the old server stopped it. So a server
holds a lock for as long as it runs, and a new one waits for it. The system releases the lock when the process
ends, however it ends.
"""

from __future__ import annotations

import sys
import threading
import time
from pathlib import Path
from typing import BinaryIO, Protocol

from .config import REPOSITORY

LOCK = REPOSITORY / "local" / "server.lock"


class ServerBusy(Exception):
    """Another server still runs on this PC, or is still stopping."""


def hold(path: Path = LOCK, wait: float = 30.0) -> BinaryIO:
    """Lock `path` for this process's life, waiting up to `wait` seconds for another server to end. The open file is
    the lock: keep it open until the process ends."""
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = open(path, "a+b")
    deadline = time.monotonic() + wait
    while True:
        try:
            _lock(handle)
            return handle
        except OSError:
            if time.monotonic() >= deadline:
                handle.close()
                raise ServerBusy("another server runs on this PC, or is still stopping") from None
            time.sleep(0.2)


def _lock(handle: BinaryIO) -> None:
    if sys.platform == "win32":
        import msvcrt

        handle.seek(0)
        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
    else:
        import fcntl

        fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)


class Stoppable(Protocol):
    should_exit: bool


def stop_when_input_closes(server: Stoppable, stream: BinaryIO | None = None) -> threading.Thread:
    """Watch the standard input (or `stream`) and ask `server` to stop when it closes. Nothing is ever written to
    it: read() returns nothing only at its end."""
    source = stream if stream is not None else sys.stdin.buffer

    def watch() -> None:
        try:
            while source.read(4096):
                pass
        except (OSError, ValueError):
            pass  # a broken or closed input ends the same way
        server.should_exit = True

    thread = threading.Thread(target=watch, name="client-input", daemon=True)
    thread.start()
    return thread
