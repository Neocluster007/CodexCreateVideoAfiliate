function moralGallery() {
  return `<section class="panel shop-gallery moral-gallery">
    <div class="drama-poster">
      <img src="/static/moral-sample.jpg" alt="ภาพจากละครตัวอย่าง เงินทอนของแม่ค้าข้าวแกง">
      <div>${["เปิดปม","ขัดแย้ง","หักมุม"].map((x,i)=>`<span><b>00:${i?i*10:"00"}</b>${x}</span>`).join("")}</div>
    </div>
    <div><div class="shop-meta">แนวตั้ง 9:16　·　30 วินาที　·　3 ฉาก</div>
    <h2>ละครคุณธรรม</h2>
    <p>เริ่มจากชื่อเรื่องเดียว ให้ Astra ผูกปม พาไปถึงจุดหักมุม แล้วจบด้วยข้อคิดในบทสนทนาไทย</p>
    <p>ใช้ตัวละครคู่เดิมทั้งเรื่อง พร้อมพรอมต์ภาษาอังกฤษแยกฉากและข้อห้ามสำหรับสร้างวิดีโอ</p>
    <div class="actions">${button("series:moral", "ใช้แม่แบบละครคุณธรรม", "primary", "series") + button("series:moral-demo","ดูตัวอย่าง 30 วิ", "soft","play")}</div></div></section>`;
}

