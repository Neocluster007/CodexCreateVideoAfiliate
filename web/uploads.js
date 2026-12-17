const platforms = {
  youtube: "YouTube",
  facebook: "Facebook",
  tiktok: "TikTok",
};
const uploadStates = {
  PUBLISHING: "กำลังเผยแพร่",
  SCHEDULED: "ตั้งเวลาแล้ว",
  DUE: "ถึงเวลา · รอลงเอง",
  BLOCKED: "รอตรวจสอบ",

  OPENING: "กำลังเปิด Chrome",
  CHOOSE: "รอเลือกไฟล์ใน Chrome",
  READY: "รอยืนยันช่อง",
  SENDING: "กำลังแนบไฟล์",
  ATTACHED: "แนบไฟล์แล้ว · รอตรวจผล",
  CHECK: "ต้องตรวจผล",
  UPLOADED: "อัปโหลดสำเร็จ",
  PUBLISHED: "เผยแพร่แล้ว",
  FAILED: "ไม่สำเร็จ",
  CANCELLED: "ยกเลิกแล้ว",
};
const platformShapes = {
  youtube:
    '<rect x="1" y="4" width="22" height="16" rx="5" fill="#f00"/><path d="m10 8 6 4-6 4z" fill="white"/>',
  facebook:
    '<circle fill="#1877f2" cx="12" cy="12" r="11"/><path fill="white" d="M10.5 23v-9h-3v-3h3V8.8c0-3 2-4.6 4.6-4.6l2.2.2v3h-1.8c-1.3 0-1.7.7-1.7 1.8V11h3.4l-.5 3h-2.9v9z"/>',
  tiktok:
    '<rect x="1" y="1" width="22" height="22" rx="6" fill="#111"/><g fill="none" stroke-width="2.8"><path stroke="#25f4ee" d="M13 4v11a3.6 3.6 0 1 1-3.4-3.7m3.4-7q.5 4.8 5.3 5"/><path stroke="#fe2c55" d="M14.2 5v11a3.6 3.6 0 1 1-3.4-3.7m3.4-7q.5 4.8 5.3 5"/><path stroke="white" d="M13.5 4.5v11a3.6 3.6 0 1 1-3.4-3.7m3.4-7q.5 4.8 5.3 5"/></g>',
};
function platformIcon(k) {
  return `<svg viewBox="0 0 24 24" class="platform-logo" aria-hidden="true">${platformShapes[k]}</svg>`;
}
function uploadTone(s) {
  if (["UPLOADED", "PUBLISHED"].includes(s)) return "ok";
  if (["FAILED", "BLOCKED"].includes(s)) return "bad";
  if (s === "CANCELLED") return "";
  return "warn";
}
const channelLabel = (d) =>
  d.name +
  " · " +
  (/^(UC[\w-]{22}|\d+)$/.test(d.handle) ? d.handle : "@" + d.handle);
