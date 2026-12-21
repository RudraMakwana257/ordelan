import json
from pathlib import Path
import runpy
import tempfile
import unittest


provisioner = runpy.run_path(
    str(Path(__file__).with_name("provision-ios-simulator-booking.py"))
)


class ProvisionSessionTests(unittest.TestCase):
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
