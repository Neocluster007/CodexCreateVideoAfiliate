import base64
import hashlib
import io
import json
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

from factory import codex, narration, series, series_audio
from factory import gemini_tts as tts
from factory.engine import Engine
from factory.transfer import inventory


def wav(seconds=1):
    output = io.BytesIO()
    with wave.open(output, "wb") as f:
        f.setparams((1, 2, 24000, 0, "NONE", ""))
        f.writeframes((b"\x01\x08" * 12 + b"\x01\xf8" * 12) * int(1000 * seconds))
    return output.getvalue()


def take(durations):
    output = io.BytesIO()
    with wave.open(output, "wb") as f:
        f.setparams((1, 2, 24000, 0, "NONE", ""))
        for seconds in durations:
            f.writeframes(wav(seconds)[44:])
            f.writeframes(bytes(24000))
    return output.getvalue()


class GeminiTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.engine = Engine(self.root)
        self.key = "test_credential_123456789"
        self.vault = {}

        def secret(action, account, value=""):
            if action == "set":
                self.vault[account] = value
            if action == "remove":
                self.vault.pop(account, None)
            return self.vault.get(account, "")

        sandbox = patch.object(tts, "_secret", side_effect=secret)
        sandbox.start()
        self.addCleanup(sandbox.stop)
        network = patch("factory.gemini_tts.http.client.HTTPSConnection")
        self.conn = network.start()
        self.addCleanup(network.stop)
        self.response = self.conn.return_value.getresponse.return_value
        self.response.status = 200
        self.response.read.return_value = json.dumps(
            {
                "status": "completed",
                "steps": [
                    {
                        "type": "model_output",
                        "content": [{"type": "audio", "data": base64.b64encode(wav()).decode()}],
                    }
                ],
            }
        ).encode()

    def test_key_is_local_and_not_sent_until_requested(self):
        self.assertFalse(tts.status(self.root)["auto"])
        with self.assertRaises(ValueError):
            tts.configure(self.root, "incorrect", True)
        result = tts.configure(self.root, self.key, True)
        self.assertTrue(result["auto"])
        self.assertNotIn(self.key, json.dumps(result))
        self.assertNotIn(self.key, json.dumps(series.board(self.engine, overview=True)))
        self.assertNotIn(self.key.encode(), (self.root / "factory.sqlite").read_bytes())
        self.assertNotIn(self.key, (self.root / ".gemini-voice").read_text())
        self.assertFalse(
            any(
                ".gemini-voice" in name for name, _ in inventory(self.root, self.root / "factory.sqlite")
            )
        )
        tts.configure(self.root, "", False)
        self.assertEqual(tts._key(self.root), self.key)
        tts.configure(self.root, "", False, True)
        self.assertFalse(self.vault)
        with self.assertRaisesRegex(ValueError, "API Key"):
            tts.preview(self.root, "gemini:Kore")
        self.conn.assert_not_called()

    def test_voice_selection_and_preview_contract(self):
        self.assertEqual(tts.resolve("gemini:auto", {"genre": "history", "character": "girl"}), "Charon")
        self.assertEqual(tts.resolve("gemini:auto", {"character": "girl"}), "Leda")
        self.assertEqual(tts.resolve("gemini:Kore", {"genre": "history"}), "Kore")
        with self.assertRaises(ValueError):
            tts.resolve("gemini:unknown", {})
        tts.configure(self.root, self.key, True)
        self.assertEqual(base64.b64decode(tts.preview(self.root, "gemini:Puck")["wav"]), wav())
        method, path, data, headers = self.conn.return_value.request.call_args.args
        self.assertEqual((method, path), ("POST", "/v1beta/interactions"))
        self.assertEqual(headers["x-goog-api-key"], self.key)
        self.assertNotIn(self.key.encode(), data)
        req = json.loads(data)
        self.assertEqual(req["generation_config"]["speech_config"], [{"voice": "Puck"}])
        self.assertFalse(req["store"])
        self.assertIn("Thai", req["input"][0]["content"][0]["annotations"][0]["style"])

    def test_render_timing_cache_and_cancel(self):
        tts.configure(self.root, self.key, True)
        scenes = [{"line": "หนึ่ง"}, {"line": "สอง"}, {"line": "หนึ่ง"}]

        def render(cancel=lambda: False):
            tts.prepare(self.engine, 41, self.root, "th", "Kore", scenes, cancel)

        with self.assertRaises(codex.Cancelled):
            render(lambda: True)
        self.conn.assert_not_called()
        self.response.status = 429
        self.response.getheader.return_value = "61"
        with self.assertRaisesRegex(ValueError, "429.*61"):
            render()
        self.assertEqual(self.conn.call_count, 1)
        self.response.status = 200
        self.set_audio(take([5, 1, 2]))
        render()
        self.assertEqual(self.conn.call_count, 2)
        self.assertEqual(self.spoken(), "หนึ่ง <long pause> สอง <long pause> หนึ่ง")
        pcm = (self.root / "voice.pcm").read_bytes()
        self.assertEqual(len(pcm), 12 * series_audio.SAMPLE)
        for i in range(3):
            part = pcm[i * narration.SLOT : (i + 1) * narration.SLOT]
            self.assertTrue(any(part[12000:32000]))
            self.assertFalse(any(part[-1024:]))
        tts.configure(self.root, "", False, True)
        render()
        self.assertEqual(self.conn.call_count, 2)
        self.assertEqual(pcm, (self.root / "voice.pcm").read_bytes())
        with self.engine.db() as db:
            self.engine.finish_job(db, {"id": 41, "kind": "ANIMATE"}, "COMPLETED")
            self.assertFalse(db.execute("SELECT 1 FROM gemini_lines").fetchone())

    def set_audio(self, raw):
        response = json.loads(self.response.read.return_value)
        response["steps"][0]["content"][0]["data"] = base64.b64encode(raw).decode()
        self.response.read.return_value = json.dumps(response).encode()

    def spoken(self):
        return json.loads(self.conn.return_value.request.call_args.args[2])["input"][0]["content"][0][
            "text"
        ]

    def test_resume_legacy_job_only_sends_seven_missing_lines(self):
        tts.configure(self.root, self.key, True)
        scenes = [{"line": f"ส่วนที่ {i:02d}"} for i in range(1, 16)]
        cached = []
        with self.engine.db() as db:
            for i, scene in enumerate(scenes[:8]):
                key = hashlib.sha256(
                    json.dumps([tts.MODEL, "th", "Zephyr", scene["line"]]).encode()
                ).hexdigest()
                cached.append(bytes([i + 1]) * narration.SLOT)
                db.execute("INSERT INTO gemini_lines VALUES(?,?,?)", (216, key, cached[-1]))
            self.assertEqual(tts.cached_count(db, 216, "th", "Zephyr", scenes), 8)
        self.set_audio(take([2.7] * 7))
        args = (self.engine, 216, self.root, "th", "Zephyr", scenes, lambda: False)
        with (
            patch.object(narration, "align", side_effect=ValueError("FFmpeg")),
            self.assertRaisesRegex(ValueError, "FFmpeg"),
        ):
            tts.prepare(*args)
        with self.engine.db() as db:
            self.assertEqual(tts.cached_count(db, 216, "th", "Zephyr", scenes), 15)
        self.assertEqual(tts.prepare(*args), {"cached_scenes": 8, "take_scenes": 7, "speech_groups": 7})
        self.assertEqual(self.spoken(), " <long pause> ".join(s["line"] for s in scenes[8:]))
        self.assertEqual(self.conn.call_count, 1)
        pcm = (self.root / "voice.pcm").read_bytes()
        self.assertEqual(pcm[: 8 * narration.SLOT], b"".join(cached))
        self.assertEqual(len(pcm), 60 * series_audio.SAMPLE)
        for i in range(8, 15):
            self.assertTrue(any(pcm[i * narration.SLOT : (i + 1) * narration.SLOT]))

    def test_unbroken_narration_and_missing_pause(self):
        lines = ["พูดต่อกัน"] * 3
        pcm, groups = narration.align(wav(10), lines, [0, 1, 2], lambda: False)
        self.assertEqual(groups, 1)
        self.assertEqual(len(pcm), 3 * narration.SLOT)
        for i in [1, 2]:
            self.assertTrue(any(pcm[i * narration.SLOT - 1024 : i * narration.SLOT + 1024]))
        with self.assertRaisesRegex(ValueError, "เสียงเดิม"):
            narration.align(wav(10), lines, [0, 1, 3], lambda: False)
        with self.assertRaisesRegex(ValueError, "สั้น"):
            narration.align(wav(0.5), lines, [0, 1, 2], lambda: False)

    def test_long_take_cancelled_after_response_reuses_audio(self):
        tts.configure(self.root, self.key, True)
        scenes = [{"line": "พูด <sigh> ต่อ"}] * 15
        self.set_audio(take([3.1] * 15))
        args = (self.engine, 88, self.root, "th", "Zephyr", scenes)
        with self.assertRaises(codex.Cancelled):
            tts.prepare(*args, lambda: bool(self.conn.call_count))
        self.assertNotIn("<sigh>", self.spoken())
        self.assertEqual(tts.prepare(*args, lambda: False)["speech_groups"], 15)
        self.assertEqual(self.conn.call_count, 1)

    def test_bad_take_does_not_poison_manual_retry(self):
        tts.configure(self.root, self.key, True)
        scenes = [{"line": "ทดสอบ"}] * 5
        args = (self.engine, 52, self.root, "th", "Kore", scenes, lambda: False)
        with self.assertRaisesRegex(ValueError, "สั้น"):
            tts.prepare(*args)
        self.assertEqual(self.conn.call_count, 1)
        self.set_audio(take([2] * 5))
        self.assertEqual(tts.prepare(*args)["speech_groups"], 5)
        self.assertEqual(self.conn.call_count, 2)

    def test_error_never_echoes_provider_response(self):
        tts.configure(self.root, self.key, False)
        self.response.read.return_value = self.key.encode()
        for status in (301, 400, 403, 404, 429, 500, 200):
            self.response.status = status
            with self.assertRaises(ValueError) as error:
                tts.preview(self.root, "gemini:Kore")
            self.assertNotIn(self.key, str(error.exception))
        self.assertEqual(self.conn.call_count, 7)

    def test_retired_provider_cannot_be_selected_even_with_saved_key(self):
        tts.configure(self.root, self.key, True)
        sid = series.create(self.engine, series.Project(name="บทไทย"))["id"]
        with self.assertRaisesRegex(ValueError, "ภาษาและเสียง"):
            series.queue(self.engine, sid, series.Batch(languages={"th": "gemini:auto"}))
        self.assertNotIn("gemini", series.board(self.engine, overview=True))
        self.conn.assert_not_called()
