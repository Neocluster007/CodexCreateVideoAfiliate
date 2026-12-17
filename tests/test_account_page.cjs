// Exercise the real web UI with every HTTP request intercepted, including login.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
test("Accounts navigation, login, multi-platform checks and hidden channels", async (t) => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => b.close());
  const p = await b.newPage({ serviceWorkers: "block" });
  p.setDefaultTimeout(8000);
  const web = path.resolve(__dirname, "../web");
  const state = {
    jobs: [],
    totals: {},
    config: {},
    cli: { ready: true },
    media: true,
    browser: true,
    mcp_installed: true,
  };
  const calls = [],
    errors = [];
  let loggedIn = false,
    hidden = false;
  const channel = {
    id: 7,
    name: "ช่องข่าว <ตัวอย่าง>",
    handle: "test",
    platform: "youtube",
    mcp: 1,
  };
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const key = url.pathname;
    if (url.hostname !== "factory.test") return route.abort();
    if (key === "/")
      return route.fulfill({ path: path.join(web, "index.html") });
    if (key.startsWith("/static/"))
      return route.fulfill({ path: path.join(web, key.slice(8)) });
    if (key === "/api/state") return route.fulfill({ json: state });
    if (key === "/api/uploads")
      return route.fulfill({
        json: {
          destinations: loggedIn && !hidden ? [channel] : [],
          hiddenDestinations: hidden ? [channel] : [],
          uploads: [],
        },
      });
    calls.push(key);
    if (key === "/api/destinations/mcp/youtube/login") {
      loggedIn = true;
      return route.fulfill({ json: { status: "OPENED", ids: [] } });
    }
    if (key === "/api/destinations/mcp/youtube/scan" && loggedIn)
      return route.fulfill({ json: { status: "FOUND", ids: [7] } });
    if (key.endsWith("/scan"))
      return route.fulfill({ json: { status: "LOGIN", ids: [] } });
    if (
      key === "/api/destinations/7/hide" ||
      key === "/api/destinations/7/show"
    ) {
      hidden = key.endsWith("/hide");
      return route.fulfill({ json: { ok: true } });
    }
    return route.abort();
  });
  await p.goto("http://factory.test/#accounts");
  await p.locator("#account-platforms").waitFor();
  assert.equal(
    await p.locator("#nav [aria-current]").getAttribute("href"),
    "#accounts",
  );
  assert.equal(await p.locator(".connection-card").count(), 3);
  assert.deepEqual(calls, []);
  await p.locator('[data-do="account:all:scan"]').click();
  await p.locator(".connection-card .pill.warn").nth(2).waitFor();
  assert.deepEqual(
    calls,
    ["youtube", "facebook", "tiktok"].map(
      (k) => "/api/destinations/mcp/" + k + "/scan",
    ),
  );
  const login = p.locator('[data-do="account:youtube:login"]');
  p.once("dialog", (d) => d.dismiss());
  await login.click();
  assert.equal(calls.length, 3);
  p.once("dialog", (d) => d.accept());
  await login.click();
  await p.getByText("รอเข้าสู่ระบบ", { exact: true }).waitFor();
  await p.locator('[data-do="account:youtube:scan"]').click();
  await p.getByText(channel.name, { exact: true }).waitFor();
  await p.locator('[data-do="account:youtube:hide-7"]').click();
  await p.getByText("ซ่อนจากหน้าอัปโหลด", { exact: true }).waitFor();
  await p.locator('[data-do="account:youtube:show-7"]').click();
  await p.getByText("พร้อมเลือกอัปโหลด", { exact: true }).waitFor();
  const fbPage = {
    id: 8,
    name: "เพจทดสอบ",
    platform: "facebook",
    handle: "123",
    mcp: 1,
  };
  await p.route("**/api/destinations/mcp/facebook/login", (route) =>
    route.fulfill({ json: { status: "FOUND", ids: [8] } }),
  );
  await p.route("**/api/uploads", (route) =>
    route.fulfill({ json: { destinations: [channel, fbPage], uploads: [] } }),
  );
  p.once("dialog", (d) => d.accept());
  await p.locator('[data-do="account:facebook:login"]').click();
  const fb = p.locator('[aria-labelledby="platform-facebook"]');
  await fb.getByText(fbPage.name, { exact: true }).waitFor();
  await fb.getByText(/พบ 1 เพจ/).waitFor();
  await fb.getByText("พร้อมเลือกอัปโหลด", { exact: true }).waitFor();
  await p.reload();
  await fb.getByText("บันทึกแล้ว 1 เพจ", { exact: true }).waitFor();
  await fb.getByRole("button", { name: "ตรวจเพจ" }).waitFor();
  for (const width of [320, 390, 820, 1360]) {
    await p.setViewportSize({ width, height: 840 });
    assert(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          Array.from(document.querySelectorAll("#nav a")).every(
            (a) => a.clientWidth >= a.scrollWidth,
          ),
      ),
    );
  }
  await p.route("**/api/destinations/mcp/youtube/scan", (route) =>
    route.abort("connectionrefused"),
  );
  await p.locator('[data-do="account:youtube:scan"]').click();
  await p.getByText(/ติดต่อเซิร์ฟเวอร์ Content Factory ไม่ได้/).waitFor();
  assert.deepEqual(errors, []);
});
