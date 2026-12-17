"""Offline measurements and caption recovery. No network or Codex calls."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from factory import captions, media, progress, videos
from factory.engine import SUB, Engine

VIDEO = "abcde123456"
TRACK = json.dumps(
    {
        "events": [
            {"id": 1, "tStartMs": 0, "dDurationMs": 34000},
            {
                "tStartMs": 1000,
                "dDurationMs": 5000,
                "segs": [{"utf8": "สวัสดี"}, {"utf8": "ครับ", "tOffsetMs": 250}],
            },
            {"tStartMs": 3000, "segs": [{"utf8": "\n"}]},
            {"tStartMs": 3000, "dDurationMs": 2000, "segs": [{"utf8": "ทุกคน"}]},
            {"tStartMs": 12000, "segs": [{"utf8": "ไม่มีเวลาจบ"}]},
        ]
    }
)
ROWS = [[1, 1, 3, "สวัสดีครับ"], [2, 3, 5, "ทุกคน"]]


class ProgressTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.e = Engine(self.folder)
        self.values = []
        token = progress.sink.set(self.values.append)
        self.addCleanup(progress.sink.reset, token)

    def test_measurements(self):
        progress.download(b"AICF|vp9|none|50|100|NA|NA|downloading\n")
        progress.download(b"AICF|none|aac|1024|NA|12|60|downloading\n")
        progress.download(b"AICF|vp9|none|20|NA|NA|NA|downloading\n")
        progress.ffmpeg(b"out_time_ms=5000000\n", "render", 20)
        progress.ffmpeg(b"out_time_us=20000000\n", "render", 20)
        self.assertEqual([r["percent"] for r in self.values], [50, 20, None, 25, 99])
        self.assertEqual(progress.describe({"state": "COMPLETED"}, {})["percent"], 100)
        self.assertEqual(progress.describe({"state": "QUEUED"}, {})["percent"], 0)
        self.assertIsNone(progress.describe({"state": "FAILED"}, {}))

    def test_original_only(self):
        def run(cmd, folder, *args):
            self.assertIn("--skip-download", cmd)
            if "--write-auto-subs" in cmd:
                self.assertEqual(cmd[cmd.index("--sub-langs") + 1], "th-orig,en-orig")
                (folder / "sub.th-orig.json3").write_text(TRACK)

        with (
            patch.object(videos, "downloader", return_value=["yt-dlp"]),
            patch.object(videos, "run_downloader", side_effect=run) as call,
        ):
            rows, source = videos.existing_subtitles(self.folder, VIDEO, lambda: False)
        self.assertIn("อัตโนมัติ", source)
        self.assertEqual(rows, ROWS)
        self.assertEqual(call.call_count, 2)
        self.assertEqual(captions.parse_json3('{"events":[]}'), [])

    def test_waiting_reuses_analysis_and_avoids_duplicates(self):
        e = self.e
        with e.db() as db:
            job = e.submit(db, "", "DOWNLOAD", {"video": VIDEO}, "COMPLETED")
            db.execute("INSERT INTO downloads(video,job,title) VALUES(?,?,?)", (VIDEO, job, "test"))
        pid = e.create("demo", None, "abc", "", "ECONOMY", "", 1, managed=VIDEO)["id"]
        with (
            patch.object(media, "inspect", return_value=({"duration": 34, "audio": False}, [])),
            patch.object(videos, "existing_subtitles", return_value=[]),
        ):
            e.tick("media")
            self.assertFalse(e.tick("media"))
        wait = next(j for j in e.dashboard()["jobs"] if j["state"] == SUB)
        self.assertGreater(wait["due"], 0)
        with e.db() as db:
            db.execute("UPDATE jobs SET due=0 WHERE id=?", (wait["id"],))
        e = Engine(self.folder)
        with (
            patch.object(videos, "existing_subtitles", return_value=(ROWS, "YouTube")),
            patch.object(media, "signals", return_value={"scene_sec": []}),
        ):
            self.assertTrue(e.tick("media"))
            self.assertFalse(e.tick("media"))
        jobs = [(j["id"], j["state"]) for j in e.dashboard()["jobs"] if j["kind"] == "ANALYZE"]
        self.assertEqual(jobs, [(wait["id"], "QUEUED")])
        self.assertEqual(e.get(pid)["rows"], ROWS)
        with self.assertRaises(ValueError):
            e.action(pid, "find_subtitles")

    def test_worker_snapshot_and_space(self):
        e = self.e
        with e.db() as db:
            jid = e.submit(db, "", "DOWNLOAD", {"video": VIDEO})
        with patch.object(videos.shutil, "disk_usage") as usage:
            usage.return_value.free = 512
            self.assertFalse(e.tick("download"))
        self.assertIn("พื้นที่", e.dashboard()["jobs"][0]["error"])
        with e.db() as db:
            db.execute("UPDATE jobs SET due=0")
        observed = []

        def work(*args):
            progress.report("stage", 5, 10)
            observed.append(e.dashboard()["jobs"][0]["progress"])

        with patch.object(videos, "download", side_effect=work):
            self.assertTrue(e.tick("download"))
        self.assertEqual(observed, [{"stage": "stage", "percent": 50}])
        self.assertNotIn(jid, e.progress)
