// Calendar dates are always Thai civil dates, even if this browser uses another zone.
const thaiMinute = (seconds = Date.now() / 1000) =>
  new Date((seconds + 7 * 3600) * 1000).toISOString().slice(0, 16);
const thaiDay = (ts) => thaiMinute(ts).slice(0, 10);
const scheduleTime = (input) => Date.parse(input + "+07:00") / 1000;
const pendingUpload = (u) => ["SCHEDULED", "DUE", "BLOCKED"].includes(u.state);
const eventTime = (u) => u.published || u.scheduled || u.created;
let selectedDay = thaiDay(),
  schedulePlatform = "",
  scheduleChannel = "";
function dayLabel(day, monthOnly = false) {
  return new Date(day + "T12:00:00+07:00").toLocaleDateString("th-TH", {
    timeZone: "Asia/Bangkok",
    month: "long",
    ...(monthOnly ? { year: "numeric" } : { day: "numeric", weekday: "short" }),
  });
}
function calendarGrid(items) {
  const today = thaiDay(),
    start = selectedDay.slice(0, 7) + "-01",
    d = new Date(start + "T00:00:00Z"),
    offset = (d.getUTCDay() + 6) % 7;
  const days = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const grouped = new Map();
  for (const u of items) {
    const key = thaiDay(eventTime(u));
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(u);
  }
  const cells = Array.from(
    { length: Math.ceil((days + offset) / 7) * 7 },
    (_, i) => {
      const key = new Date(+d + (i - offset) * 86400000)
        .toISOString()
        .slice(0, 10);
      const rows = grouped.get(key) || [],
        current = key === selectedDay;
      const dots = rows
        .slice(0, 2)
        .map(
          (u) =>
            `<span class="cal-event ${u.state === "UPLOADED" ? "draft" : uploadTone(u.state)}">${platformIcon(u.platform)}<span>${thaiMinute(eventTime(u)).slice(11)}</span></span>`,
        )
        .join("");
      return `<button class="cal-day ${key.slice(0, 7) !== start.slice(0, 7) ? "muted-day" : ""} ${key === today ? "is-today" : ""}" data-do="plan:day:${key}" aria-pressed="${current}" aria-label="${dayLabel(key)} · ${rows.length} รายการ"><b>${Number(key.slice(-2))}</b><span class="cal-events">${dots}${rows.length > 2 ? `<small>+${rows.length - 2}</small>` : ""}</span></button>`;
    },
  ).join("");
  const chosen = grouped.get(selectedDay) || [];
  return `<div class="calendar-layout"><section class="panel calendar-panel">
 <div class="calendar-head"><h2>${dayLabel(start, true)}</h2><div class="actions"><button data-do="plan:prev" aria-label="เดือนก่อน">‹</button>${button("plan:today", "วันนี้", "small")}<button data-do="plan:next" aria-label="เดือนถัดไป">›</button></div></div>
 <div class="cal-grid">${["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."].map((s) => `<span class="weekday">${s}</span>`).join("")}${cells}</div>
 <div class="calendar-key"><span>● ตั้งคิว</span><span>● อัปโหลดแล้ว</span><span>● On Air</span></div></section>
 <section class="panel agenda"><div class="sectiontitle"><h2>${dayLabel(selectedDay)}</h2>${badge(n(chosen.length) + " รายการ", "purple")}</div>
 ${chosen.map((u) => planRow(u, true)).join("") || `<div class="agenda-blank">${icon("calendar", 32)}<strong>ไม่มีรายการในวันนี้</strong><p>เลือกวันที่ในปฏิทินเพื่อดูหรือเพิ่มคิว</p></div>`}
 ${selectedDay >= today ? button("plan:auto", selectedDay === today ? "＋ เพิ่มคิววันนี้" : "＋ เพิ่มคิววันที่เลือก", "soft add-on-day") : ""}
 </section></div>`;
}
function planRow(u, compact = false) {
  const clip = S.rendered.find((c) => c.job === u.job),
    at = eventTime(u);
  return `<div class="plan-row ${compact ? "compact" : ""}"><button class="plan-main" data-do="receipt:${u.id}">
 ${!compact && clip ? `<img loading="lazy" alt="" src="/files/${clip.project}/${clip.path}/cover.jpg">` : ""}
 <span><small class="plan-time">${compact ? thaiMinute(at).slice(11) + " น." : date(at) + " น."} · ${u.mode === "AUTO" ? (u.policy ? "Auto " + platforms[u.platform] : "Auto Upload") : "ลงเอง"}</small>
 <strong>${esc(u.title)}</strong>${u.affiliate_name || u.affiliate_batch ? `<small class="match-summary">${icon("affiliate", 13)} ${esc(u.affiliate_name || matchLabel(u.affiliate_state))}</small>` : ""}<small class="plan-dest">${platformIcon(u.platform)}${esc(u.name)} · #${u.job}</small></span>
 </button><div class="plan-controls">${badge(uploadStates[u.state], u.state === "PUBLISHED" ? "ok" : u.state === "UPLOADED" ? "purple" : uploadTone(u.state))}
 ${u.state === "PUBLISHED" && u.url ? `<a href="${esc(u.url)}" target="_blank" rel="noopener noreferrer">เปิดโพสต์ ↗</a>` : ""}
 ${!compact && pendingUpload(u) ? button("plan:move:" + u.id, "เลื่อนเวลา", "small") : ""}
 ${button("receipt:" + u.id, pendingUpload(u) ? "จัดการ" : "รายละเอียด", "link small")}</div></div>`;
}
function scheduleView() {
  const tab =
    (S.youtube || S.facebook) && pid === "picks"
      ? "picks"
      : ["queue", "air", "history"].includes(pid)
        ? pid
        : "calendar";
  const all = S.uploads || [],
    targets = new Map();
  for (const d of [
    ...(S.destinations || []),
    ...all.map((u) => ({ ...u, id: u.destination })),
  ])
    if (!targets.has(d.id)) targets.set(d.id, d);
  const rows = all
    .filter(
      (u) =>
        (!schedulePlatform || u.platform === schedulePlatform) &&
        (!scheduleChannel || String(u.destination) === scheduleChannel),
    )
    .sort((a, b) => eventTime(a) - eventTime(b));
  const queue = rows.filter(
      (u) => !["PUBLISHED", "FAILED", "CANCELLED"].includes(u.state),
    ),
    air = rows.filter((u) => u.state === "PUBLISHED").reverse(),
    history = rows
      .filter((u) => ["FAILED", "CANCELLED"].includes(u.state))
      .reverse();
  const view = { queue, air, history }[tab];
  const tools = `<div class="schedule-tools"><select aria-label="แพลตฟอร์ม" id="schedule-platform"><option value="">ทุกแพลตฟอร์ม</option>${Object.entries(
    platforms,
  )
    .map(
      ([k, v]) =>
        `<option value="${k}" ${schedulePlatform === k ? "selected" : ""}>${v}</option>`,
    )
    .join(
      "",
    )}</select><select id="schedule-channel" aria-label="ช่องปลายทาง"><option value="">ทุกช่องปลายทาง</option>${[
    ...targets.values(),
  ]
    .filter((t) => !schedulePlatform || schedulePlatform === t.platform)
    .map(
      (t) =>
        `<option value="${t.id}" ${scheduleChannel === String(t.id) ? "selected" : ""}>${esc(t.name)} · ${platforms[t.platform]}</option>`,
    )
    .join(
      "",
    )}</select>${tab === "history" ? button("uploadHistory", "ประวัติทั้งหมด", "small", "time") : ""}</div>`;
  return (
    heading(
      "จัดคิวลงคลิป",
      "ตั้งเวลาและติดตามการเผยแพร่ · เวลาไทย",
      button("plan:manual", "ลงคลิปเอง", "", "upload") +
        button("plan:auto", "ตั้งเวลาอัตโนมัติ", "primary", "calendar"),
    ) +
    (S.youtube || S.facebook
      ? `<div class="panel daily-rules">${rulePlatforms.map(ruleStrip).join("")}</div>`
      : "") +
    tabs(
      [
        ["schedule", "ปฏิทิน"],
        ...(S.youtube || S.facebook ? [["schedule:picks", "ผลคัดคลิป"]] : []),
        ["schedule:queue", "คิวลงคลิป", queue.length],
        ["schedule:air", "On Air", air.length],
        ["schedule:history", "ไม่สำเร็จ / ยกเลิก", history.length || null],
      ],
      tab === "calendar" ? "schedule" : "schedule:" + tab,
      "จัดคิวลงคลิป",
      "studio-tabs queue-tabs",
    ) +
    (tab === "picks"
      ? dailyPicks()
      : tools +
        (!S.destinations?.length
          ? `<div class="panel sectiontitle"><span>เชื่อมต่อบัญชีเพื่อเริ่มจัดคิว</span>${go("accounts", "เชื่อมต่อบัญชี", "soft")}</div>`
          : "") +
        (tab === "calendar"
          ? calendarGrid(
              [...queue, ...air].sort((a, b) => eventTime(a) - eventTime(b)),
            )
          : `<div class="panel plan-list">${view.map((u) => planRow(u)).join("") || empty("calendar", tab === "air" ? "ยังไม่มีคลิปที่ยืนยันการเผยแพร่" : "ไม่มีรายการ", tab === "air" ? "บันทึกลิงก์โพสต์ในรายละเอียดหลังเผยแพร่แล้ว" : "ลองเลือกช่องอื่นหรือเพิ่มคิวใหม่")}</div>`))
  );
}
function defaultMinute() {
  const next = thaiMinute(Math.ceil((Date.now() / 1000 + 300) / 900) * 900);
  return selectedDay > next.slice(0, 10) ? selectedDay + "T09:00" : next;
}
function scheduleForm(auto, pick = null) {
  if (!S.rendered.length || !S.destinations.length) {
    const dest = !S.destinations.length;
    return dialog(
      "จัดคิวลงคลิป",
      `<p>${dest ? "กรุณาเชื่อมต่อบัญชีปลายทางก่อน" : "ยังไม่มีคลิปที่ตัดเสร็จ"}</p><div class="actions form-end">${go(dest ? "accounts" : "downloaded", dest ? "เชื่อมต่อบัญชี" : "เปิดคลังวิดีโอ", "primary")}</div>`,
    );
  }
  dialog(
    auto ? "Auto Upload" : "ลงคลิปเอง",
    `<form id="schedule-form" data-mode="${auto ? "AUTO" : "MANUAL"}">
 <label>คลิปที่ตัดแล้ว<select name="job" required>${S.rendered.map((c) => `<option value="${c.job}">#${c.job} · ${esc(c.title)}</option>`).join("")}</select></label>
 <div class="plan-preview"></div>
 ${platformPicker(pick ? pickPlatform : schedulePlatform || S.destinations[0].platform)}
 <label>ช่องปลายทาง<select name="destination" required></select></label>
 <small class="plan-hint"></small>
 ${auto ? '<label id="plan-audience">ผู้ชม YouTube<select name="audience" required><option value="">คลิปนี้สร้างมาเพื่อเด็กโดยเฉพาะหรือไม่</option><option value="GENERAL">ไม่ได้สร้างมาเพื่อเด็กโดยเฉพาะ</option><option value="KIDS">สร้างมาเพื่อเด็กโดยเฉพาะ</option></select></label>' : ""}
 <div class="time-choice"><label><input type="radio" name="when" value="later" ${auto ? "checked" : ""}> ตั้งล่วงหน้า</label><label><input type="radio" name="when" value="now" ${!auto ? "checked" : ""}> ตอนนี้</label></div>
 <label id="plan-date">วันและเวลาอัปโหลด · เวลาไทย<input name="scheduled" type="datetime-local" value="${defaultMinute()}" required></label>
 ${affiliatePicker(auto)}
 <details class="share-copy"><summary>ชื่อและแคปชัน · แก้ไขได้</summary><label>ชื่อคลิป<input name="title" required maxlength="100"></label><label>แคปชัน<textarea name="caption" maxlength="5000" rows="4"></textarea></label></details>
 ${auto && S.browser_visible ? '<div id="plan-chrome" class="share-note">Chrome สำหรับล็อกอินยังเปิดอยู่ หากยังใช้งานเมื่อถึงเวลา ระบบจะพักคิวไว้ <button type="button" class="small" data-do="plan:disconnect">ปิด Chrome ของ MCP</button></div>' : ""}
 <p class="share-note" id="plan-explain"></p>
 <button class="primary" id="save-plan">บันทึกคิว</button></form>`,
  );
  const form = $("schedule-form"),
    f = form.elements;
  bindAffiliate(form);
  if (pick) f.job.value = String(pick.job);
  const preferred = pick
    ? String(S[pickPlatform].rule.destination)
    : scheduleChannel;
  let ready = false,
    seq = 0;
  function update() {
    const now = f.when.value === "now";
    if (auto) {
      $("plan-audience").hidden = f.platform.value !== "youtube";
      f.audience.disabled = f.platform.value !== "youtube";
    }
    $("plan-date").hidden = now;
    f.scheduled.disabled = now;
    $("save-plan").disabled = !ready || !f.destination.value;
    $("save-plan").textContent = now
      ? auto
        ? "เริ่ม Auto Upload"
        : "เปิดหน้าอัปโหลด"
      : "บันทึกคิว";
    $("plan-explain").textContent = auto
      ? "เมื่อถึงเวลา ระบบจะเริ่มอัปโหลดและเผยแพร่แบบสาธารณะทันทีที่เว็บพร้อม หากระบบปิดอยู่ จะเริ่มเมื่อเปิดระบบอีกครั้ง หากยืนยันช่องไม่ได้จะพักงานไว้"
      : now
        ? "ตรวจช่องและยืนยันส่งไฟล์ใน Chrome ด้วยตนเอง"
        : "เมื่อถึงเวลา คิวจะขึ้นว่ารอลงเอง ระบบจะไม่ส่งไฟล์ให้";
  }
  function channels() {
    const list = S.destinations.filter(
      (d) => d.platform === f.platform.value && (!auto || d.mcp),
    );
    const free = list.filter(
      (d) =>
        !forClip(f.job.value).some(
          (u) =>
            u.destination === d.id &&
            !["FAILED", "CANCELLED"].includes(u.state),
        ),
    );
    f.destination.innerHTML =
      '<option value="">เลือกช่องปลายทาง</option>' +
      list
        .map(
          (d) =>
            `<option value="${d.id}" ${free.includes(d) ? "" : "disabled"}>${esc(channelLabel(d))}${free.includes(d) ? "" : " · เคยส่งหรืออยู่ในคิว"}</option>`,
        )
        .join("");
    if (free.some((d) => String(d.id) === preferred))
      f.destination.value = preferred;
    else if (!pick && free.length === 1)
      f.destination.value = String(free[0].id);
    form.querySelector(".plan-hint").textContent = !list.length
      ? "เชื่อมต่อบัญชีนี้ในเมนูบัญชีก่อน"
      : free.length < list.length
        ? "ปิดช่องที่มีคลิปนี้ในคิวหรือส่งไปแล้ว"
        : "";
    update();
  }
  async function draft() {
    const token = ++seq;
    ready = false;
    channels();
    const c = S.rendered.find((c) => c.job === Number(f.job.value));
    form.querySelector(".plan-preview").innerHTML =
      `<img alt="" src="/files/${c.project}/${c.path}/cover.jpg"><small>${esc(c.name)}</small>`;
    f.title.value = f.caption.value = "";
    if (f.affiliate) {
      f.affiliate.value = "";
      f.affiliate.disabled = true;
    }
    try {
      const d = await api("upload-draft/" + c.job);
      if (token !== seq || !form.isConnected) return;
      f.title.value = pick?.job === c.job ? pick.title : d.title;
      f.caption.value = d.caption;
      if (f.affiliate) {
        f.affiliate.disabled = false;
        f.affiliate.dispatchEvent(new Event("change"));
      }
      ready = true;
      update();
    } catch (e) {
      if (token === seq && form.isConnected) err(e);
    }
  }
  form.onchange = (e) => {
    if (e.target.name === "job") draft();
    else if (e.target.name === "platform") channels();
    else update();
  };
  form.addEventListener(
    "invalid",
    () => (form.querySelector("details").open = true),
    true,
  );
  draft();
}
async function scheduleAction(op, arg) {
  if (op === "pick") {
    const pick = S[pickPlatform].items.find((i) => i.job === Number(arg));
    if (!pick || !S.rendered.some((c) => c.job === pick.job))
      throw Error("ไม่พบคลิป");
    return scheduleForm(true, pick);
  }
  if (op === "rule") return ruleSettings(arg || "youtube");
  if (op === "stop-rule") return pauseDailyRule(arg || "youtube");
  if (["auto", "manual"].includes(op)) return scheduleForm(op === "auto");
  if (op === "disconnect") {
    if (
      !confirm(
        "ปิดหน้าต่างและแท็บ Chrome ของ MCP ทั้งหมดเพื่อให้ Auto Upload ใช้โปรไฟล์นี้ได้?",
      )
    )
      return;
    await api("browser", { op: "disconnect" });
    S.browser_visible = S.browser = false;
    $("plan-chrome")?.remove();
    return;
  }
  if (op === "retry-auto") {
    const u = await api("uploads/" + arg);
    if (u.mode !== "AUTO" || u.state !== "BLOCKED") return showReceipt(u.id);
    if (
      !confirm(
        `ลองอัปโหลดคลิป #${u.job} และเผยแพร่สาธารณะตอนนี้ที่ ${platforms[u.platform]} · ${channelLabel(u)}?\n${u.title}`,
      )
    )
      return;
    await api("schedule/" + u.id, {
      op: "move",
      scheduled: Math.floor(Date.now() / 1000) + 5,
    });
    await refresh(true);
    return showReceipt(u.id);
  }
  if (op === "move") {
    const u = await api("uploads/" + arg);
    return dialog(
      "เลื่อนเวลาลงคลิป",
      `<form id="move-plan" data-id="${u.id}"><strong>${esc(u.title)}</strong><p>${esc(channelLabel(u))}</p><label>วันและเวลาใหม่ · เวลาไทย<input type="datetime-local" name="scheduled" required value="${u.scheduled > Date.now() / 1000 ? thaiMinute(u.scheduled) : defaultMinute()}"></label><button class="primary">บันทึกเวลาใหม่</button></form>`,
    );
  }
  if (op === "send") {
    if (!confirm("เปิด Chrome และลงคลิปนี้เองตอนนี้? แท็บ MCP เดิมจะปิด"))
      return;
    await api("schedule/" + arg, { op: "manual" });
    return showReceipt(Number(arg));
  }
  if (op === "day") selectedDay = arg;
  if (op === "today") selectedDay = thaiDay();
  if (["prev", "next"].includes(op)) {
    const d = new Date(selectedDay.slice(0, 7) + "-01T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() + (op === "next" ? 1 : -1));
    selectedDay = d.toISOString().slice(0, 10);
  }
  $("page").innerHTML = scheduleView();
}
async function scheduleSubmit(form, v) {
  const later = v.when !== "now",
    at = later ? scheduleTime(v.scheduled) : 0;
  if (later && (!Number.isFinite(at) || at <= Date.now() / 1000))
    throw Error("เลือกวันและเวลาในอนาคต");
  if (form.id === "move-plan") {
    await api("schedule/" + form.dataset.id, { op: "move", scheduled: at });
  } else {
    const mode = form.dataset.mode,
      d = S.destinations.find((d) => d.id === Number(v.destination));
    if (!d) throw Error("เลือกช่องปลายทาง");
    const msg =
      (mode === "AUTO"
        ? "ยืนยันอัปโหลดและเผยแพร่สาธารณะอัตโนมัติ"
        : "ลงคลิปเอง") +
      " · " +
      platforms[d.platform] +
      " · " +
      channelLabel(d) +
      "\n" +
      v.title +
      "\n" +
      (later ? v.scheduled.replace("T", " ") + " น. เวลาไทย" : "ตอนนี้") +
      "\n" +
      (mode === "AUTO"
        ? "อนุญาตให้ส่งไฟล์และกดเผยแพร่สาธารณะโดยไม่ถามอีกครั้ง" +
          (activeLinks().length
            ? "\nCodex จะเลือกลิงก์ Affiliate ให้คลิปนี้ 1 ลิงก์"
            : "")
        : "กรุณาตรวจช่องใน Chrome ก่อนส่ง");
    if (!confirm(msg)) return;
    const payload = {
      job: Number(v.job),
      destination: d.id,
      title: v.title,
      caption: v.caption,
    };
    if (!later && mode === "MANUAL") {
      const r = await api("uploads", payload);
      return showReceipt(r.id);
    }
    await api("schedule", {
      ...payload,
      scheduled: at,
      mode,
      audience: v.audience || "",
      confirm_public: mode === "AUTO",
    });
    if (schedulePlatform && schedulePlatform !== d.platform)
      schedulePlatform = "";
    if (scheduleChannel && scheduleChannel !== String(d.id))
      scheduleChannel = "";
  }
  selectedDay = thaiDay(at || Date.now() / 1000);
  $("dialog").close();
  notify("บันทึกคิวลงคลิปแล้ว");
  if (location.hash !== "#schedule") location.hash = "schedule";
  else await refresh(true);
}
document.addEventListener("change", (e) => {
  if (e.target.id === "schedule-platform") {
    schedulePlatform = e.target.value;
    scheduleChannel = "";
    if (rulePlatforms.includes(schedulePlatform))
      pickPlatform = schedulePlatform;
  } else if (e.target.id === "schedule-channel")
    scheduleChannel = e.target.value;
  else return;
  $("page").innerHTML = scheduleView();
});
