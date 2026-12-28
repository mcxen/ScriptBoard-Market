// 必应壁纸：必应每日图片，两页共 16 张（去重），来自 bing.com（无需 key）。
// 图片在卡片里轮播，每张都会缓存到本机并保留历史；每张可以打开来源页或复制链接。
// 语言：meta({lang}) 和 render(ctx) 都带 lang（"zh" 或 "en"）。
// Language: meta({lang}) and render(ctx) both get lang ("zh" or "en").
let EN = false;
const t = (zh, en) => (EN ? en : zh);

export function meta(a) {
  EN = !!a && a.lang === "en";
  return {
    name: t("必应壁纸", "Bing wallpapers"),
    description: t("必应每日图片，可以翻看、收集和打开来源", "Bing's daily pictures: browse, keep, open the source"),
    version: "1.2.2",
    platforms: ["desktop", "mobile"],
    needs: ["network"],
    icon: "sun",
    sources: {
      // Two pages of eight: the archive's idx is the first picture of each page.
      bing: {
        url: "https://www.bing.com/HPImageArchive.aspx?format=js&n=8&pid=hp&uhd=1&uhdwidth=3840&uhdheight=2160&mkt=zh-CN",
        paging: { param: "idx", start: 0, step: 8, pages: 2, items: "images" },
      },
    },
  };
}

// The picture's id, from its address: the OHR name, or its date.
function idOf(i) {
  const m = /OHR\.([^_&./]+)/i.exec(String(i.urlbase || i.url || ""));
  return m ? m[1] : String(i.startdate || i.url || "");
}

// The copyright text without its credit in brackets: "Hill (© Someone)" is "Hill".
function titleOf(i) {
  const c = String(i.copyright || "").trim();
  return c.replace(/\s*\([^()]*(?:©|\bc\b)[^()]*\)\s*$/i, "").trim() || idOf(i);
}

// A date in the archive's form, 20261119, as 2026-11-19.
function dateOf(i) {
  const d = String(i.startdate || "");
  return d.length === 8 ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6, 8) : d;
}

export function render(ctx) {
  EN = ctx.lang === "en";
  const title = t("必应壁纸", "Bing wallpapers");
  const src = ctx.sources && ctx.sources.bing;
  if (!src || src.error || !Array.isArray(src)) {
    const why = src && src.error ? String(src.error) : t("无数据", "no data");
    return {
      title: title,
      icon: "sun",
      big: "--",
      sub: t("未能取到图片：", "Could not fetch pictures: ") + why,
      lines: [t("请检查网络后刷新", "Check the network and refresh")],
      chart: null,
      images: [],
      layout: { title: "show" },
    };
  }
  const seen = {};
  const images = [];
  for (const i of src) {
    // Defensive: a malformed feed may contain null/string entries.
    if (!i || typeof i !== "object") continue;
    const id = idOf(i);
    if (!id || seen[id] || !i.urlbase) continue;
    seen[id] = true;
    const page = i.copyrightlink ? "https://www.bing.com" + i.copyrightlink : "";
    images.push({
      url: "https://www.bing.com" + i.urlbase + "_1920x1080.jpg",
      caption: [dateOf(i), titleOf(i)].filter((x) => x).join("  "),
      source: page,
    });
  }
  const total = images.length;
  if (total === 0) {
    // A successful feed that yielded no usable images must not show a naked 0.
    return {
      title: title,
      icon: "sun",
      big: "--",
      sub: t("暂无可展示的壁纸", "No wallpapers available right now"),
      lines: [t("Bing 图片源可能暂时不可用，稍后刷新试试", "The Bing feed may be temporarily unavailable; refresh later")],
      chart: null,
      images: [],
      layout: { title: "show" },
    };
  }
  const idx = (((ctx.page || 0) % total) + total) % total;
  const cur = images[idx];
  const actions = [];
  if (cur) {
    actions.push({ id: "save", label: t("保存", "Save"), icon: "download", action: "save_image" });
    if (ctx.platform && ctx.platform.kind === "mobile") {
      actions.push({ id: "share", label: t("分享", "Share"), action: "share_image" });
    }
    if (cur.source) {
      actions.push({ id: "source", label: t("打开来源", "Open source"), icon: "globe", action: "open_url:" + cur.source });
    }
    actions.push({ id: "copy", label: t("复制链接", "Copy link"), icon: "copy", action: "copy:" + cur.url });
  }
  return {
    title: title,
    icon: "sun",
    big: String(total),
    sub: t("共 " + total + " 张每日壁纸，拖拽或点击翻看", total + " daily pictures, swipe or click to browse"),
    lines: [],
    chart: null,
    images: images,
    pager: {
      total: total,
      index: idx,
      label: cur.caption,
      showProgress: true,
      drag: true,
      wrap: true,
    },
    actions: actions,
    layout: { title: "show" },
  };
}
