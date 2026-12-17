// Exercise the actual calendar without starting the application or visiting a platform.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
test("Bangkok calendar, explicit consent, per-channel queue and confirmed posts", async (t) => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => b.close());
  const p = await b.newPage({
    timezoneId: "America/Los_Angeles",
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(6000);
  const errors = [],
    requests = [];
  const web = path.resolve(__dirname, "../web");
  const destinations = [1, 2].map((id) => ({
    id,
    platform: "youtube",
    name: "ช่อง " + id,
    handle: "demo" + id,
    mcp: 1,
  }));
  const clip = {
    job: 44,
    title: "ข่าว",
    project: "demo",
    path: "out-44",
    name: "ข่าว",
  };
  const state = {
    destinations,
    rendered: [clip],
    jobs: [],
    config: {},
    totals: {},
    cli: { ready: true },
    browser: true,
    browser_visible: true,
    uploads: [],
  };
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      key = url.pathname;
    if (url.hostname !== "factory.test") return route.abort();
    if (key === "/")
      return route.fulfill({ path: path.join(web, "index.html") });
    if (key.startsWith("/static/"))
      return route.fulfill({ path: path.join(web, key.slice(8)) });
    if (key === "/api/state") return route.fulfill({ json: state });
    if (key === "/api/upload-draft/44")
      return route.fulfill({
        json: { title: clip.title, caption: "ตัวอย่าง" },
      });
    if (key.startsWith("/files/")) return route.fulfill({ status: 204 });
    if (key === "/api/uploads/9")
      return route.fulfill({ json: { ...state.uploads[0], events: [] } });
    if (key === "/api/schedule/9") {
      const data = req.postDataJSON();
      requests.push(data);
      Object.assign(state.uploads[0], {
        scheduled: data.scheduled,
        state: "SCHEDULED",
      });
      return route.fulfill({ json: { id: 9 } });
    }
    if (key === "/api/schedule") {
      const data = req.postDataJSON();
      requests.push(data);
      state.uploads.push({
        ...destinations[0],
        ...data,
        id: 9,
        state: "SCHEDULED",
      });
      return route.fulfill({ json: { id: 9 } });
    }
    return route.abort();
  });
  await p.goto("http://factory.test/#schedule");
  await p.locator(".calendar-layout").waitFor();
  await p.locator('[data-do="plan:auto"]').first().click();
  assert(await p.locator("#plan-chrome").isVisible());
  const form = p.locator("#schedule-form");
  await form.locator("select[name=destination]").selectOption("1");
  await form.locator("select[name=audience]").selectOption("GENERAL");
  const when = "2096-02-29T00:15";
  await form.locator("[name=scheduled]").fill(when);
  p.once("dialog", (d) => d.dismiss());
  await p.locator("#save-plan:enabled").click();
  assert.equal(requests.length, 0);
  p.once("dialog", (d) => d.accept());
  await p.locator("#save-plan:enabled").click();
  await p.locator('.cal-day[aria-pressed="true"] .cal-event').waitFor();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].confirm_public, true);
  assert.equal(requests[0].scheduled, Date.parse(when + "+07:00") / 1000);
  assert.equal(
    await p.locator('.cal-day[aria-pressed="true"]').getAttribute("data-do"),
    "plan:day:2096-02-29",
  );
  assert.equal(await p.locator(".cal-event").innerText(), "00:15");
  await p.locator('[data-do="plan:manual"]').click();
  assert(
    await form
      .locator('select[name=destination] option[value="1"]')
      .isDisabled(),
  );
  assert.equal(
    await form.locator("select[name=destination]").inputValue(),
    "2",
  );
  await p.locator("#dismiss").click();
  state.uploads[0].state = "BLOCKED";
  await p.locator('.plan-main[data-do="receipt:9"]').click();
  const retry = p.locator('[data-do="plan:retry-auto:9"]');
  const dismissed = p.waitForEvent("dialog").then((d) => d.dismiss());
  await retry.click();
  await dismissed;
  assert.equal(requests.length, 1);
  p.once("dialog", (d) => d.accept());
  await retry.click();
  await p.locator('#receipt[data-state^="SCHEDULED"]').waitFor();
  assert.equal(requests[1].op, "move");
  assert.equal(state.uploads.length, 1);
  assert.equal(await retry.count(), 0);
  await p.locator("#dismiss").click();
  state.uploads[0].state = "UPLOADED";
  state.uploads.push({
    ...state.uploads[0],
    id: 10,
    destination: 2,
    name: "ช่อง 2",
    state: "PUBLISHED",
    url: "https://youtu.be/12345678901",
    published: requests[0].scheduled + 60,
  });
  await p.locator('a[href="#schedule:air"]').click();
  await p.locator(".plan-row a").waitFor();
  assert.equal(await p.locator(".plan-row").count(), 1);
  assert.equal(
    await p.locator(".plan-row a").getAttribute("href"),
    state.uploads[1].url,
  );
  await p.selectOption("#schedule-channel", "1");
  assert.equal(await p.locator(".plan-row").count(), 0);
  await p.locator('a[href="#schedule:queue"]').click();
  await p.locator(".plan-row").waitFor();
  assert.match(await p.locator(".plan-row").innerText(), /อัปโหลดสำเร็จ/);
  assert.deepEqual(errors, []);
});

