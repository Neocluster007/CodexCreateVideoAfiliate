import hashlib
import http.client
import io
import json
import shlex
import ssl
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from factory.engine import Engine
from factory.transfer import Transfer, private
from factory.transfer_client import checked_path, restore
from factory.uploads import Publisher


class TestTransfer(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.engine = Engine(self.root / "original")
        Publisher(self.engine)
        self.service = Transfer(self.engine)
        self.addCleanup(self.service.close)
        mock = patch("factory.transfer.addresses", return_value=["127.0.0.1"])
        mock.start()
        self.addCleanup(mock.stop)

    def start(self):
        self.service.start("127.0.0.1")
        return self.service.info()

    def test_full_move_and_pause(self):
        dbroot = self.engine.root
        src = dbroot / "tmpfile"
        src.write_bytes(b"abc" * 700000)
        pid = self.engine.create("ภาษาไทย", src, "sha", "", "BALANCED", "", 2)["id"]
        out = dbroot / pid / "out-91"
        out.mkdir()
        (out / "clip.mp4").write_bytes(b"test")
        for excluded in ("browser", "upload-profiles", "other"):
            (dbroot / excluded).mkdir()
            (dbroot / excluded / "private.txt").write_text("sentinel")
        (dbroot / "downloads").mkdir()
        (dbroot / "downloads" / "1abcd23EFGH.mp4").write_bytes(b"download")
        (dbroot / pid / "auth.json").write_bytes(b"omit")
        self.engine.configure(test="ทดสอบ")
        info = self.start()
        self.assertEqual(info["state"], "ready")
        self.assertTrue(info["commands"]["windows"].startswith('py -3 -I -c "'))
        cmd = shlex.split(info["commands"]["ubuntu"])
        self.assertEqual(cmd[1:3], ["-I", "-c"])
        self.assertEqual(shlex.split(info["commands"]["windows"])[2:], cmd[1:])
        with self.engine.activity() as allowed:
            self.assertFalse(allowed)
        with self.assertRaises(ValueError):
            self.service.resume()
        with self.assertRaises(ValueError):
            self.start()
        bad = cmd.copy()
        bad[3] = bad[3].replace("getpeercert(True)).hexdigest()", "getpeercert(True)).hexdigest()+'x'")
        test = subprocess.run(
            bad + ["--copy-only"], cwd=self.root, capture_output=True, timeout=12, check=False
        )
        self.assertIn(b"Wrong server", test.stderr)
        result = subprocess.run(
            cmd + ["--copy-only"], cwd=self.root, capture_output=True, timeout=18, check=False
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(b"100%", result.stdout)
        target = self.root / "AI-Content-Factory"
        new = Engine(target / "data")
        self.assertEqual(new.hold, "target")
        self.assertEqual(Engine(dbroot).hold, "source")
        self.assertEqual(new.config()["test"], "ทดสอบ")
        self.assertEqual(new.get(pid), self.engine.get(pid))
        self.assertEqual((new.root / pid / "source").read_bytes(), b"abc" * 700000)
        self.assertEqual((new.root / pid / "out-91/clip.mp4").read_bytes(), b"test")
        self.assertEqual((new.root / "downloads/1abcd23EFGH.mp4").read_bytes(), b"download")
        self.assertTrue((target / "factory/transfer_client.py").exists())
        self.assertTrue((target / "web/fonts/thai.woff2").exists())
        for p in ("browser", "upload-profiles", "other", pid + "/auth.json"):
            self.assertFalse((new.root / p).exists())
        self.assertEqual(self.service.info()["state"], "sent")
        self.assertFalse(self.service.info()["commands"])
        self.assertFalse(self.service.session.claim(cmd[-1].split(str(info["port"]))[-1], None))
        self.service.resume()
        self.assertFalse(self.engine.marker.exists())
        self.assertTrue(new.marker.exists())
        with self.assertRaises(ValueError):
            restore(io.BytesIO(), self.root)

    def test_expiry_and_revoke(self):
        with patch("factory.transfer.TTL", 0.2):
            self.start()
            time.sleep(0.5)
        self.assertEqual(self.service.info()["state"], "expired")
        self.assertEqual(self.engine.hold, "source")
        info = self.start()
        c = http.client.HTTPSConnection(
            "127.0.0.1", info["port"], context=ssl._create_unverified_context(), timeout=3
        )
        c.request("GET", "/wrong")
        self.assertEqual(c.getresponse().status, 404)
        c.close()
        self.assertEqual(self.service.info()["state"], "ready")
        self.service.close()
        self.assertEqual(self.service.info()["state"], "stopped")
        self.assertFalse(self.service.info()["commands"])

    def test_busy_and_invalid_network(self):
        with self.engine.activity() as allowed:
            self.assertTrue(allowed)
            with self.assertRaises(ValueError):
                self.start()
        with self.assertRaises(ValueError):
            self.service.start("0.0.0.0")
        self.assertFalse(private("8.8.8.8"))
        self.assertTrue(private("192.168.1.2"))
        self.assertFalse(self.engine.hold)
        with self.engine.db() as db:
            db.execute("INSERT INTO jobs(state) VALUES('RUNNING')")
        with self.assertRaises(ValueError):
            self.start()
        self.assertFalse(self.engine.hold)

    def test_integrity_and_paths(self):
        for name in ("../abc", "/etc", "C:/a", "foo\\bar", "a/NUL.txt", "a//b"):
            with self.assertRaises(ValueError):
                checked_path(self.root, name)
        manifest = json.dumps([["run.py", 3]]).encode()
        data = len(manifest).to_bytes(4, "big") + manifest
        for body in [b"a", b"abc" + hashlib.sha256(b"def").digest()]:
            with self.assertRaises(ValueError):
                restore(io.BytesIO(data + body), self.root)
        self.assertEqual([f.name for f in self.root.iterdir()], ["original"])

    def test_restarted_target_never_starts_schedulers_until_release(self):
        self.engine.marker.write_text("target", encoding="ascii")
        restored = Engine(self.engine.root)
        publisher = Publisher(restored)
        control = Transfer(restored)
        with (
            patch.object(restored, "refresh"),
            patch.object(restored, "tick", return_value=False) as jobs,
            patch.object(publisher, "tick") as uploads,
            patch("factory.autopost.fill") as plans,
            patch("factory.videos.scan") as scan,
            patch("factory.videos.fetch_duration", return_value=False),
        ):
            try:
                restored.start()
                publisher.monitor()
                time.sleep(0.2)
                for mock in (jobs, uploads, plans, scan):
                    mock.assert_not_called()
                with restored.activity(allow_target=True) as allowed:
                    self.assertTrue(allowed)
                    with self.assertRaises(ValueError):
                        control.resume()
                control.resume()
                for _ in range(40):
                    if all(mock.called for mock in (jobs, uploads, plans, scan)):
                        break
                    time.sleep(0.1)
                for mock in (jobs, uploads, plans, scan):
                    self.assertTrue(mock.called)
            finally:
                publisher.close()
                restored.close()

    def test_reject_symlink_and_interrupted_transfer(self):
        root = self.engine.root
        folder = root / ("d" * 32)
        folder.mkdir()
        try:
            (folder / "source").symlink_to(root / "factory.sqlite")
        except OSError:
            self.skipTest("symlinks unavailable")
        with self.assertRaises(ValueError):
            self.start()
        self.assertFalse(self.engine.hold)
        (folder / "source").unlink()
        (folder / "source").write_bytes(b"abc")
        info = self.start()
        (folder / "source").write_bytes(b"changed")
        result = subprocess.run(
            shlex.split(info["commands"]["ubuntu"]) + ["--copy-only"],
            cwd=self.root,
            capture_output=True,
            timeout=18,
            check=False,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.service.info()["state"], "failed")
        self.assertFalse((self.root / "AI-Content-Factory").exists())
        self.assertTrue(self.engine.marker.exists())
