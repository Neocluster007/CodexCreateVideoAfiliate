"""Offline checks for real queue state and synthetic catalogue choices."""

import copy
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from test_factory import PLAN, SRT

from factory import affiliates as a
from factory import codex, uploads
from factory.engine import Engine


class AffiliateTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.e = e = Engine(Path(tmp.name))
        self.pub = uploads.Publisher(e)
        e.cli = {"ready": True, "models": {"model": ["text"]}}
        e.configure(model="model")
        self.dest = uploads.destination(e, "youtube", "ช่อง", "UC" + "a" * 22, mcp=True)["id"]
        self.pid = e.create("demo", None, "sha", SRT, "BALANCED", "", 3)["id"]
        self.link = a.Link(
            name="กาแฟ", url="https://example.org/item?id=2&affiliate=private", topics="ชงกาแฟ"
        )

    def queue(self, index, mode="AUTO", caption="แคปชัน"):
        h = copy.deepcopy(PLAN["highlights"][index])
        with self.e.db() as db:
            db.execute("UPDATE jobs SET state='COMPLETED' WHERE kind='PREPARE'")
            job = self.e.submit(
                db,
                self.pid,
                "RENDER",
                {"highlight": h, "index": index, "revision": 1},
                state="COMPLETED",
            )
            name = f"out-{job}"
            folder = self.e.root / self.pid / name
            folder.mkdir()
            (folder / "clip.mp4").write_bytes(str(job).encode())
            p = self.e.get(self.pid)
            p["outputs"].append({"path": name, "index": index, "title": "test", "revision": 1})
            self.e.save(db, p)
        self.pub.schedule(job, self.dest, h["title"], caption, int(time.time()) + 900, mode, "GENERAL")
        return job

    def rows(self):
        with self.e.db() as db:
            return [dict(r) for r in db.execute("SELECT * FROM uploads ORDER BY id")]

    def test_validation_and_persistence(self):
        for bad in [
            "file:///etc/test",
            "javascript:alert(1)",
            "https://user:pw@shop.example",
            "https://a.test/t a",
            "https://",
            "https://a.test:bad",
        ]:
            with self.assertRaises(ValueError):
                a.save(self.e, a.Link(name="test", url=bad))
        a.save(self.e, self.link)
        with self.assertRaises(ValueError):
            a.save(self.e, self.link)
        with Engine(self.e.root).db() as db:
            self.assertEqual(a.links(db)[0]["url"], self.link.url)

    def test_pending_batch_and_history(self):
        first, second = self.queue(0), self.queue(1)
        self.queue(2, "MANUAL")
        a.save(self.e, self.link)
        second_link = a.Link(name="เครื่องดื่ม", url="https://example.org/second")
        a.save(self.e, second_link)
        with self.e.db() as db:
            db.execute("UPDATE uploads SET scheduled=1")
        with patch.object(self.pub, "launch") as launch:
            self.pub.tick()
            launch.assert_not_called()

        def choose(prompt, *args):
            self.assertNotIn("affiliate=private", prompt)
            self.assertNotIn("example.org", prompt)
            return {
                "clips": [
                    {"id": j, "pick": {"product": i, "reason": "เข้ากับหัวข้อ"}}
                    for j, i in [(first, 1), (second, 2)]
                ]
            }

        with patch.object(codex, "execute", side_effect=choose) as call:
            while self.e.tick("ai"):
                pass
            self.assertEqual(call.call_count, 1)
        rows = self.rows()
        self.assertTrue(rows[0]["caption"].endswith(self.link.url))
        self.assertTrue(rows[1]["caption"].endswith(second_link.url))
        self.assertEqual(rows[2]["caption"], "แคปชัน")
        with self.e.db() as db:
            db.execute("UPDATE uploads SET state='PUBLISHED' WHERE job=?", (first,))
            a.sync(self.e, db)
        a.save(self.e, a.Link(name=second_link.name, url="https://example.org/changed"), 2)
        self.assertEqual(self.rows()[1]["caption"].count("Affiliate"), 1)
        self.assertTrue(self.rows()[1]["caption"].endswith("/changed"))
        a.remove(self.e, 1)
        a.remove(self.e, 2)
        self.assertEqual(self.rows()[0]["caption"], rows[0]["caption"])
        self.assertEqual(self.rows()[1]["caption"], "แคปชัน")

    def test_inline_matches_reuse_original_call(self):
        a.save(self.e, self.link)
        self.e.tick("media")
        result = copy.deepcopy(PLAN)
        for h in result["highlights"]:
            h["affiliate_pick"] = {"product": 1, "reason": "ตรงกับเนื้อหา"}
        with patch.object(codex, "execute", return_value=result) as call:
            self.e.tick("ai")
            self.assertEqual(call.call_count, 1)
            self.assertNotIn("affiliate=private", call.call_args.args[0])
        self.queue(0, caption="ก" * 5000)
        self.assertTrue(self.rows()[0]["caption"].endswith(self.link.url))
        self.assertLessEqual(len(self.rows()[0]["caption"]), 5000)
        self.assertFalse(self.e.tick("ai"))

    def test_unrecognized_product_never_released(self):
        j = self.queue(0)
        a.save(self.e, self.link)
        with patch.object(
            codex,
            "execute",
            return_value={"clips": [{"id": j, "pick": {"product": 900, "reason": "invalid"}}]},
        ):
            self.e.tick("ai")
        with self.e.db() as db:
            db.execute("UPDATE uploads SET scheduled=1")
            self.assertIsNone(uploads.snapshot(db)["uploads"][0]["affiliate_name"])
        with patch.object(self.pub, "launch") as launch:
            self.pub.tick()
            launch.assert_not_called()
        self.assertEqual(self.rows()[0]["caption"], "แคปชัน")

    def test_shopee_csv_preview_duplicates_malformed_and_repeat(self):
        title = "ทดสอบสินค้า, ชื่อยาว" + "ก" * 90
        offer = "https://s.shopee.co.th/Code1?ref=original"
        raw = (
            "รหัสสินค้า,ชื่อสินค้า,ลิงก์ข้อเสนอ,ชื่อร้านค้า,ลิงก์สินค้า\r\n"
            f'11,"{title}",{offer},ร้าน A,https://shopee.co.th/product/99/11\r\n'
            f'11,"{title}",https://s.shopee.co.th/other,ร้าน A,\r\n'
            "22,รายการที่ใช้ลิงก์เดิม,https://s.shopee.co.th/Code1?ref=other,ร้าน B,\r\n"
            f'44,"{title}",https://s.shopee.co.th/Code2,ร้าน C,\r\n'
            "55,ข้อมูลผิด,javascript:alert(1),ร้าน D,\r\n"
        ).encode("utf-8-sig")
        with patch.object(a, "sync") as sync:
            self.assertEqual(a.import_shopee(self.e, raw, preview=True)["added"], 2)
            sync.assert_not_called()
            result = a.import_shopee(self.e, raw)
            self.assertEqual(
                (result["total"], result["added"], result["duplicates"], result["invalid_rows"]),
                (5, 2, 2, [6]),
            )
            self.assertEqual(a.import_shopee(self.e, raw)["duplicates"], 4)
            sync.assert_called_once()
        with self.e.db() as db:
            first, second = a.links(db)
            self.assertEqual(first["url"], offer)
            self.assertEqual(first["product_name"], title)
            self.assertLessEqual(len(first["name"]), 80)
            self.assertNotEqual(first["shop"], second["shop"])
        a.remove(self.e, first["id"])
        self.assertEqual(a.import_shopee(self.e, raw, active=False)["added"], 1)
        with self.e.db() as db:
            self.assertEqual(a.links(db)[-1]["active"], 0)
        for invalid in (b"bad", b"\xff", b"x" * (a.CSV_LIMIT + 1)):
            with self.assertRaises(ValueError):
                a.import_shopee(self.e, invalid)