test("YouTube and Facebook daily rules select verified destinations, score and pause independently", async (t) => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => b.close());
  const page = await b.newPage({
    serviceWorkers: "block",
    viewport: { width: 390, height: 840 },
  });
  page.setDefaultTimeout(8000);
  const web = path.resolve(__dirname, "../web");
  const channels = [1, 2].map((id) => ({
    id,
    name: "ข่าว " + id,
    handle: "UC" + String(id).repeat(22),
    platform: "youtube",
    mcp: 1,
  }));
  const state = {
    destinations: [
      ...channels,
      { ...channels[0], platform: "tiktok", id: 3 },
      { ...channels[0], id: 4, mcp: 0 },
      ...[5, 6, 7, 8].map((id) => ({
        id,
        name: "เพจข่าว " + id,
        platform: "facebook",
        handle: id === 7 ? "legacy" : String(id) + "12345",
        mcp: id === 8 ? 0 : 1,
      })),
    ],
    rendered: [7, 8].map((job) => ({
      job,
      name: "รายการ",
      title: "ชื่อต้นฉบับ",
      project: "demo",
      path: "out-" + job,
    })),
    uploads: [],
    jobs: [],
    totals: {},
    config: {},
    cli: { ready: true },
    youtube: { rule: { mode: "OFF", version: 0 }, items: [], connected: false },
    facebook: {
      rule: { mode: "OFF", version: 0 },
      items: [],
      connected: false,
    },
  };
  const saved = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      key = url.pathname;
    if (url.hostname !== "factory.test") return route.abort();
    if (key === "/")
      return route.fulfill({ path: path.join(web, "index.html") });
    if (key.startsWith("/static/"))
      return route.fulfill({ path: path.join(web, key.slice(8)) });
    if (key === "/api/state") return route.fulfill({ json: state });
    if (key === "/api/facebook-rule") {
      const next = req.postDataJSON();
      saved.push(next);
      state.facebook = {
        rule: next,
        connected: true,
        items: [state.youtube.items[0]],
      };
      return route.fulfill({ json: { withdrawn: 0 } });
    }
    if (key === "/api/youtube-rule") {
      const next = req.postDataJSON();
      saved.push(next);
      state.youtube = {
        rule: next,
        connected: true,
        items: [
          {
            job: 7,
            seo: 88,
            appeal: 92,
            hook_score: 89,
            viral_score: 91,
            score: 90,
            skip: "",
            title: "หัวข้อ SEO",
            reason: "เปิดด้วยประเด็นชัดเจน",
          },
          {
            job: 8,
            seo: 70,
            appeal: 66,
            score: 68,
            skip: "Codex ไม่แนะนำ",
            title: "อีกคลิป",
            reason: "ขาดบริบท",
          },
        ],
      };
      return route.fulfill({ json: { withdrawn: 0 } });
    }
    if (key === "/api/upload-draft/7")
      return route.fulfill({ json: { title: "เก่า", caption: "คำบรรยาย" } });
    if (key.startsWith("/files/")) return route.fulfill({ status: 204 });
    errors.push(key);
    return route.abort();
  });
  await page.goto("http://factory.test/#schedule");
  const click = (op) => page.locator('[data-do="' + op + '"]').click();
  await click("plan:rule");
  const field = (k) => page.locator("#yt-rule [name=" + k + "]");
  assert.equal(await field("mode").inputValue(), "REVIEW");
  assert.equal(await field("destination").locator("option").count(), 3);
  await field("destination").selectOption("2");
  assert.equal(await field("ai_times").isChecked(), false);
  await field("growth").check();
  await field("daily").selectOption("10");
  assert.equal(await field("slot").count(), 10);
  await field("ai_times").check();
  assert.equal(await field("slot").first().isVisible(), false);
  assert.equal(await page.locator("#yt-ai-hint").isVisible(), true);
  await field("daily").selectOption("3");
  await field("ai_times").uncheck();
  assert.equal(await field("slot").count(), 3);
  const times = ["08:30", "13:30", "19:00"];
  for (const [index, time] of times.entries())
    await field("slot").nth(index).fill(time);
  await field("ai_times").check();
  await page.locator("#yt-save").click();
  await page.locator(".yt-pick").nth(1).waitFor();
  assert.equal(saved[0].mode, "REVIEW");
  assert.equal(saved[0].ai_times, true);
  assert.equal(saved[0].growth, true);
  assert.match(await page.locator(".yt-pick").first().innerText(), /ช่วงเปิด/);
  assert.deepEqual(saved[0].times, times);
  await page.selectOption("#yt-filter", "skip");
  assert.equal(await page.locator(".yt-pick").count(), 1);
  assert.match(await page.locator(".yt-pick").innerText(), /ขาดบริบท/);
  await page.selectOption("#yt-filter", "pass");
  await click("plan:pick:7");
  await page.locator("#save-plan:enabled").waitFor();
  assert.equal(
    await page.locator("#schedule-form [name=title]").inputValue(),
    "หัวข้อ SEO",
  );
  assert.equal(
    await page.locator("#schedule-form [name=destination]").inputValue(),
    "2",
  );
  await page.locator("#dismiss").click();
  await click("plan:rule");
  assert.equal(await field("ai_times").isChecked(), true);
  await field("ai_times").uncheck();
  assert.equal(await field("slot").first().inputValue(), "08:30");
  await field("ai_times").check();
  await field("mode").selectOption("AUTO");
  await field("audience").selectOption("GENERAL");
  for (const width of [320, 390, 820, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    assert(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.getElementById("yt-rule").scrollWidth <=
            document.getElementById("yt-rule").clientWidth,
      ),
    );
  }
  page.once("dialog", (d) => d.dismiss());
  await page.locator("#yt-save").click();
  assert.equal(saved.length, 1);
  page.once("dialog", (d) => d.accept());
  await page.locator("#yt-save").click();
  await page.locator('[data-do="plan:stop-rule"]').waitFor();
  assert.equal(saved[1].confirm_public, true);
  assert.equal(saved[1].destination, 2);
  page.once("dialog", (d) => d.accept());
  await click("plan:stop-rule");
  await page
    .locator('[data-do="plan:stop-rule"]')
    .waitFor({ state: "detached" });
  assert.equal(saved[2].mode, "REVIEW");
  assert.equal(saved[2].ai_times, true);
  await click("plan:rule:facebook");
  assert.equal(await field("destination").locator("option").count(), 3);
  assert.equal(await field("destination").inputValue(), "");
  await field("destination").selectOption("6");
  await field("mode").selectOption("AUTO");
  assert.equal(await field("audience").isVisible(), false);
  await field("daily").selectOption("1");
  await field("slot").fill("16:30");
  await field("seo").fill("82");
  page.once("dialog", (d) => d.dismiss());
  await page.locator("#yt-save").click();
  assert.equal(saved.length, 3);
  let question;
  page.once("dialog", (d) => {
    question = d.message();
    return d.accept();
  });
  await page.locator("#yt-save").click();
  await page.locator('[data-do="plan:stop-rule:facebook"]').waitFor();
  assert.match(question, /Facebook เพจข่าว 6/);
  assert.deepEqual(saved[3], {
    mode: "AUTO",
    destination: 6,
    seo: 82,
    appeal: 75,
    times: ["16:30"],
    ai_times: false,
    growth: false,
    audience: "",
    confirm_public: true,
  });
  assert.equal(await page.locator("#pick-platform").inputValue(), "facebook");
  assert.equal(await page.locator(".yt-pick").count(), 1);
  assert.equal(state.youtube.rule.destination, 2);
  await page.selectOption("#pick-platform", "youtube");
  assert.equal(await page.locator(".yt-pick").count(), 2);
  await page.selectOption("#pick-platform", "facebook");
  page.once("dialog", (d) => d.accept());
  await click("plan:stop-rule:facebook");
  await page
    .locator('[data-do="plan:stop-rule:facebook"]')
    .waitFor({ state: "detached" });
  assert.equal(saved[4].mode, "REVIEW");
  await click("plan:pick:7");
  await page.locator("#save-plan:enabled").waitFor();
  assert.equal(
    await page.locator("#schedule-form [name=destination]").inputValue(),
    "6",
  );
  assert.equal(
    await page.locator("#schedule-form [name=platform]:checked").inputValue(),
    "facebook",
  );
  assert.equal(await page.locator("#plan-audience").isVisible(), false);
  await page.locator("#dismiss").click();
  state.uploads = [
    {
      id: 44,
      job: 7,
      name: "เพจข่าว 6",
      title: "โพสต์",
      platform: "facebook",
      destination: 6,
      scheduled: Math.floor(Date.now() / 1000) + 100,
      mode: "AUTO",
      policy: 2,
      state: "SCHEDULED",
    },
  ];
  await page.locator('a[href="#schedule:queue"]').click();
  await page.locator(".plan-row").waitFor();
  assert.match(await page.locator(".plan-row").innerText(), /Auto Facebook/);
  assert.deepEqual(errors, []);
});
