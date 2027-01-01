"""Prepare app-private storage only inside a disposable Ordelan simulator."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import stat
import tempfile
from urllib.parse import urlsplit

SESSION_KEY = "ordelan:ci:one-time-booking-session"
PERSISTENCE_FOLDER = "RCTAsyncLocalStorage_V1"
BOOKING_TEST_BUNDLE = "in.ordelan.local.customer"
PARTNER_TEST_BUNDLE = "in.ordelan.local.partner"
PARTNER_SESSION_KEY = "ordelan:ci:one-time-partner-offer-session"


# Allow formatting whitespace around the small inline storage value.
MAX_SESSION_FILE_BYTES = 16 * 1024


def read_private_fixture(path: Path) -> dict:
    # A named pipe can block at open, before any attempt to read it.
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
    try:
        mode = os.fstat(fd).st_mode
        if not stat.S_ISREG(mode):
            raise ValueError("Test session must be a regular file")
        if mode & 0o077:
            raise ValueError("Test session file must not be shared")
        with os.fdopen(fd, "rb", closefd=False) as source:
            raw = source.read(MAX_SESSION_FILE_BYTES + 1)
        if len(raw) > MAX_SESSION_FILE_BYTES:
            raise ValueError("Test session file exceeds 16 KiB")
        return json.loads(raw.decode("utf-8"))
    finally:
        os.close(fd)


def provision(fixture_path: Path, container: Path, partner: bool = False) -> None:
    if not container.is_dir():
        raise ValueError("Expected an installed simulator app data container")
    if str(container.resolve()).find("/CoreSimulator/Devices/") == -1:
        raise ValueError("Refusing to write outside a disposable simulator container")
    fixture = read_private_fixture(fixture_path)
    origin = urlsplit(fixture["origin"])
    if origin.scheme != "https" or origin.hostname != "127.0.0.1" or not origin.port:
        raise ValueError("Test session origin is not loopback HTTPS")
    if origin.username or origin.password or origin.path not in ("", "/") or origin.query or origin.fragment:
        raise ValueError("Invalid loopback fixture origin")
    if not re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", fixture["bearer"]):
        raise ValueError("Required a short-lived signed test session")
    if not partner:
        fixture["loseFirstResponse"] = True
    seed = json.dumps(fixture, separators=(",", ":"))
    if len(seed) > 1024 or not seed.isascii():
        raise ValueError("Test session must fit an inline AsyncStorage value")
    folder = (container / "Library" / "Application Support" /
              (PARTNER_TEST_BUNDLE if partner else BOOKING_TEST_BUNDLE) / PERSISTENCE_FOLDER)
    folder.mkdir(parents=True, exist_ok=True)
    manifest = folder / "manifest.json"
    session_key = PARTNER_SESSION_KEY if partner else SESSION_KEY
    # Lock a stable file since replacing the manifest changes its inode.
    # The runner provisions before launch, so this lock coordinates provisioners.
    with (folder / ".booking-fixture.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        values = json.loads(manifest.read_text()) if manifest.exists() else {}
        if not isinstance(values, dict):
            raise ValueError("Existing test storage is not an AsyncStorage manifest")
        if session_key in values:
            if values[session_key] != seed:
                raise ValueError("Unconsumed test session belongs to another fixture")
            return
        values[session_key] = seed
        fd, pending = tempfile.mkstemp(dir=folder, prefix=".booking-fixture.")
        try:
            with os.fdopen(fd, "w") as output:
                json.dump(values, output, separators=(",", ":"))
            os.replace(pending, manifest)
        finally:
            Path(pending).unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("private_session", type=Path)
    parser.add_argument("disposable_simulator_container", type=Path)
    parser.add_argument("--partner", action="store_true")
    args = parser.parse_args()
    provision(args.private_session, args.disposable_simulator_container, args.partner)
