// Web users are distinct from the social accounts used for publishing.
function accountBar() {
  if (!S.user) return "";
  return `<div class="web-account">
      <button class="web-identity" data-do="webuser:password" title="เปลี่ยนรหัสผ่าน">${esc(S.user.username)}</button>
      <button data-do="network:logout">ออกจากระบบ</button>
    </div>`;
}
function usersPage() {
  const rows = S.webUsers.map((u) => {
    const mine = u.id === S.user.id;
    return `<li class="web-user">
      <div><strong>${esc(u.username)}</strong> ${mine ? '<small>คุณ</small>' : ""}
      <p>${u.role === "admin" ? "ผู้ดูแลระบบ" : "ผู้ใช้งาน"}</p></div>
      <div>${u.enabled ? badge("เปิดใช้งาน", "ok") : badge("ปิดใช้งาน", "")}
        <p>${u.last_login ? "เข้าล่าสุด " + date(u.last_login) + " น." : "ยังไม่เคยเข้าสู่ระบบ"}</p></div>
      <div class="actions">${mine ? button("webuser:password", "เปลี่ยนรหัสผ่าน", "soft") :
         button("webuser:edit:" + u.id, "จัดการ", "soft") + button("webuser:delete:" + u.id, "ลบ", "danger")}</div>
    </li>`;
  }).join("");
  return heading("จัดการผู้ใช้", "บัญชีสำหรับเข้าเว็บ Content Factory · " + S.webUsers.length + " บัญชี",
                 button("webuser:create", "＋ เพิ่มผู้ใช้", "primary")) +
    `<section class="panel"><ul class="web-users">${rows}</ul></section>
    <p class="web-explain">ผู้ใช้งานทุกคนเข้าถึงโปรเจกต์และเผยแพร่คลิปได้ ผู้ดูแลระบบจัดการบัญชีผู้ใช้ได้ด้วย และตั้งค่าเครือข่ายหรือย้ายเครื่องได้จากเครื่องหลัก</p>`;
}
async function webUserAction(action, id) {
  const own = action === "password";
  const user = own ? S.user : S.webUsers?.find(u => u.id === id);
  if (action === "delete") {
    if (!confirm("ลบบัญชี " + user.username + " และยุติการเข้าใช้งานทุกอุปกรณ์หรือไม่? โปรเจกต์และคลิปจะยังอยู่")) return;
    await api("users", { op: "delete", id });
    await refresh(true);
    notify("ลบบัญชีแล้ว");
    return;
  }
  const op = own ? "password" : user ? "update" : "create";
  const required = op !== "update" ? "required" : "";
  dialog(own ? "เปลี่ยนรหัสผ่าน" : user ? "จัดการบัญชี" : "เพิ่มผู้ใช้",
    `<form id="web-user-form" data-op="${op}" data-id="${user?.id || ""}" autocomplete="off">
    ${user ? `<strong>${esc(user.username)}</strong>` :
       '<label>ชื่อผู้ใช้<input name="username" required minlength="3" maxlength="40" autocomplete="off" placeholder="ภาษาอังกฤษ ตัวเลข จุด ขีดกลาง หรือขีดล่าง"></label>'}
    ${own ? '<label>รหัสผ่านปัจจุบัน<input type="password" autocomplete="current-password" name="current" required maxlength="128"></label>' :
      `<label>สิทธิ์<select name="role"><option value="operator">ผู้ใช้งาน · ผลิตและเผยแพร่คลิป</option>
        <option value="admin" ${user?.role === "admin" ? "selected" : ""}>ผู้ดูแลระบบ · รวมสิทธิ์จัดการผู้ใช้</option></select></label>
      ${user ? `<label class="web-toggle"><input type="checkbox" name="enabled" ${user.enabled ? "checked" : ""}> เปิดใช้งานบัญชี</label>` : ""}`}
    <label>${op === "update" ? "รีเซ็ตรหัสผ่าน (เว้นว่างเพื่อใช้รหัสเดิม)" : own ? "รหัสผ่านใหม่" : "รหัสผ่าน"}
      <input type="password" autocomplete="new-password" minlength="10" maxlength="128" name="password" ${required} placeholder="อย่างน้อย 10 ตัวอักษร"></label>
    <label>ยืนยันรหัสผ่าน<input type="password" autocomplete="new-password" maxlength="128" name="confirm" ${required}></label>
    ${user ? "<small>เมื่อบันทึก บัญชีนี้จะต้องเข้าสู่ระบบใหม่ทุกอุปกรณ์</small>" : ""}
    <div class="actions"><button class="primary" type="submit">${user ? "บันทึก" : "สร้างบัญชี"}</button></div></form>`);
}
async function saveWebUser(form, fields) {
  const op = form.dataset.op;
  if (fields.password !== fields.confirm) throw Error("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
  const data = { op, password: fields.password };
  if (op === "password") data.current = fields.current;
  else {
    data.role = fields.role;
    if (op === "create") data.username = fields.username.trim();
    else Object.assign(data, { id: Number(form.dataset.id), enabled: !!fields.enabled });
  }
  await api(op === "password" ? "my-password" : "users", data);
  form.reset();
  $("dialog").close();
  if (op === "password") return location.reload();
  await refresh(true);
  notify(op === "create" ? "สร้างบัญชีแล้ว" : "บันทึกบัญชีแล้ว");
}
