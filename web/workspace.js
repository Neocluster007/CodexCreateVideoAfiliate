// The same destinations are used by the sidebar, the mobile bar and old bookmarks.
const libraryPages = ["downloaded", "projects", "edited"];
const jobNames = {
  STORY: "เขียนบทซีรีส์",
  ANIMATE: "สร้างแอนิเมชัน",
  DOWNLOAD: "ดาวน์โหลด",
  AUTO_IMPORT: "นำเข้าไฟล์",
  PREPARE: "เตรียมไฟล์และตรวจฉาก",
  ANALYZE: "หาไฮไลต์",
  REVIEW: "ตรวจคุณภาพ",
  EDIT: "แก้แผน",
  RENDER: "ตัดคลิป",
  TEST: "ทดสอบ Codex",
  INSIGHTS: "วิเคราะห์ช่อง YouTube",
  AFFILIATE: "เลือกลิงก์ Affiliate",
  YOUTUBE: "ประเมิน SEO และความน่าดู",
  TIMECODES: "ตรวจเวลาซับ",
};
const runningJob = (j) => ["QUEUED", "RUNNING"].includes(j.state);
function route(hash) {
  let [view, id = "", section = ""] = hash.replace(/^#/, "").split(":");
  if (["downloads", "editing"].includes(view)) {
    section = id;
    id = view === "downloads" ? "download" : "editing";
    view = "jobs";
  }
  if (!Object.hasOwn(names, view)) view = "home";
  if (view === "jobs") id = jobGroup(id);
  return { view, id, section };
}
function tabs(items, selected, label, cls = "") {
  return `<div class="feed-tabs ${cls}" aria-label="${esc(label)}">${items.map(([key, text, value]) => `<a href="#${esc(key)}" ${key === selected ? 'aria-current="page"' : ""}>${esc(text)}${value == null ? "" : `<b>${n(value)}</b>`}</a>`).join("")}</div>`;
}
function settingTabs() {
  return tabs(
    [
      ["control", "Codex"],
      ["browser", "เบราว์เซอร์ MCP"],
      ["jobs:test", "งานทดสอบ"],
    ],
    page === "jobs" ? "jobs:test" : page,
    "ตั้งค่าระบบ",
  );
}
function jobDestination() {
  if (page === "jobs" && pid !== "test") return "jobs:" + pid;
  if (
    S.jobs.some(
      (j) =>
        j.kind !== "DOWNLOAD" &&
        j.kind !== "TEST" &&
        (runningJob(j) || j.state.startsWith("WAIT") || j.state === "FAILED"),
    )
  )
    return "jobs:editing";
  if (
    S.jobs.some(
      (j) => j.kind === "DOWNLOAD" && (runningJob(j) || j.state === "FAILED"),
    )
  )
    return "jobs:download";
  return "jobs:editing";
}
function nav() {
  const active =
    page === "new"
      ? "new"
      : [
            "home",
            "users",
            "accounts",
            "schedule",
            "affiliate",
            "transfer",
            "publications",
            "analytics",
            "series",
          ].includes(page)
        ? page
        : ["feeds", "videos"].includes(page)
          ? "feeds"
          : page === "jobs" && pid !== "test"
            ? "jobs"
            : ["control", "browser", "jobs"].includes(page)
              ? "control"
              : "downloaded";
  const items = [
    ["home", "ภาพรวม", "control"],
    ["feeds", "ช่อง YouTube", "feeds"],
    ["series", "สร้างวิดีโอ AI", "series"],
    ["downloaded", "คลังวิดีโอ", "downloads"],
    ["jobs", "คิวผลิตวิดีโอ", "jobs"],
    ["schedule", "จัดคิวลงคลิป", "calendar"],
    ["publications", "สรุปการอัปโหลด", "publications"],
    ["analytics", "วิเคราะห์ช่อง", "analytics"],
    ["affiliate", "ลิงก์ Affiliate", "affiliate"],
    ["accounts", "บัญชีปลายทาง", "accounts"],
    ["control", "ตั้งค่า", "settings"],
    ...(S.user?.role === "admin" ? [["users", "จัดการผู้ใช้", "accounts"]] : []),
    ...(S.remote_access || S.user?.role !== "admin" ? [] : [["transfer", "ย้ายเครื่อง", "transfer"]]),
  ];
  const taskCount = (S.totals.RUNNING || 0) + (S.totals.QUEUED || 0);
  const groups = { feeds: "ผลิตวิดีโอ", schedule: "เผยแพร่", control: "ระบบ" };
  const short = {
    downloaded: "วิดีโอ",
    schedule: "ลงคลิป",
    affiliate: "Affiliate",
  };
  const secondary = [
    "series",
    "feeds",
    "jobs",
    "accounts",
    "control",
    "users",
    "transfer",
    "publications",
    "analytics",
  ];
  const links =
    items
      .map(
        ([key, text, ic]) =>
          `${groups[key] ? `<span class="nav-group">${groups[key]}</span>` : ""}<a class="${secondary.includes(key) ? "nav-extra" : "nav-main"}" href="#${key === "jobs" ? jobDestination() : key}" ${active === key ? 'aria-current="page"' : ""}>${icon(ic, 19)}<span>${text}</span>${short[key] ? `<span class="nav-short">${short[key]}</span>` : ""}${key === "jobs" && taskCount ? `<b>${n(taskCount)}</b>` : ""}</a>`,
      )
      .join("") +
    `<button class="nav-more ${secondary.includes(active) ? "selected" : ""}" data-do="more" aria-haspopup="dialog">${icon("menu", 19)}<span>เมนู</span></button>`;
  $("add").setAttribute("aria-pressed", String(page === "new"));
  if (nav.previous !== links) {
    $("nav").innerHTML = links;
    nav.previous = links;
  }
  document.title = names[page] + " · Content Factory";
  const c = S.cli,
    f = S.config;
  $("runtime").innerHTML = S.migration_hold
    ? (S.remote_access || S.user?.role !== "admin" ? "พักงานเพื่อย้ายเครื่อง" : '<a href="#transfer">พักงานเพื่อย้ายเครื่อง</a>')
    : `<div><i class="dot ${c.ready && !f.paused ? "ok" : "warn"}"></i> ${f.paused ? "พักงาน Codex" : c.ready ? "Codex พร้อมใช้งาน" : "ตรวจการเชื่อมต่อ Codex"}</div><small>${date(Date.now() / 1000)} น. · เวลาไทย</small>`;
  if (S.user) $("runtime").insertAdjacentHTML("afterbegin", accountBar());
  $("banner").innerHTML = [
    f.notice,
    f.paused ? "พักคิว Codex แล้ว · งานตัดต่อที่มีแผนยังทำต่อได้" : "",
    c.error,
    !S.media ? "ไม่พบ FFmpeg หรือ FFprobe" : "",
    S.totals.WAITING_FOR_BUDGET
      ? "งบโทเคนวันนี้หมด งานจะเริ่มอีกครั้งเมื่อขึ้นวันใหม่ตามเวลาไทย"
      : "",
  ]
    .filter(Boolean)
    .map((t) => `<div class="banner">${esc(t)}</div>`)
    .join("");
  if (S.migration_hold && page !== "transfer")
    $("banner").insertAdjacentHTML(
      "afterbegin",
      S.remote_access || S.user?.role !== "admin"
        ? '<div class="banner">พักคิวระหว่างย้ายเครื่อง ตรวจคิวและเปิดใช้งานที่เมนูย้ายเครื่องบนเซิร์ฟเวอร์</div>'
        : '<div class="banner">พักคิวผลิตและเผยแพร่เพื่อย้ายเครื่องอยู่ · <a href="#transfer">ดูสถานะและเริ่มงาน</a></div>',
    );
}
function mobileMenu() {
  dialog(
    "เมนู",
    `${accountBar()}<div class="mobile-links">${[...document.querySelectorAll("#nav .nav-extra")].map((a) => `<button data-go="${a.hash.slice(1)}" class="${a.hasAttribute("aria-current") ? "soft" : ""}">${a.innerHTML}</button>`).join("")}</div>`,
  );
}
function available(data) {
  return data.downloads.filter(
    (i) => i.state === "COMPLETED" && !i.project && !importing(i),
  );
}
async function projectRows(data) {
  const sources = new Map(
    data.downloads.filter((d) => d.project).map((d) => [d.project, d]),
  );
  const clips = new Map();
  for (const c of data.rendered) {
    if (!clips.has(c.project)) clips.set(c.project, []);
    clips.get(c.project).push(c);
  }
  return Promise.all(
    data.projects.map(async (p) => {
      const source = sources.get(p.id);
      const outputs = (clips.get(p.id) || []).filter(
        (c) => c.revision === p.revision,
      );
      const finished = await finishedCount(p, outputs, (id) =>
        api("project/" + id),
      );
      return {
        ...p,
        channel: source?.channel,
        channel_name: source?.channel_name,
        finished,
        sourceState: source?.state,
      };
    }),
  );
}
function projectAction(p) {
  if (p.cleaned_at)
    return [
      p.finished ? "ตัดแล้ว · ลบต้นฉบับแล้ว" : "ลบต้นฉบับแล้ว",
      p.finished ? "ดูคลิป" : "ดูแผน",
      "",
    ];
  if (p.state === "WAITING_FOR_TRANSCRIPT")
    return ["รอคำบรรยาย", "เพิ่มซับ", "warn"];
  if (p.state === "FAILED") return ["งานไม่สำเร็จ", "ตรวจสอบ", "bad"];
  if (runningJob(p))
    return [jobNames[p.kind] || "กำลังทำงาน", "ดูงาน", "purple"];
  if (p.state !== "COMPLETED")
    return [states[p.state] || p.state, "เปิดโปรเจกต์", "warn"];
  if (p.sourceState === "MISSING") return ["ไม่พบต้นฉบับ", "ดูโปรเจกต์", "bad"];
  if (p.clips && p.finished >= p.clips) return ["ตัดครบแล้ว", "ดูคลิป", "ok"];
  if (!p.video) return ["มีแผนไฮไลต์", "ดูแผน", ""];
  if (!p.clips) return ["รอแผน", "ดูโปรเจกต์", ""];
  return [
    p.finished
      ? "ตัดแล้ว " + n(p.finished) + "/" + n(p.clips) + " ช่วง"
      : "รอเลือกไฮไลต์",
    p.finished ? "ตัดเพิ่ม" : "เลือกไฮไลต์",
    "purple",
  ];
}
function projectLine(p) {
  const [status, label, tone] = projectAction(p);
  return `<div class="work-line" data-project-id="${p.id}">
   <span class="icon ${tone}">${icon(p.finished >= p.clips && p.clips ? "done" : p.state === "FAILED" ? "fail" : "editing", 19)}</span>
   <div class="long"><strong>${p.state === "WAITING_FOR_TRANSCRIPT" ? go("project:" + p.id, esc(p.name), "link project-name") : esc(p.name)}</strong><small>${esc(p.channel_name || "นำเข้าเอง")} · ${p.clips ? n(p.clips) + " ไฮไลต์" : date(p.created) + " น."}</small></div>
   ${badge(status, tone)}
   ${p.state === "WAITING_FOR_TRANSCRIPT" ? button("transcript:" + p.id, label, "small soft") : go("project:" + p.id + (p.finished && p.finished >= p.clips ? ":results" : ""), label, "small " + (tone === "purple" ? "soft" : ""))}
  </div>`;
}
function outputTile(clip, compact = false) {
  const base = "/files/" + clip.project + "/" + clip.path + "/";
  return `<section class="output-tile" data-edit="${clip.job}">
    <button class="poster" data-do="watch:${clip.job}" aria-label="เล่น ${esc(clip.title)}">
     <img loading="${compact ? "eager" : "lazy"}" alt="" class="cover-back" src="${base}cover.jpg"><img loading="${compact ? "eager" : "lazy"}" alt="" class="cover-main" src="${base}cover.jpg"><span>${icon("play", 19)}</span>
    </button>
    <div class="tile-caption"><strong title="${esc(clip.title)}">${esc(clip.title)}</strong><small>${esc(clip.channel_name || clip.name)} · ${date(clip.finished)} น.</small>
    ${uploadBar(clip.job)}
    ${compact ? "" : `<div class="actions">${button("assets:" + clip.job, "ไฟล์ประกอบ", "link small")}${button("deleteClip:" + clip.job, "ลบคลิป", "link small bad")}<a class="button small soft" href="${base}clip.mp4" download="${esc(clip.title)}.mp4">${icon("download", 15)} MP4</a></div>`}
    </div></section>`;
}
function automationButtons() {
  const on = S.config.editing_rule?.workflow === "AUTO";
  return (
    button("cutSettings", "ตั้งค่าการตัดต่อ", "", "settings") +
    (on
      ? button("stopAuto", "พักตัดอัตโนมัติ", "soft", "pause")
      : button("startAuto", "เริ่มตัดอัตโนมัติ", "primary", "play"))
  );
}
function homeView(projects) {
  const ready = available(S),
    summary = S.eligibility,
    busy = S.jobs.filter(runningJob),
    issues = S.feeds.filter((f) => f.error && !f.checking);
  const actionable = projects.filter(
    (p) =>
      p.state === "WAITING_FOR_TRANSCRIPT" ||
      p.state === "FAILED" ||
      (p.state === "COMPLETED" &&
        p.video &&
        !p.cleaned_at &&
        p.finished < p.clips),
  );
  const metrics = [
    [
      "videos",
      "เข้าเกณฑ์ดาวน์โหลด",
      n(summary.eligible),
      "จาก " + n(summary.total) + " คลิป",
      "feeds",
    ],
    ["downloaded", "พร้อมนำไปตัด", n(ready.length), "วิดีโอ", "download"],
    [
      jobDestination(),
      "กำลังทำและรอคิว",
      n((S.totals.RUNNING || 0) + (S.totals.QUEUED || 0)),
      "งาน",
      "time",
    ],
    ["edited", "ตัดเสร็จแล้ว", n(S.rendered.length), "คลิป", "done"],
  ];
  const first =
    !S.feeds.length && !projects.length && !ready.length && !busy.length;
  const metricBar = `<div class="overview-metrics panel">${metrics.map(([href, title, value, unit, ic]) => `<a href="#${href}"><span>${icon(ic, 17)}${title}</span><div><strong>${value}</strong> ${unit}</div></a>`).join("")}</div>`;
  const online = busy
    .filter((j) => j.state === "RUNNING")
    .map((j) => {
      const name =
        S.projects.find((p) => p.id === j.pid)?.name ||
        j.video_title ||
        jobNames[j.kind];
      return `<a class="live-row" href="#jobs:${j.kind === "DOWNLOAD" ? "download" : j.kind === "TEST" ? "test" : "editing"}"><span class="long">${esc(j.highlight_title || name)}</span>${progressBar(j.progress)}</a>`;
    })
    .join("");
  const failed = S.jobs.filter(
    (j) => j.state === "FAILED" && j.kind !== "TEST",
  );
  const publishing = (S.uploads || []).filter((u) =>
    ["CHECK", "BLOCKED", "DUE"].includes(u.state),
  );
  const upcoming = (S.uploads || [])
    .filter((u) => u.state === "SCHEDULED")
    .sort((a, b) => a.scheduled - b.scheduled)[0];
  const alerts = publishing.length
    ? `<button class="review-upload" data-do="receipt:${publishing[0].id}">${icon("fail", 19)}<span><strong>มี ${n(publishing.length)} คลิปที่ต้องตรวจการเผยแพร่</strong><small>#${publishing[0].job} · ${esc(publishing[0].name)} · ${esc(uploadStates[publishing[0].state])}</small></span>ตรวจผล →</button>`
    : "";
  const scheduled = upcoming
    ? `<a class="next-upload" href="#schedule:queue"><small>${icon("calendar", 15)} คิวเผยแพร่ถัดไป · ${date(upcoming.scheduled)} น.</small><strong>${esc(upcoming.title)}</strong><small>${esc(upcoming.name)}</small></a>`
    : "";
  const note = issues.length
    ? `<a class="notice-link" href="#feeds">${icon("fail", 16)} อ่านฟีดไม่ได้ ${n(issues.length)} ช่อง · ตรวจสอบช่อง</a>`
    : "";
  const next = first
    ? empty(
        "feeds",
        "เริ่มจากช่อง YouTube หรือไฟล์ของคุณ",
        "ติดตามช่องเพื่อรับวิดีโอใหม่ หรือใช้ปุ่มนำเข้าไฟล์เพื่อสร้างโปรเจกต์",
        go("feeds", "ติดตามช่อง", "primary"),
      )
    : actionable.slice(0, 3).map(projectLine).join("") ||
      (ready.length
        ? `<div class="ready-callout"><strong>มีวิดีโอพร้อมตัด ${n(ready.length)} รายการ</strong>${go("downloaded", "เลือกวิดีโอ", "primary")}</div>`
        : empty(
            "done",
            "ไม่มีงานที่ต้องตรวจ",
            "เมื่อมีวิดีโอพร้อมตัดหรือมีแผนให้ตรวจ จะแสดงที่นี่",
          ));
  return (
    heading(
      "ภาพรวม",
      S.config.editing_rule?.workflow === "AUTO"
        ? badge("ตัดอัตโนมัติทำงานอยู่", "ok") + " · ลบต้นฉบับเมื่อตรวจคลิปครบ"
        : "หลังดาวน์โหลด · " +
            workflows[S.config.editing_rule?.workflow || "MANUAL"],
      automationButtons(),
    ) +
    metricBar +
    alerts +
    `<div class="home-work"><div class="panel next-work"><div class="sectiontitle"><h2>ทำต่อจากที่ค้างไว้</h2>${projects.length ? go("projects", "ทุกโปรเจกต์ →", "link small") : ""}</div>${next}</div>
      <div class="panel activity" id="activity"><div class="sectiontitle"><h2>สถานะล่าสุด</h2>${go(jobDestination(), "ดูคิว →", "link small")}</div>
      ${online || `<p class="quiet">${icon("done", 18)} ${busy.length ? "รอเริ่มงาน " + n(busy.length) + " รายการ" : "ไม่มีงานกำลังทำอยู่"}</p>`}
      ${failed.length ? `<a class="notice-link" href="#jobs:${failed[0].kind === "DOWNLOAD" ? "download" : "editing"}">งานไม่สำเร็จ ${n(failed.length)} รายการ · ตรวจสอบ</a>` : ""}${note}${scheduled}</div></div>` +
    (S.rendered.length
      ? `<div class="sectiontitle recent-heading"><h2>คลิปล่าสุด</h2>${go("edited", "ดูทั้งหมด →", "link")}</div><div class="output-grid">${S.rendered
          .slice(0, 4)
          .map((c) => outputTile(c, true))
          .join("")}</div>`
      : "")
  );
}
function libraryView(projects) {
  const filter = videoFilter(),
    visible = (i) => !filter || i.channel === filter;
  const originals = available(S),
    missing = S.downloads.filter((i) => i.state === "MISSING");
  const contents = { downloaded: originals, projects, edited: S.rendered };
  const suffix = filter ? ":" + filter : "";
  const links = [
    ["downloaded", "พร้อมตัด"],
    ["projects", "โปรเจกต์"],
    ["edited", "คลิปที่ตัดแล้ว"],
  ].map(([id, label]) => [
    id + suffix,
    label,
    contents[id].filter(visible).length,
  ]);
  const shown = contents[page].filter(visible);
  const headingText = workflows[S.config.editing_rule?.workflow || "MANUAL"];
  const head =
    heading(
      "คลังวิดีโอ",
      page === "edited"
        ? "เลือกคลิปเพื่อดูตัวอย่าง ดาวน์โหลด หรือเผยแพร่"
        : "หลังดาวน์โหลด · " + headingText,
      page === "edited"
        ? go("schedule", "จัดคิวลงคลิป", "soft")
        : automationButtons(),
    ) +
    tabs(links, page + suffix, "คลังวิดีโอ", "studio-tabs") +
    `<div class="video-toolbar simple-tools">${channelPicker(contents[page])}
     <label class="search-box">${icon("search", 17)}<input type="search" id="search-library" placeholder="ค้นหาชื่อ" aria-label="ค้นหาชื่อวิดีโอหรือคลิป"></label></div>`;
  const rows = shown
    .map((i) =>
      page === "downloaded"
        ? downloadItem(i)
        : page === "projects"
          ? projectLine(i)
          : outputTile(i),
    )
    .join("");
  const blank = filter
    ? empty(
        "downloads",
        "ไม่มีรายการจากช่องนี้",
        "เลือกช่องอื่นหรือดูทุกช่อง",
        go(page, "ดูทุกช่อง", "soft"),
      )
    : page === "edited"
      ? empty(
          "editing",
          "ยังไม่มีคลิปที่ตัดแล้ว",
          "เลือกไฮไลต์จากโปรเจกต์เพื่อเริ่มตัด",
          go("projects", "เลือกโปรเจกต์", "soft"),
        )
      : page === "projects"
        ? empty(
            "projects",
            "ยังไม่มีโปรเจกต์",
            "เลือกวิดีโอที่พร้อมตัดหรือนำเข้าไฟล์",
            go("downloaded", "เลือกวิดีโอ", "soft"),
          )
        : empty(
            "download",
            "ยังไม่มีวิดีโอใหม่พร้อมตัด",
            "วิดีโอที่นำไปตัดแล้วอยู่ในแท็บโปรเจกต์",
            go("feeds", "ดูช่องที่ติดตาม", "soft"),
          );
  return (
    head +
    `<div id="library-list" class="${rows && page === "edited" ? "output-grid" : "panel list-panel"}">${rows || blank}</div>
    <div id="no-match" class="panel" hidden>ไม่พบชื่อที่ค้นหา</div>` +
    (page === "downloaded" && missing.some(visible)
      ? downloadSection("ไม่พบไฟล์ต้นฉบับ", "fail", missing.filter(visible), "")
      : "")
  );
}
function filterLibrary() {
  const search = $("search-library");
  if (!search) return;
  const text = search.value.trim().toLocaleLowerCase();
  const rows = [...$("library-list").children];
  for (const row of rows)
    row.hidden = !row.textContent.toLocaleLowerCase().includes(text);
  const none = rows.every((row) => row.hidden);
  $("library-list").hidden = none;
  $("no-match").hidden = !none;
}
