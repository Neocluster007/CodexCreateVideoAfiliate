"""Only sample account data and temporary profiles are used here."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from factory import accounts, uploads
from factory.browser import Browser
from factory.engine import Engine


class AccountsTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.engine = Engine(Path(tmp.name))
        self.browser = Browser(self.engine.root)
        self.browser.connect = MagicMock()
        uploads.Publisher(self.engine, self.browser)

    def saved(self):
        with self.engine.db() as db:
            return uploads.snapshot(db)["destinations"]

    def test_switcher_uses_existing_studio_identity_and_distinct_same_name(self):
        channel = "UC" + "a" * 22
        other = "UC" + "b" * 22
        uploads.destination(self.engine, "youtube", "ชื่อเดิม", channel, mcp=True)
        switcher = {
            "status": "FOUND",
            "rows": [
                {"name": "ข่าว", "handle": "daily"},
                {"name": "ข่าว", "handle": "evening"},
                {"name": "ไม่ทราบรหัส", "handle": "bad"},
            ],
        }

        def lookup(handle, window):
            if handle == "bad":
                raise ValueError("unavailable")
            return channel if handle == "daily" else other

        with (
            patch.object(accounts, "scan", return_value=switcher) as scan,
            patch.object(accounts, "youtube_id", side_effect=lookup),
        ):
            result = accounts.discover(self.browser, self.engine, "youtube")
            scan.assert_called_once_with(self.browser, accounts.SWITCHER)
        self.assertEqual(result, {"status": "FOUND", "ids": [1, 2], "unresolved": 1})
        self.assertEqual([d["handle"] for d in self.saved()], [channel, other])
        self.assertEqual([d["name"] for d in self.saved()], ["ข่าว", "ข่าว"])

    def test_fallback_to_studio_when_switcher_has_no_rows(self):
        studio = {"status": "FOUND", "rows": [{"name": "ข่าว", "handle": "UC" + "x" * 22}]}
        with patch.object(accounts, "scan", side_effect=[{"status": "EMPTY", "rows": []}, studio]):
            self.assertEqual(accounts.discover(self.browser, self.engine, "youtube")["ids"], [1])
        self.assertTrue(self.saved()[0]["mcp"])

    def test_channel_id_lookup_caches_only_success(self):
        accounts.youtube_id.cache_clear()
        self.addCleanup(accounts.youtube_id.cache_clear)
        with patch.object(
            accounts.feeds, "resolve", side_effect=[OSError(), ("UC" + "x" * 22, "ข่าว")]
        ) as resolve:
            item = {"name": "ข่าว", "handle": "news"}
            self.assertIsNone(accounts.resolve_channel(item))
            self.assertEqual(accounts.resolve_channel(item)["handle"], "UC" + "x" * 22)
            self.assertEqual(accounts.resolve_channel(item)["handle"], "UC" + "x" * 22)
            self.assertEqual(resolve.call_count, 2)

    def test_hidden_channel_stays_hidden_after_rescan(self):
        saved = uploads.destination(self.engine, "facebook", "หน้าเดิม", "123", mcp=True)
        with self.engine.db() as db:
            db.execute("UPDATE destinations SET active=0 WHERE id=?", (saved["id"],))
        result = {"status": "FOUND", "rows": [{"name": "หน้าใหม่", "handle": "123"}]}
        with patch.object(accounts, "scan", return_value=result):
            ids = accounts.discover(self.browser, self.engine, "facebook")["ids"]
        self.assertEqual(ids, [saved["id"]])
        self.assertEqual(self.saved(), [])

    def test_login_or_invalid_identity_never_creates_channels(self):
        with patch.object(accounts, "scan", return_value={"status": "LOGIN", "rows": []}):
            self.assertEqual(
                accounts.discover(self.browser, self.engine, "youtube"), {"status": "LOGIN", "ids": []}
            )
        with patch.object(
            accounts,
            "scan",
            return_value={
                "status": "FOUND",
                "rows": [{"name": "demo", "handle": "https://example.com"}],
            },
        ):
            self.assertEqual(accounts.discover(self.browser, self.engine, "facebook")["status"], "EMPTY")
        self.assertEqual(self.saved(), [])
        with patch.object(self.browser, "show_login") as show:
            accounts.discover(self.browser, self.engine, "tiktok", login=True)
            show.assert_called_once_with(accounts.PAGES["tiktok"])
            with self.assertRaises(ValueError):
                accounts.discover(self.browser, self.engine, "https://example.com/", login=True)

    def test_mcp_result_and_restore_tab_on_error(self):
        data = {"status": "FOUND", "host": "www.facebook.com", "rows": [{"name": "เพจ", "handle": "12"}]}
        self.browser.rpc = MagicMock(
            return_value={
                "content": [{"type": "text", "text": "### Result\n" + json.dumps(data) + "\n### Page"}]
            }
        )
        self.assertEqual(accounts.read_active(self.browser), data)
        self.assertEqual(self.browser.rpc.call_args.args[1]["arguments"]["function"], accounts.READER)
        self.browser.action = MagicMock()
        with (
            patch.object(accounts, "current", side_effect=[2, 4, 4, 3]),
            patch.object(accounts.time, "sleep"),
            self.assertRaisesRegex(ValueError, "ปลายทาง"),
        ):
            accounts.scan(self.browser, accounts.PAGES["tiktok"])
        self.browser.action.assert_any_call("close", index=4)
        self.browser.action.assert_called_with("select", index=2)

    @patch.object(accounts.time, "sleep")
    def test_facebook_connect_reads_open_tab_and_waits_for_page_cards(self, _sleep):
        first = {
            "status": "FOUND",
            "host": "www.facebook.com",
            "rows": [{"name": "ข่าว", "handle": "11"}],
        }
        full = {**first, "rows": [*first["rows"], {"name": "ช่าง", "handle": "22"}]}
        with (
            patch.object(self.browser, "show_login") as show,
            patch.object(accounts, "read_active", side_effect=[first, full, full]) as read,
            patch.object(accounts, "scan") as scan,
        ):
            result = accounts.discover(self.browser, self.engine, "facebook", login=True)
            show.assert_called_once_with(accounts.PAGES["facebook"])
            scan.assert_not_called()
            self.assertEqual(read.call_count, 3)
        self.assertEqual(result, {"status": "FOUND", "ids": [1, 2]})
        self.assertEqual([d["handle"] for d in self.saved()], ["11", "22"])

    @patch.object(accounts.time, "sleep")
    def test_facebook_login_and_unrecognized_management_page(self, _sleep):
        with (
            patch.object(self.browser, "show_login"),
            patch.object(accounts, "read_active", return_value={"status": "LOGIN", "rows": []}),
        ):
            self.assertEqual(
                accounts.discover(self.browser, self.engine, "facebook", login=True),
                {"status": "OPENED", "ids": []},
            )
        with (
            patch.object(accounts, "scan", return_value={"status": "UNAVAILABLE", "rows": []}),
            self.assertRaisesRegex(ValueError, "จัดการเพจ"),
        ):
            accounts.discover(self.browser, self.engine, "facebook")
        self.assertEqual(self.saved(), [])

    def test_exclusive_profile(self):
        proc = MagicMock()
        proc.poll.return_value = None
        self.assertEqual(self.browser.lend_profile(proc), self.engine.root / "browser" / "profile")
        with self.assertRaises(ValueError):
            self.browser.lend_profile(MagicMock())
        proc.poll.return_value = 0
        self.browser.ensure_available()
        self.assertIsNone(self.browser.borrower)