const forClip = (job) => (S.uploads || []).filter((u) => u.job === Number(job));
function uploadBar(job) {
  if (!S.destinations) return "";
  return `<div class="upload-bar">${Object.keys(platforms)
    .map((k) => {
      const items = forClip(job).filter((u) => u.platform === k),
        current = items.filter(
          (u, i) =>
            items.findIndex((v) => v.destination === u.destination) === i,
        );
      const state =
        current.find((u) => uploadTone(u.state) === "warn") ||
        current.find((u) => u.state === "FAILED") ||
        current.find((u) => uploadTone(u.state) === "ok") ||
        items[0];
      const label =
        platforms[k] +
        " · " +
        (current
          .map((u) => channelLabel(u) + " " + uploadStates[u.state])
          .join(", ") || "ยังไม่อัปโหลด");
      return `<button class="platform-button ${state ? "has-upload " + uploadTone(state.state) : ""}" data-platform="${k}" data-job="${job}" data-do="share:${job}:${k}" aria-label="${esc(label)}">${platformIcon(k)}${state ? `<i>${uploadTone(state.state) === "ok" ? "✓" : state.state === "FAILED" ? "!" : state.state === "CANCELLED" ? "–" : "…"}</i>` : ""}</button>`;
    })
    .join(
      "",
    )}${button("share:" + job, "อัปโหลด", "link small upload-link")}</div>`;
}
let tip, hoverTarget, hideTip;
function clearUploadTip() {
  clearTimeout(hideTip);
  tip?.remove();
  tip = null;
  hoverTarget = null;
}
function showUploadTip(el) {
  clearTimeout(hideTip);
  if (el === hoverTarget) return;
  clearUploadTip();
  hoverTarget = el;
  const { job, platform } = el.dataset;
  const rows = forClip(job).filter((u) => u.platform === platform);
  tip = document.createElement("div");
  tip.className = "upload-tip";
  tip.role = "tooltip";
  tip.onpointerenter = () => clearTimeout(hideTip);
  tip.onpointerleave = clearUploadTip;
  tip.innerHTML =
    `<strong>${platforms[platform]} · คลิป #${job}</strong>` +
    (rows
      .map(
        (u) =>
          `<div><b>${esc(channelLabel(u))}</b><br>${esc(u.title)}<br>${uploadStates[u.state]}<br><small>${u.scheduled ? "กำหนด " + date(u.scheduled) + " น. · " + (u.mode === "AUTO" ? "Auto Upload" : "ลงเอง") + "<br>" : ""}เริ่ม ${date(u.created)} น. · อัปเดต ${date(u.updated)} น.<br>${esc(u.detail)}${u.url ? "<br>" + esc(u.url) : ""}</small></div>`,
      )
      .join("") || "<div>ยังไม่อัปโหลด · กดเพื่อเลือกช่อง</div>");
  document.body.append(tip);
  const b = el.getBoundingClientRect(),
    h = tip.offsetHeight;
  tip.style.left =
    Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, b.left - 8)) + "px";
  tip.style.top =
    Math.max(
      8,
      b.top > h + 10
        ? b.top - h - 8
        : Math.min(innerHeight - h - 8, b.bottom + 8),
    ) + "px";
}
for (const event of ["pointerover", "focusin"])
  document.addEventListener(event, (e) => {
    const el = e.target.closest?.(".platform-button");
    if (el && e.pointerType !== "touch") showUploadTip(el);
  });
for (const event of ["pointerout", "focusout"])
  document.addEventListener(event, (e) => {
    if (
      hoverTarget &&
      hoverTarget.contains(e.target) &&
      !(
        e.relatedTarget instanceof Node && hoverTarget.contains(e.relatedTarget)
      )
    ) {
      clearTimeout(hideTip);
      hideTip = setTimeout(clearUploadTip, 160);
    }
  });
window.addEventListener(
  "scroll",
  (e) => {
    if (e.target !== tip) clearUploadTip();
  },
  true,
);
window.addEventListener("resize", clearUploadTip);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") clearUploadTip();
});
function uploadLine(u) {
  return `<button class="upload-line" data-do="receipt:${u.id}">${platformIcon(u.platform)}<span><strong>${esc(channelLabel(u))}</strong><small>${esc(u.title)}</small><small>${platforms[u.platform]} · ${date(u.updated)} น. · #${u.job}</small></span>${badge(uploadStates[u.state], uploadTone(u.state))}</button>`;
}
function platformPicker(key) {
  return `<div class="platform-picker">${Object.entries(platforms)
    .map(
      ([k, name]) =>
        `<label><input type="radio" name="platform" value="${k}" ${k === key ? "checked" : ""}><span>${platformIcon(k)}${name}</span></label>`,
    )
    .join("")}</div>`;
}
async function syncUploads() {
  Object.assign(S, await api("uploads"));
}
function accountBlock() {
  return `<div class="account-block">
 <div class="account-head"><strong>ช่องปลายทาง</strong><button type="button" class="small link" data-scan>ดึงช่องจาก MCP</button></div>
 <div class="account-state" role="status" aria-live="polite"></div>
 <button type="button" data-login class="small soft" hidden>เข้าสู่ระบบใน Chrome</button>
 </div>`;
}
function bindAccounts(form, render) {
  const status = form.querySelector(".account-state"),
    scan = form.querySelector("[data-scan]"),
    login = form.querySelector("[data-login]");
  const key = () => form.elements.platform.value;
  let seq = 0;
  async function load(op) {
    const platform = key(),
      id = ++seq;
    scan.disabled = true;
    render([]);
    login.hidden = true;
    status.textContent =
      op === "scan"
        ? "กำลังอ่านช่องจาก " + platforms[platform] + " ผ่าน MCP…"
        : "กำลังเปิดหน้าต่าง Chrome ของ MCP…";
    try {
      const result = await requestPlatform(platform, op);
      if (id !== seq || !form.isConnected) return;
      if (result.status === "OPENED") {
        status.textContent =
          "เข้าสู่ระบบในหน้าต่าง Chrome ให้เสร็จ แล้วกดดึงช่องจาก MCP อีกครั้ง";
        return;
      }
      await syncUploads();
      if (id !== seq || !form.isConnected) return;
      render(result.ids);
      login.hidden = result.status === "FOUND";
      const hidden = (S.hiddenDestinations || []).filter((d) =>
        result.ids.includes(d.id),
      ).length;
      status.textContent =
        result.status === "LOGIN"
          ? "MCP ยังไม่ได้เข้าสู่ระบบ " + platforms[platform]
          : result.status === "EMPTY"
            ? "ยังไม่พบชื่อจากหน้าจัดการช่อง ตรวจบัญชีใน Chrome แล้วลองอีกครั้ง"
            : "พบ " +
              n(result.ids.length) +
              " ช่องจาก MCP" +
              (hidden ? " · ซ่อนไว้ " + n(hidden) + " ช่อง" : "") +
              pendingIds(result);
    } catch (e) {
      if (seq === id) {
        status.textContent = e.message;
        login.hidden = false;
      }
    } finally {
      if (seq === id) scan.disabled = false;
    }
  }
  scan.onclick = () => load("scan");
  login.onclick = () => {
    if (confirmLogin(key())) load("login");
  };
  form.addEventListener("change", (e) => {
    if (e.target.name === "platform") load("scan");
  });
  load("scan");
}
// Account checks run only on explicit actions. Dashboard polling must not open tabs.
const accountChecks = {};
let checkingAccount = "",
  accountList = [];
