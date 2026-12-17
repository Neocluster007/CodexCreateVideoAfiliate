// No uploads leave this server. The logo is added only in the local renderer.
function brandButton(board) {
  return button(
    "series:brand",
    "ลายน้ำ PNG" + (board.brand?.enabled ? " · เปิด" : ""),
  );
}
function useBrand(board) {
  return board.brand?.enabled
    ? '<label class="series-check"><input type="checkbox" name="watermark" checked>ใส่ลายน้ำ PNG ที่บันทึกไว้</label>'
    : "";
}
function shopExample(
  product = "กาแฟเย็น",
  kind = "drink",
  gross = 100000,
  cost = 22,
  balance = 38000,
) {
  const cards = [],
    scenes = [];
  cards[0] = ["เปิดร้านขาย" + product, "ยอดขายต่อเดือน", gross, "บาท", "shop"];
  cards[2] = [
    "แกะต้นทุน",
    "ต้นทุนต่อ" + { drink: "แก้ว", meal: "จาน", bakery: "ชิ้น" }[kind],
    cost,
    "บาท",
    "scale",
  ];
  cards[8] = ["ก่อนหักค่าใช้จ่าย", "ยอดขายต่อเดือน", gross, "บาท", "shop"];
  cards[11] = [
    "เมื่อรวมทุกต้นทุนที่ระบุ",
    "รวมค่าใช้จ่าย",
    gross - balance,
    "บาท",
    "compare",
  ];
  cards[12] = [
    "ยอดขายลบค่าใช้จ่าย",
    "คงเหลือก่อนภาษี",
    balance,
    "บาท",
    "balance",
  ];
  cards[14] = [
    "ยอดขายไม่ใช่กำไร",
    "คงเหลือต่อเดือนก่อนภาษี",
    balance,
    "บาท",
    "shop",
  ];
  scenes[0] = { line: "ขายดีแล้วเหลือเงินเท่าไหร่กัน" };
  scenes[2] = { line: "มาดูต้นทุนกันทีละแก้ว" };
  scenes[12] = { line: "อย่าลืมหักค่าใช้จ่ายให้ครบ" };
  scenes[14] = { line: "ขายได้เยอะแล้วเหลือเท่าไหร่" };
  return { shop: { kind, product, overhead: 18000 }, cards, scenes };
}
function shopGallery() {
  return `<section class="panel shop-gallery">
    <div class="shop-frames" aria-label="ภาพตัวอย่างสามฉาก">${[0, 2, 12].map((k) => `<canvas aria-hidden="true" width="360" height="640" data-shop="${k}"></canvas>`).join("")}</div>
    <div><div class="shop-meta">แอนิเมชัน 2D　·　9:16　·　15 ฉาก　·　30 fps</div>
      <h2>เล่าธุรกิจ 2D</h2><p>จากยอดขายถึงเงินที่เหลือ เล่าผ่านคนขายหน้าร้าน สลับตัวเลขเคลื่อนไหว เครื่องชั่ง และกราฟเปรียบเทียบ</p>
      <p>ใส่ชื่อสินค้า ราคา และค่าใช้จ่าย แล้วให้ Astra เขียนบทภาษาไทย 15 ฉาก</p>
      <div class="actions">${button("series:shop", "ใช้แม่แบบนี้", "primary", "series")}</div>
    </div>
  </section>`;
}
function galleryFrames() {
  for (const canvas of document.querySelectorAll("[data-shop]")) {
    const plan = shopExample();
    shopFrame(
      canvas.getContext("2d"),
      plan,
      4 * Number(canvas.dataset.shop) + 3,
    );
  }
}
function shopDialog(board) {
  const projects = board.projects.filter(
    (p) => p.aspect === "9:16" && (!board.id || p.id === board.id),
  );
  if (!projects.length)
    return dialog(
      "เล่าธุรกิจ 2D",
      `<p>สร้างโปรเจกต์แนวตั้ง 9:16 ก่อนใช้แม่แบบนี้</p>${button("series:new", "สร้างโปรเจกต์แนวตั้ง", "primary")}`,
    );
  const input = (name, label, value, max, min = 0) =>
    `<label>${label}<input type="number" name="${name}" required min="${min}" max="${max}" step="1" value="${value}"></label>`;
  dialog(
    "เล่าธุรกิจ 2D · 15 ฉาก",
    `<form id="series-shop">
   <div class="shop-sample"><canvas width="360" height="640" id="shop-demo" aria-label="ตัวอย่างฉากเปิด"></canvas><div><b>ตัวอย่างจากข้อมูลที่กรอก</b><div id="shop-totals" aria-live="polite"></div><small>ตัวเลขสมมติ ปรับได้ทุกช่อง ใช้หน่วยบาทเต็ม</small></div></div>
   <label>บันทึกในโปรเจกต์<select name="sid">${projects.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></label>
   <div class="series-fields"><label>ชื่อสินค้า<input name="product" value="กาแฟเย็น" maxlength="36" required></label>
   <label>ภาพสินค้า<select name="kind"><option value="drink">เครื่องดื่ม</option><option value="meal">อาหารจานเดียว</option><option value="bakery">ขนมปัง</option></select></label></div>
   <div class="series-fields">${input("price", "ราคาขายต่อหน่วย", 50, 100000, 1)}${input("cost", "ต้นทุนต่อหน่วย", 22, 100000)}</div>
   <div class="series-fields">${input("units", "จำนวนที่ขายต่อวัน", 80, 10000, 1)}${input("days", "วันขายต่อเดือน", 25, 31, 1)}</div>
   ${input("overhead", "ค่าใช้จ่ายอื่นต่อเดือน เช่น ค่าเช่าและค่าแรง", 18000, 100000000)}
   <label>เสียงภาษาไทย<select name="voice">${voiceOptions("th", defaultVoice(board), true)}</select></label>
   <small id="shop-voice"></small>
   ${useBrand(board)}
   <div class="actions shop-submit"><button value="draft">คิดสคริปต์ก่อน</button><button class="primary" value="render">เขียนบทและสร้างคลิป</button></div>
   <small>บันทึกในโปรเจกต์เท่านั้น ยังไม่เผยแพร่</small></form>`,
  );
  const form = $("series-shop");
  const update = () => {
    const d = shopValues(Object.fromEntries(new FormData(form)));
    const gross = d.price * d.units * d.days,
      expenses = d.cost * d.units * d.days + d.overhead;
    $("shop-totals").innerHTML = [
      ["ยอดขาย", gross],
      ["ค่าใช้จ่าย", expenses],
      ["เหลือก่อนภาษี", gross - expenses],
    ]
      .map(
        ([label, num]) =>
          `<div>${label} <b class="${num < 0 ? "bad" : ""}">${num.toLocaleString("en-US")} ฿</b></div>`,
      )
      .join("");
    shopFrame(
      $("shop-demo").getContext("2d"),
      shopExample(d.product, d.kind, gross, d.cost, gross - expenses),
      3,
    );
    const voice = form.elements.voice.value;
    form.querySelector('[value="render"]').disabled = voice === "recording";
    $("shop-voice").textContent =
      voice === "recording"
        ? "เริ่มจากคิดสคริปต์ก่อน แล้วแนบเสียงในฉบับร่าง"
        : voice.startsWith("edge:")
          ? "พากย์ต่อเนื่อง ตัดภาพและซับตามเสียงจริง ความยาวขึ้นอยู่กับบท ส่งเฉพาะข้อความพากย์ให้ Microsoft ผ่านอินเทอร์เน็ต"
          : voice === "music"
            ? "มีดนตรีและซับ ไม่มีเสียงพูด"
            : "ใช้เสียงสังเคราะห์จากเครื่องหลัก";
  };
  form.oninput = update;
  update();
}
function shopValues(v) {
  const d = { kind: v.kind, product: v.product.trim() };
  for (const name of ["price", "cost", "days", "units", "overhead"])
    d[name] = Number(v[name]);
  return d;
}
function brandDialog(board) {
  const brand = board.brand || {
    enabled: false,
    corner: "tl",
    width: 17,
    opacity: 85,
  };
  const positions = {
    tl: "ซ้ายบน",
    tr: "ขวาบน",
    bl: "ซ้ายล่าง",
    br: "ขวาล่าง",
  };
  dialog(
    "ลายน้ำ PNG",
    `<form id="series-brand">
    <label class="series-check"><input name="enabled" type="checkbox" ${brand.enabled ? "checked" : ""}>ใส่ลายน้ำในวิดีโอ AI ที่สร้างใหม่ทุกโปรเจกต์</label>
    <label>ไฟล์โลโก้ PNG · ไม่เกิน 4 MB<input type="file" accept="image/png,.png" name="logo"></label>
    <div class="shop-sample brand-sample"><canvas id="brand-demo" width="360" height="640" aria-label="ตัวอย่างตำแหน่งลายน้ำ"></canvas>
    <div><label>ตำแหน่ง<select name="corner">${Object.entries(positions)
      .map(
        ([key, label]) =>
          `<option value="${key}" ${brand.corner === key ? "selected" : ""}>${label}</option>`,
      )
      .join("")}</select></label>
    <label>ความกว้าง <output id="brand-width"></output><input type="range" name="width" min="5" max="35" value="${brand.width}"></label>
    <label>ความทึบ <output id="brand-opacity"></output><input type="range" name="opacity" min="15" max="100" value="${brand.opacity}"></label>
    </div></div>
    <p id="brand-hint" role="status"></p>
    <small>เก็บพื้นหลังโปร่งใสและสัดส่วนภาพ จำกัดความสูง 14% ของเฟรม ปิดลายน้ำเฉพาะงานได้ตอนสร้าง งานเดิมและฉบับร่างคงลายน้ำเดิม</small>
    <button class="primary">บันทึกลายน้ำ</button></form>`,
  );
  const form = $("series-brand"),
    els = form.elements,
    canvas = $("brand-demo"),
    c = canvas.getContext("2d");
  let logo,
    generation = 0;
  const draw = () => {
    $("brand-width").value = els.width.value + "%";
    $("brand-opacity").value = els.opacity.value + "%";
    shopFrame(c, shopExample(), 3);
    if (!logo || !els.enabled.checked) return;
    const w = canvas.width,
      h = canvas.height,
      corner = els.corner.value;
    const s = Math.min(
      (w * els.width.value) / 100 / logo.width,
      (h * 0.14) / logo.height,
    );
    const x = w * 0.045,
      y = h * 0.045,
      lw = logo.width * s,
      lh = logo.height * s;
    c.save();
    c.globalAlpha = els.opacity.value / 100;
    c.drawImage(
      logo,
      corner[1] === "l" ? x : w - x - lw,
      corner[0] === "t" ? y : h - y - lh,
      lw,
      lh,
    );
    c.restore();
  };
  const load = async () => {
    const id = ++generation,
      file = els.logo.files[0],
      hint = $("brand-hint");
    logo = null;
    draw();
    hint.textContent = "";
    if (!file && !brand.key) {
      hint.textContent = "เลือกไฟล์โลโก้เพื่อดูตัวอย่าง";
      return;
    }
    try {
      const img = new Image();
      if (file) {
        if (file.size > 4 * 1024 * 1024 || file.type !== "image/png")
          throw Error("เลือกไฟล์ PNG ไม่เกิน 4 MB");
        img.src = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result);
          r.onerror = () => reject(Error());
          r.readAsDataURL(file);
        });
      } else img.src = "/api/series-brand/" + brand.key;
      await img.decode();
      if (id !== generation) return;
      logo = img;
      if (file) els.enabled.checked = true;
      hint.textContent = file
        ? "ตัวอย่างไฟล์ใหม่ · กดบันทึกเพื่อใช้งาน"
        : "มีโลโก้ที่บันทึกไว้แล้ว";
      draw();
    } catch {
      if (id === generation)
        hint.textContent =
          "อ่านโลโก้ไม่ได้ กรุณาเลือก PNG อีกครั้ง (สูงสุด 4 MB)";
    }
  };
  els.logo.onchange = load;
  form.oninput = draw;
  load();
}
async function saveBrand(form, v) {
  const fd = new FormData();
  fd.set(
    "settings",
    JSON.stringify({
      enabled: !!v.enabled,
      corner: v.corner,
      width: Number(v.width),
      opacity: Number(v.opacity),
    }),
  );
  if (v.logo?.size) fd.set("logo", v.logo);
  S.series.brand = await api("series-brand", fd);
  $("dialog").close();
  notify(
    v.enabled
      ? "บันทึกลายน้ำสำหรับวิดีโอใหม่แล้ว"
      : "ปิดลายน้ำสำหรับวิดีโอใหม่แล้ว",
  );
  await refresh(true);
}
