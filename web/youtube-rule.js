// Separate daily rules share the same editorial assessment and calendar.
const rulePlatforms = ["youtube", "facebook"];
let pickPlatform = "youtube";
function ruleStrip(platform) {
  if (!S[platform]) return "";
  const fb = platform === "facebook",
    name = platforms[platform];
  const suffix = fb ? ":facebook" : "";
  const { rule: r, connected, items } = S[platform];
  const d = S.destinations.find((t) => t.id === r.destination);
  const active = r.mode === "AUTO",
    off = r.mode === "OFF";
  const good = items.filter((i) => i.skip === "").length;
  const graded = items.filter((i) => i.score != null).length;
  const waiting = items.length - graded;
  const label = off
    ? "ปิดอยู่"
    : !connected
      ? "ตรวจสอบช่อง"
      : active
        ? "เปิดอัตโนมัติ"
        : "วิเคราะห์อย่างเดียว";
  const copy = off
    ? fb
      ? "เลือกเพจ กำหนดเวลาและจำนวนคลิปต่อวันแยกจาก YouTube"
      : "เลือกช่องและให้ Codex คัดคลิปตาม SEO กับความน่าดู"
    : !connected
      ? "ช่องปลายทางถูกซ่อนหรือไม่ได้เชื่อมต่อ กรุณาตรวจสอบบัญชี"
      : esc(d?.name) +
        " · " +
        (active
          ? "ไม่เกิน " +
            r.times.length +
            " คลิป/วัน · " +
            (r.ai_times ? "AI เลือกเวลา" : r.times.join(" / ") + " น.") +
            " · "
          : "") +
        (r.growth ? "เน้นคนดูต่อ · " : "") +
        "ผ่านเกณฑ์ " +
        good +
        " จาก " +
        graded +
        " คลิป" +
        (waiting ? " · รอผล " + waiting + " คลิป" : "");
  return `<section class="yt-strip ${platform}"><div class="yt-badge">${platformIcon(platform)}</div><div class="yt-info"><div class="line wrap"><strong>Auto Upload · ${name}</strong>${badge(label, off ? "" : !connected ? "bad" : active ? "ok" : "purple")}</div><small>${copy}</small></div><div class="actions">${active ? button("plan:stop-rule" + suffix, "พักอัตโนมัติ", "small", "pause") : ""}${button("plan:rule" + suffix, "ตั้งค่า Auto " + name, "soft small", "settings")}</div></section>`;
}
function ruleSettings(platform) {
  const r = S[platform].rule,
    fb = platform === "facebook";
  const list = S.destinations.filter(
    (t) =>
      t.platform === platform &&
      t.mcp &&
      (fb ? /^[1-9][0-9]*$/ : /^UC[\w-]{22}$/).test(t.handle),
  );
  const times = r.times || ["12:00", "19:00"];
  dialog(
    "ตั้งค่า Auto " + platforms[platform],
    `<form id="yt-rule" data-platform="${platform}">
    <label>วิธีทำงาน<select name="mode"><option value="REVIEW">วิเคราะห์อย่างเดียว · ยังไม่เผยแพร่</option><option value="AUTO" ${r.mode === "AUTO" ? "selected" : ""}>คัดคลิปและเผยแพร่อัตโนมัติทุกวัน</option><option value="OFF">ปิดการคัดและลงอัตโนมัติ</option></select></label>
    <label>${fb ? "เพจ Facebook" : "ช่อง YouTube"} ปลายทาง<select name="destination" required><option value="">เลือก 1 ${fb ? "เพจ" : "ช่อง"}จากบัญชีที่เชื่อมต่อ</option>${list.map((d) => `<option value="${d.id}" ${r.destination === d.id ? "selected" : ""}>${esc(channelLabel(d))}</option>`).join("")}</select></label>
    ${list.length ? "" : `<p>ยังไม่มี${fb ? "เพจ" : "ช่อง"}ที่ตรวจสอบรหัสได้ ${go("accounts", "เชื่อมต่อบัญชี", "soft small")}</p>`}
    ${fb ? "<small>เผยแพร่เฉพาะเพจที่เลือก ใช้คะแนนคลิปร่วมกับ YouTube และตรวจคลิปซ้ำแยกตามเพจ</small>" : ""}
    <div class="yt-grid"><label>จำนวนสูงสุดต่อวัน<select name="daily">${Array.from({ length: 24 }, (_, i) => `<option value="${i + 1}" ${i + 1 === times.length ? "selected" : ""}>${i + 1} คลิป</option>`).join("")}</select></label>
    <div class="yt-time-mode"><span>เวลาเริ่มอัปโหลด · เวลาไทย</span>
    <label class="yt-ai-choice"><input type="checkbox" name="ai_times" aria-controls="yt-times" ${r.ai_times ? "checked" : ""}>ให้ AI เลือกเวลาโพสต์</label>
    <span id="yt-times"></span></div></div>
    <small id="yt-ai-hint" hidden>AI แนะนำช่วงเวลาตามเนื้อหา ระบบเลือกเวลาว่าง 07:00–22:30 น. เว้นระยะระหว่างคลิปและไม่เกินจำนวนที่ตั้งไว้ ดูเวลาได้ในปฏิทิน</small>
    <div class="yt-grid"><label>SEO ขั้นต่ำ / 100<input type="number" min="0" max="100" name="seo" required value="${r.seo ?? 75}"></label>
    <label>ความน่าดูขั้นต่ำ / 100<input type="number" min="0" max="100" name="appeal" required value="${r.appeal ?? 75}"></label></div>
    <small>ต้องผ่านทั้งสองคะแนนและได้รับคำแนะนำให้ลง เรียงตามคะแนนเฉลี่ย หากคลิปไม่ผ่านจะเว้นคิวไว้</small>
    <label class="yt-ai-choice"><input type="checkbox" name="growth" ${r.growth ? "checked" : ""}>เน้นคนดูต่อและลดคลิปซ้ำ</label>
    <small>งานใหม่ให้คะแนนช่วงเปิดและความน่าแชร์เพิ่ม ใช้เกณฑ์ความน่าดูกับช่วงเปิดด้วย คิวอัตโนมัติจะข้ามบทสนทนาซ้ำในช่องเดียวกัน และลงจากต้นฉบับเดียวกันไม่เกิน 2 คลิปต่อวัน</small>
    <label id="yt-audience">ผู้ชมสำหรับทุกคลิปที่ลงอัตโนมัติ<select name="audience"><option value="">เลือกประเภทผู้ชม</option><option value="GENERAL" ${r.audience === "GENERAL" ? "selected" : ""}>ไม่ได้สร้างมาเพื่อเด็กโดยเฉพาะ</option><option value="KIDS" ${r.audience === "KIDS" ? "selected" : ""}>สร้างมาเพื่อเด็กโดยเฉพาะ</option></select></label>
    <div id="yt-links" class="affiliate-hint">${icon("affiliate", 16)} ${activeLinks().length ? "เลือก 1 ลิงก์ Affiliate ตามเนื้อหาแต่ละคลิป จาก " + activeLinks().length + " ลิงก์ที่เปิดใช้" : "ยังไม่มีลิงก์ที่เปิดใช้ · เพิ่มสินค้าในเมนู Affiliate"}</div>
    <p id="yt-explain" class="share-note"></p>
    ${S.browser_visible ? '<div id="plan-chrome" class="share-note">โปรดปิด Chrome ที่ใช้ล็อกอินก่อนถึงเวลาลงคลิป <button type="button" class="small" data-do="plan:disconnect">ปิด Chrome ของ MCP</button></div>' : ""}
    <div class="actions form-end"><button type="button" id="yt-back">ยกเลิก</button><button id="yt-save" class="primary">บันทึก</button></div>
  </form>`,
  );
  const form = $("yt-rule"),
    f = form.elements;
  function slots() {
    const prior = Array.from(
      form.querySelectorAll("[name=slot]"),
      (i) => i.value,
    );
    const count = Number(f.daily.value);
    const chosen = Array.from(
      { length: count },
      (_, i) => prior[i] ?? times[i] ?? "",
    );
    for (let i = 0; i < count; i++) {
      if (chosen[i]) continue;
      for (let n = 0; n < 24; n++) {
        const h = String((9 + n) % 24).padStart(2, "0") + ":00";
        if (!chosen.includes(h)) {
          chosen[i] = h;
          break;
        }
      }
    }
    $("yt-times").innerHTML = chosen
      .map(
        (v, i) =>
          `<input name="slot" aria-label="เวลาที่ ${i + 1}" type="time" value="${v}" required>`,
      )
      .join("");
  }
  function timeMode() {
    const enabled = f.ai_times.checked;
    $("yt-times").hidden = enabled;
    $("yt-ai-hint").hidden = !enabled;
    for (const field of form.querySelectorAll("[name=slot]"))
      field.disabled = enabled;
  }
  function update() {
    const off = f.mode.value === "OFF",
      active = f.mode.value === "AUTO";
    f.destination.required = !off;
    f.audience.required = active && !fb;
    f.audience.disabled = fb;
    $("yt-audience").hidden = !active || fb;
    $("yt-links").hidden = !active;
    $("yt-save").textContent = active
      ? "บันทึกและเปิดอัตโนมัติ"
      : off
        ? "ปิดระบบนี้"
        : "บันทึกและวิเคราะห์";
    $("yt-explain").textContent = off
      ? "หยุดการคัดและถอนคิวส่วนกลางที่ยังไม่เริ่ม คิวรายคลิปยังคงอยู่"
      : (active
          ? "จัดคิววันนี้และพรุ่งนี้ต่อเนื่อง นับรวมคิวเดิมของช่อง เมื่อถึงเวลาจะอัปโหลดและเผยแพร่สาธารณะ"
          : "ดูคะแนนและเหตุผลในแท็บผลคัดคลิป โดยไม่สร้างคิวเผยแพร่") +
        " · ประเมินคลิปในคลังและคลิปใหม่ด้วย Codex ใช้โทเคนเฉพาะที่ยังไม่มีผล";
  }
  f.daily.onchange = () => {
    slots();
    timeMode();
  };
  f.ai_times.onchange = timeMode;
  f.mode.onchange = update;
  $("yt-back").onclick = () => $("dialog").close();
  slots();
  timeMode();
  update();
}
async function saveDailyRule(form, values) {
  const platform = form.dataset.platform,
    fb = platform === "facebook";
  const aiTimes = form.elements.ai_times.checked;
  // Retain manual times for switching back. Ignore any incomplete hidden fields.
  const times = Array.from(
    form.querySelectorAll("[name=slot]"),
    (i) => i.value,
  );
  if (aiTimes)
    for (let i = 0; i < times.length; i++) {
      if (times[i] && times.indexOf(times[i]) === i) continue;
      for (let hour = 0; hour < 24; hour++) {
        const h = String((9 + hour) % 24).padStart(2, "0") + ":00";
        if (!times.includes(h)) {
          times[i] = h;
          break;
        }
      }
    }
  const rule = {
    mode: values.mode,
    ai_times: aiTimes,
    growth: form.elements.growth.checked,
    destination: Number(values.destination),
    times: times.sort(),
    seo: Number(values.seo),
    appeal: Number(values.appeal),
    audience: fb ? "" : values.audience,
  };
  if (new Set(rule.times).size !== rule.times.length)
    throw Error("กรุณาเลือกเวลาไม่ซ้ำกัน");
  const d = S.destinations.find((d) => d.id === rule.destination);
  const previous = S[platform].rule.mode === "AUTO";
  const impact = previous
    ? "\nคิว " +
      platforms[platform] +
      " ตามกฎเดิมที่ยังไม่เริ่มจะถูกถอนและจัดใหม่ตามเกณฑ์ คิวรายคลิปยังคงอยู่"
    : "";
  if (rule.mode === "AUTO") {
    if (!d || d.platform !== platform || !d.mcp)
      throw Error(fb ? "เลือกเพจ Facebook" : "เลือกช่อง YouTube");
    if (!fb && !rule.audience) throw Error("เลือกประเภทผู้ชม");
    if (
      !confirm(
        "ยืนยันให้เผยแพร่สาธารณะอัตโนมัติทุกวันที่" +
          (fb ? "เพจ Facebook " : "ช่อง YouTube ") +
          channelLabel(d) +
          "\nสูงสุด " +
          rule.times.length +
          " คลิป/วัน · " +
          (rule.ai_times
            ? "ให้ AI เลือกเวลาโพสต์ 07:00–22:30 น. เวลาไทย"
            : "เวลาไทย " + rule.times.join(", ") + " น.") +
          "\nSEO ≥ " +
          rule.seo +
          " · ความน่าดู ≥ " +
          rule.appeal +
          (activeLinks().length
            ? "\nให้ Codex เลือกลิงก์ Affiliate 1 รายการต่อคลิป"
            : "") +
          "\nใช้ทั้งคลิปในคลังและคลิปใหม่โดยไม่ถามรายคลิป" +
          impact,
      )
    )
      return;
    rule.confirm_public = true;
  } else if (previous && !confirm("หยุดเผยแพร่ตามเกณฑ์ส่วนกลาง?" + impact))
    return;
  await api(platform + "-rule", rule);
  $("dialog").close();
  notify(
    rule.mode === "AUTO"
      ? "เปิดคิวอัตโนมัติแล้ว"
      : rule.mode === "OFF"
        ? "ปิดการคัดคลิปแล้ว"
        : "บันทึกแล้ว · ตรวจผลได้ที่ผลคัดคลิป",
  );
  pickPlatform = platform;
  ytFilter = "all";
  schedulePlatform = scheduleChannel = "";
  if (rule.mode !== "OFF") location.hash = "schedule:picks";
  await refresh(true);
}
async function pauseDailyRule(platform) {
  const { rule, connected } = S[platform];
  if (
    !confirm(
      "พัก Auto " +
        platforms[platform] +
        " และถอนคิวของกฎนี้ที่ยังไม่เริ่ม? ระบบยังประเมินคลิปใหม่ คิวรายคลิปและงานที่เริ่มส่งแล้วจะทำต่อ",
    )
  )
    return;
  const { destination, times, seo, appeal, audience } = rule;
  await api(platform + "-rule", {
    mode: connected ? "REVIEW" : "OFF",
    ai_times: !!rule.ai_times,
    growth: !!rule.growth,
    destination,
    times,
    seo,
    appeal,
    audience,
  });
  notify("พักการเผยแพร่แล้ว");
  await refresh(true);
}
let ytFilter = "all";
function dailyPicks() {
  const available = rulePlatforms.filter((p) => S[p]);
  if (!available.includes(pickPlatform)) pickPlatform = available[0];
  const clips = new Map(S.rendered.map((c) => [c.job, c]));
  const { items, rule, connected } = S[pickPlatform];
  const rows = items.filter((i) => clips.has(i.job));
  const group = (i) =>
    i.prior
      ? "reserved"
      : i.score == null
        ? "waiting"
        : i.skip
          ? "skip"
          : "pass";
  const filters = [
    ["all", "ทั้งหมด"],
    ["pass", "แนะนำให้ลง"],
    ["skip", "ข้าม"],
    ["waiting", "รอผล"],
    ["reserved", "มีประวัติ"],
  ];
  const show = rows.filter((i) => ytFilter === "all" || group(i) === ytFilter);
  return `<section class="panel yt-results"><div class="sectiontitle"><div><h2>ผลคัดคลิปสำหรับ ${platforms[pickPlatform]}</h2><small>${esc(S.destinations.find((d) => d.id === rule.destination)?.name || "ยังไม่ได้เลือกปลายทาง")} · คะแนนจากเนื้อหา ไม่ใช่ยอดดูจริง</small></div><div class="actions"><select id="pick-platform" aria-label="แพลตฟอร์มที่คัดคลิป">${available.map((p) => `<option value="${p}" ${p === pickPlatform ? "selected" : ""}>${platforms[p]}</option>`).join("")}</select><select aria-label="กรองผลคัดคลิป" id="yt-filter">${filters.map(([k, label]) => `<option value="${k}" ${k === ytFilter ? "selected" : ""}>${label} (${rows.filter((i) => k === "all" || group(i) === k).length})</option>`).join("")}</select></div></div>
  ${rows.length ? `<p class="yt-note">SEO ขั้นต่ำ ${rule.seo} · ความน่าดูขั้นต่ำ ${rule.appeal} · เรียงคะแนนเฉลี่ยสูงสุดก่อน${rule.growth ? " · ผลเดิมใช้ 2 คะแนน งานใหม่ใช้ 4 คะแนน" : ""}</p>` : ""}
  ${
    show
      .map((i) => {
        const c = clips.get(i.job),
          waiting = i.score == null;
        const label = i.prior
          ? uploadStates[i.prior]
          : waiting
            ? states[i.state] || "รอผล"
            : i.skip
              ? "ข้าม"
              : "แนะนำให้ลง";
        return `<article class="yt-pick"><button class="yt-thumb" data-do="watch:${i.job}" aria-label="ดูคลิป #${i.job}"><img alt="" loading="lazy" src="/files/${c.project}/${c.path}/cover.jpg">${icon("play", 16)}</button>
    <div class="yt-info"><div class="line wrap">${badge(label, i.prior ? uploadTone(i.prior) : waiting || i.skip ? "warn" : "ok")}<small>คลิป #${i.job} · ${esc(c.name)}</small></div>
    <strong>${esc(i.title || c.title)}</strong>
    <p>${esc(waiting ? i.error || "รอ Codex ประเมินเนื้อหา" : [i.skip, i.reason].filter(Boolean).join(" · "))}</p>
    ${rule.ai_times && !waiting ? '<small class="yt-period">' + (i.period ? "AI แนะนำช่วง" + { MORNING: "เช้า", LUNCH: "พักกลางวัน", EVENING: "เย็น", NIGHT: "ค่ำ", ANY: "เวลาที่ยืดหยุ่น" }[i.period] : "ใช้คะแนนเดิมช่วยเลือกเวลา") + "</small>" : ""}
    ${rule.mode === "REVIEW" && connected && !i.prior && !waiting && !i.skip ? button("plan:pick:" + i.job, "ตั้งเวลาคลิปนี้", "link small", "calendar") : ""}
    ${i.state === "FAILED" ? button("retry:" + i.batch, "ลองประเมินใหม่", "link small") : ""}</div>
    ${waiting ? "" : `<div class="yt-score"><strong>${i.score}<small> / 100</small></strong><span>SEO <b>${i.seo}</b></span><span>ความน่าดู <b>${i.appeal}</b></span>${rule.growth && i.hook_score != null ? `<span>ช่วงเปิด <b>${i.hook_score}</b></span><span>น่าแชร์ <b>${i.viral_score}</b></span>` : ""}</div>`}</article>`;
      })
      .join("") ||
    empty(
      "calendar",
      rows.length ? "ไม่มีคลิปในกลุ่มนี้" : "ยังไม่มีผลคัดคลิป",
      rule.mode === "OFF"
        ? "เปิดโหมดวิเคราะห์อย่างเดียวเพื่อดูคะแนนก่อนลงจริง"
        : "ระบบจะแสดงผลเมื่อมีคลิปที่ตัดเสร็จ",
    )
  }
  </section>`;
}
document.addEventListener("change", (e) => {
  if (e.target.id === "pick-platform") {
    pickPlatform = e.target.value;
    ytFilter = "all";
    $("page").innerHTML = scheduleView();
  } else if (e.target.id === "yt-filter") {
    ytFilter = e.target.value;
    $("page").innerHTML = scheduleView();
  }
});
