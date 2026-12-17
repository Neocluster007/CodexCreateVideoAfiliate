"""Public YouTube metadata, scheduling and error states. No network access."""

import json
import sqlite3
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

from factory import feeds
from factory.engine import Engine

HANDLE = "@honekrasaeofficial"
URL = "https://www.youtube.com/" + HANDLE
CHANNEL = "UCXm0bpjlfB0AF-ZdPhT0K1A"
PAGE = f"""<head></head><body><link rel="canonical" href="https://www.youtube.com/channel/{CHANNEL}">
<meta property="og:title" content="ช่องทดสอบ"></body>""".encode()
XML = f"""<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
<yt:channelId>{CHANNEL[2:]}</yt:channelId><title>ช่องทดสอบ</title>
<entry><yt:videoId>1234567890a</yt:videoId><title>ทดสอบ</title>
<published>2026-12-15T01:00:00+00:00</published></entry></feed>""".encode()


def uploads(ids=("1234567890a",), owner=CHANNEL):
    rows = [
        {
            "lockupViewModel": {
                "contentId": vid,
                "contentType": "LOCKUP_CONTENT_TYPE_VIDEO",
                "metadata": {"lockupMetadataViewModel": {"title": {"content": "ทดสอบ"}}},
            }
        }
        for vid in ids
    ]
    sections = [{"itemSectionRenderer": {"contents": rows}}]
    tab = {"tabRenderer": {"content": {"sectionListRenderer": {"contents": sections}}}}
    payload = {
        "header": {
            "playlistHeaderRenderer": {
                "playlistId": "UU" + CHANNEL[2:],
                "ownerEndpoint": {"browseEndpoint": {"browseId": owner}},
            }
        },
        "contents": {"twoColumnBrowseResultsRenderer": {"tabs": [tab]}},
        "recommendations": {"videoId": "abcdefghijk"},
    }
    return ("<script>var ytInitialData = " + json.dumps(payload) + ";</script>").encode()


class FeedTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.engine = Engine(Path(folder.name))

    def test_normalize(self):
        for value in [
            URL,
            URL + "/videos?si=abc",
            HANDLE.upper(),
            "m.youtube.com/%40honekrasaeofficial/",
        ]:
            self.assertEqual(feeds.normalize(value), HANDLE)
        self.assertEqual(feeds.normalize("https://youtube.com/channel/" + CHANNEL + "/streams"), CHANNEL)
        self.assertEqual(feeds.normalize("@ช่องตัวอย่าง"), "@ช่องตัวอย่าง")
        for value in [
            "https://www.youtube.com.example.org/@abc",
            "https://youtube.com/watch?v=123",
            "https://youtube.com/@abc%2F..",
            "@abc?foo",
            "file:///tmp/x",
            "UC123",
            "https://youtube.com@host/@abc",
        ]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                feeds.normalize(value)

    def test_resolve_once_and_dedupe(self):
        feeds.manage(self.engine, "add", URL)
        with (
            patch.object(feeds, "download", side_effect=[PAGE, XML, XML]) as request,
            patch.object(feeds, "now", return_value=5000),
        ):
            feeds.poll(self.engine, HANDLE)
            item = self.engine.dashboard()["feeds"][0]
            self.assertEqual(
                (item["channel"], item["stage"], item["entries"], item["added"]), (CHANNEL, "ok", 1, 1)
            )
            self.assertEqual(item["next_check"], 5900)
            self.assertTrue(feeds.manage(self.engine, "add", HANDLE)["duplicate"])
            self.assertTrue(feeds.manage(self.engine, "add", CHANNEL)["duplicate"])
            feeds.manage(self.engine, "check", CHANNEL)
            self.assertEqual(self.engine.dashboard()["feeds"][0]["next_check"], 0)
            feeds.poll(self.engine, CHANNEL)
            self.assertEqual(request.call_count, 3)
            self.assertEqual(request.call_args.args[0], "/feeds/videos.xml?channel_id=" + CHANNEL)
        snapshot = Engine(self.engine.root).dashboard()
        self.assertEqual(len(snapshot["inbox"]), 1)
        self.assertIsNotNone(snapshot["inbox"][0]["published"])
        self.assertEqual(snapshot["feeds"][0]["added"], 0)
        self.assertEqual(snapshot["feeds"][0]["next_check"], 5900)

    def test_resolution_failure_retries_and_merges_with_existing_id(self):
        feeds.manage(self.engine, "add", CHANNEL)
        feeds.manage(self.engine, "add", HANDLE)
        with patch.object(feeds, "download", side_effect=[b"<html></html>", PAGE, XML]):
            feeds.poll(self.engine, HANDLE)
            failed = self.engine.dashboard()["feeds"][0]
            self.assertEqual(failed["stage"], "resolve")
            self.assertTrue(failed["error"])
            self.assertEqual(failed["next_check"] - failed["last"], 900)
            feeds.poll(self.engine, HANDLE)
        self.assertEqual(len(self.engine.dashboard()["feeds"]), 1)
        feeds.manage(self.engine, "remove", HANDLE)
        self.assertFalse(self.engine.dashboard()["inbox"])

    def test_bad_http_or_xml_never_looks_like_an_empty_valid_feed(self):
        feeds.manage(self.engine, "add", CHANNEL)
        failure = HTTPError("https://www.youtube.com/", 429, "rate limited", {}, None)
        with patch.object(
            feeds,
            "download",
            side_effect=[
                XML,
                failure,
                b"<html/>",
                b"<feed>",
                XML.replace(CHANNEL[2:].encode(), b"another"),
            ],
        ):
            feeds.poll(self.engine, CHANNEL)
            for stage, http in [("fetch", 429), ("parse", 200), ("parse", 200), ("parse", 200)]:
                feeds.poll(self.engine, CHANNEL)
                snapshot = self.engine.dashboard()
                row = snapshot["feeds"][0]
                self.assertEqual((row["stage"], row["http"]), (stage, http))
                self.assertTrue(row["error"])
                self.assertIsNone(row["entries"])
                self.assertTrue(row["success"])
                self.assertEqual(len(snapshot["inbox"]), 1)

    def test_503_uses_uploads_and_rss_recovers_without_duplicates(self):
        feeds.manage(self.engine, "add", CHANNEL)
        failure = HTTPError(feeds.YOUTUBE, 503, "unavailable", {}, None)
        with patch.object(feeds, "download", side_effect=[failure, uploads(), XML]) as request:
            feeds.poll(self.engine, CHANNEL)
            self.assertEqual(request.call_args.args[0], "/playlist?list=UU" + CHANNEL[2:])
            snapshot = self.engine.dashboard()
            row = snapshot["feeds"][0]
            self.assertEqual(
                (row["stage"], row["http"], row["added"], row["error"]), ("uploads", 503, 1, "")
            )
            self.assertEqual(row["success"], row["last"])
            self.assertIsNone(snapshot["inbox"][0]["published"])
            self.engine.metadata_wake.clear()
            feeds.poll(self.engine, CHANNEL)
            snapshot = self.engine.dashboard()
            row = snapshot["feeds"][0]
            self.assertEqual((row["stage"], row["http"], row["added"]), ("ok", 200, 0))
            self.assertEqual(len(snapshot["inbox"]), 1)
            self.assertIsNotNone(snapshot["inbox"][0]["published"])
            self.assertFalse(self.engine.metadata_wake.is_set())

    def test_uploads_only_verified_recent_videos(self):
        ids = [f"{n:011}" for n in range(20)]
        rows = feeds.read_uploads(uploads([ids[0]] + ids), CHANNEL)
        self.assertEqual([r[0] for r in rows], ids[:15])
        for bad in [
            uploads(owner="UC" + "z" * 22),
            uploads().replace(b"UU", b"XX"),
            uploads([]),
            uploads(["bad"]),
            b"var ytInitialData = {}",
        ]:
            with self.assertRaises(ValueError):
                feeds.read_uploads(bad, CHANNEL)

    def test_outage_preserves_history_and_access_denials_do_not_use_backup(self):
        feeds.manage(self.engine, "add", CHANNEL)

        def failure(code):
            return HTTPError(feeds.YOUTUBE, code, "unavailable", {}, None)

        with patch.object(
            feeds,
            "download",
            side_effect=[
                XML,
                failure(503),
                b"<html/>",
                failure(502),
                failure(503),
                failure(403),
                failure(404),
            ],
        ) as request:
            feeds.poll(self.engine, CHANNEL)
            previous = self.engine.dashboard()["feeds"][0]["success"]
            for code in [503, 502, 403, 404]:
                feeds.poll(self.engine, CHANNEL)
                snapshot = self.engine.dashboard()
                row = snapshot["feeds"][0]
                self.assertEqual((row["stage"], row["http"], row["success"]), ("fetch", code, previous))
                self.assertTrue(row["error"])
                self.assertEqual(len(snapshot["inbox"]), 1)
            self.assertEqual(request.call_count, 7)

    def test_empty_feed_is_readable(self):
        empty = XML.split(b"<entry>")[0] + b"</feed>"
        with patch.object(feeds, "download", return_value=empty):
            feeds.manage(self.engine, "add", CHANNEL)
            feeds.poll(self.engine, CHANNEL)
        row = self.engine.dashboard()["feeds"][0]
        self.assertEqual((row["stage"], row["entries"], row["error"]), ("ok", 0, ""))

    def test_removal_during_poll(self):
        def remove(*_):
            feeds.manage(self.engine, "remove", CHANNEL)
            feeds.manage(self.engine, "add", CHANNEL)
            return XML

        feeds.manage(self.engine, "add", CHANNEL)
        with patch.object(feeds, "download", side_effect=remove):
            feeds.poll(self.engine, CHANNEL)
        self.assertFalse(self.engine.dashboard()["inbox"])
        self.assertEqual(self.engine.dashboard()["feeds"][0]["last"], 0)

    def test_background_monitor_wakes_on_request(self):
        done = threading.Event()
        real_poll = feeds.poll

        def run(*args):
            real_poll(*args)
            done.set()

        with (
            patch.object(feeds, "download", return_value=XML) as request,
            patch.object(feeds, "poll", side_effect=run),
        ):
            thread = threading.Thread(target=feeds.monitor, args=(self.engine,), daemon=True)
            thread.start()
            try:
                for op in ("add", "check"):
                    done.clear()
                    feeds.manage(self.engine, op, CHANNEL)
                    self.assertTrue(done.wait(3))
                self.assertEqual(request.call_count, 2)
            finally:
                self.engine.close()
                thread.join(2)
            self.assertFalse(thread.is_alive())

    def test_existing_data_migration(self):
        with sqlite3.connect(":memory:") as db:
            db.executescript(
                "CREATE TABLE feeds(channel TEXT PRIMARY KEY,last INTEGER,error TEXT);"
                "CREATE TABLE inbox(id TEXT PRIMARY KEY,channel TEXT,title TEXT,ts INTEGER);"
            )
            db.execute("INSERT INTO feeds VALUES(?,12,'')", (CHANNEL,))
            feeds.migrate(db)
            feeds.migrate(db)
            self.assertEqual(
                db.execute("SELECT channel,last,next_check FROM feeds").fetchone(), (CHANNEL, 12, 0)
            )
