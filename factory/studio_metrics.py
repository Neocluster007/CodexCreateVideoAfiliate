"""Read visible, lifetime video metrics from the user's YouTube Studio via Playwright MCP."""

import json
import re
import time
from contextlib import suppress

from . import accounts, feeds

# The page cannot choose the next navigation or send HTML/scripts to the model.
READER = """() => {
  if(location.origin !== "https://studio.youtube.com") return {site:false};
  const main=document.querySelector("ytcp-app main,ytcp-analytics,ytcp-analytics-section,ytcp-video-analytics");
  const channel=[...document.querySelectorAll('ytcp-navigation-drawer a[href*="/channel/"]')]
    .map(a=>a.pathname.split('/')[2]).filter(Boolean);
  const text=(main || document.body).innerText;
  return {site:true,path:location.pathname,channel,
    unsupported:/ข้ามไปยัง YOUTUBE STUDIO|Skip to YouTube Studio/i.test(text),
    text:channel.length ? text.slice(0,6500) : ""};
}"""


def numeric(value, kind):
    value = value.strip().replace("−", "-")
    if kind == "time":
        if not re.fullmatch(r"(?:\d{1,3}:)?\d{1,3}:[0-5]\d", value):
            return None
        return sum(int(v) * 60**i for i, v in enumerate(reversed(value.split(":"))))
    if kind == "percent":
        if not re.fullmatch(r"\d+(?:\.\d+)?%", value):
            return None
        n = float(value[:-1])
        return n if n <= 100 else None
    if re.fullmatch(r"\d+|\d{1,3}(?:,\d{3})+", value):
        return int(value.replace(",", ""))
    return None


def parse_metrics(text, tab):
    lines = [
        s.strip().casefold()
        for s in re.sub(r"[\u200b-\u200f\u2066-\u2069]", "", text).splitlines()
        if s.strip()
    ]
    if not any(
        v in ("ตั้งแต่เผยแพร่", "since published", "since publication", "since uploaded") for v in lines
    ):
        return {}
    result = {}

    def read(key, labels, kind="count"):
        for i, v in enumerate(lines):
            if v not in labels:
                continue
            if i + 1 < len(lines):
                value = numeric(lines[i + 1], kind)
                if value is not None:
                    result[key] = value
                    return

    if tab == "reach":
        read("views", ("ยอดดู", "จำนวนการดู", "views"))
        read("feed", ("ฟีด shorts", "shorts feed"), "percent")
        read("search", ("การค้นหาใน youtube", "youtube search"), "percent")
        read("channel_page", ("หน้าช่อง", "channel pages"), "percent")
        read("impressions", ("การแสดงผล", "impressions"))
        read("ctr", ("อัตราการคลิกผ่านของการแสดงผล", "impressions click-through rate"), "percent")
    elif tab == "engagement":
        read("engaged", ("ยอดดูอย่างมีส่วนร่วม", "engaged views"))
        read("avg_seconds", ("ระยะเวลาการดูเฉลี่ย", "average view duration"), "time")
        read("likes", ("การกดชอบ", "likes"))
        read("shares", ("การแชร์", "shares"))
        # Do not mistake chart numbers for the stayed/swiped pair.
        for i, v in enumerate(lines):
            if v not in ("อยู่ดูต่อไป", "เลือกดู", "stayed to watch", "chose to view"):
                continue
            for a, b, label in ((i - 1, i + 1, i + 2), (i + 1, i + 3, i + 2)):
                if (
                    min(a, b) >= 0
                    and max(a, b, label) < len(lines)
                    and lines[label] in ("ผู้ที่ปัดผ่าน", "ปัดผ่าน", "swiped away")
                ):
                    stay, swipe = numeric(lines[a], "percent"), numeric(lines[b], "percent")
                    if stay is not None and swipe is not None and abs(stay + swipe - 100) <= 0.11:
                        result.update(stayed=stay, swiped=swipe)
                        break
    return result


def read_tab(browser, channel, vid, tab):
    if (
        not feeds.CHANNEL.fullmatch(channel)
        or not feeds.VIDEO.fullmatch(vid)
        or tab not in ("reach", "engagement")
    ):
        raise ValueError("รหัสช่องหรือคลิปไม่ถูกต้อง")
    path = f"/video/{vid}/analytics/hub_{tab}"
    browser.action("navigate", "https://studio.youtube.com" + path)
    data = {}
    for i in range(13):
        time.sleep(0.5 if i == 0 else 0.8)
        reply = browser.rpc(
            "tools/call",
            {"name": "browser_evaluate", "arguments": {"function": READER, "format": "json"}},
        )
        if reply.get("isError"):
            continue
        text = next((c["text"] for c in reply["content"] if c["type"] == "text"), "")
        try:
            page = json.JSONDecoder().raw_decode(text.split("### Result", 1)[-1].strip())[0]
        except ValueError:
            continue
        if not isinstance(page, dict) or not page.get("site"):
            raise ValueError("กรุณาเข้าสู่ระบบ YouTube Studio ในบัญชีปลายทาง")
        if page.get("unsupported"):
            raise ValueError("โปรดปิด MCP แบบไม่มีหน้าต่าง แล้วดึงข้อมูลอีกครั้ง")
        if page.get("path") != path or not page["channel"]:
            continue
        if set(page["channel"]) != {channel}:
            raise ValueError("ช่องใน Studio ไม่ตรงกับที่เลือก โปรดตรวจบัญชีปลายทาง")
        data.update(parse_metrics(page["text"], tab))
        # Studio loads the engagement cards separately from the chart.
        if tab == "reach" and "views" in data and ("feed" in data or i >= 5):
            return data
        if (
            tab == "engagement"
            and "engaged" in data
            and "avg_seconds" in data
            and ("stayed" in data or i >= 6)
        ):
            return data
    return data


def read_clip(browser, channel, vid, stop):
    # Only use the tab we opened. Keep the previous tab and account intact.
    original = accounts.current(browser)
    browser.action("new")
    tab = accounts.current(browser)
    if tab is None or tab == original:
        raise ValueError("เปิดแท็บ YouTube Studio ไม่สำเร็จ")
    try:
        metrics = {}
        for name in ("reach", "engagement"):
            if stop.is_set() or accounts.current(browser) != tab:
                break
            sample = read_tab(browser, channel, vid, name)
            if not sample and not stop.is_set() and accounts.current(browser) == tab:
                sample = read_tab(browser, channel, vid, name)
            metrics.update(sample)
        return metrics
    finally:
        with suppress(ValueError, OSError):
            if accounts.current(browser) == tab:
                browser.action("close", index=tab)
                if original is not None:
                    browser.action("select", index=original)
