// A fixed, read-only MCP browser_evaluate function. Inspect only account management UI.
() => {
  const host = location.hostname,
    path = location.pathname;
  const all = (root, selector) => Array.from(root.querySelectorAll(selector));
  const visible = (el) => el && el.getClientRects().length > 0;
  const text = (el) =>
    (
      el?.innerText ||
      el?.getAttribute("aria-label") ||
      el?.getAttribute("alt") ||
      ""
    ).trim();
  const rows = [];
  if (
    location.protocol !== "https:" ||
    ![
      "studio.youtube.com",
      "www.youtube.com",
      "www.tiktok.com",
      "www.facebook.com",
      "accounts.google.com",
    ].includes(host)
  )
    return { status: "UNAVAILABLE", rows };
  function add(name, handle) {
    name = name?.trim();
    handle = handle?.trim().replace(/^@/, "");
    if (
      !name ||
      !handle ||
      (name.includes("@") && name.indexOf("@") > 0) ||
      name.length > 100 ||
      handle.length > 100
    )
      return;
    if (!rows.some((r) => r.handle === handle)) rows.push({ name, handle });
  }
  if (
    host === "accounts.google.com" ||
    /^\/(login|checkpoint|recover|auth)(\.php|\/|$)/.test(path) ||
    all(
      document,
      'input[type=password],form[action*="/login"] input[name=email]',
    ).some(visible)
  )
    return { status: "LOGIN", rows };
  if (host === "studio.youtube.com") {
    if (all(document, 'a[href="?approve_browser_access=true"]').some(visible))
      return { status: "UNSUPPORTED", rows, host };
    const id = path.match(/^\/channel\/(UC[\w-]{22})(?:\/|$)/)?.[1];
    const label = document.querySelector(
      "ytcp-navigation-drawer #entity-name, ytcp-navigation-drawer #channel-name, #channel-header #channel-name, ytcp-entity-page #entity-name",
    );
    if (id && visible(label)) add(text(label), id);
  } else if (
    host === "www.youtube.com" &&
    ["/channel_switcher", "/account"].includes(path)
  ) {
    // YouTube redirects the switcher to /account. Limit that page to the
    // managed-channel component so recommendations cannot become targets.
    const switcher = document.querySelector(
      "ytd-channel-switcher-page-renderer",
    );
    if (!switcher && path === "/account")
      return { status: "EMPTY", rows, host };
    for (const item of all(
      switcher || document,
      "ytd-account-item-renderer, ytd-account-channel-renderer, yt-account-item-renderer",
    ).filter(visible)) {
      const name = text(
        item.querySelector("#channel-title,#account-name,#channel-name,#title"),
      );
      const handle =
        text(item.querySelector("#channel-handle,#handle,#account-handle")) ||
        all(item, "tp-yt-paper-item-body yt-formatted-string")
          .filter(visible)
          .map(text)
          .find((s) => /^@[\p{L}\p{M}\p{N}._-]+$/u.test(s)) ||
        text(item)
          .split("\n")
          .find((s) => /^@[\p{L}\p{M}\p{N}._-]+$/u.test(s.trim()));
      const id = item
        .querySelector('a[href*="/channel/UC"]')
        ?.pathname.match(/\/channel\/(UC[\w-]{22})/)?.[1];
      add(name, id || handle);
    }
    if (
      !rows.length &&
      all(document, 'a[href*="accounts.google.com/ServiceLogin"]').some(visible)
    )
      return { status: "LOGIN", rows };
  } else if (
    host === "www.facebook.com" &&
    /^\/pages\/?$/.test(path) &&
    new URL(location.href).searchParams.get("category") === "your_pages"
  ) {
    const main = document.querySelector("[role=main],main");
    if (!main) return { status: "UNAVAILABLE", rows };
    const start =
      /^(Pages (?:you|.{1,100}) manages?|Your Pages|เพจที่.{1,100}จัดการ|เพจของคุณ)(?:\s*\(\d+\))?$/i;
    const end =
      /^(Suggested|Recommended|Discover|Page invites|Deactivated|Deleted|Inactive|Pages (?:that are )?(?:deactivated|deleted)|เพจแนะนำ|เพจที่แนะนำ|ค้นพบ|คำเชิญ|เพจที่(?:ถูก)?(?:ปิดใช้งาน|ลบ))/i;
    const heading = "h1,h2,h3,[role=heading]";
    const names = new Map(),
      controls = new Map();
    let managed = false;
    for (const node of all(main, heading + ",span,div,a[href]")) {
      if (node.tagName !== "A") {
        // The Thai section title can be plain text containing the account name.
        if (
          node.closest("a") ||
          node.querySelector("a[href]") ||
          (!node.matches(heading) &&
            !Array.from(node.childNodes).some(
              (c) => c.nodeType === 3 && c.textContent.trim(),
            ))
        )
          continue;
        const title = node.textContent
          .replace(/[\u200b-\u200f]/g, "")
          .replace(/\s+/g, " ")
          .trim();
        if (start.test(title) && visible(node)) managed = true;
        if (managed && end.test(title) && visible(node)) break;
        continue;
      }
      if (!managed || !visible(node)) continue;
      const url = new URL(node.href);
      if (
        !["https://www.facebook.com", "https://business.facebook.com"].includes(
          url.origin,
        )
      )
        continue;
      const params = url.searchParams;
      // Business Suite expects the Page asset ID, which can differ from profile.php?id.
      const asset = url.pathname.startsWith("/ad_center/")
        ? params.get("page_id")
        : url.pathname.startsWith("/latest/inbox")
          ? params.get("asset_id")
          : params.get("modal") === "composer"
            ? url.pathname.match(/^\/(\d+)\/?$/)?.[1]
            : null;
      if (/^\d+$/.test(asset)) controls.set(node, asset);
      if (url.origin !== location.origin || params.has("modal")) continue;
      const label = text(node).split("\n")[0];
      if (
        !label ||
        /^(รูปโปรไฟล์สำหรับ|profile picture (?:for|of))\s/i.test(label) ||
        node.querySelector("img,svg,[role=img]")
      )
        continue;
      const slug = url.pathname.match(/^\/([a-zA-Z0-9_.-]+)\/?$/)?.[1];
      const id = slug === "profile.php" ? params.get("id") : slug;
      if (
        !id ||
        /^(pages|watch|reel|reels|groups|events|settings|home|notifications|messages|help|marketplace|search|business|ads|friends)$/i.test(
          id,
        )
      )
        continue;
      names.set(node, { label, id });
    }
    if (!managed) return { status: "UNAVAILABLE", rows };
    for (const [node, { label, id }] of names) {
      // Never borrow a button from the next Page, or resolve conflicting IDs by order.
      let assets = new Set();
      for (let card = node.parentElement; card; card = card.parentElement) {
        if (
          Array.from(names.keys()).some(
            (other) => other !== node && card.contains(other),
          )
        )
          break;
        for (const [button, asset] of controls)
          if (card.contains(button)) assets.add(asset);
        if (card === main) break;
      }
      if (assets.size === 1) add(label, assets.values().next().value);
      else if (
        !assets.size &&
        (node.closest(heading) || node.querySelector(heading + ",strong"))
      )
        add(label, id);
    }
  } else if (
    host === "www.tiktok.com" &&
    /^\/(tiktokstudio|creator-center|upload)(\/|$)/.test(path)
  ) {
    const links = all(
      document,
      'a[data-e2e="profile-icon"], [data-e2e="profile-icon"] a, a[data-e2e="nav-profile"], header a[href^="/@"], [data-e2e="user-avatar"] a, [data-e2e="profile-link"]',
    );
    const names = all(
      document,
      'header [data-e2e="user-name"],[data-e2e="profile-name"],header [data-e2e="user-unique-id"]',
    );
    for (const a of links.filter(visible)) {
      if (a.origin !== location.origin) continue;
      const handle = a.pathname.match(/^\/@([a-zA-Z0-9_.]+)\/?$/)?.[1];
      if (handle) {
        const name = text(names.find(visible)) || text(a) || "@" + handle;
        add(
          /^(profile|view profile|โปรไฟล์|ดูโปรไฟล์)$/i.test(name)
            ? "@" + handle
            : name.split("\n")[0],
          handle,
        );
        break;
      }
    }
    if (
      !rows.length &&
      all(document, 'a[href*="/login"],[data-e2e="top-login-button"]').some(
        visible,
      )
    )
      return { status: "LOGIN", rows };
  } else return { status: "UNAVAILABLE", rows };
  return { status: rows.length ? "FOUND" : "EMPTY", rows, host };
};
