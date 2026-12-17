function seriesLabels(groups) {
  return Object.assign({}, ...Object.values(groups));
}

function seriesStoryFields(project, catalog) {
  const choices = (groups, selected) =>
    Object.entries(groups)
      .map(
        ([group, items]) =>
          `<optgroup label="${esc(group)}">${Object.entries(items)
            .map(
              ([key, label]) =>
                `<option value="${esc(key)}" ${selected === key ? "selected" : ""}>${esc(label)}</option>`,
            )
            .join("")}</optgroup>`,
      )
      .join("");
  const style = project.style || "2d";
  return `<div class="series-fields">
    <label>แนวเรื่อง<select name="genre">${choices(catalog.genres, project.genre || "auto")}</select></label>
    <label>กลุ่มผู้ชม<input name="audience" maxlength="50" placeholder="เช่น วัยทำงาน" value="${esc(project.audience)}"></label>
  </div>
  <fieldset class="series-style"><legend>รูปแบบภาพ</legend>
    <label><input type="radio" name="style" value="2d" ${style === "2d" ? "checked" : ""}><span class="series-sample" aria-hidden="true"></span><span><b>2D</b> ภาพวาด</span></label>
    <label><input type="radio" name="style" value="3d" ${style === "3d" ? "checked" : ""}><span class="series-sample" aria-hidden="true"></span><span><b>3D</b> สามมิติ</span></label>
  </fieldset>
  <p class="series-genre-note" id="series-genre-note" hidden></p>
  <details class="series-story" ${project.hero ? "" : "open"}>
    <summary>ตัวเอก ฉาก และโครงเรื่อง${project.hero ? `<small>${esc(project.hero)} · ${esc(seriesLabels(catalog.worlds)[project.world || "clouds"])}</small>` : ""}</summary>
    <div class="series-fields">
      <label>ตัวเอก<select name="character" required><option value="">เลือกตัวเอก</option>${choices(catalog.characters, project.character)}</select></label>
      <label>ชื่อตัวเอก<input name="hero" maxlength="32" required placeholder="เช่น มะลิ" value="${esc(project.hero)}"></label>
    </div>
    <label>ฉากหลัก<select name="world" required><option value="">เลือกฉาก</option>${choices(catalog.worlds, project.world || (project.hero ? "clouds" : ""))}</select></label>
    <label>โครงเรื่องหรือหัวข้อหลัก<textarea name="premise" maxlength="2000" required placeholder="เช่น คุณยายเล่าที่มาของการทำนาให้หลานฟัง">${esc(project.premise)}</textarea></label>
    <small>จำตัวเลือกไว้ใช้ตอนถัดไป แก้ไขได้โดยไม่เปลี่ยนบทเก่า</small>
  </details>`;
}

function previewSeriesCharacter(form) {
  const cast = Object.keys(seriesLabels(S.series.catalog.characters));
  const index = cast.indexOf(form.elements.character.value || "teacher");
  for (const preview of form.querySelectorAll(".series-sample")) {
    preview.style.backgroundPositionX = (index * 100) / (cast.length - 1) + "%";
  }
}

function updateSeriesGenre(form) {
  const genre = form.elements.genre.value;
  const note = $("series-genre-note");
  const factual = Object.hasOwn(
    S.series.catalog.genres["ความรู้และสารคดี"],
    genre,
  );
  note.textContent = factual
    ? "ใส่ข้อมูลอ้างอิงในโครงเรื่องได้ ควรตรวจข้อเท็จจริงในบทก่อนเผยแพร่"
    : genre === "custom"
      ? "ระบุแนวที่ต้องการในโครงเรื่องหรือคำกำกับ"
      : "";
  note.hidden = !note.textContent;
  form.elements.premise.placeholder =
    {
      facts: "เช่น รู้หรือไม่ ทำไมท้องฟ้าถึงเป็นสีฟ้า",
      history: "ระบุยุค สถานที่ เหตุการณ์ และข้อมูลอ้างอิง",
      documentary: "ระบุเรื่องที่อยากสำรวจ สิ่งที่พบ และหลักฐาน",
      folk: "เช่น คุณยายเล่านิทานพื้นบ้านเรื่องเมล็ดข้าววิเศษ",
      moral: "เช่น เด็กเก็บเงินได้ ต้องตัดสินใจว่าจะทำอย่างไร",
    }[genre] ||
    (factual
      ? "หัวข้อ คำถาม และข้อมูลสำคัญที่ต้องการอธิบาย"
      : "ตัวเอกอยากทำอะไร เรื่องเกิดขึ้นอย่างไร");
}

