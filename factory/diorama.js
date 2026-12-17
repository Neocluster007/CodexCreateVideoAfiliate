// Original geometry, animated offline. All model and material choices are local constants.
window.makeDiorama = (plan, W, H) => {
  const T = window.THREE,
    { sin, cos, PI } = Math;
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(W, H, false);
  const stage = new T.Scene(),
    camera = new T.PerspectiveCamera(44, W / H, 0.05, 70);
  stage.fog = new T.FogExp2(0xb7dfea, 0.044);
  const sky = new T.HemisphereLight(0xfff6ed, 0x949acb, 1.8),
    key = new T.DirectionalLight(0xffebce, 2.3),
    rim = new T.DirectionalLight(0xffe9af, 2.1);
  key.position.set(-4, 7, 5);
  rim.position.set(4, 3, -4);
  stage.add(sky, key, rim);
  const cache = new Map(),
    materials = new Map();
  function group(parent, x = 0, y = 0, z = 0) {
    let g = new T.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  }
  function mesh(g, shape, color, x, y, z, a, b, d) {
    if (!cache.has(shape))
      cache.set(
        shape,
        {
          ball: () => new T.SphereGeometry(1, 24, 16),
          box: () => new T.BoxGeometry(),
          cone: () => new T.ConeGeometry(1, 1, 20),
          roof: () => new T.ConeGeometry(1, 1, 4),
          tube: () => new T.CylinderGeometry(1, 1, 1, 24),
          ring: () => new T.TorusGeometry(1, 0.095, 8, 32),
          coneCoat: () => new T.CylinderGeometry(0.7, 1, 1, 24),
        }[shape](),
      );
    if (!materials.has(color))
      materials.set(
        color,
        new T.MeshStandardMaterial({ color, roughness: 0.74 }),
      );
    let m = new T.Mesh(cache.get(shape), materials.get(color));
    m.position.set(x, y, z);
    m.scale.set(a, b, d);
    g.add(m);
    return m;
  }
  const ball = (g, c, ...args) => mesh(g, "ball", c, ...args),
    box = (g, c, ...args) => mesh(g, "box", c, ...args),
    tube = (g, c, x, y, z, r, h) => mesh(g, "tube", c, x, y, z, r, h, r),
    cone = (g, c, x, y, z, r, h) => mesh(g, "cone", c, x, y, z, r, h, r),
    ring = (g, c, x, y, z, r) => mesh(g, "ring", c, x, y, z, r, r, r);
  const charcoal = "#231e33",
    milk = "#fff1d9",
    red = "#e55940",
    gold = "#ffb838",
    mint = "#43c9b2";
  const world = plan.world,
    who = plan.character,
    human = window.wardrobe[who],
    [skin, hair, coat] = human || [
      window.animalColors[who][0],
      charcoal,
      "#287e8c",
    ];
  const rabbit = who === "rabbit",
    panda = who === "panda",
    old = who === "grandpa" || who === "grandma";
  const actor = group(stage),
    body = group(actor, 0, 0.51, 0),
    head = group(body, 0, 1.17, 0);
  const legs = [],
    arms = [],
    eyes = [],
    brows = [];
  for (const d of [-1, 1]) {
    const leg = group(actor, d * 0.153, 0.56, 0);
    legs.push(leg);
    tube(leg, "#333650", 0, -0.21, 0, 0.115, 0.44);
    ball(leg, "#733933", 0, -0.435, 0.046, 0.151, 0.122, 0.209);
    ball(leg, "#482b36", 0, -0.5, 0.05, 0.152, 0.052, 0.21);
    const a = group(body, d * 0.305, 0.56, 0);
    arms.push(a);
    tube(a, coat, 0, -0.18, 0, 0.112, 0.39);
    ball(a, coat, 0, 0, 0, 0.111, 0.111, 0.111);
    tube(a, milk, 0, -0.35, 0, 0.115, 0.063);
    ball(a, skin, 0, -0.47, 0, 0.116, 0.135, 0.118);
  }
  mesh(body, "coneCoat", coat, 0, 0.315, 0, 0.365, 0.68, 0.276);
  tube(body, human ? milk : gold, 0, 0.659, 0, 0.253, 0.105);
  for (let i = 0; i < 3; i++)
    ball(
      body,
      who === "scientist" ? charcoal : gold,
      0,
      0.21 + 0.15 * i,
      0.257 - i * 0.017,
      0.025,
      0.025,
      0.024,
    );
  if (who === "farmer") tube(body, red, 0, 0.064, 0, 0.36, 0.093);
  if (!human || who === "guide") {
    ball(body, "#ee603b", 0, 0.64, 0, 0.39, 0.1, 0.321);
    box(body, "#ee603b", -0.18, 0.44, 0.25, 0.14, 0.33, 0.06).rotation.z = -0.3;
  }
  ball(head, skin, 0, 0, 0, 0.612, 0.553, 0.544);
  if (human) {
    ball(head, hair, 0, 0.144, -0.109, 0.64, 0.541, 0.557);
    for (let j = -2; j <= 2; j++)
      ball(
        head,
        hair,
        j * 0.193,
        0.382 - 0.036 * j * j,
        0.305 - 0.029 * j * j,
        0.221,
        0.174,
        0.201,
      ).rotation.z = j * 0.26 + 0.3;
    if (who === "grandma" || who === "teacher")
      ball(head, hair, -0.21, 0.566, -0.226, 0.273, 0.258, 0.28);
    if (who === "girl")
      for (const d of [-1, 1]) {
        ball(head, hair, d * 0.585, 0.05, -0.13, 0.218, 0.29, 0.235);
        ball(head, red, d * 0.542, 0.268, -0.04, 0.125, 0.096, 0.125);
      }
    if (who === "farmer" || who === "guide") {
      cone(head, "#e7a248", 0, 0.688, 0, 0.838, 0.557);
      tube(head, "#ffe184", 0, 0.409, 0, 0.836, 0.055);
      if (who === "guide") tube(head, "#884937", 0, 0.55, 0, 0.524, 0.11);
    }
    for (const d of [-1, 1])
      ball(head, skin, d * 0.586, -0.077, 0, 0.1, 0.134, 0.098);
    ball(head, skin, 0, -0.128, 0.535, 0.061, 0.053, 0.053);
    if (who === "grandpa")
      for (const d of [-1, 1])
        ball(
          head,
          hair,
          d * 0.091,
          -0.195,
          0.52,
          0.11,
          0.043,
          0.047,
        ).rotation.z = -0.25 * d;
  } else {
    for (const d of [-1, 1]) {
      const ear = panda ? charcoal : skin;
      if (["bear", "panda", "tiger"].includes(who)) {
        ball(head, ear, d * 0.444, 0.401, 0, 0.21, 0.219, 0.153);
        ball(head, "#cf846a", d * 0.458, 0.423, 0.105, 0.122, 0.132, 0.066);
      } else if (rabbit) {
        ball(
          head,
          skin,
          d * 0.269,
          0.577,
          -0.09,
          0.154,
          0.421,
          0.14,
        ).rotation.z = -0.19 * d;
        ball(
          head,
          "#ef9e9e",
          d * 0.286,
          0.62,
          0.014,
          0.083,
          0.312,
          0.053,
        ).rotation.z = -0.19 * d;
      } else {
        cone(head, skin, d * 0.4, 0.457, 0, 0.241, 0.547).rotation.z =
          -d * 0.29;
        cone(head, "#ac5154", d * 0.418, 0.467, 0.124, 0.12, 0.314).rotation.z =
          -d * 0.29;
      }
      if (panda)
        ball(
          head,
          charcoal,
          d * 0.255,
          -0.007,
          0.451,
          0.16,
          0.18,
          0.067,
        ).rotation.z = -d * 0.45;
      if (who === "tiger" || who === "cat")
        for (let j = 0; j < 3; j++)
          ball(
            head,
            charcoal,
            d * 0.49,
            -0.141 + j * 0.113,
            0.285,
            0.094,
            0.025,
            0.068,
          );
      ball(head, milk, 0.109 * d, -0.199, 0.434, 0.19, 0.157, 0.126);
    }
    ball(head, charcoal, 0, -0.135, 0.567, 0.084, 0.054, 0.043);
  }
  for (const d of [-1, 1]) {
    const eye = group(head, 0.227 * d, -0.042, 0.513);
    eyes.push(eye);
    ball(eye, charcoal, 0, 0, 0, 0.061, 0.086, 0.043);
    ball(eye, "#ffffff", 0.014, 0.034, 0.039, 0.02, 0.023, 0.012);
    brows.push(ball(head, hair, d * 0.235, 0.103, 0.496, 0.079, 0.016, 0.021));
    ball(
      head,
      "#f08678",
      0.36 * d,
      -0.156,
      0.411,
      0.081,
      0.036,
      0.019,
    ).rotation.y = d * 0.6;
    if (old || who === "teacher" || who === "scientist") {
      ring(head, "#40384c", d * 0.219, -0.042, 0.569, 0.169);
      box(head, charcoal, 0, -0.014, 0.573, 0.107, 0.026, 0.027);
    }
  }
  const mouth = ball(
    head,
    "#813139",
    0,
    -0.261,
    human ? 0.479 : 0.542,
    0.073,
    0.037,
    0.025,
  );
  const smile = new T.Mesh(
    new T.TorusGeometry(0.087, 0.013, 8, 18, 2.28),
    new T.MeshBasicMaterial({ color: 0x672232 }),
  );
  smile.rotation.z = PI + 0.43;
  smile.position.set(0, -0.209, human ? 0.488 : 0.56);
  head.add(smile);
  // A soft contact shadow follows the feet independently of the animated rig.
  const shade = ball(stage, "#48334d", 0, 0.003, 0, 0.61, 0.009, 0.395);
  shade.material = new T.MeshBasicMaterial({
    color: "#311e38",
    transparent: true,
    opacity: 0.25,
  });
  const env = group(stage),
    room = ["museum", "school", "lab"].includes(world);
  const ground = {
    farm: "#abbe49",
    city: "#7796ad",
    coast: "#c7985a",
    space: "#938ab3",
    ruins: "#c39a62",
    clouds: "#84c89c",
  };
  box(
    env,
    room ? "#c88e66" : ground[world] || "#60a570",
    0,
    -0.14,
    0,
    32,
    0.28,
    world === "clouds" || world === "coast" ? 3 : 26,
  );
  function tree(x, z, h, broad = false) {
    const a = group(env, x, 0, z);
    a.scale.setScalar(h);
    tube(a, "#885036", 0, 0.56, 0, 0.098, 1.12);
    for (let i = 0; i < 3; i++) {
      const color = ["#1c7970", "#2c9e70", "#75bd61"][i];
      if (broad)
        ball(
          a,
          color,
          0.33 * sin(4 * i),
          1.07 + 0.248 * i,
          0.19 * cos(i),
          0.63,
          0.57,
          0.54,
        );
      else cone(a, color, 0, 0.84 + i * 0.37, 0, 0.584 - i * 0.092, 1.14);
    }
  }
  function house(x, z, size) {
    const g = group(env, x, 0, z);
    g.scale.setScalar(size);
    for (const d of [-1, 1])
      tube(g, "#713f32", d * 0.73, 0.431, 0, 0.072, 0.862);
    box(g, "#ae5a37", 0, 1.042, 0, 1.72, 1, 0.97);
    for (const d of [-1, 1]) {
      box(g, "#612e30", d * 0.457, 1.07, 0.5, 0.377, 0.588, 0.053);
      box(g, "#ffd273", d * 0.457, 1.07, 0.544, 0.308, 0.475, 0.04);
      box(g, "#844333", d * 0.457, 1.07, 0.576, 0.035, 0.49, 0.033);
      box(g, "#be402f", d * 0.52, 1.89, 0, 1.426, 0.133, 1.414).rotation.z =
        -d * 0.67;
      box(g, "#f8b249", d * 0.52, 1.89, 0.71, 1.46, 0.08, 0.101).rotation.z =
        -d * 0.67;
    }
    mesh(g, "roof", "#93452e", 0, 1.872, 0, 1.28, 0.837, 0.72).rotation.y =
      PI / 4;
  }
  if (room) {
    box(env, world === "lab" ? "#96cacd" : "#dcc4a4", 0, 3, -4.3, 23, 7, 0.25);
    for (let j = -6; j <= 6; j++)
      box(env, "#c39574", j * 1.3, 2.8, -4.13, 0.072, 5.6, 0.11);
    if (world === "school") {
      box(env, "#774637", 0, 2.22, -3.85, 6.24, 2.91, 0.14);
      box(env, "#246565", 0, 2.22, -3.76, 6, 2.69, 0.08);
      for (let i = 0; i < 4; i++)
        box(
          env,
          milk,
          -1.36,
          2.87 - 0.344 * i,
          -3.69,
          1.7 - 0.21 * i,
          0.041,
          0.035,
        );
      ring(env, milk, 1.18, 2.27, -3.66, 0.68);
      ball(env, gold, 1.18, 2.27, -3.64, 0.263, 0.263, 0.263);
    }
    for (let j = -4; j <= 4; j++) {
      const x = j * 1.49;
      if (world === "museum") {
        box(env, "#f8dfbd", x, 0.63, -2.94, 1, 1.26, 1);
        tube(env, gold, x, 1.25, -2.94, 0.514, 0.088);
        const color = j % 2 ? "#329994" : "#ac4b35";
        ball(env, color, x, 1.811, -2.94, 0.39, 0.57, 0.39);
        tube(env, color, x, 2.354, -2.94, 0.167, 0.42);
        for (const h of [1.695, 1.851, 2.565])
          tube(env, gold, x, h, -2.94, h > 2.4 ? 0.208 : 0.398, 0.048);
      } else if (world === "lab") {
        for (let i = 0; i < 3; i++) {
          const y = 0.7 + i * 1.04;
          box(env, "#486783", x, y, -3.16, 1.5, 0.106, 0.82);
          for (const d of [-1, 1]) {
            const liquid = [mint, red, gold][(j + 7 + i + d) % 3];
            ball(
              env,
              liquid,
              x + d * 0.34,
              y + 0.29,
              -3.15,
              0.228,
              0.25,
              0.228,
            );
            tube(env, milk, x + d * 0.34, y + 0.572, -3.15, 0.088, 0.29);
            tube(env, liquid, x + d * 0.34, y + 0.733, -3.15, 0.111, 0.068);
          }
        }
      }
    }
  } else if (world === "space") {
    ball(env, "#ee9169", 1.6, 2.54, -4, 1.02, 1.02, 1.02);
    const orbit = ring(env, "#ffe295", 1.6, 2.54, -4, 1.65);
    orbit.rotation.set(1.21, -0.27, 0.1);
    for (let j = 0; j < 18; j++)
      ball(
        env,
        "#6d648b",
        sin(165 * j) * 5,
        0.02,
        -1.26 - j * 0.17,
        0.32,
        0.14,
        0.255,
      );
  } else if (world === "city") {
    for (let i = -9; i <= 9; i++) {
      let h = 2.74 + 1.52 * sin(7.72 * i + 0.49);
      box(env, i % 2 ? "#506696" : "#498a9f", i * 1.3, h / 2, -5, 1.186, h, 1);
      for (let j = 0; j < h - 0.32; j += 0.52)
        for (const d of [-1, 1])
          box(
            env,
            j < 1 ? gold : "#bce4f6",
            i * 1.3 + d * 0.264,
            j + 0.28,
            -4.483,
            0.31,
            0.24,
            0.04,
          );
    }
  } else if (world === "ruins") {
    for (let j = -3; j <= 3; j++) {
      const g = group(env, j * 2.9 + 1.55, 0, -4.19);
      g.scale.setScalar(j % 2 ? 0.94 : 1.145);
      for (let i = 0; i < 6; i++) {
        box(
          g,
          i % 2 ? "#bf7046" : "#a44b36",
          0,
          0.15 + 0.3 * i,
          0,
          2.25 - i * 0.243,
          0.306,
          2.25 - i * 0.243,
        );
        box(
          g,
          "#e69357",
          0,
          0.287 + 0.3 * i,
          0,
          2.28 - i * 0.243,
          0.047,
          2.28 - i * 0.243,
        );
      }
      ball(g, "#bc633b", 0, 1.87, 0, 0.539, 0.68, 0.539);
      cone(g, "#e69b55", 0, 2.792, 0, 0.329, 1.67);
      for (let i = 0; i < 4; i++)
        tube(g, gold, 0, 2.31 + i * 0.16, 0, 0.32 - 0.035 * i, 0.046);
    }
  } else if (world === "coast") {
    box(env, "#3199bd", 0, -0.28, -7, 33, 0.24, 14);
    tube(env, "#feecd7", 1.82, 1.36, -4, 0.389, 2.92);
    for (let i = 0; i < 3; i++)
      tube(env, red, 1.82, 0.58 + i * 0.89, -4, 0.397, 0.308);
    cone(env, red, 1.82, 3.22, -4, 0.63, 0.63);
    tube(env, gold, 1.82, 2.86, -4, 0.412, 0.274);
    for (let j = 0; j < 12; j++)
      box(env, "#ffe1a4", 0, 0.001, j * 0.26 - 1.48, 12, 0.015, 0.012);
  } else if (world === "clouds") {
    for (const d of [-1, 1]) {
      const x = 2 * d;
      ball(env, "#74aa83", x, 1.23, -4, 1.23, 0.36, 0.873);
      ball(env, milk, x, 0.933, -4, 1, 0.36, 0.786);
      const g = group(env, x, 1.39, -4);
      cone(g, "#198673", 0, 0.511, 0, 0.455, 1.066);
      cone(g, "#7dc172", 0.49, 0.238, 0, 0.32, 0.753);
    }
  } else {
    const farm = world === "farm",
      village = world === "village";
    if (farm || village)
      for (let i = -2; i <= 2; i++)
        house(i * 3.1 + 1.54, -4.8, farm ? 0.73 : 1.15);
    if (farm)
      for (let i = 0; i < 8; i++)
        box(
          env,
          i % 2 ? "#dac653" : "#9da73b",
          0,
          0.051 + i * 0.043,
          -1.12 - 0.41 * i,
          22,
          0.14,
          0.414,
        );
    for (let j = 0; j < 16; j++)
      tree(
        (j % 2 ? 1 : -1) * (0.99 + (j % 8) * 0.639),
        -2.18 - j * 0.328,
        farm || village ? 0.7 : 1.45 + 0.47 * sin(j),
        world !== "woodland",
      );
  }
  if (!room && world !== "space") {
    for (let j = 0; j < 11; j++)
      ball(env, "#4a9592", j * 3 - 15, -0.5, -12, 3.1, 2.62 + sin(j * 4), 2.26);
    for (let j = 0; j < 37; j++) {
      const x = sin(43 * j) * 4.9;
      if (Math.abs(x) < 0.72) continue;
      ball(
        env,
        world === "coast" ? "#be8551" : j % 4 ? "#78bb5f" : "#ffda72",
        x,
        0.015,
        0.84 * cos(j * 4),
        0.11,
        0.077,
        0.098,
      );
    }
  }
  const props = {};
  for (const type of new Set(plan.scenes.map((s) => s.prop))) {
    if (type === "none") continue;
    const g = (props[type] = group(stage));
    if (type === "globe") {
      ball(g, "#408ed6", 0, 0, 0, 0.281, 0.281, 0.281);
      for (let j = 0; j < 7; j++)
        ball(
          g,
          "#7ec776",
          0.21 * sin(j * 4),
          0.13 * sin(j),
          0.21 * cos(j * 4),
          0.095,
          0.126,
          0.085,
        );
      ring(g, gold, 0, 0, 0, 0.321);
    } else if (type === "book") {
      for (const d of [-1, 1]) {
        box(g, red, d * 0.145, 0, 0, 0.309, 0.413, 0.073).rotation.y =
          -d * 0.34;
        box(g, milk, d * 0.14, 0, 0.043, 0.271, 0.365, 0.056).rotation.y =
          -d * 0.34;
        for (let j = 0; j < 3; j++)
          box(
            g,
            "#986843",
            d * 0.14,
            0.083 - j * 0.065,
            0.079,
            0.19,
            0.013,
            0.009,
          ).rotation.y = -d * 0.34;
      }
    } else if (type === "leaf") {
      ball(g, "#76cb58", 0, 0, 0, 0.168, 0.373, 0.075);
      box(g, "#245e41", 0, -0.065, 0.071, 0.028, 0.594, 0.022);
      g.rotation.z = -0.61;
    } else if (type === "key") {
      ring(g, gold, 0, 0.12, 0, 0.134);
      box(g, gold, 0, -0.177, 0, 0.053, 0.345, 0.055);
      box(g, gold, 0.062, -0.285, 0, 0.139, 0.049, 0.051);
      g.rotation.z = -0.5;
    } else if (type === "letter") {
      box(g, milk, 0, 0, 0, 0.561, 0.398, 0.073);
      for (const d of [-1, 1])
        box(g, gold, 0.126 * d, 0.1, 0.04, 0.337, 0.021, 0.018).rotation.z =
          d * 0.61;
      ball(g, red, 0, 0, 0.05, 0.073, 0.073, 0.028);
    } else if (type === "star") {
      for (let j = 0; j < 5; j++) {
        const a = (j * 2 * PI) / 5;
        cone(
          g,
          gold,
          0.184 * sin(a),
          0.184 * cos(a),
          0,
          0.155,
          0.348,
        ).rotation.z = -a;
      }
      ball(g, gold, 0, 0, 0, 0.19, 0.19, 0.157);
    } else if (type === "lantern") {
      tube(g, gold, 0, 0, 0, 0.188, 0.4);
      ring(g, red, 0, 0.245, 0, 0.108);
      for (const d of [-1, 1]) tube(g, red, 0, d * 0.194, 0, 0.213, 0.065);
    }
  }
  return (c, shot, t, u) => {
    const run = shot.action === "run",
      jump = shot.action === "leap",
      fly = shot.action === "float";
    const walk = sin(PI * 4 * t),
      sway = sin(3 * t),
      leap = jump ? 4 * u * (1 - u) : 0;
    const x =
      (shot.prop === "none" ? 0 : -0.34) +
      (run || jump ? (u - 0.5) * (W < H ? 0.53 : 0.88) : 0);
    actor.position.set(
      x,
      leap * 0.73 +
        (fly ? 0.36 + 0.13 * sway : run ? 0.088 * Math.abs(walk) : 0),
      0,
    );
    actor.rotation.y =
      0.18 +
      0.1 * sin(t * 1.6) +
      (shot.action === "look" ? 0.46 * sin(PI * 2 * u) : 0);
    body.position.y = 0.514 + 0.018 * sway;
    body.rotation.x = run ? 0.14 : 0;
    head.rotation.z = 0.043 * sway + (shot.mood === "curious" ? 0.118 : 0);
    head.rotation.y = 0.092 * sin(2 * t);
    smile.visible = shot.mood === "happy";
    mouth.visible = !smile.visible;
    mouth.scale.y =
      shot.mood === "happy"
        ? 0.048 + 0.017 * sin(16 * t)
        : 0.022 + 0.011 * sin(16 * t);
    shade.position.x = x;
    shade.scale.x = 0.565 - 0.2 * leap;
    for (let i = 0; i < 2; i++) {
      const d = i * 2 - 1;
      legs[i].rotation.x = d * (run ? 0.87 * walk : jump ? 0.54 : 0);
      arms[i].rotation.x = run ? -d * 0.77 * walk : 0;
      arms[i].rotation.z = d * (fly || jump ? 1.24 : 0.24 + 0.07 * sway);
      eyes[i].scale.y = t % 2.81 < 0.12 ? 0.1 : 1;
      brows[i].rotation.z = d * (shot.mood === "worried" ? -0.29 : -0.055);
    }
    if (shot.action === "wave") arms[1].rotation.z = 2.14 + 0.38 * sin(t * 7);
    if (shot.action === "reach") arms[1].rotation.z = 0.31 + 1.26 * sin(PI * u);
    for (const [key, prop] of Object.entries(props)) {
      prop.visible = key === shot.prop;
      prop.position.set(
        Math.min(x + 1.17, W < H ? 0.82 : 2),
        1.26 + 0.074 * sin(t * 3),
        0.235,
      );
      prop.rotation.y = 0.44 * sin(2 * t);
    }
    const day = shot.light === "day",
      night = shot.light === "night";
    key.color.set(night ? "#cbdafa" : day ? "#fff4d9" : "#ffbd87");
    sky.intensity = night ? 1.08 : 1.87;
    key.intensity = night ? 1.44 : 2.37;
    const dist =
      { wide: 8.26, medium: 6.54, close: 5.49 }[shot.camera] -
      0.24 * u +
      (jump ? 0.78 : 0) +
      (rabbit ? 0.34 : 0);
    const angle = 0.102 * sin(t * 0.65);
    camera.position.set(
      dist * sin(angle),
      1.85 + 0.05 * sway,
      dist * cos(angle),
    );
    camera.lookAt(0, 1.3 + 0.16 * leap, 0);
    renderer.render(stage, camera);
    c.drawImage(renderer.domElement, 0, 0);
  };
};
