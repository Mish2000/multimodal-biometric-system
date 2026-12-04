"""H67: the server's lifetime when the client starts it, and the setting the client reads to start it."""

from __future__ import annotations

import os
import sys
import time
import tomllib
from pathlib import Path

import pytest

from mbs import config as settings
from mbs import lifetime


class FakeServer:
    should_exit = False


def test_the_server_stops_when_its_input_closes():
    read_end, write_end = os.pipe()
    server = FakeServer()
    with open(read_end, "rb") as stream:
        watcher = lifetime.stop_when_input_closes(server, stream)
        time.sleep(0.2)
        assert not server.should_exit, "an open input keeps the server running"
        os.close(write_end)  # the client closed or ended
        watcher.join(timeout=5)
        assert server.should_exit


def test_one_server_at_a_time(tmp_path):
    lock = tmp_path / "server.lock"
    first = lifetime.hold(lock)
    try:
        started = time.monotonic()
        with pytest.raises(lifetime.ServerBusy):
            lifetime.hold(lock, wait=0.6)
        assert time.monotonic() - started >= 0.5, "a second server waits for the first to end before it gives up"
    finally:
        first.close()
    second = lifetime.hold(lock, wait=0.6)  # the first ended: the lock is free again
    second.close()


def test_setup_adds_the_servers_python_to_an_older_settings_file(tmp_path):
    path = tmp_path / "server.toml"
    written = settings.Config(postgres_bin=tmp_path / "bin", data_dir=tmp_path / "data", database_port=55432,
                              key_file=tmp_path / "keys.json", server_port=55433)
    settings.write(written, path)
    before = path.read_text(encoding="utf-8")
    assert "\nserver_python =" not in before, "a file written before H67 names no python"
    assert settings.load(path).server_python is None

    assert settings.record_server_python(path, Path("C:/envs/multimodal-server/python.exe"))
    after = path.read_text(encoding="utf-8")
    assert after.startswith(before), "the file's other lines stay as they were"
    with open(path, "rb") as f:
        assert tomllib.load(f)["server_python"] == "C:/envs/multimodal-server/python.exe"
    assert settings.load(path).server_python == Path("C:/envs/multimodal-server/python.exe")

    assert not settings.record_server_python(path, Path("C:/elsewhere/python.exe")), "a named python is kept"
    assert path.read_text(encoding="utf-8") == after


def test_a_new_settings_file_names_this_python(tmp_path):
    path = tmp_path / "server.toml"
    settings.write(settings.defaults(), path)
    assert settings.load(path).server_python == Path(sys.executable)
