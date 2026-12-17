"""Offline end-to-end tests for person framing, lifecycle and deletion."""

import hashlib
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from test_factory import SRT, answer

from factory import codex, editing, layout, videos
from factory.engine import Engine


class AutomationTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.e = Engine(self.root)
        self.e.cli = {"ready": True, "models": {"test": ["text", "image"]}, "formats": ["text", "image"]}
        self.e.configure(model="test")
        editing.save(
            self.e,
            editing.EditingRule(
                minimum=10,
                maximum=12,
                score=95,
                render={
                    "anchor": "person",
                    "framing": "crop",
                    "watermark": "TEST",
                    "watermark_position": "nw",
                    "watermark_opacity": 100,
                    "zoom": False,
                    "subtitles": False,
                },
            ),
        )

    def test_start_is_idempotent_and_deletion_keeps_ledger(self):
        e = self.e
        vid = "abcde123456"
        src = videos.location(e, vid)
        src.parent.mkdir()
        src.write_bytes(b"source")
        with e.db() as db:
            jid = e.submit(db, "", "DOWNLOAD", state="COMPLETED")
            db.execute(
                "INSERT INTO downloads(video,title,job,sha,downloaded_at) VALUES(?,?,?,?,1)",
                (vid, "sample", jid, hashlib.sha256(b"source").hexdigest()),
            )
        self.assertEqual(editing.automation(e, True)["queued"], 1)
        self.assertEqual(editing.automation(e, True)["queued"], 0)
        with self.assertRaises(ValueError):
            videos.remove_original(e, video=vid)
        editing.automation(e, False)
        src.write_bytes(b"other")
        with self.assertRaises(ValueError):
            videos.remove_original(e, video=vid)
        self.assertTrue(src.exists())
        src.write_bytes(b"source")
        videos.remove_original(e, video=vid)
        self.assertFalse(src.exists())
        self.assertEqual(editing.automation(e, True)["queued"], 0)
        self.assertEqual(e.dashboard(include_downloads=True)["downloads"][0]["state"], "CLEANED")

    def test_auto_upload_focus_return_center_watermark_cleanup_and_delete(self):
        e = self.e
        editing.automation(e, True)
        src = self.root / "video.mp4"
        subprocess.run(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=red:size=320x180:rate=4:duration=34,drawbox=x=100:y=0:w=120:h=180:color=blue:t=fill",
                "-c:v",
                "libx264",
                str(src),
            ],
            check=True,
        )
        pid = e.create(
            "input", src, hashlib.sha256(src.read_bytes()).hexdigest(), SRT, "ECONOMY", "", 3
        )["id"]
        self.assertTrue(e.tick("media"))
        with patch.object(codex, "execute", side_effect=answer):
            self.assertTrue(e.tick("ai"))
        self.assertFalse(e.tick("render"))
        with patch.object(
            codex,
            "execute",
            return_value={"clips": [[{"visible": i < 8, "x": 10, "y": 50} for i in range(16)]]},
        ) as call:
            self.assertTrue(e.tick("ai"))
            self.assertEqual(len(call.call_args.args[2]), 1)
            self.assertNotIn("Transcript", call.call_args.args[0])
        self.assertTrue(e.tick("render"), e.dashboard()["jobs"][0])
        p = e.get(pid)
        self.assertEqual(len(p["outputs"]), 1, e.dashboard()["jobs"][0])
        out = self.root / pid / p["outputs"][0]["path"]
        for sec in [1, 9]:
            frame = subprocess.check_output(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-ss",
                    str(sec),
                    "-i",
                    str(out / "clip.mp4"),
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=180:320,format=rgb24",
                    "-f",
                    "rawvideo",
                    "pipe:1",
                ]
            )
            offset = (160 * 180 + 90) * 3
            self.assertGreater(frame[offset + (0 if sec == 1 else 2)], 200)
            self.assertGreater(max(frame[1 : 180 * 40 * 3 : 3]), 95)
        self.assertTrue(e.tick("cleanup"))
        self.assertFalse((self.root / pid / "source").exists())
        self.assertTrue(e.get(pid)["cleaned_at"])
        jid = e.dashboard(include_downloads=True)["rendered"][0]["job"]
        (out / "unknown").touch()
        with self.assertRaises(ValueError):
            videos.remove_clip(e, jid)
        (out / "unknown").unlink()
        videos.remove_clip(e, jid)
        self.assertFalse(out.exists())
        self.assertEqual(e.get(pid)["outputs"], [])

    def test_mark_sanitized(self):
        opts = layout.RenderOptions(watermark="{\\pos(1,2)}\nชื่อ")
        self.assertNotIn("\\", opts.watermark)
        self.assertNotIn("\n", opts.watermark)
