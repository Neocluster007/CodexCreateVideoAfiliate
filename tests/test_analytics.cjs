const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const path = require("node:path");

test("channel analytics is opt-in, shows missing values and keeps clip findings with the right video", async (t) => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const p = await browser.newPage({
    viewport: { width: 1366, height: 860 },
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(6000);
  const web = path.resolve(__dirname, "../web");
  const errors = [],
    posts = [];
  const state = {
    jobs: [],
    totals: {},
    media: true,
    cli: { ready: true },
    config: {},
    destinations: [],
    rendered: [],
    uploads: [],
  };
  const data = {
    channels: [],
    clips: [],
    page_size: 20,
    offset: 0,
    channel: 1,
    sync: {},
    review: null,
  };
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/*", (r) => {
    const req = r.request(),
      url = new URL(req.url()),
      k = url.pathname;
    if (url.hostname !== "factory.test") return r.abort();
    if (k === "/") return r.fulfill({ path: path.join(web, "index.html") });
    if (k.startsWith("/static/"))
      return r.fulfill({ path: path.join(web, k.slice(8)) });
    if (k === "/api/state") return r.fulfill({ json: state });
    if (k === "/api/analytics") {
      if (req.method() === "GET") return r.fulfill({ json: data });
      const body = req.postDataJSON();
      posts.push(body);
      if (body.op === "sync") {
        data.clips[0].metrics = { views: 0 };
        data.clips[1].metrics = {
          views: 6,
          stayed: 16.7,
          swiped: 83.3,
          avg_seconds: 4,
          feed: 100,
          engaged: 1,
        };
      } else if (body.op === "analyze") {
        data.review = {
          id: 18,
          state: "COMPLETED",
          updated: 1700000200,
          stale: false,
          openings: { 42: "ก่อนอื่น <เริ่ม>" },
          result: {
            summary: "ข้อมูลน้อย",
            experiment: "ลองเปิดด้วยคำถาม",
            clips: [
              {
                id: 42,
                finding: "ปัดผ่าน 83.3%",
                test: "ตัดคำเกริ่น",
                hook: "เรื่องนี้เริ่มตรงไหน?",
              },
            ],
          },
        };
      }
      return r.fulfill({ json: { job: 18 } });
    }
    errors.push(k);
    return r.abort();
  });
  await p.goto("http://factory.test/#analytics");
  await p.locator(".empty [data-go=publications]").waitFor();
  data.channels = [{ id: 1, name: "ช่องทดสอบ", total: 2 }];
  data.clips = [1, 2].map((id) => ({
    id,
    job: 40 + id,
    title: "คลิป <" + id + ">",
    duration: 75,
    vid: "abc12345678",
    url: "https://youtube.com/shorts/abc12345678",
    metrics: {},
    published: 1700000000,
  }));
  await p.reload();
  const analyze = p.locator('[data-do="insight:analyze"]');
  await analyze.waitFor();
  assert.ok(await analyze.isDisabled());
  assert.deepEqual(posts, []);
  await p.locator('[data-do="insight:sync"]').click();
  await p.locator(".ia-row").getByText("16.7%").waitFor();
  assert.match(await p.locator(".ia-row").first().innerText(), /0\s+—/);
  await analyze.click();
  await p.locator(".ia-test").waitFor();
  assert.ok(await analyze.isDisabled());
  await p.locator("#insight-sort").selectOption("swiped");
  await p.locator(".ia-row").first().getByText("คลิป <2>").waitFor();
  await p
    .locator(".ia-row")
    .first()
    .getByText("83.3%", { exact: true })
    .waitFor();
  await p.locator("button[data-inspect='2']").click();
  await p.locator(".ia-advice").getByText("ตัดคำเกริ่น").waitFor();
  assert.equal(
    await p.locator(".ia-row[open] a").first().getAttribute("href"),
    "https://studio.youtube.com/video/abc12345678/analytics/hub_overview",
  );
  for (const width of [820, 390, 320]) {
    await p.setViewportSize({ width, height: 900 });
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      0,
    );
  }
  await p.locator(".nav-more").click();
  await p.locator(".mobile-links [data-go=analytics]").waitFor();
  assert.ok(
    (await p.locator(".ia-advice").innerText()).includes("ก่อนอื่น <เริ่ม>"),
  );
  assert.deepEqual(posts, [
    { op: "sync", channel: 1, offset: 0 },
    { op: "analyze", channel: 1, offset: 0 },
  ]);
  assert.deepEqual(errors, []);
});