function defaultVoice(board) {
  return board.tts?.default || "edge:male";
}
function edgeLabels(lang) {
  const pair = S.series.tts?.voices?.[lang] || [];
  return Object.fromEntries(
    ["male", "female"].map((gender, i) => {
      const name =
        lang === "th"
          ? ["นิวัฒน์", "เปรมวดี"][i]
          : (pair[i] || "").split("-").pop().replace("Neural", "");
      return [
        "edge:" + gender,
        "Edge TTS · " + (i ? "หญิง" : "ชาย") + (name ? " · " + name : ""),
      ];
    }),
  );
}
function edgeOptions(lang, selected) {
  return Object.entries(edgeLabels(lang))
    .map(
      ([key, label]) =>
        `<option value="${key}" ${selected === key ? "selected" : ""}>${esc(label)}</option>`,
    )
    .join("");
}
function speechButton(board) {
  return button(
    "series:tts",
    "เสียงพากย์ฟรี · " +
      (defaultVoice(board) === "edge:female" ? "หญิง" : "ชาย"),
    "soft small",
    "settings",
  );
}
function speechSettings(board) {
  dialog(
    "เสียงพากย์ฟรี · Edge TTS",
    `<form id="series-tts">
  <div class="series-hint">ใช้ได้ทุกโหมดโดยไม่ต้องใส่ API Key ระบบส่งเฉพาะข้อความพากย์ไปให้ Microsoft ผ่านอินเทอร์เน็ต</div>
  <label>ภาษาสำหรับทดลองฟัง<select name="lang">${Object.entries(
    board.tts?.languages || board.languages || { th: "ไทย" },
  )
    .map(([code, name]) => `<option value="${esc(code)}">${esc(name)}</option>`)
    .join("")}</select></label>
  <label>เสียงหลักทุกภาษา<select name="voice">${edgeOptions("th", defaultVoice(board))}</select></label>
  <div class="actions"><button type="button" class="soft" data-do="series:tts-preview">ทดลองฟัง</button><small id="tts-result" role="status"></small></div>
  <p>เลือกชายหรือหญิงเป็นค่าเริ่มต้นสำหรับงานใหม่ เปลี่ยนเสียงแต่ละภาษาได้ตอนสร้างคลิป</p>
  <button class="primary">บันทึกเสียงหลัก</button></form>`,
  );
  const form = $("series-tts");
  form.elements.lang.onchange = () => {
    form.elements.voice.innerHTML = edgeOptions(
      form.elements.lang.value,
      form.elements.voice.value,
    );
  };
  form.onchange = () => {
    $("tts-result").textContent = "";
  };
}
async function speechPreview() {
  const form = $("series-tts"),
    msg = $("tts-result");
  const context = new AudioContext();
  const stop = () => {
    if (context.state !== "closed") context.close();
  };
  $("dialog").addEventListener("close", stop, { once: true });
  try {
    await context.resume();
    msg.textContent = "กำลังสร้างเสียงตัวอย่าง…";
    const sample = await api("series-tts/preview", {
      lang: form.elements.lang.value,
      voice: form.elements.voice.value,
    });
    if (!form.isConnected || !$("dialog").open || context.state === "closed")
      return;
    const bytes = Uint8Array.from(atob(sample.wav), (ch) => ch.charCodeAt(0));
    const audio = context.createBufferSource();
    audio.buffer = await context.decodeAudioData(bytes.buffer);
    audio.connect(context.destination);
    const label = "เสียง " + sample.name;
    msg.textContent = "กำลังเล่น" + label;
    await new Promise((done) => {
      audio.onended = done;
      context.onstatechange = () => {
        if (context.state === "closed") done();
      };
      audio.start();
    });
    msg.textContent = "ทดสอบสำเร็จ · " + label;
  } catch (e) {
    msg.textContent = "";
    if (form.isConnected && $("dialog").open) throw e;
  } finally {
    $("dialog").removeEventListener("close", stop);
    stop();
  }
}

function speechNote(form, choices, draft) {
  const count = choices.filter((el) =>
    form.elements["voice-" + el.value].value.startsWith("edge:"),
  ).length;
  $("tts-estimate").hidden = !count;
  $("tts-estimate").textContent =
    "Edge TTS · " +
    count +
    " ภาษา · ตัดภาพและซับตามเสียงจริง ความยาวอาจต่างจากเป้าหมาย · " +
    (draft
      ? "พากย์เมื่อกดสร้างคลิป"
      : "ส่งเฉพาะข้อความพากย์ให้ Microsoft ผ่านอินเทอร์เน็ต");
}

