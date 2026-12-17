// A fixed offline Canvas stage. Plan fields are plain data, never HTML or executable instructions.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { once } = require("node:events");
const frameRate = (plan) => (plan.shop ? 30 : 24);

// Plucked strings, soft bells and wind. Generate a stereo score in sync with story beats.
function score(plan) {
  const hz = 32000,
    n = Math.round(hz * plan.seconds);
  const left = new Float32Array(n),
    right = new Float32Array(n);
  function note(start, midi, volume, life, pan, kind = 0) {
    const freq = 440 * 2 ** ((midi - 69) / 12),
      rate = (2 * Math.PI * freq) / hz;
    const offset = Math.round(start * hz);
    for (let j = 0; j < life * hz && j + offset < n; j++) {
      const t = j / hz,
        u = t / life,
        a = j * rate;
      const wave =
        kind === 1
          ? Math.sin(a + 0.17 * Math.sin(t * 19)) + 0.4 * Math.sin(2.003 * a)
          : Math.sin(a) +
            0.24 * Math.sin(a * 2 + 0.06 * Math.sin(t * 8)) +
            0.08 * Math.sin(a * 3.01);
      const v =
        wave *
        volume *
        Math.min(1, t / (kind === 1 ? 0.09 : 0.008)) *
        Math.exp(-u * (kind === 1 ? 2 : 4)) *
        (1 - u * u);
      left[j + offset] += v * (1 - pan);
      right[j + offset] += v * (1 + pan);
    }
  }
  const chords = [
    [50, 57, 62, 66, 69, 74, 76, 81],
    [47, 54, 59, 62, 66, 71, 74, 78],
    [43, 50, 55, 59, 62, 67, 71, 74],
    [45, 52, 57, 61, 64, 69, 73, 76],
  ];
  // Keep the musical pulse steady across speech-led picture cuts.
  for (let i = 0; i * 4 < plan.seconds; i++) {
    const start = i * 4,
      scene = plan.scenes.find((shot) => shot.end > start),
      chord = chords[(i + plan.number - 1) % 4];
    for (const k of [0, 2, 3])
      note(start, chord[k], k === 0 ? 0.117 : 0.048, 4.8, (k - 2) * 0.14, 1);
    const phrase =
      scene.mood === "worried"
        ? [4, 3, 2, 1, 3, 2, 1, 2]
        : scene.mood === "happy"
          ? [2, 4, 5, 4, 6, 5, 4, 3]
          : [2, 3, 4, 5, 4, 3, 5, 4];
    phrase.forEach((x, j) =>
      note(start + j * 0.5, chord[x], 0.087, 1.55, 0.24 * Math.sin(j * 2)),
    );
    const lead = scene.mood === "brave" ? [5, 6, 7, 6] : [6, 5, 4, 5];
    lead.forEach((x, j) =>
      note(
        start + [0.25, 1, 1.75, 2.75][j],
        chord[x],
        0.105,
        1.8,
        0.16 * Math.cos(j),
      ),
    );
  }
  plan.scenes.forEach((scene) => {
    const start = scene.start,
      span = scene.end - start,
      chord = chords[(Math.floor(start / 4) + plan.number - 1) % 4];
    if (scene.prop !== "none")
      for (let j = 0; j < 4; j++)
        note(
          start + span * 0.38 + j * 0.095,
          chord[3 + j] + 12,
          0.07,
          1.5,
          0.3 * (j - 1.5),
        );
    if (scene.action === "run")
      for (let j = 0; j * 0.25 < span; j++)
        note(start + j * 0.25, 38 + (j % 2), 0.07, 0.105, 0);
  });
  const pcm = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    const gain = Math.min(1, i / (hz * 0.15), (n - i) / (hz * 1.0));
    if (i > hz * 0.29) {
      left[i] += right[i - Math.round(hz * 0.29)] * 0.145;
      right[i] += left[i - Math.round(hz * 0.21)] * 0.13;
    }
    pcm.writeInt16LE(
      Math.round(Math.tanh(left[i] * 1.5) * gain * 30000),
      4 * i,
    );
    pcm.writeInt16LE(
      Math.round(Math.tanh(right[i] * 1.5) * gain * 30000),
      4 * i + 2,
    );
  }
  if (fs.existsSync("voice.pcm")) {
    const voice = fs.readFileSync("voice.pcm");
    if (voice.length !== n * 2) throw Error("Invalid narration length");
    let duck = 0;
    const driven = !!plan.narration?.frame_ends;
    for (let i = 0; i < n; i++) {
      const v = voice.readInt16LE(2 * i);
      const level = Math.min(1, Math.abs(v) / 1400);
      duck += (level - duck) / (hz * (level > duck ? 0.012 : 0.32));
      const bed = driven ? 0.16 - 0.075 * duck : 0.22;
      for (const offset of [4 * i, 4 * i + 2]) {
        const mixed = bed * pcm.readInt16LE(offset) + (driven ? 1.12 : 0.87) * v;
        pcm.writeInt16LE(Math.round(32000 * Math.tanh(mixed / 32000)), offset);
      }
    }
  }
  fs.writeFileSync("music.pcm", pcm);
}

