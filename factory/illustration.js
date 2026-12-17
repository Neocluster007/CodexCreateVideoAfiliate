// Shared wardrobe for the two offline stages.
window.wardrobe = {
  girl: ["#ffbd89", "#462239", "#e74e67"],
  boy: ["#e79d68", "#302537", "#f19b31"],
  guide: ["#be764e", "#352432", "#208984"],
  farmer: ["#c58050", "#302432", "#345994"],
  teacher: ["#edad7b", "#412738", "#358481"],
  scientist: ["#ffcd98", "#533d47", "#eaf5f8"],
  grandma: ["#dd9a70", "#e8e3dd", "#954f94"],
  grandpa: ["#ca895c", "#dbdad6", "#527185"],
};
window.animalColors = {
  fox: ["#ed6a34", "#ffad53"],
  rabbit: ["#edd6c7", "#fff8e9"],
  cat: ["#8179ae", "#c6b7f5"],
  bear: ["#a4603b", "#e3985d"],
  tiger: ["#ec8833", "#ffc453"],
  panda: ["#e6e8e6", "#fffdfa"],
};

window.illustrate = ({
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
}) => {
  const { sin, cos, PI } = Math,
    who = plan.character,
    world = plan.world;
  function person(scene, t, u, step) {
    const [skin, hair, shirt] = window.wardrobe[who],
      kid = ["girl", "boy"].includes(who);
    const run = scene.action === "run",
      jump = ["leap", "float"].includes(scene.action);
    const sway = sin(t * 3),
      happy = scene.mood === "happy",
      sad = scene.mood === "worried";
    const pants = "#323650",
      stroke = "#362637";
    for (const d of [-1, 1])
      local(
        d * 19,
        -68,
        1,
        d * (run ? step * 0.82 : jump ? 0.58 : 0.06),
        () => {
          box(-14, -4, 29, 63, 12, pants, stroke, 3);
          box(-16, 45, 39, 19, 8, "#824934", stroke, 3);
          line(-13, 61, 20, 61, cream, 4);
        },
      );
    local(0, -60 + 2 * sway, 1, 0.028 * sway, () => {
      for (const d of [-1, 1]) {
        let angle = 0.34 + 0.06 * sin(t * 4);
        if (run) angle = -step * 0.95;
        if (jump) angle = 1.08;
        if (d === 1 && scene.action === "wave")
          angle = 1.96 + 0.31 * sin(8 * t);
        if (d === 1 && scene.action === "reach")
          angle = 0.4 + 1.35 * sin(PI * u);
        local(39 * d, -74, 1, -d * angle, () => {
          box(-13, -8, 26, 61, 13, shirt, stroke, 3);
          box(-13, 31, 26, 12, 4, cream, stroke, 2);
          oval(0, 54, 13, 15, skin, stroke, 3);
          oval(d * 10, 49, 5, 7, skin);
        });
      }
      path(
        "M-30 -96 Q-45 -92 -45 -65 L-48 2 Q0 10 48 2 L43 -74 Q39 -96 22 -96Z",
        shirt,
        stroke,
        4,
      );
      path("M-28 -94 L-15 -66 L0 -78 L15 -66 L28 -94Z", cream, stroke, 2);
      for (let j = 0; j < 3; j++)
        oval(0, -58 + j * 19, 3, 3, who === "scientist" ? ink : gold);
      if (who === "scientist" || who === "teacher") {
        box(12, -52, 25, 23, 4, cream, ink, 2);
        line(18, -56, 18, -43, "#e34442", 5);
      }
      if (who === "farmer") box(-47, -14, 94, 15, 3, "#d25439", ink, 2);
      local(
        0,
        -160 + (kid ? 9 : 0),
        kid ? 1.08 : 1,
        0.04 * sin(3 * t) + (scene.mood === "curious" ? -0.12 : 0),
        () => {
          if (["grandma", "teacher"].includes(who))
            oval(-45, -57, 34, 32, hair, stroke, 4);
          if (who === "girl")
            for (const d of [-1, 1]) {
              oval(75 * d, -9, 23, 42, hair, ink, 3, d * -0.23);
              oval(d * 65, -35, 12, 9, gold);
            }
          oval(0, -12, 80, 74, hair, stroke, 4);
          for (const d of [-1, 1]) oval(69 * d, 12, 13, 16, skin, stroke, 3);
          oval(0, 3, 70, 65, skin, stroke, 3);
          path(
            "M-71 2Q-87 -74 -9 -79Q70 -84 73 -7Q39 -12 21 -45Q4 -17 -35 -17L-21 -38Q-50 -12 -71 2Z",
            hair,
            stroke,
            3,
          );
          path("M-53 -41 Q-32 -66 -10 -63", null, "#ffffff50", 6);
          if (who === "farmer" || who === "guide") {
            path("M-105 -47L0 -110L105 -47Z", "#e9a647", ink, 4);
            oval(0, -47, 111, 10, "#ffda7c", ink, 3);
          }
          for (const d of [-1, 1]) {
            const x = 6 + d * 29;
            oval(x + 9 * d, 31, 12, 5, "#d3535377");
            if ((t + 0.45) % 2.6 < 0.12 || (happy && u > 0.75))
              path(`M${x - 8} 12q8 -9 16 0`, null, ink, 4);
            else {
              oval(x, 11, 8, 12, ink);
              oval(x + 2, 7, 3, 4, "white");
            }
            line(
              x - 9,
              -6 + (sad ? -d : d) * 3,
              x + 8,
              -7 + (sad ? d : -d) * 3,
              stroke,
              3,
            );
            if (["grandma", "teacher", "scientist", "grandpa"].includes(who)) {
              oval(x, 12, 21, 19, "#a3e7ff1f", ink, 3);
              line(-2, 11, 14, 11, ink, 3);
            }
          }
          if (who === "grandpa")
            for (const d of [-1, 1])
              oval(6 + d * 11, 33, 14, 6, hair, stroke, 1, 0.18 * d);
          if (happy)
            path("M-6 39Q6 46 18 39Q8 61 -6 39Z", "#94343b", stroke, 2);
          else if (sad) path("M-6 45Q6 36 17 45", null, stroke, 3);
          else if (sin(t * 11) > 0.12) oval(6, 43, 9, 4, "#8c3d40", stroke, 2);
          else path("M-6 39Q6 49 18 39", null, stroke, 3);
        },
      );
    });
  }
  function object(prop) {
    if (prop === "book") {
      for (const d of [-1, 1]) {
        c.save();
        c.scale(d, 1);
        path("M0 -31Q31 -51 59 -38V44Q31 35 0 47Z", "#c85844", ink, 4);
        path("M0 -34Q25 -51 53 -43V32Q24 26 0 42Z", cream, ink, 3);
        for (let j = 0; j < 4; j++)
          line(11, -21 + 13 * j, 42, -26 + 13 * j, "#c78c54", 3);
        c.restore();
      }
    } else if (prop === "globe") {
      oval(0, 0, 53, 53, "#4fb9d8", ink, 4);
      path(
        "M-38 -29L-13 -47L11 -32L0 -16L18 -4L-8 9L-17 42L-34 9L-18 -12Z",
        "#92d671",
      );
      oval(0, 0, 25, 52, null, cream, 2);
      line(-50, 0, 50, 0, cream, 2);
    } else if (prop === "leaf") {
      path("M-31 39Q-58 -32 44 -53Q53 42 -31 39Z", "#71c668", ink, 4);
      line(-46, 55, 30, -37, "#255852", 5);
      line(-14, 16, -17, -12, "#255852", 3);
      line(0, 0, 24, -1, "#255852", 3);
    } else return false;
    return true;
  }
  function background(scene, t, u) {
    if (["clouds", "woodland", "coast"].includes(world)) return false;
    const ground = H * 0.726,
      night = scene.light === "night",
      shift = u * W * 0.032;
    const rect = (x, y, w, h, color) => {
      c.fillStyle = color;
      c.fillRect(x, y, w, h);
    };
    const room = ["lab", "school", "museum"].includes(world);
    if (room) {
      rect(0, 0, W, ground, grad(0, ground, "#638399", "#ffe6be"));
      for (let i = 0; i < 11; i++)
        rect((i * W) / 10, 0, 3, ground, "#ffffff30");
      rect(0, ground - 74, W, 74, "#5c6d7e");
      const base = H * 0.55;
      if (world === "school") {
        box(
          W * 0.08,
          base - H * 0.31,
          W * 0.84,
          H * 0.32,
          8,
          "#22575c",
          "#9b6139",
          15,
        );
        for (let i = 0; i < 3; i++)
          line(
            W * 0.15,
            base - H * 0.22 + i * 32,
            W * (0.33 + random(i) * 0.15),
            base - H * 0.22 + i * 32,
            cream,
            4,
          );
        oval(W * 0.74, base - H * 0.17, 54 * U, 54 * U, null, cream, 3);
        path(`M${W * 0.6} ${base - 45}l55 -80l60 80Z`, null, gold, 4);
      } else
        for (let i = 0; i < 5; i++) {
          const x = W * (0.085 + i * 0.21) - shift;
          local(x, base, U, 0, () => {
            if (world === "museum") {
              box(-55, -238, 110, 260, 45, "#5b5263", "#c99254", 6);
              box(-50, -15, 100, 115, 4, "#efd8ba", ink, 3);
              path(
                "M-22 -145H22Q9 -103 32 -79Q46 -36 19 -20H-19Q-49 -49 -29 -79Q-10 -104 -22 -145Z",
                i % 2 ? "#df8056" : "#5bb2ac",
                ink,
                3,
              );
              line(-30, -73, 30, -73, gold, 8);
            } else {
              for (let j = 0; j < 2; j++)
                local(0, -j * 129, 1, 0, () => {
                  box(-78, 0, 156, 13, 3, "#855542");
                  path(
                    "M-16 -93H16V-66L50 -7H-50L-16 -66Z",
                    "#e6fcf9",
                    "#4d6d8f",
                    4,
                  );
                  path(
                    "M-24 -47H24L43 -12H-43Z",
                    ["#35b9b1", "#e28b42", "#ab6fcb"][(j + i) % 3],
                  );
                  oval(0, -51 - 13 * sin(t * 3 + i), 6, 6, "#fff");
                });
            }
          });
        }
    } else if (world === "space") {
      rect(0, 0, W, H, grad(0, H, "#110e38", "#452b84", "#cc719a"));
      for (let i = 0; i < 128; i++)
        star(
          random(i) * W,
          random(i + 18) * H,
          1 + random(i + 2) * 4,
          cream,
          t * 0.14,
        );
      local(W * 0.72, H * 0.32, U, -0.34, () => {
        oval(0, 0, 109, 109, grad(-110, 220, "#ffdf93", "#d66a67"));
        oval(0, 0, 174, 27, null, cream, 9);
      });
    } else if (world === "city") {
      for (let layer = 0; layer < 2; layer++)
        for (let j = -1; j < 15; j++) {
          const x = j * 112 - shift * (layer + 1),
            h = (0.13 + 0.34 * random(j + 27 * layer)) * H;
          rect(x, ground - h, 102, h, layer ? "#3c5979" : "#6689a3");
          for (let i = 0; i < h / 40 - 1; i++)
            for (let k = 0; k < 3; k++)
              rect(
                x + 12 + 29 * k,
                ground - h + 14 + i * 40,
                15,
                22,
                (i + j + k) % 3 ? "#a4d6da" : "#ffcf80",
              );
        }
    } else {
      for (let j = 0; j < 6; j++) {
        const x = W * (j * 0.23 - 0.08) - shift,
          y = H * (0.61 + random(j) * 0.055);
        local(x, y, U * (0.7 + 0.45 * random(j + 4)), 0, () => {
          if (world === "ruins") {
            for (let i = 0; i < 6; i++)
              box(
                -77 + i * 9,
                -i * 32,
                154 - i * 18,
                32,
                3,
                i % 2 ? "#ad5440" : "#ce7950",
                ink,
                2,
              );
            path(
              "M-33 -160Q-9 -194 0 -296Q10 -198 33 -160Z",
              "#d58d55",
              ink,
              3,
            );
            box(-18, -75, 36, 96, 16, "#522f34");
          } else if (world === "jungle") {
            path("M-24 90Q10 -51 -42 -380L18 -413Q65 -79 27 90Z", "#614334");
            for (let i = 0; i < 19; i++)
              oval(
                100 * sin(i * 3),
                -random(i + j) * 345,
                77,
                28,
                ["#16786a", "#51a363", "#8ab957"][i % 3],
                null,
                0,
                i * 0.7 + sin(t) * 0.07,
              );
          } else if (world === "village" || j === 1) {
            for (const d of [-1, 1]) box(d * 78, -47, 11, 88, 3, "#583433");
            box(-85, -126, 170, 93, 3, "#a96240", ink, 3);
            for (let i = 0; i < 4; i++)
              box(
                -73 + 40 * i,
                -107,
                24,
                49,
                1,
                i % 2 ? "#53313b" : gold,
                ink,
                3,
              );
            path(
              "M-126 -152Q-86 -112 0 -237Q91 -115 126 -152L100 -116H-100Z",
              "#b74337",
              ink,
              4,
            );
            path("M-117 -143Q-80 -112 0 -232Q80 -112 117 -143", null, gold, 6);
          }
        });
      }
      if (world === "farm" || world === "village") {
        for (let j = 0; j < 5; j++)
          rect(
            0,
            H * (0.62 + j * 0.023),
            W,
            H * 0.023,
            j % 2 ? "#b2af46" : "#e5c54d",
          );
        for (let j = 0; j < 105; j++) {
          const x = random(j) * W;
          line(
            x,
            ground,
            x + 8 * sin(t * 2 + j),
            ground - 38 * random(j + 26),
            "#ffe490",
            3,
          );
        }
      }
    }
    rect(
      0,
      ground,
      W,
      H - ground,
      grad(
        ground,
        H - ground,
        room ? "#cd996b" : world === "space" ? "#8c86ac" : "#659965",
        "#2a3448",
      ),
    );
    for (let i = 0; i < 25; i++)
      oval(W * random(i + 12), ground + 47 * random(i), 13, 2, "#ffffff3d");
    if (night || scene.light === "sunset")
      rect(0, 0, W, H, night ? "#1d235c64" : "#bc594426");
    return true;
  }
  return { person, object, background };
};
