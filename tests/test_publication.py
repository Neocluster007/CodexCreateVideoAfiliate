import json
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from factory import feeds, publication, uploads
from factory.engine import Engine

CHANNEL = "UC" + "x" * 22
VID = "a_BcD-12345"
LINK = "https://www.youtube.com/shorts/" + VID
TITLE = "ทดสอบการเผยแพร่"


def player(stamp, *, private=False, unlisted=False, channel=CHANNEL, title=TITLE, vid=VID, status="OK"):
    payload = {
        "videoDetails": {"channelId": channel, "title": title, "videoId": vid, "isPrivate": private},
        "playabilityStatus": {"status": status},
        "microformat": {
            "playerMicroformatRenderer": {
                "publishDate": datetime.fromtimestamp(stamp, timezone.utc).isoformat(),
                "isUnlisted": unlisted,
            }
        },
    }
    return ("var ytInitialPlayerResponse = " + json.dumps(payload) + ";").encode()


def playlist(vids, owner=CHANNEL):
    grid = [
        {
            "richItemRenderer": {
                "content": {
                    "shortsLockupViewModel": {
                        "overlayMetadata": {"primaryText": {"content": TITLE}},
                        "onTap": {
                            "innertubeCommand": {
                                "commandMetadata": {"webCommandMetadata": {"url": "/shorts/" + v}}
                            }
                        },
                    }
                }
            }
        }
        for v in vids
    ]
    section = {"itemSectionRenderer": {"contents": [{"richGridRenderer": {"contents": grid}}]}}
    tab = {"tabRenderer": {"content": {"sectionListRenderer": {"contents": [section]}}}}
    return (
        "var ytInitialData = "
        + json.dumps(
            {
                "header": {
                    "playlistHeaderRenderer": {
                        "playlistId": "UU" + CHANNEL[2:],
                        "ownerEndpoint": {"browseEndpoint": {"browseId": owner}},
                    }
                },
                "contents": {"twoColumnBrowseResultsRenderer": {"tabs": [tab]}},
            }
        )
    ).encode()


class PublicResultTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.e = Engine(Path(folder.name))
        self.pub = uploads.Publisher(self.e)
        self.verify = publication.Verifier(self.e)
        self.now = int(time.time())
        with self.e.db() as db:
            db.execute(
                """INSERT INTO uploads(id,job,destination,platform,name,handle,title,caption,state,created,updated,mode)
                VALUES(1,93,1,'youtube','ทดสอบ',?,?,'','ATTACHED',?,?,'AUTO')""",
                (CHANNEL, TITLE, self.now, self.now),
            )

    def row(self):
        with self.e.db() as db:
            return dict(db.execute("SELECT * FROM uploads WHERE id=1").fetchone())

    def test_timeout_persists_id_and_restores_on_restart(self):
        self.pub.event(1, "PUBLISHING", "sent", LINK)
        self.assertEqual(self.row()["youtube_url"], LINK)
        self.assertEqual(self.row()["url"], "")
        uploads.Publisher(self.e)
        self.assertEqual(self.row()["state"], "CHECK")
        with patch.object(feeds, "download", return_value=player(self.now)) as fetch:
            self.assertEqual(self.verify.check(automatic=True)["confirmed"], 1)
            self.assertEqual(self.verify.check()["checked"], 0)
            fetch.assert_called_once_with("/watch?v=" + VID, 6_000_000)
        r = self.row()
        self.assertEqual((r["state"], r["url"], r["published"]), ("PUBLISHED", LINK, self.now))
        with self.e.db() as db:
            self.assertEqual(
                db.execute("select count(*) from upload_events where state='PUBLISHED'").fetchone()[0], 1
            )

    def test_repair_legacy_shorts(self):
        self.pub.event(1, "PUBLISHING", "sent")
        self.pub.event(1, "CHECK", "timeout")
        self.assertEqual(feeds.read_uploads(playlist([VID]), CHANNEL), [(VID, TITLE, None)])
        with patch.object(feeds, "download", side_effect=[playlist([VID]), OSError(), player(self.now)]):
            self.assertEqual(self.verify.check(1)["confirmed"], 1)
        self.assertEqual(self.row()["url"], LINK)

    def test_reject_uncertain_and_private_results(self):
        self.pub.event(1, "PUBLISHING", "sent")
        self.pub.event(1, "CHECK", "timeout")
        for data in (playlist([VID, "B" * 11]), playlist([VID], "UC" + "z" * 22)):
            with patch.object(feeds, "download", return_value=data):
                self.assertEqual(self.verify.check()["confirmed"], 0)
        for kwargs in (
            {"private": True},
            {"unlisted": True},
            {"vid": "P" * 11},
            {"status": "LOGIN_REQUIRED"},
            {"channel": "UC" + "y" * 22},
            {"title": "คลิปอื่น"},
            {},
        ):
            page = player(self.now if kwargs else self.now - 86400, **kwargs)
            with patch.object(feeds, "download", side_effect=[playlist([VID]), page, page]):
                self.assertEqual(self.verify.check()["confirmed"], 0)
        self.assertEqual(self.row()["state"], "CHECK")
        self.assertEqual(self.row()["url"], "")

    def test_no_check_before_publish_and_failure_backoff(self):
        self.pub.event(1, "CHECK", "failed before publish")
        with patch.object(feeds, "download") as fetch:
            self.assertEqual(self.verify.check()["checked"], 0)
            fetch.assert_not_called()
        with self.e.db() as db:
            db.execute("UPDATE uploads SET state='PUBLISHING'")
        self.pub.event(1, "CHECK", "timeout")
        with patch.object(feeds, "download", side_effect=OSError()) as fetch:
            self.assertEqual(self.verify.check(automatic=True)["checked"], 1)
            self.assertEqual(self.verify.check(automatic=True)["checked"], 0)
            self.assertEqual(fetch.call_count, 1)
        self.assertGreater(self.row()["youtube_due"], self.now)

    def test_mismatched_confirmation_and_concurrent_manual_update(self):
        self.pub.event(1, "PUBLISHING", "sent", LINK)
        self.pub.event(1, "PUBLISHED", "wrong", "https://youtu.be/BBBBBBBBBBB")
        self.assertEqual(self.row()["state"], "CHECK")

        def update(*args):
            self.pub.command(1, "published", "https://youtu.be/CCCCCCCCCCC")
            return player(self.now)

        with patch.object(feeds, "download", side_effect=update):
            self.assertEqual(self.verify.check()["confirmed"], 0)
        self.assertEqual(self.row()["url"], "https://youtu.be/CCCCCCCCCCC")
