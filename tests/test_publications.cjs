const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const path = require("node:path");

test("publication summary filters destinations and verifies YouTube without sending files", async (t) => {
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
  for (const [i, platform] of [
    "youtube",
    "tiktok",
    "facebook",
    "youtube",
    "facebook",
    "youtube",
  ].entries()) {
    const status = [
      "PUBLISHED",
      "PUBLISHED",
      "PUBLISHED",
      "CHECK",
      "UPLOADED",
      "SCHEDULED",
    ][i];
    state.uploads.push({
      id: i + 1,
      job: i + 90,
      platform,
      name: "ช่อง " + i,
      handle: "test",
      title: "ทดสอบ <" + i + ">",
      state: status,
      created: 1700000000,
      updated: 1700000010 + i,
      published: status === "PUBLISHED" ? 1700000100 + i : 0,
      scheduled: 1700000001,
      url:
        status === "PUBLISHED"
          ? "https://www." + platform + ".com/post/" + i
          : "",
      youtube_url:
        status === "CHECK" ? "https://www.youtube.com/shorts/01234567890" : "",
      mode: "AUTO",
      events: [],
    });
  }
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.dismiss());
  await p.route("**/*", (r) => {
    const req = r.request(),
      url = new URL(req.url()),
      k = url.pathname;
    if (url.hostname !== "factory.test") return r.abort();
    if (req.method() === "POST") posts.push(k);
    if (k === "/") return r.fulfill({ path: path.join(web, "index.html") });
    if (k.startsWith("/static/"))
      return r.fulfill({ path: path.join(web, k.slice(8)) });
    if (k === "/api/state") return r.fulfill({ json: state });
    if (k === "/api/uploads/4") return r.fulfill({ json: state.uploads[3] });
    if (k === "/api/youtube-check/4") {
      const u = state.uploads[3];
      u.state = "PUBLISHED";
      u.url = u.youtube_url;
      u.published = 1700000200;
      return r.fulfill({ json: { checked: 1, confirmed: 1 } });
    }
    errors.push(k);
    return r.abort();
  });
  await p.goto("http://factory.test/#publications");
  await p.locator(".pub-row").first().waitFor();
  assert.equal(await p.locator(".pub-row").count(), 3);
  for (const platform of ["tiktok", "facebook", "youtube"]) {
    await p
      .locator('.pub-platforms a[href="#publications:' + platform + ':air"]')
      .click();
    await p
      .locator('.pub-platforms a[aria-current][href*="' + platform + '"]')
      .waitFor();
    assert.equal(await p.locator(".pub-row").count(), 1);
    assert.match(
      await p.locator(".pub-open").getAttribute("href"),
      new RegExp(platform),
    );
  }
  await p.locator('.pub-stat[href$=":review"]').click();
  await p.locator('.pub-row button[data-do="receipt:4"]').first().click();
  await p.locator("#receipt").waitFor();
  assert.equal(
    await p.locator("#post-link input").inputValue(),
    state.uploads[3].youtube_url,
  );
  await p.locator('#receipt [data-do="publication:check:4"]').click();
  await p.locator("#receipt[data-state^=PUBLISHED]").waitFor();
  await p.locator("#dismiss").click();
  await p.locator('.pub-stat[href$=":air"]').click();
  await p.locator('.pub-list .pub-open[href*="shorts"]').waitFor();
  assert.equal(await p.locator(".pub-row").count(), 2);
  assert.deepEqual(posts, ["/api/youtube-check/4"]);
  for (const width of [820, 390, 320]) {
    await p.setViewportSize({ width, height: 850 });
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      0,
    );
  }
  await p.locator(".nav-more").click();
  await p.locator(".mobile-links [data-go=publications]").waitFor();
  assert.deepEqual(errors, []);
});
