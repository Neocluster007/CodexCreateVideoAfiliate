const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

test("Series project, Thai prompt, batch and render progress on mobile", async (t) => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
  page.setDefaultTimeout(7000);
  const web = path.resolve(__dirname, "../web"),
    errors = [];
  const board = {
    catalog: require("../factory/series_catalog.json"),
    projects: [],
    episodes: [],
    id: "",
    ready: true,
    languages: { th: "ไทย", en: "อังกฤษ" },
    speech: ["en"],
    tts: {
      default: "edge:male",
      languages: { th: "ไทย", en: "อังกฤษ" },
      voices: { en: ["en-US-GuyNeural", "en-US-JennyNeural"] },
    },
    groups: [],
    posts: [],
    destinations: [],
    story: null,
  };
  let sent;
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
    if (key === "/api/state")
      return route.fulfill({
        json: {
          jobs: [],
          totals: {},
          config: {},
          cli: { ready: true },
          media: true,
        },
      });
    if (key === "/api/series-tts") {
      assert.deepEqual(req.postDataJSON(), { voice: "edge:female" });
      board.tts.default = "edge:female";
      return route.fulfill({ json: board.tts });
    }
    if (key === "/api/series" && req.method() === "GET")
      return route.fulfill({ json: board });
    if (key === "/api/series") {
      board.id = "a".repeat(32);
      board.projects.push({ ...req.postDataJSON(), count: 0, id: board.id });
      return route.fulfill({ json: { id: board.id } });
    }
    if (key === "/api/series/" + board.id + "/episodes") {
      sent = req.postDataJSON();
      Object.assign(board.projects[0], sent.story_settings);
      if (sent.draft) {
        board.projects[0].count = 5;
        board.episodes = [5, 4, 3].flatMap((number) =>
          ["th", "en"].map((lang) => ({
            number,
            lang,
            seconds: 32,
            scene_count: 8,
            title: "ตอน " + number + " · " + lang,
            summary: "Test",
            state: "DRAFT",
          })),
        );
        return route.fulfill({ json: { job: 2 } });
      }
      board.projects[0].count = 2;
      board.episodes = [
        {
          number: 2,
          lang: "th",
          id: 3,
          seconds: 48,
          scene_count: 12,
          title: "บท <script>",
          summary: "ทดสอบ",
          state: "RUNNING",
          progress: { stage: "วาดแอนิเมชัน", percent: 37 },
        },
      ];
      return route.fulfill({ json: { job: 1 } });
    }
    if (key === "/api/series/" + board.id + "/2/th/script")
      return route.fulfill({
        json: {
          draft: false,
          timing: [2.30, 5.36667],
          plan: {title: "ทดสอบเวลา", summary: "เรื่องย่อ", scenes: [
            { line: "ประโยคแรก" }, { line: "ประโยคที่สอง" }
          ]},
        },
      });
    if (key === "/api/series/" + board.id + "/4/en/script")
      return route.fulfill({
        json: {
          draft: true,
          voice: "m3",
          revision: 0,
          plan: {
            title: "The key",
            summary: "A mystery",
            scenes: Array.from({ length: 8 }, () => ({
              line: "I found a key.",
            })),
          },
        },
      });
    errors.push(key);
    return route.abort();
  });
  await page.goto("http://factory.test/#series");
  await page.locator(".series-tabs").waitFor();
  assert.equal(await page.locator('[data-do="series:script"]').count(), 0);
  assert.equal(await page.locator(".series-tabs a").count(), 3);
  await page.locator('a[href="#series::templates"]').click();
  await page.locator(".shop-gallery").waitFor();
  assert.equal(await page.locator("[data-shop]").count(), 3);
  await page.locator('[data-do="series:shop"]').click();
  assert.ok(await page.locator("#modal [data-do='series:new']").isVisible());
  await page.locator("#dismiss").click();
  await page.locator('[data-do="series:brand"]').click();
  assert.equal(
    await page.locator('#series-brand [name="corner"]').inputValue(),
    "tl",
  );
  assert.equal(await page.locator("#brand-opacity").innerText(), "85%");
  await page.locator("#dismiss").click();
  await page.locator('.series-tabs a[href="#series"]').click();
  await page.locator('[data-do="series:tts"]').click();
  assert.equal(await page.locator("#series-tts [name=key]").count(), 0);
  assert.equal(
    await page.locator("#series-tts [name=voice]").inputValue(),
    "edge:male",
  );
  await page.locator("#series-tts [name=lang]").selectOption("en");
  assert.match(
    await page.locator("#series-tts [name=voice]").innerText(),
    /Jenny/,
  );
  await page.locator("#series-tts [name=voice]").selectOption("edge:female");
  await page.locator("#series-tts button.primary").click();
  await page.getByRole("button", { name: /เสียงพากย์ฟรี · หญิง/ }).click();
  assert.equal(
    await page.locator("#series-tts [name=voice]").inputValue(),
    "edge:female",
  );
  assert.ok(await page.locator("[data-do='series:tts-preview']").isVisible());
  await page.locator("#dismiss").click();
  await page.locator('[data-do="series:new"]').click();
  const form = page.locator("#series-new");
  await form.locator('[name="name"]').fill("ปริศนาในป่าสน");
  assert.deepEqual(
    await form
      .locator("[name]")
      .evaluateAll((fields) => fields.map((f) => f.name)),
    ["name", "aspect"],
  );
  await form.locator('[name="aspect"]').selectOption("16:9");
  await form.locator("button").click();
  await page.locator('[data-do="series:script"]').click();
  assert.deepEqual(board.projects[0], {
    id: board.id,
    name: "ปริศนาในป่าสน",
    aspect: "16:9",
    count: 0,
  });
  assert.equal(sent, undefined);
  const next = page.locator("#series-next");
  assert.ok(await next.locator('[name="hero"]').isVisible());
  assert.equal(await next.locator('[name="world"]').inputValue(), "");
  await page.locator("#dismiss").click();
  await page.locator('[data-do="series:next"]').click();
  await next.locator("button").click();
  assert.equal(sent, undefined);
  const story = {
    genre: "history",
    audience: "ทั่วไป",
    style: "3d",
    hero: "ปุย",
    character: "teacher",
    world: "ruins",
    premise: "แมวตามหากุญแจ",
  };
  await next.locator("[name=genre]").selectOption("history");
  assert.ok(await next.locator("#series-genre-note").isVisible());
  await next.locator("[name=audience]").fill(story.audience);
  await next.locator("[name=style][value='3d']").check();
  await next.locator('[name="hero"]').fill(story.hero);
  await next.locator('[name="character"]').selectOption(story.character);
  await next.locator('[name="world"]').selectOption(story.world);
  await next.locator('[name="premise"]').fill(story.premise);
  await next.locator('[name="prompt"]').fill("จบด้วยจดหมาย");
  await page.locator('#series-next select[name="count"]').selectOption("2");
  await page.locator('#series-next select[name="seconds"]').selectOption("48");
  assert.equal(
    await next.locator("[name=voice-th]").inputValue(),
    "edge:female",
  );
  assert.match(
    await next.locator("#tts-estimate").innerText(),
    /Edge TTS.*1 ภาษา/,
  );
  await page.locator("#series-next button").click();
  await page.locator(".episode-grid progress").waitFor();
  assert.deepEqual(sent, {
    prompt: "จบด้วยจดหมาย",
    count: 2,
    seconds: 48,
    draft: false,
    languages: { th: "edge:female" },
    story_settings: story,
  });
  assert.equal(
    await page.locator(".episode-grid progress").getAttribute("value"),
    "37",
  );
  await page.locator('[data-do="series:edit:2-th"]').click();
  await page.locator(".script-reading").waitFor();
  assert.deepEqual(await page.locator(".script-reading li b").allTextContents(), [
    "0.00–2.30 วิ", "2.30–5.37 วิ",
  ]);
  await page.locator("#dismiss").click();
  assert.equal(
    await page.locator(".episode-grid h3").textContent(),
    "บท <script>",
  );
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.equal(
    await page.locator('#nav a[href="#series"] span').innerText(),
    "สร้างวิดีโอ AI",
  );
  await page.locator(".series-back").click();
  await page.locator(".series-project").waitFor();
  assert.equal(await page.locator(".episode-card").count(), 0);
  assert.equal(await page.locator('[data-do="series:script"]').count(), 0);
  await page.locator(".series-project").click();
  await page.locator('[data-do="series:script"]').click();
  assert.ok(await next.locator('[name="hero"]').isHidden());
  await next.locator(".series-story summary").click();
  assert.ok(await next.locator("[name=style][value='3d']").isChecked());
  for (const [key, value] of Object.entries(story).filter(
    ([key]) => key !== "style",
  ))
    assert.equal(await next.locator("[name=" + key + "]").inputValue(), value);
  await next.locator('[name="world"]').selectOption("coast");
  await page.locator('#series-next select[name="count"]').selectOption("3");
  assert.equal(await page.locator("[data-brief]:visible").count(), 3);
  assert.match(await page.locator('[data-brief="0"]').innerText(), /ตอนที่ 3/);
  await page.locator("[name=brief]").first().fill("เปิดประตู");
  await page.locator("[name=brief]").nth(2).fill("พบจดหมาย");
  await page.locator('#series-next select[name="count"]').selectOption("1");
  await page.locator('#series-next select[name="count"]').selectOption("3");
  assert.equal(
    await page.locator("[name=brief]").nth(2).inputValue(),
    "พบจดหมาย",
  );
  await page.locator('[name="lang"][value="en"]').check();
  assert.match(await page.locator("#series-total").innerText(), /6 ฉบับร่าง/);
  await page.locator('[name="voice-th"]').selectOption("recording");
  await page.locator('[name="voice-en"]').selectOption("m3");
  const request = page.waitForRequest(
    (r) => r.url().endsWith("/episodes") && r.method() === "POST",
  );
  await page.locator("#series-next button").click();
  const draft = (await request).postDataJSON();
  assert.equal(draft.draft, true);
  assert.deepEqual(draft.story_settings, { ...story, world: "coast" });
  assert.equal(draft.first_episode, 3);
  assert.deepEqual(draft.briefs, ["เปิดประตู", "", "พบจดหมาย"]);
  assert.deepEqual(draft.languages, { th: "recording", en: "m3" });
  await page.locator('[data-do="series:edit:4-en"]').waitFor();
  assert.equal(await page.locator(".episode-card").count(), 3);
  assert.equal(await page.locator(".episode-version").count(), 6);
  await page.locator('[data-do="series:edit:4-en"]').click();
  assert.equal(
    await page.locator("#series-editor [name=title]").inputValue(),
    "The key",
  );
  assert.equal(await page.locator("#series-editor [name=line]").count(), 8);
  assert.deepEqual(errors, []);
});
