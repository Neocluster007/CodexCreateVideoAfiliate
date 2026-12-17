const test = require("node:test"),
  assert = require("node:assert/strict");
const path = require("node:path"),
  fs = require("node:fs");
const { chromium } = require("playwright");
const reader = fs
  .readFileSync(path.join(__dirname, "../factory/accounts.js"), "utf8")
  .trim()
  .replace(/;$/, "");
test("Read only the account controls in Studio, switcher, managed Pages and TikTok", async (t) => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block" });
  let html = "";
  await page.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html; charset=utf-8", body: html }),
  );
  async function read(url, body) {
    html = body;
    await page.goto("https://" + url);
    return page.evaluate("(\n" + reader + "\n)()");
  }
  const uc = "UC" + "a".repeat(22);
  const drawer =
    '<ytcp-navigation-drawer><div id="entity-name">ช่องของฉัน</div></ytcp-navigation-drawer>';
  assert.deepEqual(
    (await read("studio.youtube.com/channel/" + uc + "/videos", drawer)).rows,
    [{ name: "ช่องของฉัน", handle: uc }],
  );
  assert.equal(
    (await read("studio.youtube.com.example.org/channel/" + uc, drawer)).status,
    "UNAVAILABLE",
  );
  assert.equal(
    (await read("accounts.google.com/signin", drawer)).status,
    "LOGIN",
  );
  assert.deepEqual(
    (
      await read(
        "www.youtube.com/channel_switcher",
        '<ytd-account-item-renderer><div id="channel-title">ข่าว</div><div id="channel-handle">@news</div></ytd-account-item-renderer><ytd-account-item-renderer><div id="channel-title">mail@example.com</div><div id="channel-handle">@bad</div></ytd-account-item-renderer>',
      )
    ).rows,
    [{ name: "ข่าว", handle: "news" }],
  );
  const item =
    '<ytd-account-item-renderer><tp-yt-paper-item-body><yt-formatted-string id="channel-title">ช่องเช้า</yt-formatted-string><yt-formatted-string>@ข่าวเช้า</yt-formatted-string></tp-yt-paper-item-body></ytd-account-item-renderer>';
  const wrapper =
    "<ytd-channel-switcher-page-renderer>" +
    item +
    "</ytd-channel-switcher-page-renderer>";
  assert.deepEqual(
    (
      await read(
        "www.youtube.com/account",
        wrapper +
          item.replace("ช่องเช้า", "คนอื่น").replace("@ข่าวเช้า", "@other"),
      )
    ).rows,
    [{ name: "ช่องเช้า", handle: "ข่าวเช้า" }],
  );
  assert.deepEqual((await read("www.youtube.com/account", item)).rows, []);
  assert.equal(
    (
      await read(
        "studio.youtube.com/",
        '<a href="?approve_browser_access=true">ข้ามไปยัง YouTube Studio</a>',
      )
    ).status,
    "UNSUPPORTED",
  );
  const fb =
    '<main><h1>เพจที่คุณจัดการ</h1><h2><a href="/profile.php?id=123">เพจตัวอย่าง</a></h2><h2><a href="/demo">เพจสอง</a></h2><h2>เพจที่แนะนำ</h2><h2><a href="/other">คนอื่น</a></h2></main>';
  assert.deepEqual(
    (await read("www.facebook.com/pages/?category=your_pages", fb)).rows,
    [
      { name: "เพจตัวอย่าง", handle: "123" },
      { name: "เพจสอง", handle: "demo" },
    ],
  );
  assert.equal(
    (await read("www.facebook.com/pages/?category=liked", fb)).rows.length,
    0,
  );
  const management = "www.facebook.com/pages/?category=your_pages";
  function card(name, profile, id, extra = "") {
    return `<div><div><a aria-label="รูปโปรไฟล์สำหรับ ${name}" href="/${profile}"><img alt="${name}"></a>
    <div><a href="/${profile}">${name}</a><a href="/notifications/">การแจ้งเตือน</a></div></div>
    <div><a href="/ad_center/create/ad/?page_id=${id}">โปรโมท</a>${extra}</div></div>`;
  }
  const managed = `<div role="main"><div role="main"><div><span>เพจที่ ชื่อ บัญชี จัดการ</span></div>
    ${card("เรื่องวันนี้", "profile.php?id=123", "456", '<a href="/456/?modal=composer">สร้างโพสต์</a>')}
    ${card("ร้านตัวอย่าง", "demo.shop", "789")}
    <div><a href="/someone">ผู้ใช้ทั่วไป</a></div>
    ${card("ข้อมูลขัดกัน", "ambiguous", "111", '<a href="https://business.facebook.com/latest/inbox/all?asset_id=222">ข้อความ</a>')}
    <div hidden>${card("ซ่อน", "hidden", "555")}</div>
    <h2>เพจที่ถูกปิดใช้งานและถูกลบ</h2>${card("ปิดแล้ว", "deactivated", "333")}</div></div>`;
  assert.deepEqual((await read(management, managed)).rows, [
    { name: "เรื่องวันนี้", handle: "456" },
    { name: "ร้านตัวอย่าง", handle: "789" },
  ]);
  assert.equal(
    (
      await read(
        management,
        managed.replace("เพจที่ ชื่อ บัญชี จัดการ", "เพจที่ถูกใจ"),
      )
    ).status,
    "UNAVAILABLE",
  );
  assert.deepEqual(
    (
      await read(
        management,
        "<main><span>Pages you manage</span>" +
          card("Shop", "shop", "12") +
          "<div>Deactivated and deleted Pages</div>" +
          card("Old", "old", "13") +
          "</main>",
      )
    ).rows,
    [{ name: "Shop", handle: "12" }],
  );
  const tt =
    '<main><a href="/@other">คนอื่น</a></main><header><a href="/@home">ของฉัน</a></header>';
  assert.deepEqual(
    (await read("www.tiktok.com/tiktokstudio/upload", tt)).rows,
    [{ name: "ของฉัน", handle: "home" }],
  );
  assert.equal((await read("www.tiktok.com/login", tt)).status, "LOGIN");
});
