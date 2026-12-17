const $ = (id) => document.getElementById(id);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (k) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        k
      ],
  );
const n = (x) => (x == null ? "—" : Number(x).toLocaleString("en-US"));
const date = (x) =>
  x
    ? new Date(x * 1000).toLocaleString("th-TH", {
        timeZone: "Asia/Bangkok",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
const path = {
  series:
    "M3 10h18v11H3zM3 10l-1-5 18-3 1 5zM8 4l4 4M15 3l4 4M10 13l5 2.5-5 2.5z",
  analytics: "M3 3v18h18M6 15l5-5 3 3 7-8m-6 0h6v6",
  down: "M6 9l6 6 6-6",
  publications: "M4 4h16v16H4zM8 15v-3m4 3V8m4 7v-5",
  transfer:
    "M2 4h13v10H2zM6 18h4m-2-4v4m10-9h4v12H12v-4m3 1h4M6 9h6m-3-3 3 3-3 3",
  affiliate:
    "M10 13a5 5 0 0 0 7 .2l3.5-3.5a5 5 0 0 0-7.1-7.1L11.5 5M14 11a5 5 0 0 0-7-.2l-3.5 3.5a5 5 0 0 0 7.1 7.1l2.4-2.5",
  copy: "M9 8h10q2 0 2 2v10q0 2-2 2H9q-2 0-2-2V10q0-2 2-2M3 16V4q0-2 2-2h10",
  menu: "M3 6h18M3 12h18M3 18h18",
  calendar:
    "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18M8 14h.5m3.5 0h.5m3.5 0h.5M8 17h.5m3.5 0h.5",
  upload: "M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  accounts:
    "M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2M18 6a3 3 0 0 1 0 6M20 15q2 1 2 4",
  refresh:
    "M20 5v5h-5M4 19v-5h5M5 9a7.5 7.5 0 0 1 14-2l1 3M4 14l1 3a7.5 7.5 0 0 0 14-2",
  search: "M17 17l4 4M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0",
  control: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  projects:
    "M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z",
  jobs: "M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1",
  feeds: "M4 4a16 16 0 0 1 16 16M4 11a9 9 0 0 1 9 9M5 19h.01M4 18h2v2H4z",
  browser: "M3 4h18v16H3zM3 9h18M6 6.5h.1M9 6.5h.1",
  settings: "M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z",
  editing:
    "M9 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M8.5 8.5 21 20M8.5 15.5 21 4",
  play: "M7 4l13 8-13 8z",
  downloads:
    "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM10 8l6 4-6 4z",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  done: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6",
  fail: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v6m0 4h.01",
  terminal: "M3 4h18v16H3zM7 9l3 3-3 3m6 0h4",
  pause: "M8 5v14m8-14v14",
  coins:
    "M4 7a8 3.5 0 1 0 16 0 8 3.5 0 1 0-16 0M4 7v10c0 5 16 5 16 0V7M4 12c0 5 16 5 16 0",
};
const icon = (k, size = 18) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path[k]}"/></svg>`;
const badge = (s, c = "") =>
  `<span class="pill ${c}"><i class="dot"></i>${esc(s)}</span>`;
const row = (label, value) =>
  `<div class="row"><span>${label}</span><b>${value}</b></div>`;
const button = (op, title, cls = "", ic = "") =>
  `<button class="${cls}" data-do="${op}">${ic ? icon(ic, 16) : ""}${title}</button>`;
const go = (id, label, cls = "") =>
  `<button class="${cls}" data-go="${id}">${label}</button>`;
const heading = (title, sub, actions = "") =>
  `<div class="sectiontitle heading"><div><h1 class="long">${esc(title)}</h1><p>${sub}</p></div><div class="actions">${actions}</div></div>`;
const card = (title, body, action = "") =>
  `<div class="panel"><div class="sectiontitle"><h2>${title}</h2>${action}</div>${body}</div>`;
const empty = (ic, title, sub, action = "") =>
  `<div class="empty"><div class="icon">${icon(ic, 24)}</div><h3>${title}</h3><p>${sub}</p>${action}</div>`;
const modes = ["ECONOMY", "BALANCED", "PREMIUM"];
const options = (list, sel) =>
  list
    .map((v) => `<option ${v === sel ? "selected" : ""}>${esc(v)}</option>`)
    .join("");
const names = {
  users: "จัดการผู้ใช้",
  home: "ภาพรวม",
  series: "สร้างวิดีโอ AI",
  analytics: "วิเคราะห์ช่อง",
  publications: "สรุปการอัปโหลด",
  transfer: "ย้ายเครื่อง",
  accounts: "บัญชีที่เชื่อมต่อ",
  affiliate: "ลิงก์ Affiliate",
  schedule: "จัดคิวลงคลิป",
  control: "Codex Control Center",
  projects: "โปรเจกต์",
  jobs: "คิวผลิตวิดีโอ",
  feeds: "ช่อง YouTube",
  videos: "วิดีโอที่พบ",
  downloads: "วิดีโอ",
  downloaded: "วิดีโอ / โหลดเสร็จแล้ว",
  editing: "วิดีโอ / คิวตัดต่อ",
  edited: "วิดีโอ / ตัดต่อเสร็จแล้ว",
  browser: "Browser MCP",
  new: "นำเข้าไฟล์",
  sample: "ตัวอย่างภาษาไทย",
  project: "รายละเอียดโปรเจกต์",
};
const states = {
  WAITING_FOR_TRANSCRIPT: "รอคำบรรยาย",
  WAITING_FOR_CODEX: "รอ Codex",
  WAITING_FOR_BUDGET: "รองบโทเคน",
  COMPLETED: "สำเร็จ",
  QUEUED: "รอคิว",
  FAILED: "ล้มเหลว",
  RUNNING: "กำลังทำงาน",
  CANCELLED: "ยกเลิกแล้ว",
};
const state = (s) =>
  badge(
    states[s] || s,
    s === "COMPLETED"
      ? "ok"
      : s === "FAILED"
        ? "bad"
        : s === "RUNNING"
          ? "purple"
          : s.startsWith("WAIT")
            ? "warn"
            : "",
  );
let section = "",
  S = {},
  page = "",
  pid = "",
  stamp = "",
  timer,
  epoch = 0,
  loading = false;
async function api(url, body) {
  const form = body instanceof FormData;
  const res = await fetch(
    "/api/" + url,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: {
            "X-Factory": "1",
            ...(form ? {} : { "Content-Type": "application/json" }),
          },
          body: form ? body : JSON.stringify(body),
        },
  ).catch(() => {
    throw Error(
      "ติดต่อเซิร์ฟเวอร์ Content Factory ไม่ได้ โปรดตรวจว่าโปรแกรมยังเปิดอยู่ แล้วลองอีกครั้ง",
    );
  });
  if (res.status === 401) {
    location.reload();
    throw Error("กรุณาเข้าสู่ระบบใหม่");
  }
  if (!res.ok && !res.headers.get("content-type")?.includes("application/json"))
    throw Error(
      "เซิร์ฟเวอร์ขัดข้อง (HTTP " + res.status + ") กรุณาดูบันทึกของโปรแกรม",
    );
  const r = await res.json();
  if (!res.ok) throw Error(r.error || r.detail?.[0]?.msg || "เกิดข้อผิดพลาด");
  return r;
}
function notify(s) {
  clearTimeout(timer);
  $("toast").textContent = s;
  $("toast").hidden = false;
  timer = setTimeout(() => ($("toast").hidden = true), 4800);
}
function dialog(title, body) {
  $("dt").textContent = title;
  $("modal").innerHTML = body;
  $("dialog").showModal();
  $("dialog").scrollTop = 0;
}
$("dismiss").onclick = () => $("dialog").close();
$("dialog").addEventListener("close", () => {
  if ($("network-panel")) $("modal").replaceChildren();
  const player = $("modal").querySelector(".library-player");
  if (player) {
    player.pause();
    player.remove();
  }
});
function stats(t = S.totals) {
  const pending = Object.entries(t)
    .filter(([k]) => k.startsWith("WAIT") || k === "QUEUED")
    .reduce((a, [k, v]) => a + v, 0);
  return (
    '<div class="grid">' +
    [
      ["กำลังทำงาน", t.RUNNING, "play", ""],
      ["รอดำเนินการ", pending, "time", "warn"],
      ["เสร็จสิ้น", t.COMPLETED, "done", "ok"],
      ["ล้มเหลว", t.FAILED, "fail", "bad"],
    ]
      .map(
        ([label, v, k, c]) =>
          `<div class="panel stat"><div class="stathead">${label}<span class="icon ${c}">${icon(k)}</span></div><strong>${n(v || 0)}</strong></div>`,
      )
      .join("") +
    "</div>"
  );
}
function progressBar(info) {
  if (!info) return "";
  const pct = info.percent;
  return `<div class="task-progress ${pct === 100 ? "finished" : ""}"><div><span>${esc(info.stage)}</span>${pct == null ? "" : `<b>${n(pct)}%</b>`}</div><progress max="100" ${pct == null ? "" : `value="${pct}"`} aria-label="${esc(info.stage)}"></progress></div>`;
}
function captionActions(p) {
  return `<div class="actions">${p.managed ? button("find_subtitles:" + p.id, "ค้นซับอีกครั้ง", "small soft") : ""}${button("transcript:" + p.id, "เพิ่มซับ", "small")}</div>`;
}
function queue(jobs) {
  const rows = jobs
    .map((j) => {
      const p = S.projects.find((x) => x.id === j.pid);
      const waiting = j.state === "WAITING_FOR_TRANSCRIPT";
      const preparing =
        waiting &&
        p?.kind === "PREPARE" &&
        ["QUEUED", "RUNNING"].includes(p.state);
      const act = [
        "QUEUED",
        "RUNNING",
        "WAITING_FOR_CODEX",
        "WAITING_FOR_BUDGET",
      ].includes(j.state)
        ? button("cancel:" + j.id, "ยกเลิก", "small")
        : j.state === "FAILED"
          ? button("retry:" + j.id, "ลองใหม่", "small")
          : waiting && p && !preparing
            ? captionActions(p)
            : "";
      const adjust =
        j.kind === "RENDER" && ["QUEUED", "FAILED"].includes(j.state)
          ? button("adjustRender:" + j.id, "ตั้งค่า", "small soft", "settings")
          : "";
      return `<tr><td>#${j.id}</td><td>${p ? go("project:" + p.id, esc(p.name), "link") : ["DOWNLOAD", "AUTO_IMPORT"].includes(j.kind) ? go(j.kind === "DOWNLOAD" ? "jobs:download" : "downloaded", esc((j.video_title || "วิดีโอ").slice(0, 40)), "link") : j.series_id ? go("series:" + esc(j.series_id), "สร้างวิดีโอ AI", "link") : j.kind === "INSIGHTS" ? go("analytics", "วิเคราะห์ช่อง YouTube", "link") : j.kind === "AFFILIATE" ? go("affiliate:matches", "เลือกลิงก์ Affiliate", "link") : j.kind === "YOUTUBE" ? go("schedule:picks", "ผลคัดคลิป", "link") : "ทดสอบ Codex"}<small>${esc(jobNames[j.kind] || j.kind)}</small>${renderJobInfo(j)}</td><td>${preparing ? badge("รอเตรียมข้อมูล", "purple") : state(j.state)}${progressBar(j.progress)}${waiting && j.due > 0 && !preparing ? `<small>ค้นซับอีกครั้ง ${date(j.due)} น.</small>` : ""}<small class="bad">${esc(j.error)}</small></td><td>${date(j.updated)}</td><td><div class="actions job-actions">${adjust}${act}</div></td></tr>`;
    })
    .join("");
  return rows
    ? `<div class="scroll"><table class="job-list"><thead><tr><th>ID</th><th>โปรเจกต์ / งาน</th><th>สถานะ / ความคืบหน้า</th><th>อัปเดต</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
    : '<div class="download-empty">ยังไม่มีงานในหมวดนี้</div>';
}
function control() {
  const { cli: c, config: f, usage: u, last, error } = S;
  const windows = S.limits
    .map((w) =>
      row(
        "ใช้แล้ว · " +
          (w.windowDurationMins === 10080
            ? "7 วัน"
            : w.windowDurationMins === 300
              ? "5 ชั่วโมง"
              : n(w.windowDurationMins) + " นาที"),
        esc(w.usedPercent) +
          "%" +
          (w.resetsAt ? "<small>รีเซ็ต " + date(w.resetsAt) + "</small>" : ""),
      ),
    )
    .join("");
  const t = S.tests[0];
  return (
    heading(
      "ตั้งค่า",
      "จัดการ Codex และการเชื่อมต่อเบราว์เซอร์",
      (!S.remote_access && S.user?.role === "admin"
        ? button("network:status", "เปิดจากอุปกรณ์อื่น", "soft", "transfer") : "") +
        button("settings", "โหมดและงบโทเคน", "", "settings") +
        button(
          f.paused || f.blocked ? "resume" : "pause",
          f.paused || f.blocked ? "ทำงานต่อ" : "พักคิว Codex",
          "primary",
          f.paused || f.blocked ? "play" : "pause",
        ),
    ) +
    settingTabs() +
    `<div class="panel summary"><div class="sectiontitle"><div class="identity"><span class="icon">${icon("terminal", 23)}</span><div><div class="line wrap"><h2>Codex CLI</h2>${badge(c.ready ? "พร้อมใช้งาน" : "ตรวจสอบ CLI", c.ready ? "ok" : "warn")}</div><p>${esc(c.version || "ไม่พบโปรแกรม")} &nbsp;·&nbsp; ${c.login ? "เข้าสู่ระบบ ChatGPT แล้ว" : "ยังไม่ได้ล็อกอิน"} &nbsp;·&nbsp; ${esc(f.model || "—")}</p></div></div><div class="actions">${button("test", "ทดสอบ Codex", "", "play")}${button("refresh", "ตรวจสถานะใหม่", "", "time")}</div></div></div>` +
    `<details class="panel system-stats" data-keep="stats"><summary>สถิติงานทั้งหมด</summary>${stats()}</details>` +
    '<div class="grid split">' +
    card(
      "การใช้โทเคน",
      `<div class="twin"><div><small>วันนี้</small><div class="metric">${n(u.today || 0)}</div></div><div><small>สัปดาห์นี้</small><div class="metric">${n(u.week || 0)}</div></div></div>` +
        row("เฉลี่ยต่อโปรเจกต์", n(u.per_project)) +
        row("เฉลี่ยต่อไฮไลต์", n(u.per_highlight)) +
        row("Cache hit rate", u.hit_rate == null ? "—" : u.hit_rate + "%") +
        row(
          "งบปกติ / Premium",
          [f.normal, f.premium].map((x) => (x ? n(x) : "ไม่จำกัด")).join(" / "),
        ) +
        `<p>เฉพาะงานในโปรแกรมนี้ · นับ input + output${u.missing ? " · ขาดข้อมูล " + n(u.missing) + " คำขอ" : ""}</p>`,
      badge(f.mode, "purple"),
    ) +
    card(
      "การเชื่อมต่อ",
      row("โหมดเริ่มต้น", esc(f.mode)) +
        row("โมเดลที่ทดสอบผ่าน", esc(f.verified || "ยังไม่ได้ทดสอบในระบบ")) +
        row(
          "Playwright MCP",
          badge(
            S.browser ? "เชื่อมต่อแล้ว" : "ไม่ได้เชื่อมต่อ",
            S.browser ? "ok" : "",
          ),
        ) +
        row("FFmpeg / FFprobe", S.media ? "พร้อมใช้งาน" : "ไม่พบ") +
        row("รูปแบบที่ CLI รองรับ", esc(c.formats?.join(" · "))) +
        (windows || row("ขีดจำกัดการใช้งาน", "ไม่มีข้อมูล")) +
        "<p>ตรวจสถานะล่าสุด " +
        date(S.checked) +
        "</p>",
      button("info", "รายละเอียด", "link"),
    ) +
    "</div>" +
    card(
      "ประวัติการเรียก Codex",
      row(
        "คำขอล่าสุด",
        last
          ? date(last.ts) +
              " · " +
              esc(last.model) +
              " · " +
              n(last.tokens) +
              " tokens"
          : "—",
      ) +
        row(
          "ข้อผิดพลาดล่าสุด",
          error ? esc(error.error) + " · " + date(error.updated) : "—",
        ),
      t ? button("result", "ผลทดสอบล่าสุด", "soft") : "",
    )
  );
}
function createForm() {
  const auto = S.config.editing_rule?.workflow === "AUTO";
  return (
    heading(
      "นำเข้าไฟล์",
      "เลือกวิดีโอหรือบทถอดเสียงเพื่อสร้างโปรเจกต์",
      go("sample", "ดูตัวอย่าง", "soft"),
    ) +
    `<form id="create" class="panel">${auto ? '<p class="rule-scope">ตัดอัตโนมัติตามเกณฑ์ที่บันทึกไว้ เมื่อตรวจคลิปครบจะลบเฉพาะสำเนาวิดีโอในระบบ ไฟล์ในเครื่องของคุณยังอยู่</p>' : ""}<div class="grid two"><label>วิดีโอต้นฉบับ<input type="file" name="video" accept="video/*,.mkv,.mov,.webm"></label><label>คำบรรยาย SRT หรือ VTT · UTF-8<input type="file" name="subtitle" accept=".srt,.vtt"></label></div>
 <label>บทถอดเสียงจากเจ้าของวิดีโอ<textarea name="owner" placeholder="วางข้อความทีละช่วง หรือวางบทถอดเสียงพร้อมเวลา"></textarea><small>เลือกซับที่อัปโหลดก่อนซับในวิดีโอ แล้วจึงใช้ข้อความนี้ · หากไม่มีเวลาจะวางแผนตามบรรทัดและรอซับก่อนเรนเดอร์</small></label>
 <div class="grid two"><label>โหมดประมวลผล<select name="mode">${options(modes, S.config.mode)}</select></label><label>จำนวนไฮไลต์ที่ต้องการ<input type="number" name="count" min="1" max="12" value="${auto ? S.config.editing_rule.count : 3}" ${auto ? "readonly" : ""}></label></div>
 <details><summary>ระบุแนวทางการตัดต่อเพิ่มเติม</summary><label>แนวทางการตัดต่อ<textarea maxlength="1500" name="prefs" placeholder="เช่น เปิดคลิปด้วยคำถาม เน้นประโยคสั้น ใช้ซับสีเหลือง"></textarea></label></details>
 <div class="sectiontitle"><small>Economy ใช้ข้อความ · Balanced สูงสุด 3 ภาพ · Premium สูงสุด 7 ภาพ</small><button class="primary">สร้างและเข้าคิว →</button></div></form>`
  );
}
function clips(plan, canRender = false, p = null) {
  const done = new Set(
    p?.outputs.filter((o) => o.revision === p.revision).map((o) => o.index),
  );
  return (
    '<div class="panel list-panel">' +
    plan.highlights
      .map((h, i) => {
        const range =
          h.start == null
            ? "บรรทัด " + h.first_id + " – " + h.last_id
            : durationLabel(Math.floor(h.start)) +
              " – " +
              durationLabel(Math.ceil(h.end));
        const active =
          p &&
          S.jobs.find(
            (j) =>
              j.pid === p.id &&
              j.kind === "RENDER" &&
              j.revision === p.revision &&
              j.clip_index === i &&
              runningJob(j),
          );
        return `<section class="highlight-line long">
    <div class="highlight-head"><span class="highlight-index">${String(i + 1).padStart(2, "0")}</span>
    <div><strong>${esc(h.title)}</strong><small>${range} · ${n(h.score)}/100 คะแนน${done.has(i) ? " · ตัดแล้ว" : ""}</small></div>
    ${active ? go("jobs:editing", states[active.state], "small soft") : canRender ? button("render:" + i, done.has(i) ? "ตัดอีกครั้ง" : "ตัดคลิป", "small soft", "editing") : ""}</div>
    <details data-keep="highlight-${i}"><summary>ดูเหตุผลและแผนตัดต่อ</summary>
    ${[
      ["เหตุผล", h.reason],
      ["ฮุก", h.hook],
      ["ข้อความปก", h.cover_text.join(" · ")],
      ["SEO", h.seo_title],
      ["แคปชัน", h.caption],
      ["แฮชแท็ก", h.hashtags.join(" ")],
      ["โครงเรื่อง", h.story],
      ["ตัดต่อ", h.editing],
      ["เฟรม / ซูม", h.framing + " / " + h.zoom],
      ["รูปแบบซับ", h.subtitle_style],
      ["คำสำคัญ", h.keywords.join(", ")],
      [
        "แก้คำ",
        h.corrections.map((c) => c.id + " " + c.text).join(", ") || "—",
      ],
      ["คุณภาพ", h.quality_review],
      ["Affiliate", h.affiliate],
    ]
      .map(([l, v]) => row(l, esc(v)))
      .join("")}
    ${button("json:" + i, "ดู JSON", "small")}</details></section>`;
      })
      .join("") +
    "</div>"
  );
}
let currentPlan;
async function detail() {
  const id = pid;
  const p = await api("project/" + id);
  if (page !== "project" || pid !== id) return "";
  const s = S.projects.find((x) => x.id === id);
  if (!s) throw Error("ไม่พบโปรเจกต์");
  currentPlan = p.plan;
  currentProject = p;
  const source = S.downloads.find(
    (i) => i.project === id && i.state === "COMPLETED",
  );
  const can = p.video && p.timed && !p.cleaned_at && (!p.managed || source);
  const key = "project:" + p.id;
  const results = S.rendered.filter((c) => c.project === p.id);
  const showResults =
    section === "results" || (!section && p.cleaned_at && results.length);
  const navItems = [
    [key + ":plan", "ไฮไลต์", p.plan?.highlights.length || 0],
    [key + ":results", "ไฟล์ที่ตัดแล้ว", results.length],
  ];
  const intro =
    go("projects", "← โปรเจกต์ทั้งหมด", "link back-link") +
    heading(
      p.name,
      [
        p.meta.duration ? durationLabel(p.meta.duration) : "",
        p.mode,
        p.source || "รอบทถอดเสียง",
      ]
        .filter(Boolean)
        .map(esc)
        .join(" · "),
      p.plan && can && !showResults
        ? button("render:-1", "ตัดทุกไฮไลต์", "primary", "editing")
        : "",
    );
  const waiting = s.state === "WAITING_FOR_TRANSCRIPT",
    busy = runningJob(s);
  const status =
    waiting || busy || s.state === "FAILED" || s.state.startsWith("WAIT")
      ? `<div class="panel status-line"><div>${state(s.state)} ${esc(s.error || jobNames[s.kind])}${progressBar(s.progress)}${waiting ? "<p>เพิ่มไฟล์ SRT หรือ VTT ที่มีเวลา เพื่อหาไฮไลต์และตัดคลิป</p>" : ""}</div>${waiting ? captionActions(s) : go("jobs:editing", "ดูคิว", "soft small")}</div>`
      : "";
  const note = p.cleaned_at
    ? "ลบต้นฉบับเมื่อ " + date(p.cleaned_at) + " น."
    : p.managed || p.auto_upload
      ? "ระบบจะลบต้นฉบับในระบบเมื่อตัดครบและตรวจไฟล์ผ่าน"
      : "";
  const warning =
    p.cleanup_error ||
    source?.cleanup_error ||
    (p.managed && !source && !p.cleaned_at ? "ไม่พบไฟล์ต้นฉบับในเครื่อง" : "");
  const info = warning
    ? `<div class="banner">${esc(warning)}</div>`
    : note
      ? `<small class="source-note">${esc(note)}</small>`
      : "";
  const tabbar = tabs(
    navItems,
    key + (showResults ? ":results" : ":plan"),
    "ข้อมูลโปรเจกต์",
  );
  if (showResults)
    return (
      intro +
      status +
      tabbar +
      info +
      (results.length
        ? `<div class="panel list-panel">${results
            .map((c) => {
              const base = "/files/" + id + "/" + c.path + "/";
              return `<div class="edited-row"><button class="clip-cover" data-do="watch:${c.job}" aria-label="เล่น ${esc(c.title)}"><img loading="lazy" alt="" src="${base}cover.jpg"><span>${icon("play")}</span></button>
      <div class="video-title"><strong>${esc(c.title)}</strong><small>${esc(renderLabel(c.render))} · ${date(c.finished)} น. · #${c.job}</small>
      ${uploadBar(c.job)}<div class="actions assets">${[
        ["cover.jpg", "ภาพปก"],
        ["sub.srt", "คำบรรยาย"],
        ["plan.json", "แผน JSON"],
      ]
        .map(
          ([file, label]) => `<a download href="${base + file}">${label}</a>`,
        )
        .join("")}</div></div>
      <div class="video-action"><a class="button soft small" download="${esc(c.title)}.mp4" href="${base}clip.mp4">${icon("download", 15)} รับ MP4</a>${button("deleteClip:" + c.job, "ลบคลิป", "link small bad")}</div></div>`;
            })
            .join("")}</div>`
        : empty(
            "editing",
            "ยังไม่มีไฟล์ที่ตัดแล้ว",
            "ดูแผนและเลือกช่วงที่ต้องการตัด",
            go(key + ":plan", "ดูไฮไลต์", "soft"),
          ))
    );
  const tools = !p.cleaned_at
    ? `<div class="actions project-tools">
    ${source ? `<a class="button small" href="/downloads/${source.id}" download>รับต้นฉบับ</a>` : ""}
    ${!busy && p.video && (source || !p.managed) ? button(source ? "deleteSource:" + source.id : "deleteUpload:" + p.id, "ลบต้นฉบับ", "small link bad") : ""}
    ${!waiting && !busy ? button("transcript", "อัปโหลดซับ", "small") : ""}
    ${p.plan && p.timed && !busy ? button("more", "หาไฮไลต์เพิ่ม", "small") : ""}
  </div>`
    : "";
  const chat =
    p.plan && !p.cleaned_at
      ? `<details class="panel chat-plan" data-keep="edit"><summary>แก้แผนกับ Codex</summary>
  ${p.history.map((v) => row("รุ่น " + v.revision, esc(v.request))).join("")}
  <form id="edit"><label><textarea name="text" placeholder="เช่น เปลี่ยนฮุกแรกให้กระชับขึ้น และลดการซูม" required maxlength="1500"></textarea></label><div class="actions"><button class="primary">ส่งคำขอแก้ไข</button>${p.mode === "PREMIUM" ? '<button data-do="review" type="button">ตรวจคุณภาพเพิ่มเติม</button>' : ""}</div></form></details>`
      : "";
  return (
    intro +
    status +
    tabbar +
    info +
    tools +
    (p.selection
      ? `<p class="rule-note">${esc(selectionText(p.selection))}</p>`
      : "") +
    chat +
    (p.plan
      ? clips(p.plan, can, p)
      : status
        ? ""
        : empty(
            "time",
            "ยังไม่มีแผนไฮไลต์",
            "ตรวจสอบสถานะงานเพื่อดำเนินการต่อ",
            go("jobs:editing", "เปิดคิวงาน", "soft"),
          ))
  );
}
function browserView() {
  return (
    heading(
      "ตั้งค่า",
      "Chrome สำหรับระบบแยกโปรไฟล์จากเบราว์เซอร์ส่วนตัว · ใช้เฉพาะเว็บไซต์ที่ได้รับอนุญาต",
      badge(
        S.browser ? "เชื่อมต่อแล้ว" : "ยังไม่เชื่อมต่อ",
        S.browser ? "ok" : "",
      ),
    ) +
    settingTabs() +
    `<div class="panel"><form id="navigate"><label>เว็บไซต์<input name="url" type="url" placeholder="https://" required></label><div class="actions"><button class="primary">เปิดเว็บไซต์</button></div></form>
 <div class="divider"></div><div class="actions">${[
   ["test", "ทดสอบ MCP"],
   ["list", "รายการแท็บ"],
   ["new", "แท็บใหม่"],
   ["snapshot", "อ่านหน้า"],
   ["screenshot", "ภาพหน้าจอ"],
   ["disconnect", "ตัดการเชื่อมต่อ"],
 ]
   .map(([k, v]) => button("browser:" + k, v))
   .join("")}</div>
 <div class="grid two"><div><label>หมายเลขแท็บ<input type="number" min="0" id="tab" value="0"></label><div class="actions">${button("browser:select", "เลือกแท็บ")}${button("browser:close", "ปิดแท็บ")}</div></div><div><label>Element ref จากการอ่านหน้า<input id="ref" placeholder="e12"></label><label>ข้อความ<input id="value" autocomplete="off"></label><div class="actions">${button("browser:fill", "กรอกข้อมูล")}${button("browser:click", "คลิก")}</div></div></div>
 <pre id="snapshot"></pre><img id="shot" alt="" hidden></div>`
  );
}
function feedClock(ts) {
  return new Date(ts * 1000).toLocaleTimeString("th-TH", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
function updateCountdowns() {
  if (page === "jobs" && pid === "download") {
    for (const el of document.querySelectorAll("[data-loading-since]")) {
      const elapsed = Math.max(
        0,
        Math.floor(Date.now() / 1000) - Number(el.dataset.loadingSince),
      );
      el.textContent = "ใช้เวลา " + (durationLabel(elapsed) || "00:00");
    }
  }
  if (page !== "feeds") return;
  for (const el of document.querySelectorAll("[data-next-check]")) {
    const seconds = Math.max(
      0,
      Math.ceil(Number(el.dataset.nextCheck) - Date.now() / 1000),
    );
    el.textContent = seconds
      ? [Math.floor(seconds / 60), seconds % 60]
          .map((x) => String(x).padStart(2, "0"))
          .join(":")
      : "รอตรวจ";
    el.classList.toggle("waiting", !seconds);
  }
}
setInterval(updateCountdowns, 1000);

function feedCheck(label, result, detail) {
  const style = result === true ? "ok" : result === false ? "bad" : "muted";
  return `<li class="${style}">${icon(result === true ? "done" : result === false ? "fail" : "time", 17)}
    <span>${label}</span><b>${esc(detail)}</b></li>`;
}

function feedCard(f) {
  const resolved = f.channel.startsWith("UC");
  const busy = Boolean(f.checking || !f.next_check);
  const stage = busy ? "" : f.stage;
  const backup = stage === "uploads";
  const readable = stage === "ok" || backup;
  const connected = stage === "ok" || stage === "parse";
  const rssFailed = stage === "fetch" || backup;
  const url =
    "https://www.youtube.com/" +
    (resolved ? "channel/" : "") +
    encodeURIComponent(f.channel);
  const checks =
    feedCheck(
      "ระบุ Channel ID",
      resolved ? true : stage === "resolve" ? false : null,
      resolved ? "พบรหัสช่อง" : stage === "resolve" ? "ไม่พบรหัส" : "รอตรวจ",
    ) +
    feedCheck(
      "ฟีด YouTube (RSS)",
      connected ? true : rssFailed ? false : null,
      connected || rssFailed
        ? f.http
          ? "HTTP " + f.http
          : "เชื่อมต่อไม่ได้"
        : "รอตรวจ",
    ) +
    (backup ? feedCheck("รายการอัปโหลดสำรอง", true, "HTTP 200") : "") +
    feedCheck(
      "อ่านรายการวิดีโอ",
      readable ? true : stage === "parse" ? false : null,
      readable
        ? f.entries
          ? n(f.entries) + " รายการ · ใหม่ " + n(f.added)
          : "ฟีดว่าง"
        : stage === "parse"
          ? "อ่านไม่ได้"
          : "รอตรวจ",
    );
  const schedule = !S.feed_monitor
    ? "ระบบตรวจหยุดอยู่"
    : f.checking
      ? "กำลังตรวจช่อง"
      : !f.next_check
        ? "รอเข้าตรวจ"
        : "ตรวจอีกใน (นาที:วินาที)";
  const active = S.feed_monitor && !busy;
  return `<section class="panel channel-card">
    <div class="sectiontitle">
      <div class="identity">
        <span class="youtube-mark"><svg width="24" height="20" viewBox="0 0 24 20" aria-hidden="true"><rect x="0" y="2" width="24" height="16" rx="5" fill="#e83439"/><path d="M10 6.4 L16 10 L10 13.6Z" fill="white"/></svg></span>
        <div class="long"><div class="line wrap"><h2><a href="${url}" target="_blank" rel="noopener noreferrer">${esc(f.name || f.handle || f.channel)}</a></h2>
          ${busy ? badge(f.checking ? "กำลังตรวจ" : "รอตรวจ", "purple") : readable ? badge(backup ? "อ่านได้จากรายการอัปโหลดสำรอง" : "อ่านช่องได้", "ok") : badge("อ่านช่องไม่ได้", "bad")}</div>
          <small>${f.handle && resolved ? esc(f.handle) + " · " : ""}${esc(f.channel)}</small>
        </div>
      </div>
      <div class="actions">${resolved ? go("videos:" + f.channel, "ดูวิดีโอ", "small") : ""}${busy ? '<button class="small" disabled>รอผลตรวจ</button>' : button("check:" + f.channel, "ตรวจตอนนี้", "small soft", "feeds")}</div>
    </div>
    <div class="channel-time"><span>${icon("time", 15)} ${schedule} ${active ? `<strong role="timer" aria-label="เวลาถึงรอบตรวจถัดไป" data-next-check="${f.next_check}"></strong> · ${feedClock(f.next_check)} น.` : ""}</span><small>ล่าสุด ${f.last ? date(f.last) + " น." : "ยังไม่ได้ตรวจ"}</small></div>
    <details data-keep="feed-${esc(f.channel)}"><summary>ตรวจสอบการเชื่อมต่อ${readable ? " · " + n(f.entries || 0) + " วิดีโอ" : ""}</summary><ul class="feed-checks">${checks}</ul>
    <small>สถานะ MCP · ${S.browser ? "เชื่อมต่อแล้ว" : "ไม่ได้เชื่อมต่อ"} · การอ่านฟีดทำงานแยกจากเบราว์เซอร์</small>
    ${button("remove:" + f.channel, "เลิกติดตาม", "link small bad")}</details>
    ${!busy && f.error ? `<div class="feed-error" role="alert">${esc(f.error)}${f.success ? " · อ่านสำเร็จล่าสุด " + date(f.success) + " น. รายการเดิมยังอยู่" : ""}</div>` : ""}
  </section>`;
}
function ruleSummary(r) {
  if (r.minimum && r.maximum)
    return "ความยาว " + n(r.minimum) + "–" + n(r.maximum) + " นาที";
  if (r.minimum) return "ความยาวตั้งแต่ " + n(r.minimum) + " นาที";
  if (r.maximum) return "ความยาวไม่เกิน " + n(r.maximum) + " นาที";
  return "ทุกความยาว · รอให้จบการถ่ายทอดก่อน";
}
function ruleValues(form) {
  const v = Object.fromEntries(new FormData(form));
  return {
    ...v,
    enabled: v.enabled === "yes",
    minimum: Number(v.minimum),
    maximum: Number(v.maximum),
  };
}
function editRule() {
  const r = S.config.download_rule || {};
  dialog(
    "ตั้งเกณฑ์ดาวน์โหลดทุกช่อง",
    `<form id="rule">
    <p class="rule-scope">${icon("feeds", 17)} ใช้กับทุกช่องที่ติดตาม (${n(S.feeds.length)} ช่อง) และช่องที่จะเพิ่มในอนาคต</p>
    <label>ดาวน์โหลดอัตโนมัติ<select name="enabled"><option value="no">ปิด · พักการเข้าคิวใหม่</option><option value="yes" ${r.enabled !== false ? "selected" : ""}>เปิด · เข้าคิวทันทีเมื่อผ่านเกณฑ์</option></select></label>
    <div class="rule-times">${[
      ["minimum", "ขั้นต่ำ"],
      ["maximum", "สูงสุด"],
    ]
      .map(
        ([key, text]) =>
          `<label>ความยาว${text} (นาที)<input type="number" name="${key}" min="0" max="1440" required value="${r[key] || 0}"><small>0 คือไม่จำกัด</small></label>`,
      )
      .join("")}</div>
    <div class="rule-preview" aria-live="polite"><strong id="rule-count"></strong><small id="rule-new"></small></div>
    <p>เมื่อเปิดและบันทึก ระบบจะเข้าคิวทั้งคลิปเดิมและคลิปใหม่ที่ผ่านเกณฑ์จากทุกช่อง การปิดจะไม่ยกเลิกงานในคิว</p>
    <div class="actions right"><button type="button" data-do="closeRule">ยกเลิก</button><button class="primary">บันทึกเกณฑ์ทุกช่อง</button></div></form>`,
  );
  const form = $("rule"),
    count = $("rule-count"),
    next = $("rule-new");
  let seq = 0,
    timer;
  function preview() {
    const current = ++seq;
    clearTimeout(timer);
    count.textContent = "กำลังตรวจเกณฑ์…";
    next.textContent = "";
    timer = setTimeout(async () => {
      try {
        const values = ruleValues(form);
        const result = await api("feed/rule?preview=true", values);
        if (current !== seq) return;
        count.textContent =
          "เข้าเกณฑ์ " +
          n(result.eligible) +
          " จาก " +
          n(result.total) +
          " คลิปทั้งหมด";
        next.textContent =
          "ยังไม่เคยเข้าคิว " +
          n(result.new) +
          " คลิป · " +
          (!values.enabled
            ? "พักการเข้าคิวใหม่"
            : !S.downloader
              ? "ไม่พบเครื่องมือดาวน์โหลด"
              : "เมื่อบันทึกจะเพิ่ม " + n(result.new) + " งาน");
      } catch (e) {
        if (current === seq) count.textContent = e.message;
      }
    }, 180);
  }
  form.oninput = preview;
  preview();
}
async function showLog(before = 0) {
  const events = await api(
    "download-log?channel=" +
      encodeURIComponent(videoFilter()) +
      "&before=" +
      Number(before),
  );
  const names = {
    QUEUED: "เข้าคิว",
    RUNNING: "เริ่มดาวน์โหลด",
    COMPLETED: "ดาวน์โหลดแล้ว",
    CANCELLED: "ยกเลิก",
    FAILED: "ล้มเหลว",
    PROJECT: "เชื่อมโปรเจกต์",
    CLEANED: "ตัดครบ · ลบต้นฉบับแล้ว",
    KEPT: "เก็บต้นฉบับไว้",
    REMOVED: "ลบต้นฉบับเอง",
  };
  const body =
    events
      .map(
        (e) =>
          `<div class="log-entry"><div class="line wrap">${badge(names[e.event] || e.event, ["CLEANED", "COMPLETED"].includes(e.event) ? "ok" : ["FAILED", "KEPT"].includes(e.event) ? "bad" : "")}<small>${date(e.ts)} น. · ${e.automatic ? "อัตโนมัติ" : "เลือกเอง"}</small></div><b>${esc(e.title)}</b><small>${esc(e.video)}${e.detail ? " · " + esc(e.detail) : ""}</small></div>`,
      )
      .join("") || "<p>ยังไม่มีประวัติการดาวน์โหลด</p>";
  if (!before)
    dialog(
      "ประวัติดาวน์โหลด" + (videoFilter() ? " · ช่องที่เลือก" : " · ทุกช่อง"),
      "",
    );
  $("older")?.remove();
  $("modal").insertAdjacentHTML(
    "beforeend",
    body +
      (events.length === 50
        ? `<div id="older">${button("log:" + events.at(-1).id, "ดูรายการก่อนหน้า", "small")}</div>`
        : ""),
  );
}
function feedHeader() {
  const r = S.config.download_rule,
    channel = videoFilter();
  const key = "videos" + (channel ? ":" + channel : "");
  return `<div id="feed-header">${heading("ช่อง YouTube", "ติดตามช่องต้นทางและตรวจคลิปใหม่ทุก " + n(S.feed_interval / 60) + " นาที", button("rule", "ตั้งเกณฑ์ดาวน์โหลด", "", "settings"))}
    ${tabs(
      [
        ["feeds", "ช่องที่ติดตาม", S.feeds.length],
        [key, "วิดีโอที่พบ", S.video_count],
      ],
      page === "feeds" ? "feeds" : key,
      "ช่อง YouTube",
    )}
    <div class="feed-rule"><div id="feed-monitor">${feedMonitor()}</div><small>${r ? (r.enabled ? "ดาวน์โหลดอัตโนมัติ" : "พักการดาวน์โหลด") + " · " + esc(ruleSummary(r)) : "ยังไม่ได้ตั้งเกณฑ์ดาวน์โหลด"}</small></div>
  </div>`;
}
function feedResults() {
  return S.feeds.map(feedCard).join("");
}
function durationLabel(seconds) {
  if (seconds == null) return "—";
  seconds = Math.max(0, Math.floor(seconds));
  const h = Math.floor(seconds / 3600),
    m = Math.floor(seconds / 60) % 60,
    s = seconds % 60;
  return (h ? [h, m, s] : [m, s])
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}
function videoFilter() {
  const channel = page === "jobs" ? section : pid;
  return S.feeds.some((f) => f.channel === channel) ||
    S.downloads.some((i) => i.channel === channel)
    ? channel
    : "";
}
function channelPicker(rows) {
  const channels = new Map(
    S.feeds
      .filter((f) => f.channel.startsWith("UC"))
      .map((f) => [f.channel, f.name || f.handle || f.channel]),
  );
  if (libraryPages.includes(page) || page === "jobs") {
    for (const i of S.downloads)
      if (i.channel && !channels.has(i.channel))
        channels.set(i.channel, i.channel_name);
  }
  const counts = new Map();
  for (const i of rows) {
    if (i.channel && !channels.has(i.channel))
      channels.set(i.channel, i.channel_name);
    counts.set(i.channel, (counts.get(i.channel) || 0) + 1);
  }
  const filter = videoFilter();
  const countText = (key) =>
    page === "jobs"
      ? ""
      : " (" + n(key ? counts.get(key) || 0 : rows.length) + ")";
  return `<label for="video-channel">${["editing", "edited"].includes(page) ? "ช่องต้นทาง" : "ช่อง YouTube"}<select id="video-channel">
    <option value="">ทั้งหมด${countText()}</option>
    ${[...channels].map(([id, name]) => `<option value="${esc(id)}" ${id === filter ? "selected" : ""}>${esc(name)}${countText(id)}</option>`).join("")}
  </select></label>`;
}
function videoStatus(i) {
  const lookup = {
    QUEUED: ["รอคิว", "warn"],
    RUNNING: ["กำลังดาวน์โหลด", "purple"],
    COMPLETED: ["ดาวน์โหลดแล้ว", "ok"],
    FAILED: ["ดาวน์โหลดไม่สำเร็จ", "bad"],
    CANCELLED: ["ยกเลิกแล้ว", ""],
    MISSING: ["ไม่พบไฟล์ · ไม่โหลดซ้ำ", "bad"],
    CLEANED: ["เคยโหลด · ลบต้นฉบับแล้ว", "ok"],
  };
  if (i.broadcast && !i.state)
    return badge(
      i.broadcast === "LIVE" ? "กำลังถ่ายทอดสด" : "รอถ่ายทอดสด",
      "warn",
    );
  return badge(
    ...(lookup[i.state] || [
      i.rule_status || "รอตรวจเกณฑ์",
      i.rule_status === "ผ่านเกณฑ์" ? "ok" : "",
    ]),
  );
}
const videoLink = (i) =>
  `<a href="https://www.youtube.com/watch?v=${i.id}" target="_blank" rel="noopener noreferrer">${esc(i.title)} <span aria-hidden="true">↗</span></a>`;
const videoLength = (i) =>
  `<span class="video-duration">${icon("time", 14)} ${i.duration ? durationLabel(i.duration) : i.broadcast ? "—" : i.metadata_at ? "ไม่ทราบ" : "กำลังอ่าน"}</span>`;
function discoveryStatus(i) {
  const link = i.project
    ? "project:" + i.project
    : i.state === "COMPLETED"
      ? "downloaded:" + i.channel + ":" + i.id
      : ["RUNNING", "QUEUED", "FAILED", "CANCELLED"].includes(i.state)
        ? "jobs:download:" + i.channel
        : "";
  const status = videoStatus(i);
  return link
    ? `<a class="status-link" href="#${esc(link)}" title="${i.project ? "เปิดโปรเจกต์" : i.state === "COMPLETED" ? "ดูต้นฉบับ" : "ดูคิวดาวน์โหลด"}">${status} ›</a>`
    : status;
}
function videoGroup(channel, items) {
  return `<section class="panel video-group">
    <div class="sectiontitle">
      <div class="identity"><div class="youtube-mark">${icon("play", 19)}</div><div>
        <h2>${esc(channel.name || channel.handle || channel.channel)}</h2>
        <small>${n(items.length)} วิดีโอ</small>
      </div></div>
    </div>
    <div class="video-labels"><span>วิดีโอ / เวลาเผยแพร่</span><span>ความยาว</span><span>สถานะ</span></div>
    ${items
      .map(
        (i) => `<div class="video-row" data-video="${i.id}">
      <div class="video-title">${videoLink(i)}
        <small>${i.published ? "เผยแพร่" : "พบเมื่อ"} ${date(i.published || i.ts)} น.</small>
      </div>${videoLength(i)}
      <div class="video-state">${discoveryStatus(i)}</div>
    </div>`,
      )
      .join("")}
  </section>`;
}
function videoView() {
  const filter = videoFilter(),
    byChannel = new Map();
  for (const i of S.inbox) {
    if (filter && i.channel !== filter) continue;
    if (!byChannel.has(i.channel)) byChannel.set(i.channel, []);
    byChannel.get(i.channel).push(i);
  }
  const groups = S.feeds
    .filter((f) => byChannel.has(f.channel))
    .map((f) => videoGroup(f, byChannel.get(f.channel)))
    .join("");
  return (
    feedHeader() +
    `<div class="panel video-toolbar">${channelPicker(S.inbox)}<small>${icon("time", 15)} เข้าเกณฑ์ทุกช่อง ${n(S.eligibility.eligible)} จาก ${n(S.eligibility.total)} คลิป</small></div>` +
    (S.downloader
      ? ""
      : '<div class="banner">ต้องมี yt-dlp, FFmpeg และ FFprobe เพื่อดาวน์โหลด</div>') +
    (groups ||
      '<div class="panel">' +
        empty(
          "feeds",
          "ยังไม่พบวิดีโอ",
          "ตรวจสถานะฟีดหรือเพิ่มช่องที่ต้องการติดตาม",
          go("feeds", "ช่องที่ติดตาม", "soft"),
        ) +
        "</div>")
  );
}
const workflows = {
  MANUAL: "กดนำไปตัดเอง",
  REVIEW: "หาไฮไลต์อัตโนมัติ แล้วรอตรวจแผน",
  AUTO: "หาไฮไลต์และตัดอัตโนมัติ",
};
function selectionText(s) {
  const count = `ผ่านเกณฑ์ ${n(s.eligible)} จาก ${n(s.total)} ไฮไลต์`;
  if (!s.eligible)
    return (
      count +
      " · เก็บแผนทั้งหมดไว้ให้ตรวจ หากกดเรนเดอร์จะใช้ช่วงที่ไม่ผ่านเกณฑ์"
    );
  return count + (s.automatic ? " · ส่งเข้าคิวตัดอัตโนมัติแล้ว" : "");
}
function workflowValue(fields) {
  return fields.autoHighlights.checked
    ? fields.autoRender.checked
      ? "AUTO"
      : "REVIEW"
    : "MANUAL";
}
function cutSettings() {
  const data = S;
  const r = data.config.editing_rule || {
    workflow: "MANUAL",
    count: 3,
    minimum: 30,
    maximum: 90,
    score: 75,
  };
  const existing = data.downloads.filter(
    (i) => i.state === "COMPLETED" && !i.project && !importing(i),
  ).length;
  dialog(
    "ตั้งค่าการตัดต่อ",
    `<form id="cut-rule">
   <div class="option-pages"><button type="button" data-pane="highlights">เกณฑ์ไฮไลต์</button><button type="button" data-pane="output">รูปแบบวิดีโอ</button></div>
   <p class="rule-scope">${icon("downloads", 17)} ใช้กับโปรเจกต์ใหม่จากทุกช่อง · งานที่อยู่ในคิวจะใช้ค่าเดิม</p>
   <section id="cut-highlights">
   ${checkOption("autoHighlights", "หาไฮไลต์อัตโนมัติหลังดาวน์โหลด", r.workflow !== "MANUAL")}
   ${checkOption("autoRender", "ตัดอัตโนมัติทุกช่วงที่ผ่านเกณฑ์", r.workflow === "AUTO")}
   <div class="rule-times">${[
     ["count", "จำนวนไฮไลต์สูงสุด", 1, 12],
     ["score", "คะแนนขั้นต่ำ (เต็ม 100)", 0, 100],
     ["minimum", "สั้นสุด (วินาที)", 1, 3600],
     ["maximum", "ยาวสุด (วินาที)", 1, 3600],
   ]
     .map(
       ([key, label, min, max]) =>
         `<label>${label}<input type="number" name="${key}" min="${min}" max="${max}" value="${r[key]}" required></label>`,
     )
     .join("")}</div>
   <label>แนวทางตัดต่อ (ถ้ามี)<textarea name="preferences" maxlength="1500" rows="2" placeholder="เช่น เปิดด้วยประโยคสำคัญและเก็บบริบทให้ครบ">${esc(r.preferences)}</textarea></label>
   <label class="include-existing"><input type="checkbox" name="existing">รวมไฟล์ที่โหลดแล้วและยังไม่มีโปรเจกต์ (${n(existing)} รายการ)</label>
   <div class="rule-preview" aria-live="polite"><strong id="cut-help"></strong><small>ถ้าถอดเสียงไม่ได้และไม่มีซับ จะรอ SRT/VTT ถ้าไม่มีช่วงผ่านเกณฑ์ จะเก็บต้นฉบับไว้ให้ตรวจแผน</small></div>
   </section><section id="cut-output">${renderFields(r.render)}</section>
   <div class="actions right"><button type="button" data-do="closeRule">ยกเลิก</button><button class="primary">บันทึกเกณฑ์ตัดต่อ</button></div>
  </form>`,
  );
  const form = $("cut-rule"),
    fields = form.elements;
  bindRender(form);
  function pane(name) {
    $("cut-highlights").hidden = name !== "highlights";
    $("cut-output").hidden = name !== "output";
    form
      .querySelectorAll("[data-pane]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.pane === name)),
      );
  }
  form
    .querySelectorAll("[data-pane]")
    .forEach((b) => (b.onclick = () => pane(b.dataset.pane)));
  form.addEventListener(
    "invalid",
    (e) => {
      pane(e.target.closest("#cut-highlights") ? "highlights" : "output");
    },
    true,
  );
  pane("highlights");
  function preview() {
    fields.autoRender.disabled = !fields.autoHighlights.checked;
    if (fields.autoRender.disabled) fields.autoRender.checked = false;
    const mode = workflowValue(fields);
    fields.existing.disabled = mode === "MANUAL" || !existing;
    if (fields.existing.disabled) fields.existing.checked = false;
    fields.existing.closest("label").hidden = mode === "MANUAL";
    fields.maximum.setCustomValidity(
      fields.maximum.valueAsNumber < fields.minimum.valueAsNumber
        ? "ความยาวสูงสุดต้องไม่น้อยกว่าความยาวขั้นต่ำ"
        : "",
    );
    $("cut-help").textContent = {
      MANUAL: "หลังโหลดเสร็จ ให้กดนำไปตัดเพื่อหาไฮไลต์ แล้วเลือกเรนเดอร์เอง",
      REVIEW: "Codex จะหาไฮไลต์ให้เมื่อมีบทถอดเสียง แล้วรอให้คุณสั่งเรนเดอร์",
      AUTO: "Codex หาไฮไลต์ ระบบตัดเฉพาะช่วงที่ผ่านเกณฑ์และลบต้นฉบับเมื่อเรนเดอร์ครบและตรวจไฟล์ผ่าน",
    }[mode];
  }
  form.oninput = preview;
  preview();
}
function importing(i) {
  return ["QUEUED", "RUNNING"].includes(i.import_state);
}
function downloadActions(i) {
  if (runningJob(i)) return button("cancel:" + i.job, "ยกเลิก", "small");
  if (i.state === "COMPLETED")
    return (
      `<a class="button small" href="/downloads/${i.id}" download aria-label="รับไฟล์ต้นฉบับ ${esc(i.title)}">${icon("download", 16)} รับไฟล์</a>` +
      button("import:" + i.id, "นำไปตัด", "small soft", "editing") +
      button("deleteSource:" + i.id, "ลบต้นฉบับ", "link small bad")
    );
  if (S.feeds.some((f) => f.channel === i.channel)) {
    if (i.state === "CANCELLED")
      return button("requeue:" + i.id, "เข้าคิวอีกครั้ง", "small");
    if (i.state === "FAILED")
      return button("retry:" + i.job, "ลองใหม่", "small");
  }
  return i.project ? go("project:" + i.project, "ดูโปรเจกต์", "small") : "";
}
function downloadItem(i) {
  const error = i.error || i.cleanup_error || (!i.project && i.import_error);
  const when = i.downloaded_at
    ? "โหลดเสร็จ " + date(i.downloaded_at)
    : i.state === "QUEUED"
      ? "เข้าคิว " + date(i.updated)
      : i.state === "RUNNING"
        ? "เริ่มโหลด " + date(i.updated)
        : "อัปเดต " + date(i.updated);
  return `<div class="download-row" data-download="${i.id}">
    <div class="video-title">${videoLink(i)}
      <small>${esc(i.channel_name)} · งาน #${i.job}${i.duration ? " · " + durationLabel(i.duration) : ""}</small>

      ${error ? `<small class="bad">${esc(error)}</small>` : ""}
    </div>
    <div class="video-state">${i.state === "COMPLETED" ? "" : videoStatus(i)}<small>${when} น.</small>
    ${progressBar(i.state === "COMPLETED" ? null : i.progress)}
    ${i.state === "RUNNING" ? `<small data-loading-since="${i.updated}"></small>` : ""}</div>
    <div class="video-action">${downloadActions(i)}</div>
  </div>`;
}
function downloadSection(title, ic, rows, placeholder) {
  return `<section class="panel video-group"><div class="sectiontitle">
    <div class="line"><span class="download-icon">${icon(ic, 18)}</span><h2>${title}</h2></div>
    ${badge(n(rows.length) + " รายการ", rows.length ? "purple" : "")}</div>
    ${rows.length ? rows.map(downloadItem).join("") : `<div class="download-empty">${placeholder}</div>`}
  </section>`;
}
document.addEventListener("input", (e) => {
  if (e.target.id === "search-library") filterLibrary();
});
document.addEventListener("change", (e) => {
  if (e.target.id === "video-channel")
    location.hash =
      (page === "jobs" ? "jobs:" + pid : page) +
      (e.target.value ? ":" + e.target.value : "");
});
function feedMonitor() {
  return badge(
    S.feed_monitor ? "ระบบตรวจอัตโนมัติทำงาน" : "ระบบตรวจอัตโนมัติหยุดอยู่",
    S.feed_monitor ? "ok" : "bad",
  );
}
function feeds() {
  return (
    feedHeader() +
    `<form id="feed" class="panel">
      <label for="feed-channel">ติดตามช่อง YouTube</label>
      <div class="line"><input id="feed-channel" required name="channel" placeholder="https://www.youtube.com/@honekrasaeofficial" maxlength="1024" autocomplete="off" spellcheck="false" aria-describedby="feed-hint feed-input-error"><button class="primary">＋ ติดตามช่อง</button></div>
      <small id="feed-hint">ใช้ลิงก์ช่อง, @ชื่อช่อง หรือ Channel ID ที่ขึ้นต้นด้วย UC</small>
      <p id="feed-input-error" class="bad" role="alert" hidden></p>
    </form><div id="feed-results">${feedResults()}</div>`
  );
}
async function refresh(force = false) {
  const seq = ++epoch;
  const { view, id, section: sub } = route(location.hash);
  let data;
  try {
    data = await api(
      view === "jobs"
        ? "state?include_downloads=true&group=" + jobGroup(id)
        : view === "schedule"
          ? "state?include_downloads=true&youtube=true&facebook=true"
          : view === "videos"
            ? "state?all_videos=true"
            : libraryPages.includes(view) ||
                ["home", "project", "affiliate", "publications"].includes(view)
              ? "state?include_downloads=true"
              : "state",
    );
  } catch (error) {
    if (seq === epoch && view === "feeds" && $("feed-monitor")) {
      stamp = "";
      $("feed-monitor").innerHTML = badge(
        "ติดต่อโปรแกรมไม่ได้ · ข้อมูลล่าสุดอาจล้าสมัย",
        "bad",
      );
      for (const timer of document.querySelectorAll("[data-next-check]")) {
        delete timer.dataset.nextCheck;
        timer.textContent = "รอเชื่อมต่อโปรแกรมอีกครั้ง";
      }
      return;
    }
    throw error;
  }
  if (seq !== epoch) return;
  if (view === "series") {
    data.series = await api(
      !id && sub !== "groups"
        ? "series?overview=true"
        : "series?sid=" + encodeURIComponent(id),
    );
    if (seq !== epoch) return;
  }
  if (view === "analytics") {
    data.analytics = await api(
      "analytics?channel=" +
        (Number(id) || 0) +
        "&offset=" +
        (Number(sub) || 0),
    );
    if (seq !== epoch) return;
  }
  if ((view === "users" || view === "transfer") && data.user?.role !== "admin") {
    location.hash = "home";
    return;
  }
  if (view === "users") {
    data.webUsers = await api("users");
    if (seq !== epoch) return;
  }
  if (view === "transfer" && data.remote_access) {
    notify("เปิดเมนูย้ายเครื่องจาก localhost บนเครื่องหลัก");
    location.hash = "control";
    return;
  }
  if (view === "transfer") {
    data.transfer = await api("transfer", { op: "status" });
    if (seq !== epoch) return;
    updateMoveClock(data.transfer);
  }
  // A download percentage must not reset unrelated forms, filters or cover images.
  const sig = JSON.stringify([location.hash, data], (key, value) => {
    if (key === "remaining" && view === "transfer") return undefined;
    if (
      key === "progress" &&
      !["home", "jobs", "project", "series"].includes(view)
    )
      return undefined;
    return value;
  });
  S = data;
  page = view;
  pid = id;
  section = sub;
  nav();
  if (!force && stamp === sig) return;
  if (
    !force &&
    stamp &&
    ["browser", "new"].includes(page) &&
    stamp.startsWith('["' + location.hash + '"')
  )
    return;
  if (
    !force &&
    page === "project" &&
    $("edit") &&
    $("edit").elements.text.value
  )
    return;
  const same = stamp.startsWith('["' + location.hash + '"');
  const opened = same
    ? new Set(
        [...document.querySelectorAll("details[open][data-keep]")].map(
          (el) => el.dataset.keep,
        ),
      )
    : new Set();
  const restore = () => {
    for (const el of document.querySelectorAll("details[data-keep]"))
      if (opened.has(el.dataset.keep)) el.open = true;
  };
  const search = same ? $("search-library")?.value : "";
  const focus = same && document.activeElement === $("search-library");
  let html;
  if (page === "accounts") {
    if (!same || force) await readAccountList();
    html = accountsView();
  }
  if (page === "affiliate") {
    if (
      !force &&
      same &&
      (($("page").querySelector("#link-form") && !data.affiliates?.length) ||
        document.activeElement === $("link-search") ||
        document.activeElement === $("link-filter"))
    )
      return;
    html = affiliateView();
  }
  if (page === "users") html = usersPage();
  if (page === "transfer") html = transferView(data.transfer);
  if (page === "publications") html = publicationView();
  if (page === "series") html = seriesView(data.series);
  if (page === "analytics") html = analyticsView(data.analytics);
  if (page === "schedule") html = scheduleView();
  if (page === "control") html = control();
  if (page === "new") html = createForm();
  if (page === "home" || libraryPages.includes(page)) {
    const projects =
      page === "projects" || page === "home"
        ? await projectRows(data)
        : data.projects.map((p) => ({
            ...p,
            channel: data.downloads.find((d) => d.project === p.id)?.channel,
          }));
    if (seq !== epoch) return;
    html = page === "home" ? homeView(projects) : libraryView(projects);
  }
  if (page === "jobs") {
    const rows =
      pid === "editing"
        ? await buildEditQueue(data, (id) => api("project/" + id))
        : [];
    if (seq !== epoch) return;
    html = jobView(rows);
  }
  if (page === "feeds" && $("feed-results")) {
    // Keep the input and any unsent URL intact when a poll finishes.
    $("feed-header").outerHTML = feedHeader();
    $("feed-results").innerHTML = feedResults();
    restore();
    updateCountdowns();
    stamp = sig;
    return;
  }
  if (page === "feeds") html = feeds();
  if (page === "videos") html = videoView();
  if (page === "browser") html = browserView();
  if (page === "sample") {
    const sample = await api("sample");
    if (seq !== epoch) return;
    currentPlan = sample.plan;
    html =
      heading(
        "ตัวอย่างภาษาไทย",
        "ผลจริงจากการทดสอบ CLI ด้วยบทถอดเสียงเรื่องกาแฟ 34 วินาที · เปิดดูได้โดยไม่ใช้โทเคน",
      ) + clips(currentPlan);
  }
  if (page === "project") html = await detail();
  if (seq === epoch) {
    if (same && page === "home" && $("activity")) {
      // Cover JPEGs are served with no-store. Keep already loaded thumbnails during polling.
      const template = document.createElement("template");
      template.innerHTML = html;
      const existing = $("page").querySelector(".output-grid");
      const next = template.content.querySelector(".output-grid");
      if (next && existing && next.isEqualNode(existing))
        next.replaceWith(existing);
      $("page").replaceChildren(template.content);
    } else $("page").innerHTML = html;
    restore();
    if (page === "series" && section === "templates") galleryFrames();
    if (page === "affiliate") filterLinks();
    if ($("search-library")) {
      $("search-library").value = search || "";
      filterLibrary();
      if (focus) $("search-library").focus({ preventScroll: true });
    }
    if (!same && page === "downloaded" && section) {
      const target = [...document.querySelectorAll("[data-download]")].find(
        (el) => el.dataset.download === section,
      );
      if (target) {
        target.classList.add("selected-source");
        target.scrollIntoView({ block: "center" });
      }
    }
    updateCountdowns();
    stamp = sig;
  }
}
function settings() {
  const f = S.config;
  dialog(
    "โหมดและงบโทเคน",
    `<form id="settings"><label>โหมดเริ่มต้นสำหรับโปรเจกต์ใหม่<select name="mode">${options(modes, f.mode)}</select></label><label>โมเดลจากรายการของ CLI<select name="model">${options(Object.keys(S.cli.models), f.model)}</select></label>
 <div class="grid two"><label>งบรายวัน · Economy + Balanced<input name="normal" type="number" min="0" required value="${f.normal}"><small>ใช้แล้ว ${n(S.usage.normal || 0)}</small></label><label>งบรายวัน · Premium<input name="premium" type="number" min="0" required value="${f.premium}"><small>ใช้แล้ว ${n(S.usage.premium || 0)}</small></label></div>
 <label>เวลารอต่อคำขอ (วินาที)<input name="timeout" type="number" min="15" max="1800" required value="${f.timeout}"></label><p>0 คือไม่จำกัด ตรวจงบก่อนเริ่มงานตามเวลาไทย คำขอที่เริ่มแล้วอาจเกินงบได้</p><div class="actions right"><button class="primary">บันทึก</button></div></form>`,
  );
}
async function mcp(op, text = "") {
  let r = await api("browser", {
    op,
    text,
    ref: $("ref")?.value,
    index: Number($("tab")?.value || 0),
  });
  if (op === "navigate") r = await api("browser", { op: "snapshot" });
  if (page === "browser") {
    $("snapshot").textContent = r.text;
    $("shot").hidden = !r.image;
    if (r.image) $("shot").src = "data:image/png;base64," + r.image;
    const connected = op !== "disconnect";
    $("page").querySelector(".heading .actions").innerHTML = badge(
      connected ? "เชื่อมต่อแล้ว" : "ยังไม่เชื่อมต่อ",
      connected ? "ok" : "",
    );
  } else {
    notify("Playwright MCP เชื่อมต่อสำเร็จ");
    await refresh(true);
  }
}
async function networkPanel(op) {
  if (op === "logout") {
    await api("private-logout", {});
    location.reload();
    return;
  }
  if (op === "renew") {
    if (!confirm("เชื่อมต่อใหม่และออกจากระบบอุปกรณ์ที่ใช้ HTTPS ทุกเครื่องหรือไม่?")) return;
    op = "enable";
  }
  const info = await api("network", { op });
  const links = info.links
    .map(({ name, url }) =>
      row(
        esc(name),
        `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`,
      ),
    )
    .join("");
  dialog(
    "เปิดจากอุปกรณ์อื่น",
    `<div id="network-panel" class="stack">
    <p>เครื่องนี้เปิดได้เสมอที่ <a href="/">${esc(location.host)}</a> อุปกรณ์อื่นใช้คิวและบัญชีชุดเดียวกัน รวมถึงสิทธิ์เผยแพร่คลิป</p>
    ${info.error ? `<p class="bad">${esc(info.error)}</p>` : ""}
    ${
      links
        ? `<div>${links}</div>
    ${info.fingerprint ? `<div class="series-hint">เปิดลิงก์ที่ตรงกับเครือข่าย หากเบราว์เซอร์เตือน ให้เทียบ SHA-256 ของใบรับรองกับเครื่องนี้ก่อนใส่รหัส
    <details><summary>ดู SHA-256</summary><code class="long">${esc(info.fingerprint)}</code></details></div>` : '<div class="series-hint">เปิดลิงก์ HTTPS จากเครื่องที่ใช้ Tailscale ในเครือข่ายเดียวกัน หากเบราว์เซอร์เตือนเรื่องใบรับรอง อย่าเพิ่งกรอกรหัสผ่าน</div>'}
    <small>ใช้ชื่อผู้ใช้และรหัสผ่านเดียวกับเครื่องหลัก · เข้าสู่ระบบได้ 12 ชั่วโมง</small>`
        : "<p>เปิด HTTPS บนเครือข่ายส่วนตัวของเครื่องนี้ ใช้บัญชี Content Factory เดิมได้</p>"
    }
    <div class="actions">${info.enabled ? button("network:renew", "เชื่อมต่อใหม่", "soft") + button("network:disable", "ปิดการเข้าถึงจากอุปกรณ์อื่น") : button("network:enable", "เปิดการเข้าถึง", "primary")}</div>
    </div>`,
  );
}
async function act(v) {
  const [op, arg, extra] = v.split(":");
  if (op === "webuser") return webUserAction(arg, Number(extra));
  if (op === "network") return networkPanel(arg);
  if (op === "series") return seriesAction(arg, extra);
  if (op === "transfer") return transferAction(arg);
  if (op === "publication") return publicationAction(arg, extra);
  if (op === "insight") return insightAction(arg);
  if (op === "more") return mobileMenu();
  if (op === "affiliate") return affiliateAction(arg, extra);
  if (op === "plan") return scheduleAction(arg, extra);
  if (op === "account") return accountAction(arg, extra);
  if (
    [
      "share",
      "receipt",
      "uploadHistory",
      "copyTitle",
      "copyCaption",
      "uploadCancel",
      "uploadDone",
      "uploadFail",
    ].includes(op)
  )
    return uploadAction(op, arg, extra);
  if (op === "startAuto" || op === "stopAuto") {
    const enabled = op === "startAuto";
    if (!S.config.editing_rule) return cutSettings();
    const result = await api("automation", { enabled });
    notify(
      enabled
        ? "เปิดตัดอัตโนมัติ · เข้าคิว " + n(result.queued) + " ไฟล์"
        : "พักรับงานตัดอัตโนมัติแล้ว · งานเรนเดอร์เดิมยังทำต่อ",
    );
    return refresh(true);
  }
  if (["deleteClip", "deleteSource", "deleteUpload"].includes(op)) {
    const clip = op === "deleteClip";
    const item = clip
      ? S.rendered.find((c) => c.job === Number(arg))
      : op === "deleteSource"
        ? S.downloads.find((d) => d.id === arg)
        : S.projects.find((p) => p.id === arg);
    if (!item) throw Error("ไม่พบไฟล์ที่เลือก");
    if (
      !confirm(
        (clip
          ? "ลบคลิปที่ตัดแล้ว รวมภาพปก ซับ และแผนของคลิปนี้?"
          : "ลบไฟล์ต้นฉบับในระบบ? จะตัดใหม่ไม่ได้ คลิปที่ตัดแล้วและประวัติดาวน์โหลดยังอยู่") +
          "\n" +
          (item.title || item.name) +
          "\nการลบนี้ย้อนกลับไม่ได้",
      )
    )
      return;
    await api(
      "remove/" +
        (clip ? "clip" : op === "deleteSource" ? "original" : "upload") +
        "/" +
        arg,
      {},
    );
    notify(clip ? "ลบคลิปที่ตัดแล้ว" : "ลบต้นฉบับแล้ว");
    return refresh(true);
  }
  if (op === "parallel") {
    const limit = Number(arg);
    if (limit === S.config.render_workers) return;
    await api("workers", { render_workers: limit });
    notify("ตั้งให้เรนเดอร์พร้อมกันได้ " + n(limit) + " คลิปแล้ว");
    return refresh(true);
  }
  if (op === "assets") {
    const c = S.rendered.find((c) => c.job === Number(arg));
    if (!c) throw Error("ไม่พบคลิปที่เลือก");
    const base = "/files/" + c.project + "/" + c.path + "/";
    return dialog(
      c.title,
      `<p>${esc(renderLabel(c.render))} · งาน #${c.job}</p>
      <div class="actions assets-modal">${[
        ["cover.jpg", "ภาพปก"],
        ["sub.srt", "คำบรรยาย SRT"],
        ["plan.json", "แผน JSON"],
      ]
        .map(
          ([file, title]) =>
            `<a class="button" href="${base + file}" download>${icon("download", 15)} ${title}</a>`,
        )
        .join("")}</div>
      ${go("project:" + c.project + ":plan", "เปิดแผนไฮไลต์ →", "link")}`,
    );
  }
  if (op === "watch") {
    const clip = S.rendered.find((item) => item.job === Number(arg));
    if (!clip) throw Error("ไม่พบคลิปที่เลือก");
    const base = "/files/" + clip.project + "/" + clip.path + "/";
    dialog(
      clip.title,
      `<video class="library-player" controls autoplay playsinline poster="${base}cover.jpg" src="${base}clip.mp4"></video><div class="actions right playback"><a class="button primary" download="${esc(clip.title)}.mp4" href="${base}clip.mp4">รับไฟล์ MP4</a></div>`,
    );
    return;
  }
  if (op === "requeue") {
    const r = await api("videos", { op: "queue", ids: [arg] });
    notify(r.changed ? "เข้าคิวงานเดิมแล้ว" : "ไม่สามารถเข้าคิวได้");
    return refresh(true);
  }
  if (op === "find_subtitles") {
    await api("project/" + arg, { op });
    notify("เข้าคิวค้นซับจาก YouTube แล้ว");
    return refresh(true);
  }

  if (op === "render") return openRender(Number(arg));
  if (op === "adjustRender") {
    const j = S.jobs.find((j) => j.id === Number(arg));
    if (!j) throw Error("ไม่พบงานนี้แล้ว");
    return openRender(j.clip_index, j);
  }
  if (op === "retryGroup") {
    await api("control", { op: "retry", group: jobGroup(arg) });
    notify("เข้าคิวใหม่เฉพาะงาน" + jobTabs[arg] + "ที่ล้มเหลวแล้ว");
    return refresh(true);
  }
  if (op === "cutSettings") return cutSettings();
  if (op === "rule") return editRule();
  if (op === "closeRule") return $("dialog").close();
  if (op === "log") return showLog(arg);
  if (op === "import") {
    const result = await api("videos", { op: "project", ids: [arg] });
    location.hash = "project:" + result.id;
    return;
  }
  if (op === "settings") return settings();
  if (op === "info")
    return dialog(
      "รายละเอียด CLI",
      `<pre>${esc(JSON.stringify(S.cli, null, 2))}</pre>`,
    );
  if (op === "json")
    return dialog(
      "Highlight JSON",
      `<pre>${esc(JSON.stringify(currentPlan.highlights[+arg], null, 2))}</pre>`,
    );
  if (op === "result")
    return dialog(
      "ผลทดสอบ Codex",
      `<pre>${esc(JSON.stringify(JSON.parse(S.tests[0].result), null, 2))}</pre>`,
    );
  if (op === "mcp") return mcp("test");
  if (op === "browser") return mcp(arg, $("value").value);
  if (op === "transcript")
    return dialog(
      "เพิ่มบทถอดเสียง",
      `<form id="transcript" data-project="${esc(arg || pid)}"><p class="long">${esc(S.projects.find((p) => p.id === (arg || pid))?.name)}</p><label>SRT, VTT หรือ TXT · UTF-8<input type="file" name="file" accept=".srt,.vtt,.txt" required></label><p>ใช้ SRT หรือ VTT ที่มีเวลาเพื่อให้ตัดได้ ระบบจะวิเคราะห์ตามเกณฑ์ของโปรเจกต์เมื่ออัปโหลด ไฟล์ที่เรนเดอร์แล้วจะยังอยู่</p><button class="primary">อัปโหลดและเข้าคิว</button></form>`,
    );
  if (
    op === "remove" &&
    !confirm("เลิกติดตามช่องนี้หรือไม่? ไฟล์ที่ดาวน์โหลดแล้วจะยังอยู่")
  )
    return;
  if (op === "remove" || op === "check") {
    await api("feed", { op, text: arg });
    notify(op === "check" ? "ขอตรวจฟีดแล้ว" : "เลิกติดตามช่องในโปรแกรมแล้ว");
    return refresh(true);
  } else if (["review", "more"].includes(op))
    await api("project/" + pid, { op, index: Number(arg || 0) });
  else await api("control", { op, index: Number(arg || 0) });
  notify(op === "test" ? "เพิ่มงานทดสอบจริงในคิวแล้ว" : "อัปเดตแล้ว");
  await refresh(true);
}
function err(e) {
  if ($("dialog").open) {
    $("modal").querySelector(".form-error")?.remove();
    const el = document.createElement("p");
    el.className = "bad form-error";
    el.textContent = e.message;
    $("modal").append(el);
    el.scrollIntoView({ block: "nearest" });
  } else notify(e.message);
}
document.addEventListener("click", async (e) => {
  const el = e.target.closest("button");
  if (!el) return;
  if (el.dataset.go) {
    if ($("dialog").open) $("dialog").close();
    location.hash = el.dataset.go;
    return;
  }
  if (!el.dataset.do) return;
  e.preventDefault();
  el.disabled = true;
  try {
    await act(el.dataset.do);
  } catch (e) {
    err(e);
  } finally {
    el.disabled = false;
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target,
    data = new FormData(f),
    v = Object.fromEntries(data);
  const btn = e.submitter;
  if (btn) btn.disabled = true;
  try {
    if (f.id === "web-user-form") return await saveWebUser(f, v);
    if (f.id.startsWith("series-")) return await seriesSubmit(f, v, data, btn);
    if (f.id === "offer-import") return await submitOffers(f, data);
    if (f.id === "link-form") return await saveLink(f, v);
    if (f.id === "yt-rule") return await saveDailyRule(f, v);
    if (["schedule-form", "move-plan"].includes(f.id))
      return await scheduleSubmit(f, v);
    if (["share-clip", "post-link", "confirm-channel"].includes(f.id))
      return await uploadSubmit(f, v);
    if (f.id === "create") {
      for (const key of ["video", "subtitle"])
        if (!v[key].name) data.delete(key);
      const result = await api("create", data);
      if (result.duplicate) notify("มีไฟล์นี้แล้ว เปิดโปรเจกต์เดิมให้แล้ว");
      location.hash = "project:" + result.id;
      return;
    }
    if (f.id === "render-job") return await submitRender(f);
    if (f.id === "cut-rule") {
      const existing = f.elements.existing.checked;
      const rule = {
        workflow: workflowValue(f.elements),
        render: readRender(f),
        preferences: v.preferences,
      };
      for (const key of ["count", "minimum", "maximum", "score"])
        rule[key] = Number(v[key]);
      const result = await api(
        "editing-rule?include_existing=" + Boolean(existing),
        rule,
      );
      $("dialog").close();
      notify(
        "บันทึกเกณฑ์ตัดต่อแล้ว · " +
          (result.queued
            ? "เข้าคิว " + n(result.queued) + " รายการ"
            : workflows[rule.workflow]),
      );
      return await refresh(true);
    }
    if (f.id === "rule") {
      const result = await api("feed/rule", ruleValues(f));
      $("dialog").close();
      notify(
        "บันทึกเกณฑ์ทุกช่องแล้ว · เข้าคิวเพิ่ม " + n(result.count) + " รายการ",
      );
      return await refresh(true);
    }
    if (f.id === "settings") await api("settings", v);
    if (f.id === "transcript")
      await api("project/" + f.dataset.project, {
        op: "transcript",
        text: await v.file.text(),
      });
    if (f.id === "edit")
      await api("project/" + pid, { op: "edit", text: v.text });
    if (f.id === "feed") {
      const msg = $("feed-input-error");
      msg.hidden = true;
      try {
        const result = await api("feed", { op: "add", text: v.channel.trim() });
        f.reset();
        notify(
          result.duplicate
            ? "ติดตามช่องนี้อยู่แล้ว"
            : "เพิ่มช่องแล้ว กำลังตรวจฟีด",
        );
        await refresh(true);
      } catch (e) {
        msg.textContent = e.message;
        msg.hidden = false;
      }
      return;
    }
    if (f.id === "navigate") return await mcp("navigate", v.url);
    $("dialog").close();
    notify("บันทึกแล้ว");
    await refresh(true);
  } catch (e) {
    err(e);
  } finally {
    if (btn) btn.disabled = false;
  }
});
window.onhashchange = () => {
  if ($("dialog").open) $("dialog").close();
  window.scrollTo(0, 0);
  refresh(true).catch(err);
};
refresh(true).catch(err);
let refreshTick = 0;
setInterval(async () => {
  refreshTick = (refreshTick + 1) % 4;
  if (page !== "jobs" && refreshTick) return;
  if (loading || document.hidden || $("dialog").open) return;
  loading = true;
  try {
    await refresh();
  } catch (e) {
    err(e);
  } finally {
    loading = false;
  }
}, 1000);
