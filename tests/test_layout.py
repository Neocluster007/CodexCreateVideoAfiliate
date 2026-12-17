"""Offline queue and FFmpeg integration tests for per-job video settings."""

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from test_factory import PLAN, SRT

from factory import director, editing, layout, media
from factory.engine import Engine


class LayoutTests(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.e = Engine(Path(root.name))

    def project(self, options=None):
        path = self.e.root / "sample.mp4"
        path.write_bytes(b"fixture")
        rule = editing.EditingRule(render=options or {}).model_dump()
        pid = self.e.create("demo", path, "test-hash", SRT, "BALANCED", "", 3, editing_rule=rule)["id"]
        p = self.e.get(pid)
        p.update(meta={"duration": 34, "stream": 0}, plan=PLAN, revision=1)
        with self.e.db() as db:
            self.e.save(db, p)
            db.execute("UPDATE jobs SET state='COMPLETED'")
        return pid

    def test_group_counts_filter_before_limit_and_retry(self):
        e = self.e
        with e.db() as db:
            e.submit(db, "", "TEST", state="FAILED")
            e.submit(db, "", "ANALYZE", state="FAILED")
            for _ in range(125):
                e.submit(db, "", "DOWNLOAD", state="COMPLETED")
        result = e.dashboard(group="editing")
        self.assertEqual([j["kind"] for j in result["jobs"]], ["ANALYZE"])
        self.assertEqual(result["job_groups"]["download"], {"COMPLETED": 125})
        self.assertEqual(len(e.dashboard(group="download")["jobs"]), 120)
        e.control("retry", group="editing")
        result = e.dashboard(group="test")
        self.assertEqual(result["jobs"][0]["state"], "FAILED")
        self.assertEqual(result["job_groups"]["editing"], {"QUEUED": 1})

    def test_snapshot_per_queued_job_and_revision_guard(self):
        e = self.e
        pid = self.project({"size": "1280x720", "show_title": True})
        with self.assertRaises(ValueError):
            e.action(pid, "render", index=0, revision=2)
        e.action(pid, "render", index=-1, revision=1)
        e.action(pid, "render", index=-1, revision=1)
        queue = [j for j in e.dashboard(group="editing")["jobs"] if j["kind"] == "RENDER"]
        self.assertEqual(len(queue), 3)
        self.assertTrue(all(j["render"]["show_title"] for j in queue))
        jid = queue[0]["id"]
        e.change_render(jid, {"size": "1080x1080", "framing": "crop", "anchor": "e", "subtitles": False})
        e = Engine(e.root)
        jobs = e.dashboard(group="editing")["jobs"]
        self.assertEqual(jobs[0]["render"]["size"], "1080x1080")
        self.assertEqual(jobs[1]["render"]["size"], "1280x720")
        with patch.object(media, "render") as render:
            e.tick("render")
            self.assertEqual(render.call_args.args[-1]["anchor"], "e")
        with self.assertRaises(ValueError):
            e.change_render(jid, {"size": "1920x1080"})

    def test_auto_uses_project_settings(self):
        e = self.e
        rule = editing.EditingRule(
            workflow="AUTO", minimum=1, render={"size": "1920x1080", "show_title": True}
        )
        editing.save(e, rule)
        pid = self.project(rule.render.model_dump())
        p = e.get(pid)
        p["managed"] = "abcdefghijk"
        p["editing_rule"] = rule.model_dump()
        with e.db() as db:
            plan, auto = editing.decide(db, p, PLAN, True)
            self.assertTrue(auto)
            p["plan"] = plan
            e.queue_render(db, p, 0)
        self.assertEqual(e.dashboard()["jobs"][0]["render"]["size"], "1920x1080")
        self.assertTrue(e.dashboard()["jobs"][0]["render"]["show_title"])

    def test_untrusted_values_cannot_supply_filter_expressions(self):
        for supplied in [
            {"size": "3000x1,exec"},
            {"anchor": "0:0"},
            {"framing": "random"},
            {"zoom": "true"},
            {"filter": "test"},
        ]:
            with self.assertRaises(ValueError):
                layout.RenderOptions.model_validate(supplied)
        title = layout.wrap_title("{\\pos(0,0)} ชื่อ\nDialogue: 0")
        self.assertNotIn("{", title)
        self.assertNotIn("\n", title)
        self.assertNotIn("\\pos", title)

    def test_movement_fallback_and_position(self):
        blank = bytes(96 * 54)
        frame = bytearray(blank)
        for row in range(15, 28):
            frame[96 * row + 78 : 96 * row + 89] = bytes([255]) * 11
        self.assertEqual(layout.movement(blank + blank), (0.5, 0.5))
        self.assertGreater(layout.movement(blank + frame)[0], 0.8)
        self.assertEqual(layout.movement(blank + bytes([255]) * len(blank)), (0.5, 0.5))
        self.assertEqual(layout.anchor_point("sw"), (0, 1))

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requires FFmpeg")
    def test_real_dimensions_focus_title_and_subtitle_switch(self):
        root = self.e.root
        src = root / "sample.mp4"
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=red:s=640x360:d=1:r=8,drawbox=x=320:y=0:w=320:h=360:color=blue:t=fill",
                "-c:v",
                "libx264",
                str(src),
            ],
            check=True,
        )
        h = {**PLAN["highlights"][0], "start": 0, "end": 1, "zoom": "punch", "title": "ทดสอบชื่อไฮไลต์"}
        p = {"meta": {"stream": 0}, "rows": director.parse_subs(SRT)}
        self.assertTrue(media.preview_frame(root, src, 0, 0.4).startswith(b"\xff\xd8"))
        for size, anchor, title, subs in [
            ("720x1280", "e", True, False),
            ("1280x720", "center", False, True),
            ("1080x1080", "w", False, False),
        ]:
            dest = root / size
            media.render(
                root,
                p,
                h,
                dest,
                lambda: False,
                src,
                {
                    "framing": "crop",
                    "size": size,
                    "anchor": anchor,
                    "show_title": title,
                    "subtitles": subs,
                },
            )
            info = json.loads((dest / "plan.json").read_text())
            self.assertEqual(info["render"]["subtitles"], subs)
            self.assertTrue((dest / "sub.srt").stat().st_size)
            self.assertEqual((dest / "title.ass").is_file(), title)
            actual = subprocess.check_output(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-select_streams",
                    "v:0",
                    "-show_entries",
                    "stream=width,height",
                    "-of",
                    "csv=p=0:s=x",
                    str(dest / "clip.mp4"),
                ]
            )
            self.assertEqual(actual.decode().strip(), size)
            pixels = subprocess.check_output(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-i",
                    str(dest / "clip.mp4"),
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=180:180,format=rgb24",
                    "-f",
                    "rawvideo",
                    "pipe:1",
                ]
            )
            middle = 3 * (90 * 180 + 90)
            if anchor == "e":
                self.assertGreater(pixels[middle + 2], 200)
            if anchor == "w":
                self.assertGreater(pixels[middle], 200)
            self.assertEqual(any(x > 80 for x in pixels[1 : 3 * 180 * 65 : 3]), title)
            self.assertEqual(any(x > 80 for x in pixels[3 * 180 * 126 + 1 :: 3]), subs)
