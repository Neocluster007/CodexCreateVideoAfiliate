const sizes = [
  ["720x1280", "แนวตั้ง 9:16 · 720 × 1280"],
  ["1080x1920", "แนวตั้ง 9:16 · 1080 × 1920"],
  ["1280x720", "แนวนอน 16:9 · 1280 × 720"],
  ["1920x1080", "แนวนอน 16:9 · 1920 × 1080"],
  ["1080x1080", "สี่เหลี่ยม 1:1 · 1080 × 1080"],
];
const anchors = [
  ["nw", "ซ้ายบน", "↖"],
  ["n", "กลางบน", "↑"],
  ["ne", "ขวาบน", "↗"],
  ["w", "ซ้าย", "←"],
  ["center", "กึ่งกลาง", "●"],
  ["e", "ขวา", "→"],
  ["sw", "ซ้ายล่าง", "↙"],
  ["s", "กลางล่าง", "↓"],
  ["se", "ขวาล่าง", "↘"],
];
const renderDefaults = {
  size: "720x1280",
  framing: "plan",
  anchor: "center",
  show_title: false,
  show_hook: false,
  subtitles: true,
  zoom: true,
  watermark: "",
  watermark_position: "ne",
  watermark_size: 4,
  watermark_opacity: 65,
};
function checkOption(name, label, checked) {
  return `<label class="render-check"><input name="${name}" type="checkbox" ${checked ? "checked" : ""}>${label}</label>`;
}
function renderLabel(options) {
  const r = options || renderDefaults;
  const position =
    r.anchor === "person"
      ? "โฟกัสคน"
      : r.anchor === "motion"
        ? "จุดเคลื่อนไหว"
        : anchors.find((a) => a[0] === r.anchor)?.[1];
  return [
    r.size.replace("x", "×"),
    r.framing === "plan"
      ? "ตามแผน"
      : r.framing === "fit"
        ? "เต็มภาพ"
        : "ครอป " + position,
    r.watermark ? "ลายน้ำ" : "",
    r.show_hook ? "เปิดด้วยฮุก" : "",
    r.show_title ? "ใส่ชื่อ" : "",
    r.subtitles ? "มีซับ" : "ไม่ฝังซับ",
  ]
    .filter(Boolean)
    .join(" · ");
}
function renderFields(options, clip = null) {
  const r = { ...renderDefaults, ...options };
  return `<div class="render-fields">
 <label>ขนาดวิดีโอ<select name="size">${sizes.map(([id, name]) => `<option value="${id}" ${id === r.size ? "selected" : ""}>${name}</option>`).join("")}</select></label>
 <fieldset class="frame-choices"><legend>การจัดภาพ</legend>
 ${[
   ["plan", "ตามแผนไฮไลต์"],
   ["fit", "เก็บภาพเต็ม"],
   ["crop", "ครอปเต็มเฟรม"],
 ]
   .map(
     ([id, name]) =>
       `<label><input type="radio" name="framing" value="${id}" ${r.framing === id ? "checked" : ""}><span>${name}</span></label>`,
   )
   .join("")}</fieldset>
 <div class="render-body ${clip ? "with-preview" : ""}">
 ${
   clip
     ? `<div class="frame-stage"><div class="frame-preview">
 <img alt="ภาพตัวอย่างจากช่วงไฮไลต์" src="/api/project/${clip.pid}/frame?index=${clip.index}&revision=${clip.revision}">
 <span class="frame-mark"></span><span class="frame-title">${esc(clip.title)}</span><span class="frame-sub">ตัวอย่างคำบรรยาย</span></div><small class="preview-note"></small></div>`
     : ""
 }
 <div class="render-options">
 <div class="crop-options">
 ${checkOption("person", "โฟกัสคน · กลับกึ่งกลางเมื่อไม่พบคน", r.anchor === "person")}
 ${checkOption("motion", "เลือกจุดจากการเคลื่อนไหว", r.anchor === "motion")}
 <div class="anchors">
 <div class="anchor-grid">${anchors.map(([id, name, arrow]) => `<label title="${name}"><input type="radio" name="anchor" aria-label="${name}" value="${id}" ${id === r.anchor || (["motion", "person"].includes(r.anchor) && id === "center") ? "checked" : ""}><span>${arrow}</span></label>`).join("")}</div>
 <div>ตำแหน่งครอป<strong class="anchor-label"></strong></div>
 </div></div>
 <small class="frame-help"></small>
 ${checkOption("show_hook", "แสดงประโยคเปิด 3 วินาทีแรก แล้วจึงแสดงชื่อถ้าเลือกไว้", r.show_hook)}
 ${checkOption("show_title", "ใส่ชื่อไฮไลต์ด้านบนคลิป", r.show_title)}
 ${checkOption("subtitles", "ฝังคำบรรยายในคลิป", r.subtitles)}
 ${checkOption("zoom", "ใช้ซูมตามแผนไฮไลต์", r.zoom)}
 ${checkOption("brand", "ใส่ลายน้ำข้อความ", Boolean(r.watermark))}
 <div class="brand-fields">
 <label>ข้อความลายน้ำ<input type="text" name="watermark" value="${esc(r.watermark)}" placeholder="@ชื่อช่อง" maxlength="48"></label>
 <div class="brand-row">
 <label>ตำแหน่ง<select name="watermark_position">${anchors
   .filter(([id]) => id.length === 2)
   .map(
     ([id, label]) =>
       `<option value="${id}" ${id === r.watermark_position ? "selected" : ""}>${label}</option>`,
   )
   .join("")}</select></label>
 <label>ขนาด (%)<input type="number" name="watermark_size" min="2" max="8" value="${r.watermark_size}" required></label>
 <label>ความทึบ (%)<input type="number" name="watermark_opacity" min="10" max="100" value="${r.watermark_opacity}" required></label>
 </div></div>
 </div></div></div>`;
}
function readRender(form) {
  const f = form.elements;
  return {
    size: f.size.value,
    framing: f.framing.value,
    anchor:
      f.framing.value !== "crop"
        ? "center"
        : f.person.checked
          ? "person"
          : f.motion.checked
            ? "motion"
            : f.anchor.value,
    show_title: f.show_title.checked,
    show_hook: f.show_hook.checked,
    subtitles: f.subtitles.checked,
    zoom: f.zoom.checked,
    watermark: f.brand.checked ? f.watermark.value.trim() : "",
    watermark_position: f.watermark_position.value,
    watermark_size: Number(f.watermark_size.value),
    watermark_opacity: Number(f.watermark_opacity.value),
  };
}
function bindRender(form, clip = null) {
  const q = (sel) => form.querySelector(sel);
  const fields = form.elements;
  function draw(e) {
    if (e?.target === fields.person && fields.person.checked)
      fields.motion.checked = false;
    if (e?.target === fields.motion && fields.motion.checked)
      fields.person.checked = false;
    q(".brand-fields").hidden = !fields.brand.checked;
    for (const field of q(".brand-fields").querySelectorAll("input,select"))
      field.disabled = !fields.brand.checked;
    fields.watermark.setCustomValidity(
      fields.brand.checked &&
        !fields.watermark.value.replace(/[{}\\]/g, "").trim()
        ? "กรอกข้อความลายน้ำ"
        : "",
    );
    const r = readRender(form),
      crop = r.framing === "crop",
      auto = ["motion", "person"].includes(r.anchor);
    q(".crop-options").hidden = !crop;
    q(".anchors").hidden = auto;
    q(".anchor-label").textContent =
      anchors.find((a) => a[0] === r.anchor)?.[1] || "";
    q(".frame-help").textContent = !crop
      ? r.framing === "plan"
        ? "เลือกเก็บภาพเต็มหรือครอปตามแผนของแต่ละไฮไลต์"
        : "เห็นทั้งเฟรม เติมขอบดำเมื่อสัดส่วนต่างกัน"
      : r.anchor === "person"
        ? "Codex ดูภาพตัวอย่าง 16 ช่วงต่อคลิป ใช้โทเคนเพิ่มและเลื่อนกรอบกลับกลางเมื่อไม่มีคน"
        : auto
          ? "เลือกจุดคงที่จากบริเวณที่เคลื่อนไหวเด่นในแต่ละคลิป หากไม่พบจะใช้กึ่งกลาง"
          : "เลื่อนกรอบได้ตามแนวที่มีภาพส่วนเกิน";
    if (!clip) return;
    const preview = q(".frame-preview"),
      img = q(".frame-preview img");
    const [w, h] = r.size.split("x").map(Number);
    preview.dataset.shape =
      w === h ? "square" : w < h ? "portrait" : "landscape";
    const frame = r.framing === "plan" ? clip.framing : r.framing;
    img.style.objectFit = frame === "crop" ? "cover" : "contain";
    const pos = crop && !auto ? anchors.findIndex((a) => a[0] === r.anchor) : 4;
    img.style.objectPosition =
      (pos % 3) * 50 + "% " + Math.floor(pos / 3) * 50 + "%";
    const mark = q(".frame-mark");
    mark.textContent = r.watermark;
    mark.dataset.corner = r.watermark_position;
    mark.style.opacity = r.watermark_opacity / 100;
    mark.style.fontSize = r.watermark_size * Math.min(1, h / w) + "cqw";
    const opening = r.show_hook && clip.hook;
    q(".frame-title").hidden = !opening && !r.show_title;
    q(".frame-title").textContent = opening || clip.title;
    q(".frame-sub").hidden = !r.subtitles;
    q(".preview-note").textContent = img.dataset.failed
      ? "ไม่พบเฟรมตัวอย่าง"
      : auto
        ? "ตัวอย่างกึ่งกลาง · หาจุดจริงตอนตัด"
        : clip.all
          ? "ตัวอย่างจากไฮไลต์แรก"
          : "ตัวอย่างก่อนซูม";
  }
  if (clip)
    q(".frame-preview img").onerror = () => {
      const img = q(".frame-preview img");
      img.dataset.failed = "1";
      img.hidden = true;
      draw();
    };
  form.addEventListener("input", draw);
  form.addEventListener("change", draw);
  draw();
}
let currentProject;
function openRender(index, job = null) {
  const project = currentProject;
  const all = index === -1;
  const h = job ? null : project.plan.highlights[all ? 0 : index];
  const clip = job
    ? {
        pid: job.pid,
        revision: job.revision,
        index: job.clip_index,
        title: job.highlight_title,
        hook: job.highlight_hook,
        framing: job.framing,
      }
    : {
        pid: project.id,
        revision: project.revision,
        index: all ? 0 : index,
        title: h.title,
        hook: h.hook,
        framing: h.framing,
        all,
      };
  const options = job
    ? job.render
    : project.editing_rule?.render || S.config.editing_rule?.render;
  dialog(
    job
      ? "แก้ไขงาน #" + job.id
      : all
        ? "ตั้งค่าทุกไฮไลต์"
        : "ตั้งค่าวิดีโอก่อนตัด",
    `<form id="render-job" data-index="${index}" data-project="${clip.pid}" data-revision="${clip.revision}" data-job="${job?.id || ""}">
 <p class="render-name">${all ? "ใช้กับทั้ง " + project.plan.highlights.length + " คลิป โดยแต่ละคลิปใช้ชื่อของตัวเอง" : esc(clip.title)}</p>
 ${renderFields(options, clip)}
 <div class="actions right"><button type="button" data-do="closeRule">ยกเลิก</button><button class="primary">${job ? "บันทึกงานนี้" : all ? "เข้าคิวทั้งหมด" : "เข้าคิวตัดต่อ"}</button></div>
 </form>`,
  );
  bindRender($("render-job"), clip);
}
async function submitRender(form) {
  const { project, index, revision, job } = form.dataset;
  const render = readRender(form);
  if (job) await api("render/" + job, render);
  else
    await api("project/" + project, {
      op: "render",
      index: Number(index),
      revision: Number(revision),
      render,
    });
  $("dialog").close();
  notify(
    job ? "บันทึกการตั้งค่างาน #" + job + " แล้ว" : "ส่งเข้าคิวตัดต่อแล้ว",
  );
  if (!job) location.hash = "jobs:editing";
  await refresh(true);
}
