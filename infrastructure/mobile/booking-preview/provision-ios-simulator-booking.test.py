from concurrent.futures import ThreadPoolExecutor
import fcntl
import json
import os
from pathlib import Path
import runpy
import tempfile
from threading import Event
import unittest
from unittest.mock import patch


provisioner = runpy.run_path(
    str(Path(__file__).with_name("provision-ios-simulator-booking.py"))
)


class ProvisionSessionTests(unittest.TestCase):
    def test_competing_provisioners_cannot_replace_a_pending_session(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            container = root / "CoreSimulator" / "Devices" / "synthetic-app"
            container.mkdir(parents=True)
            first_fixture = root / "first.json"
            second_fixture = root / "second.json"
            for fixture, bearer in (
                (first_fixture, "synthetic.first.session"),
                (second_fixture, "synthetic.second.session"),
            ):
                fixture.touch(mode=0o600)
                fixture.write_text(json.dumps({
                    "origin": "https://127.0.0.1:12345",
                    "bearer": bearer,
                }))

            first_replacing = Event()
            release_first = Event()
            second_blocked = Event()
            flock = fcntl.flock
            replace = os.replace

            def observe_lock_attempt(lock, operation):
                if first_replacing.is_set():
                    with self.assertRaises(BlockingIOError):
                        flock(lock, operation | fcntl.LOCK_NB)
                    second_blocked.set()
                flock(lock, operation)

            def hold_first_replace(source, destination):
                if not first_replacing.is_set():
                    first_replacing.set()
                    if not release_first.wait(timeout=5):
                        raise TimeoutError("First provisioner was not released")
                replace(source, destination)

            with (
                patch.object(fcntl, "flock", side_effect=observe_lock_attempt),
                patch.object(os, "replace", side_effect=hold_first_replace),
            ):
                with ThreadPoolExecutor(max_workers=2) as executor:
                    first = executor.submit(provisioner["provision"], first_fixture, container)
                    try:
                        self.assertTrue(first_replacing.wait(timeout=5))
                        second = executor.submit(provisioner["provision"], second_fixture, container)
                        self.assertTrue(second_blocked.wait(timeout=5))
                    finally:
                        release_first.set()
                    first.result(timeout=5)
                    with self.assertRaisesRegex(ValueError, "Unconsumed test session"):
                        second.result(timeout=5)

            manifest = (
                container / "Library" / "Application Support"
                / provisioner["BOOKING_TEST_BUNDLE"] / provisioner["PERSISTENCE_FOLDER"]
                / "manifest.json"
            )
            session = json.loads(manifest.read_text())[provisioner["SESSION_KEY"]]
            self.assertEqual(json.loads(session)["bearer"], "synthetic.first.session")

    def test_pending_session_cannot_be_replaced(self):
        for partner in (False, True):
            with self.subTest(partner=partner), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                container = root / "CoreSimulator" / "Devices" / "synthetic-app"
                key_name = "PARTNER_SESSION_KEY" if partner else "SESSION_KEY"
                bundle_name = "PARTNER_TEST_BUNDLE" if partner else "BOOKING_TEST_BUNDLE"
                key = provisioner[key_name]
                folder = (
                    container / "Library" / "Application Support"
                    / provisioner[bundle_name] / provisioner["PERSISTENCE_FOLDER"]
                )
                folder.mkdir(parents=True)
                manifest = folder / "manifest.json"
                manifest.write_text(json.dumps({"fixture-state": "preserved"}))
                fixture = root / "session.json"
                session = {
                    "origin": "https://127.0.0.1:12345",
                    "bearer": "synthetic.first.session",
                }
                fixture.touch(mode=0o600)
                fixture.write_text(json.dumps(session))

                provisioner["provision"](fixture, container, partner)
                initial_manifest = manifest.read_bytes()
                before_retry = manifest.stat()
                provisioner["provision"](fixture, container, partner)
                after_retry = manifest.stat()
                self.assertEqual(after_retry.st_ino, before_retry.st_ino)
                self.assertEqual(after_retry.st_mtime_ns, before_retry.st_mtime_ns)
                self.assertEqual(manifest.read_bytes(), initial_manifest)

                session["bearer"] = "synthetic.next.session"
                fixture.write_text(json.dumps(session))
                with self.assertRaisesRegex(ValueError, "Unconsumed test session"):
                    provisioner["provision"](fixture, container, partner)
                self.assertEqual(manifest.read_bytes(), initial_manifest)

                values = json.loads(initial_manifest)
                del values[key]
                manifest.write_text(json.dumps(values))
                provisioner["provision"](fixture, container, partner)
                current = json.loads(manifest.read_text())
                self.assertEqual(current["fixture-state"], "preserved")
                self.assertEqual(json.loads(current[key])["bearer"], session["bearer"])


if __name__ == "__main__":
    unittest.main()
