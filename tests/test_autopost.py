"""No external uploads or Codex sessions. Exercise persisted ratings and calendar slots."""

import copy
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from test_factory import PLAN, SRT

from factory import autopost as auto
from factory import codex, uploads
from factory.engine import Engine


def score(n=85, recommend=True):
    return {
        "seo": n,
        "appeal": n,
        "reason": "คำค้นชัดเจน มีประเด็นให้ติดตาม",
        "recommend": recommend,
        "title": "หัวข้อค้นหา " + str(n),
    }


class YoutubeRules(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        e = self.e = Engine(Path(tmp.name))
        self.pub = uploads.Publisher(e)
        e.cli = {"ready": True, "models": {"model": ["text"]}}
        e.configure(model="model")
        self.dest = uploads.destination(e, "youtube", "หนึ่ง", "UC" + "a" * 22, mcp=True)["id"]
        self.other = uploads.destination(e, "youtube", "สอง", "UC" + "b" * 22, mcp=True)["id"]
        self.pid = e.create("demo", None, "sha", SRT, "BALANCED", "", 3)["id"]
        self.ts = int(datetime(2026, 12, 15, 8, 0, tzinfo=auto.TZ).timestamp())
        clock = patch.object(auto.time, "time", return_value=self.ts)
        self.clock = clock.start()
        self.addCleanup(clock.stop)

    def clip(self, rating=None, payload=None):
        h = copy.deepcopy(PLAN["highlights"][0])
        if rating is not None:
            h["youtube"] = rating
        e = self.e
        with e.db() as db:
            db.execute("UPDATE jobs SET state='COMPLETED' WHERE kind='PREPARE'")
            job = e.submit(
                db, self.pid, "RENDER", {"highlight": h, "revision": 1, "index": 0}, state="COMPLETED"
            )
            p = e.get(self.pid)
            name = "out-" + str(job)
            p["outputs"].append({"title": "test", "path": name, "revision": 1, "index": 0})
            e.save(db, p)
            folder = e.root / self.pid / name
            folder.mkdir()
            (folder / "clip.mp4").write_bytes(payload or str(job).encode())
            return job

    def save(self, **kwargs):
        data = {
            "mode": "AUTO",
            "destination": self.dest,
            "confirm_public": True,
            "audience": "GENERAL",
            "times": ["18:00", "09:00"],
        }
        return auto.save(self.e, auto.Rule(**{**data, **kwargs}))

    def active(self):
        with self.e.db() as db:
            return [
                dict(r)
                for r in db.execute("SELECT * FROM uploads WHERE state!='CANCELLED' ORDER BY scheduled")
            ]

    def facebook_rule(self, page, **kwargs):
        options = {"mode": "AUTO", "destination": page, "times": ["09:00"], "confirm_public": True}
        return auto.save(self.e, auto.Rule(**{**options, **kwargs}), "facebook")

    def test_facebook_requires_confirmed_page_and_public_consent(self):
        page = uploads.destination(self.e, "facebook", "ข่าว", "101", mcp=True)["id"]
        legacy = uploads.destination(self.e, "facebook", "เดิม", "202")["id"]
        slug = uploads.destination(self.e, "facebook", "ไม่มีรหัส", "page.me", mcp=True)["id"]
        with self.e.db() as db:
            self.assertEqual(auto.current(db, "facebook")["mode"], "OFF")
        for incorrect in [self.dest, slug, legacy, 0]:
            with self.subTest(target=incorrect), self.assertRaises(ValueError):
                self.facebook_rule(incorrect)
        with self.assertRaises(ValueError):
            self.facebook_rule(page, confirm_public=False)
        self.clip(score())
        self.facebook_rule(page, mode="REVIEW", confirm_public=False)
        auto.fill(self.pub)
        self.assertFalse(self.active())
        with self.e.db() as db:
            db.execute("UPDATE destinations SET active=0 WHERE id=?", (page,))
            self.assertFalse(auto.board(db, "facebook")["connected"])
        with self.assertRaises(ValueError):
            self.facebook_rule(page)

    def test_separate_daily_limits_pause_switch_and_restart(self):
        page = uploads.destination(self.e, "facebook", "เพจ", "101", mcp=True)["id"]
        other = uploads.destination(self.e, "facebook", "เพจ", "102", mcp=True)["id"]
        ids = [self.clip(score(n)) for n in [99, 95, 91, 84, 80]]
        self.save()
        auto.fill(self.pub)
        yt = self.active()
        self.facebook_rule(page, seo=93)
        auto.fill(self.pub)
        self.pub = uploads.Publisher(self.e)
        auto.fill(self.pub)
        fb = [r for r in self.active() if r["platform"] == "facebook"]
        self.assertEqual([r["job"] for r in fb], ids[:2])
        self.assertEqual([r["scheduled"] - self.ts for r in fb], [3600, 90000])
        self.assertTrue(all(r["destination"] == page and not r["audience"] for r in fb))
        with self.assertRaises(ValueError):
            self.pub.change(fb[-1]["id"], "move", self.ts + 5000)
        self.assertEqual(self.facebook_rule(page, mode="REVIEW")["withdrawn"], 2)
        self.assertEqual(self.active(), yt)
        self.pub.schedule(ids[0], page, "manual", "", self.ts + 3600, "MANUAL")
        self.facebook_rule(other)
        auto.fill(self.pub)
        self.save(mode="OFF")
        self.assertEqual([r["destination"] for r in self.active()], [page, other, other])
        with self.e.db() as db:
            self.assertEqual(auto.board(db, "facebook")["items"][0]["prior"], "SCHEDULED")
        self.facebook_rule(other, mode="OFF")
        self.assertEqual([r["destination"] for r in self.active()], [page])

    def test_facebook_uses_shared_reviews_even_after_youtube_disabled(self):
        page = uploads.destination(self.e, "facebook", "เพจ", "101", mcp=True)["id"]
        job = self.clip()
        self.save(mode="REVIEW")
        self.facebook_rule(page, ai_times=True)
        self.save(mode="OFF")

        def answer(prompt, model, images, timeout, cancel, record, schema):
            self.assertIn("Facebook viewers", prompt)
            return {"clips": [{"id": job, "review": dict(score(90), period="EVENING")}]}

        with patch.object(codex, "execute", side_effect=answer) as request:
            self.assertTrue(self.e.tick("ai"))
            auto.fill(self.pub)
            self.save()
            auto.fill(self.pub)
            self.assertFalse(self.e.tick("ai"))
            request.assert_called_once()
        self.assertEqual({r["destination"] for r in self.active()}, {page, self.dest})
        fb = next(r for r in self.active() if r["destination"] == page)
        self.assertEqual(fb["scheduled"], self.ts + 36000)
        self.assertIn("Facebook", fb["detail"])

    def test_rule_validation_consent_and_scope(self):
        t = uploads.destination(self.e, "tiktok", "bad", "demo", mcp=True)["id"]
        for args in [
            {"destination": t},
            {"destination": 0},
            {"confirm_public": False},
            {"audience": ""},
            {"times": ["24:00"]},
            {"times": ["08:00"] * 2},
        ]:
            with self.subTest(**args), self.assertRaises(ValueError):
                self.save(**args)
        self.clip(score())
        auto.fill(self.pub)
        self.assertFalse(self.active())
        self.save(mode="REVIEW")
        auto.fill(self.pub)
        self.assertFalse(self.active())
        with self.e.db() as db:
            self.assertEqual(auto.board(db)["items"][0]["score"], 85)

    def test_order_thresholds_and_daily_slots_over_restart(self):
        ids = [
            self.clip(s)
            for s in (
                score(80),
                score(99, False),
                score(95),
                dict(score(97), seo=70),
                dict(score(98), appeal=50),
                score(85),
                score(94),
                score(75),
            )
        ]
        self.save()
        auto.fill(self.pub)
        self.pub = uploads.Publisher(self.e)
        auto.fill(self.pub)
        rows = self.active()
        self.assertEqual([r["job"] for r in rows], [ids[2], ids[6], ids[5], ids[0]])
        self.assertTrue(
            all(
                r["destination"] == self.dest
                and r["policy"]
                and r["mode"] == "AUTO"
                and r["audience"] == "GENERAL"
                for r in rows
            )
        )
        self.assertEqual([r["scheduled"] - self.ts for r in rows], [3600, 36000, 90000, 122400])
        with self.assertRaises(ValueError):
            self.pub.change(rows[-1]["id"], "move", self.ts + 8000)
        self.assertEqual(rows[0]["title"], "หัวข้อค้นหา 95")
        self.pub.command(rows[0]["id"], "cancel")
        auto.fill(self.pub)
        self.assertNotIn(ids[2], [r["job"] for r in self.active()])
        self.clock.return_value = self.ts + 86400
        with patch.object(uploads.subprocess, "Popen") as launch:
            self.pub.tick()
            launch.assert_not_called()
        self.assertEqual(self.active()[0]["state"], "BLOCKED")

    def test_shared_cap_switching_and_disabling_preserves_manual(self):
        j = self.clip(score(99))
        self.pub.schedule(j, self.dest, "manual", "", self.ts + 500, "MANUAL")
        for n in range(3):
            self.clip(score(85 + n))
        self.save()
        auto.fill(self.pub)
        self.assertEqual(len([r for r in self.active() if r["scheduled"] < self.ts + 50000]), 2)
        self.save(destination=self.other, times=["10:00"])
        auto.fill(self.pub)
        self.assertEqual([r["destination"] for r in self.active()], [self.dest, self.other, self.other])
        self.save(mode="OFF")
        self.assertEqual([r["job"] for r in self.active()], [j])
        self.assertEqual(self.active()[0]["state"], "SCHEDULED")

    def test_duplicate_digest_and_hidden_destination(self):
        self.clip(score(88), b"shared")
        self.clip(score(90), b"shared")
        self.save()
        with self.e.db() as db:
            db.execute("UPDATE destinations SET active=0")
        auto.fill(self.pub)
        self.assertFalse(self.active())
        with self.e.db() as db:
            db.execute("UPDATE destinations SET active=1")
        auto.fill(self.pub)
        auto.fill(self.pub)
        self.assertEqual(len(self.active()), 1)

    def test_batch_is_scored_once_no_transcript_or_browser(self):
        ids = [self.clip() for _ in range(3)]
        self.save(mode="REVIEW")

        def answer(prompt, model, images, timeout, cancel, record, schema):
            self.assertFalse(images)
            self.assertNotIn("segments", prompt)
            record({"input_tokens": 200, "output_tokens": 51})
            return {"clips": [{"id": j, "review": score(80 + j)} for j in ids]}

        with patch.object(codex, "execute", side_effect=answer) as request:
            self.assertTrue(self.e.tick("ai"))
            auto.fill(self.pub)
            self.assertFalse(self.active())
            self.save()
            auto.fill(self.pub)
            self.assertFalse(self.e.tick("ai"))
            request.assert_called_once()
        self.assertEqual([r["job"] for r in self.active()], ids[::-1])
        with self.e.db() as db:
            self.assertEqual(db.execute("SELECT tokens FROM usage").fetchone()[0], 251)

    def test_bad_batch_or_quota_never_posts(self):
        self.clip()
        self.save()
        with patch.object(codex, "execute", return_value={"clips": [{"id": 9999, "review": score()}]}):
            self.e.tick("ai")
        auto.fill(self.pub)
        with self.e.db() as db:
            self.assertEqual(auto.board(db)["items"][0]["state"], "FAILED")
        self.e.control("retry")
        with (
            patch.object(codex, "execute", side_effect=codex.Limit()),
            patch.object(self.e, "read_limits"),
        ):
            self.e.tick("ai")
        auto.fill(self.pub)
        self.assertFalse(self.active())
        with self.e.db() as db:
            self.assertEqual(auto.board(db)["items"][0]["state"], "WAITING_FOR_CODEX")

    def test_new_highlights_get_inline_scores(self):
        self.save(mode="REVIEW")
        self.e.tick("media")
        plan = copy.deepcopy(PLAN)
        for h in plan["highlights"]:
            h["youtube"] = score()
        with patch.object(codex, "execute", return_value=plan) as call:
            self.e.tick("ai")
        self.assertEqual(call.call_args.args[-1], auto.SCHEMA)
        self.assertEqual(self.e.get(self.pid)["plan"]["highlights"][0]["youtube"], score())

    def test_unchanged_settings_preserve_moved_reservations(self):
        self.clip(score())
        self.save()
        auto.fill(self.pub)
        original = self.active()[0]
        moved = self.ts + 1800
        self.pub.change(original["id"], "move", moved)
        self.assertEqual(self.save()["withdrawn"], 0)
        auto.fill(self.pub)
        self.assertEqual([(r["id"], r["scheduled"]) for r in self.active()], [(original["id"], moved)])
        self.save(seo=95)
        auto.fill(self.pub)
        self.assertFalse(self.active())

    def test_quota_wait_allows_scored_clips_and_skips_previous_uploads(self):
        published = self.clip()
        uid = self.pub.schedule(published, self.dest, "old", "", 0, "MANUAL")["id"]
        self.pub.command(uid, "published", "https://youtu.be/01234567890")
        self.clip()
        candidate = self.clip(score())
        self.e.configure(blocked=self.ts + 900)
        self.save()
        auto.fill(self.pub)
        with self.e.db() as db:
            items = auto.board(db)["items"]
            self.assertEqual(len(items), 2)
            self.assertEqual(items[-1]["state"], "WAITING_FOR_CODEX")
        self.assertEqual([r["job"] for r in self.active()], [published, candidate])

    def test_changing_rules_during_browser_open_prevents_attach(self):
        from unittest.mock import MagicMock

        from factory.browser import Browser

        self.pub.browser = Browser(self.e.root)
        self.clip(score())
        self.save()
        auto.fill(self.pub)
        row = self.active()[0]
        self.clock.return_value = row["scheduled"]
        proc = MagicMock()
        with (
            patch.object(uploads.subprocess, "Popen", return_value=proc),
            patch.object(uploads.threading, "Thread"),
        ):
            self.pub.tick()
        self.pub.event(row["id"], "CHOOSE", "")
        self.pub.event(row["id"], "READY", "")
        self.save(mode="OFF")
        with self.assertRaises(ValueError):
            self.pub.command(row["id"], "attach")
        self.pub.event(row["id"], "FAILED", "")
        self.assertFalse(self.active())
        self.assertEqual(proc.stdin.write.call_count, 1)

    def test_ai_periods_keep_spacing_cap_and_manual_times(self):
        a = self.clip({**score(97), "period": "NIGHT"})
        b = self.clip({**score(94), "period": "LUNCH"})
        self.clip({**score(92), "period": "MORNING"})
        self.save(ai_times=True)
        auto.fill(self.pub)
        rows = self.active()
        self.assertEqual([r["job"] for r in rows[:2]], [b, a])
        self.assertEqual([r["scheduled"] - self.ts for r in rows], [14400, 46800, 86400])
        self.pub = uploads.Publisher(self.e)
        with self.e.db() as db:
            rule = auto.current(db)
            self.assertTrue(rule["ai_times"])
            self.assertEqual(rule["times"], ["09:00", "18:00"])
        self.save(ai_times=False)
        auto.fill(self.pub)
        self.assertEqual([r["scheduled"] - self.ts for r in self.active()], [3600, 36000, 90000])

    def test_ai_daily_ten_no_repeat_near_manual_booking(self):
        j = self.clip(score(99))
        self.pub.schedule(j, self.dest, "manual", "", self.ts + 36000, "MANUAL")
        for _ in range(12):
            self.clip({**score(90), "period": "EVENING"})
        self.save(times=[f"{hour:02}:00" for hour in range(10)], ai_times=True)
        auto.fill(self.pub)
        auto.fill(self.pub)
        today = [
            r["scheduled"] for r in self.active() if r["scheduled"] < auto.midnight(self.ts) + 86400
        ]
        self.assertTrue(1 < len(today) <= 10)
        self.assertTrue(all(t > self.ts for t in today))
        self.assertTrue(all(b - a >= 5400 for a, b in zip(today, today[1:], strict=False)))
        self.assertEqual(len(self.active()), 13)

    def test_ai_period_assessed_in_same_batch_and_old_scores_reused(self):
        j = self.clip()
        self.clip(score(93))
        self.save(ai_times=True)

        def answer(prompt, model, images, timeout, cancel, record, schema):
            self.assertIn("MORNING", prompt)
            return {"clips": [{"id": j, "review": {**score(95), "period": "NIGHT"}}]}

        with patch.object(codex, "execute", side_effect=answer) as request:
            self.e.tick("ai")
            auto.fill(self.pub)
            self.assertFalse(self.e.tick("ai"))
            request.assert_called_once()
        self.assertEqual([r["scheduled"] - self.ts for r in self.active()], [36000, 46800])

    def test_growth_inline_review_and_gate(self):
        self.save(mode="REVIEW", growth=True)
        self.e.tick("media")
        plan = copy.deepcopy(PLAN)
        for h in plan["highlights"]:
            h.update(
                hook="จริงหรือ?",
                hashtags=["#หนึ่ง", "#สอง", "#สาม"],
                youtube={**score(), "hook_score": 80, "viral_score": 85},
            )
        with patch.object(codex, "execute", return_value=plan) as request:
            self.e.tick("ai")
            request.assert_called_once()
            self.assertIn("first meaningful spoken cue", request.call_args.args[0])
        self.assertEqual(self.e.get(self.pid)["plan"]["highlights"][0]["youtube"]["hook_score"], 80)
        self.clip({**score(99), "hook_score": 30, "viral_score": 95})
        self.save(growth=True)
        auto.fill(self.pub)
        self.assertFalse(self.active())
        with self.e.db() as db:
            self.assertIn("ช่วงเปิด", auto.board(db)["items"][0]["skip"])

    def test_growth_dialogue_matches_across_files_and_daily_limit(self):
        first, second, third, fourth = [self.clip(score(n)) for n in (94, 93, 92, 91)]
        self.save(growth=True)
        with self.e.db() as db:
            speech = "".join(f"คำสำคัญที่{n}" for n in range(70))
            db.execute("UPDATE youtube_dialogue SET speech=? WHERE job=?", (speech, first))
            db.execute(
                "UPDATE youtube_dialogue SET speech=?,source='other' WHERE job=?",
                ("คำเกริ่น" + speech.replace("15", "สิบห้า"), second),
            )
        auto.fill(self.pub)
        self.assertEqual([r["job"] for r in self.active()], [first, third, fourth])
        with self.e.db() as db:
            review = next(r for r in auto.board(db)["items"] if r["job"] == second)
            self.assertIn(f"#{first}", review["skip"])
        self.save(growth=True, destination=self.other, times=["09:00", "10:00", "11:00", "12:00"])
        auto.fill(self.pub)
        self.assertEqual([r["job"] for r in self.active()], [first, third, fourth])
        self.assertGreaterEqual(self.active()[-1]["scheduled"], auto.midnight(self.ts) + 86400)