function topicDialog(board) {
  const projects = board.projects.filter(
    (p) => p.aspect === "9:16" && (!board.id || p.id === board.id),
  );
  if (!projects.length)
    return dialog(
      "สร้างจากหัวข้อ",
      `<p>เลือกโปรเจกต์แนวตั้ง 9:16 สำหรับคลิป 60 วินาที</p>${button("series:new", "สร้างโปรเจกต์แนวตั้ง", "primary")}`,
    );
  dialog(
    "สร้างจากหัวข้อ",
    `<form id="series-topic">
    <label>หัวข้อวิดีโอ<textarea name="topic" maxlength="300" rows="3" required autofocus placeholder="เช่น ทำไมกรุงศรีอยุธยาถึงเป็นเมืองท่าที่สำคัญของโลก"></textarea></label>
    ${board.id ? `<input type="hidden" name="sid" value="${esc(board.id)}">` : `<label>บันทึกในโปรเจกต์<select name="sid">${projects.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></label>`}
    <label>เสียงพากย์ภาษาไทย<select name="speaker">${edgeOptions("th", defaultVoice(board))}</select></label>
    <div class="series-hint">60 วินาที · แนวตั้ง 1080 × 1920 · 30 fps<br>Codex ค้นข้อมูล เขียนบท และสร้างภาพ 13 ฉาก ระบบส่งบทพากย์ให้ Edge TTS แล้วจัดซับ เพลง และเอฟเฟกต์ตามเสียงจริง</div>
    <details class="series-story"><summary>ใช้ภาพที่มีสิทธิ์แทนการสร้างภาพ</summary>
    <label class="series-check"><input type="checkbox" name="library"><span>ใช้ภาพในเครื่องหลัก 13 ภาพ</span></label>
    <small id="topic-library" class="long"></small></details>
    ${useBrand(board)}
    <small>ใช้โควตา Codex สำหรับค้นข้อมูลและสร้างภาพ เมื่อเสร็จจะเก็บเป็นตอนในโปรเจกต์ ยังไม่เผยแพร่</small>
    <button class="primary">สร้างวิดีโอ 60 วินาที</button></form>`,
  );
  const form = $("series-topic");
  const hint = () => {
    $("topic-library").textContent =
      "วางไฟล์แนวตั้ง 001.jpg ถึง 013.jpg เรียงตามฉากในโฟลเดอร์ข้อมูล " +
      form.elements.sid.value +
      "/illustrations/ ก่อนเริ่มงาน";
  };
  form.elements.sid.onchange = hint;
  hint();
}

function seriesIndex(board) {
  const groups = section === "groups",
    templates = section === "templates";
  const title = heading(
    "สร้างวิดีโอ AI",
    groups
      ? "กำหนดช่องปลายทางสำหรับแต่ละภาษา"
      : templates
        ? "เลือกสไตล์แล้วปรับข้อมูลของคุณก่อนสร้างคลิป"
        : "เลือกโปรเจกต์เพื่อวางเรื่องและจัดการตอนของซีรีส์",
    groups
      ? button("series:group", "＋ สร้างกลุ่ม", "primary")
      : templates
        ? speechButton(board) + brandButton(board)
        : speechButton(board) +
          brandButton(board) +
          button("series:new", "＋ สร้างโปรเจกต์") +
          button("series:topic", "สร้างจากหัวข้อ", "primary", "series"),
  );
  const nav = tabs(
    [
      ["series", "โปรเจกต์", board.projects.length],
      ["series::templates", "แม่แบบ"],
      [
        "series::groups",
        "กลุ่มช่อง",
        board.group_count ?? board.groups?.length ?? 0,
      ],
    ],
    groups ? "series::groups" : templates ? "series::templates" : "series",
    "สร้างวิดีโอ AI",
    "series-tabs",
  );
  if (groups) return title + nav + groupList(board);
  if (templates) return title + nav + moralGallery() + shopGallery();
  if (!board.projects.length)
    return (
      title +
      nav +
      empty(
        "series",
        "เริ่มซีรีส์เรื่องแรก",
        "ตั้งชื่อซีรีส์และเลือกขนาดวิดีโอเพื่อเริ่มโปรเจกต์",
      )
    );
  return (
    title +
    nav +
    `<div class="series-projects">${board.projects
      .map((project) => {
        const cover = project.cover,
          poster = cover
            ? `<img loading="lazy" alt="" src="/series/${esc(project.id)}/${cover.number}/cover.jpg?lang=${esc(cover.lang)}">`
            : icon("series", 36);
        return `<a class="panel series-project" href="#series:${esc(project.id)}"><div class="project-poster ${project.aspect === "16:9" ? "landscape" : ""}">${poster}</div>
    <div class="series-overview"><div>${n(project.count)} ตอน · ${esc(project.aspect)} ${project.drafts ? badge(n(project.drafts) + " ฉบับร่าง", "purple") : ""}</div>
    <h2>${esc(project.name)}</h2>${project.premise ? `<p>${esc(project.premise)}</p>` : ""}
    <span>เปิดโปรเจกต์　→</span></div></a>`;
      })
      .join("")}</div>`
  );
}

function seriesView(board) {
  if (!pid || section === "groups") return seriesIndex(board);
  const project = board.projects.find((p) => p.id === pid);
  const back = '<a class="series-back" href="#series">← โปรเจกต์ทั้งหมด</a>';
  if (!project)
    return (
      back +
      empty("projects", "ไม่พบโปรเจกต์นี้", "กลับไปเลือกโปรเจกต์อีกครั้ง")
    );
  const { episodes, story, catalog } = board;
  const seriesCharacters = seriesLabels(catalog.characters);
  const seriesWorlds = seriesLabels(catalog.worlds);
  const writing = story && !["COMPLETED", "CANCELLED"].includes(story.state);
  const next = project.count + 1;
  const intro = `<div class="series-intro"><div class="series-sky" aria-hidden="true"><svg viewBox="0 0 280 200" fill="none"><path d="M0 155Q60 102 107 145T279 55" stroke="#fee7ad" stroke-dasharray="4 7" stroke-width="2"/><g transform="translate(95,65) rotate(-15)"><path d="M5 37Q-34 45 -51 3Q-24 16 8 11M113 37Q149 45 169 3Q136 16 111 11" fill="#e4dfff"/><rect width="118" height="78" rx="7" fill="#fff2d2"/><path d="M3 75L58 28L115 75" stroke="#f7b672" stroke-width="3"/><path d="M0 5L59 50L117 5" fill="#ffda9e" stroke="#f7b672" stroke-width="3"/><circle cx="59" cy="49" r="16" fill="#ed6151"/><path d="M59 37l3 9 9 3-9 3-3 9-3-9-9-3 9-3z" fill="#ffedb9"/></g><path d="M68 26l4 12 12 4-12 4-4 12-4-12-12-4 12-4zM215 146l3 9 9 3-9 3-3 9-3-9-9-3 9-3zM153 5l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill="#ffd380"/></svg></div>
 <div class="series-info"><div class="series-meta">ASTRA 6.3　·　${esc(project.aspect)}${project.hero ? `　·　${esc((project.style || "2d").toUpperCase())}　·　${esc(seriesLabels(catalog.genres)[project.genre || "auto"])}　·　${seriesWorlds[project.world || "clouds"]}　·　${seriesCharacters[project.character]} “${esc(project.hero)}”` : ""}</div>
 <h2>${esc(project.name)}</h2>${project.premise ? `<p>${esc(project.premise)}</p>` : ""}
 ${writing ? "" : `<div class="actions">${project.aspect === "9:16" ? button("series:moral", "ละครคุณธรรม 30 วิ", "soft") + button("series:shop", "แม่แบบธุรกิจ 2D") + button("series:topic", "สร้างจากหัวข้อ", "series-quick", "series") : ""}${button("series:script", "คิดสคริปต์ตอนที่ " + next, "", "jobs")}${button("series:next", "สร้างวิดีโอทันที", "series-quick", "series")}</div>`}</div></div>`;
  const status = writing
    ? `<div class="panel series-status"><div><b>${story.moral_frames ? "สร้างภาพละคร · ตอนที่ " + story.moral_frames : story.moral ? "เขียนบทละครคุณธรรม" : story.topic ? esc(story.topic) : story.state === "RUNNING" ? "Astra กำลังเขียนบท" : "บทแอนิเมชัน"} · ${story.count} ตอน</b> ${state(story.state)}${progressBar(story.progress)}<small class="bad long">${esc(story.error)}</small></div><div class="actions">${story.state === "FAILED" ? button("retry:" + story.id, "ลองใหม่", "soft small") : ""}${button("cancel:" + story.id, "ยกเลิก", "small")}</div></div>`
    : "";
  const warning = board.ready
    ? ""
    : '<p class="bad">ยังไม่พบ Astra 6.3 ที่พร้อมใช้งาน <a href="#control">ตรวจ Codex CLI</a></p>';
  const grouped = new Map();
  for (const ep of episodes) {
    if (!grouped.has(ep.number)) grouped.set(ep.number, []);
    grouped.get(ep.number).push(ep);
  }
  const list = [...grouped]
    .map(([number, versions]) => {
      const main = versions.find((e) => e.lang === "th") || versions[0];
      const preview = versions.find((e) => e.state === "COMPLETED");
      const thumb = preview
        ? `<button class="episode-art" data-do="series:play:${number}-${preview.lang}" aria-label="เล่นตอนที่ ${number} · ${esc(board.languages[preview.lang])}"><img loading="lazy" src="${seriesFile(preview, "cover.jpg")}" alt=""><span>${icon("play", 18)}</span></button>`
        : `<div class="episode-art script-art">${icon("jobs", 28)}<b>ตอนที่ ${number}</b></div>`;
      const rows = versions
        .map((ep) => {
          const lang = ep.lang || "th",
            key = number + "-" + lang,
            done = ep.state === "COMPLETED",
            draft = ep.state === "DRAFT";
          const posts = (board.posts || [])
            .filter((p) => p.job === ep.id)
            .map(
              (p) =>
                `<a href="#schedule">${esc(p.name)} · ${esc(uploadStates[p.state] || p.state)}</a>`,
            )
            .join("");
          const missing = ep.scene_count - ep.cached_scenes;
          const reuse = ep.cached_scenes
            ? `<small class="long">มีเสียงแล้ว ${ep.cached_scenes}/${ep.scene_count} ฉาก · ${missing ? `ลองใหม่จะพากย์เฉพาะอีก ${missing} ฉาก` : "ลองใหม่ใช้เสียงเดิม"}</small>`
            : "";
          const controls = done
            ? `${button("series:play:" + key, "ดูคลิป", "soft small", "play")}<a download="EP-${key}.mp4" href="${seriesFile(ep, "clip.mp4")}">${icon("download", 15)} MP4</a>${button("series:post:" + key, "จัดคิว", "small", "calendar")}`
            : draft
              ? ""
              : `${state(ep.state)}${progressBar(ep.progress)}<small class="bad long">${esc(ep.error)}</small>${reuse}${["FAILED", "CANCELLED"].includes(ep.state) ? button("retry:" + ep.id, "เรนเดอร์อีกครั้ง", "small") : button("cancel:" + ep.id, "ยกเลิก", "small")}`;
          return `<div class="episode-version"><div class="episode-lang">${esc(board.languages?.[lang] || "ไทย")}${done ? " · " + ep.seconds + " วินาที" : ""}${ep.speech_timed ? " · ตัดตามเสียง" : ""}${ep.moral ? " · ละครคุณธรรม · 2 เสียงไทย" + (ep.voice_fallback ? " · ใช้เสียงสำรอง" : "") : ep.shop ? " · เล่าธุรกิจ 2D" : ""}${ep.branded ? " · ลายน้ำ PNG" : ""}${ep.narrator ? " · " + esc(edgeLabels(lang)[ep.voice]) : ep.voice === "music" ? " · ดนตรีและซับ" : ep.voice === "recording" ? " · เสียงที่แนบ" : ""}${ep !== main ? " · " + esc(ep.title) : ""}${draft ? badge("ฉบับร่าง", "purple") : ""}</div><div class="actions">${button("series:edit:" + key, ep.moral ? "บทและพรอมต์ 3 ฉาก" : draft ? "อ่านและแก้สคริปต์" : "อ่านสคริปต์", draft ? "primary small" : "small", "jobs")}${controls}</div>${posts}</div>`;
        })
        .join("");
      return `<div class="panel episode-card ${project.aspect === "16:9" ? "wide" : ""}">${thumb}<div class="episode-info"><div>ตอนที่ ${number} · ${main.scene_count} ฉาก · ${versions.length} ภาษา</div><h3>${esc(main.title)}</h3><p>${esc(main.summary)}</p>${rows}</div></div>`;
    })
    .join("");
  return (
    `<div class="tts-row series-toolbar">${back}<div class="actions">${brandButton(board)}${speechButton(board)}</div></div>` +
    intro +
    warning +
    status +
    (list
      ? `<div class="sectiontitle series-heading"><h2>สคริปต์และวิดีโอรายตอน (${grouped.size})</h2><small>ล่าสุดก่อน</small></div><div class="episode-grid">${list}</div>`
      : writing
        ? ""
        : empty(
            "jobs",
            "ยังไม่มีตอน",
            "กดคิดสคริปต์ตอนที่ 1 เพื่อวางเรื่องทีละตอน หรือให้ Astra คิดให้ทั้งชุด",
          ))
  );
}

function seriesFile(ep, file) {
  return `/series/${S.series.id}/${ep.number}/${file}?lang=${ep.lang || "th"}`;
}
function voiceOptions(lang, voice, draft) {
  const choices = {
    ...edgeLabels(lang),
    music: "ดนตรีและซับ · ไม่มีเสียงพูด",
    ...((S.series.speech || []).includes(lang)
      ? { f3: "เสียงหญิงสังเคราะห์", m3: "เสียงชายสังเคราะห์" }
      : {}),
    ...(draft ? { recording: "แนบเสียงพากย์เอง" } : {}),
  };
  return Object.entries(choices)
    .map(
      ([key, label]) =>
        `<option value="${key}" ${key === voice ? "selected" : ""}>${label}</option>`,
    )
    .join("");
}
function groupList(b) {
  return (
    '<p class="series-hint">กำหนดภาษาประจำช่องสำหรับวิดีโอ AI แต่ละช่องอยู่ได้เพียงกลุ่มเดียว คุณเลือกเวลาและยืนยันการลงคลิปจากผลงานที่สร้างเสร็จแล้ว</p>' +
    (b.groups.length
      ? b.groups
          .map(
            (g) =>
              `<div class="panel"><div class="sectiontitle"><h2 class="long">${esc(g.name)}　${badge(b.languages[g.lang], "purple")}</h2><div class="actions">${button("series:group:" + g.id, "แก้ไข", "small")}${button("series:remove:" + g.id, "ลบกลุ่ม", "small")}</div></div>${g.destinations
                .map((id) => {
                  const d = b.destinations.find((item) => item.id === id);
                  return `<p class="line long">${d ? platformIcon(d.platform) + esc(channelLabel(d)) : "ช่องถูกซ่อน"}</p>`;
                })
                .join("")}</div>`,
          )
          .join("")
      : empty(
          "accounts",
          "แยกช่องไทยและช่องต่างประเทศ",
          "สร้างกลุ่มภาษา แล้วเลือกเพจหรือช่องจากบัญชีปลายทาง",
        ))
  );
}

function groupForm(id, b) {
  const group = b.groups.find((g) => g.id === Number(id));
  const used = b.groups
    .filter((g) => g !== group)
    .flatMap((g) => g.destinations);
  const channels = b.destinations.filter((d) => !used.includes(d.id));
  if (!channels.length)
    return dialog(
      "กลุ่มช่อง",
      "<p>ยังไม่มีช่องว่างสำหรับกลุ่มนี้ แก้ไขกลุ่มเดิมหรือเชื่อมต่อบัญชีเพิ่ม</p>" +
        go("accounts", "บัญชีปลายทาง", "soft"),
    );
  return dialog(
    group ? "แก้ไขกลุ่มช่อง" : "สร้างกลุ่มช่อง",
    `<form id="series-group" data-id="${group?.id || 0}"><label>ชื่อกลุ่ม<input name="name" required maxlength="60" placeholder="เช่น เพจภาษาอังกฤษ" value="${esc(group?.name)}"></label><label>ภาษาประจำกลุ่ม<select name="lang">${Object.entries(
      b.languages,
    )
      .map(
        ([k, v]) =>
          `<option value="${k}" ${group?.lang === k ? "selected" : ""}>${v}</option>`,
      )
      .join(
        "",
      )}</select></label><b>เลือกช่องหรือเพจ</b><div class="series-channels">${channels.map((d) => `<label class="series-check"><input type="checkbox" name="dest" value="${d.id}" ${group?.destinations.includes(d.id) ? "checked" : ""}>${platformIcon(d.platform)}<span class="long">${esc(channelLabel(d))}</span></label>`).join("")}</div><button class="primary">บันทึกกลุ่ม</button></form>`,
  );
}
async function seriesAction(action, value) {
  if (action === "new")
    return dialog(
      "สร้างโปรเจกต์ซีรีส์",
      `<form id="series-new">
 <label>ชื่อซีรีส์<input name="name" required maxlength="80" placeholder="เช่น เกาะแห่งจดหมายลับ"></label>
 <label>ขนาดวิดีโอ<select name="aspect"><option value="9:16">แนวตั้ง 9:16 · 720 × 1280</option><option value="16:9">แนวนอน 16:9 · 1280 × 720</option></select></label>
 <button class="primary">บันทึกโปรเจกต์</button></form>`,
    );
  const board = S.series;
  if (action === "moral-demo") {
    dialog("เงินทอนของแม่ค้าข้าวแกง", '<video class="library-player" src="/static/moral-sample.mp4" controls playsinline autoplay></video><div class="actions"><a href="/static/moral-sample.mp4" download="moral-sample.mp4">ดาวน์โหลดตัวอย่าง MP4</a></div>');
    const video = $("modal").querySelector("video");
    $("dialog").addEventListener("close",()=>video.pause(),{once:true});
    return;
  }
  if (action === "moral") return moralDialog(board);
  if (["copy-moral","export-moral","produce-moral"].includes(action)) return moralAction(action,value);
  if (action === "shop") return shopDialog(board);
  if (action === "brand") return brandDialog(board);
  if (action === "topic") return topicDialog(board);
  if (action === "tts") return speechSettings(board);
  if (action === "tts-preview") return speechPreview();
  if (action === "group") return groupForm(value, board);
  if (action === "remove") {
    if (
      !confirm(
        "ลบกลุ่มนี้หรือไม่? งานที่ตั้งไว้จะส่งไม่ได้หากช่องไม่อยู่ในกลุ่มภาษาที่ตรงกัน",
      )
    )
      return;
    await api("series-groups/" + value + "/remove", {});
    return refresh(true);
  }
  if (action === "next" || action === "script") {
    const draft = action === "script";
    const project = board.projects.find((p) => p.id === board.id);
    const first = project.count + 1;
    const last = board.episodes[0],
      b = board.story;
    const select = (arr, selected, unit) =>
      arr
        .map(
          (num) =>
            `<option value="${num}" ${num === selected ? "selected" : ""}>${num} ${unit}</option>`,
        )
        .join("");
    const languages = board.languages || { th: "ไทย" };
    const list = Object.entries(languages)
      .map(([code, lang]) => {
        const checked = code === "th";
        const groups = (board.groups || [])
          .filter((g) => g.lang === code)
          .map((g) => g.name);
        return `<div class="series-language"><label class="series-check"><input type="checkbox" name="lang" value="${code}" ${checked ? "checked" : ""}><span>${lang}${groups.length ? `<small class="long">${esc(groups.join(", "))}</small>` : ""}</span></label><select aria-label="เสียงภาษา${lang}" name="voice-${code}" ${checked ? "" : "disabled"}>${voiceOptions(code, defaultVoice(board), draft)}</select></div>`;
      })
      .join("");
    dialog(
      draft
        ? "คิดสคริปต์ · " + project.name
        : last
          ? "สร้างต่อจากตอนที่ " + last.number
          : "สร้างตอนแรก",
      `<form id="series-next" data-sid="${board.id}" data-draft="${draft ? 1 : 0}" data-first="${first}">
    ${last ? `<details class="series-hint long"><summary>ตอนก่อน · ${esc(last.title)}</summary>${esc(last.summary)}</details>` : ""}
    ${seriesStoryFields(project, board.catalog)}
    <label>${draft ? "แนวทางร่วมทุกตอน (ไม่บังคับ)" : "ไอเดียหรือคำกำกับ (ไม่บังคับ)"}<textarea maxlength="1000" name="prompt" placeholder="เว้นว่างให้ Astra คิดจากโครงเรื่องและตอนก่อนหน้า">${b?.state === "CANCELLED" ? esc(b.prompt) : ""}</textarea></label>
    <div class="series-fields"><label>จำนวนตอน<select name="count">${select([1, 2, 3, 4, 5], 1, "ตอน")}</select></label><label>ความยาวเป้าหมาย<select name="seconds">${select([20, 32, 48, 60], b?.seconds || 32, "วินาที")}</select></label></div>
    ${draft ? `<fieldset class="episode-briefs"><legend>เนื้อหาแต่ละตอน</legend><p>ระบุเหตุการณ์หรือจุดจบที่ต้องการ เว้นว่างให้ Astra คิดตามโครงเรื่อง</p>${Array.from({ length: 5 }, (_, i) => `<label data-brief="${i}">ตอนที่ ${first + i}<textarea name="brief" rows="2" maxlength="400" placeholder="ให้ Astra คิดตอนนี้">${b?.state === "CANCELLED" ? esc(b.briefs?.[i]) : ""}</textarea></label>`).join("")}</fieldset>` : ""}
    <b>ภาษาและเสียงพากย์</b><p>เลือกได้หลายภาษา ระบบแยกหนึ่งคลิปต่อภาษาต่อตอน</p>
    <div class="series-languages">${list}</div>
    <small>เลือกเสียงชายหรือหญิงแยกตามภาษาได้โดยไม่ต้องใส่คีย์ ${draft ? "แนบไฟล์พากย์ตอนตรวจบทได้" : "หากต้องการแนบเสียงเอง ให้เริ่มจากคิดสคริปต์"}</small>
    ${useBrand(board)}
    <p id="tts-estimate" class="series-genre-note" hidden></p><p class="series-hint" id="series-total"></p>
    <button class="primary" ${board.ready ? "" : "disabled"}>${draft ? "คิดสคริปต์และเก็บฉบับร่าง" : "เขียนบทและสร้างวิดีโอ"}</button></form>`,
    );
    previewSeriesCharacter($("series-next"));
    updateSeriesGenre($("series-next"));
    return updateTotal($("series-next"));
  }
  const ep = board.episodes.find(
    (e) => e.number + "-" + (e.lang || "th") === value,
  );
  if (!ep) return;
  if (action === "edit") return ep.moral ? moralScript(ep) : scriptEditor(ep);
  if (action === "post") return postSeries(ep);
  if (action === "play") {
    const next = board.episodes.find(
      (e) =>
        e.number === ep.number + 1 &&
        e.lang === ep.lang &&
        e.state === "COMPLETED",
    );
    dialog(
      "ตอนที่ " + ep.number + " · " + ep.title,
      `<video class="library-player" src="${seriesFile(ep, "clip.mp4")}" poster="${seriesFile(ep, "cover.jpg")}" controls playsinline autoplay></video><div class="actions series-files">${["clip.mp4", "sub.srt", "plan.json", ...(ep.topic ? ["sub.ass", "narration.wav", "quality.json"] : [])].map((file, i) => `<a href="${seriesFile(ep, file)}" download="EP-${value}-${file}">${icon("download", 15)} ${["วิดีโอ", "ซับ SRT", "บท JSON", "ซับ ASS", "เสียงพากย์", "ผลตรวจ"][i]}</a>`).join("")}${next ? button("series:play:" + next.number + "-" + next.lang, "ดูตอนถัดไป", "soft small", "play") : ""}</div>`,
    );
  }
}
function updateTotal(form) {
  const choices = [...form.querySelectorAll('[name="lang"]:checked')];
  const count = Number(form.elements.count.value),
    draft = form.dataset.draft === "1";
  for (const label of form.querySelectorAll("[data-brief]")) {
    const unused = Number(label.dataset.brief) >= count;
    label.hidden = unused;
    label.querySelector("textarea").disabled = unused;
  }
  speechNote(form, choices, draft);
  $("series-total").textContent =
    count +
    " ตอน × " +
    choices.length +
    " ภาษา = " +
    count * choices.length +
    (draft ? " ฉบับร่าง · ยังไม่สร้างวิดีโอ" : " คลิป · ยังไม่ลงช่อง");
  form.querySelector("button.primary").disabled =
    !choices.length || !S.series.ready;
}
async function scriptEditor(ep) {
  const path =
    "series/" + S.series.id + "/" + ep.number + "/" + ep.lang + "/script";
  const { plan, revision, voice, draft, cards, timing } = await api(path);
  const shotTime = (i) => {
    if (timing) return (timing[i - 1] || 0).toFixed(2) + "–" + timing[i].toFixed(2) + " วิ";
    if (ep.narrator && ep.state !== "COMPLETED") return "ฉาก " + (i + 1);
    return i * 4 + "–" + (i + 1) * 4 + " วิ";
  };
  const cardNote = (i) =>
    cards
      ? esc(cards[i][1]) + " " + n(cards[i][2]) + " " + esc(cards[i][3])
      : "";
  if (plan.topic)
    return dialog(
      "บทและภาพประกอบ · ตอนที่ " + ep.number,
      `<div class="script-reading long"><h3>${esc(plan.title)}</h3><p>${esc(plan.summary)}</p><ol>${plan.scenes.map((shot) => `<li><b>${shot.start.toFixed(1)}–${shot.end.toFixed(1)} วิ</b><div>${esc(shot.line)}<details><summary>ภาพและคำอ่าน</summary><small>${esc(shot.spoken)}<br>${esc(shot.emotion)} · ${esc(shot.image)}<br>แหล่งอ้างอิง ${shot.source}</small></details></div></li>`).join("")}</ol><h3>แหล่งอ้างอิง</h3><ol>${plan.sources.map((s, i) => `<li><b>${i + 1}</b><div>${esc(s.fact)}<br><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">เปิดแหล่งข้อมูล ↗</a></div></li>`).join("")}</ol></div>`,
    );
  if (!draft) {
    const places = {
      ...seriesLabels(S.series.catalog.worlds),
      sky: "ท้องฟ้า",
      ridge: "สันเขา",
      forest: "ป่า",
      harbor: "ท่าเรือ",
      beacon: "ประภาคาร",
    };
    const actions = {
      run: "วิ่ง",
      leap: "กระโดด",
      float: "ลอยตัว",
      look: "มอง",
      reach: "เอื้อมมือ",
      wave: "โบกมือ",
      rest: "พัก",
    };
    return dialog(
      "สคริปต์ตอนที่ " + ep.number + " · " + S.series.languages[ep.lang],
      `<div class="script-reading long"><h3>${esc(plan.title)}</h3><p>${esc(plan.summary)}</p><ol>${plan.scenes.map((shot, i) => `<li><b>${shotTime(i)}</b><div><small>${cardNote(i) || esc(places[shot.place] || shot.place) + " · " + esc(actions[shot.action] || shot.action)}</small>${esc(shot.line)}</div></li>`).join("")}</ol>${ep.state === "COMPLETED" ? button("series:play:" + ep.number + "-" + ep.lang, "ดูคลิปตอนนี้", "primary", "play") : ""}</div>`,
    );
  }
  dialog(
    "สคริปต์ตอนที่ " + ep.number + " · " + S.series.languages[ep.lang],
    `<form id="series-editor" data-path="${path}" data-revision="${revision}">
 <label>ชื่อตอน<input name="title" required maxlength="42" value="${esc(plan.title)}"></label>
 <label>สรุปเรื่อง<textarea name="summary" required maxlength="240">${esc(plan.summary)}</textarea></label>
 <div class="series-lines">${plan.scenes.map((s, i) => `<label><span>ฉาก ${i + 1}${cards ? `<small>${cardNote(i)}</small>` : ""}</span><input maxlength="62" name="line" aria-label="ฉากที่ ${i + 1}" required value="${esc(s.line)}"></label>${plan.readings ? `<label><span>คำอ่าน</span><input required name="reading" maxlength="100" aria-label="คานะฉากที่ ${i + 1}" value="${esc(plan.readings[i])}"></label>` : ""}`).join("")}</div>
 <label>เสียงพากย์<select name="voice">${voiceOptions(ep.lang, voice, true)}</select></label>
 <p class="series-genre-note" id="tts-editor-note" ${voice.startsWith("edge:") ? "" : "hidden"}>ระบบพากย์ต่อเนื่องแล้วตัดภาพและซับตามเสียง ความยาวขึ้นอยู่กับบท ส่งเฉพาะข้อความพากย์ให้ Microsoft ผ่านอินเทอร์เน็ต</p>
 <div id="series-recording" ${voice === "recording" ? "" : "hidden"}><label>แนบเสียงทั้งตอน · ไม่เกิน ${ep.seconds} วินาที และ 24 MB<input name="audio" type="file" accept=".mp3,.wav,.flac,.ogg,.m4a,.aac"></label><p>ไฟล์จะถูกบันทึกเมื่อกดสร้างคลิป เริ่มฉากใหม่ทุก 4 วินาที</p></div>
 <div class="actions series-save"><button value="save">บันทึกฉบับร่าง</button><button value="render" class="primary">บันทึกและสร้างคลิป</button></div></form>`,
  );
}
async function postSeries(ep) {
  const b = S.series,
    groups = b.groups.filter((g) => g.lang === ep.lang),
    targets = groups
      .flatMap((g) =>
        g.destinations.map((id) => ({
          g,
          d: b.destinations.find((d) => d.id === id),
        })),
      )
      .filter(({ d }) => d);
  if (!targets.length)
    return dialog(
      "ยังไม่มีกลุ่มภาษา" + b.languages[ep.lang],
      "<p>กำหนดช่องสำหรับภาษานี้ก่อนจัดคิว</p>" +
        go("series::groups", "จัดการกลุ่มช่อง", "primary"),
    );
  const details = await api("upload-draft/" + ep.id);
  dialog(
    "จัดคิว · " + b.languages[ep.lang],
    `<form id="series-post" data-job="${ep.id}">
 <label>กลุ่มและช่องปลายทาง<select name="destination" required><option value="">เลือกช่อง</option>${targets
   .map(({ g, d }) => {
     const booked = b.posts.some(
       (p) => p.job === ep.id && p.destination === d.id,
     );
     return `<option value="${d.id}" ${booked ? "disabled" : ""}>${esc(g.name)} · ${platforms[d.platform]} · ${esc(channelLabel(d))}${booked ? " · มีในคิวหรือส่งแล้ว" : ""}</option>`;
   })
   .join("")}</select></label>
 <label>ชื่อคลิป<input name="title" maxlength="100" required value="${esc(details.title)}"></label>
 <label>แคปชัน<textarea name="caption" maxlength="5000">${esc(details.caption)}</textarea></label>
 <label>กำหนดเวลา · เวลาไทย<input name="scheduled" type="datetime-local" required min="${thaiMinute()}"></label>
 <label>วิธีลงคลิป<select name="mode"><option value="MANUAL">แจ้งเตือนเพื่อลงเอง</option><option value="AUTO">อัปโหลดและเผยแพร่สาธารณะอัตโนมัติ</option></select></label>
 <div id="series-audience" hidden><label>ผู้ชม YouTube<select name="audience"><option value="">เลือกกลุ่มผู้ชม</option><option value="GENERAL">ไม่ได้สร้างเพื่อเด็ก</option><option value="KIDS">สร้างเพื่อเด็ก</option></select></label></div>
 <button class="primary">บันทึกในปฏิทิน</button></form>`,
  );
}
async function seriesSubmit(form, v, data, btn) {
  const b = S.series;
  if (form.id === "series-moral") return submitMoral(form,v,btn);
  if (form.id === "series-brand") return saveBrand(form, v);
  if (form.id === "series-shop") {
    const shop = shopValues(v),
      draft = btn?.value !== "render";
    if (!shop.product) throw Error("ใส่ชื่อสินค้าก่อนสร้างบท");
    await api("series/" + v.sid + "/episodes", {
      shop,
      draft,
      languages: { th: v.voice },
      seconds: 60,
      watermark: !!v.watermark,
    });
    $("dialog").close();
    notify(
      draft ? "เข้าคิวคิดสคริปต์ธุรกิจแล้ว" : "เข้าคิวสร้างคลิปธุรกิจแล้ว",
    );
    if (pid !== v.sid) location.hash = "series:" + v.sid;
    else await refresh(true);
    return;
  }
  if (form.id === "series-topic") {
    const topic = v.topic.trim();
    if (!topic) throw Error("กรุณาใส่หัวข้อวิดีโอ");
    await api("series/" + v.sid + "/episodes", {
      topic,
      watermark: !!v.watermark,
      speaker: v.speaker.split(":")[1],
      seconds: 60,
      art: v.library ? "library" : "codex",
    });
    $("dialog").close();
    notify("เข้าคิวสร้างวิดีโอจากหัวข้อแล้ว");
    if (pid !== v.sid) location.hash = "series:" + v.sid;
    else await refresh(true);
    return;
  }
  if (form.id === "series-tts") {
    b.tts = await api("series-tts", { voice: v.voice });
    $("dialog").close();
    notify("บันทึกเสียงหลักสำหรับงานใหม่แล้ว");
    return refresh(true);
  }
  if (form.id === "series-new") {
    const created = await api("series", v);
    $("dialog").close();
    location.hash = "series:" + created.id;
    return notify("บันทึกโปรเจกต์แล้ว");
  }
  if (form.id === "series-group") {
    const destinations = data.getAll("dest").map(Number);
    if (!destinations.length) throw Error("เลือกอย่างน้อยหนึ่งช่อง");
    await api("series-groups", {
      id: Number(form.dataset.id),
      name: v.name,
      lang: v.lang,
      destinations,
    });
    notify("บันทึกกลุ่มช่องแล้ว");
  }
  if (form.id === "series-editor") {
    const render = btn?.value === "render";
    const fd = new FormData();
    fd.set(
      "script",
      JSON.stringify({
        title: v.title,
        summary: v.summary,
        lines: data.getAll("line"),
        readings: data.getAll("reading"),
        voice: v.voice,
        revision: Number(form.dataset.revision),
        render,
      }),
    );
    if (v.voice === "recording") {
      if (render && !v.audio?.size)
        throw Error("แนบไฟล์เสียงพากย์ก่อนสร้างคลิป");
      if (!render && v.audio?.size)
        throw Error(
          "ไฟล์เสียงจะเก็บตอนสร้างคลิปเท่านั้น กดสร้างคลิปหรือนำไฟล์ออกเพื่อเก็บเฉพาะบท",
        );
      if (render) fd.set("audio", v.audio);
    }
    await api(form.dataset.path, fd);
    notify(render ? "เข้าคิวสร้างคลิปแล้ว" : "บันทึกฉบับร่างแล้ว");
  }
  if (form.id === "series-next") {
    const draft = form.dataset.draft === "1";
    const languages = Object.fromEntries(
      data.getAll("lang").map((k) => [k, v["voice-" + k]]),
    );
    if (!Object.keys(languages).length) throw Error("เลือกอย่างน้อยหนึ่งภาษา");
    const body = {
      ...(b.brand?.enabled ? { watermark: !!v.watermark } : {}),
      prompt: v.prompt,
      count: Number(v.count),
      seconds: Number(v.seconds),
      story_settings: {
        genre: v.genre,
        style: v.style,
        audience: v.audience,
        character: v.character,
        hero: v.hero,
        world: v.world,
        premise: v.premise,
      },
    };
    Object.assign(body, { draft, languages });
    if (draft) {
      body.first_episode = Number(form.dataset.first);
      body.briefs = data.getAll("brief");
    }
    await api("series/" + form.dataset.sid + "/episodes", body);

    notify(draft ? "เข้าคิวคิดสคริปต์แล้ว" : "เข้าคิวเขียนบทและผลิตแล้ว");
  }
  if (form.id === "series-post") {
    const d = b.destinations.find((a) => a.id === Number(v.destination)),
      ts = scheduleTime(v.scheduled);
    if (!d || !Number.isFinite(ts) || ts <= Date.now() / 1000)
      throw Error("เลือกช่องและเวลาในอนาคต");
    const auto = v.mode === "AUTO";
    if (auto && !d.mcp)
      throw Error("เชื่อมต่อบัญชีผ่าน MCP ก่อนเปิด Auto Upload");
    if (auto && d.platform === "youtube" && !v.audience)
      throw Error("โปรดระบุกลุ่มผู้ชม YouTube");
    if (
      !confirm(
        (auto
          ? "ยืนยันอัปโหลดและเผยแพร่สาธารณะอัตโนมัติ"
          : "จัดคิวเพื่อลงเอง") +
          "\n" +
          v.title +
          "\n" +
          platforms[d.platform] +
          " · " +
          channelLabel(d) +
          "\n" +
          v.scheduled.replace("T", " ") +
          " น. เวลาไทย",
      )
    )
      return;
    await api("schedule", {
      job: Number(form.dataset.job),
      title: v.title,
      caption: v.caption,
      destination: d.id,
      mode: v.mode,
      scheduled: ts,
      confirm_public: auto,
      audience: d.platform === "youtube" ? v.audience : "",
    });
    selectedDay = thaiDay(ts);
    scheduleChannel = "";
    schedulePlatform = "";
    location.hash = "schedule";
    notify("เพิ่มลงปฏิทินแล้ว");
  }
  $("dialog").close();
  await refresh(true);
}
document.addEventListener("change", (e) => {
  const el = e.target,
    f = el.form;
  if (f?.id === "series-next") {
    if (el.name === "character") previewSeriesCharacter(f);
    if (el.name === "genre") updateSeriesGenre(f);
    if (el.name === "lang")
      f.elements["voice-" + el.value].disabled = !el.checked;
    updateTotal(f);
  }
  if (f?.id === "series-editor" && el.name === "voice") {
    $("series-recording").hidden = el.value !== "recording";
    $("tts-editor-note").hidden = !el.value.startsWith("edge:");
  }
  if (f?.id === "series-post") {
    const d = S.series.destinations.find(
      (x) => x.id === Number(f.elements.destination.value),
    );
    $("series-audience").hidden =
      d?.platform !== "youtube" || f.elements.mode.value !== "AUTO";
  }
});
