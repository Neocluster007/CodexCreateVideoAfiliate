"""Offline regression suite. No CLI token consumption or external account needed."""

import copy
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from factory import codex, director, feeds, media
from factory.engine import SUB, WAIT, Engine, now

SRT = director.SAMPLE.read_text(encoding="utf8")
PLAN = json.loads(director.SAMPLE.with_suffix(".result.json").read_text(encoding="utf8"))["plan"]
ROWS = director.parse_subs(SRT)


def answer(prompt, model, images, timeout, cancel, record, schema):
    record({"input_tokens": 100, "output_tokens": 30})
    return copy.deepcopy(PLAN)


class Suite(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.root = Path(root.name)
        self.e = Engine(self.root)
        self.e.cli = {"ready": True, "models": {"test": ["text", "image"]}, "formats": ["text", "image"]}
        self.e.configure(model="test")

    def project(self, sha="test", mode="BALANCED", prefs=""):
        pid = self.e.create("sample", None, sha, SRT, mode, prefs, 3)["id"]
        self.e.tick("media")
        return pid

    def test_sample_schema_boundaries_and_overlap(self):
        director.validate(PLAN, ROWS, 3)
        for key, value in [("end", 36), ("start", 1.1), ("start", 0), ("cover_text", ["a"] * 3)]:
            p = copy.deepcopy(PLAN)
            p["highlights"][0][key] = value
            with self.assertRaises(ValueError):
                director.validate(p, ROWS, 3)
        with self.assertRaises(ValueError):
            director.validate(PLAN, ROWS, 3, [[12, 20]])

    def test_vtt_and_untimed(self):
        self.assertEqual(
            director.parse_subs("WEBVTT\n\n00:00.100 --> 00:02.000 align:center\n<b>สวัสดี</b>"),
            [[1, 0.1, 2.0, "สวัสดี"]],
        )
        self.assertEqual(director.owner_text("ไทย")[0][1:3], [None, None])
        self.assertIn("00:00:00,000 --> 00:00:05,000", media.subtitles(ROWS, PLAN["highlights"][0]))

    def test_dedupe_and_cache(self):
        a = self.project()
        self.assertEqual(
            self.e.create("copy", None, "test", SRT, "BALANCED", "", 3), {"id": a, "duplicate": True}
        )
        self.project("b")
        with patch.object(codex, "execute", side_effect=answer) as call:
            self.e.tick("ai")
            self.e.tick("ai")
            self.assertEqual(call.call_count, 1)
        u = self.e.dashboard()["usage"]
        self.assertEqual((u["today"], u["hit_rate"]), (130, 50))

    def test_quota_restart_and_media_lane(self):
        self.project()
        with patch.object(codex, "execute", side_effect=codex.Limit()):
            self.e.tick("ai")
        self.assertEqual(self.e.dashboard()["jobs"][0]["state"], WAIT)
        e = Engine(self.root)
        e.cli = self.e.cli
        self.assertFalse(e.tick("ai"))
        e.create("other", None, "two", SRT, "ECONOMY", "", 3)
        self.assertTrue(e.tick("media"))
        self.assertEqual(e.dashboard()["totals"][WAIT], 2)
        e.configure(blocked=now() - 1)
        with e.db() as db:
            db.execute("UPDATE jobs SET due=0")
        with patch.object(codex, "execute", side_effect=answer):
            self.assertTrue(e.tick("ai"))
        self.assertFalse(e.config()["blocked"])

    def test_retry_cancel_and_pause(self):
        self.project()
        self.e.control("pause")
        self.assertFalse(self.e.tick("ai"))
        self.e.control("resume")
        with patch.object(codex, "execute", side_effect=TimeoutError("timeout")):
            self.e.tick("ai")
            job = self.e.dashboard()["jobs"][0]
            self.assertEqual(job["state"], "QUEUED")
            with self.e.db() as db:
                db.execute("UPDATE jobs SET due=0")
            self.e.tick("ai")
            self.assertEqual(self.e.dashboard()["jobs"][0]["state"], "FAILED")
        self.e.control("retry")
        self.e.control("cancel", job["id"])
        self.assertFalse(self.e.tick("ai"))

    def test_budget_pools(self):
        self.e.configure(normal=100)
        with patch.object(codex, "execute", side_effect=answer):
            for i, mode in enumerate(["ECONOMY", "BALANCED", "PREMIUM"]):
                self.project(str(i), mode)
                self.e.tick("ai")
        self.assertEqual(self.e.dashboard()["totals"]["WAITING_FOR_BUDGET"], 1)
        self.assertEqual(self.e.dashboard()["usage"]["premium"], 130)

    def test_edit_omits_transcript(self):
        pid = self.project()
        with patch.object(codex, "execute", side_effect=answer) as call:
            self.e.tick("ai")
            self.e.action(pid, "edit", "เปลี่ยนฮุก")
            self.e.tick("ai")
            self.assertNotIn(ROWS[3][3], call.call_args.args[0])
            self.assertIn("เปลี่ยนฮุก", call.call_args.args[0])
        self.assertEqual(self.e.get(pid)["revision"], 2)

    def test_checkpoint_recovery(self):
        self.project()
        with self.e.db() as db:
            db.execute("UPDATE jobs SET state='RUNNING' WHERE kind='ANALYZE'")
        self.assertEqual(Engine(self.root).dashboard()["jobs"][0]["state"], "QUEUED")

    def test_transcription_gate(self):
        self.assertIsNone(codex.transcription_input(self.e.cli, "test"))
        self.e.cli["formats"].append("audio")
        self.assertIsNone(codex.transcription_input(self.e.cli, "test"))
        self.e.cli["models"]["test"].append("audio")
        self.assertEqual(codex.transcription_input(self.e.cli, "test"), "audio")
        with self.assertRaises(ValueError):
            director.check_speech(
                {"segments": [{"start": 0, "end": 999, "text": "a"}], "highlights": []}, 34
            )

    def test_feed(self):
        data = b'<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="test"><entry><yt:videoId>1234567890a</yt:videoId><title>Sample</title></entry></feed>'
        self.assertEqual(feeds.parse(data), [("1234567890a", "Sample")])

    def test_subprocess_isolation_and_events(self):
        def probe(*args):
            return (
                "Logged in using ChatGPT"
                if args[0] == "login"
                else "shell_tool x\nunified_exec x\napps x\nhooks x\nplugins x"
            )

        events = [
            {"type": "item.completed", "item": {"type": "error", "message": "notice"}},
            {"type": "item.completed", "item": {"type": "agent_message", "text": '{"ok":true}'}},
            {"type": "turn.completed", "usage": {"input_tokens": 5}},
        ]
        with (
            patch.dict(os.environ, {"OPENAI_API_KEY": "forbidden", "CODEX_API_KEY": "forbidden"}),
            patch.object(codex, "probe", side_effect=probe),
            patch.object(codex, "executable", return_value=["codex"]),
            patch.object(subprocess, "Popen") as pop,
        ):
            proc = pop.return_value
            proc.returncode = 0
            proc.communicate.return_value = (b"\n".join(json.dumps(x).encode() for x in events), b"")
            self.assertTrue(codex.execute("untrusted", "test")["ok"])
            cmd = pop.call_args.args[0]
            self.assertNotIn("untrusted", cmd)
            self.assertIn("--ignore-user-config", cmd)
            self.assertIn("read-only", cmd)
            self.assertIn("shell_tool", cmd)
            self.assertNotIn("OPENAI_API_KEY", pop.call_args.kwargs["env"])
            self.assertNotIn("CODEX_API_KEY", pop.call_args.kwargs["env"])
            proc.communicate.return_value = (
                b'{"type":"turn.failed","error":{"message":"usage limit"}}',
                b"",
            )
            with self.assertRaises(codex.Limit):
                codex.execute("test", "test")

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requires FFmpeg")
    def test_video_wait_upload_render_while_limited(self):
        src = self.root / "demo.mp4"
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=blue:size=256x144:rate=5:duration=34",
                "-c:v",
                "libx264",
                str(src),
            ],
            check=True,
        )
        pid = self.e.create("demo", src, "demo", "", "ECONOMY", "", 3)["id"]
        self.e.tick("media")
        self.assertEqual(self.e.dashboard()["jobs"][0]["state"], SUB)
        self.assertFalse(self.e.tick("ai"))
        self.e.action(pid, "transcript", SRT)
        self.e.tick("media")
        with patch.object(codex, "execute", side_effect=answer):
            self.e.tick("ai")
        self.e.action(pid, "render", index=0)
        self.e.configure(blocked=now() + 100)
        self.e.tick("render")
        self.assertEqual(self.e.dashboard()["totals"].get("FAILED", 0), 0, self.e.dashboard()["jobs"])
        output = self.e.get(pid)["outputs"][0]
        clips = self.e.dashboard(include_downloads=True)["rendered"]
        self.assertEqual(len(clips), 1)
        self.assertEqual(clips[0]["path"], output["path"])
        self.assertIsNone(clips[0]["channel"])
        for f in ("clip.mp4", "sub.srt", "cover.jpg", "plan.json"):
            self.assertTrue((self.root / pid / output["path"] / f).stat().st_size)


if __name__ == "__main__":
    unittest.main()
