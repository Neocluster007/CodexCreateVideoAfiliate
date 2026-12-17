// Use the profile chosen by the backend. Publish only explicitly scheduled, verified jobs. Never read credentials.
const { chromium } = require("playwright");
const readline = require("node:readline");
const origins = {
  youtube: ["https://studio.youtube.com"],
  facebook: ["https://www.facebook.com", "https://business.facebook.com"],
  tiktok: ["https://www.tiktok.com"],
};
function destination(platform, handle) {
  if (platform === "youtube")
    return /^UC[\w-]{22}$/.test(handle)
      ? "https://studio.youtube.com/channel/" + handle + "/videos/upload?d=ud"
      : "https://www.youtube.com/upload";
  if (platform === "tiktok")
    return "https://www.tiktok.com/tiktokstudio/upload";
  if (platform === "facebook")
    return /^\d+$/.test(handle)
      ? "https://business.facebook.com/latest/home?asset_id=" + handle
      : "https://www.facebook.com/" + encodeURIComponent(handle);
  throw Error("platform");
}
function permitted(platform, handle, url) {
  const u = new URL(url);
  if (!origins[platform]?.includes(u.origin) || u.password || u.username)
    return false;
  if (platform === "youtube") {
    const channel = u.pathname.match(/^\/channel\/(UC[\w-]{22})(?:\/|$)/)?.[1];
    return !/^UC[\w-]{22}$/.test(handle) || channel === handle;
  }
  if (platform === "tiktok")
    return /^\/(tiktokstudio\/upload|upload|creator-center\/upload)(\/|$)/.test(
      u.pathname,
    );
  if (
    /^\/(messages|marketplace|groups|events|stories|login|settings)(\/|$)/.test(
      u.pathname,
    )
  )
    return false;
  const asset = u.searchParams.get("asset_id");
  return !asset || !/^\d+$/.test(handle) || asset === handle;
}
async function validChooser(choice, config) {
  const page = choice.page(),
    el = choice.element();
  if (
    page.isClosed() ||
    !(await el.ownerFrame()) ||
    !permitted(config.platform, config.handle, page.url())
  )
    return false;
  const origin = new URL((await el.ownerFrame()).url()).origin;
  if (!origins[config.platform].includes(origin)) return false;
  const accept = (await el.getAttribute("accept")) || "";
  return (
    /video|\.mp4|\*\/\*/i.test(accept) ||
    (!accept && config.platform !== "facebook")
  );
}
// The full-page composer has no main landmark. Scope its controls to the
// validated Business Suite route and its own heading and destination picker.
const fbEditor = "[contenteditable=true]:is([role=textbox],[role=combobox])";
const fbVideo = 'input[type=file]:is([accept*="video" i],[accept*=".mp4" i])';
const fbTarget = /^(?:โพสต์ไปยัง|Post to)(?:\s|$)/i;
function businessEditor(page) {
  const url = new URL(page.url());
  return (
    url.origin === "https://business.facebook.com" &&
    /^\/latest\/composer\/?$/.test(url.pathname)
  );
}
function facebookComposer(page) {
  const dialog = page.locator("[role=dialog]:visible").filter({
    has: page.locator(fbVideo + ", " + fbEditor),
  });
  if (!businessEditor(page)) return dialog;
  const main = page
    .locator(":is(main,[role=main]):visible:not(:has([role=dialog]:visible))")
    .filter({ has: page.locator(fbEditor) });
  const full = page
    .locator("body:not(:has(main,[role=main],[role=dialog]:visible))")
    .filter({
      has: page.getByRole("heading", { name: /^(สร้างโพสต์|Create post)$/i }),
    })
    .filter({ has: page.getByRole("combobox", { name: fbTarget }) });
  return dialog.or(main).or(full);
}
function facebookStory(scope) {
  return scope.getByRole("switch", {
    name: /^(แชร์ไปยังสตอรี่บน Facebook|Share to (?:your )?Facebook story)$/i,
  });
}
async function verifyPostOptions(scope) {
  const extra = scope.getByRole("switch", {
    checked: true,
    name: /กำหนดวันที่|โปรโมท|โฆษณา|boost|schedule|ad post|instagram|story|สตอรี่/i,
  });
  if (await extra.count()) throw Error("extra");
}
async function facebookInput(page, config) {
  const create = { name: /^(Create post|สร้างโพสต์)$/i };
  const link = page
    .getByRole("link", create)
    .and(page.locator('a[href*="/latest/composer/"]'))
    .filter({ visible: true });
  const open = page
    .getByRole("button", create)
    .or(page.getByRole("link", create))
    .filter({ visible: true });
  await open
    .or(facebookComposer(page))
    .first()
    .waitFor({ state: "visible", timeout: 20000 });
  if (!(await verifiedAccount(page, config))) throw Error("account");
  if (!(await facebookComposer(page).count())) {
    // Prefer the exact Page link over a second generic button with the same accessible name.
    if ((await link.count()) === 1) {
      const url = new URL(await link.getAttribute("href"), page.url());
      if (
        url.origin !== "https://business.facebook.com" ||
        url.pathname !== "/latest/composer/" ||
        url.searchParams.getAll("asset_id").length !== 1 ||
        url.searchParams.get("asset_id") !== config.handle
      )
        throw Error("account");
      await link.click({ timeout: 6000 });
    } else {
      if ((await open.count()) !== 1) throw Error("composer");
      await open.click({ timeout: 6000 });
    }
    await page.waitForFunction(
      () =>
        !!document.querySelector("[role=dialog]") ||
        location.pathname.startsWith("/latest/composer"),
      null,
      { timeout: 15000 },
    );
  }
  const scope = facebookComposer(page);
  await scope.waitFor({ state: "visible", timeout: 20000 });
  if (!(await verifiedAccount(page, config))) throw Error("account");
  const story = facebookStory(scope);
  if ((await story.count()) === 1 && (await story.isChecked())) {
    await story.click({ timeout: 4000 });
    const prompt = page.getByRole("dialog", {
      name: /^(หยุดแชร์ไปยังสตอรี่บน Facebook|Stop sharing to Facebook stor(?:y|ies))$/i,
    });
    const disabled = story.and(
      page.locator("[aria-checked=false],input:not(:checked)"),
    );
    await prompt
      .or(disabled)
      .first()
      .waitFor({ state: "attached", timeout: 6000 });
    if (await prompt.count()) {
      // Never change the default for future posts.
      const once = prompt.getByRole("radio", {
        name: /^(อย่าแชร์โพสต์นี้|Don['’]t share this post)$/i,
      });
      if (!(await once.isChecked())) await once.check({ timeout: 3000 });
      if (
        !(await once.isChecked()) ||
        (await prompt.getByRole("radio", { checked: true }).count()) !== 1
      )
        throw Error("extra");
      await prompt
        .getByRole("button", { name: /^(Confirm|ยืนยัน)$/i })
        .click({ timeout: 3000 });
    }
    await disabled.waitFor({ state: "attached", timeout: 5000 });
  }
  await verifyPostOptions(scope);
  if (await scope.locator(fbVideo).count()) return null;
  const media = scope.getByRole("button", {
    name: /^(?:เพิ่ม)?รูปภาพ\s*\/\s*วิดีโอ$|^(?:Photo\/video|เพิ่มวิดีโอ|Add photos?\/videos?|Add video|Add media|เพิ่มสื่อ)$/i,
  });
  await media.waitFor({ state: "visible", timeout: 10000 });
  if (!(await verifiedAccount(page, config))) throw Error("account");
  // Meta creates a transient input only during the button's click handler.
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser", { timeout: 7000 }).catch(() => null),
    media.click({ timeout: 5000 }),
  ]);
  if (!chooser) return null;
  if (chooser.page() !== page || !(await verifiedAccount(page, config)))
    throw Error("account");
  return chooser;
}
async function fillMetadata(page, platform, title, caption) {
  const selectors = {
    youtube: [
      ["#title-textarea #textbox", title],
      ["#description-textarea #textbox", caption],
    ],
    facebook: [[fbEditor, title + "\n\n" + caption]],
    tiktok: [
      [
        '.caption-editor [contenteditable="true"], [data-e2e="caption-editor"] [contenteditable="true"], .public-DraftEditor-content[contenteditable="true"]',
        title + "\n\n" + caption,
      ],
    ],
  };
  const normalize = (text) => text.replace(/\s+/g, " ").trim();
  let count = 0;
  for (const [selector, value] of selectors[platform]) {
    if (!value.trim()) {
      count++;
      continue;
    }
    const input = (
      platform === "youtube" && (await youtubeWizard(page).count()) === 1
        ? youtubeWizard(page)
        : platform === "facebook"
          ? facebookComposer(page)
          : page
    ).locator(selector);
    try {
      await input.first().waitFor({ state: "visible", timeout: 6500 });
      if (
        (await input.count()) !== 1 ||
        !origins[platform].includes(new URL(page.url()).origin)
      )
        continue;
      const existing = (await input.innerText({ timeout: 1000 })).trim();
      if (existing && !/^clip(\.mp4)?$/i.test(existing)) continue;
      if (
        platform === "facebook" &&
        (await input.getAttribute("role")) === "combobox"
      ) {
        await input.click({ timeout: 3000 });
        await page.keyboard.insertText(value);
      } else await input.fill(value, { timeout: 2500 });
      if (
        normalize(await input.innerText({ timeout: 1000 })) === normalize(value)
      )
        count++;
    } catch {}
  }
  return count === selectors[platform].length;
}
// Studio can render a fixed-position dialog inside a zero-height custom element.
// Scope file selection and every step of the wizard to the same visible surface.
function youtubeWizard(page) {
  const host = ":is(ytcp-uploads-dialog,ytcp-video-upload-dialog)";
  const panel = 'tp-yt-paper-dialog[role="dialog"]';
  return page.locator(
    `${host} > ${panel}:visible, ${host}:visible:not(:has(> ${panel}))`,
  );
}
// Only an explicit Auto Upload reservation permits automatic file selection.
// Do not infer the active account from a display name or a suggested account.
async function verifiedAccount(page, config) {
  const { platform, handle } = config;
  if (!permitted(platform, handle, page.url())) return false;
  const url = new URL(page.url());
  if (platform === "youtube") {
    if (
      !/^UC[\w-]{22}$/.test(handle) ||
      (await youtubeWizard(page).count()) !== 1
    )
      return false;
    const channels = await page
      .locator(
        'ytcp-navigation-drawer #overlay-link-to-youtube[href*="/channel/"]',
      )
      .evaluateAll((links) => links.map((link) => link.pathname.split("/")[2]));
    return channels.every((channel) => channel === handle);
  }
  if (platform === "facebook" && url.hostname === "business.facebook.com") {
    const assets = url.searchParams.getAll("asset_id");
    if (!/^\d+$/.test(handle) || assets.length !== 1 || assets[0] !== handle)
      return false;
    // A Page may also be linked to Instagram. Never approve a selected secondary target.
    const composer = facebookComposer(page);
    if (businessEditor(page)) {
      const target = composer.getByRole("combobox", { name: fbTarget });
      if (await target.count()) {
        if (
          (await target.count()) !== 1 ||
          (await target
            .locator('[alt*="Instagram" i],[aria-label*="Instagram" i]')
            .count())
        )
          return false;
        const name = (await target.innerText())
          .replace(/[\u200b-\u200f]/g, "")
          .trim();
        if (config.name && name !== config.name) return false;
      } else if (
        await composer.locator("[role=combobox][contenteditable=true]").count()
      )
        return false;
    }
    const selected = composer.locator(
      "[aria-checked=true], [aria-pressed=true], [aria-selected=true], input:checked",
    );
    return !(await selected.evaluateAll((nodes) =>
      nodes.some((node) => {
        const label = [
          node.getAttribute("aria-label"),
          node.textContent,
          node.closest("label")?.textContent,
          ...Array.from(
            node.querySelectorAll("[aria-label], img[alt]"),
            (e) => e.getAttribute("aria-label") || e.alt,
          ),
        ].join(" ");
        return /instagram/i.test(label);
      }),
    ));
  }
  const selector =
    platform === "tiktok"
      ? 'header a[href^="/@"], a[data-e2e="profile-icon"], [data-e2e="profile-icon"] a, a[data-e2e="nav-profile"], [data-e2e="user-avatar"] a'
      : '[role=banner] a[aria-label="Your profile"],[role=banner] a[aria-label="โปรไฟล์ของคุณ"],[role=banner] a[data-testid="profile-link"]';
  const handles = await page
    .locator(selector)
    .evaluateAll((anchors) =>
      anchors
        .filter(
          (a) => a.getClientRects().length && a.origin === location.origin,
        )
        .map((a) =>
          a.pathname === "/profile.php"
            ? new URL(a.href).searchParams.get("id")
            : decodeURIComponent(a.pathname)
                .replace(/^\/@?/, "")
                .replace(/\/$/, ""),
        ),
    );
  return (
    handles.length > 0 &&
    handles.every((v) => v && v.toLowerCase() === handle.toLowerCase())
  );
}
async function automaticInput(page, config) {
  const selector = {
    youtube: "input[type=file]",
    tiktok:
      'input[type=file][accept*="video" i],input[type=file][accept*=".mp4" i]',
    facebook: fbVideo,
  }[config.platform];
  if (config.platform === "facebook") {
    const chooser = await facebookInput(page, config);
    if (chooser) return chooser;
  }
  const scope =
    config.platform === "youtube"
      ? youtubeWizard(page)
      : config.platform === "facebook"
        ? facebookComposer(page)
        : page;
  const input = scope.locator(selector);
  await input.first().waitFor({ state: "attached", timeout: 20000 });
  if ((await input.count()) !== 1) throw Error("input");
  if (!(await verifiedAccount(page, config))) throw Error("account");
  const element = await input.elementHandle();
  return {
    page: () => page,
    element: () => element,
    setFiles: (file, opts) => element.setInputFiles(file, opts),
  };
}