function stage({ plan, width: W, height: H, fps }) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d", { alpha: false });
  const { sin, cos, PI, abs, max, min } = Math,
    tau = PI * 2,
    portrait = H > W;
  const U = portrait ? 1 : 0.78;
  const ink = "#28283e",
    cream = "#fff1cd",
    gold = "#ffd375",
    woodland = plan.world === "woodland",
    coast = plan.world === "coast",
    scarf = woodland ? "#c46622" : coast ? "#b7364d" : "#188b93",
    mint = woodland ? "#ffce59" : coast ? "#ff8d77" : "#5fe3ce";
  const random = (i) => {
    const a = sin(i * 127.1 + 311.7) * 43758.5453;
    return a - Math.floor(a);
  };
  const wrap = (x, m) => ((x % m) + m) % m;
  function paint(fill, stroke, line = 2) {
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = line;
      c.lineCap = "round";
      c.lineJoin = "round";
      c.stroke();
    }
  }
  function oval(x, y, w, h, fill, stroke, line, r = 0) {
    c.beginPath();
    c.ellipse(x, y, w, h, r, 0, tau);
    paint(fill, stroke, line);
  }
  function box(x, y, w, h, r, fill, stroke, line) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    paint(fill, stroke, line);
  }
  function path(d, f, s, l) {
    const p = new Path2D(d);
    if (f) {
      c.fillStyle = f;
      c.fill(p);
    }
    if (s) {
      c.lineCap = "round";
      c.lineJoin = "round";
      c.strokeStyle = s;
      c.lineWidth = l || 2;
      c.stroke(p);
    }
  }
  function line(x, y, a, b, color, w) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(a, b);
    paint(null, color, w);
  }
  function local(x, y, s, r, draw) {
    c.save();
    c.translate(x, y);
    c.rotate(r);
    c.scale(s, s);
    draw();
    c.restore();
  }
  function grad(y, h, ...cols) {
    const g = c.createLinearGradient(0, y, 0, y + h);
    cols.forEach((color, i) => g.addColorStop(i / (cols.length - 1), color));
    return g;
  }
  function glow(x, y, r, color) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + "00");
    oval(x, y, r, r, g);
  }
  function star(x, y, r, f, rotation = 0, points = 4) {
    c.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const a = rotation + (i * PI) / points - PI / 2,
        v = i % 2 ? r * (points === 4 ? 0.27 : 0.51) : r;
      c.lineTo(x + v * cos(a), y + v * sin(a));
    }
    c.closePath();
    paint(f);
  }
  const colors = {
    night: [
      "#101636",
      "#283777",
      "#735b9c",
      "#f5aa86",
      "#494581",
      "#2c376a",
      "#162a4a",
      "#0d2033",
      "#8f95ce",
      "#393f84",
    ],
    sunset: [
      "#3a327a",
      "#b95a89",
      "#ff9076",
      "#ffdb8a",
      "#b06185",
      "#774b79",
      "#3b355e",
      "#1a203d",
      "#ffe2a1",
      "#e68b88",
    ],
    dawn: [
      "#414a92",
      "#b388b4",
      "#ffb896",
      "#ffe4ac",
      "#a78bb1",
      "#666398",
      "#324670",
      "#172c49",
      "#ffe9c9",
      "#e9a5a0",
    ],
    day: [
      "#1762a0",
      "#39acd2",
      "#a1e5e6",
      "#ffedc3",
      "#78b5c3",
      "#387f9b",
      "#205066",
      "#10344a",
      "#fff9de",
      "#b0e0e7",
    ],
  };
  function cloud(x, y, s, p, seed) {
    local(x, y, s, 0, () => {
      const g = grad(-74, 90, p[8], p[9]);
      c.beginPath();
      c.moveTo(-160, 15);
      c.bezierCurveTo(-125, -14, -113, -12, -92, -8);
      c.bezierCurveTo(-80, -50, -54, -45, -36, -38);
      c.bezierCurveTo(-15, -88, 52 + random(seed) * 23, -88, 65, -33);
      c.bezierCurveTo(99, -42, 120, -16, 128, -4);
      c.quadraticCurveTo(165, -6, 175, 15);
      c.closePath();
      paint(g);
      oval(6, 14, 170, 6, p[9]);
      oval(60, 27, 92, 2, p[9]);
    });
  }
  function pine(x, y, s, f) {
    local(x, y, s, 0, () => {
      path("M-4 0L-3 -128L3 -128L5 0Z", f);
      for (let j = 0; j < 4; j++) {
        let w = 33 - j * 5,
          y = -18 - j * 26;
        path(
          `M0 ${y - 65} Q${-w * 0.4} ${y - 24} ${-w} ${y}L-10 ${y - 4} L-16 ${y + 5}L${w} ${y}Q${w * 0.4} ${y - 18} 0 ${y - 65}`,
          f,
        );
      }
    });
  }
  function tower(x, y, s, t, p, lit) {
    local(x, y, s, 0, () => {
      path("M-52 0L-32 -178L32 -178L52 0Z", "#fbe2c1", p[6], 3);
      path(
        "M-42 -90L-37 -130L37 -130L42 -90ZM-50 -20L-46 -55L46 -55L50 -20Z",
        "#df5549",
      );
      path("M11 -177L32 -177L52 0H24Z", "#4f38544d");
      box(-46, -180, 92, 13, 3, p[7]);
      box(-34, -226, 68, 46, 4, "#513c55");
      for (let j = -1; j <= 1; j++)
        box(j * 20 - 8, -221, 16, 35, 2, lit ? "#fff3a3" : "#283047");
      path("M-46 -225L0 -264L46 -225Z", "#c84143", p[7], 3);
      line(0, -257, 0, -282, p[7], 4);
      oval(0, -281, 4, 4, gold);
      box(-10, -36, 20, 36, 8, p[7]);
      box(-6, -156, 13, 19, 6, p[7]);
      if (!lit) return;
      glow(0, -202, 90, "#fff593aa");
      local(0, -201, 1, 0.12 * sin(t), () => {
        const gradient = c.createLinearGradient(0, 0, -550, 0);
        gradient.addColorStop(0, "#fff8bc66");
        gradient.addColorStop(1, "#fff8bc00");
        path("M0 -11L-550 -95V65L0 11Z", gradient);
      });
    });
  }
  function boat(x, y, s, p, t) {
    local(x, y + 4 * sin(t), s, 0.07 * sin(2 * t), () => {
      path("M-65 -12H67L42 11H-39Z", p[6]);
      line(0, -10, 0, -117, cream, 3);
      path("M-4 -108Q-44 -88 -57 -24H-4Z", cream);
      path("M6 -95L51 -25H6Z", "#ee735b");
      path("M0 -118L29 -108L0 -102Z", gold);
    });
  }
  function island(x, y, s, p, t, light, lit) {
    local(x, y, s, 0, () => {
      path(
        "M-139 0Q-80 -24 -35 -12Q39 -24 124 -4L108 21L57 37L35 84L6 107L-22 46L-73 58L-91 23Z",
        p[5],
      );
      path("M-139 0Q-56 -35 124 -4Q66 20 -139 0Z", p[6]);
      for (let j = 0; j < 5; j++)
        pine(-87 + j * 17, -6, 0.21 + random(j) * 0.37, p[6]);
      if (light) tower(37, -6, 0.8, t, p, lit);
      else
        for (let j = 0; j < 3; j++) {
          const a = 5 + j * 27;
          box(a, -39, 24, 32, 1, p[7]);
          path(`M${a - 4} -37l16 -19 16 19Z`, "#ce6156");
          box(a + 8, -31, 7, 10, 1, gold);
        }
      for (let j = 0; j < 4; j++)
        line(47 + j * 11, 14, 47 + j * 11, 28 + random(9 + j) * 40, p[5], 2);
    });
  }
  const art = window.illustrate({
    c,
    W,
    H,
    U,
    plan,
    oval,
    box,
    line,
    path,
    local,
    grad,
    star,
    random,
    ink,
    cream,
    gold,
  });
  const diorama = plan.style === "3d" ? window.makeDiorama(plan, W, H) : null;
  function landscape(scene, t, u, k, p) {
    const night = scene.light === "night",
      sky = scene.place === "sky",
      water = scene.place === "harbor" || (coast && scene.place === "ridge"),
      woods = scene.place === "forest",
      beacon = scene.place === "beacon";
    const shift = scene.action === "run" ? u * 390 : u * 66;
    c.fillStyle = grad(0, H * 0.72, ...p.slice(0, 4));
    c.fillRect(0, 0, W, H);
    const x = W * (0.7 + 0.05 * sin(k)),
      y = H * (0.26 + 0.035 * cos(k));
    glow(x, y, 310 * U, night ? "#86d6ff66" : "#fff2ab8f");
    oval(x, y, 74 * U, 74 * U, night ? "#fff7da" : "#fff6c2");
    if (night)
      for (let j = 0; j < 9; j++)
        oval(
          x + (random(j * 9) - 0.5) * 82,
          y + (random(j * 7) - 0.5) * 93,
          (4 + random(j) * 11) * U,
          7 * U,
          "#e7d9b57a",
        );
    for (let j = 0; j < (night ? 130 : 26); j++) {
      const a = random(j * 3) * W,
        b = random(j * 9 + 1) * H * 0.52;
      c.globalAlpha = (night ? 0.8 : 0.45) * (0.67 + 0.33 * sin(t * 2 + j));
      star(a, b, (1 + random(j) * 4) * U, "#fffae6");
    }
    c.globalAlpha = 1;
    if (plan.world === "space" && diorama) return;
    for (let j = 0; j < 9; j++) {
      c.globalAlpha = 0.42 + 0.4 * random(j * 4);
      cloud(
        wrap(random(j + 13) * (W + 540) - 12 * t - shift * 0.07, W + 540) - 270,
        H * (0.19 + 0.39 * random(j * 5 + 8)),
        (0.38 + 0.85 * random(j * 3)) * U,
        p,
        j,
      );
    }
    c.globalAlpha = 1;
    if (diorama) return;
    for (let layer = 0; layer < 3; layer++) {
      const base = H * ((sky ? 0.69 : 0.45) + layer * 0.07);
      c.beginPath();
      c.moveTo(-60, H);
      for (let i = -70; i <= W + 85; i += 26) {
        const a = i + shift * (0.09 + layer * 0.09);
        c.lineTo(
          i,
          base +
            U *
              (39 * sin(a * 0.01 + layer * 4) +
                18 * cos(a * 0.027 + layer) +
                12 * sin(a * 0.044 + layer)),
        );
      }
      c.lineTo(W + 50, H);
      paint(p[4 + layer]);
    }
    if (art.background(scene, t, u)) return;
    if (woodland || coast) {
      if (beacon)
        tower(
          W * 0.78 - shift * 0.14,
          H * 0.55,
          0.94 * U,
          t,
          p,
          scene.mood !== "worried" && (scene.prop !== "lantern" || u > 0.36),
        );
      if (woodland && !sky && !water) {
        for (let j = 0; j < 12; j++) {
          let a = wrap(j * 117 - shift * 0.28, W + 90) - 45;
          pine(a, H * 0.63, U * (0.55 + random(j) * 1.5), p[5]);
        }
        for (let j = 0; j < 45; j++) {
          const a = wrap(random(j + 13) * (W + 20) - t * 33, W + 20) - 10,
            b = wrap(random(j + 8) * H + t * 35, H);
          oval(
            a + sin(j + t) * 18,
            b,
            6,
            2.3,
            j % 2 ? "#ffbb55" : "#e87d4b",
            null,
            0,
            t + j,
          );
        }
      }
      if (coast) {
        for (let j = 0; j < 6; j++) {
          local(
            wrap(t * 56 + j * 54, W + 340) - 80,
            H * 0.3 + sin(j + 1) * 30,
            0.7 + 0.2 * cos(j),
            0,
            () => {
              path(
                `M-16 ${-8 * sin(5 * t + j)}Q-6 -2 0 6 Q6 -2 16 ${-8 * sin(5 * t + j)}`,
                null,
                p[7],
                3,
              );
            },
          );
        }
      }
    } else if (sky || beacon || scene.place === "ridge") {
      island(
        W * 0.79 - shift * 0.13,
        H * (beacon ? 0.497 : 0.43) + sin(t * 0.75) * 7,
        (beacon ? 1.12 : 0.58) * U,
        p,
        t,
        beacon,
        scene.mood !== "worried" && (scene.prop !== "lantern" || u > 0.36),
      );
      island(
        W * 0.12 - shift * 0.16,
        H * 0.34 + cos(t) * 11,
        0.42 * U,
        p,
        t,
        false,
      );
    }
    if (water) {
      c.fillStyle = grad(H * 0.52, H * 0.24, p[5], p[7]);
      c.fillRect(0, H * 0.52, W, H * 0.46);
      for (let i = 0; i < 125; i++) {
        const a = random(i) * W,
          b = H * (0.52 + 0.24 * random(i * 13));
        oval(
          a + 6 * sin(t + i),
          b,
          3 + random(i * 16) * 42,
          1,
          abs(a - x) < 88 ? "#ffdf9388" : "#a5ecd844",
        );
      }
      boat(W * 0.78 - shift * 0.22, H * 0.57, U, p, t);
    }
    if (woods || (!water && scene.place === "ridge")) {
      for (let j = -3; j < 18; j++) {
        const a = wrap(j * 105 - shift * 0.45, W + 200) - 100;
        pine(
          a,
          H * 0.73,
          (woods ? 1.6 : 0.6) * (0.65 + random(j) * 0.96),
          p[6],
        );
      }
    }
    if (woods) {
      for (const side of [0, 1]) {
        let a = side * W;
        line(a, H * 0.78, a + 40, -20, p[7], 93);
        for (let j = 0; j < 9; j++)
          oval(
            a + (random(j + 3) - 0.5) * 245,
            H * random(18 + j) * 0.28,
            100,
            90,
            p[7],
          );
      }
      for (let j = 0; j < 7; j++) {
        c.globalAlpha = 0.045;
        line(
          x + 16 * j,
          0,
          x - 370 + j * 49,
          H * 0.81,
          cream,
          25 + random(j) * 22,
        );
      }
      c.globalAlpha = 1;
    }
    if (sky) {
      for (let j = 0; j < 9; j++)
        cloud(
          wrap(270 * j - t * 50, W + 600) - 300,
          H * (0.69 + 0.25 * random(j)),
          1.52 * U,
          p,
          j,
        );
    } else {
      c.fillStyle = grad(H * 0.746, H * 0.254, p[6], p[7]);
      c.fillRect(0, H * 0.746, W, H * 0.26);
      if (water) {
        box(-20, H * 0.734, W + 45, 21, 2, "#935550");
        for (let j = 0; j < 22; j++) {
          const a = wrap(j * 93 - shift, W + 100) - 50;
          line(a, H * 0.734, a + 6, H * 0.76, ink, 3);
        }
      } else {
        for (let j = 0; j < 120; j++) {
          const a = wrap(random(j + 81) * (W + 80) - shift, W + 80) - 40,
            b = H * (0.75 + random(14 + j) * 0.063);
          line(a, b, a + 7 * sin(j + t), b - 5 - random(j) * 24, p[7], 2.2);
          if (j % 5 === 0) oval(a, b - 12, 3, 3, j % 2 ? gold : "#ffac85");
        }
      }
    }
    for (let j = 0; j < 28; j++) {
      const a = wrap(W * random(j * 7 + 31) - t * 14, W),
        b = H * (0.32 + random(2 + j) * 0.55) + sin(t + 2 * j) * 17;
      glow(a, b, 10, "#ffc36470");
      oval(a, b, 1.8, 1.8, "#ffe495");
    }
  }
  function courier(scene, t, u, step) {
    const rabbit = plan.character === "rabbit",
      fox = plan.character === "fox";
    if (window.wardrobe[plan.character]) return art.person(scene, t, u, step);
    const [fur, light] = window.animalColors[plan.character];
    const panda = plan.character === "panda",
      bear = panda || plan.character === "bear",
      tiger = plan.character === "tiger";
    const run = scene.action === "run",
      jump = ["leap", "float"].includes(scene.action);
    const reach = scene.action === "reach",
      wave = scene.action === "wave",
      rest = scene.action === "rest";
    const happy = scene.mood === "happy",
      sad = scene.mood === "worried",
      curious = scene.mood === "curious";
    const sway = sin(t * 4),
      wind = sin(t * 7);
    local(-29, -58, 1, 0.16 * sway + (jump ? 0.47 : 0), () => {
      if (fox) {
        path(
          "M8 3 Q-115 41 -137 -95 Q-111 -64 -76 -68 Q-26 -73 8 3Z",
          grad(-78, 96, light, fur),
          ink,
          4,
        );
        path(
          "M-133 -87Q-113 -64 -84 -66L-95 -52L-81 -51L-93 -43L-88 -26Q-121 -40 -133 -87Z",
          cream,
        );
      } else if (rabbit || bear) oval(-23, 1, 27, 26, cream, ink, 4);
      else {
        const d = "M-7 3 Q-93 16 -100 -51 Q-104 -93 -78 -80";
        path(d, null, ink, 29);
        path(d, null, fur, 21);
        oval(-80, -80, 11, 11, cream);
      }
    });
    for (const d of [-1, 1]) {
      local(
        d * 21,
        -49,
        1,
        d * (run ? 1.02 * step : jump ? 0.81 : 0.08),
        () => {
          box(-11, -7, 24, 47, 11, "#25344e", ink, 3);
          box(-16, 25, 41, 23, 10, "#893e31", ink, 4);
          box(-16, 22, 30, 8, 3, "#ce7349");
          line(-12, 44, 21, 44, ink, 5);
        },
      );
    }
    local(-34, -125, 1, 0.12 * wind, () => {
      path(
        `M0 -6Q-28 ${-15 + sway * 23} -65 -8T-129 ${-23 + 20 * wind}L-119 ${-4 + 20 * wind} L-137 ${6 + 20 * wind} Q-88 35 -65 18T0 22Z`,
        scarf,
        ink,
        4,
      );
      path(
        `M-6 0Q-27 ${-11 + sway * 23} -65 0T-120 ${-13 + 20 * wind}`,
        null,
        mint,
        4,
      );
    });
    function arm(x, r) {
      local(x, -110, 1, r, () => {
        box(-15, -6, 30, 59, 15, "#274f6c", ink, 4);
        oval(0, 53, 14, 16, fur, ink, 4);
        box(-16, 31, 32, 12, 5, "#46849a", ink, 3);
        line(-12, 36, 12, 36, gold, 3);
      });
    }
    arm(
      36,
      reach
        ? 1.87 + 0.3 * sway
        : wave
          ? 2.24 + 0.46 * wind
          : run
            ? 1.1 * step
            : jump
              ? 1.32
              : 0.49 + 0.15 * sway,
    );
    path(
      "M-35 -137Q-54 -68 -49 -44Q-3 -30 54 -47L36 -137Z",
      grad(-130, 92, "#407998", "#244269"),
      ink,
      5,
    );
    path("M-46 -57Q0 -45 50 -59", null, gold, 4);
    line(24, -130, -41, -58, ink, 17);
    line(24, -130, -41, -58, "#c4783c", 11);
    box(-69, -86, 66, 52, 10, "#91492d", ink, 4);
    box(-70, -87, 68, 29, 7, "#d78444", ink, 4);
    box(-44, -69, 14, 18, 3, gold, ink, 2);
    arm(-33, run ? -1.2 * step : jump ? -1.16 : -0.35 + 0.16 * sway);
    oval(0, -128, 62, 24, scarf, ink, 4);
    path("M-54 -130Q0 -106 54 -130", null, mint, 9);
    local(
      4,
      -211 + 3 * sway,
      1,
      (curious ? -0.11 : sad ? 0.09 : 0) +
        0.052 * sin(2.2 * t) +
        (reach ? -0.16 * sin(u * PI) : 0),
      () => {
        for (const d of [-1, 1]) {
          local(
            60 * d,
            -45,
            1,
            d * (0.14 + 0.05 * wind + (sad ? 0.17 : 0)),
            () => {
              if (bear || tiger) {
                oval(0, -22, 34, 36, panda ? ink : fur, ink, 4);
                oval(0, -22, 19, 21, "#d98074");
              } else if (rabbit) {
                oval(0, -40, 25, 71, light, ink, 4);
                oval(0, -42, 13, 51, "#f7a396");
              } else {
                path("M-38 0 Q-15 -68 12 -76Q28 -79 32 23Z", fur, ink, 5);
                path("M-20 -7L11 -58L21 0Z", "#934153");
                path("M-5 -56Q10 -81 15 -74L24 -45L10 -52Z", ink);
              }
            },
          );
        }
        path(
          "M-92 -7Q-87 -76 -21 -78L-30 -92Q-12 -91 7 -79L4 -92Q27 -86 39 -73Q84 -68 95 -8L106 10L94 10L104 27Q84 79 4 80Q-80 82 -104 28L-94 24L-108 13Z",
          grad(-61, 120, light, fur),
          ink,
          5,
        );
        path(
          "M-98 28Q-44 10 -7 41Q12 17 30 26Q59 9 99 24Q79 78 4 77Q-70 77 -98 28Z",
          cream,
        );
        if (!fox && !rabbit && !bear)
          for (let j = 0; j < 3; j++)
            path(`M${-17 + j * 22} -42l7 27 10 -26Z`, tiger ? ink : fur);
        path("M-90 -21Q0 -63 89 -27", null, ink, 14);
        for (const x of [-27, 48]) {
          local(x, -52, 0.96, x < 0 ? -0.16 : 0.15, () => {
            oval(0, 0, 36, 29, "#c88945", ink, 4);
            oval(0, 0, 28, 22, grad(-21, 45, "#24678a", "#6ddcd2"), ink, 4);
            path("M-20 -4Q-16 -17 5 -15", null, "#fff6d4", 5);
            oval(15, 9, 4, 3, cream);
          });
        }
        const blink = rest || wrap(t + 0.38, 2.76) < 0.135;
        for (const d of [-1, 1]) {
          const x = 17 + d * 41;
          if (panda) oval(x, 10, 25, 26, "#484256", null, 0, d * 0.39);
          if (tiger)
            for (let j = 0; j < 3; j++)
              line(82 * d, 6 + 10 * j, 63 * d, 13 + 9 * j, ink, 5);
          oval(x + d * 9, 32, 14, 6, "#ec705e9e");
          if (blink || (happy && u > 0.51))
            path(`M${x - 11} 14q11 ${rest ? 14 : -17} 22 0`, null, ink, 5);
          else {
            oval(x, 9, 12, 17, ink);
            oval(x + 2, 15, 7, 7, "#77413e");
            oval(x + 4, 1, 4.7, 5, "#fff");
            oval(x - 4, 12, 2, 2, cream);
          }
          line(
            x - 8,
            -15 - d * (sad ? 5 : -3),
            x + 9,
            -16 + d * (sad ? 5 : -3),
            ink,
            3.6,
          );
        }
        oval(21, 28, 10, 6, ink);
        oval(24, 26, 3, 1.6, cream);
        if (happy) {
          path("M9 39Q21 44 33 38Q23 65 9 39", ink, ink, 3);
          oval(21, 46, 6, 3, "#ff937f");
        } else if (sad || (curious && u < 0.31))
          oval(21, 44, 5, 5 + sin(t * 14) * 2, ink);
        else path("M10 39Q14 45 21 38Q26 44 32 38", null, ink, 3);
      },
    );
  }
  function magic(prop, x, y, s, t, u) {
    if (prop === "none") return;
    const flash = prop === "star" ? max(0, sin(u * tau * 3)) ** 4 : 0.57;
    glow(x, y, s * (97 + flash * 96), "#ffd371b3");
    for (let j = 0; j < 13; j++) {
      const a = t * 1.6 + j * 2.4,
        r = (68 + 28 * sin(t + j)) * s;
      star(
        x + r * cos(a),
        y + r * sin(a),
        s * (3 + 2 * sin(t * 4 + j)),
        cream,
        a,
      );
    }
    local(x, y, s * (1 + 0.07 * flash), 0.15 * sin(t * 3), () => {
      if (art.object(prop)) return;
      if (prop === "letter") {
        for (const d of [-1, 1])
          local(d * 46, 0, 1, d * 0.57 * sin(t * 12), () => {
            c.scale(d, 1);
            path(
              "M0 6 Q27 11 38 -16L29 -14Q39 -18 43 -30Q20 -20 0 -26Z",
              cream,
              ink,
              3,
            );
          });
        box(-53, -36, 106, 72, 7, cream, ink, 4);
        path("M-50 33L0 -8L50 33", null, "#da8255", 3);
        path("M-49 -32L0 5L49 -32", "#ffdfac", "#c86944", 3);
        oval(0, 4, 14, 14, "#e44a45", "#9e382e", 3);
        star(0, 4, 9, gold, 0, 5);
      } else if (prop === "star") {
        star(0, 0, 65, "#ee8131", 0, 5);
        star(0, -3, 59, "#ffe677", 0, 5);
        for (const d of [-1, 1]) oval(d * 15, -4, 4, 8, ink);
        path("M-6 9Q0 15 6 9", null, ink, 3);
      } else if (prop === "key") {
        local(0, 0, 1, 0.7, () => {
          path("M0 -13V53H19M0 34H12", null, ink, 20);
          path("M0 -13V53H19M0 34H12", null, gold, 13);
          oval(0, -33, 31, 31, ink);
          oval(0, -33, 27, 27, gold);
          oval(0, -33, 15, 15, ink);
          star(0, -33, 11, cream);
        });
      } else {
        oval(0, -43, 21, 25, null, ink, 6);
        box(-33, -35, 66, 82, 12, "#ffca50", ink, 5);
        box(-42, -43, 84, 15, 7, "#bc4e35", ink, 4);
        box(-40, 37, 80, 15, 7, "#bc4e35", ink, 4);
        glow(0, 0, 87, "#fff67ac9");
        path("M0 31Q-27 21 0 -22Q28 21 0 31Z", cream);
        star(0, 2, 15, "#fff");
      }
    });
  }
  const segmenter = new Intl.Segmenter(plan.lang || "th", {
    granularity: "word",
  });
  function words(text, y, size, limit, color, weight = 700) {
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = color;
    const pieces = Array.from(segmenter.segment(text), (a) => a.segment);
    let lines;
    do {
      c.font = weight + " " + size + "px Thai, sans-serif";
      lines = [""];
      for (const word of pieces) {
        if (c.measureText(lines.at(-1) + word).width > limit && lines.at(-1))
          lines.push("");
        lines[lines.length - 1] += word;
      }
      size -= 1;
    } while (lines.length > 2 && size > 17);
    c.shadowColor = "#12132baf";
    c.shadowBlur = 9;
    c.shadowOffsetY = 3;
    lines.forEach((a, i) =>
      c.fillText(
        a.trim(),
        W / 2,
        y + (i - (lines.length - 1) / 2) * size * 1.4,
        limit,
      ),
    );
    c.restore();
  }
  const ends = plan.scenes.map((s, i) => Math.round((s.end ?? (i + 1) * 4) * fps));
  window.draw = (frame) => {
    const t = frame / fps,
      k = ends.findIndex((end) => frame < end),
      begin = k === 0 ? 0 : ends[k - 1],
      u = (frame - begin) / (ends[k] - begin),
      scene = plan.scenes[k],
      p = colors[plan.world === "space" ? "night" : scene.light];
    if (plan.shop) {
      window.shopFrame(c, plan, t, k, u);
      if (window.brandLayer) c.drawImage(window.brandLayer, 0, 0);
      return canvas.toDataURL("image/jpeg", 0.935).split(",")[1];
    }
    landscape(scene, t, u, k, p);
    if (diorama) diorama(c, scene, t, u);
    else {
      const run = scene.action === "run",
        flying = scene.action === "float",
        leap = scene.action === "leap";
      const scale =
        (portrait ? 1.18 : 0.77) *
        { wide: 0.85, medium: 1.09, close: 1.37 }[scene.camera] *
        (1 + 0.05 * u);
      const step = sin(t * tau * 2),
        arc = leap ? 4 * u * (1 - u) : 0;
      const x =
        W * (scene.prop === "none" ? 0.48 : 0.385) +
        (run || leap ? W * (u - 0.5) * 0.25 : 0) +
        (flying ? sin(3 * t) * 23 : 0);
      const floor = H * 0.747;
      const y =
        floor -
        arc * H * 0.17 -
        (run ? abs(step) * 15 : flying ? H * 0.085 + 23 * sin(t * 3) : 0);
      if (!flying)
        oval(x, floor, 88 * scale * (1 - arc * 0.49), 10 * scale, "#11163080");
      local(
        x,
        y,
        scale,
        run ? 0.105 : leap ? 0.21 * (u - 0.5) : flying ? 0.09 * cos(t * 3) : 0,
        () => courier(scene, t, u, step),
      );
      const tap =
        scene.action === "reach" ? Math.exp(-((u - 0.38) ** 2) * 48) : 0;
      const px = min(
        W - 92,
        x +
          (portrait ? 236 : 310) * min(scale, 1.22) -
          (scene.prop === "letter" ? 150 : 92) * tap,
      );
      const py = y - (191 + 16 * sin(3 * t) + 2 * tap) * scale;
      magic(scene.prop, px, py, U * 1.05, t, u);
    }
    c.fillStyle = grad(H * 0.7, H * 0.3, "#0b122500", "#0b1225cc", "#080d20");
    c.fillRect(0, H * 0.7, W, H * 0.3);
    c.fillStyle = grad(0, H * 0.26, "#0d123677", "#0d123600");
    c.fillRect(0, 0, W, H * 0.26);
    if (k === 0) {
      c.save();
      c.globalAlpha = min(1, (1 - u) * 5);
      words(
        plan.name +
          (plan.lang === "th" ? "    •    ตอนที่ " : "    •    ") +
          String(plan.number).padStart(2, "0"),
        H * 0.081,
        portrait ? 27 : 22,
        W * 0.86,
        gold,
      );
      words(
        plan.title,
        H * 0.153,
        portrait ? 45 : 36,
        W * 0.91,
        "#fffbec",
        800,
      );
      c.restore();
    } else {
      words(
        plan.name + "    •    " + String(plan.number).padStart(2, "0"),
        H * 0.069,
        portrait ? 23 : 18,
        W * 0.8,
        cream,
        600,
      );
    }
    c.save();
    c.globalAlpha = min(1, (1 - u) * 14, 0.36 + u * 12);
    words(scene.line, H * 0.862, portrait ? 40 : 33, W * 0.89, "#fff9ed");
    c.restore();
    const span = portrait ? 34 : 44,
      total = span * plan.scenes.length;
    for (let i = 0; i < plan.scenes.length; i++) {
      let a = (W - total) / 2 + i * span;
      box(a, H * 0.95, span - 6, 4, 2, "#ffffff38");
      if (i <= k) box(a, H * 0.95, (span - 6) * (i < k ? 1 : u), 4, 2, gold);
    }
    const fade =
      max(0, 1 - min(u, 1 - u) * 29) *
      (k === plan.scenes.length - 1 && u > 0.5 ? 0.95 : 0.25);
    if (fade > 0) {
      c.globalAlpha = fade;
      c.fillStyle = "#15182b";
      c.fillRect(0, 0, W, H);
      c.globalAlpha = 1;
    }
    if (window.brandLayer) c.drawImage(window.brandLayer, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.935).split(",")[1];
  };
}

