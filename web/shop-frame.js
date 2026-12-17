// Shared by the live preview and the offline series renderer. Coordinates are 720 × 1280.
window.shopFrame = function (c, plan, t, k = Math.min(14, Math.floor(t / 4)), u = (t % 4) / 4) {
  const [headline, label, value, unit, kind] = plan.cards[k];
  const shop = plan.shop,
    sin = Math.sin,
    pi = Math.PI;
  const night = "#162343",
    teal = "#007f7a",
    mint = "#6de4c4",
    pink = "#ed644b",
    yellow = "#ffcb55",
    paper = "#fff5dd",
    white = "#fffdf4";
  const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
  const enter = ease(u * 5),
    amount = ease(u * 2.1);
  function at(x, y, s, fn, r = 0) {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    c.rotate(r);
    fn();
    c.restore();
  }
  function box(x, y, w, h, r, col) {
    c.fillStyle = col;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  }
  function oval(x, y, a, b, col) {
    c.fillStyle = col;
    c.beginPath();
    c.ellipse(x, y, a, b, 0, 0, 2 * pi);
    c.fill();
  }
  function path(d, color) {
    c.fillStyle = color;
    c.fill(new Path2D(d));
  }
  function line(x, y, X, Y, w, col) {
    c.strokeStyle = col;
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(X, Y);
    c.stroke();
  }
  const font = (size, weight = 800) => {
    c.font = weight + " " + size + "px Thai, 'Noto Sans Thai', sans-serif";
  };
  function text(str, x, y, size, w, col = night, weight = 800) {
    font(size, weight);
    c.fillStyle = col;
    c.fillText(str, x, y, w);
  }
  const money = (a) => a.toLocaleString("en-US");
  function coin(x, y, s, r = 0) {
    at(
      x,
      y,
      s,
      () => {
        oval(0, 5, 36, 36, "#bd7023");
        oval(0, 0, 36, 36, yellow);
        oval(0, 0, 28, 28, "#ffad31");
        text("฿", 0, 3, 39, 42, paper);
      },
      r,
    );
  }
  function product(x, y, s, r = 0) {
    at(
      x,
      y,
      s,
      () => {
        if (shop.kind === "drink") {
          line(8, -24, 33, -98, 10, night);
          path("M-47 -51H47L34 66Q0 77 -34 66Z", paper);
          path("M-39 -35H39L28 59Q0 66 -28 59Z", "#b56235");
          for (const [a, b] of [
            [-22, -28],
            [0, -22],
            [18, -32],
          ])
            box(a - 8, b, 16, 16, 4, "#f7c395");
          box(-53, -56, 106, 14, 6, teal);
          box(-42, -3, 84, 46, 6, teal);
          oval(0, 20, 13, 17, paper);
          line(5, 9, -4, 30, 3, teal);
        } else if (shop.kind === "meal") {
          oval(0, -10, 74, 30, white);
          oval(16, -19, 47, 25, "#ffa449");
          for (let i = 0; i < 7; i++)
            oval(
              -42 + i * 13,
              -18 + sin(i * 7) * 9,
              10,
              6,
              i % 2 ? "#c87339" : teal,
            );
          oval(-19, -30, 23, 17, white);
          oval(-18, -30, 11, 11, yellow);
          path("M-81 -8Q-72 60 0 60Q72 60 81 -8Z", pink);
          box(-83, -9, 166, 12, 6, paper);
          box(-33, 51, 66, 12, 6, white);
        } else {
          box(-70, -26, 140, 78, 22, "#bd6337");
          box(-70, -44, 140, 80, 27, "#ffa53d");
          for (let j = -1; j <= 1; j++)
            line(34 * j - 7, -31, 34 * j + 6, -4, 10, "#ffda81");
          box(-85, 49, 170, 14, 7, white);
        }
      },
      r,
    );
  }
  function shopkeeper() {
    const skin = "#ed9e6e",
      face = "#ffb987",
      hair = "#302539";
    const rise = sin(t * 3.6),
      nod = sin(3 * t) * 0.035;
    const sad = k === 9 || k === 10 || (k >= 12 && value < 0);
    at(354, 671 + rise * 3, 1, () => {
      oval(6, -119, 132, 139, hair);
      box(-125, -70, 250, 276, 78, paper);
      line(-81, 3, -132, 123, 54, skin);
      line(-132, 123, -46, 152, 45, face);
      for (const j of [-1, 1]) line(j * 56, -49, j * 64, 42, 24, teal);
      box(-93, 4, 186, 190, 27, teal);
      box(-46, 72, 92, 68, 14, "#26a696");
      oval(-62, 27, 7, 7, yellow);
      oval(62, 27, 7, 7, yellow);
      box(-29, -116, 58, 86, 28, skin);
      at(
        0,
        -158,
        1,
        () => {
          oval(54, -112, 62, 54, hair);
          oval(0, -22, 128, 121, hair);
          for (const j of [-1, 1]) {
            oval(j * 106, 5, 22, 28, skin);
            oval(j * 114, 30, 8, 10, yellow);
          }
          box(-104, -99, 208, 198, 88, face);
          path(
            "M-110 -2 Q-129 -142 0 -127 Q124 -129 111 -4Q57 -22 40 -88 Q-15 -26 -110 -2",
            hair,
          );
          for (const j of [-1, 1]) {
            oval(j * 66, 37, 19, 10, "#ef8d6b");
            line(j * 29, -16, j * 55, -19 + (sad ? 12 : 0), 6, hair);
            oval(
              j * 41 + 3 * sin(t * 2),
              10,
              8,
              t % 3.1 < 0.12 ? 1.5 : 12,
              hair,
            );
          }
          line(0, 19, -3, 30, 5, skin);
          c.beginPath();
          c.moveTo(-22, 56);
          c.quadraticCurveTo(0, sad ? 38 : 78 + sin(t * 12) * 5, 22, 56);
          c.strokeStyle = "#9e423f";
          c.lineWidth = 6;
          c.stroke();
          path("M-113 -54Q-30 -120 106 -79L112 -55Q-25 -89 -108 -33Z", pink);
          oval(88, -67, 18, 16, pink);
          oval(113, -82, 20, 12, pink);
        },
        nod,
      );
      const wrist = 55 + 16 * rise - 20 * enter;
      line(95, 5, 142, 114, 51, skin);
      line(142, 114, 199, wrist, 45, face);
      line(94, -1, 119, 54, 65, paper);
      product(199, wrist - 69, 0.93, -0.04 + rise * 0.04);
      oval(185, wrist - 2, 22, 16, face);
    });
  }
  function stall() {
    box(0, 390, 720, 668, 0, "#b4e4d5");
    for (let j = 0; j < 10; j++) {
      const h = 115 + 95 * (1 + sin(4 * j));
      box(80 * j - 40, 820 - h, 77, h, 6, "#84bfb8");
      for (let n = 0; n < 3; n++)
        box(80 * j - 24, 839 - h + n * 41, 37, 15, 3, "#bbe3d2");
    }
    for (const x of [37, 683]) {
      box(x - 13, 401, 26, 475, 6, "#66443e");
      box(x - 10, 409, 7, 448, 3, "#99625b");
    }
    for (let i = 0; i < 10; i++) {
      const col = i % 2 ? "#ffe1a4" : pink;
      box(i * 72, 365, 72, 78, 0, col);
      oval(i * 72 + 36, 441, 36, 29, col);
    }
    at(360, 813, 1 + 0.036 * u, () => {
      c.translate(-360, -813);
      shopkeeper();
    });
    box(0, 841, 720, 255, 0, "#b86a3b");
    box(0, 831, 720, 44, 8, "#ffbb6f");
    for (let i = 0; i < 8; i++) box(90 * i, 875, 84, 220, 0, "#db8953");
    box(26, 814, 266, 18, 8, paper);
    for (let i = 0; i < 3; i++)
      product(70 + i * 85, 769, 0.55 + 0.07 * sin(t * 3 + i));
    for (let i = 0; i < 4; i++) coin(590 + (i % 2) * 37, 817 - 17 * i, 0.36);
    box(65, 899, 590, 84, 20, teal);
    text(shop.product, 360, 945, 43, 554, white);
  }
  function diagram() {
    const pulse = sin(t * 3);
    oval(360, 706, 276, 248, "#24385b");
    oval(360, 916, 232, 26, "#111d38");
    at(360, 694 + 64 * (1 - enter), 0.86 + 0.14 * enter, () => {
      if (kind === "scale") {
        box(-132, -55, 264, 258, 42, teal);
        box(-19, -131, 38, 82, 6, paper);
        box(-177, -132, 354, 28, 14, mint);
        product(0, -201, 1.15);
        oval(0, 69, 108, 108, white);
        for (let j = -5; j <= 5; j++)
          at(0, 69, 1, () => line(0, -92, 0, -81, 4, night), j * 0.43);
        at(
          0,
          69,
          1,
          () => line(0, 0, 0, -77, 8, pink),
          -1.8 + 2.66 * amount + 0.06 * pulse,
        );
        oval(0, 69, 13, 13, night);
      } else if (kind === "calendar") {
        box(-199, -157, 398, 342, 28, paper);
        box(-199, -157, 398, 84, 22, pink);
        for (const x of [-120, 120]) line(x, -180, x, -129, 19, white);
        for (let i = 0; i < 31; i++)
          box(
            -168 + (i % 7) * 49,
            -51 + Math.floor(i / 7) * 44,
            38,
            33,
            8,
            i < shop.days * amount ? teal : "#ded9ce",
          );
      } else if (kind === "compare" || kind === "balance") {
        const entries =
          k === 3
            ? [
                ["ขาย", shop.price],
                ["ต้นทุน", shop.cost],
              ]
            : k === 11
              ? [
                  ["สินค้า", plan.cards[9][2]],
                  ["อื่น ๆ", shop.overhead],
                ]
              : [
                  ["ยอดขาย", plan.cards[8][2]],
                  ["ค่าใช้จ่าย", plan.cards[11][2]],
                ];
        const high = Math.max(1, ...entries.map((e) => e[1]));
        entries.forEach(([key, num], i) => {
          const x = i ? 132 : -132,
            h = (num / high) * 236 * amount;
          box(x - 79, 122 - h, 158, h + 4, 13, i ? pink : mint);
          text(money(num), x, 87 - h, 34, 248, paper);
          text(key, x, 172, 34, 218, white);
        });
        line(-248, 130, 248, 130, 5, paper);
      } else if (kind === "product") {
        for (let i = -1; i <= 1; i++)
          product(i * 161, 32 + 18 * sin(3 * t + i), i ? 1.03 : 1.52, 0.09 * i);
        for (let i = 0; i < 3; i++)
          coin((i - 1) * 113, -129 + sin(t * 5 + i) * 13, 0.81);
      } else {
        box(-151, -59, 302, 238, 43, "#cc6434");
        box(-142, -21, 284, 184, 28, yellow);
        box(-64, 32, 228, 85, 22, pink);
        oval(106, 74, 21, 21, paper);
        for (let j = 0; j < 4; j++) {
          const phase = (t * 1.25 + j * 0.25) % 1;
          coin(
            -90 + j * 60,
            -228 + phase * 188,
            0.7 + 0.3 * phase,
            phase - 0.5,
          );
        }
      }
    });
  }
  c.save();
  c.scale(c.canvas.width / 720, c.canvas.height / 1280);
  c.lineCap = "round";
  c.textAlign = "center";
  c.textBaseline = "middle";
  box(0, 0, 720, 1280, 0, night);
  if (kind === "shop") stall();
  else diagram();
  box(237, 44, 246, 49, 24, "#2e4263");
  text("ตัวอย่างสมมติ", 360, 71, 26, 212, mint, 700);
  text(headline, 360, 147, 40, 620, paper);
  text(label, 360, 211, 33, 610, "#cbd9ef", 600);
  const color = value < 0 ? "#ff987f" : k >= 12 ? mint : yellow;
  text(
    money(Math.round(value * amount)) + " " + unit,
    360,
    294,
    77,
    650,
    color,
    900,
  );
  const lineText = plan.scenes[k].line;
  font(38, 750);
  let lines = [lineText];
  if (c.measureText(lineText).width > 598) {
    const parts = Array.from(
      new Intl.Segmenter("th", { granularity: "word" }).segment(lineText),
    );
    const mid = parts.reduce((a, b) =>
      Math.abs(b.index - lineText.length / 2) <
      Math.abs(a.index - lineText.length / 2)
        ? b
        : a,
    ).index;
    if (mid)
      lines = [lineText.slice(0, mid).trim(), lineText.slice(mid).trim()];
  }
  box(31, 1014, 658, lines.length * 54 + 32, 22, "#0c172ef5");
  lines.forEach((s, i) => text(s, 360, 1061 + i * 54, 38, 606, white, 750));
  for (let i = 0; i < 15; i++)
    box(62 + i * 40, 1173, 34, 6, 3, i <= k ? mint : "#3a4c69");
  c.restore();
};
