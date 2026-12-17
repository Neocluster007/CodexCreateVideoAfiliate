"""Offline publishing checks. Browser processes and accounts are never used here."""

import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from test_factory import PLAN, SRT

from factory import uploads, videos
from factory.engine import Engine


class UploadTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        e = self.e = Engine(Path(tmp.name))
        self.pub = uploads.Publisher(e)
        self.dest = uploads.destination(e, "youtube", "ช่องหนึ่ง", "@test")["id"]
        pid = e.create("Test", None, "sha", SRT, "BALANCED", "", 3)["id"]
        p = e.get(pid)
        p.update(plan=PLAN, revision=1)
        with e.db() as db:
            db.execute("UPDATE jobs SET state='COMPLETED'")
            self.job = e.submit(
                db,
                pid,
                "RENDER",
                {"highlight": PLAN["highlights"][0], "index": 0, "revision": 1},
                state="COMPLETED",
            )
            name = f"out-{self.job}"
            p["outputs"] = [{"path": name, "index": 0, "revision": 1, "title": "Demo"}]
            e.save(db, p)
            self.out = e.root / pid / name
            self.out.mkdir()
            self.clip = self.out / "clip.mp4"
            self.clip.write_bytes(b"video")
        self.proc = MagicMock()
        self.proc.stdin = io.StringIO()
        self.proc.poll.return_value = None

    def start(self, target=None):
        with (
            patch.object(uploads.subprocess, "Popen", return_value=self.proc),
            patch.object(uploads.threading, "Thread"),
            patch.object(uploads.shutil, "which", return_value="node"),
        ):
            return self.pub.start(self.job, target or self.dest, "Title", "Caption")["id"]

    def records(self):
        with self.e.db() as db:
            return uploads.snapshot(db)["uploads"]

    def test_use_same_mcp_profile_for_discovered_channel(self):
        from factory.browser import Browser

        self.pub.browser = Browser(self.e.root)
        target = uploads.destination(self.e, "youtube", "ชื่อใหม่", "@test", mcp=True)["id"]
        self.assertEqual(target, self.dest)
        self.start(target)
        config = json.loads(self.proc.stdin.getvalue())
        self.assertEqual(Path(config["profile"]), self.e.root / "browser" / "profile")
        self.assertEqual(set(config), {"profile", "platform", "handle"})
        self.assertIs(self.pub.browser.borrower, self.proc)

    def test_only_send_after_explicit_confirmation_and_save_history(self):
        uid = self.start()
        self.assertNotIn("clip.mp4", self.proc.stdin.getvalue())
        with self.assertRaises(ValueError):
            self.pub.command(uid, "attach")
        self.pub.event(uid, "CHOOSE", "browser")
        self.pub.event(uid, "READY", "match")
        with self.assertRaises(ValueError):
            videos.remove_clip(self.e, self.job)
        self.pub.command(uid, "attach")
        self.assertEqual(
            json.loads(self.proc.stdin.getvalue().splitlines()[1])["attach"], str(self.clip)
        )
        self.pub.event(uid, "ATTACHED", "ok")
        with self.assertRaises(ValueError):
            self.pub.command(uid, "attach")
        self.pub.event(uid, "UPLOADED", "receipt")
        for url in [
            "javascript:alert(1)",
            "https://youtube.com.evil.me/link",
            "https://www.facebook.com/post",
            "https://evil@youtube.com/video",
            "https://youtube.com/",
        ]:
            with self.assertRaises(ValueError):
                self.pub.command(uid, "published", url)
        self.pub.command(uid, "published", "https://youtu.be/12345678901")
        self.pub.event(uid, "CLOSED", "")
        self.assertEqual(self.records()[0]["state"], "PUBLISHED")
        with self.assertRaises(ValueError):
            self.start()
        videos.remove_clip(self.e, self.job)
        self.assertFalse(self.clip.exists())
        self.assertEqual(self.records()[0]["url"], "https://youtu.be/12345678901")
        with self.e.db() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM upload_events").fetchone()[0], 8)

    def test_profile_isolation_and_restart_uncertainty(self):
        uid = self.start()
        self.pub.event(uid, "CHOOSE", "")
        self.pub.event(uid, "READY", "")
        self.pub.command(uid, "attach")
        self.pub.event(uid, "ATTACHED", "")
        second = uploads.destination(self.e, "tiktok", "ช่องหนึ่ง", "test")["id"]
        self.assertNotEqual(self.dest, second)
        self.start(second)
        self.pub = uploads.Publisher(self.e)
        self.assertEqual([i["state"] for i in self.records()], ["CANCELLED", "CHECK"])
        with self.assertRaises(ValueError):
            self.start()
        self.pub.command(uid, "failed")
        self.assertGreater(self.start(), uid)

    def test_scheduled_no_early_upload_move_cancel_and_dedupe(self):
        import time

        from factory.browser import Browser

        pub = self.pub
        pub.browser = Browser(self.e.root)
        dest = uploads.destination(self.e, "youtube", "ช่อง", "test", mcp=True)["id"]
        now = int(time.time())
        uid = pub.schedule(self.job, dest, "Title", "Caption", now + 600, "AUTO", "GENERAL")["id"]
        pub.tick()
        self.assertEqual(self.records()[0]["state"], "SCHEDULED")
        with self.assertRaises(ValueError):
            self.start()
        with self.assertRaises(ValueError):
            videos.remove_clip(self.e, self.job)
        with self.assertRaises(ValueError):
            pub.schedule(self.job, dest, "other", "", now - 1, "MANUAL")
        pub.change(uid, "move", now + 120)
        self.assertEqual(self.records()[0]["scheduled"], now + 120)
        with (
            patch.object(uploads.time, "time", return_value=now + 121),
            patch.object(uploads.subprocess, "Popen", return_value=self.proc),
            patch.object(uploads.threading, "Thread"),
            patch.object(uploads.shutil, "which", return_value="node"),
        ):
            pub.tick()
            pub.tick()
        self.assertTrue(json.loads(self.proc.stdin.getvalue())["auto"])
        self.assertNotIn("clip.mp4", self.proc.stdin.getvalue())
        self.assertEqual(len(pub.procs), 1)
        self.assertEqual(self.records()[0]["state"], "OPENING")
        pub.command(uid, "cancel")
        self.assertEqual(self.records()[0]["state"], "CANCELLED")

    def test_due_manual_and_blocked_auto_survive_restart(self):
        from factory.browser import Browser

        live = uploads.destination(self.e, "youtube", "ช่อง", "test", mcp=True)["id"]
        other = uploads.destination(self.e, "youtube", "ช่องสอง", "second", mcp=True)["id"]
        uid = self.pub.schedule(self.job, live, "demo", "", 0, "MANUAL")["id"]
        auto = self.pub.schedule(self.job, other, "demo", "", 0, "AUTO", "GENERAL")["id"]
        self.pub = uploads.Publisher(self.e, Browser(self.e.root))
        with self.e.db() as db:
            db.execute("UPDATE destinations SET active=0 WHERE id=?", (other,))
        with patch.object(uploads.subprocess, "Popen") as launch:
            self.pub.tick()
            self.pub.tick()
            launch.assert_not_called()
        self.assertEqual([r["state"] for r in self.records()], ["BLOCKED", "DUE"])
        self.pub.command(uid, "published", "https://youtu.be/12345678901")
        self.assertGreater(self.records()[1]["published"], 0)
        with self.assertRaises(ValueError):
            self.start()
        self.pub.command(auto, "cancel")

    def test_digest_blocks_identical_output_with_new_job_id(self):
        import shutil

        uid = self.pub.schedule(self.job, self.dest, "demo", "", 0, "MANUAL")["id"]
        self.pub.command(uid, "published", "https://youtu.be/12345678901")
        with self.e.db() as db:
            row = db.execute("select pid,params from jobs where id=?", (self.job,)).fetchone()
            job = self.e.submit(db, row["pid"], "RENDER", json.loads(row["params"]), state="COMPLETED")
            p = self.e.get(row["pid"])
            folder = f"out-{job}"
            p["outputs"].append({"path": folder, "index": 0, "revision": 1, "title": "duplicate"})
            self.e.save(db, p)
            shutil.copytree(self.out, self.out.parent / folder)
        videos.remove_clip(self.e, self.job)
        with self.assertRaises(ValueError):
            self.pub.schedule(job, self.dest, "other", "", 0, "MANUAL")
        second = uploads.destination(self.e, "youtube", "ช่องสอง", "second")["id"]
        self.assertTrue(self.pub.schedule(job, second, "ok", "", 0, "MANUAL")["id"])

    def test_auto_only_supplies_file_after_ready_and_uncertain_not_resent(self):
        from factory.browser import Browser

        pub = self.pub
        pub.browser = Browser(self.e.root)
        live = uploads.destination(self.e, "youtube", "ช่อง", "test", mcp=True)["id"]
        uid = pub.schedule(self.job, live, "ชื่อ", "คำบรรยาย", 0, "AUTO", "GENERAL")["id"]
        with (
            patch.object(uploads.subprocess, "Popen", return_value=self.proc),
            patch.object(uploads.threading, "Thread"),
            patch.object(uploads.shutil, "which", return_value="node"),
        ):
            pub.tick()
        self.proc.stdout = io.StringIO('{"state":"CHOOSE"}\n{"state":"READY"}\n{"state":"ATTACHED"}\n')
        self.proc.stdin.close = lambda: None
        pub.listen(uid, self.proc)
        self.assertEqual(
            json.loads(self.proc.stdin.getvalue().splitlines()[1])["attach"], str(self.clip)
        )
        self.assertEqual(self.records()[0]["state"], "CHECK")
        with self.assertRaises(ValueError):
            pub.schedule(self.job, live, "ชื่อ", "", 0, "AUTO", "GENERAL")

    def test_publication_requires_audience_and_real_transition_then_blocks_repeats(self):
        from factory.browser import Browser

        pub = self.pub
        pub.browser = Browser(self.e.root)
        with self.assertRaises(ValueError):
            pub.schedule(self.job, self.dest, "demo", "", 0, "AUTO", "GENERAL")
        dest = uploads.destination(self.e, "youtube", "ช่อง", "UC" + "a" * 22, mcp=True)["id"]
        with self.assertRaises(ValueError):
            pub.schedule(self.job, dest, "demo", "", 0, "AUTO")
        uid = pub.schedule(self.job, dest, "demo", "", 0, "AUTO", "KIDS")["id"]
        pub.event(uid, "PUBLISHED", "premature")
        self.assertEqual(self.records()[0]["state"], "SCHEDULED")
        with (
            patch.object(uploads.subprocess, "Popen", return_value=self.proc),
            patch.object(uploads.threading, "Thread"),
            patch.object(uploads.shutil, "which", return_value="node"),
        ):
            pub.tick()
        self.assertEqual(json.loads(self.proc.stdin.getvalue())["audience"], "KIDS")
        link = "https://youtu.be/12345678901"
        self.proc.stdout = io.StringIO(
            "".join(
                json.dumps({"state": state, "url": link}) + "\n"
                for state in ("CHOOSE", "READY", "ATTACHED", "PUBLISHING", "PUBLISHED")
            )
        )
        pub.listen(uid, self.proc)
        row = self.records()[0]
        self.assertEqual((row["state"], row["url"]), ("PUBLISHED", link))
        self.assertGreater(row["published"], 0)
        restarted = uploads.Publisher(self.e, pub.browser)
        for mode in ("AUTO", "MANUAL"):
            with self.assertRaises(ValueError):
                restarted.schedule(self.job, dest, "again", "", 0, mode, "GENERAL")

    def test_destinations_and_source_validation(self):
        for platform, handle in [
            ("other", "a"),
            ("youtube", "../other"),
            ("tiktok", "@a/b"),
            ("facebook", "https://facebook.com/foo"),
        ]:
            with self.assertRaises(ValueError):
                uploads.destination(self.e, platform, "name", handle)
        self.assertEqual(uploads.destination(self.e, "youtube", "New name", "@TEST")["id"], self.dest)
        with self.e.db() as db:
            draft = uploads.clip_info(self.e, db, self.job)[1]
            self.assertIn("#", draft["caption"])
            self.assertEqual(draft["title"], PLAN["highlights"][0]["seo_title"])
        self.clip.unlink()
        self.clip.symlink_to(self.e.root / "factory.sqlite")
        with self.assertRaises(ValueError):
            self.start()
        self.assertFalse(self.records())
