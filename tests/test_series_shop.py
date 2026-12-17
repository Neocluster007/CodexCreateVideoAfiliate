import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from factory import series, series_brand
from factory.engine import Engine
from factory.series_shop import Shop


class SeriesShopTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.engine = Engine(Path(tmp.name))
        self.engine.cli = {"ready": True, "models": {series.MODEL: {}}}
        self.sid = series.create(self.engine, series.Project(name="ร้านกาแฟ"))["id"]
        self.shop = Shop(
            product="กาแฟ", kind="drink", price=50, cost=22, units=80, days=25, overhead=18000
        )

    def png(self, colour):
        b = io.BytesIO()
        Image.new("RGBA", (200, 100), colour).save(b, format="PNG")
        return b.getvalue()

    def test_invalid_and_transparent_png(self):
        for raw in (
            b"this is not a PNG",
            self.png((0, 0, 0, 0)),
            self.png("red")[:30],
            b"0" * (series_brand.LIMIT + 1),
        ):
            with self.assertRaises(ValueError):
                series_brand.normalize(raw)
        with self.assertRaises(ValueError):
            series_brand.save(self.engine, series_brand.Placement())
        with self.assertRaises(ValueError):
            series_brand.Placement(corner="anything")

    def test_logo_snapshot_and_draft(self):
        first = series_brand.save(
            self.engine, series_brand.Placement(corner="br", opacity=50), self.png((255, 0, 0, 128))
        )
        batch = series.Batch(shop=self.shop, draft=True)
        series.queue(self.engine, self.sid, batch)
        series_brand.save(self.engine, series_brand.Placement(), self.png("blue"))
        shot = {
            "place": "sky",
            "light": "day",
            "action": "wave",
            "mood": "happy",
            "prop": "none",
            "camera": "medium",
            "line": "ขายกาแฟ",
        }
        reply = {
            "episodes": [{"title": "ทดสอบ", "summary": "สรุป", "memory": "ร้าน", "scenes": [shot] * 15}]
        }
        with patch("factory.codex.execute", return_value=reply) as call:
            self.engine.tick("ai")
            self.assertIn("38000", call.call_args.args[0])
            self.assertNotIn(first["key"], call.call_args.args[0])
        with self.engine.db() as db:
            saved = json.loads(db.execute("SELECT settings FROM story_requests").fetchone()[0])
            self.assertEqual(saved["watermark"], first)
            self.assertEqual(series.settings(db, self.sid), {"name": "ร้านกาแฟ", "aspect": "9:16"})
        info = series.board(self.engine, self.sid)["episodes"][0]
        self.assertEqual(
            (info["state"], info["shop"], info["branded"], info["seconds"]), ("DRAFT", True, True, 60)
        )
        self.assertEqual(series.read_script(self.engine, self.sid, 1, "th")["cards"][12][2], 38000)
        series_brand.layer(self.engine, first, self.engine.root, 720, 1280)
        with Image.open(self.engine.root / "watermark.png") as layer:
            self.assertEqual(layer.getpixel((650, 1200)), (255, 0, 0, 64))
            self.assertEqual(layer.getpixel((50, 100))[3], 0)
        series.queue(self.engine, self.sid, series.Batch(shop=self.shop, watermark=False))
        with self.engine.db() as db:
            self.assertNotIn(
                "watermark",
                json.loads(
                    db.execute("SELECT settings FROM story_requests ORDER BY job DESC").fetchone()[0]
                ),
            )

    def test_accounting_and_restrictions(self):
        cards = self.shop.beats()
        self.assertEqual(len(cards), 15)
        self.assertEqual(
            [cards[i][2] for i in (0, 3, 7, 9, 11, 12, 13, 14)],
            [100000, 28, 2000, 44000, 62000, 38000, 1520, 38000],
        )
        self.assertEqual(self.shop.model_copy(update={"cost": 55}).beats()[-1][2], -28000)
        with self.assertRaises(ValueError):
            Shop(**{**self.shop.model_dump(), "units": -1})
        with self.assertRaises(ValueError):
            series.queue(self.engine, self.sid, series.Batch(shop=self.shop, topic="ข้าม"))
        sid = series.create(self.engine, series.Project(name="แนวนอน", aspect="16:9"))["id"]
        with self.assertRaises(ValueError):
            series.queue(self.engine, sid, series.Batch(shop=self.shop))
