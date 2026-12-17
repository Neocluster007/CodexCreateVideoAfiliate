let insightSort = "new";
const metricPct = (value) =>
  Number.isFinite(value) ? Number(value.toFixed(1)) + "%" : "—";
const metricTime = (value) =>
  Number.isFinite(value)
    ? Math.floor(value / 60) + ":" + String(value % 60).padStart(2, "0")
    : "—";
function midpoint(values) {
  if (!values.length) return null;
  const a = [...values].sort((x, y) => x - y);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
}
function insightCard(label, value, hint) {
  return `<div><span>${label}</span><strong>${value}</strong><small>${hint}</small></div>`;
}
const watchLabel = () => (insightSort === "swiped" ? "ปัดผ่าน" : "อยู่ดูต่อ");
function insightBar(value) {
  return Number.isFinite(value)
    ? `<span class="watch-bar" aria-hidden="true"><progress max="100" value="${value}"></progress></span>`
    : "";
}
function insightRow(clip, analysis, stale, opening) {
  const m = clip.metrics,
    delta =
      clip.prior_views != null && m.views != null
        ? m.views - clip.prior_views
        : null;
  const rate = insightSort === "swiped" ? m.swiped : m.stayed;
  const change =
    delta == null
      ? ""
      : `<small title="เทียบกับ ${date(clip.prior_time)} น.">${delta > 0 ? "+" : ""}${n(delta)} จากครั้งก่อน</small>`;
  const studio = clip.vid
    ? `https://studio.youtube.com/video/${clip.vid}/analytics/hub_overview`
    : "";
  const age = clip.observed
    ? Math.max(0, (clip.observed - clip.published) / 3600)
    : null;
  const caption =
    age == null
      ? "ยังไม่มีสถิติ"
      : age < 1
        ? "เก็บข้อมูลในชั่วโมงแรก"
        : `เก็บเมื่ออายุ ${n(+age.toFixed(1))} ชม.`;
  const chart = `<div class="ia-data">
 ${[
   ["ยอดดูที่มีส่วนร่วม", n(m.engaged)],
   insightSort === "swiped"
     ? ["อยู่ดูต่อ", metricPct(m.stayed)]
     : ["ปัดผ่าน", metricPct(m.swiped)],
   ["มาจากฟีด Shorts", metricPct(m.feed)],
   ["มาจากการค้นหา", metricPct(m.search)],
   ["มาจากหน้าช่อง", metricPct(m.channel_page)],
   ["การกดชอบ", n(m.likes)],
   ["การแชร์", n(m.shares)],
   ["ความยาวคลิป", metricTime(clip.duration)],
   ...(m.impressions != null
     ? [
         ["การแสดงผล", n(m.impressions)],
         ["อัตราคลิก", metricPct(m.ctr)],
       ]
     : []),
 ]
   .map(([k, v]) => `<span>${k}<b>${v}</b></span>`)
   .join("")}</div>`;
  return `<details class="ia-row" data-keep="insight-${clip.id}">
 <summary><span class="ia-title"><strong>${esc(clip.title)}</strong><small>#${clip.job} · ${date(clip.published)} น. · ${caption}</small></span>
 <span class="ia-cell"><small>ยอดดู</small><b>${n(m.views)}</b>${change}</span>
 <span class="ia-cell ${insightSort === "swiped" ? "ia-swipe" : ""}"><small>${watchLabel()}</small><b>${metricPct(rate)}</b>${insightBar(rate)}</span>
 <span class="ia-cell"><small>ดูเฉลี่ย</small><b>${metricTime(m.avg_seconds)}</b></span>
 ${icon("down", 16)}</summary>
 <div class="ia-detail">${chart}
 ${
   analysis
     ? `<div class="ia-advice"><h3>${stale ? "ผลวิเคราะห์ครั้งก่อน" : "ข้อสังเกตจาก Codex"}</h3><p>${esc(analysis.finding)}</p>
 ${opening ? `<h3>ซับเดิมช่วง 4 วินาทีแรก</h3><p>“${esc(opening)}”</p>` : ""}
 <h3>ลองแก้แบบนี้</h3><p>${esc(analysis.test)}</p><h3>ตัวอย่างประโยคเปิด</h3><p>“${esc(analysis.hook)}”</p></div>`
     : ""
 }
 <div class="actions">${studio ? `<a href="${studio}" target="_blank" rel="noreferrer">ดูใน Studio ↗</a><a href="${esc(clip.url)}" target="_blank" rel="noreferrer">เปิดคลิป ↗</a>` : ""}
 ${clip.observed ? `<small>อ่านข้อมูล ${date(clip.observed)} น.</small>` : ""}</div></div></details>`;
}
function analyticsView(a) {
  const title = "วิเคราะห์ช่อง",
    subtitle = "YouTube · เฉพาะคลิป On Air ที่บันทึกใน Content Factory";
  if (!a.channels.length)
    return (
      heading(title, subtitle) +
      card(
        "YouTube Studio",
        empty(
          "analytics",
          "ยังไม่มีคลิป YouTube ที่ยืนยันการเผยแพร่",
          "เปิดสรุปการอัปโหลดเพื่อตรวจผลและบันทึกลิงก์โพสต์",
          go("publications", "สรุปการอัปโหลด", "soft"),
        ),
      )
    );
  const { clips, review, sync, offset, page_size: limit } = a;
  const ch = a.channels.find((d) => d.id === a.channel);
  const measured = clips.filter((c) => c.metrics.views != null),
    read = measured.length;
  const values = (k) =>
    measured.map((c) => c.metrics[k]).filter(Number.isFinite);
  const total = (k) =>
    values(k).length ? n(values(k).reduce((x, y) => x + y, 0)) : "—";
  const stays = values("stayed"),
    swipes = values("swiped"),
    last = Math.max(0, ...clips.map((c) => c.observed || 0));
  const busy =
    review &&
    (["QUEUED", "RUNNING"].includes(review.state) ||
      review.state.startsWith("WAIT"));
  const active = sync.running;
  const fresh = review?.state === "COMPLETED" && !review.stale;
  const controls = `<button data-do="insight:${active ? "stop" : "sync"}" class="${read ? "" : "primary"}">${icon(active ? "pause" : "refresh", 16)}${active ? "หยุดดึงข้อมูล" : "ดึงสถิติ Studio"}</button>
 <button data-do="insight:analyze" class="${read && !fresh ? "primary" : "soft"}" ${!read || busy || active || fresh ? "disabled" : ""}>${icon("analytics", 16)}${busy ? "รอผล Codex" : fresh ? "วิเคราะห์แล้ว" : "วิเคราะห์ด้วย Codex"}</button>`;
  const channel = `<div class="ia-toolbar"><label>${platformIcon("youtube")}<select id="insight-channel" aria-label="ช่อง YouTube">${a.channels.map((c) => `<option value="${c.id}" ${c.id === a.channel ? "selected" : ""}>${esc(c.name)} · ${n(c.total)} คลิป</option>`).join("")}</select></label>
 <small>${last ? "อัปเดตล่าสุด " + date(last) + " น. · เวลาไทย" : "กดดึงสถิติเพื่อเปิด Studio ใน Chrome ของระบบ"}</small></div>`;
  const message = active
    ? `<div class="ia-progress" role="status">กำลังอ่าน ${esc(a.channels.find((d) => d.id === sync.channel)?.name || "YouTube Studio")} · ตรวจแล้ว ${sync.done} จาก ${sync.total} คลิป<progress max="${sync.total}" value="${sync.done}"></progress><small>โปรดเปิดหน้าต่าง Chrome ไว้จนอ่านเสร็จ</small></div>`
    : sync.channel === a.channel && sync.offset === offset && sync.error
      ? `<div class="banner">${esc(sync.error)} ${go("accounts", "ตรวจบัญชี", "link")}</div>`
      : "";
  const stats = `<div class="ia-stats panel">${insightCard(ch.total > limit ? "ยอดดูรวมหน้านี้" : "ยอดดูรวม", total("views"), `มีข้อมูล ${read} จาก ${clips.length} คลิป`)}${insightCard("ยอดดูที่มีส่วนร่วม", total("engaged"), "จาก " + values("engaged").length + " คลิป")}${insightCard("อยู่ดูต่อ", metricPct(midpoint(stays)), "ค่ากลาง " + stays.length + " คลิป")}${insightCard("ปัดผ่าน", metricPct(midpoint(swipes)), "ค่ากลาง " + swipes.length + " คลิป")}</div>`;
  const report = review?.result;
  const info = busy
    ? `<p>${state(review.state)} รอผลวิเคราะห์งาน #${review.id} · เปิดหน้าอื่นได้</p>`
    : review?.state === "FAILED"
      ? `<p class="bad">${esc(review.error)} ${go("control", "ตรวจ Codex", "link")}</p>`
      : report
        ? `<p>${esc(report.summary)}</p><div class="ia-test"><b>การทดลองครั้งถัดไป</b><p>${esc(report.experiment)}</p></div>`
        : read
          ? `<p>กด “วิเคราะห์ด้วย Codex” เพื่อดูจุดที่ควรทดสอบและตัวอย่างประโยคเปิดรายคลิป ระบบส่งสถิติ ชื่อคลิป และซับช่วงเปิดที่มีให้ Codex ครั้งเดียวสำหรับชุดนี้</p>`
          : `<p>เริ่มจากดึงสถิติด้วยบัญชี YouTube Studio ที่เชื่อมต่ออยู่ การอ่านตัวเลขและเปิดดูรายงานเดิมไม่ใช้โทเคน Codex</p>`;
  const focus = measured
    .filter((c) => Number.isFinite(c.metrics.swiped))
    .sort((a, b) => b.metrics.swiped - a.metrics.swiped)
    .slice(0, 3);
  const shortcuts =
    focus.length && !active
      ? `<div class="ia-focus"><span>ปัดผ่านสูงสุดในหน้านี้</span>${focus.map((c) => `<button class="small" data-inspect="${c.id}" title="${esc(c.title)}">#${c.job} · ${metricPct(c.metrics.swiped)} ${icon("down", 14)}</button>`).join("")}</div>`
      : "";
  const advice = `<section class="panel ia-summary"><div class="sectiontitle"><h2>${icon("analytics", 19)} ${report ? "ผลวิเคราะห์จาก Codex" : "ทำไมคลิปถึงไม่วิ่ง"}</h2>${report ? badge(review.stale ? "ข้อมูลเปลี่ยนแล้ว · ผลครั้งก่อน" : report.clips.length + " คลิป · วิเคราะห์ " + date(review.updated) + " น.", review.stale ? "warn" : "purple") : ""}</div>${info}${shortcuts}</section>`;
  const ordered = [...clips];
  if (insightSort !== "new")
    ordered.sort(
      (a, b) => (b.metrics[insightSort] ?? -1) - (a.metrics[insightSort] ?? -1),
    );
  const select = `<select id="insight-sort" aria-label="เรียงคลิป">${[
    ["new", "ล่าสุดก่อน"],
    ["views", "ยอดดูสูงสุด"],
    ["stayed", "อยู่ดูต่อสูงสุด"],
    ["swiped", "ปัดผ่านสูงสุด"],
  ]
    .map(
      ([key, text]) =>
        `<option value="${key}" ${insightSort === key ? "selected" : ""}>${text}</option>`,
    )
    .join("")}</select>`;
  const pager =
    ch.total > limit
      ? `<div class="actions">${offset ? go("analytics:" + ch.id + ":" + Math.max(0, offset - limit), "ก่อนหน้า") : ""}<small>${offset + 1}–${offset + clips.length} จาก ${ch.total} คลิป</small>${offset + limit < ch.total ? go("analytics:" + ch.id + ":" + (offset + limit), "ถัดไป") : ""}</div>`
      : "";
  const table = `<section class="panel ia-table"><div class="sectiontitle"><h2>ผลรายคลิป</h2>${select}</div><p>กดชื่อคลิปเพื่อดูแหล่งที่มาของยอดดูและข้อเสนอแนะ · ขีดหมายถึงยังไม่มีข้อมูล</p><div class="ia-head"><span>วิดีโอ / เวลาเผยแพร่</span><span>ยอดดู</span><span>${watchLabel()}</span><span>ดูเฉลี่ย</span></div>
 ${ordered
   .map((c) =>
     insightRow(
       c,
       report?.clips.find((r) => r.id === c.job),
       review?.stale,
       review?.openings?.[c.job],
     ),
   )
   .join("")}${pager}</section>`;
  return (
    heading(title, subtitle, controls) +
    `<div class="ia-page">${channel}${message}${stats}${advice}${table}
 <details class="panel ia-guide" data-keep="insight-guide"><summary>วิธีอ่านตัวเลขและข้อจำกัด</summary>
 <p>สถิติสะสมตั้งแต่เผยแพร่ของคลิปในหน้านี้ คลิปใหม่มีเวลาสะสมยอดน้อยกว่า ควรเทียบตอนอายุใกล้กัน การเปิดหน้านี้จะแสดงข้อมูลที่บันทึกล่าสุด</p>
 <p>อยู่ดูต่อและปัดผ่านเป็นค่ามัธยฐานของเปอร์เซ็นต์รายคลิปที่มีข้อมูล แต่ละคลิปมีน้ำหนักเท่ากัน สัดส่วนจากฟีด Shorts บอกที่มาของยอดดู ไม่บอกจำนวนครั้งที่คลิปถูกแสดง</p>
 <p>เวลาเฉลี่ยแสดงเป็นนาทีและวินาที สำหรับ Shorts ค่านี้อิงการดูที่มีส่วนร่วมและอาจยาวกว่าคลิปเมื่อดูซ้ำ หากมีคนดูน้อย ควรใช้ข้อสังเกตเป็นแนวทางทดลองก่อนสรุปสาเหตุ</p>
 <a href="https://support.google.com/youtube/answer/11914225?hl=th" target="_blank" rel="noreferrer">คู่มือระบบแนะนำ Shorts ของ YouTube ↗</a></details></div>`
  );
}
async function insightAction(op) {
  const { channel, offset } = S.analytics;
  const result = await api("analytics", { op, channel, offset });
  if (op === "analyze")
    notify(
      result.existing
        ? "ใช้ผลหรือคิวเดิมของข้อมูลชุดนี้"
        : "เพิ่มงานวิเคราะห์ #" + result.job + " แล้ว",
    );
  if (op === "stop") notify("กำลังหยุดอ่านข้อมูล");
  await refresh(true);
}
document.addEventListener("change", (e) => {
  if (e.target.id === "insight-channel")
    location.hash = "analytics:" + e.target.value;
  if (e.target.id === "insight-sort") {
    insightSort = e.target.value;
    refresh(true).catch(err);
  }
});

document.addEventListener("click", (e) => {
  const item = e.target.closest("button[data-inspect]");
  if (!item) return;
  const row = document.querySelector(
    `[data-keep="insight-${Number(item.dataset.inspect)}"]`,
  );
  if (!row) return;
  row.open = true;
  row.querySelector("summary").focus({ preventScroll: true });
  row.scrollIntoView({ block: "start" });
});
