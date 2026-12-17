"""Regression tests for the persistent video library. No YouTube traffic."""

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from factory import feeds, videos
from factory.engine import Engine

CHANNEL = "UC" + "a" * 22
VIDEO = "abcde123456"
OTHER = "01234567890"


class VideoTests(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.engine = Engine(Path(root.name))
        with self.engine.db() as db:
            db.execute("INSERT INTO feeds(channel) VALUES(?)", (CHANNEL,))
            for v in (VIDEO, OTHER):
                db.execute(
                    "INSERT INTO inbox(id,title,channel,ts,published) VALUES(?,?,?,?,?)",
                    (v, "ชื่อคลิป " + v, CHANNEL, 100, 80),
                )
        available = patch.object(videos, "available", return_value=True)
        available.start()
        self.addCleanup(available.stop)

    def row(self, video=VIDEO):
        return next(v for v in self.engine.dashboard(True)["inbox"] if v["id"] == video)

    def test_lookup_caches_public_metadata_only(self):
        raw = json.dumps({"videoDetails": {"videoId": VIDEO, "lengthSeconds": "3901"}})
        self.assertEqual(videos.timing_from_page(raw, VIDEO), (3901, ""))
        self.assertEqual(videos.timing_from_page(raw, OTHER), (None, ""))
        self.assertEqual(
            videos.timing_from_page(
                raw.replace('"lengthSeconds"', '"isLive":true,"lengthSeconds"'), VIDEO
            ),
            (None, "LIVE"),
        )
        with patch.object(feeds, "download", return_value=raw.encode()) as read:
            self.assertTrue(videos.fetch_duration(self.engine))
            self.assertTrue(videos.fetch_duration(self.engine))
            self.assertFalse(videos.fetch_duration(self.engine))
            self.assertEqual(read.call_count, 2)
        self.assertEqual(self.row()["duration"], 3901)
        self.assertIsNone(self.row(OTHER)["duration"])
        self.assertEqual(self.engine.dashboard()["jobs"], [])

    def test_upcoming_is_not_a_zero_duration_download(self):
        raw = json.dumps({"videoDetails": {"videoId": VIDEO, "lengthSeconds": "0", "isUpcoming": True}})
        with patch.object(feeds, "download", return_value=raw.encode()):
            videos.fetch_duration(self.engine)
            videos.fetch_duration(self.engine)
        self.assertEqual(self.row()["broadcast"], "UPCOMING")
        self.assertIsNone(self.row()["duration"])
        self.assertEqual(videos.manage(self.engine, "queue", [VIDEO])["changed"], 0)
        self.assertEqual(self.engine.dashboard()["jobs"], [])

    def test_selection_and_queue_survive_restart(self):
        videos.manage(self.engine, "select", [VIDEO, OTHER])
        self.engine = Engine(self.engine.root)
        self.assertTrue(self.row()["selected"])
        self.assertFalse(self.engine.tick("download"))
        videos.manage(self.engine, "queue", [VIDEO, VIDEO])
        self.assertTrue(self.row(OTHER)["selected"])
        self.assertFalse(self.row()["selected"])
        self.assertEqual(self.row()["state"], "QUEUED")
        self.assertEqual(videos.manage(self.engine, "queue", [VIDEO])["changed"], 0)
        with self.engine.db() as db:
            db.execute("UPDATE jobs SET state='RUNNING'")
        self.engine = Engine(self.engine.root)
        self.assertEqual(self.row()["state"], "QUEUED")
        self.assertEqual(self.engine.dashboard()["jobs"][0]["video_title"], "ชื่อคลิป " + VIDEO)
        with self.assertRaises(ValueError):
            feeds.manage(self.engine, "remove", CHANNEL)
        self.engine.control("cancel", self.row()["job"])
        self.assertEqual(self.row()["state"], "CANCELLED")
        self.assertFalse(self.engine.tick("download"))

    def test_reject_unknown_id_atomic_batch(self):
        for invalid in ("../demo.mp4", "zzzzzzzzzzz", "https://example.com"):
            with self.assertRaises(ValueError):
                videos.manage(self.engine, "queue", [VIDEO, invalid])
            self.assertIsNone(self.row()["job"])

    def test_no_false_completion_and_retry(self):
        videos.manage(self.engine, "queue", [VIDEO])

        def fail(*args):
            self.assertEqual(self.row()["state"], "RUNNING")
            raise ValueError("failed")

        with patch.object(videos, "fetch_file", side_effect=fail):
            self.engine.tick("download")
        self.assertEqual(self.row()["state"], "FAILED")
        self.assertFalse(videos.present(self.engine, VIDEO))
        videos.manage(self.engine, "queue", [VIDEO])
        self.assertEqual(self.row()["state"], "QUEUED")
        self.assertEqual(len(self.engine.dashboard()["jobs"]), 1)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requires FFmpeg")
    def test_final_file_and_missing_state(self):
        def generate(folder, *args):
            subprocess.run(
                [
                    "ffmpeg",
                    "-loglevel",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=s=240x144:r=5:d=3",
                    "-c:v",
                    "libx264",
                    str(folder / "video.mp4"),
                ],
                check=True,
            )

        videos.manage(self.engine, "queue", [VIDEO])
        with patch.object(videos, "fetch_file", side_effect=generate):
            self.engine.tick("download")
        self.assertEqual(self.row()["state"], "COMPLETED", self.row())
        self.assertEqual(self.row()["duration"], 3)
        self.assertEqual(videos.manage(self.engine, "queue", [VIDEO])["changed"], 0)
        videos.location(self.engine, VIDEO).unlink()
        self.assertEqual(self.row()["state"], "MISSING")
        self.assertEqual(videos.manage(self.engine, "queue", [VIDEO])["changed"], 0)

    def test_no_global_sixty_video_cutoff(self):
        with self.engine.db() as db:
            db.executemany(
                "INSERT INTO inbox(id,title,channel,ts) VALUES(?,?,?,?)",
                [(f"{i:011d}", "title", "UC" + "z" * 22, i + 500) for i in range(65)],
            )
        self.assertEqual(len(self.engine.dashboard()["inbox"]), 60)
        self.assertEqual(len(self.engine.dashboard(True)["inbox"]), 67)
        self.assertEqual(self.row()["channel"], CHANNEL)

    def test_automatic_filter_preview_recheck_and_restart(self):
        rule = {
            "minimum": 10,
            "maximum": 20,
            "enabled": True,
        }
        with self.engine.db() as db:
            db.execute("UPDATE inbox SET duration=600,title='EP.1' WHERE id=?", (VIDEO,))
            db.execute("UPDATE inbox SET duration=1201,title='รายการ highlight' WHERE id=?", (OTHER,))
            db.execute(
                "INSERT INTO inbox(id,channel,title,duration) VALUES('abcdefghijk',?,'EP.2',900)",
                ("UC" + "b" * 22,),
            )
        self.assertEqual(videos.configure_rule(self.engine, rule, True)["new"], 1)
        videos.scan(self.engine)
        self.assertIsNone(self.row()["job"])
        self.assertEqual(videos.configure_rule(self.engine, rule)["count"], 1)
        self.engine = Engine(self.engine.root)
        self.assertEqual(self.engine.dashboard()["config"]["download_rule"], rule)
        self.assertTrue(self.row()["automatic"])
        self.assertIsNone(self.row(OTHER)["job"])
        self.assertIsNone(self.row("abcdefghijk")["job"])
        self.engine.control("cancel", self.row()["job"])
        videos.scan(self.engine)
        self.assertEqual(self.row()["state"], "CANCELLED")
        with self.engine.db() as db:
            db.execute(
                "UPDATE inbox SET duration=1200,title='รายการใหม่',broadcast='LIVE' WHERE id=?", (OTHER,)
            )
        videos.scan(self.engine)
        self.assertIsNone(self.row(OTHER)["job"])
        with self.engine.db() as db:
            db.execute("UPDATE inbox SET broadcast='' WHERE id=?", (OTHER,))
        videos.scan(self.engine)
        videos.scan(self.engine)
        self.assertEqual(self.row(OTHER)["state"], "QUEUED")
        self.assertEqual(
            [x["event"] for x in videos.history(self.engine, CHANNEL)], ["QUEUED", "CANCELLED", "QUEUED"]
        )

    def test_boundaries_and_invalid_criteria(self):
        rule = {"minimum": 5, "maximum": 10, "enabled": True}
        for seconds, ok in [(None, False), (299, False), (300, True), (600, True), (601, False)]:
            self.assertEqual(
                videos.matches({"duration": seconds, "title": "title", "broadcast": ""}, rule), ok
            )
        with self.assertRaises(ValueError):
            videos.configure_rule(self.engine, {**rule, "maximum": 2})
        with self.engine.db() as db:
            db.execute("UPDATE inbox SET duration=350")
        videos.configure_rule(self.engine, {**rule, "enabled": False})
        videos.scan(self.engine)
        self.assertFalse(videos.history(self.engine))

    def test_do_not_retry_failed_automatically(self):
        with self.engine.db() as db:
            db.execute("UPDATE inbox SET duration=600 WHERE id=?", (VIDEO,))
        videos.configure_rule(self.engine, {"minimum": 0, "maximum": 0, "enabled": True})
        with patch.object(videos, "fetch_file", side_effect=ValueError("offline")) as fetch:
            self.engine.tick("download")
            videos.scan(self.engine)
            self.assertFalse(self.engine.tick("download"))
            fetch.assert_called_once()
        self.assertEqual(
            [x["event"] for x in videos.history(self.engine)], ["FAILED", "RUNNING", "QUEUED"]
        )

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requires FFmpeg")
    def test_verified_cleanup_and_permanent_history(self):
        from factory import director

        def generate(folder, *args):
            subprocess.run(
                [
                    "ffmpeg",
                    "-loglevel",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=s=240x144:r=5:d=34",
                    "-c:v",
                    "libx264",
                    str(folder / "video.mp4"),
                ],
                check=True,
            )

        e = self.engine
        videos.manage(e, "queue", [VIDEO])
        with patch.object(videos, "fetch_file", side_effect=generate):
            e.tick("download")
        src = videos.location(e, VIDEO)
        pid = videos.import_video(e, VIDEO)["id"]
        self.assertEqual(videos.import_video(e, VIDEO)["id"], pid)
        with patch.object(videos, "existing_subtitles", return_value=[]):
            e.tick("media")
        self.assertEqual(e.dashboard()["totals"]["WAITING_FOR_TRANSCRIPT"], 1)
        self.assertTrue(src.is_file())
        plan = json.loads(director.SAMPLE.with_suffix(".result.json").read_text(encoding="utf8"))["plan"]
        plan["highlights"] = plan["highlights"][:2]
        p = e.get(pid)
        p.update(
            rows=director.parse_subs(director.SAMPLE.read_text(encoding="utf8")), revision=1, plan=plan
        )
        with e.db() as db:
            db.execute("UPDATE jobs SET state='CANCELLED' WHERE state='WAITING_FOR_TRANSCRIPT'")
            e.save(db, p)
        e.action(pid, "render", index=0)
        e.tick("render")
        self.assertFalse(videos.cleanup(e))
        self.assertTrue(src.is_file())
        e.action(pid, "render", index=1)
        with patch.object(videos.media, "render", side_effect=ValueError("failure")):
            e.tick("render")
        self.assertTrue(src.is_file())
        self.assertFalse(videos.cleanup(e))
        e.control("retry")
        e.tick("render")
        self.assertEqual(len(e.get(pid)["outputs"]), 2, e.dashboard()["jobs"])
        original = src.read_bytes()
        src.write_bytes(b"changed")
        self.assertTrue(videos.cleanup(e))
        self.assertTrue(src.exists())
        self.assertEqual(videos.history(e)[0]["event"], "KEPT")
        src.write_bytes(original)
        out = e.root / pid / e.get(pid)["outputs"][0]["path"] / "clip.mp4"
        backup = out.read_bytes()
        out.unlink()
        self.assertEqual(len(e.dashboard(include_downloads=True)["rendered"]), 1)
        with e.db() as db:
            db.execute("UPDATE downloads SET cleanup_due=0")
        self.assertTrue(videos.cleanup(e))
        self.assertTrue(src.exists())
        out.write_bytes(backup)
        with e.db() as db:
            db.execute("UPDATE downloads SET cleanup_due=0")
        self.engine = e = Engine(e.root)
        self.assertTrue(e.tick("cleanup"))
        self.assertFalse(src.exists(), videos.history(e))
        self.assertEqual(self.row()["state"], "CLEANED")
        clips = e.dashboard(include_downloads=True)["rendered"]
        self.assertEqual(len(clips), 2)
        self.assertTrue(all(c["project"] == pid and c["channel"] == CHANNEL for c in clips))
        self.assertEqual(clips[0]["title"], plan["highlights"][1]["title"])
        self.assertEqual(e.dashboard()["rendered"], [])
        self.assertTrue(out.stat().st_size)
        self.assertTrue(e.get(pid)["cleaned_at"])
        with self.assertRaises(ValueError):
            e.action(pid, "render", index=0)
        feeds.manage(e, "remove", CHANNEL)
        feeds.manage(e, "add", CHANNEL)
        with e.db() as db:
            db.execute(
                "INSERT INTO inbox(id,title,duration,channel) VALUES(?,?,?,?)",
                (VIDEO, "title", 34, CHANNEL),
            )
        self.assertEqual(
            videos.configure_rule(e, {"enabled": True, "minimum": 0, "maximum": 0})["count"], 0
        )
        self.assertEqual(videos.manage(e, "queue", [VIDEO])["changed"], 0)
        e.control("retry")
        self.assertFalse(e.tick("download"))
        self.assertEqual([r["event"] for r in videos.history(e)][0], "CLEANED")

    def test_download_tab_uses_persistent_jobs_even_after_unfollowing(self):
        e = self.engine
        with e.db() as db:
            db.execute("UPDATE feeds SET name='ช่องข่าว'")
            db.execute("UPDATE inbox SET duration=700")
        self.assertEqual(self.row()["rule_status"], "ยังไม่ตั้งเกณฑ์")
        videos.configure_rule(e, {"enabled": True, "minimum": 5, "maximum": 30})
        state = e.dashboard(include_downloads=True)
        self.assertEqual(state["download_count"], 2)
        self.assertEqual([i["state"] for i in state["downloads"]], ["QUEUED", "QUEUED"])
        self.assertEqual(e.dashboard()["downloads"], [])
        first, second = state["downloads"]
        e.control("cancel", second["job"])
        with e.db() as db:
            db.execute("UPDATE jobs SET state='COMPLETED' WHERE id=?", (first["job"],))
            db.execute(
                "UPDATE downloads SET downloaded_at=1234,cleaned_at=2345 WHERE video=?", (first["id"],)
            )
        feeds.manage(e, "remove", CHANNEL)
        state = Engine(e.root).dashboard(include_downloads=True)
        self.assertEqual(len(state["inbox"]), 0)
        self.assertEqual([i["state"] for i in state["downloads"]], ["CLEANED", "CANCELLED"])
        self.assertEqual(state["downloads"][0]["channel_name"], "ช่องข่าว")
        self.assertEqual(state["downloads"][0]["duration"], 700)
        self.assertEqual(state["downloads"][0]["cleaned_at"], 2345)

    def test_download_tab_beyond_dashboard_limit_and_sorted(self):
        e = self.engine
        with e.db() as db:
            db.executemany(
                "INSERT INTO inbox(id,title,channel,duration,ts) VALUES(?,?,?,?,?)",
                [(f"{i:011d}", "ข่าว", CHANNEL, 480, 1000 + i) for i in range(125)],
            )
        videos.configure_rule(e, {"enabled": True, "minimum": 3, "maximum": 10})
        with e.db() as db:
            db.execute("UPDATE jobs SET state='RUNNING' WHERE id=2")
            db.execute("UPDATE jobs SET state='FAILED',error='offline' WHERE id=1")
        state = e.dashboard(include_downloads=True)
        self.assertEqual(len(state["jobs"]), 120)
        rows = state["downloads"]
        self.assertEqual(len(rows), 125)
        self.assertEqual([r["job"] for r in rows[:3]], [2, 3, 4])
        self.assertEqual(rows[-1]["error"], "offline")
        self.assertTrue(all(r["automatic"] for r in rows))
        self.assertEqual(len({r["id"] for r in rows}), 125)

    def test_global_rule_previews_all_and_applies_to_future_channels(self):
        rule = {"enabled": True, "minimum": 10, "maximum": 25}
        second = "UC" + "b" * 22
        third = "UC" + "c" * 22
        with self.engine.db() as db:
            db.execute("UPDATE inbox SET duration=900 WHERE id=?", (VIDEO,))
            db.execute("UPDATE inbox SET duration=300 WHERE id=?", (OTHER,))
            db.execute("INSERT INTO feeds(channel) VALUES(?)", (second,))
            db.execute(
                "INSERT INTO inbox(id,channel,title,duration) VALUES('abcdefghijk',?,'รายการข่าว',900)",
                (second,),
            )
        self.assertEqual(
            videos.configure_rule(self.engine, rule, preview=True),
            {"total": 3, "eligible": 2, "waiting": 0, "channels": 2, "new": 2},
        )
        self.assertNotIn("download_rule", self.engine.config())
        self.assertEqual(self.engine.dashboard()["download_count"], 0)
        self.assertEqual(videos.configure_rule(self.engine, rule), {"count": 2, "channels": 2})
        self.assertEqual(self.row(OTHER)["rule_status"], "สั้นกว่าเกณฑ์")
        self.assertEqual(videos.configure_rule(self.engine, rule)["count"], 0)
        self.engine = Engine(self.engine.root)
        feeds.manage(self.engine, "add", third)
        with self.engine.db() as db:
            db.execute(
                "INSERT INTO inbox(id,channel,title,duration) VALUES('abcdefghij2',?,'รายการใหม่',910)",
                (third,),
            )
            db.execute(
                "INSERT INTO inbox(id,channel,title,duration) VALUES('abcdefghij3',?,'Shorts วันนี้',599)",
                (third,),
            )
        videos.scan(self.engine)
        self.assertEqual(self.row("abcdefghij2")["state"], "QUEUED")
        self.assertEqual(self.row("abcdefghij3")["rule_status"], "สั้นกว่าเกณฑ์")
        self.assertEqual(self.engine.dashboard()["download_count"], 3)
        videos.configure_rule(self.engine, {**rule, "enabled": False})
        with self.engine.db() as db:
            db.execute("UPDATE inbox SET duration=950 WHERE id=?", (OTHER,))
        videos.scan(self.engine)
        self.assertEqual(self.row(OTHER)["rule_status"], "พักดาวน์โหลด")
        self.assertEqual(self.engine.dashboard()["download_count"], 3)

    def test_global_rule_without_subscriptions_and_legacy_scope(self):
        with self.engine.db() as db:
            db.execute("ALTER TABLE feeds ADD COLUMN rule TEXT DEFAULT '{}'")
            db.execute("UPDATE feeds SET rule=?", (json.dumps({"enabled": True}),))
            db.execute("UPDATE inbox SET duration=800")
        self.engine = Engine(self.engine.root)
        videos.scan(self.engine)
        self.assertEqual(self.engine.dashboard()["download_count"], 0)
        feeds.manage(self.engine, "remove", CHANNEL)
        rule = {"enabled": True, "minimum": 0, "maximum": 0}
        self.assertEqual(videos.configure_rule(self.engine, rule)["count"], 0)
        self.engine = Engine(self.engine.root)
        self.assertEqual(self.engine.config()["download_rule"], rule)
        feeds.manage(self.engine, "add", CHANNEL)
        with self.engine.db() as db:
            db.execute(
                "INSERT INTO inbox(id,channel,title,duration) VALUES(?,?,?,?)",
                (VIDEO, CHANNEL, "ข่าว", 760),
            )
        videos.scan(self.engine)
        self.assertEqual(self.row()["state"], "QUEUED")

    def test_eligibility_summary_uses_full_library_not_queue_or_recent_slice(self):
        e = self.engine
        self.assertIsNone(e.dashboard()["eligibility"]["eligible"])
        with e.db() as db:
            db.execute("UPDATE inbox SET broadcast='UPCOMING' WHERE id=?", (OTHER,))
            db.execute("UPDATE inbox SET duration=1800,title='Highlight' WHERE id=?", (VIDEO,))
            db.executemany(
                "INSERT INTO inbox(id,title,channel,ts,duration) VALUES(?,?,?,?,?)",
                [(f"{i:011d}", "Shorts", CHANNEL, 800 + i, 12000 if i < 5 else 1799) for i in range(70)],
            )
        rule = {"enabled": True, "minimum": 30, "maximum": 200}
        preview = videos.configure_rule(e, rule, preview=True)
        self.assertEqual(preview, {"total": 72, "eligible": 6, "waiting": 1, "new": 6, "channels": 1})
        self.assertEqual(videos.configure_rule(e, rule)["count"], 6)
        with e.db() as db:
            db.execute("UPDATE jobs SET state='FAILED' WHERE id=1")
            db.execute("UPDATE jobs SET state='COMPLETED' WHERE id=2")
            db.execute("UPDATE downloads SET cleaned_at=1000 WHERE job=2")
        self.assertEqual(len(e.dashboard()["inbox"]), 60)
        expected = {**preview, "new": 0}
        self.assertEqual(e.dashboard()["eligibility"], expected)
        self.assertEqual(videos.configure_rule(e, rule, preview=True), expected)
        videos.configure_rule(e, {**rule, "enabled": False})
        self.assertEqual(e.dashboard()["eligibility"], expected)
        self.assertEqual(e.dashboard()["download_count"], 6)

    def test_retired_title_filters_do_not_affect_counts_or_future_queue(self):
        e = self.engine
        rule = {"enabled": True, "minimum": 1, "maximum": 2}
        e.configure(download_rule={**rule, "include": "unused", "exclude": "Highlight"})
        with e.db() as db:
            db.execute("UPDATE inbox SET duration=90,title='Highlight'")
        e = Engine(e.root)
        self.assertEqual(e.config()["download_rule"], rule)
        videos.scan(e)
        self.assertEqual(e.dashboard()["eligibility"]["eligible"], 2)
        self.assertEqual(e.dashboard()["download_count"], 2)

    def test_empty_library_summary(self):
        feeds.manage(self.engine, "remove", CHANNEL)
        videos.configure_rule(self.engine, {"enabled": False, "minimum": 0, "maximum": 0})
        self.assertEqual(
            self.engine.dashboard()["eligibility"],
            {"total": 0, "eligible": 0, "new": 0, "waiting": 0, "channels": 0},
        )

    def test_downloader_reports_specific_errors_without_signed_urls(self):
        for detail, marker in [
            ("ERROR: HTTP Error 403: Forbidden", "403"),
            ("ERROR: HTTP Error 429: Too many requests", "429"),
            ("ERROR: Sign in to confirm", "ยืนยัน"),
            ("ERROR: Requested format is not available", "รูปแบบ"),
            ("ERROR: private video", "ส่วนตัว"),
        ]:
            error = videos.download_error(detail + " https://example.com/test?secret=hidden")
            self.assertIn(marker, error)
            self.assertNotIn("hidden", error)
        self.assertNotIn("403", videos.download_error("video number 40312 not found"))

    def test_project_downloader_checks_formats_and_ignores_credentials(self):
        from unittest.mock import MagicMock

        proc = MagicMock()
        proc.communicate.return_value = (None, b"HTTP Error 403: Forbidden")
        proc.poll.return_value = 1
        proc.returncode = 1
        with (
            patch.object(videos, "find_spec", return_value=True),
            patch.object(videos.subprocess, "Popen", return_value=proc) as launch,
            self.assertRaisesRegex(ValueError, "403"),
        ):
            videos.fetch_file(self.engine.root, VIDEO, lambda: False)
        cmd = launch.call_args.args[0]
        self.assertIn("--check-formats", cmd)
        self.assertIn("yt_dlp", cmd)
        self.assertIn("--ignore-config", cmd)
        self.assertIn("--no-remote-components", cmd)
        self.assertFalse(any("cookie" in flag for flag in cmd))
