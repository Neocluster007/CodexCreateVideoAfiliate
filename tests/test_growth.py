import json
import sqlite3
import unittest

from factory import analytics, growth, layout


class GrowthTests(unittest.TestCase):
    def test_tags(self):
        self.assertEqual(
            growth.tags(
                ["#DSI", "dsi", "ทนาย", "##กฎหมาย", "ขึ้นฟีด", "#fYp", "a b", "bad!", "#123", "x", "y", "z"]
            ),
            ["#DSI", "#ทนาย", "#กฎหมาย", "#x", "#y"],
        )
        self.assertEqual(
            growth.caption({"caption": "ทดสอบ #ซ้ำ", "hashtags": ["#ใหม่", "ใหม่"]}), "ทดสอบ\n\n#ใหม่"
        )

    def test_overlay_windows_and_escaping(self):
        both = layout.title_track("ชื่อ", 720, 1280, "Garuda", "คำถาม?{\\pos}").split("Dialogue: ")[1:]
        self.assertEqual(len(both), 2)
        self.assertIn("0:00:00.00,0:00:03.00", both[0])
        self.assertNotIn("\\pos", both[0])
        self.assertIn("0:00:03.00,23:59:59.99", both[1])
        self.assertEqual(layout.title_track("", 720, 1280, "Garuda", "เปิด").count("Dialogue:"), 1)

    def test_channel_specific_first_day_feedback(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        growth.migrate(db)
        analytics.migrate(db)
        db.execute("CREATE TABLE uploads(id,job,url,published,destination,platform,state)")
        for i in range(1, 5):
            vid = f"video{i:06d}"
            db.execute(
                "INSERT INTO uploads VALUES(?,?,?,1,?,'youtube','PUBLISHED')",
                (i, i, "https://youtu.be/" + vid, 1 if i < 4 else 2),
            )
            db.execute("INSERT INTO youtube_dialogue VALUES(?,?,?,'')", (i, "pid", str(i)))
            for ts in (100, 90000, 91000):
                db.execute(
                    "INSERT INTO studio_samples VALUES (?,?,?,?)",
                    (i, vid, ts, json.dumps({"views": 35, "engaged": 8, "stayed": i * 10})),
                )
        self.assertFalse(growth.examples(db, 2))
        self.assertEqual([e["opening"] for e in growth.examples(db, 1)], ["1", "3"])
        db.execute("DELETE FROM studio_samples WHERE upload=3 AND observed>80000")
        self.assertFalse(growth.examples(db, 1))
