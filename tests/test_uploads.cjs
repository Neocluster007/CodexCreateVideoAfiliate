const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { run, permitted, destination } = require("../factory/upload.cjs");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const id = "UC" + "a".repeat(22);
test("only official upload forms, correct asset and channel", () => {
  assert(
    !permitted(
      "youtube",
      id,
      "https://studio.youtube.com/channel/UC" + "b".repeat(22),
    ),
  );
  assert(
    !permitted("youtube", id, "https://studio.youtube.com.malicious.example"),
  );
  assert(
    !permitted(
      "facebook",
      "111",
      "https://business.facebook.com/latest/home?asset_id=222",
    ),
  );
  assert(!permitted("tiktok", "t", "https://www.tiktok.com/inbox"));
  assert(!permitted("tiktok", "t", "http://www.tiktok.com/upload"));
  for (const [k, v] of [
    ["youtube", id],
    ["facebook", "123"],
    ["tiktok", "name"],
  ])
    assert(permitted(k, v, destination(k, v)));
});
test(
  "real Chrome on intercepted pages only, file chooser waits for consent",
  { timeout: 45000 },
  async (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "aicf-share-"));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    const file = path.join(folder, "clip.mp4");
    fs.writeFileSync(file, "sample");
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true,
    });
    t.after(() => browser.close());
    for (const [platform, handle, fields] of [
      [
        "youtube",
        id,
        '<div id="title-textarea"><div id="textbox" contenteditable="true"></div></div><div id="description-textarea"><div id="textbox" contenteditable="true"></div></div>',
      ],
      [
        "facebook",
        "123",
        '<div role="dialog"><div role="textbox" contenteditable="true"></div></div>',
      ],
      [
        "tiktok",
        "t",
        '<div class="caption-editor"><div contenteditable="true"></div></div>',
      ],
    ]) {
      const context = await browser.newContext({ serviceWorkers: "block" });
      await context.route("**/*", (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body:
            '<input type="file" accept="video/*" onchange="document.querySelector(\'p\').textContent=\'Upload complete\'"><p role="status"></p><button onclick="document.body.dataset.sent=1">Post</button>' +
            fields,
        }),
      );
      const page = await context.newPage();
      let ready, done;
      const wait = new Promise((resolve) => (ready = resolve)),
        finished = new Promise((resolve) => (done = resolve));
      const events = [];
      async function* input() {
        await page.locator("input").click();
        await wait;
        assert.equal(
          await page.locator("input").evaluate((el) => el.files.length),
          0,
        );
        yield { attach: file, title: "ข่าววันนี้", caption: "คำบรรยาย #ทดสอบ" };
        await finished;
        assert.equal(
          await page.locator("input").evaluate((el) => el.files[0].name),
          "clip.mp4",
        );
        assert.equal(
          await page.locator("body").getAttribute("data-sent"),
          null,
        );
        assert.match(await page.locator("body").innerText(), /คำบรรยาย/);
        yield { close: true };
      }
      const commands = input();
      commands.close = () => {};
      await run(
        { platform, handle },
        commands,
        (state) => {
          events.push(state);
          if (state === "READY") ready();
          if (state === "UPLOADED" || state === "CHECK") done();
        },
        async () => context,
      );
      assert.deepEqual(events, [
        "CHOOSE",
        "READY",
        "ATTACHED",
        "ATTACHED",
        "UPLOADED",
      ]);
    }
  },
);
test(
  "scheduled uploads check account, file, audience, publish and confirmation on intercepted sites only",
  { timeout: 75000 },
  async (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "aicf-calendar-"));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    const file = path.join(folder, "clip.mp4");
    fs.writeFileSync(file, "sample");
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true,
    });
    t.after(() => browser.close());
    for (const [platform, handle, wrong, stale, scenario] of [
      ["youtube", id, false],
      ["youtube", id, true],
      ["youtube", id, false, false, "issue"],
      ["youtube", id, false, false, "mismatch"],
      ["tiktok", "demo", false],
      ["facebook", "2345", false],
      ["facebook", "2345", false, false, "fullpage"],
      ["facebook", "2345", true, false, "other-page"],
      ["facebook", "2345", true, false, "instagram"],
      ["tiktok", "other", true],
      ["tiktok", "demo", false, true],
    ]) {
      const ctx = await browser.newContext({ serviceWorkers: "block" });
      const input =
        '<input type="file" accept="video/mp4" onchange="document.querySelector(\'p\').innerText=\'Upload complete\'">';
      const publish =
        "<button id=\"done-button\" onclick=\"document.querySelector('p').innerText='Video published'\">Publish</button>";
      const fields = {
        youtube:
          '<ytcp-navigation-drawer><a id="overlay-link-to-youtube" href="/channel/' +
          (wrong ? "UC" + "b".repeat(22) : id) +
          '"></a></ytcp-navigation-drawer>' +
          '<ytcp-uploads-dialog style="display:block;height:0"><tp-yt-paper-dialog role="dialog" style="display:block;position:fixed;inset:0">' +
          `<ytcp-uploads-file-picker><input type="file" hidden onchange="
              const status=document.querySelector('.progress-label');
              status.innerText='อัปโหลดเสร็จสมบูรณ์';
              setTimeout(()=>status.innerText='การตรวจสอบเสร็จสมบูรณ์ ${scenario === "issue" ? "พบปัญหา" : "ไม่พบปัญหา"}',350)
            "></ytcp-uploads-file-picker>
            <ytcp-video-upload-progress><span class="progress-label"></span></ytcp-video-upload-progress>
            <div>ลิงก์วิดีโอ<br>https://youtube.com/shorts/12345678901</div>` +
          '<div id="title-textarea"><div contenteditable="true" id="textbox"></div></div><div id="description-textarea"><div contenteditable="true" id="textbox"></div></div><button name="VIDEO_MADE_FOR_KIDS_NOT_MFK" onclick="this.setAttribute(\'aria-checked\',true)">General</button><button name="PUBLIC" onclick="this.setAttribute(\'aria-checked\',true)">Public</button>' +
          `<button id="done-button" onclick="document.getElementById('receipt').style.display='block'">เผยแพร่</button>
          </tp-yt-paper-dialog></ytcp-uploads-dialog>
          <ytcp-dialog><tp-yt-paper-dialog role="dialog" id="receipt" style="display:none">
            <div>วิดีโอที่เผยแพร่</div><div>เผยแพร่เมื่อ 15 ธ.ค. 2026</div>
            <div>ลิงก์วิดีโอ<br>https://youtube.com/shorts/${scenario === "mismatch" ? "99999999999" : "12345678901"}?feature=share</div>
          </tp-yt-paper-dialog></ytcp-dialog>`,
        tiktok:
          '<header><a href="/@demo">demo</a></header><main>' +
          input +
          '<div class="caption-editor"><div contenteditable="true"></div></div><div role="combobox">Everyone</div>' +
          publish +
          "</main>",
        facebook:
          '<button>Add video</button><div role="dialog">' +
          input +
          '<div contenteditable="true" role="textbox"></div><div aria-label="Public">Public</div>' +
          publish +
          "</div>",
      };
      if (platform === "facebook" && scenario) {
        const id = scenario === "other-page" ? "777" : handle;
        fields.facebook = `<button onclick="history.pushState({},'', '/latest/composer?asset_id=${id}');this.remove();document.querySelector('main').hidden=false">สร้างโพสต์</button>
        <main hidden>${input}<div contenteditable="true" role="textbox"></div><div aria-label="สาธารณะ">สาธารณะ</div>
        <div role="checkbox" aria-checked="${scenario === "instagram"}" aria-label="Instagram"></div>${publish}</main>`;
      }
      await ctx.route("**/*", (r) =>
        r.fulfill({
          body:
            '<p role="status"></p>' +
            (stale ? '<p role="alert">Checks complete</p>' : "") +
            fields[platform],
          contentType: "text/html; charset=utf-8",
        }),
      );
      await ctx.newPage();
      const events = [];
      let link, candidate;
      async function* inputCommands() {
        assert.equal(events.at(-1), "READY");
        yield { attach: file, title: "ข่าว", caption: "คำบรรยาย" };
      }
      const commands = inputCommands();
      commands.close = () => {};
      await run(
        { platform, handle, auto: true, audience: "GENERAL" },
        commands,
        (state, detail, url) => {
          events.push(state);
          if (state === "PUBLISHING") candidate = url;
          if (state === "PUBLISHED") link = url;
        },
        async () => ctx,
      );
      if (scenario === "issue") {
        assert.deepEqual(events, [
          "CHOOSE",
          "READY",
          "ATTACHED",
          "ATTACHED",
          "CHECK",
        ]);
        continue;
      }
      if (platform === "youtube" && !wrong)
        assert.equal(candidate, "https://www.youtube.com/shorts/12345678901");
      if (platform === "youtube")
        assert.equal(
          link,
          wrong || scenario
            ? undefined
            : "https://www.youtube.com/shorts/12345678901",
        );
      assert.deepEqual(
        events,
        stale
          ? ["CHOOSE", "READY", "CHECK"]
          : wrong
            ? ["CHOOSE", "FAILED"]
            : [
                "CHOOSE",
                "READY",
                "ATTACHED",
                "ATTACHED",
                "PUBLISHING",
                scenario === "mismatch" ? "CHECK" : "PUBLISHED",
              ],
        platform,
      );
    }
  },
);

