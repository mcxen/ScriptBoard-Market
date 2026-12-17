import { escape, origin, palette, previewFile, qrSVG, revision, guide } from "./art.js";

export function page(widget, en) {
  const tr = (zh, english) => en ? english : zh;
  const id = widget.id;
  const url = `${origin}/w/${id}/`;
  const cover = `${url}cover.png?v=${revision(widget)}`;
  const name = escape(widget.name);
  const isBar = widget.kind === "bar";
  const kind = isBar ? tr("菜单栏组件", "Menu bar widget") : tr("桌面卡片", "Dashboard card");
  const intro = escape(widget.description || kind);
  const light = previewFile(widget) || previewFile(widget, true);
  const dark = previewFile(widget, true);
  const preview = file => `./${file}?v=${revision(widget)}`;
  const dual = dark && light !== dark;
  const [base, tint, accent] = palette(widget);
  const link = `scriptboard://widget/${id}`;
  const permissions = (Array.isArray(widget.permissions) ? widget.permissions : []).map(escape);
  const download = tr("下载盯盯板", "Download ScriptBoard");
  const platforms = ["macOS", "Windows x64", "Windows ARM64", "Linux x64", "Linux ARM64", ...isBar ? [] : ["Android"]];
  const choices = platforms.map(platform => `<a href="https://github.com/mcxen/ScriptBoard/releases/latest" data-package="${platform.toLowerCase().replace(" ", "-")}">${platform} ↓</a>`).join("");
  return `<!doctype html><html lang="${en ? "en" : "zh-CN"}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name} · ScriptBoard</title>
<link rel="canonical" href="${url}"><meta name="description" content="${intro}">
<meta property="og:type" content="website"><meta property="og:site_name" content="ScriptBoard">
<meta property="og:url" content="${url}"><meta property="og:title" content="${name} · ${kind}">
<meta property="og:description" content="${intro}"><meta property="og:image" content="${cover}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/png"><meta property="og:image:alt" content="${name}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${cover}">
<meta name="twitter:title" content="${name} · ScriptBoard"><meta name="twitter:description" content="${intro}">
<link rel="stylesheet" href="../../share.css"><script defer src="../../share.js?v=2"></script>
</head>
<body data-kind="${isBar ? "bar" : "js"}" style="--base:${base};--tint:${tint};--accent:${accent}">
<header><a class="logo" href="${guide(id)}"><i></i>ScriptBoard</a>
<nav><a class="market-link" href="${origin}/">${tr("浏览全部组件", "Browse all widgets")}</a><a href="${en ? "./" : "./en.html"}" lang="${en ? "zh" : "en"}">${en ? "中文" : "EN"}</a>
<button data-dialog="share"><svg viewBox="0 0 24 24" height="17" width="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V2M7 7l5-5 5 5M5 10H3v11h18V10h-2"/></svg>${tr("分享", "Share")}</button></nav></header>
<main>
<section class="stage">
  ${light ? `<img id="preview" src="${preview(light)}" alt="${name} · ${tr("效果预览", "Preview")}" ${dual ? `data-light="${preview(light)}" data-dark="${preview(dark)}"` : ""}>` : ""}
  <img id="cover" ${light ? 'hidden loading="lazy"' : ""} src="./cover.png?v=${revision(widget)}" alt="${name}">
  <div class="caption"><span>${light ? tr("效果预览", "Widget preview") : tr("组件封面", "Widget cover")}</span>
  ${dual ? `<button id="theme" aria-pressed="false">${tr("查看深色", "Dark preview")}</button>` : ""}</div>
</section>
<section class="info">
  <div class="meta">${kind} <span> / </span> ${escape(widget.author)} <span> · </span> v${escape(widget.version)}</div>
  <h1>${name}</h1>
  <p class="intro">${intro}</p>
  <div id="desktop">
    <a class="primary" id="install" href="${link}">${tr("在盯盯板中打开", "Open in ScriptBoard")} <span>↗</span></a>
    <div class="download"><a id="download" href="https://github.com/mcxen/ScriptBoard/releases/latest" target="_blank" rel="noopener">${download}</a>
    <button data-dialog="platforms">${tr("其他系统", "Other platforms")}</button></div>
  </div>
  <div id="mobile" hidden>
    <button class="primary" id="send">${tr("发送到电脑", "Send to computer")} ↗</button>
    <p>${tr("请在电脑上打开链接，安装此组件。", "Open this link on a computer to install.")}</p>
  </div>
  <div class="guide">
    <h2>${tr("安装与使用", "Get started")}</h2>
    <p><b>1</b>${tr("在盯盯板的「社区」搜索组件名，确认权限后点「安装」。", "Search for this widget in Community, review its permissions and select Install.")}</p>
    <p><b>2</b>${isBar ? tr("点「查看」，开启菜单栏开关，按需授权。", "Select View, enable the menu bar and grant access as needed.") : tr("点「查看」，按需配置并添加到首页。", "Select View, configure the card and add it to Home.")}</p>
    <button data-copy="name">${tr("复制组件名", "Copy name")}</button>
    <details id="fallback"><summary>${tr("没有自动打开？", "Didn't open?")}</summary>
      <p>${tr("旧版盯盯板请按上面的步骤安装。若使用聊天应用内置浏览器，也可以在系统浏览器重试。", "Follow the steps above for older versions, or reopen this page in your system browser.")}</p>
    </details>
  </div>
  <details class="more"><summary>${tr("来源与权限", "Source and permissions")}</summary>
    <p>${tr("社区作者提供。请在安装前核对源码和权限。", "Community widget. Review code and permissions before installing.")}</p>
    ${permissions.length ? `<p>${tr("市场标记", "Market labels")} · ${permissions.join(" · ")}</p>` : ""}
    <a href="https://github.com/mcxen/ScriptBoard-Market/tree/main/widgets/${id}" rel="noopener noreferrer" target="_blank">${tr("查看源码", "View source")} ↗</a>
  </details>
</section></main>
<footer><a href="${guide(id)}">${tr("GitHub 安装说明", "GitHub installation guide")} ↗</a><span>${tr("免费 · 开源 · 无需注册", "Free · Open source · No account required")}</span></footer>
<dialog id="platforms"><form method="dialog"><button aria-label="${tr("关闭", "Close")}">×</button></form>
<h2>${download}</h2><p>${tr("安装后回到此页，点击「在盯盯板中打开」。", "After installing, return here and choose Open in ScriptBoard.")}</p>
<div class="choices">${choices}<a href="https://github.com/mcxen/ScriptBoard/releases/latest">${tr("所有安装包", "All packages")} ↗</a></div></dialog>
<dialog id="share"><form method="dialog"><button aria-label="${tr("关闭", "Close")}">×</button></form>
<h2>${tr("分享组件", "Share widget")}</h2><div class="qr">${qrSVG(id)}</div>
<input readonly aria-label="${tr("分享链接", "Share link")}" value="${guide(id)}">
<div class="choices"><button data-copy="url">${tr("复制链接", "Copy link")}</button><button data-copy="text">${tr("复制文案", "Copy text")}</button>
<a href="./poster.png" download="${id}.png">${tr("保存海报", "Save poster")} ↓</a><button id="native">${tr("系统分享", "Share…")}</button></div>
<small role="status"></small></dialog>
<div id="status" role="status"></div></body></html>`;
}
