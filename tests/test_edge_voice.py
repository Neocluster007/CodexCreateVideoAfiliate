import base64
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from factory import codex, edge_voice, narration, series, series_audio, topic_voice
from factory.engine import Engine


class EdgeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.engine = Engine(self.root)
        self.sid = series.create(self.engine, series.Project(name="พากย์เสียง"))["id"]
        self.take = (np.tile(np.array([3200] * 40 + [-3200] * 40, dtype=np.int16), 600), [], 1)

    def test_default_and_settings_all_modes(self):
        self.assertEqual(set(edge_voice.PAIRS), set(series_audio.LANGUAGES))
        self.assertEqual(edge_voice.resolve("th", "edge:male"), "th-TH-NiwatNeural")
        with self.assertRaises(ValueError):
            edge_voice.configure(self.engine, "gemini:auto")
        edge_voice.configure(self.engine, "edge:female")
        self.assertEqual(series.board(self.engine, overview=True)["tts"]["default"], "edge:female")
        batches = [
            series.Batch(topic="หัวข้อ"),
            series.Batch(
                shop={
                    "product": "นม",
                    "kind": "drink",
                    "price": 10,
                    "cost": 3,
                    "units": 30,
                    "days": 5,
                    "overhead": 0,
                }
            ),
            series.Batch(story_settings={"hero": "เมฆ", "premise": "เมฆลอยมา"}),
        ]
        for batch in batches:
            job = series.queue(self.engine, self.sid, batch)["job"]
            req = series.board(self.engine, self.sid)["story"]
            self.assertEqual(
                req["speaker"] if batch.topic else req["languages"]["th"].split(":")[1], "female"
            )
            self.engine.control("cancel", job)

    def test_cached_audio_and_cancel(self):
        scenes = [{"line": "หนึ่ง"}, {"line": "สอง"}, {"line": "หนึ่ง"}]

        def render():
            return edge_voice.prepare(
                self.engine, 9, self.root, "th", "edge:female", scenes, lambda: False
            )

        with (
            patch(
                "factory.topic_voice.sentence", side_effect=[self.take, self.take, ValueError("network")]
            ),
            self.assertRaisesRegex(ValueError, "network"),
        ):
            render()
        with patch("factory.topic_voice.sentence", return_value=self.take) as say:
            self.assertEqual(render()["cached_scenes"], 2)
            self.assertEqual(say.call_count, 1)
            self.assertEqual(say.call_args.args[3], "th-TH-PremwadeeNeural")
            self.assertLess((self.root / "voice.pcm").stat().st_size, 4 * series_audio.SAMPLE)
            self.assertEqual(render()["cached_scenes"], 3)
            with self.assertRaises(codex.Cancelled):
                edge_voice.prepare(self.engine, 9, self.root, "th", "edge:female", scenes, lambda: True)
        with self.engine.db() as db:
            self.engine.finish_job(db, {"id": 9, "kind": "ANIMATE"}, "COMPLETED")
            self.assertFalse(db.execute("SELECT 1 FROM edge_lines").fetchone())

    def test_continuous_audio_matches_words_and_frame_grid(self):
        scenes = [{"line": "ราคา 50"}, {"line": "ต่อแก้ว"}, {"line": "ต่อแก้ว"}]
        words = [(0.05, 0.5, "ราคา"), (0.52, 1.3, "ห้าสิบ"), (1.6, 2.3, "ต่อแก้ว,"), (2.45, 3.95, "ต่อแก้ว")]
        take = (np.tile(self.take[0], 4), words, 4)
        with patch("factory.topic_voice.sentence", return_value=take) as say:
            for fps in (30, 24):
                timing = edge_voice.prepare(
                    self.engine, 10, self.root, "th", "edge:male", scenes, lambda: False, fps
                )
                self.assertEqual(timing["speech_groups"], 1)
                self.assertEqual(
                    timing["frame_ends"],
                    [round(1.595 * fps), round(2.475 * fps), int(np.ceil(4.52 * fps))],
                )
                size = (self.root / "voice.pcm").stat().st_size
                self.assertEqual(size, 2 * round(timing["frame_ends"][-1] * series_audio.RATE / fps))
                with self.engine.db() as db:
                    self.assertEqual(
                        edge_voice.cached_count(db, 10, "th-TH-NiwatNeural", {"scenes": scenes}), 3
                    )
            say.assert_called_once()
            self.assertIn("ห้าสิบ, ต่อแก้ว", say.call_args.args[2])
            self.assertEqual(timing["cached_scenes"], 3)

    def test_merged_or_untrusted_word_timing_falls_back(self):
        self.assertIsNone(edge_voice.boundaries(["one", "two"], [(0, 1, "onetwo")]))
        self.assertIsNone(edge_voice.boundaries(["one", "two"], [(0, 1, "one"), (0.1, 1, "two")]))
        self.assertIsNone(edge_voice.boundaries(["one", "two"], [(0, 1, "one")]))

    def test_overlong_group_retries_as_individual_unpadded_takes(self):
        with patch(
            "factory.topic_voice.sentence",
            side_effect=[
                topic_voice.TakeTooLong(),
                self.take,
                self.take,
            ],
        ):
            info = edge_voice.prepare(
                self.engine,
                18,
                self.root,
                "th",
                "edge:male",
                [{"line": "หนึ่ง"}, {"line": "สอง"}],
                lambda: False,
            )
        self.assertEqual(info["speech_groups"], 2)
        self.assertLess(info["frame_ends"][-1], 3 * 24)

    def test_preview_and_retry(self):
        edge_voice.preview.cache_clear()
        self.addCleanup(edge_voice.preview.cache_clear)
        with patch("factory.topic_voice.sentence", return_value=self.take) as say:
            sample = edge_voice.preview("en", "edge:female")
            self.assertEqual(sample["name"], "en-US-JennyNeural")
            self.assertTrue(base64.b64decode(sample["wav"]).startswith(b"RIFF"))
            edge_voice.preview("en", "edge:female")
            say.assert_called_once()
        with (
            patch("factory.topic_voice.synth", side_effect=OSError("broken")) as synth,
            patch("factory.topic_voice.time.sleep"),
        ):
            with self.assertRaisesRegex(ValueError, "3 ครั้ง"):
                topic_voice.sentence(self.root, 1, "ขายดี", "th-TH-NiwatNeural", lambda: False)
            self.assertEqual(synth.call_count, 4)

    def test_old_render_retries_use_free_voice(self):
        self.engine.cli = {"ready": True, "models": {series.MODEL: {}}}
        series.queue(
            self.engine,
            self.sid,
            series.Batch(story_settings={"hero": "เมฆ", "premise": "ทดสอบ"}, seconds=20),
        )
        scene = {
            "place": "sky",
            "light": "day",
            "action": "look",
            "mood": "happy",
            "prop": "none",
            "camera": "medium",
            "line": "ทดสอบเสียง",
        }
        reply = {
            "episodes": [
                {"title": "ตอนแรก", "summary": "ความรู้", "memory": "ตอนแรก", "scenes": [scene] * 5}
            ]
        }
        with patch("factory.codex.execute", return_value=reply):
            self.engine.tick("ai")
        with self.engine.db() as db:
            db.execute("UPDATE series_versions SET voice='gemini:auto'")
        with patch("factory.edge_voice.prepare", side_effect=ValueError("stop")) as prepare:
            self.engine.tick("render")
            self.assertEqual(prepare.call_args.args[4], "edge:male")
        self.assertNotIn("gemini", json.dumps(series.board(self.engine, self.sid)["episodes"]))

    def test_music_is_not_voice(self):
        (self.root / "voice.pcm").write_bytes(self.take[0].tobytes().ljust(narration.SLOT, b"\0"))
        with (
            patch("factory.series_audio.audio", return_value=bytes(narration.SLOT)),
            self.assertRaisesRegex(ValueError, "ฉาก 1"),
        ):
            edge_voice.verify(self.root, {"frame_ends": [96], "fps": 24}, lambda: False)
