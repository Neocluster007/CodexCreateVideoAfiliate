let movePlatform = "windows",
  moveEnd = 0;
function updateMoveClock(info) {
  if (info) moveEnd = Date.now() + 1000 * (info.remaining || 0);
  const clock = $("move-clock");
  if (!clock) return;
  const left = Math.max(0, Math.ceil((moveEnd - Date.now()) / 1000));
  clock.textContent = [Math.floor(left / 60), left % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
  if (!left && $("move-command")) {
    $("move-command").value = "";
    $("move-copy").disabled = true;
  }
}
setInterval(() => updateMoveClock(), 1000);

function moveSize(bytes) {
  const big = bytes >= 1000 ** 3;
  return (
    (bytes / (big ? 1000 ** 3 : 1000 ** 2)).toFixed(big ? 2 : 1) +
    (big ? " GB" : " MB")
  );
}
function moveGuide() {
  return `<div class="panel move-help"><div class="sectiontitle"><h2>คู่มือย้ายเครื่อง</h2><a href="/api/transfer/guide" download>ดาวน์โหลดคู่มือ</a></div>
  <details data-keep="prepare"><summary>ต้องเตรียมอะไรบนเครื่องใหม่</summary>
  <p>ใช้เครือข่ายส่วนตัวที่ทั้งสองเครื่องเชื่อมถึงกัน เตรียมพื้นที่เผื่อสำหรับโปรแกรมและคลิปใหม่อย่างน้อย 2 GB จากขนาดที่แสดง และเชื่อมอินเทอร์เน็ตสำหรับติดตั้งแพ็กเกจครั้งแรก</p>
  <p><b>Windows</b> เปิด PowerShell ตรวจด้วย <code>py -3 --version</code> แนะนำ Python 3.11 ขึ้นไป พร้อม FFmpeg และ FFprobe ใน PATH</p>
  <p><b>Ubuntu</b> เปิด Terminal ตรวจด้วย <code>python3 --version</code> ใช้ Python 3.10 ขึ้นไปพร้อม uv หรือ Python 3.11 ขึ้นไปพร้อม venv และ pip เตรียม FFmpeg, FFprobe และฟอนต์ไทย</p>
  <p>งาน AI ต้องมี Codex CLI ส่วนการอัปโหลดใช้ Node.js 22 ขึ้นไป, npm และ Chrome บนเครื่องใหม่</p></details>
  <details data-keep="how"><summary>วิธีรับข้อมูลและเปิดโปรแกรมอีกครั้ง</summary>
  <ol><li>รอให้งานที่กำลังทำเสร็จ เลือก IP ของเครื่องเดิมแล้วสร้างลิงก์ ระบบจะพักคิวไว้แม้ปิดโปรแกรม</li>
  <li>เลือก Windows หรือ Ubuntu แล้วคัดลอกคำสั่งทั้งบรรทัดไปวางในโฟลเดอร์ที่ต้องการบนเครื่องใหม่ กด Enter ภายใน 15 นาที เปิดเครื่องเดิมทิ้งไว้จนรับครบ</li>
  <li>รอให้ตรวจไฟล์และฐานข้อมูลเสร็จ โปรแกรมจะเปิดจากโฟลเดอร์ <code>AI-Content-Factory</code> เปิดครั้งถัดไปด้วย <code>start.cmd</code> หรือ <code>bash start.sh --open</code></li>
  <li>ตรวจคลังและคิวลงคลิป เลื่อนเวลาหรือยกเลิกคิวที่ยังไม่พร้อม เข้าสู่ระบบ Codex และบัญชีปลายทางบนเครื่องใหม่ ปิดโปรแกรมเครื่องเดิมก่อนเริ่มงานบนเครื่องใหม่ งานที่เลยเวลาอาจเริ่มทันที</li></ol></details>
  <details data-keep="troubleshoot"><summary>ลิงก์หมดอายุ ต่อไม่ได้ หรือย้ายไม่สำเร็จ</summary>
  <p>ตรวจว่าเลือก IP ถูกวง เครือข่ายไม่แยกอุปกรณ์ และไฟร์วอลล์อนุญาตพอร์ตที่แสดงเฉพาะเครื่องรับ ห้ามเปิดพอร์ตสู่สาธารณะ หากปลายทางมีโฟลเดอร์ชื่อเดิม ให้เลือกที่เก็บใหม่แล้วสร้างลิงก์อีกครั้ง</p>
  <p>ถ้ารับครบแล้วแต่ติดตั้งไม่สำเร็จ ให้ตรวจโปรแกรมที่ต้องเตรียมแล้วเปิดจากโฟลเดอร์เดิมได้เลย ถ้าจะกลับมาใช้เครื่องเดิม ให้ปิดเครื่องใหม่ก่อน แล้วกดกลับมาทำงานที่เครื่องเดิม ข้อมูลสองเครื่องจะไม่ซิงก์กัน</p></details></div>`;
}

function transferView(m) {
  const ready = m.state === "ready",
    sending = m.state === "sending",
    target = m.hold === "target";
  const current = $("move-ip")?.value || m.ip;
  const summary = `<div class="panel move-summary"><div class="sectiontitle"><h2>${target ? "ข้อมูลที่รับมา" : "ข้อมูลที่จะย้าย"}</h2>${badge(m.hold ? "พักคิวอยู่" : "ยังไม่เปิดลิงก์", m.hold ? "warn" : "")}</div>
    <div class="move-counts">${[
      ["ขนาดโดยประมาณ", moveSize(m.total)],
      ["โปรเจกต์", n(m.stats.projects)],
      ["งานในฐานข้อมูล", n(m.stats.jobs)],
      ["รายการลงคลิป", n(m.stats.uploads)],
      ["ลิงก์ Affiliate", n(m.stats.affiliate_links)],
    ]
      .map(
        ([label, val]) =>
          `<div><small>${label}</small><strong>${val}</strong></div>`,
      )
      .join("")}</div>
    <p>รวมโปรแกรม ฐานข้อมูลทั้งหมด การตั้งค่า ประวัติ คิว และไฟล์วิดีโอที่ยังอยู่ในระบบ</p>
    <p>ไม่ย้ายรหัสผ่าน ข้อมูลล็อกอิน Codex หรือโปรไฟล์ Chrome ต้องเชื่อมต่อบัญชีบนเครื่องใหม่อีกครั้ง</p></div>`;
  let panel;
  if (target) {
    panel = card(
      "ตรวจสอบก่อนเริ่มงาน",
      `<p>รับข้อมูลและตรวจฐานข้อมูลแล้ว คิวทั้งหมดจะยังพักอยู่จนกว่าคุณจะเปิดใช้งาน</p>
      <div class="actions move-actions">${go("downloaded", "ตรวจคลังวิดีโอ")}${go("schedule", "ตรวจคิวลงคลิป")}${go("control", "ตรวจ Codex")}${go("accounts", "เชื่อมต่อบัญชี")}</div>
      <p class="warn">ปิดโปรแกรมบนเครื่องเดิมก่อน เพื่อป้องกันการลงคลิปซ้ำ งานที่เลยเวลาอาจเริ่มทันที</p>
      <div class="actions move-actions">${button("transfer:resume", "เริ่มทำงานบนเครื่องนี้", "primary", "play")}</div>`,
    );
  } else if (ready) {
    panel = card(
      "ใช้คำสั่งนี้บนเครื่องใหม่",
      `<p>เปิด PowerShell หรือ Terminal ในโฟลเดอร์ที่ต้องการติดตั้ง แล้ววางคำสั่งที่คัดลอกและกด Enter</p>
      <div class="actions move-tabs">${["windows", "ubuntu"].map((k) => `<button data-do="transfer:${k}" aria-pressed="${movePlatform === k}" class="${movePlatform === k ? "soft" : ""}">${k === "windows" ? "Windows · PowerShell" : "Ubuntu · Terminal"}</button>`).join("")}</div>
      <textarea id="move-command" aria-label="คำสั่งย้ายเครื่อง" readonly spellcheck="false">${esc(m.commands[movePlatform])}</textarea>
      <div class="actions move-actions"><button id="move-copy" class="primary" data-do="transfer:copy">${icon("copy", 16)}คัดลอกคำสั่ง</button>${button("transfer:stop", "ปิดลิงก์")}</div>
      <p>IP ${esc(m.ip)} · พอร์ต ${esc(m.port)} · ใช้ได้ครั้งเดียว เก็บคำสั่งนี้เป็นความลับ ผู้ที่มีคำสั่งสามารถรับข้อมูลทั้งหมดได้</p>`,
      '<span class="pill warn">เริ่มรับภายใน <b id="move-clock">' +
        [Math.floor(m.remaining / 60), m.remaining % 60]
          .map((x) => String(x).padStart(2, "0"))
          .join(":") +
        "</b></span>",
    );
  } else if (sending) {
    const pct = Math.min(99, Math.floor((m.sent * 100) / m.total));
    panel = card(
      "กำลังส่งข้อมูลไปเครื่องใหม่",
      `<progress value="${pct}" max="100"></progress><p>${moveSize(m.sent)} จาก ${moveSize(m.total)} · เปิดโปรแกรมนี้ไว้จนส่งครบ</p>
      <div class="actions move-actions">${button("transfer:stop", "ยกเลิกการส่ง")}</div>`,
      badge(pct + "%", "purple"),
    );
  } else {
    const message = {
      sent: "ส่งข้อมูลครบแล้ว ตรวจผลการกู้คืนที่เครื่องใหม่ และปิดโปรแกรมบนเครื่องนี้ก่อนเริ่มใช้งานเครื่องใหม่",
      expired: "ลิงก์หมดอายุแล้ว สร้างลิงก์ใหม่ได้เมื่อพร้อม",
      failed: "ส่งไม่สำเร็จ ตรวจเครือข่ายและพื้นที่ปลายทางแล้วสร้างลิงก์ใหม่",
      stopped: "ปิดลิงก์แล้ว เครื่องนี้ยังพักคิวอยู่",
    }[m.state];
    const ok = m.addresses.length && m.openssl;
    panel = card(
      m.state === "sent" ? "ส่งข้อมูลครบแล้ว" : "สร้างลิงก์สำหรับเครื่องใหม่",
      `
      ${message ? `<div class="move-note">${message}</div>` : ""}
      <p>เชื่อมต่อทั้งสองเครื่องในเครือข่ายเดียวกัน ลิงก์เข้ารหัสใช้ได้ครั้งเดียว เริ่มรับภายใน 15 นาที</p>
      ${ok ? `<div class="move-field"><label>IP เครื่องนี้<select id="move-ip">${options(m.addresses, current)}</select></label>${button("transfer:start", m.hold ? "สร้างลิงก์ใหม่" : "สร้างลิงก์และพักคิว", m.hold ? "" : "primary", "transfer")}</div>` : `<p class="warn">${!m.openssl ? "ต้องติดตั้ง OpenSSL บนเครื่องต้นทาง" : "ไม่พบ IP เครือข่ายส่วนตัว เชื่อมต่อ Wi-Fi หรือ LAN แล้วลองใหม่"}</p>`}
      <p>เมื่อสร้างลิงก์ ระบบจะพักการดาวน์โหลด ตัดต่อ และเผยแพร่ไว้จนกว่าจะเลือกเริ่มงานอีกครั้ง ไฟล์เดิมยังอยู่ครบ</p>
      ${m.hold ? `<div class="actions move-actions">${button("transfer:resume", "กลับมาทำงานที่เครื่องเดิม", "soft", "play")}</div>` : ""}`,
    );
  }
  return (
    heading(
      "ย้ายเครื่อง",
      "ย้าย Content Factory พร้อมฐานข้อมูลไปยัง Windows หรือ Ubuntu",
    ) + `<div class="move-page">${summary}${panel}${moveGuide()}</div>`
  );
}

async function transferAction(op) {
  if (["windows", "ubuntu"].includes(op)) {
    movePlatform = op;
    $("move-command").value = S.transfer.commands[op];
    for (const el of document.querySelectorAll(".move-tabs button")) {
      const selected = el.dataset.do === "transfer:" + op;
      el.setAttribute("aria-pressed", String(selected));
      el.classList.toggle("soft", selected);
    }
    return;
  }
  if (op === "copy") {
    const el = $("move-command");
    if (!el?.value || Date.now() >= moveEnd) throw Error("ลิงก์หมดอายุแล้ว");
    try {
      await navigator.clipboard.writeText(el.value);
      notify("คัดลอกคำสั่งแล้ว");
    } catch {
      el.select();
      notify("กด Ctrl+C เพื่อคัดลอกคำสั่ง");
    }
    return;
  }
  if (
    op === "resume" &&
    !confirm(
      "ยืนยันว่าหยุดใช้งานอีกเครื่องแล้ว เริ่มคิวบนเครื่องนี้เลยหรือไม่? งานเผยแพร่ที่ถึงเวลาอาจเริ่มทันที",
    )
  )
    return;
  if (
    op === "stop" &&
    S.transfer.state === "sending" &&
    !confirm(
      "ยกเลิกการส่งข้อมูลตอนนี้หรือไม่? ต้องใช้ลิงก์ใหม่หากต้องการส่งอีกครั้ง",
    )
  )
    return;
  if (
    op === "start" &&
    !confirm(
      "พักคิวทั้งหมดและเปิดลิงก์รับข้อมูลในเครือข่ายส่วนตัวหรือไม่? เครื่องนี้จะยังพักอยู่แม้ลิงก์หมดอายุ",
    )
  )
    return;
  await api("transfer", { op, ip: $("move-ip")?.value || "" });
  await refresh(true);
}
