"""Read public identifiers from the signed-in account UI, never credentials."""

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from http.client import HTTPException
from pathlib import Path
from urllib.parse import urlsplit

from . import feeds, uploads

PAGES = {
    "youtube": "https://studio.youtube.com/",
    "facebook": "https://www.facebook.com/pages/?category=your_pages",
    "tiktok": "https://www.tiktok.com/tiktokstudio/upload",
}
SWITCHER = "https://www.youtube.com/channel_switcher"
READER = Path(__file__).with_name("accounts.js").read_text(encoding="utf-8").strip().rstrip(";")


def read_active(browser):
    response = browser.rpc(
        "tools/call", {"name": "browser_evaluate", "arguments": {"function": READER, "format": "json"}}
    )
    if response.get("isError"):
        raise ValueError("MCP อ่านหน้าไม่ได้ ลองอีกครั้งหลังหน้าโหลดเสร็จ")
    text = next((i["text"] for i in response["content"] if i["type"] == "text"), "")
    try:
        data = json.JSONDecoder().raw_decode(text.split("### Result", 1)[-1].lstrip())[0]
        if data["status"] in {"LOGIN", "EMPTY", "FOUND", "UNAVAILABLE", "UNSUPPORTED"} and isinstance(
            data["rows"], list
        ):
            data["rows"] = [
                row
                for row in data["rows"][:100]
                if isinstance(row, dict) and all(isinstance(row.get(k), str) for k in ("name", "handle"))
            ]
            return data
    except (KeyError, TypeError, ValueError):
        pass
    raise ValueError("ไม่พบข้อมูลช่องที่ยืนยันได้จาก MCP")


def current(browser):
    match = re.search(r"^- (\d+): \(current\)", browser.action("list")["text"], re.MULTILINE)
    return int(match[1]) if match else None


def read_management_page(browser, url):
    previous = None
    for attempt in range(7):
        time.sleep(0.4 if not attempt else 0.75)
        try:
            result = read_active(browser)
        except ValueError:
            # A redirect may destroy the first page context while it is being read.
            if attempt == 6:
                raise
            continue
        if result["status"] == "FOUND" and result.get("host") != urlsplit(url).hostname:
            raise ValueError("เว็บไซต์ไม่ตรงกับปลายทาง")
        # Facebook renders cards in batches. Give the list time to settle before saving it.
        if result["status"] == "FOUND" and url == PAGES["facebook"] and result["rows"] != previous:
            previous = result["rows"]
            continue
        if result["status"] in ("LOGIN", "FOUND", "UNSUPPORTED"):
            break
    return result


def scan(browser, url):
    original = current(browser)
    browser.action("new")
    tab = current(browser)
    if tab is None or tab == original:
        raise ValueError("เปิดแท็บตรวจบัญชีไม่ได้")
    try:
        browser.action("navigate", url)
        return read_management_page(browser, url)
    finally:
        if current(browser) == tab:
            browser.action("close", index=tab)
        if original is not None and current(browser) != original:
            browser.action("select", index=original)


@lru_cache(maxsize=256)
def youtube_id(handle, window):
    # Resolve a public handle once per time window, without browser credentials.
    return feeds.resolve(feeds.normalize("@" + handle.removeprefix("@")))[0]


def resolve_channel(item):
    if feeds.CHANNEL.fullmatch(item["handle"]):
        return item
    try:
        channel = youtube_id(item["handle"], int(time.time()) // 900)
    except (OSError, HTTPException, ValueError):
        return None
    return {**item, "handle": channel}


def managed_channels(browser, platform):
    if platform == "youtube":
        # The account switcher lists every channel. Studio can display a
        # compatibility warning in headless Chrome, even when signed in.
        try:
            switcher = scan(browser, SWITCHER)
        except (ValueError, OSError):
            switcher = None
        if switcher and switcher["status"] in ("FOUND", "LOGIN"):
            return switcher
    return scan(browser, PAGES[platform])


def discover(browser, engine, platform, login=False):
    if platform not in PAGES:
        raise ValueError("ไม่รองรับแพลตฟอร์มนี้")
    with browser.lock:
        if login:
            browser.ensure_available()
            try:
                browser.show_login(PAGES[platform])
            except (ValueError, OSError) as exc:
                raise ValueError("เปิด Chrome ไม่สำเร็จ ตรวจหน้าต่าง MCP และการเชื่อมต่อ") from exc
            if platform != "facebook":
                return {"status": "OPENED", "ids": []}
        elif not browser.connected:
            browser.connect()
        try:
            if login:
                result = read_management_page(browser, PAGES[platform])
                if result["status"] == "LOGIN":
                    return {"status": "OPENED", "ids": []}
            else:
                result = managed_channels(browser, platform)
        except (OSError, ValueError, TimeoutError) as exc:
            raise ValueError("อ่านหน้าจัดการช่องผ่าน MCP ไม่สำเร็จ ลองเชื่อมต่อใหม่") from exc
    if platform == "facebook" and result["status"] == "UNAVAILABLE":
        raise ValueError("อ่านหน้าจัดการเพจ Facebook ไม่ได้ ตรวจว่าเข้าสู่ระบบใน Chrome แล้ว จากนั้นกดตรวจเพจอีกครั้ง")
    if result["status"] == "UNSUPPORTED":
        raise ValueError("YouTube Studio ไม่รองรับเบราว์เซอร์นี้ กดเชื่อมต่อบัญชีเพื่อเปิด Chrome แล้วตรวจสอบอีกครั้ง")
    rows = result["rows"][:100] if result["status"] == "FOUND" else []
    unresolved = 0
    if rows and platform == "youtube":
        # Only channels returned by the signed-in management UI are eligible.
        # Keep the same UC identity across Studio and the switcher.
        with ThreadPoolExecutor(max_workers=3) as pool:
            resolved = list(pool.map(resolve_channel, rows))
        unresolved = resolved.count(None)
        rows = [r for r in resolved if r is not None]
        if not rows:
            raise ValueError("พบช่องใน YouTube แล้ว แต่ตรวจรหัสช่องไม่ได้ กรุณากดตรวจสอบอีกครั้ง")
    ids = []
    for item in rows:
        try:
            target = uploads.destination(engine, platform, item["name"], item["handle"], mcp=True)
        except ValueError:
            continue
        ids.append(target["id"])
    return {
        "status": "FOUND" if ids else "LOGIN" if result["status"] == "LOGIN" else "EMPTY",
        "ids": list(dict.fromkeys(ids)),
        **({"unresolved": unresolved} if unresolved else {}),
    }
