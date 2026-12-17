const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { loadStage } = require("../factory/animation.cjs");
const catalog = require("../factory/series_catalog.json");

test("Offline 2D and WebGL stages animate a human host, retain the chosen set and support the catalog", async (t) => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = {
    place: "ruins",
    camera: "medium",
    light: "day",
    action: "wave",
    mood: "happy",
    prop: "book",
    line: "ลองสังเกตสีของก้อนอิฐ",
  };
  const plan = {
    name: "รู้หรือไม่",
    title: "อิฐสีแดง",
    number: 1,
    lang: "th",
    world: "ruins",
    character: "teacher",
    scenes: [shot],
  };
  const images = [];
  for (const style of ["2d", "3d"]) {
    await page.goto("about:blank");
    await loadStage(page, { ...plan, style }, 720, 1280);
    assert.deepEqual(
      await page.evaluate(() =>
        Object.keys({ ...window.wardrobe, ...window.animalColors }).sort(),
      ),
      Object.keys(
        Object.assign({}, ...Object.values(catalog.characters)),
      ).sort(),
    );
    const [a, b] = await page.evaluate(() => [
      window.draw(15),
      window.draw(39),
    ]);
    assert.ok(Buffer.from(a, "base64").length > 10000);
    assert.notEqual(a, b);
    images.push(a);
  }
  assert.notEqual(...images);
  assert.deepEqual(errors, []);
});
