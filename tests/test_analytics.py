import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from factory import analytics, studio_metrics, uploads
from factory.engine import Engine

VID = "aBc-12d_678"
CHANNEL = "UC" + "x" * 22


class AnalyticsTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.e = Engine(Path(temp.name))
        uploads.Publisher(self.e)
        with self.e.db() as db:
            for i, status, platform in (
                (1, "PUBLISHED", "youtube"),
                (2, "SCHEDULED", "youtube"),
                (3, "PUBLISHED", "facebook"),
            ):
                db.execute(
                    """INSERT INTO uploads(id,job,destination,platform,name,handle,title,caption,state,created,updated,published,url)
                VALUES(?,?,?,?,?,?,?,'private caption',?,10,10,10,?)""",
                    (
                        i,
                        i,
                        i,
                        platform,
                        "ช่อง",
                        CHANNEL,
                        "คลิป",
                        status,
                        "https://youtube.com/shorts/" + VID,
                    ),
                )

    def sample(self, metrics, ts=100):
        with self.e.db() as db:
            db.execute("INSERT INTO studio_samples VALUES(?,?,?,?)", (1, VID, ts, json.dumps(metrics)))

    def test_thai_and_english_metrics_and_unavailable_data(self):
        read = studio_metrics.parse_metrics
        self.assertEqual(
            read("ตั้งแต่เผยแพร่\nยอดดู\n1,003\nฟีด Shorts\n37.5%\nการค้นหาใน YouTube\n4.3%", "reach"),
            {"views": 1003, "feed": 37.5, "search": 4.3},
        )
        self.assertEqual(
            read(
                "Since published\nEngaged views\n1\nAverage view duration\n4:14\n8:10\n9.1%\nStayed to watch\n90.9%\nSwiped away\nLikes\n0",
                "engagement",
            ),
            {"engaged": 1, "avg_seconds": 254, "stayed": 9.1, "swiped": 90.9, "likes": 0},
        )
        self.assertEqual(
            read("ตั้งแต่เผยแพร่\nยอดดูอย่างมีส่วนร่วม\n1\n16.7%\nอยู่ดูต่อไป\n83.3%\nผู้ที่ปัดผ่าน", "engagement"),
            {"engaged": 1, "stayed": 16.7, "swiped": 83.3},
        )
        self.assertEqual(read("7 days\nViews\n32", "reach"), {})
        self.assertEqual(read("Since published\nViews\n—\nViews\n1K", "reach"), {})
        self.assertEqual(
            read("Since published\n100%\nStayed to watch\n70%\nSwiped away", "engagement"), {}
        )

    def test_channel_and_video_scoping(self):
        self.assertEqual(len(analytics.board(self.e)["clips"]), 1)
        with self.assertRaises(ValueError):
            analytics.enqueue(self.e, 1)
        self.sample({"views": 0})
        self.sample({"views": 5, "stayed": 12.0}, 200)
        row = analytics.board(self.e)["clips"][0]
        self.assertEqual((row["prior_views"], row["metrics"]["views"]), (0, 5))
        with self.e.db() as db:
            db.execute("update uploads set url='https://youtu.be/AAAAAAA0000' where id=1")
        self.assertFalse(analytics.board(self.e)["clips"][0]["metrics"])

    def test_studio_wrong_channel_blocked(self):
        b = Mock()
        data = {
            "site": True,
            "channel": ["UC" + "z" * 22],
            "path": f"/video/{VID}/analytics/hub_reach",
            "text": "Since published\nViews\n123",
        }
        b.rpc.return_value = {"content": [{"type": "text", "text": "### Result\n" + json.dumps(data)}]}
        with patch.object(studio_metrics.time, "sleep"), self.assertRaisesRegex(ValueError, "ไม่ตรง"):
            studio_metrics.read_tab(b, CHANNEL, VID, "reach")

    def test_no_implicit_collection_and_no_upload_conflict(self):
        b = Mock(connected=True, visible=True)
        b.lock = threading.RLock()
        collector = analytics.Collector(self.e, b)
        with patch.object(studio_metrics, "read_clip", return_value={"views": 5}) as reader:
            analytics.board(self.e)
            reader.assert_not_called()
            collector.start(1)
            collector.thread.join(3)
            self.assertEqual(collector.status["read"], 1)
            with self.e.db() as db:
                db.execute("UPDATE uploads SET state='SENDING' WHERE id=2")
            collector.start(1)
            collector.thread.join(3)
            self.assertEqual(reader.call_count, 1)
            self.assertIn("อัปโหลด", collector.status["error"])
            b.close.assert_not_called()

    def test_batch_cache_and_stale_flag(self):
        self.sample({"views": 8, "engaged": 2})
        jid = analytics.enqueue(self.e, 1)["job"]
        self.assertEqual(jid, analytics.enqueue(self.e, 1)["job"])
        result = {
            "summary": "ตัวอย่างน้อย",
            "experiment": "ลองเปลี่ยนช่วงเปิด",
            "clips": [{"id": 1, "finding": "พบ", "test": "ลอง", "hook": "ตัวอย่าง"}],
        }
        with patch.object(self.e, "ask", return_value=(result, "key", 123, False)) as ask:
            self.e.tick("ai")
            self.assertEqual(ask.call_count, 1)
            self.assertNotIn("private caption", ask.call_args.args[4])
        review = analytics.board(self.e)["review"]
        self.assertEqual(review["result"], result)
        self.assertFalse(review["stale"])
        self.assertEqual(jid, analytics.enqueue(self.e, 1)["job"])
        self.sample({"views": 9, "engaged": 2}, 500)
        self.assertTrue(analytics.board(self.e)["review"]["stale"])
        self.assertNotEqual(jid, analytics.enqueue(self.e, 1)["job"])

    def test_unrelated_model_response_not_saved(self):
        self.sample({"views": 1})
        analytics.enqueue(self.e, 1)
        wrong = {
            "summary": "หัวข้อ",
            "experiment": "ลอง",
            "clips": [{"id": 45, "finding": "พบ", "test": "ลอง", "hook": "เปิด"}],
        }
        with patch.object(self.e, "ask", return_value=(wrong, "bad", 124, False)):
            self.e.tick("ai")
        report = analytics.board(self.e)["review"]
        self.assertEqual(report["state"], "FAILED")
        self.assertIsNone(report["result"])

    def test_wait_for_late_engagement_cards(self):
        b = Mock()

        def response(text):
            page = {
                "site": True,
                "channel": [CHANNEL],
                "path": f"/video/{VID}/analytics/hub_engagement",
                "text": "Since published\n" + text,
            }
            return {"content": [{"type": "text", "text": "### Result\n" + json.dumps(page)}]}

        early = response("Engaged views\n1")
        late = response("Average view duration\n0:12\n11.1%\nStayed to watch\n88.9%\nSwiped away")
        b.rpc.side_effect = [early] * 4 + [late]
        with patch.object(studio_metrics.time, "sleep"):
            self.assertEqual(
                studio_metrics.read_tab(b, CHANNEL, VID, "engagement"),
                {"engaged": 1, "avg_seconds": 12, "stayed": 11.1, "swiped": 88.9},
            )