// Only use the identified upload composer. Never click an unrelated page action.
async function publicButton(page, config) {
  if (config.platform === "youtube") {
    const wizard = youtubeWizard(page);
    if (!["KIDS", "GENERAL"].includes(config.audience)) throw Error("audience");
    const choice = wizard.locator(
      '[name="' +
        (config.audience === "KIDS"
          ? "VIDEO_MADE_FOR_KIDS_MFK"
          : "VIDEO_MADE_FOR_KIDS_NOT_MFK") +
        '"]',
    );
    await choice.click({ timeout: 12000 });
    await wizard
      .locator(
        '[name="' +
          (config.audience === "KIDS"
            ? "VIDEO_MADE_FOR_KIDS_MFK"
            : "VIDEO_MADE_FOR_KIDS_NOT_MFK") +
          '"][aria-checked=true]',
      )
      .waitFor({ timeout: 5000 });
    const visibility = wizard.locator('[name="PUBLIC"]:visible');
    for (let i = 0; i < 4 && !(await visibility.count()); i++) {
      const next = wizard
        .locator("#next-button:visible")
        .filter({ hasText: /^\s*(Next|ถัดไป)\s*$/i });
      await next.click({ timeout: 12000 });
      await visibility.waitFor({ timeout: 1500 }).catch(() => {});
    }
    await visibility.click({ timeout: 8000 });
    await wizard
      .locator('[name="PUBLIC"][aria-checked=true]')
      .waitFor({ timeout: 5000 });
    return wizard
      .locator("#done-button:visible")
      .filter({ hasText: /^\s*(Publish|เผยแพร่)\s*$/i });
  }
  const fb = config.platform === "facebook";
  const composer = fb
    ? facebookComposer(page)
    : page
        .locator('main:visible,[data-e2e="upload-container"]:visible')
        .first();
  const audience = composer
    .locator(
      fb
        ? '[aria-label="Public"],[aria-label="สาธารณะ"],[aria-label*="Audience: Public"],[aria-label*="ผู้ชม: สาธารณะ"]'
        : '[data-e2e="privacy-selector"],[data-e2e="post-privacy"],[role=combobox]',
    )
    .filter({ visible: true });
  if (fb) {
    await verifyPostOptions(composer);
    const radio = composer.getByRole("radio", {
      name: /^(?:สาธารณะ|Public)(?:\s|$)/i,
    });
    if (await radio.count()) {
      if ((await radio.count()) !== 1 || !(await radio.isChecked()))
        throw Error("visibility");
    } else await audience.waitFor({ state: "visible", timeout: 12000 });
  } else
    await audience
      .filter({ hasText: /^\s*(Everyone|Public|ทุกคน|สาธารณะ)\s*$/i })
      .waitFor({ timeout: 12000 });
  return composer.getByRole("button", {
    name: /^(Post|โพสต์|Publish|เผยแพร่)$/i,
  });
}
// Upload completion only means that Studio has the bytes. Wait for Studio's
// checks before clicking Publish, so we do not leave a pending draft behind.
function youtubeChecks(page) {
  return youtubeWizard(page)
    .locator(
      "ytcp-video-upload-progress .progress-label, #progress-label, #checks-status",
    )
    .filter({ visible: true });
}
const checksPassed =
  /^\s*(?:(?:การ)?ตรวจสอบเสร็จ(?:สมบูรณ์|แล้ว)?[.\s·–-]*ไม่พบปัญหา|checks complete(?:d)?[.\s·–-]*no issues found)[.!\s]*$/i;
