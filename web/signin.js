const form = document.querySelector("form"),
  pass = document.querySelector("#pass"),
  reveal = document.querySelector("#reveal"),
  submit = form.querySelector("[type=submit]"),
  error = document.querySelector("[role=alert]");
reveal.onclick = () => {
  pass.type = pass.type === "password" ? "text" : "password";
  reveal.textContent = pass.type === "password" ? "แสดง" : "ซ่อน";
};
form.onsubmit = async (event) => {
  event.preventDefault();
  error.hidden = true;
  submit.disabled = true;
  try {
    const username = form.elements.username.value.trim();
    const password = pass.value;
    const response = await fetch("/api/private-login", {
      method: "POST",
      headers: { "X-Factory": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
      redirect: "error",
    });
    if (!response.ok) throw Error((await response.json()).error);
    pass.value = "";
    const check = await fetch("/api/state", { cache: "no-store" });
    if (check.status === 401)
      throw Error("โปรดอนุญาตคุกกี้ของเว็บไซต์นี้ แล้วเข้าสู่ระบบอีกครั้ง");
    if (!check.ok) throw Error("เปิดหน้าหลักไม่ได้ กรุณาลองอีกครั้ง");
    location.reload();
  } catch (e) {
    error.textContent =
      e instanceof TypeError
        ? "ติดต่อเครื่องหลักไม่ได้ ตรวจการเชื่อมต่อแล้วลองใหม่"
        : e.message;
    error.hidden = false;
    pass.focus();
    pass.select();
  } finally {
    submit.disabled = false;
  }
};
