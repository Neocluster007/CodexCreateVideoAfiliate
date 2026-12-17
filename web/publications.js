// Keep each channel's receipt separate, including jobs whose local media has been removed.
const publicationGroups = [
  ["air", "On Air", "done"],
  ["review", "รอยืนยัน", "search"],
  ["queue", "คิวและกำลังส่ง", "time"],
  ["failed", "ไม่สำเร็จ / ยกเลิก", "fail"],
];
function publicationGroup(u) {
  if (u.state === "PUBLISHED") return "air";
  if (["UPLOADED", "CHECK"].includes(u.state)) return "review";
  if (["FAILED", "CANCELLED"].includes(u.state)) return "failed";
  return "queue";
}
const canCheckYoutube = (u) =>
  u.platform === "youtube" &&
  Boolean(
    u.youtube_url ||
      u.publish_started ||
      u.events?.some((e) => e.state === "PUBLISHING"),
  ) &&
  (["CHECK", "UPLOADED"].includes(u.state) ||
    (u.state === "PUBLISHED" && !u.url));
function publicationView() {
  const platform = Object.hasOwn(platforms, pid) ? pid : "",
    group = publicationGroups.some(([k]) => k === section) ? section : "air",
    all = S.uploads || [],
    records = all.filter((u) => !platform || u.platform === platform),
    count = (k) => records.filter((u) => publicationGroup(u) === k).length,
    link = (k, g) => "#publications:" + (k || "all") + ":" + g;
  const platformTabs = ["", "youtube", "tiktok", "facebook"]
    .map(
      (k) =>
        `<a href="${link(k, group)}" ${platform === k ? 'aria-current="page"' : ""}>${k ? platformIcon(k) : icon("control", 16)}${k ? platforms[k] : "ทั้งหมด"}</a>`,
    )
    .join("");
  const stats = publicationGroups
    .map(
      ([k, label, ic]) =>
        `<a class="pub-stat" href="${link(platform, k)}" ${k === group ? 'aria-current="page"' : ""}><span>${icon(ic, 17)}${label}</span><strong>${n(count(k))}</strong></a>`,
    )
    .join("");
  const title = publicationGroups.find(([k]) => k === group)[1];
  const sortTime = (u) =>
    group === "air"
      ? u.published || u.updated
      : group === "queue"
        ? u.scheduled || u.created
        : u.updated;
  const list = records
    .filter((u) => publicationGroup(u) === group)
    .sort(
      (a, b) =>
        (group === "queue" ? 1 : -1) * (sortTime(a) - sortTime(b)) ||
        b.id - a.id,
    );
  const covers = new Map((S.rendered || []).map((c) => [c.job, c]));
  const rows = list
    .map((u) => {
      const clip = covers.get(u.job);
      const timeLabel =
        group === "air"
          ? u.detail?.startsWith("ผู้ใช้ยืนยัน")
            ? "ยืนยันเมื่อ"
            : "เผยแพร่"
          : group === "queue" && u.scheduled
            ? "กำหนด"
            : "อัปเดต";
      return `<div class="pub-row">
       <button class="pub-clip" data-do="receipt:${u.id}">
       ${clip ? `<img src="/files/${esc(clip.project)}/${esc(clip.path)}/cover.jpg" loading="lazy" alt="">` : `<span class="pub-empty-cover">${icon("play", 16)}</span>`}
       <span><strong>${esc(u.title)}</strong><span class="pub-channel">${platformIcon(u.platform)} ${platforms[u.platform]} · ${esc(u.name)} · #${u.job}</span>
       <small>${timeLabel} ${date(sortTime(u))} น.</small></span></button>
       <div class="pub-status">${badge(group === "air" ? "On Air" : uploadStates[u.state], group === "air" ? "ok" : u.state === "UPLOADED" ? "purple" : uploadTone(u.state))}</div>
       <div class="actions pub-links">
       ${group === "air" && u.url ? `<a class="pub-open" href="${esc(u.url)}" target="_blank" rel="noopener noreferrer">เปิดโพสต์ ↗</a><button class="small" data-do="publication:copy:${u.id}" aria-label="คัดลอกลิงก์คลิป #${u.job}" title="คัดลอกลิงก์">${icon("copy", 15)}</button>` : ""}
       ${canCheckYoutube(u) ? button("publication:check:" + u.id, "ตรวจ YouTube", "soft small", "refresh") : ""}
       ${button("receipt:" + u.id, "รายละเอียด", "link small")}
       </div></div>`;
    })
    .join("");
  const action = records.some(canCheckYoutube)
    ? button("publication:check:0", "ตรวจลิงก์ YouTube", "soft", "refresh")
    : "";
  return (
    heading(
      "สรุปการอัปโหลด",
      "ดูผลแยกตามแพลตฟอร์มและช่องปลายทาง · เวลาไทย",
      action,
    ) +
    `<div class="pub-platforms" aria-label="แพลตฟอร์ม">${platformTabs}</div>
    <div class="pub-stats">${stats}</div>
    <section class="panel pub-list"><div class="sectiontitle"><h2>${title} · ${platform ? platforms[platform] : "ทุกแพลตฟอร์ม"}</h2>${badge(n(list.length) + " รายการ", "purple")}</div>
    ${group === "review" ? '<p class="pub-explain">คลิปที่ส่งไฟล์แล้วจะย้ายไป On Air เมื่อยืนยันการเผยแพร่ได้ การตรวจผลจะไม่ส่งไฟล์ซ้ำ</p>' : ""}
    ${rows || empty("upload", group === "air" ? "ยังไม่มีคลิปที่ยืนยันว่า On Air" : "ไม่มีรายการในกลุ่มนี้", group === "air" && count("review") ? "ตรวจรายการรอยืนยันเพื่อดูคลิปที่ยังไม่มีผลเผยแพร่" : "เลือกแพลตฟอร์มหรือสถานะอื่นเพื่อดูรายการ")}</section>`
  );
}
async function publicationAction(op, extra) {
  const id = Number(extra);
  if (op === "copy") {
    const u = $("dialog").open
      ? await api("uploads/" + id)
      : S.uploads?.find((row) => row.id === id);
    if (u?.state !== "PUBLISHED" || !u.url) return;
    try {
      await navigator.clipboard.writeText(u.url);
      if ($("receipt") && $("dialog").open)
        $("receipt").querySelector(".share-note").textContent =
          "คัดลอกลิงก์โพสต์แล้ว";
      else notify("คัดลอกลิงก์โพสต์แล้ว");
    } catch {
      dialog(
        "คัดลอกลิงก์โพสต์",
        `<input readonly id="pub-url" value="${esc(u.url)}">`,
      );
      $("pub-url").select();
    }
    return;
  }
  if (op === "check") {
    notify("กำลังตรวจผลจาก YouTube โดยไม่ส่งไฟล์ซ้ำ");
    const info =
      $("dialog").open &&
      $("receipt")?.dataset.id === String(id) &&
      $("receipt").querySelector(".share-note");
    if (info) info.textContent = "กำลังตรวจผลจาก YouTube…";
    const result = await api("youtube-check/" + id, {}).catch((error) => {
      if (info) info.textContent = error.message;
      throw error;
    });
    if (info && !result.confirmed)
      info.textContent =
        "ยังยืนยันสถานะสาธารณะไม่ได้ ตรวจช่องหรือฉบับร่างอีกครั้ง ระบบจะไม่ส่งไฟล์ซ้ำ";
    if (id && $("dialog").open && $("receipt")?.dataset.id === String(id))
      await showReceipt(id, true);
    await refresh(true);
    notify(
      result.confirmed
        ? `ยืนยัน On Air แล้ว ${n(result.confirmed)} จาก ${n(result.checked)} รายการ`
        : result.checked
          ? "ยังยืนยันคลิปสาธารณะไม่ได้ ลองตรวจอีกครั้งภายหลัง"
          : "ไม่มีรายการที่มีข้อมูลเพียงพอให้ตรวจอัตโนมัติ",
    );
  }
}