async function waitForYoutubeChecks(page) {
  const status = youtubeChecks(page);
  const passed = status.filter({ hasText: checksPassed });
  const issue = status.filter({
    hasText:
      /^(?:การตรวจสอบเสร็จสมบูรณ์[.\s·–-]*พบปัญหา|checks complete[.\s·–-]*issues found|upload failed|อัปโหลดไม่สำเร็จ)/i,
  });
  await passed.or(issue).first().waitFor({ timeout: 1200000 });
  if ((await passed.count()) !== 1 || (await issue.count()))
    throw Error("checks");
}
// Studio shows a plain-text link in Thai as well as clickable links in some layouts.
async function youtubePost(scope) {
  const text = await scope.innerText({ timeout: 3000 });
  const urls = await scope
    .locator("a[href]")
    .evaluateAll((links) => links.map((a) => a.href));
  const labeled = text.match(
    /(?:ลิงก์(?:ของ)?วิดีโอ|video link)\s*[:：]?\s*(https:\/\/\S+)/i,
  );
  if (labeled) urls.unshift(labeled[1]);
  for (const url of urls) {
    const match = url.match(
      /^https:\/\/(?:youtu\.be\/|(?:www\.)?youtube\.com\/(shorts\/|watch\?v=))([\w-]{11})(?:[?&#]|$)/,
    );
    if (match)
      return {
        id: match[2],
        url: "https://www.youtube.com/" + (match[1] || "watch?v=") + match[2],
      };
  }
}
// A redirect to Planner only acknowledges submission. Read the Page's Published
// grid and follow the matching Reel. The grid's post ID is not the public Reel ID.
function facebookStamp(at) {
  const date = new Date(at);
  const timeZone = "Asia/Bangkok";
  const day = date.toLocaleDateString("th-TH", {
    day: "numeric",
    month: "long",
    timeZone,
  });
  return (
    day +
    " " +
    date.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone,
    })
  );
}
async function facebookReceipt(page, config, cmd, started) {
  if (!(await verifiedAccount(page, config))) throw Error("account");
  const grid = page.getByRole("grid", {
    name: /^(โพสต์ที่เผยแพร่แล้ว|Published posts)$/i,
  });
  await grid.waitFor({ timeout: 15000 });
  if (
    !(await verifiedAccount(page, config)) ||
    !(await page
      .getByRole("tab", { name: /^(เผยแพร่แล้ว|Published)$/i, selected: true })
      .count())
  )
    throw Error("account");
  const rows = grid
    .getByRole("row")
    .filter({ hasText: cmd.title })
    .filter({ has: page.getByRole("img", { name: "Facebook", exact: true }) });
  const normalize = (s) =>
    s
      .replace(/[\u200b-\u200f]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const expected = normalize(cmd.title + " " + cmd.caption);
  const matches = [];
  for (const row of await rows.all()) {
    const fields = row.getByRole("gridcell");
    if (
      (await fields.count()) < 3 ||
      !normalize(await fields.nth(1).innerText()).includes(expected)
    )
      continue;
    if (
      config.name &&
      (await row.getByText(config.name, { exact: true }).count()) !== 1
    )
      continue;
    const stamp = normalize(await fields.nth(2).innerText());
    if (
      !Array.from({ length: 12 }, (_, i) =>
        facebookStamp(started + (i - 1) * 60000),
      ).includes(stamp)
    )
      continue;
    matches.push(row);
  }
  if (!matches.length) return null;
  if (matches.length !== 1) throw Error("ambiguous");
  const row = matches[0];
  const postId = (
    await row.getByRole("checkbox").getAttribute("aria-label")
  )?.match(/\bID\s+(\d+)$/i)?.[1];
  if (!postId || !(await verifiedAccount(page, config))) throw Error("receipt");
  await row.getByText(cmd.title, { exact: false }).click({ timeout: 5000 });
  const view = page.getByRole("button", {
    name: /^(?:ดูคลิป Reels\s*บน Facebook|View reel on Facebook)$/i,
  });
  await view.waitFor({ timeout: 15000 });
  const url = new URL(page.url());
  if (
    !/^\/latest\/insights\/object_insights\/?$/.test(url.pathname) ||
    url.searchParams.get("content_id") !== postId ||
    !(await verifiedAccount(page, config))
  )
    throw Error("receipt");
  const [reel] = await Promise.all([
    page.waitForEvent("popup", { timeout: 10000 }),
    view.click({ timeout: 5000 }),
  ]);
  try {
    await reel.waitForURL(
      /^https:\/\/www\.facebook\.com\/reel\/\d+\/?(?:\?|$)/,
      { waitUntil: "domcontentloaded", timeout: 20000 },
    );
    await reel
      .getByText(cmd.title, { exact: false })
      .first()
      .waitFor({ state: "attached", timeout: 12000 });
    const link = new URL(reel.url());
    if (
      link.origin !== "https://www.facebook.com" ||
      !/^\/reel\/\d+\/?$/.test(link.pathname)
    )
      throw Error("receipt");
    return link.origin + link.pathname.replace(/\/?$/, "/");
  } finally {
    await reel.close().catch(() => {});
  }
}

async function waitForFacebookReceipt(page, config, cmd, started) {
  const listing = await page.context().newPage();
  try {
    for (const delay of [5000, 10000, 15000, 25000, 35000, 45000]) {
      await listing.waitForTimeout(delay);
      await listing.goto(
        "https://business.facebook.com/latest/posts?asset_id=" + config.handle,
        { waitUntil: "domcontentloaded", timeout: 25000 },
      );
      const link = await facebookReceipt(listing, config, cmd, started);
      if (link) return link;
    }
    throw Error("receipt");
  } finally {
    await listing.close().catch(() => {});
  }
}
function facebookVideo(scope) {
  return scope.getByRole("button", {
    name: /^(ลบวิดีโอ|Delete video|Remove video)$/i,
  });
}
async function waitForFacebookVideo(page, config) {
  const composer = facebookComposer(page);
  const attached = facebookVideo(composer);
  await attached.waitFor({ state: "visible", timeout: 300000 });
  await composer
    .getByRole("heading", { name: /^(กำลังประมวลผลสื่อ|Processing media)$/i })
    .waitFor({ state: "hidden", timeout: 300000 });
  const submit = await publicButton(page, config);
  await submit
    .and(page.locator(":not([disabled]):not([aria-disabled=true])"))
    .waitFor({ state: "visible", timeout: 120000 });
  if (!(await verifiedAccount(page, config)) || (await attached.count()) !== 1)
    throw Error("account");
}

async function publish(page, config, emit, cmd, fullFacebook) {
  if (!config.auto || !(await verifiedAccount(page, config)))
    throw Error("account");
  const submit = await publicButton(page, config);
  await submit.waitFor({ state: "visible", timeout: 20000 });
  if ((await submit.count()) !== 1 || !(await verifiedAccount(page, config)))
    throw Error("account");
  const youtube = config.platform === "youtube";
  const expected = youtube ? await youtubePost(youtubeWizard(page)) : null;
  if (
    youtube &&
    (!expected ||
      (await youtubeChecks(page).filter({ hasText: checksPassed }).count()) !==
        1)
  )
    throw Error("checks");
  const done = youtube
    ? page
        .locator(
          'ytcp-dialog tp-yt-paper-dialog[role="dialog"],ytcp-video-share-dialog [role="dialog"],ytcp-video-share-dialog,ytcp-dialog [role="dialog"],[role="dialog"]:not(:has(#done-button))',
        )
        .filter({
          has: page.getByText(
            /^(?:Video published|Your video has been published|วิดีโอที่เผยแพร่|เผยแพร่วิดีโอแล้ว|เผยแพร่วิดีโอเรียบร้อยแล้ว|เผยแพร่วิดีโอสำเร็จแล้ว|เผยแพร่แล้ว|Video successfully published|Short published|เผยแพร่ Short แล้ว)[.!]?$/i,
          ),
        })
    : page
        .locator(
          'ytcp-video-share-dialog, [role="alert"], [role="status"], [data-e2e="publish-success"], [role="dialog"]',
        )
        .filter({
          hasText:
            /(?:^|\n)(?:Video published|Your video has been published|เผยแพร่วิดีโอแล้ว|เผยแพร่วิดีโอเรียบร้อยแล้ว|Post published|Your post is now live|Your video has been posted|Video posted|โพสต์แล้ว|เผยแพร่โพสต์แล้ว|โพสต์วิดีโอแล้ว)(?:[.!\s]|$)/i,
        });
  if (await done.filter({ visible: true }).count())
    throw Error("old confirmation");
  if (
    (await submit.getAttribute("aria-disabled")) === "true" ||
    !(await submit.isEnabled())
  )
    throw Error("not ready");
  if (fullFacebook) {
    const scope = facebookComposer(page);
    const normalize = (s) => s.replace(/\s+/g, " ").trim();
    if (
      (await facebookVideo(scope).count()) !== 1 ||
      normalize(await scope.locator(fbEditor).innerText()) !==
        normalize(cmd.title + " " + cmd.caption)
    )
      throw Error("metadata");
    await verifyPostOptions(scope);
    if (!(await verifiedAccount(page, config))) throw Error("account");
  }
  const started = Date.now();
  emit(
    "PUBLISHING",
    "กำลังเผยแพร่สาธารณะและรอการยืนยันจากเว็บไซต์",
    expected?.url || "",
  );
  await submit.click({ timeout: 10000 });
  if (fullFacebook) {
    await page.waitForURL(
      /^https:\/\/business\.facebook\.com\/latest\/(?:content_calendar|posts|home)(?:\/|\?|$)/,
      { waitUntil: "domcontentloaded", timeout: 60000 },
    );
    if (!(await verifiedAccount(page, config))) throw Error("account");
    const link = await waitForFacebookReceipt(page, config, cmd, started).catch(
      () => {
        throw Error("facebook receipt");
      },
    );
    emit(
      "PUBLISHED",
      "ตรวจพบคลิปในรายการที่เผยแพร่แล้วและยืนยันลิงก์ Facebook Reel แล้ว",
      link,
    );
    return;
  }
  const confirmation = done.filter({ visible: true }).first();
  await confirmation.waitFor({ state: "visible", timeout: 60000 });
  if (!origins[config.platform].includes(new URL(page.url()).origin))
    throw Error("origin");
  if (config.platform === "facebook" && !(await verifiedAccount(page, config)))
    throw Error("account");
  if (youtube) {
    if (!permitted("youtube", config.handle, page.url()))
      throw Error("account");
    let published;
    for (let i = 0; i < 10 && !published; i++) {
      published = await youtubePost(confirmation);
      if (!published) await page.waitForTimeout(300);
    }
    if (published?.id !== expected.id) throw Error("unverified link");
    emit("PUBLISHED", "YouTube Studio ยืนยันการเผยแพร่แล้ว", published.url);
    return;
  }
  const links = await confirmation
    .locator("a[href]")
    .evaluateAll((as) => as.map((a) => a.href));
  const link = links.find((h) =>
    /^https:\/\/(?:youtu\.be\/[-\w]+|(?:www\.)?youtube\.com\/(?:watch\?v=|shorts\/)|(?:www\.)?facebook\.com\/(?:reel\/|[^/]+\/(?:posts|videos)\/)|(?:www\.)?tiktok\.com\/@[^/]+\/video\/)/.test(
      h,
    ),
  );
  emit("PUBLISHED", "เว็บไซต์ยืนยันการเผยแพร่แล้ว", link || "");
}

async function run(
  config,
  commands,
  emit,
  launch = async (profile) =>
    chromium.launchPersistentContext(profile, {
      headless: false,
      channel: "chrome",
      viewport: null,
      acceptDownloads: false,
    }),
) {
  let ctx,
    choice,
    busy = false,
    closed = false;
  const close = async () => {
    if (ctx && !closed) await ctx.close().catch(() => {});
  };
  try {
    ctx = await launch(config.profile);
    ctx.on("close", () => {
      closed = true;
      commands.close();
    });
    const listen = (page) => {
      page.on("filechooser", async (file) => {
        if (busy || choice || config.auto) return;
        try {
          if (!(await validChooser(file, config))) {
            emit(
              "FAILED",
              "หน้าหรือช่องไม่ตรงกับปลายทาง หรือช่องนี้ไม่รับวิดีโอ",
            );
            await close();
            return;
          }
          choice = file;
          emit("READY", "ตรวจบัญชีใน Chrome แล้วกลับมายืนยันส่งไฟล์");
        } catch {
          emit("FAILED", "ตรวจหน้าต่างเลือกไฟล์ไม่ได้");
          await close();
        }
      });
    };
    ctx.on("page", listen);
    for (const p of ctx.pages()) listen(p);
    const page = ctx.pages()[0] || (await ctx.newPage());
    emit(
      "CHOOSE",
      config.auto
        ? "ตรวจบัญชีและช่องแนบไฟล์อัตโนมัติ"
        : "เข้าสู่ระบบและกดเลือกไฟล์วิดีโอใน Chrome แล้วกลับมาที่นี่",
    );
    await page
      .goto(destination(config.platform, config.handle), {
        waitUntil: "domcontentloaded",
        timeout: 45000,
      })
      .catch(() => {});
    if (config.auto) {
      try {
        choice = await automaticInput(page, config);
        if (!(await validChooser(choice, config))) throw Error("input");
        emit("READY", "ยืนยันปลายทางแล้ว กำลังตรวจไฟล์");
      } catch (error) {
        const mismatch =
          error.message === "account" ||
          !permitted(config.platform, config.handle, page.url());
        let message =
          "ไม่พบช่องเลือกไฟล์วิดีโอที่พร้อมใช้งาน ยังไม่ได้ส่งไฟล์ ลองใหม่ได้";
        if (mismatch)
          message =
            "ยืนยันช่องปลายทางไม่ได้ ยังไม่ได้ส่งไฟล์ โปรดตรวจบัญชีที่เข้าสู่ระบบ";
        else if (config.platform === "facebook") {
          if (error.message === "extra")
            message =
              "พบการแชร์เพิ่มเติม การตั้งเวลา หรือโปรโมทใน Facebook จึงยังไม่ส่งไฟล์";
          else if (!businessEditor(page))
            message =
              "เปิดหน้าสร้างโพสต์ของเพจไม่ได้ ตรวจสิทธิ์ใน Meta Business Suite ยังไม่ได้ส่งไฟล์";
          else
            message =
              "ไม่พบช่องเพิ่มวิดีโอในหน้าสร้างโพสต์ Facebook ตรวจหน้าต่างที่เปิดค้างไว้ ยังไม่ได้ส่งไฟล์";
        }
        emit("FAILED", message);
        return;
      }
    }
    for await (const cmd of commands) {
      if (cmd.close) break;
      if (!cmd.attach || busy || !choice) continue;
      busy = true;
      const target = choice.page();
      try {
        if (!(await validChooser(choice, config))) throw Error("destination");
        if (config.auto && !(await verifiedAccount(target, config)))
          throw Error("account");
        const launchUrl = target.url();
        const success = target
          .locator(
            '[role="status"], [role="alert"], [aria-live], ytcp-video-upload-progress, ytcp-uploads-dialog #progress-label, [data-e2e="upload-status"]',
          )
          .filter({
            hasText:
              /^(Upload complete|Upload completed|Video uploaded successfully|อัปโหลดเสร็จสมบูรณ์|อัปโหลดวิดีโอเรียบร้อยแล้ว)$/i,
          });
        const ready = target
          .locator(
            'ytcp-video-upload-progress,ytcp-uploads-dialog #progress-label,[role=status],[role=alert],[data-e2e="upload-status"],[data-e2e="upload-success"]',
          )
          .filter({
            hasText:
              /^\s*(?:upload complete(?:d)?|checks complete(?:d)?|(?:video )?uploaded successfully|อัปโหลดเสร็จ(?:สมบูรณ์|แล้ว)?|อัปโหลดสำเร็จ|(?:การ)?ตรวจสอบเสร็จ(?:สมบูรณ์|แล้ว)?|อัปโหลดวิดีโอเรียบร้อยแล้ว)(?:[.!\s]|$)/i,
          });
        const youtube = config.platform === "youtube";
        const fullFacebook =
          config.auto &&
          config.platform === "facebook" &&
          businessEditor(target) &&
          (await facebookComposer(target)
            .getByRole("combobox", { name: fbTarget })
            .count()) === 1;
        if (
          fullFacebook &&
          (await facebookVideo(facebookComposer(target)).count())
        )
          throw Error("stale upload status");
        const preexisting = await success.count();
        if (
          config.auto &&
          (preexisting ||
            (await ready.filter({ visible: true }).count()) ||
            (youtube &&
              (await youtubeChecks(target)
                .filter({ hasText: checksPassed })
                .count())))
        )
          throw Error("stale upload status");
        if (target.url() !== launchUrl) throw Error("navigation");
        await choice.setFiles(cmd.attach, { timeout: 30000 });
        emit("ATTACHED", "แนบ MP4 แล้ว กำลังเตรียมข้อความ");
        if (fullFacebook) await waitForFacebookVideo(target, config);
        const filled = await fillMetadata(
          target,
          config.platform,
          cmd.title,
          cmd.caption,
        );
        if (config.auto) {
          if (!filled) throw Error("metadata");
          if (youtube) {
            emit(
              "ATTACHED",
              "ส่งไฟล์แล้ว รอ YouTube ตรวจลิขสิทธิ์และหลักเกณฑ์ชุมชนก่อนเผยแพร่",
            );
            try {
              await waitForYoutubeChecks(target);
            } catch {
              emit(
                "CHECK",
                "YouTube ยังไม่ยืนยันว่าผ่านการตรวจ โปรดดูผลในฉบับร่าง ระบบจะไม่ส่งไฟล์ซ้ำ",
              );
              return;
            }
          } else if (fullFacebook) {
            emit(
              "ATTACHED",
              "วิดีโอพร้อมแล้ว กำลังตรวจเพจและข้อความก่อนเผยแพร่",
            );
            await target.waitForTimeout(750);
          } else {
            emit("ATTACHED", "กรอกข้อความแล้ว กำลังรอให้แพลตฟอร์มพร้อมเผยแพร่");
            await ready
              .filter({ visible: true })
              .first()
              .waitFor({ timeout: 600000 });
          }
          await publish(target, config, emit, cmd, fullFacebook);
          return;
        }
        const studioLink = youtube
          ? await youtubePost(youtubeWizard(target)).catch(() => null)
          : null;
        emit(
          "ATTACHED",
          filled
            ? "กรอกข้อความแล้ว ตรวจสอบผลและกดเผยแพร่เองใน Chrome"
            : "ตรวจสอบข้อความใน Chrome สามารถคัดลอกจากรายละเอียดคลิปได้",
          studioLink?.url || "",
        );
        if (!preexisting)
          success
            .first()
            .waitFor({ state: "visible", timeout: 600000 })
            .then(() => {
              if (
                target.url() === launchUrl &&
                permitted(config.platform, config.handle, target.url())
              )
                emit(
                  "UPLOADED",
                  "หน้าเว็บแจ้งว่าอัปโหลดเสร็จแล้ว ยังไม่ยืนยันการเผยแพร่",
                );
            })
            .catch(() => {});
      } catch (error) {
        if (
          config.auto &&
          config.platform === "facebook" &&
          error.message === "facebook receipt"
        ) {
          emit(
            "CHECK",
            "กดเผยแพร่แล้ว แต่ยังยืนยันลิงก์ Reel ไม่ได้ ตรวจรายการที่เผยแพร่แล้วใน Meta Business Suite ก่อน ระบบจะไม่ส่งซ้ำ",
          );
          return;
        }
        emit(
          "CHECK",
          config.auto
            ? "ยืนยันการเผยแพร่ไม่ได้ ตรวจช่องและฉบับร่างก่อนดำเนินการต่อ ระบบจะไม่ส่งซ้ำ"
            : "ตรวจผลใน Chrome ก่อนส่งซ้ำ อาจเปลี่ยนหน้า กรอกข้อมูลไม่ได้ หรือไฟล์ถูกปฏิเสธ",
        );
        if (config.auto) return;
      }
    }
  } finally {
    await close();
  }
}
module.exports = {
  destination,
  permitted,
  validChooser,
  fillMetadata,
  verifiedAccount,
  run,
};
if (require.main === module) {
  const lines = readline.createInterface({ input: process.stdin });
  const emit = (state, detail, url = "") =>
    process.stdout.write(JSON.stringify({ state, detail, url }) + "\n");
  const input = lines[Symbol.asyncIterator]();
  async function* messages() {
    for await (const line of input) yield JSON.parse(line);
  }
  const commands = messages();
  commands.close = () => {
    lines.close();
    process.stdin.pause();
  };
  (async () => {
    const config = (await commands.next()).value;
    await run(config, commands, emit);
  })()
    .catch(() =>
      emit(
        "FAILED",
        "เปิด Chrome ไม่ได้ ตรวจโปรไฟล์เดิม หน้าจอ และ Playwright",
      ),
    )
    .finally(() => {
      commands.close();
      process.exitCode = 0;
    });
}
