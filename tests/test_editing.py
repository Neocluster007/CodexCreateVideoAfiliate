"""Offline tests for the download-to-highlight workflow."""

import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from test_factory import PLAN, ROWS, SRT, answer

from factory import codex, editing, media, videos
from factory.engine import SUB, Engine

VIDEO = "abcde123456"
CHANNEL = "UC" + "a" * 22


class EditingTests(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.e = Engine(Path(root.name))
        self.e.cli = {"ready": True, "models": {"test": ["text"]}, "formats": ["text"]}
        self.e.configure(model="test", mode="ECONOMY")
        with self.e.db() as db:
            db.execute("INSERT INTO feeds(channel) VALUES(?)", (CHANNEL,))
            db.execute(
                "INSERT INTO inbox(id,title,channel,ts,published) VALUES(?,?,?,?,?)",
                (VIDEO, "คลิป", CHANNEL, 100, 80),
            )

    def save(self, mode, existing=False, score=93):
        return editing.save(
            self.e,
            editing.EditingRule(
                workflow=mode, minimum=10, maximum=11, score=score, preferences="เน้นบริบท"
            ),
            existing,
        )["queued"]

    def download(self, real=False):
        def fetch(folder, video, cancel):
            target = folder / "video.mp4"
            if real:
                subprocess.run(
                    [
                        "ffmpeg",
                        "-loglevel",
                        "error",
                        "-f",
                        "lavfi",
                        "-i",
                        "color=blue:size=256x144:rate=5:duration=34",
                        "-c:v",
                        "libx264",
                        str(target),
                    ],
                    check=True,
                )
            else:
                target.write_bytes(b"offline")

        with (
            patch.object(videos, "available", return_value=True),
            patch.object(videos, "fetch_file", side_effect=fetch),
            patch.object(videos, "probe", return_value=34),
        ):
            videos.manage(self.e, "queue", [VIDEO])
            self.assertTrue(self.e.tick("download"))
        self.assertTrue(videos.present(self.e, VIDEO))

    def prepare(self, rows=ROWS):
        self.assertTrue(self.e.tick("media"))
        with (
            patch.object(media, "inspect", return_value=({"duration": 34, "audio": False}, rows)),
            patch.object(media, "signals", return_value={}),
            patch.object(videos, "existing_subtitles", return_value=[]) as lookup,
        ):
            self.assertTrue(self.e.tick("media"))
            self.assertEqual(lookup.call_count, 0 if rows else 1)
        return self.e.dashboard()["projects"][0]["id"]

    def analyze(self, pid):
        with patch.object(codex, "execute", side_effect=answer) as call:
            self.assertTrue(self.e.tick("ai"))
            self.assertEqual(call.call_count, 1)
            self.assertIn("highlight_duration_seconds", call.call_args.args[0])
        return self.e.get(pid)

    def test_opt_in_and_backfill_survive_restart(self):
        self.download()
        self.assertFalse(self.e.tick("media"))
        self.assertEqual(self.save("REVIEW"), 0)
        self.assertFalse(self.e.tick("media"))
        self.assertEqual(self.save("REVIEW", True), 1)
        self.assertEqual(self.save("REVIEW", True), 0)
        self.e = Engine(self.e.root)
        self.assertEqual(self.e.config()["editing_rule"]["workflow"], "REVIEW")
        self.assertEqual(
            self.e.dashboard(include_downloads=True)["downloads"][0]["import_state"], "QUEUED"
        )
        self.assertEqual(self.save("MANUAL", True), 0)
        self.assertFalse(self.e.tick("media"))
        self.assertEqual(self.e.dashboard()["projects"], [])
        self.assertEqual(self.save("REVIEW", True), 1)
        pid = self.prepare()
        self.assertEqual(self.e.get(pid)["prefs"], "เน้นบริบท")
        self.assertEqual(self.save("AUTO", True), 0)

    def test_review_does_not_render(self):
        self.save("REVIEW")
        self.download()
        pid = self.prepare()
        self.save("AUTO")
        p = self.analyze(pid)
        self.assertEqual(p["selection"], {"total": 3, "eligible": 1, "automatic": False})
        self.assertEqual(len(p["plan"]["highlights"]), 1)
        self.assertFalse(self.e.tick("media"))
        self.assertTrue(videos.present(self.e, VIDEO))

    def test_no_matches_keep_draft_and_source(self):
        self.save("AUTO", score=100)
        self.download()
        p = self.analyze(self.prepare())
        self.assertEqual(p["selection"]["eligible"], 0)
        self.assertEqual(len(p["plan"]["highlights"]), 3)
        self.assertFalse(self.e.tick("media"))
        self.assertTrue(videos.present(self.e, VIDEO))

    def test_disable_before_analysis_suppresses_auto_render(self):
        self.save("AUTO")
        self.download()
        pid = self.prepare()
        self.save("MANUAL")
        self.assertFalse(self.analyze(pid)["selection"]["automatic"])
        self.assertFalse(self.e.tick("media"))

    def test_thresholds_and_validation(self):
        rule = editing.EditingRule(minimum=11, maximum=11, score=92)
        self.assertEqual([h["score"] for h in editing.select(PLAN, rule.model_dump())], [96, 92])
        self.assertEqual(len(editing.select(PLAN, dict(rule.model_dump(), count=1))), 1)
        with self.assertRaises(ValueError):
            editing.save(self.e, editing.EditingRule(minimum=90, maximum=10))
        for value in [{"workflow": "INVALID"}, {"score": 101}, {"count": 13}, {"minimum": 0}]:
            with self.assertRaises(ValueError):
                editing.EditingRule(**value)
        self.assertNotIn("editing_rule", self.e.config())

    def test_published_subtitles_take_priority(self):
        def run(cmd, folder, *args):
            self.assertIn("--skip-download", cmd)
            self.assertIn("--write-subs", cmd)
            self.assertNotIn("--write-auto-subs", cmd)
            (folder / "sub.th.srt").write_text(SRT, encoding="utf8")

        with (
            patch.object(videos, "downloader", return_value=["yt-dlp"]),
            patch.object(videos, "run_downloader", side_effect=run),
        ):
            self.assertEqual(videos.existing_subtitles(self.e.root, VIDEO, lambda: False)[0], ROWS)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requires FFmpeg")
    def test_wait_for_subtitles_then_auto_render_and_cleanup(self):
        self.save("AUTO")
        self.download(real=True)
        self.assertTrue(self.e.tick("media"))
        with patch.object(videos, "existing_subtitles", return_value=[]):
            self.assertTrue(self.e.tick("media"))
        project = self.e.dashboard()["projects"][0]
        pid = project["id"]
        self.assertEqual(project["state"], SUB)
        self.assertFalse(self.e.tick("ai"))
        self.e.action(pid, "transcript", SRT)
        self.e.tick("media")
        p = self.analyze(pid)
        self.assertEqual(p["selection"], {"total": 3, "eligible": 1, "automatic": True})
        self.assertEqual(p["plan"]["highlights"][0]["score"], 96)
        self.e = Engine(self.e.root)
        self.assertFalse(self.e.tick("ai"))
        self.assertTrue(self.e.tick("render"))
        self.assertEqual(len(self.e.get(pid)["outputs"]), 1)
        self.assertTrue(videos.present(self.e, VIDEO))
        self.assertTrue(self.e.tick("cleanup"))
        self.assertFalse(videos.present(self.e, VIDEO))
        self.assertEqual(len(self.e.dashboard(include_downloads=True)["rendered"]), 1)
        self.assertEqual(self.save("AUTO", True), 0)
