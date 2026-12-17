import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pydantic import ValidationError

from factory import series
from factory.engine import Engine


def script(count=1):
    scene = {
        "place": "sky",
        "light": "day",
        "action": "float",
        "mood": "brave",
        "prop": "key",
        "camera": "medium",
        "line": "กุญแจมาแล้ว",
    }
    return {
        "episodes": [
            {
                "title": f"ตอน {n}",
                "summary": "ปุยเจอกุญแจ",
                "memory": f"ประตูบานที่ {n}",
                "scenes": [scene] * 5,
            }
            for n in range(1, count + 1)
        ]
    }


class SeriesTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.e = Engine(Path(tmp.name))
        self.e.cli = {"ready": True, "models": {series.MODEL: {}}}
        self.sid = series.create(self.e, series.Project(name="ไปรษณีย์"))["id"]
        # Legacy projects already had a hero and premise, sometimes without a world.
        with self.e.db() as db:
            legacy = dict(
                series.settings(db, self.sid), hero="ปุย", character="fox", premise="จดหมายจากอนาคต"
            )
            db.execute("UPDATE series SET settings=? WHERE id=?", (series.pack(legacy), self.sid))
        self.batch = series.Batch(seconds=20, count=2, prompt="ผจญภัย", languages={"th": "music"})

    def test_project_only_needs_name_and_size_until_prompt(self):
        sid = series.create(self.e, series.Project(name="ปริศนา", aspect="16:9"))["id"]
        with self.e.db() as db:
            self.assertEqual(series.settings(db, sid), {"name": "ปริศนา", "aspect": "16:9"})
        with self.assertRaisesRegex(ValueError, "ตัวเอก"):
            series.queue(self.e, sid, self.batch)
        settings = {"hero": "มิว", "character": "cat", "world": "coast", "premise": "แมวตามหาเรือ"}
        series.queue(self.e, sid, series.Batch(seconds=20, draft=True, story_settings=settings))
        with patch("factory.codex.execute", return_value=script()) as run:
            self.e.tick("ai")
            project = json.loads(run.call_args.args[0].splitlines()[-1])["project"]
            self.assertEqual(
                project,
                dict(settings, name="ปริศนา", aspect="16:9", style="2d", genre="auto", audience=""),
            )
        with self.e.db() as db:
            self.assertEqual(series.settings(db, sid), project)
        self.assertEqual(series.board(self.e, sid)["episodes"][0]["state"], "DRAFT")
        with self.assertRaises(ValueError):
            series.queue(
                self.e, sid, series.Batch(first_episode=1, story_settings=dict(settings, hero="ใหม่"))
            )
        with self.e.db() as db:
            self.assertEqual(series.settings(db, sid), project)

    def test_documentary_genre_character_and_scene_constraints(self):
        opts = {
            "character": "teacher",
            "world": "ruins",
            "style": "3d",
            "genre": "history",
            "audience": "ทั่วไป",
            "hero": "มะลิ",
            "premise": "เยี่ยมชมโบราณสถาน",
        }
        for field in ["character", "world", "style", "genre"]:
            with self.assertRaises(ValidationError):
                series.StorySettings(**{**opts, field: "arbitrary"})
        self.assertEqual(series.board(self.e, self.sid)["catalog"], series.CATALOG)
        series.queue(self.e, self.sid, series.Batch(seconds=20, story_settings=opts))
        story = script()
        for frame in story["episodes"][0]["scenes"]:
            frame.update(place="ruins", prop="book")
        with patch("factory.codex.execute", return_value=story) as ask:
            self.e.tick("ai")
            message = ask.call_args.args[0]
            self.assertIn("chronological order", message)
            self.assertIn("Never invent dates", message)
            self.assertIn("คุณครู", message)
            self.assertNotIn("animal hero wears", message)
        with self.e.db() as db:
            self.assertEqual(series.settings(db, self.sid)["genre"], "history")
        captured = {}

        def check(cmd, cwd, **kwargs):
            captured.update(json.loads((cwd / "plan.json").read_text()))
            raise ValueError("stop before render")

        with (
            patch("factory.edge_voice.prepare", return_value={"frame_ends": [48, 96, 168, 240, 288]}),
            patch("factory.series.subprocess.Popen", side_effect=check),
        ):
            self.e.tick("render")
        self.assertEqual(captured["seconds"], 12)
        self.assertEqual([s["end"] for s in captured["scenes"]], [2, 4, 7, 10, 12])
        for k in ("character", "world", "style", "genre"):
            self.assertEqual(captured[k], opts[k])
        for genre in ("facts", "history", "documentary", "science", "educational"):
            self.assertIn(
                "well-established", series.direction({**opts, "genre": genre}, [], 1, self.batch)
            )
        self.assertIn("folktale", series.direction({**opts, "genre": "folk"}, [], 1, self.batch))

    def test_one_call_per_batch_and_continuity(self):
        series.queue(self.e, self.sid, self.batch)
        with self.assertRaises(ValueError):
            series.queue(self.e, self.sid, self.batch)
        with patch("factory.codex.execute", return_value=script(2)) as run:
            self.e.tick("ai")
            run.assert_called_once()
            self.assertEqual(run.call_args.args[1], series.MODEL)
            series.queue(self.e, self.sid, self.batch)
            self.e.tick("ai")
            prompt = run.call_args.args[0]
            self.assertIn("ประตูบานที่ 2", prompt)
            self.assertNotIn("กุญแจมาแล้ว", prompt)
            self.assertIn('"first_episode":3', prompt)
        board = series.board(self.e)
        self.assertEqual([ep["number"] for ep in board["episodes"]], [4, 3, 2, 1])
        with self.e.db() as db:
            self.assertEqual(
                db.execute(
                    "SELECT count(*) FROM jobs WHERE kind='ANIMATE' AND lane='render'"
                ).fetchone()[0],
                4,
            )
            self.assertEqual(db.execute("SELECT count(*) FROM projects").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT sum(clips) FROM usage").fetchone()[0], 4)
        self.assertEqual(board["episodes"][0]["progress"]["percent"], 0)
        jid = board["episodes"][0]["id"]
        self.e.control("cancel", jid)
        self.e.control("retry", jid)
        self.assertEqual(series.board(self.e)["episodes"][0]["state"], "QUEUED")
        with self.assertRaises(ValueError):
            series.asset(self.e, self.sid, 1, "clip.mp4")

    def test_invalid_story_cannot_start_renderer(self):
        job = series.queue(self.e, self.sid, self.batch)["job"]
        bad = script(2)
        bad["episodes"][1]["scenes"][0]["action"] = "run command"
        with patch("factory.codex.execute", return_value=bad):
            self.e.tick("ai")
        self.assertFalse(self.e.tick("render"))
        self.assertEqual(series.board(self.e)["story"]["state"], "FAILED")
        self.e.control("cancel", job)
        series.queue(self.e, self.sid, self.batch)
        self.e.control("retry", job)
        with self.e.db() as db:
            self.assertEqual(
                db.execute("SELECT count(*) FROM jobs WHERE state='QUEUED'").fetchone()[0], 1
            )

    def test_limits_and_budget(self):
        for args in ({"count": 6}, {"seconds": 13}, {"count": 0}):
            with self.assertRaises(ValidationError):
                series.Batch(**args)
        with self.assertRaises(ValueError):
            series.queue(self.e, "../", self.batch)
        self.e.configure(normal=1)
        with self.e.db() as db:
            db.execute("INSERT INTO usage(pool,ts,tokens) VALUES('normal',strftime('%s','now'),1)")
        with patch("factory.codex.execute") as run:
            series.queue(self.e, self.sid, self.batch)
            self.e.tick("ai")
            run.assert_not_called()
        self.assertEqual(series.board(self.e)["story"]["state"], "WAITING_FOR_BUDGET")

    def test_render_validation_and_access(self):
        series.queue(self.e, self.sid, self.batch)
        with patch("factory.codex.execute", return_value=script(2)):
            self.e.tick("ai")

        # Simulate a legacy job, upgrade it, then change the next batch before rendering.
        with self.e.db() as db:
            db.execute("ALTER TABLE story_requests DROP COLUMN settings")
            series.migrate(db)
        series.queue(
            self.e,
            self.sid,
            series.Batch(
                story_settings={
                    "hero": "ใหม่",
                    "character": "cat",
                    "world": "woodland",
                    "premise": "ตามหาแมว",
                }
            ),
        )

        def fake(cmd, cwd, **kwargs):
            from unittest.mock import Mock

            (cwd / "clip.mp4").write_bytes(b"ok")
            (cwd / "cover.jpg").write_bytes(b"cover")
            return Mock(returncode=0, communicate=lambda timeout: (None, b""), poll=lambda: 0)

        with (
            patch("factory.series.subprocess.Popen", side_effect=fake),
            patch("factory.media.inspect", return_value=({"audio": True, "duration": 20}, [])),
        ):
            self.e.tick("render")
        self.assertEqual(series.asset(self.e, self.sid, 1, "clip.mp4").read_bytes(), b"ok")
        self.assertIn("00:00:20,000", series.asset(self.e, self.sid, 1, "sub.srt").read_text())
        plan = json.loads(series.asset(self.e, self.sid, 1, "plan.json").read_text())
        self.assertEqual(plan["hero"], "ปุย")
        self.assertEqual(plan["world"], "clouds")
        self.assertEqual(plan["character"], "fox")
        with self.assertRaises(ValueError):
            series.asset(self.e, self.sid, 1, "../factory.sqlite")

    def multilingual(self):
        plan = script()
        plan["episodes"][0]["translations"] = {
            "en": {
                "title": "A key",
                "name": "The Mail",
                "summary": "The key arrives",
                "lines": ["A key for me!"] * 5,
                "hashtags": ["sky", "mail"],
            }
        }
        batch = series.Batch(seconds=20, draft=True, languages={"th": "music", "en": "music"})
        series.queue(self.e, self.sid, batch)
        with patch("factory.codex.execute", return_value=plan) as run:
            self.e.tick("ai")
            run.assert_called_once()
            self.assertIn('"translations":["en"]', run.call_args.args[0])

    def test_drafts_and_language_outputs(self):
        self.multilingual()
        self.assertFalse(self.e.tick("render"))
        e = Engine(self.e.root)
        board = series.board(e)
        self.assertEqual(board["projects"][0]["count"], 1)
        self.assertEqual(
            [(r["lang"], r["state"]) for r in board["episodes"]], [("th", "DRAFT"), ("en", "DRAFT")]
        )
        change = series.Script(
            title="Found", summary="The missing key", lines=["Found it!"] * 5, revision=0, voice="music"
        )
        series.save_script(e, self.sid, 1, "en", change)
        self.assertEqual(
            series.read_script(e, self.sid, 1, "en")["plan"]["scenes"][0]["line"], "Found it!"
        )
        with self.assertRaises(ValueError):
            series.save_script(e, self.sid, 1, "en", change)
        change.render = True
        change.revision = 1
        job = series.save_script(e, self.sid, 1, "en", change)["job"]
        with self.assertRaises(ValueError):
            series.save_script(e, self.sid, 1, "en", change)
        self.assertTrue(series.read_script(e, self.sid, 1, "th")["draft"])
        with e.db() as db:
            self.assertEqual(
                db.execute("select count(*) from jobs where kind='ANIMATE'").fetchone()[0], 1
            )
            db.execute("update jobs set state='COMPLETED' where id=?", (job,))
        folder = e.root / self.sid / f"out-{job}"
        folder.mkdir(parents=True)
        (folder / "clip.mp4").write_bytes(b"demo")
        self.assertTrue(series.asset(e, self.sid, 1, "clip.mp4", "en").is_file())
        with self.assertRaises(ValueError):
            series.asset(e, self.sid, 1, "clip.mp4")

    def test_schedule_only_matching_destinations(self):
        import time

        from factory import uploads

        pub = uploads.Publisher(self.e)
        self.multilingual()
        target = uploads.destination(self.e, "facebook", "My page", "1234567890123", True)["id"]
        group = series.Group(name="ไทย", lang="th", destinations=[target])
        gid = series.save_group(self.e, group)["id"]
        with self.assertRaises(ValueError):
            series.save_group(self.e, series.Group(name="Other", lang="en", destinations=[target]))
        job = series.save_script(
            self.e,
            self.sid,
            1,
            "en",
            series.Script(
                title="Key",
                summary="Mail",
                lines=["The key"] * 5,
                revision=0,
                voice="music",
                render=True,
            ),
        )["job"]
        folder = self.e.root / self.sid / f"out-{job}"
        folder.mkdir(parents=True)
        (folder / "clip.mp4").write_bytes(b"test")
        with self.e.db() as db:
            db.execute("update jobs set state='COMPLETED' where id=?", (job,))
        args = (job, target, "Key", "Mail", int(time.time()) + 7200, "AUTO")
        with self.assertRaisesRegex(ValueError, "กลุ่มภาษา"):
            pub.schedule(*args)
        group.id = gid
        group.lang = "en"
        series.save_group(self.e, group)
        uid = pub.schedule(*args)["id"]
        with self.assertRaises(ValueError):
            pub.schedule(*args)
        series.remove_group(self.e, gid)
        with self.assertRaisesRegex(ValueError, "กลุ่มภาษา"):
            pub.launch(uid, False)

    def test_no_voice_substitution_or_invalid_languages(self):
        for langs in ({"xxx": "f3"}, {"th": "f3"}, {"en": "recording"}):
            with (
                patch("factory.series_audio.available", return_value=["en"]),
                self.assertRaises(ValueError),
            ):
                series.queue(self.e, self.sid, series.Batch(languages=langs))

    def test_japanese_subtitles_and_readings_are_separate(self):
        plan = script()
        plan["episodes"][0]["translations"] = {
            "ja": {
                "title": "星",
                "name": "手紙",
                "summary": "星が見える",
                "lines": ["星が見える"] * 5,
                "readings": ["ほしがみえる"] * 5,
                "hashtags": ["星", "手紙"],
            }
        }
        series.queue(self.e, self.sid, series.Batch(seconds=20, languages={"ja": "music"}))
        with patch("factory.codex.execute", return_value=plan):
            self.e.tick("ai")
        with patch(
            "factory.series_audio.prepare", side_effect=ValueError("stop before Chrome")
        ) as voice:
            self.e.tick("render")
            self.assertEqual(voice.call_args.args[3][0]["line"], "ほしがみえる")
        self.assertEqual(
            series.read_script(self.e, self.sid, 1, "ja")["plan"]["scenes"][0]["line"], "星が見える"
        )

    def test_project_index_and_per_episode_briefs(self):
        self.multilingual()
        other = series.create(self.e, series.Project(name="อีกเรื่อง"))["id"]
        index = series.board(self.e, overview=True)
        self.assertFalse(index["id"])
        self.assertNotIn("episodes", index)
        self.assertEqual(
            {p["id"]: (p["count"], p["drafts"]) for p in index["projects"]},
            {self.sid: (1, 2), other: (0, 0)},
        )
        for batch in (series.Batch(first_episode=1), series.Batch(count=2, briefs=["กุญแจ"])):
            with self.assertRaises(ValueError):
                series.queue(self.e, self.sid, batch)
        series.queue(
            self.e,
            self.sid,
            series.Batch(count=2, seconds=20, draft=True, first_episode=2, briefs=["ตามหาประตู", ""]),
        )
        with patch("factory.codex.execute", return_value=script(2)) as run:
            self.e.tick("ai")
            run.assert_called_once()
            data = json.loads(run.call_args.args[0].splitlines()[-1])
            self.assertEqual(data["episode_briefs"], {"2": "ตามหาประตู"})
            self.assertEqual(data["first_episode"], 2)
        self.assertEqual(len(series.board(self.e, self.sid)["episodes"]), 4)
        self.assertEqual(series.board(self.e, other)["episodes"], [])