test(
  "Thai Business Suite: transient chooser, post only, public radio, verified Reel after planner redirect",
  { timeout: 45000 },
  async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aicf-facebook-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "clip.mp4");
    fs.writeFileSync(file, "synthetic");
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true,
    });
    t.after(() => browser.close());
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const page = await ctx.newPage();
    const origin = "https://business.facebook.com",
      asset = "?asset_id=12345";
    const title = "คำถามวันนี้",
      caption = "ลองดูคำตอบ",
      name = "ตัวอย่าง";
    let clicked = 0,
      wrong = 0,
      uploads = 0;
    await ctx.exposeFunction("track", (k) => {
      if (k === "publish") clicked++;
      else if (k === "attach") uploads++;
      else wrong++;
    });
    const mock = {
      "/latest/home": `<button onclick="track('wrong')">สร้างโพสต์</button><a href="/latest/composer/${asset}">สร้างโพสต์</a><input type="file" accept="image/*">`,
      "/latest/composer/": `<h1>สร้างโพสต์</h1><div role="combobox" aria-label="โพสต์ไปยัง ${name}">${name}</div>
   <input type="checkbox" role="switch" aria-label="แชร์ไปยังสตอรี่บน Facebook" id="story" checked onclick="event.preventDefault();document.getElementById('modal').hidden=false">
   <div hidden id="modal" role="dialog" aria-label="หยุดแชร์ไปยังสตอรี่บน Facebook">
   <label><input name="scope" type="radio" checked>อย่าแชร์โพสต์นี้</label><label><input name="scope" type="radio" onchange="track('wrong')">หยุดแชร์โพสต์ทั้งหมด</label>
   <button onclick="document.querySelector('#story').checked=false;document.querySelector('#modal').hidden=true">Confirm</button></div>
   <button onclick="const input=document.createElement('input');input.type='file';input.accept='.png,video/*';input.onchange=()=>{track('attach');document.querySelector('#remove').hidden=false;document.querySelector('#submit').disabled=false};input.click()">เพิ่มรูปภาพ/วิดีโอ</button>
   <button id="remove" hidden>ลบวิดีโอ</button><div role="combobox" contenteditable="true" aria-label="เขียนข้อความ"></div>
   <label><input type="radio" checked>สาธารณะ ทุกคนจะเห็นโพสต์นี้</label>
   <button id="submit" disabled onclick="if(document.querySelector('#story').checked) track('wrong');track('publish').then(()=>location.href='/latest/content_calendar/${asset}')">เผยแพร่</button>`,
      "/latest/content_calendar/":
        "<h4>อาจใช้เวลาสักครู่ในการเผยแพร่โพสต์ไปยังเพจของคุณ</h4>",
      "/latest/insights/object_insights/":
        "<button onclick=\"window.open('https://www.facebook.com/reel/56789/')\">ดูคลิป Reelsบน Facebook</button>",
      "/reel/56789/": `<h1>${title}</h1>`,
    };
    await ctx.route("**/*", (route) => {
      const url = new URL(route.request().url());
      const now = new Date(),
        timeZone = "Asia/Bangkok";
      const stamp =
        now.toLocaleDateString("th-TH", {
          day: "numeric",
          month: "long",
          timeZone,
        }) +
        " " +
        now.toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone,
        });
      const row = (
        date,
        id,
      ) => `<div role="row"><div role="gridcell"><input type="checkbox" aria-label="เลือกรายการที่มี ID ${id}"></div>
     <div role="gridcell"><img alt="Facebook"><span onclick="location.href='/latest/insights/object_insights/${asset}&content_id=${id}'">${title} ${caption}</span><b>${name}</b></div>
     <div role="gridcell">${date}</div></div>`;
      const body =
        url.pathname === "/latest/posts"
          ? `<div role="tab" aria-selected="true">เผยแพร่แล้ว</div><div role="grid" aria-label="โพสต์ที่เผยแพร่แล้ว">${row("วันที่เก่า", 321)}${row(stamp, 789)}</div>`
          : mock[url.pathname];
      return body
        ? route.fulfill({ body, contentType: "text/html; charset=utf-8" })
        : route.abort();
    });
    const events = [];
    async function* commands() {
      yield { attach: file, title, caption };
    }
    const iterator = commands();
    iterator.close = () => {};
    await run(
      { platform: "facebook", handle: "12345", name, auto: true },
      iterator,
      (state, detail, url) => events.push({ state, detail, url }),
      async () => ctx,
    );
    assert.deepEqual(
      [uploads, clicked, wrong],
      [1, 1, 0],
      JSON.stringify(events),
    );
    assert.equal(events.at(-1).state, "PUBLISHED", JSON.stringify(events));
    assert.equal(events.at(-1).url, "https://www.facebook.com/reel/56789/");
  },
);