async function loadStage(page, plan, width, height) {
  await page.addScriptTag({ path: path.join(__dirname, "illustration.js") });
  if (plan.style === "3d") {
    const three = fs.readFileSync(require.resolve("three"), "utf8");
    await page.addScriptTag({
      content:
        "window.THREE={};(function(exports){" + three + "\n})(window.THREE)",
    });
    await page.addScriptTag({ path: path.join(__dirname, "diorama.js") });
    if (
      !(await page.evaluate(
        () => !!document.createElement("canvas").getContext("webgl2"),
      ))
    )
      throw Error(
        "เครื่องนี้เปิด WebGL 2 ไม่ได้ กรุณาตรวจ Chrome สำหรับงาน 3D",
      );
  }
  if (plan.shop)
    await page.addScriptTag({
      path: path.join(__dirname, "../web/shop-frame.js"),
    });
  await page.evaluate(stage, { plan, width, height, fps: frameRate(plan) });
}
module.exports = { loadStage };

async function main() {
  const plan = JSON.parse(fs.readFileSync("plan.json", "utf8")),
    portrait = plan.aspect === "9:16";
  const width = portrait ? 720 : 1280,
    height = portrait ? 1280 : 720;
  const FPS = frameRate(plan);
  const totalFrames = Math.round(plan.seconds * FPS);
  const coverFrame = Math.floor(plan.scenes[0].end * FPS * (plan.shop ? 0.75 : 0.25));
  score(plan);
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: plan.style === "3d" ? [] : ["--disable-gpu"],
  });
  let ff;
  try {
    const page = await browser.newPage({ offline: true });
    const font = fs
      .readFileSync(path.join(__dirname, "../web/fonts/thai.woff2"))
      .toString("base64");
    await page.evaluate(async (data) => {
      const face = new FontFace(
        "Thai",
        "url(data:font/woff2;base64," + data + ")",
        { weight: "100 900" },
      );
      document.fonts.add(await face.load());
    }, font);
    await loadStage(page, plan, width, height);
    if (fs.existsSync("watermark.png")) {
      await page.evaluate(async (raw) => {
        const img = new Image();
        img.src = "data:image/png;base64," + raw;
        await img.decode();
        window.brandLayer = img;
      }, fs.readFileSync("watermark.png").toString("base64"));
    }
    ff = spawn(
      "ffmpeg",
      [
        "-v",
        "error",
        "-y",
        "-f",
        "image2pipe",
        "-framerate",
        String(FPS),
        "-vcodec",
        "mjpeg",
        "-i",
        "pipe:0",
        "-f",
        "s16le",
        "-ar",
        "32000",
        "-ac",
        "2",
        "-i",
        "music.pcm",
        "-threads",
        "2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        "-shortest",
        "clip.mp4",
      ],
      { stdio: ["pipe", "ignore", "inherit"] },
    );
    const finished = once(ff, "close");
    ff.stdin.on("error", () => {});
    for (let i = 0; i < totalFrames; i++) {
      const jpeg = Buffer.from(
        await page.evaluate((i) => window.draw(i), i),
        "base64",
      );
      if (i === coverFrame)
        fs.writeFileSync("cover.jpg", jpeg);
      if (ff.stdin.destroyed) throw Error("FFmpeg stopped");
      if (!ff.stdin.write(jpeg)) await once(ff.stdin, "drain");
      if (i % 12 === 0) fs.writeFileSync("frames", String(i + 1));
    }
    ff.stdin.end();
    if ((await finished)[0] !== 0) throw Error("FFmpeg encoding failed");
  } finally {
    if (ff && ff.exitCode === null) ff.kill();
    await browser.close();
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
