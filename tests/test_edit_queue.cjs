// Run with node --test tests/test_edit_queue.cjs. Fixtures never use the live app.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
function queue() {
  const src = fs.readFileSync(
    path.join(__dirname, "../web/edit-queue.js"),
    "utf8",
  );
  return vm.runInNewContext(src + "\nbuildEditQueue");
}
function fixture() {
  return {
    projects: [
      {
        id: "p",
        name: "test",
        video: true,
        kind: "RENDER",
        state: "COMPLETED",
        task_id: 8,
        clips: 3,
        revision: 2,
      },
    ],
    downloads: [{ project: "p", channel: "A", state: "COMPLETED" }],
    jobs: [],
    rendered: [],
  };
}
test("only verified, distinct highlights in the current plan count", async () => {
  const build = queue(),
    data = fixture();
  const outputs = [1, 2, 3, 4].map((n, i) => ({
    project: "p",
    path: "out-" + n,
    index: [1, 0, 0, 2][i],
    revision: i ? 2 : 1,
  }));
  data.rendered = outputs.slice(0, 3);
  let calls = 0;
  const fetch = async () => {
    calls++;
    return { outputs };
  };
  const rows = await build(data, fetch);
  assert.equal(rows[0].finished, 1);
  assert.equal(rows[0].channel, "A");
  assert.equal((await build(data, fetch))[0].finished, 1);
  assert.equal(calls, 1);
  data.rendered.push(outputs[3]);
  assert.equal((await build(data, fetch))[0].finished, 2);
  outputs.push({ project: "p", path: "out-5", index: 1, revision: 2 });
  data.rendered.push(outputs.at(-1));
  assert.equal((await build(data, fetch)).length, 0);
});
test("active projects are ordered by state and oldest queued render", async () => {
  const data = fixture();
  data.projects[0].state = "QUEUED";
  data.jobs = [8, 7].map((id) => ({
    id,
    pid: "p",
    kind: "RENDER",
    state: "QUEUED",
  }));
  data.downloads.push({
    title: "other",
    channel: "B",
    import_job: 10,
    import_state: "RUNNING",
  });
  data.projects.push({ id: "text", video: false, state: "QUEUED", task_id: 1 });
  const rows = await queue()(data);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].kind, "AUTO_IMPORT");
  assert.equal(rows[1].task_id, 7);
  assert.equal(rows[1].pending.join(","), "7,8");
});
test("manual, waiting and failed projects stay separate from the active counter", async () => {
  const data = fixture();
  const build = queue();
  for (const state of [
    "COMPLETED",
    "WAITING_FOR_TRANSCRIPT",
    "FAILED",
    "WAITING_FOR_CODEX",
  ]) {
    data.projects[0].state = state;
    assert.equal((await build(data))[0], undefined);
    assert.equal(
      (await build(data, async () => ({ outputs: [] })))[0].state,
      state,
    );
  }
  data.downloads[0].state = "CLEANED";
  assert.equal((await build(data, async () => ({ outputs: [] }))).length, 0);
});
test("parallel highlights stay in one project with separate progress", async () => {
  const data = fixture();
  Object.assign(data.projects[0], { state: "RUNNING", task_id: 9 });
  data.jobs = [9, 8, 10].map((id) => ({
    id,
    pid: "p",
    kind: "RENDER",
    state: id === 10 ? "QUEUED" : "RUNNING",
    progress: { percent: id * 5 },
  }));
  const rows = await queue()(data);
  assert.equal(rows.length, 1);
  assert.equal(
    rows[0].runningRenders.map((j) => j.progress.percent).join(","),
    "40,45",
  );
  assert.equal(rows[0].pending.join(","), "10");
});
