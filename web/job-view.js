const jobTabs = {
  download: "ดาวน์โหลด",
  editing: "ตัดต่อ",
  test: "ทดสอบ Codex",
};
function jobGroup(value) {
  return Object.hasOwn(jobTabs, value) ? value : "download";
}
function jobView(projects = []) {
  const group = jobGroup(pid),
    counts = S.job_groups;
  const isTest = group === "test",
    editing = group === "editing",
    downloads = group === "download";
  const filter = videoFilter(),
    suffix = filter ? ":" + filter : "";
  const sourceByProject = new Map(
    S.downloads.filter((d) => d.project).map((d) => [d.project, d]),
  );
  const sourceByJob = new Map(S.downloads.map((d) => [d.import_job, d]));
  const jobSource = (j) => sourceByProject.get(j.pid) || sourceByJob.get(j.id);
  const jobs = S.jobs.filter(
    (j) => !filter || jobSource(j)?.channel === filter,
  );
  const queueCount = (c) =>
    Object.entries(c).reduce(
      (total, [key, val]) =>
        total +
        (["QUEUED", "RUNNING"].includes(key) || key.startsWith("WAIT")
          ? val
          : 0),
      0,
    );
  const navigation = isTest
    ? settingTabs()
    : tabs(
        ["download", "editing"].map((k) => [
          "jobs:" + k + suffix,
          jobTabs[k],
          queueCount(counts[k]),
        ]),
        "jobs:" + group + suffix,
        "ประเภทงาน",
        "job-tabs",
      );
  const actions =
    counts[group].FAILED && !filter
      ? button("retryGroup:" + group, "ลองงานที่ล้มเหลวใหม่", "soft")
      : "";
  const title = heading(
    isTest ? "ตั้งค่า" : "คิวผลิตวิดีโอ",
    isTest ? "ผลทดสอบการเชื่อมต่อ Codex" : "ติดตามการดาวน์โหลดและตัดต่อ",
    actions,
  );
  const downloadsList = S.downloads.filter(
    (i) => !filter || i.channel === filter,
  );
  const tools = isTest
    ? ""
    : `<div class="video-toolbar simple-tools">${channelPicker(downloads ? S.downloads : S.jobs.map((j) => jobSource(j) || {}))}${downloads ? button("log", "ประวัติดาวน์โหลด", "small", "time") : button("cutSettings", "ตั้งค่าการตัดต่อ", "small", "settings")}</div>`;
  const panel = editing && S.max_render_workers ? workerPanel() : "";
  let main = "",
    history = "";
  if (downloads) {
    const pending = downloadsList.filter(runningJob);
    const failed = downloadsList.filter(
      (i) => i.state === "FAILED" || i.state === "CANCELLED",
    );
    main =
      downloadSection(
        "คิวดาวน์โหลด",
        "download",
        pending,
        "ไม่มีวิดีโอรอดาวน์โหลด",
      ) +
      (failed.length
        ? downloadSection("ไม่สำเร็จหรือยกเลิก", "fail", failed, "")
        : "");
  } else {
    const live = jobs.filter(
      (j) => !["COMPLETED", "CANCELLED"].includes(j.state),
    );
    const past = jobs.filter((j) =>
      ["COMPLETED", "CANCELLED"].includes(j.state),
    );
    const plans = projects
      .filter(
        (p) => p.clips && runningJob(p) && (!filter || p.channel === filter),
      )
      .map(
        (p) =>
          `<div class="plan-meter"><strong class="long">${esc(p.name)}</strong>${progressBar({ stage: "ตัดแล้ว " + n(p.finished) + " จาก " + n(p.clips) + " ไฮไลต์", percent: Math.round((100 * p.finished) / p.clips) })}</div>`,
      )
      .join("");
    main = live.length
      ? card("งานที่กำลังทำและรอดำเนินการ", plans + queue(live))
      : `<div class="panel idle-row">${icon("done", 19)} ${isTest ? "ไม่มีงานทดสอบที่รออยู่" : "ไม่มีงานตัดต่อที่รออยู่"}${isTest ? "" : go("projects", "ดูโปรเจกต์", "link small")}</div>`;
    if (past.length)
      history = `<details class="panel past-jobs" data-keep="past-${group}"><summary>งานที่เสร็จหรือยกเลิกแล้ว · ${n(past.length)} งาน${S.jobs.length === 120 ? " (จาก 120 งานล่าสุด)" : ""}</summary>${queue(past)}</details>`;
  }
  return title + navigation + panel + tools + main + history;
}
function renderJobInfo(j) {
  if (j.kind !== "RENDER") return "";
  return `<small class="job-clip">${esc(j.highlight_title)}</small><small>${esc(renderLabel(j.render))}</small>`;
}

function workerPanel() {
  const limit = S.config.render_workers;
  const active = S.jobs
    .filter((j) => j.state === "RUNNING")
    .sort((a, b) => a.id - b.id);
  const lanes = [
    ["media", "เตรียมไฟล์และตรวจฉาก"],
    ["ai", "วิเคราะห์ด้วย Codex"],
    ["render", "เรนเดอร์คลิป"],
  ];
  const cells = lanes
    .map(([lane, label]) => {
      const running = active.filter((j) => j.lane === lane);
      const paused =
        lane === "ai" &&
        (S.config.paused || S.config.blocked > Date.now() / 1000);
      const detail = running.length
        ? running.map((j) => "#" + j.id).join(" · ")
        : paused
          ? "พักงาน"
          : lane === "ai" && S.job_groups.test.RUNNING
            ? "กำลังทดสอบ"
            : "ว่าง";
      return `<div class="worker-cell ${running.length ? "busy" : ""}"><span>${label}</span><strong><i class="dot"></i>${detail}</strong></div>`;
    })
    .join("");
  const buttons = Array.from(
    { length: S.max_render_workers },
    (_, i) =>
      `<button class="small" data-do="parallel:${i + 1}" aria-pressed="${i + 1 === limit}" aria-label="เรนเดอร์พร้อมกัน ${i + 1} คลิป">${i + 1}</button>`,
  ).join("");
  const draining = active.filter((j) => j.lane === "render").length > limit;
  return `<section class="panel worker-panel" aria-label="การทำงานพร้อมกัน">
    ${cells}
    <div class="worker-limit"><span>เรนเดอร์พร้อมกัน (คลิป)</span><div role="group" aria-label="จำนวนคลิปที่เรนเดอร์พร้อมกัน">${buttons}</div></div>
    ${draining ? "<small>งานที่เริ่มแล้วจะทำต่อจนเสร็จ ก่อนเริ่มงานใหม่ตามจำนวนที่เลือก</small>" : ""}
  </section>`;
}
