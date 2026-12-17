// Run with node --test tests/*.cjs. No server or browser profile is required.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

function views(overrides = {}) {
  const context = vm.createContext({
    downloads: [],
    names: { jobs: "คิวงาน", home: "ภาพรวม", project: "โปรเจกต์" },
    esc: String,
    videoFilter: () => "",
    channelPicker: () => "",
    go: () => "",
    downloadSection: () => "",
    ...overrides,
    n: String,
    icon: () => "",
    heading: (...args) => args.join(""),
    card: (...args) => args.join(""),
    stats: (counts) => JSON.stringify(counts),
    button: (op) => "[" + op + "]",
    queue: () => "",
  });
  for (const filename of ["job-view.js", "render-options.js", "workspace.js"]) {
    vm.runInContext(
      readFileSync(join(__dirname, "../web", filename), "utf8"),
      context,
    );
  }
  return context;
}

test("the selected job category owns counts, failed retries and video settings", () => {
  const groups = { download: { FAILED: 2 }, editing: { RUNNING: 3 }, test: {} };
  const page = views({
    S: { job_groups: groups, jobs: [], downloads: [] },
    pid: "editing",
    page: "jobs",
  });
  assert.match(page.jobView(), /\[cutSettings\]/);
  assert.match(page.jobView(), /ตัดต่อ<b>3/);
  assert.doesNotMatch(page.jobView(), /retryGroup|#jobs:test/);
  page.pid = "download";
  assert.match(page.jobView(), /\[retryGroup:download\]/);
  assert.doesNotMatch(page.jobView(), /cutSettings/);
  groups.test.COMPLETED = 1;
  assert.doesNotMatch(page.jobView(), /#jobs:test/);
  page.pid = "test";
  assert.match(page.jobView(), /#jobs:test/);
  assert.equal(page.jobGroup("constructor"), "download");
});

test("old links retain their channel and open the matching queue", () => {
  const app = views();
  for (const [old, group] of [
    ["downloads", "download"],
    ["editing", "editing"],
  ]) {
    const legacy = app.route("#" + old + ":UCabc");
    assert.equal(legacy.view, "jobs");
    assert.equal(legacy.id, group);
    assert.equal(legacy.section, "UCabc");
    assert.deepEqual(legacy, app.route("#jobs:" + group + ":UCabc"));
  }
  assert.equal(app.route("").view, "home");
  assert.equal(app.route("#constructor").view, "home");
});
test("ready sources exclude linked projects, active imports and unavailable files", () => {
  const app = views();
  const downloads = [
    "COMPLETED",
    "COMPLETED",
    "COMPLETED",
    "RUNNING",
    "CLEANED",
  ].map((state, id) => ({ state, id }));
  downloads[1].project = "p";
  downloads[2].import_state = "QUEUED";
  app.importing = (i) => i.import_state === "QUEUED";
  assert.equal(
    app
      .available({ downloads })
      .map((i) => i.id)
      .join(","),
    "0",
  );
});
test("a second version of the same highlight does not mark all highlights done", () => {
  const app = views();
  const p = {
    state: "COMPLETED",
    video: true,
    clips: 2,
    outputs: 2,
    finished: 1,
  };
  assert.equal(app.projectAction(p)[1], "ตัดเพิ่ม");
  assert.equal(app.projectAction({ ...p, finished: 2 })[1], "ดูคลิป");
  assert.equal(
    app.projectAction({ ...p, state: "WAITING_FOR_TRANSCRIPT" })[1],
    "เพิ่มซับ",
  );
});

function form() {
  return {
    elements: {
      size: { value: "1920x1080" },
      framing: { value: "crop" },
      anchor: { value: "nw" },
      motion: { checked: false },
      person: { checked: false },
      brand: { checked: false },
      watermark: { value: "ตัวอย่าง" },
      watermark_position: { value: "ne" },
      watermark_size: { value: "4" },
      watermark_opacity: { value: "65" },
      show_title: { checked: true },
      show_hook: { checked: true },
      subtitles: { checked: false },
      zoom: { checked: false },
    },
  };
}

test("hidden motion and manual anchors cannot affect the plan or full image", () => {
  const page = views();
  const f = form();
  assert.equal(page.readRender(f).anchor, "nw");
  f.elements.motion.checked = true;
  assert.equal(page.readRender(f).anchor, "motion");
  for (const value of ["plan", "fit"]) {
    f.elements.framing.value = value;
    assert.equal(page.readRender(f).anchor, "center");
  }
});

test("saving an existing render updates only that job and keeps title, zoom and subtitles independent", async () => {
  const requests = [];
  const page = views({
    api: async (...args) => requests.push(args),
    $: () => ({ close() {} }),
    notify() {},
    refresh: async () => {},
  });
  const f = form();
  f.dataset = { job: "31", project: "sample", index: "2", revision: "3" };
  await page.submitRender(f);
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [
    [
      "render/31",
      {
        size: "1920x1080",
        framing: "crop",
        anchor: "nw",
        watermark: "",
        watermark_position: "ne",
        watermark_size: 4,
        watermark_opacity: 65,
        show_title: true,
        show_hook: true,
        subtitles: false,
        zoom: false,
      },
    ],
  ]);
});
test("worker panel shows active jobs per lane and the actual target while draining", () => {
  const S = {
    config: { render_workers: 1 },
    max_render_workers: 3,
    job_groups: { test: {} },
    jobs: [
      { id: 41, lane: "media", state: "RUNNING" },
      { id: 42, lane: "render", state: "RUNNING" },
      { id: 43, lane: "render", state: "RUNNING" },
      { id: 44, lane: "render", state: "QUEUED" },
    ],
  };
  const view = views({ S });
  const html = view.workerPanel();
  assert.match(html, /#41/);
  assert.match(html, /#42 · #43/);
  assert.doesNotMatch(html, /#44/);
  assert.match(html, /parallel:1" aria-pressed="true"/);
  assert.match(html, /งานที่เริ่มแล้ว/);
  S.config.render_workers = 2;
  assert.doesNotMatch(view.workerPanel(), /งานที่เริ่มแล้ว/);
});

test("person framing and watermark text are opt-in", () => {
  const page = views(),
    f = form();
  f.elements.person.checked = true;
  f.elements.brand.checked = true;
  assert.equal(page.readRender(f).anchor, "person");
  assert.equal(page.readRender(f).watermark, "ตัวอย่าง");
  f.elements.framing.value = "fit";
  assert.equal(page.readRender(f).anchor, "center");
});