const accountLabels = {
  youtube: "ช่องที่จัดการใน YouTube Studio",
  facebook: "เพจที่คุณจัดการใน Facebook",
  tiktok: "บัญชีที่ใช้งานใน TikTok Studio",
};
function confirmLogin(platform) {
  return confirm(
    "เปิด Chrome ด้วยโปรไฟล์ MCP เพื่อเข้าสู่ระบบ " +
      platforms[platform] +
      "? หากกำลังใช้ MCP แบบซ่อนหน้าต่าง แท็บเดิมจะปิดเมื่อเปิดหน้าต่างใหม่",
  );
}
async function requestPlatform(platform, op) {
  const result = await api("destinations/mcp/" + platform + "/" + op, {});
  accountChecks[platform] = { ...result, time: Date.now() / 1000 };
  return result;
}
async function readAccountList() {
  const { destinations, hiddenDestinations = [] } = await api("uploads");
  accountList = [
    ...destinations,
    ...hiddenDestinations.map((d) => ({ ...d, hidden: true })),
  ];
}
function pendingIds(result) {
  return result.unresolved
    ? " · ยังตรวจรหัสไม่ได้ " + n(result.unresolved) + " ช่อง ลองตรวจอีกครั้ง"
    : "";
}
function connectionRow(key) {
  const check = accountChecks[key],
    busy = checkingAccount === key,
    facebook = key === "facebook",
    unit = facebook ? " เพจ" : " ช่อง";
  const items = accountList.filter((d) => d.platform === key);
  const [label, tone] = busy
    ? ["กำลังดำเนินการ", "purple"]
    : {
        FOUND: ["เชื่อมต่อแล้ว", "ok"],
        LOGIN: ["ต้องเข้าสู่ระบบ", "warn"],
        EMPTY: [facebook ? "ไม่พบเพจ" : "ไม่พบช่อง", "warn"],
        ERROR: ["ตรวจไม่สำเร็จ", "bad"],
        OPENED: ["รอเข้าสู่ระบบ", "warn"],
      }[check?.status] ||
      (facebook && items.length
        ? ["บันทึกแล้ว " + n(items.length) + unit, ""]
        : ["ยังไม่ได้ตรวจ", ""]);
  let detail = accountLabels[key];
  if (items.length)
    detail +=
      " · แสดงในหน้าอัปโหลด " + n(items.filter((d) => !d.hidden).length) + unit;
  if (busy)
    detail = facebook
      ? "กำลังอ่านเพจที่จัดการใน Facebook…"
      : "กำลังติดต่อ Chrome ผ่าน MCP…";
  else if (check?.status === "OPENED")
    detail = facebook
      ? "เข้าสู่ระบบ Facebook ใน Chrome แล้วกลับมากดตรวจเพจ"
      : "เข้าสู่ระบบใน Chrome แล้วกดตรวจสอบอีกครั้ง";
  else if (check?.status === "ERROR") detail = esc(check.error);
  else if (check?.status === "EMPTY")
    detail = facebook
      ? "ตรวจว่าบัญชีที่เปิดใน Chrome มีสิทธิ์จัดการเพจ แล้วกดตรวจเพจอีกครั้ง"
      : "ตรวจสิทธิ์จัดการช่องใน Chrome แล้วลองอีกครั้ง";
  else if (facebook && check?.status === "LOGIN")
    detail = "กดเชื่อมต่อบัญชีเพื่อเข้าสู่ระบบ Facebook ใน Chrome ของระบบ";
  const disabled = checkingAccount || !S.mcp_installed ? "disabled" : "";
  const rows = items
    .map((d) => {
      const detected = check?.status === "FOUND" && check.ids.includes(d.id);
      const status = d.hidden
        ? "ซ่อนจากหน้าอัปโหลด"
        : !d.mcp
          ? "ช่องเดิม"
          : detected
            ? "พร้อมเลือกอัปโหลด"
            : "บันทึกไว้ก่อนหน้านี้";
      return `<div class="connected-channel">
      <div><strong>${esc(d.name)}</strong><small>${esc(/^(UC[\w-]{22}|\d+)$/.test(d.handle) ? d.handle : "@" + d.handle)}</small></div>
      <small class="${detected && !d.hidden ? "ok" : ""}">${status}</small>
      ${d.mcp ? `<button class="link small" data-do="account:${key}:${d.hidden ? "show" : "hide"}-${d.id}" aria-label="${d.hidden ? "แสดง" : "ซ่อน"} ${esc(d.name)}" ${checkingAccount ? "disabled" : ""}>${d.hidden ? "แสดง" : "ซ่อน"}</button>` : ""}
    </div>`;
    })
    .join("");
  const found = check?.status === "FOUND";
  const saved = facebook && !check && items.length > 0;
  const preferScan = found || saved || check?.status === "OPENED";
  return `<section class="panel connection-card" aria-labelledby="platform-${key}">
    <div class="connection-main">
      <div class="connection-icon ${key}">${platformIcon(key)}</div>
      <div class="connection-copy"><div class="line wrap"><h2 id="platform-${key}">${platforms[key]}</h2>${badge(label, tone)}</div>
        <p>${detail}</p>
        ${check && !busy && check.status !== "OPENED" ? `<small>ตรวจล่าสุด ${date(check.time)} น.${found ? " · พบ " + n(check.ids.length) + unit + pendingIds(check) : ""}</small>` : ""}
      </div>
      <div class="actions">
        <button data-do="account:${key}:scan" class="${preferScan ? "primary" : ""}" ${disabled}>${icon("refresh", 15)}${facebook ? "ตรวจเพจ" : "ตรวจสอบ"}</button>
        <button data-do="account:${key}:login" class="${preferScan ? "" : "primary"}" ${disabled}>${found || saved ? "จัดการบัญชี" : check?.status === "OPENED" ? "เปิด Chrome" : "เชื่อมต่อบัญชี"}</button>
      </div>
    </div>${rows}
  </section>`;
}
function accountsView() {
  return (
    heading(
      "บัญชีที่เชื่อมต่อ",
      "จัดการช่องปลายทางสำหรับเผยแพร่คลิป",
      `<button data-do="account:all:scan" ${checkingAccount || !S.mcp_installed ? "disabled" : ""}>${icon("refresh", 16)}ตรวจสอบทั้งหมด</button>`,
    ) +
    `<div id="account-platforms" aria-live="polite">${Object.keys(platforms).map(connectionRow).join("")}</div>
    <div class="connection-foot"><div>${icon("browser", 18)}<strong>Playwright MCP</strong>${!S.mcp_installed ? badge("ยังไม่ได้ติดตั้ง", "bad") : S.browser ? badge("เชื่อมต่อแล้ว", "ok") : badge("เชื่อมต่อเมื่อใช้งาน")}</div><a href="#browser">ตั้งค่าเบราว์เซอร์ →</a></div>
    <p class="connection-help">ลงชื่อเข้าใช้ใน Chrome ของระบบ แล้วกดตรวจสอบเพื่อดึงชื่อช่อง การซ่อนช่องจะเก็บประวัติอัปโหลดไว้</p>`
  );
}
function paintAccounts() {
  if (page === "accounts" && $("account-platforms"))
    $("page").innerHTML = accountsView();
}
async function accountAction(platform, op) {
  if (checkingAccount) return;
  if (op === "login" && !confirmLogin(platform)) return;
  for (const key of platform === "all" ? Object.keys(platforms) : [platform]) {
    if (page !== "accounts") break;
    checkingAccount = key;
    paintAccounts();
    try {
      if (op === "scan" || op === "login") {
        const result = await requestPlatform(key, op);
        if (op === "scan" || result.status === "FOUND") await readAccountList();
      } else {
        const [action, id] = op.split("-");
        await api("destinations/" + id + "/" + action, {});
        await readAccountList();
        notify(action === "hide" ? "ซ่อนจากหน้าอัปโหลดแล้ว" : "แสดงช่องแล้ว");
      }
    } catch (e) {
      if (op === "scan" || op === "login")
        accountChecks[key] = {
          status: "ERROR",
          error: e.message,
          time: Date.now() / 1000,
        };
      else err(e);
    } finally {
      checkingAccount = "";
      paintAccounts();
    }
  }
  if (page === "accounts") await refresh();
}
async function shareClip(job, key) {
  await syncUploads();
  const draft = await api("upload-draft/" + job);
  const clip = S.rendered.find((c) => c.job === job);
  const rows = forClip(job);
  dialog(
    "อัปโหลดคลิป",
    `<form id="share-clip" data-job="${job}">
 <div class="share-clip-title">${clip ? `<img alt="" src="/files/${clip.project}/${clip.path}/cover.jpg">` : ""}<span><strong>${esc(clip?.title || draft.title)}</strong><small>คลิป #${job} · MP4</small></span></div>
 ${platformPicker(key || S.destinations[0]?.platform || "youtube")}
 ${accountBlock()}
 <select name="destination" aria-label="ช่องปลายทาง" required></select>
 ${affiliatePicker(false)}
 <details class="share-copy"><summary>ชื่อและแคปชันจาก Codex · แก้ไขได้</summary>
 <label>ชื่อคลิป<input name="title" required maxlength="100" value="${esc(draft.title)}"></label><label>แคปชันและแฮชแท็ก<textarea rows="5" name="caption" maxlength="5000">${esc(draft.caption)}</textarea></label></details>
 <p class="share-note">เปิด Chrome แล้วตรวจช่องและกดเลือกไฟล์วิดีโอ จากนั้นกลับมายืนยันส่ง MP4 ที่นี่ คุณเป็นผู้กดเผยแพร่เอง</p>
 <button class="primary" id="open-upload">เปิดหน้าอัปโหลด</button></form>
 ${rows.length ? "<h3>ประวัติคลิปนี้</h3>" + rows.map(uploadLine).join("") : ""}`,
  );
  const form = $("share-clip"),
    f = form.elements;
  bindAffiliate(form);
  function change(ids) {
    const list = S.destinations.filter(
      (d) => d.platform === f.platform.value && (!d.mcp || ids.includes(d.id)),
    );
    f.destination.innerHTML =
      list
        .map((d) => {
          const prev = rows.find(
            (u) =>
              u.destination === d.id &&
              !["CANCELLED", "FAILED"].includes(u.state),
          );
          const label = /^UC[\w-]{22}$/.test(d.handle)
            ? d.name + " · UC…" + d.handle.slice(-6)
            : channelLabel(d);
          return `<option title="${esc(channelLabel(d))}" value="${d.id}" ${prev ? "disabled" : ""}>${esc(label)}${d.mcp ? "" : " · ช่องเดิม"}${prev ? " · " + uploadStates[prev.state] : ""}</option>`;
        })
        .join("") || '<option value="">ยังไม่พบช่องปลายทาง</option>';
    $("open-upload").disabled =
      !f.destination.value || f.destination.selectedOptions[0]?.disabled;
    const hint = {
      youtube: "YouTube Studio → สร้าง → อัปโหลดวิดีโอ → เลือกไฟล์",
      facebook: "สลับเข้าเพจ → สร้างโพสต์หรือ Reel → เพิ่มวิดีโอ",
      tiktok: "TikTok Studio → อัปโหลด → เลือกวิดีโอ",
    }[f.platform.value];
    form.querySelector(".share-note").innerHTML =
      "<b>" +
      hint +
      "</b><br>ตรวจบัญชีใน Chrome แล้วกดเลือกไฟล์ จากนั้นกลับมายืนยันส่ง MP4 ที่นี่ คุณเป็นผู้กดเผยแพร่เอง";
  }
  bindAccounts(form, change);
  form.addEventListener(
    "invalid",
    () => (form.querySelector("details").open = true),
    true,
  );
}
async function showReceipt(id, poll = false) {
  const u = await api("uploads/" + id);
  const version =
    u.state +
    JSON.stringify([
      u.detail,
      u.affiliate,
      u.caption,
      u.scheduled,
      u.url,
      u.youtube_url,
    ]);
  if (
    poll &&
    (!$("dialog").open ||
      $("receipt")?.dataset.id !== String(id) ||
      $("receipt").dataset.state === version)
  )
    return;
  const previousLink = poll
    ? document.querySelector("#post-link input")?.value
    : "";
  const before =
    ["OPENING", "CHOOSE", "READY"].includes(u.state) || pendingUpload(u);
  const retryAuto = u.state === "BLOCKED" && u.mode === "AUTO";
  const check =
    u.state === "CHECK" || (u.state === "ATTACHED" && u.mode !== "AUTO");
  dialog(
    "รายละเอียดการอัปโหลด",
    `<div id="receipt" data-id="${u.id}" data-state="${esc(version)}">
 <div class="upload-line">${platformIcon(u.platform)}<span><strong>${esc(channelLabel(u))}</strong><small>${platforms[u.platform]} · คลิป #${u.job}</small></span>${badge(uploadStates[u.state], uploadTone(u.state))}</div>
 <p class="share-note" role="status">${esc(u.detail || "รอ Chrome เปิดหน้าต่าง")}</p>
 ${u.scheduled ? `<p>กำหนด ${date(u.scheduled)} น. · ${u.mode === "AUTO" ? "Auto Upload" : "ลงเอง"} · เวลาไทย</p>` : ""}
 ${u.url && u.state === "PUBLISHED" ? `<div class="actions form-end"><a href="${esc(u.url)}" target="_blank" rel="noopener noreferrer" class="pub-open">เปิดโพสต์ ↗</a>${button("publication:copy:" + u.id, "คัดลอกลิงก์", "small", "copy")}</div>` : ""}
 ${pendingUpload(u) ? `<div class="actions form-end">${retryAuto ? button("plan:retry-auto:" + id, "ลอง Auto Upload อีกครั้ง", "primary") : ""}${button("plan:send:" + id, "ลงคลิปเองตอนนี้", retryAuto ? "" : "primary")}${button("plan:move:" + id, "เลื่อนเวลา")}</div>` : ""}
 ${u.state === "READY" && u.mode !== "AUTO" ? `<form id="confirm-channel" data-id="${id}"><label class="render-check"><input type="checkbox" required>ตรวจใน Chrome แล้วว่ากำลังใช้ช่อง ${esc(channelLabel(u))}</label><button class="primary">ยืนยันช่องและส่งไฟล์ MP4</button></form>` : ""}
 ${before ? button("uploadCancel:" + id, "ยกเลิกการอัปโหลด", "link small bad") : ""}
 ${canCheckYoutube(u) ? `<div class="actions form-end">${button("publication:check:" + u.id, "ตรวจลิงก์จาก YouTube", "soft", "refresh")}${u.youtube_url ? `<a href="${esc(u.youtube_url)}" target="_blank" rel="noopener noreferrer">ดูวิดีโอที่รอยืนยัน ↗</a>` : ""}</div>` : ""}
 ${matchReceipt(u)}
 <div class="share-text"><strong>${esc(u.title)}</strong>${button("copyTitle:" + id, "คัดลอกชื่อ", "link small")}<p>${esc(u.caption)}</p>${button("copyCaption:" + id, "คัดลอกแคปชัน", "link small")}</div>
 ${check ? `<div class="actions">${button("uploadDone:" + id, "ยืนยันว่าอัปโหลดเสร็จแล้ว", "small soft")}${button("uploadFail:" + id, "อัปโหลดไม่สำเร็จ", "link small bad")}</div>` : ""}
 ${check || pendingUpload(u) || u.state === "UPLOADED" ? `<form id="post-link" data-id="${id}"><label>หลังเผยแพร่แล้ว ใส่ลิงก์โพสต์<input type="url" name="url" value="${esc(previousLink || u.youtube_url || "")}" required maxlength="1500" placeholder="https://…"></label><button class="small">บันทึกว่าเผยแพร่แล้ว</button></form>` : ""}
 <details class="share-copy"><summary>ลำดับเหตุการณ์ · ${u.events.length} รายการ</summary>${u.events.map((e) => `<p>${date(e.ts)} น. · ${uploadStates[e.state]}<small>${esc(e.detail)}</small></p>`).join("")}</details>
 ${S.rendered?.some((c) => c.job === u.job) ? button("share:" + u.job, "กลับไปเลือกช่อง", "link small") : ""}
 </div>`,
  );
}
async function uploadAction(op, arg, extra) {
  clearUploadTip();
  const id = Number(arg);
  if (op === "share") {
    const active =
      extra &&
      forClip(id).filter(
        (u) =>
          u.platform === extra &&
          [
            "OPENING",
            "CHOOSE",
            "READY",
            "SENDING",
            "ATTACHED",
            "CHECK",
          ].includes(u.state),
      );
    if (active?.length === 1) return showReceipt(active[0].id);
    return shareClip(id, extra);
  }
  if (op === "receipt") return showReceipt(id);
  if (op === "uploadHistory") {
    await syncUploads();
    return dialog(
      "ประวัติอัปโหลด",
      S.uploads.map(uploadLine).join("") || "<p>ยังไม่มีรายการอัปโหลด</p>",
    );
  }
  if (op.startsWith("copy")) {
    const u = await api("uploads/" + id);
    await navigator.clipboard.writeText(
      op === "copyTitle" ? u.title : u.caption,
    );
    notify("คัดลอกแล้ว");
    return;
  }
  const cmd = {
    uploadCancel: "cancel",
    uploadDone: "uploaded",
    uploadFail: "failed",
  }[op];
  if (
    !confirm(
      {
        cancel: "ปิด Chrome และยกเลิกก่อนส่งไฟล์?",
        uploaded: "ตรวจที่แพลตฟอร์มแล้วว่าอัปโหลดสำเร็จ?",
        failed: "ตรวจแล้วว่าแพลตฟอร์มไม่ได้รับคลิปนี้? ระบบจะอนุญาตให้ส่งใหม่",
      }[cmd],
    )
  )
    return;
  await api("uploads/" + id, { op: cmd });
  return showReceipt(id);
}
async function uploadSubmit(form, v) {
  const job = Number(form.dataset.job);
  if (form.id === "share-clip") {
    const dest = S.destinations.find((d) => d.id === Number(v.destination));
    if (
      dest?.mcp &&
      !confirm(
        "เปิดหน้าอัปโหลดสำหรับ " +
          channelLabel(dest) +
          " โดยใช้โปรไฟล์เดิม? หน้าต่าง MCP จะปิดเพื่อส่งต่อโปรไฟล์ให้ Chrome โปรดบันทึกงานในแท็บอื่นก่อน",
      )
    )
      return;
    const result = await api("uploads", {
      job,
      destination: Number(v.destination),
      title: v.title,
      caption: v.caption,
    });
    return showReceipt(result.id);
  }
  const id = Number(form.dataset.id);
  await api(
    "uploads/" + id,
    form.id === "post-link"
      ? { op: "published", url: v.url }
      : { op: "attach" },
  );
  return showReceipt(id);
}
document.getElementById("dialog").addEventListener("close", () => {
  if (document.getElementById("receipt")) refresh(true).catch(err);
});
setInterval(() => {
  const r = $("receipt");
  if (
    r &&
    $("dialog").open &&
    !document.activeElement.closest("#post-link") &&
    /^(SCHEDULED|BLOCKED|OPENING|CHOOSE|READY|SENDING|ATTACHED|PUBLISHING|CHECK|UPLOADED)/.test(
      r.dataset.state,
    )
  )
    showReceipt(Number(r.dataset.id), true).catch(() => {});
}, 1800);
