const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const path = require("node:path");

test("Affiliate library, mobile menu, preview, manual caption, automatic match and receipt", async (t) => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => b.close());
  const p = await b.newPage({
    serviceWorkers: "block",
    viewport: { width: 390, height: 840 },
  });
  p.setDefaultTimeout(9000);
  const web = path.resolve(__dirname, "../web");
  const state = {
    jobs: [],
    totals: {},
    config: {},
    cli: { ready: true },
    media: true,
    destinations: [
      {
        id: 4,
        name: "ช่อง A",
        handle: "UC" + "a".repeat(22),
        mcp: 1,
        platform: "youtube",
      },
    ],
    rendered: [
      { job: 8, project: "test", path: "out-8", title: "ชงกาแฟ", name: "คลิป" },
    ],
    uploads: [],
    affiliates: [],
  };
  const url = "https://shop.example/path?a=b&ref=1234";
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  await p.route("**/*", (r) => {
    const req = r.request(),
      parsed = new URL(req.url()),
      k = parsed.pathname;
    if (parsed.hostname !== "factory.test") return r.abort();
    if (k === "/") return r.fulfill({ path: path.join(web, "index.html") });
    if (k.startsWith("/static/"))
      return r.fulfill({ path: path.join(web, k.slice(8)) });
    if (k === "/api/state") return r.fulfill({ json: state });
    if (k === "/api/affiliates") {
      const product = { ...req.postDataJSON(), id: 1 };
      state.affiliates.push(product);
      return r.fulfill({ json: { id: 1 } });
    }
    if (k === "/api/upload-draft/8")
      return r.fulfill({ json: { title: "ชงกาแฟ", caption: "บทนำ" } });
    if (k === "/api/uploads/1")
      return r.fulfill({
        json: {
          ...state.uploads[0],
          events: [],
          caption: "บทนำ\n" + url,
          affiliate: { name: "เครื่องบด", reason: "ใช้บดกาแฟ" },
        },
      });
    if (k.startsWith("/files/")) return r.fulfill({ status: 204 });
    errors.push("unexpected " + k);
    return r.abort();
  });
  await p.goto("http://factory.test/#affiliate");
  const form = p.locator("#link-form");
  await form.locator('[name="name"]').fill("เครื่องบด");
  await form.locator('[name="url"]').fill(url);
  assert.equal(await form.locator("[data-url]").textContent(), url);
  await form.locator("button.primary").click();
  await p.locator("[data-product]").waitFor();
  assert.equal(state.affiliates[0].active, true);
  await p.locator("#link-search").fill("ชาเขียว");
  assert(await p.locator("#link-empty").isVisible());
  await p.locator(".nav-more").click();
  assert.equal(await p.locator(".mobile-links button").count(), 8);
  assert(await p.locator('.mobile-links [data-go="series"]').isVisible());
  await p.locator("#dismiss").click();
  await p.locator('#nav a[href="#schedule"]').click();
  await p.locator('[data-do="plan:manual"]').click();
  const picker = p.locator("#schedule-form select[name=affiliate]");
  await picker.selectOption("1");
  const caption = p.locator("#schedule-form [name=caption]");
  assert.equal(
    await caption.inputValue(),
    "บทนำ\n\nลิงก์แนะนำ (Affiliate) · เครื่องบด\n" + url,
  );
  await picker.selectOption("");
  assert.equal(await caption.inputValue(), "บทนำ");
  await p.locator("#dismiss").click();
  state.uploads = [
    {
      ...state.destinations[0],
      id: 1,
      job: 8,
      destination: 4,
      state: "SCHEDULED",
      scheduled: 1900000000,
      mode: "AUTO",
      title: "ชงกาแฟ",
      affiliate_name: "เครื่องบด",
      affiliate_reason: "ใช้บดกาแฟ",
    },
  ];
  await p.locator('#nav a[href="#affiliate"]').click();
  await p.locator('a[href="#affiliate:matches"]').click();
  await p.locator(".match-line").click();
  assert.match(await p.locator(".match-note").innerText(), /ใช้บดกาแฟ/);
  assert((await p.locator(".share-text").innerText()).includes(url));
  assert.deepEqual(errors, []);
});