function moralDialog(board) {
  const project = board.projects.find(p=>p.id===board.id);
  const saved = project?.moral_defaults || {};
  const check = key => saved[key] === false ? "" : "checked";
  dialog("ละครคุณธรรม 30 วินาที", `<form id="series-moral" class="drama-form">
    <div class="drama-clock">${["เปิดเรื่อง","จุดขัดแย้ง","หักมุมและข้อคิด"].map((s,i)=>`<span><b>${i*10}–${i*10+10} วิ</b>${s}</span>`).join("")}</div>
    <label>ชื่อเรื่อง<input name="title" autofocus required maxlength="80" placeholder="เช่น เงินทอนของแม่ค้าข้าวแกง"></label>
    <small>${project ? "เพิ่มตอนใหม่ใน " + esc(project.name) : "สร้างโปรเจกต์แนวตั้งใหม่ตามชื่อเรื่อง"} · บทสนทนาไทย 2 เสียง</small>
    <details class="drama-options"><summary>ตั้งค่าเรื่องและวิดีโอ</summary>
      <label>อารมณ์เรื่อง<select name="tone">${["อัตโนมัติ","อบอุ่น","สะเทือนใจ","ลุ้นระทึก","ตลกปนซึ้ง"].map(x=>`<option ${x===saved.tone?"selected":""}>${x}</option>`).join("")}</select></label>
      <label>สถานที่<input name="setting" maxlength="120" placeholder="ให้ AI เลือก" value="${esc(saved.setting)}"></label>
      <label>ข้อคิดที่อยากฝาก<input name="lesson" maxlength="140" placeholder="ให้ AI คิดจากเรื่อง" value="${esc(saved.lesson)}"></label>
      <label>คู่ตัวละคร<select name="pairing">${[["auto","ให้ AI เลือกจากชื่อเรื่อง"],["mixed","ชายและหญิง"],["women","ผู้หญิง 2 คน"],["men","ผู้ชาย 2 คน"]].map(([k,t])=>`<option value="${k}" ${saved.pairing===k?"selected":""}>${t}</option>`).join("")}</select></label>
      <label>รายละเอียดตัวละคร<textarea name="characters" maxlength="300" rows="2" placeholder="เช่น แม่ค้าข้าวแกงกับคนขับรถรับจ้าง">${esc(saved.characters)}</textarea></label>
      <label>แนวทางกำกับเพิ่มเติม<textarea name="direction" maxlength="450" rows="2" placeholder="เช่น เผยความจริงผ่านสิ่งของชิ้นเดียว">${esc(saved.direction)}</textarea></label>
      <label>ข้อห้ามเพิ่มเติมใน Negative prompt<input name="avoid" maxlength="250" placeholder="เช่น No flashbacks" value="${esc(saved.avoid)}"></label>
      <label class="series-check"><input type="checkbox" name="fallback" ${check("fallback")}> ใช้เสียงไทยสำรองที่ปรับโทนเมื่อ Edge TTS ให้เสียงหลักไม่ได้</label>
      <label class="series-check"><input type="checkbox" name="music" ${check("music")}> ดนตรีประกอบ</label>
      <label class="series-check"><input type="checkbox" name="subtitles" ${check("subtitles")}> แสดงซับไทยในคลิป</label>
      ${board.brand?.enabled ? `<label class="series-check"><input type="checkbox" name="watermark" ${check("watermark")}> ใส่ลายน้ำ PNG ที่บันทึกไว้</label>` : ""}
      <small>จำตัวเลือกสำหรับตอนถัดไปในโปรเจกต์นี้</small>
    </details>
    <div class="series-hint">MP4 ใช้ภาพนิ่งสมจริง 6 ช็อต ตัดสลับตามเสียง Edge TTS พร้อมบทและพรอมต์สำหรับสร้างภาพเคลื่อนไหวแยกฉาก</div>
    <div class="actions"><button class="primary" value="render">สร้างคลิป 30 วินาที</button><button value="draft">สร้างเฉพาะบทและพรอมต์</button></div>
  </form>`);
}
async function submitMoral(form, v, btn) {
  const title = v.title.trim();
  if (!title) throw Error("กรุณาใส่ชื่อเรื่อง");
  const draft = btn?.value === "draft";
  const sid = S.series.id || "";
  if (form.dataset.busy) return;
  form.dataset.busy = "1";
  try {
    const r = await api("series-moral", {sid, draft, moral:{title,tone:v.tone,setting:v.setting,
      lesson:v.lesson,pairing:v.pairing,characters:v.characters,direction:v.direction,avoid:v.avoid,fallback:!!v.fallback,music:!!v.music,
      subtitles:!!v.subtitles,watermark:!!v.watermark}});
    $("dialog").close();
    notify(draft ? "เข้าคิวเขียนบทและพรอมต์แล้ว" : "เข้าคิวสร้างละครคุณธรรมแล้ว");
    if (sid) await refresh(true);
    else location.hash = "series:" + r.id;
  } finally {delete form.dataset.busy;}
}
function promptBox(id, label, value) {
  return `<div class="drama-prompt"><div class="sectiontitle"><b>${label}</b>${button("series:copy-moral:"+id,"คัดลอก","small soft")}</div><textarea id="${id}" readonly rows="5">${esc(value)}</textarea></div>`;
}
async function moralScript(ep) {
  const item = await api(`series/${S.series.id}/${ep.number}/th/script`);
  const p = item.plan;
  const cast = Object.entries(p.cast).map(([key,c])=>`<details class="drama-options">
    <summary>${esc(c.name)} · ${esc(key)}</summary>
    ${[["เพศและอายุ",c.gender+" · "+c.age+" ปี"],["รูปร่างและส่วนสูง",c.build],["ใบหน้าและสีผิว",c.face],["ทรงและสีผม",c.hair],["เครื่องแต่งกาย",c.clothes],["เครื่องประดับและของติดตัว",c.accessories],["นิสัยและน้ำเสียง",c.personality],["จุดสังเกต",c.signature]].map(([k,v])=>row(k,esc(v))).join("")}
    </details>`).join("");
  const scenes = p.scenes.map((s,i)=>`<section class="drama-scene">
    <small>ฉากที่ ${s.number}　·　00:${i?i*10:"00"}–00:${s.end}　·　10 วินาที</small>
    <h3>${esc(s.beat)}</h3>
    ${[["สถานที่",s.location],["บรรยากาศ",s.atmosphere],["ตัวละคร",s.characters.join(" · ")],["การกระทำและสีหน้า",s.action],["มุมและการเคลื่อนกล้อง",s.camera],["แสงและโทนสี",s.lighting],["เสียงประกอบ",s.sound]].map(([k,v])=>`<p><b>${k}</b>　${esc(v)}</p>`).join("")}
    <div class="series-hint">${s.dialogue.map(d=>`<p><strong>${esc(p.cast[d.id].name)}</strong>　“${esc(d.text)}”</p>`).join("")}</div>
    ${promptBox("prompt-"+i,"Video prompt · English",s.prompt)}</section>`).join("");
  const work = S.series.story;
  const busy = work && !["CANCELLED","COMPLETED"].includes(work.state);
  dialog("บทและพรอมต์ละครคุณธรรม",`<div class="drama-book">
    <div><small>01　ชื่อเรื่อง</small><h2>${esc(p.title)}</h2><p>${esc(p.summary)}</p><strong>ข้อคิด　${esc(p.lesson)}</strong></div>
    ${item.draft&&!busy ? button("series:produce-moral:"+ep.number,"สร้างคลิปจากบทนี้","primary") : ""}
    <h3>02　ตัวละครประจำเรื่อง · Character Bible</h3>${cast}
    <h3>03　พรอมต์วิดีโอ 3 ฉาก</h3>${scenes}
    ${promptBox("prompt-negative","04　Negative prompt",p.negative)}
    <div class="actions">${button("series:copy-moral:all","คัดลอกพรอมต์ทุกฉาก","soft")}
    ${button("series:export-moral:"+ep.number,"ดาวน์โหลดบท JSON")}</div></div>`);
}
async function moralAction(action,value) {
  if (action==="copy-moral") {
    const ids = value==="all" ? ["prompt-0","prompt-1","prompt-2"] : [value];
    const target = $(ids[0]);
    try {
      await navigator.clipboard.writeText(ids.map(id=>$(id).value).join("\n\n"));
      return notify("คัดลอกแล้ว");
    } catch {
      target.focus(); target.select();
      throw Error("เบราว์เซอร์ไม่อนุญาตให้คัดลอกอัตโนมัติ กรุณาคัดลอกข้อความที่เลือกไว้");
    }
  }
  if (action==="produce-moral") {
    await api(`series/${S.series.id}/${value}/moral-render`,{});
    $("dialog").close(); await refresh(true);
    return notify("เข้าคิวสร้างภาพและพากย์จากบทเดิมแล้ว");
  }
  const r = await api(`series/${S.series.id}/${value}/th/script`);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(r.plan,null,2)],{type:"application/json"}));
  a.download = "moral-"+value+".json"; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
