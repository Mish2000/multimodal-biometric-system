"""The server's commands, run from server/ with the multimodal-server environment:

    python -m mbs setup                                    key file, local/server.toml, cluster, databases
    python -m mbs db start | stop | status
    python -m mbs create-admin --username NAME --email ADDRESS     prints a one-time password (H12)
    python -m mbs serve                                    the API on 127.0.0.1 (H11), after bringing the tables up to date;
                                                           messages to users go to local/outbox/ (H32)
    python -m mbs serve --stop-when-stdin-closes           as the client starts it: it stops when its input closes (H67)
"""

from __future__ import annotations

import argparse
import sys

from . import accounts, logs, postgres
from . import config as settings
from . import keys as keyring
from .db import migrate, open_databases

STARTUP_FAILURE = 3  # uvicorn's exit code when the server could not start, such as a port another program holds


def setup(_args) -> None:
    if settings.LOCAL.exists():
        if settings.record_server_python():
            print(f"added server_python to {settings.LOCAL}: the client starts the server with it (H67)")
        config = settings.load()
    else:
        config = settings.defaults()
        settings.write(config)
        print(f"wrote {settings.LOCAL}")
    if config.key_file.exists():
        keys = keyring.load(config.key_file)
    else:
        keys = keyring.create(config.key_file)
        print(f"created the key file {config.key_file}; only this Windows user can read it.\n"
              "Keep a backup copy of it somewhere safe: without it the stored data cannot be read.")
    if postgres.initialize(config, keys):
        print(f"created the PostgreSQL cluster in {config.data_dir}")
    started = postgres.start(config)
    try:
        postgres.bootstrap(config, keys)
        databases = open_databases(config, keys)
        migrate(databases)
        databases.dispose()
        print("the accounts and biometric databases are ready")
    finally:
        if started:
            postgres.stop(config)


def db(args) -> None:
    config = settings.load()
    if args.action == "start":
        postgres.start(config)
    elif args.action == "stop":
        postgres.stop(config)
    print("running" if postgres.running(config) else "stopped")


def create_admin(args) -> None:
    config = settings.load()
    keys = keyring.load(config.key_file)
    started = postgres.start(config)
    try:
        databases = open_databases(config, keys)
        try:
            one_time = accounts.first_administrator(databases, args.username, args.email)
        except accounts.AccountError as e:
            sys.exit(f"not created: {e.code}")
        finally:
            databases.dispose()
        print(f"administrator {args.username} created. One-time password (change it at the first sign-in):\n{one_time}")
    finally:
        if started:
            postgres.stop(config)


def serve(args) -> None:
    import uvicorn

    from . import face, fingerprint, lifetime, voice
    from .api import create_app
    from .outbox import Outbox

    config = settings.load()
    keys = keyring.load(config.key_file)
    try:
        lock = lifetime.hold()  # one server at a time: a server still stopping finishes first (H67)
    except lifetime.ServerBusy as busy:
        sys.exit(f"not started: {busy}")
    started = postgres.start(config)
    databases = open_databases(config, keys)
    fingerprints, missing = fingerprint.from_config(config)
    if fingerprints is None:
        print(f"fingerprint enrolment is unavailable ({missing}); server/README.md says how to set it up")
    else:
        fingerprints.warm_up()  # the engines start in the background (H13)
    faces, missing = face.from_config(config)
    if faces is None:
        print(f"the face is unavailable ({missing}); server/README.md says how to set it up")
    else:
        faces.warm_up()
    voices, missing = voice.from_config(config)
    if voices is None:
        print(f"the voice is unavailable ({missing}); server/README.md says how to set it up")
    else:
        voices.warm_up()
    try:
        migrate(databases)  # a newer version of the server brings its tables up to date before it answers
        owned = args.stop_when_stdin_closes
        # Started by the client (H67): its requests end with its window, and a stop waits at most ten seconds for
        # any that remain.
        server = uvicorn.Server(uvicorn.Config(create_app(databases, keys, Outbox(), fingerprints, faces, voices),
                                               host="127.0.0.1", port=config.server_port, log_level="info",
                                               timeout_graceful_shutdown=10 if owned else None))
        if owned:
            lifetime.stop_when_input_closes(server)
        try:
            server.run()
        except KeyboardInterrupt:
            pass  # uvicorn raises Ctrl+C again once it has stopped; uvicorn.run ends quietly there too
        if not server.started:
            sys.exit(STARTUP_FAILURE)  # as uvicorn.run ends when the port cannot be taken
    finally:
        if fingerprints is not None:
            fingerprints.close()
        if faces is not None:
            faces.close()
        if voices is not None:
            voices.close()
        databases.dispose()
        if started:
            postgres.stop(config)
        lock.close()


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m mbs", description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("setup").set_defaults(run=setup)
    database = commands.add_parser("db")
    database.add_argument("action", choices=["start", "stop", "status"])
    database.set_defaults(run=db)
    admin = commands.add_parser("create-admin")
    admin.add_argument("--username", required=True)
    admin.add_argument("--email", required=True)
    admin.set_defaults(run=create_admin)
    serving = commands.add_parser("serve")
    serving.add_argument("--stop-when-stdin-closes", action="store_true",
                         help="stop when standard input closes, as the client that started the server ends (H67)")
    serving.set_defaults(run=serve)
    args = parser.parse_args(argv)
    logs.configure()
    args.run(args)


if __name__ == "__main__":
    main()
