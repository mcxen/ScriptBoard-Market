import { escape, origin, previewFile, qrSVG, revision, guide } from "./art.js";

const CAT_LABELS = {
  zh: { finance: "金融", system: "系统", network: "网络", life: "生活", dev: "开发", other: "其他" },
  en: { finance: "Finance", system: "System", network: "Network", life: "Life", dev: "Developer", other: "Other" }
};

const PERM_LABELS = {
  zh: {
    network: "联网获取公开数据",
    storage: "本地保存设置",
    notifications: "发送系统通知",
    cookies: "读取登录 Cookie",
    shell: "执行本机命令",
    exec: "执行本机命令",
    "camera-preview": "调用本机摄像头预览",
    camera: "调用本机摄像头预览",
    files: "读写本地文件"
  },
  en: {
    network: "Network requests",
    storage: "Local settings storage",
    notifications: "System notifications",
    cookies: "Browser cookies",
    shell: "Run local commands",
    exec: "Run local commands",
    "camera-preview": "Local camera preview",
    camera: "Local camera preview",
    files: "Local file access"
  }
};

const SENSITIVE_PERMS = new Set(["shell", "exec", "camera-preview", "camera", "files"]);

export function page(widget, en) {
  const lang = en ? "en" : "zh";
  const tr = (zh, english) => (en ? english : zh);
  const id = widget.id;
  const url = `${origin}/w/${id}/`;
  const cover = `${url}cover.png?v=${revision(widget)}`;
  const name = escape(widget.name);
  const isBar = widget.kind === "bar";
  const windows = widget.presentation?.windows || (isBar ? ["menuBar", "panel"] : ["home"]);
  const names = {
    home: tr("首页卡片", "Home"), menuBar: tr("菜单栏", "Menu bar"), panel: tr("浮层", "Panel"),
    desktop: tr("桌面悬浮窗", "Desktop"), dock: tr("停靠面板", "Dock"), detail: tr("独立详情", "Detail")
  };
  const kind = windows.includes("home") && windows.includes("menuBar")
    ? tr("多窗口 SBA 组件", "Multi-window SBA") : windows.includes("home") ? tr("首页卡片", "Home widget") : tr("菜单栏组件", "Menu bar widget");
  const catKey = Object.hasOwn(CAT_LABELS[lang], widget.category) ? widget.category : "other";
  const category = CAT_LABELS[lang][catKey];
  const intro = escape(widget.description || kind);
  const author = escape(widget.author || tr("匿名开发者", "Community author"));
  const version = escape(widget.version || "1.0.0");

  const light = previewFile(widget) || previewFile(widget, true);
  const dark = previewFile(widget, true);
  const preview = file => `./${file}?v=${revision(widget)}`;
  const dual = Boolean(dark && light !== dark);

  const link = `scriptboard://widget/${id}`;
  const rawPerms = Array.isArray(widget.permissions) ? widget.permissions : [];
  const rawPlats = Array.isArray(widget.platforms)
    ? widget.platforms.map(p => String(p).toLowerCase()).filter(p => /^[a-z0-9-]+$/.test(p))
    : [];
  const platformsAttr = rawPlats.join(",");
  const macOnly = rawPlats.length === 1 && rawPlats[0] === "macos";

  const permLabels = rawPerms.map(p => {
    const key = String(p).toLowerCase();
    return Object.hasOwn(PERM_LABELS[lang], key) ? PERM_LABELS[lang][key] : escape(p);
  });
  const sensitiveLabels = rawPerms
    .filter(p => SENSITIVE_PERMS.has(String(p).toLowerCase()))
    .map(p => PERM_LABELS[lang][String(p).toLowerCase()] || escape(p));

  const permsSummary =
    permLabels.length === 0
      ? tr("纯离线运行，不访问网络或本机文件", "Runs offline without network or file access")
      : permLabels.join(en ? ", " : "、");

  const placementShort = windows.filter(w => Object.hasOwn(names, w)).map(w => names[w]).join(en ? ", " : "、");
  const placementCaption = windows.includes("home") && windows.includes("menuBar")
    ? tr("安装一次，即可在首页和菜单栏使用同一份配置。", "Install once and share settings across Home and the menu bar.")
    : windows.includes("home")
      ? tr("安装后可在首页调整卡片大小和位置。", "Resize and arrange the card on your Home dashboard.")
      : tr("安装后可从系统菜单栏打开面板。", "Open the panel from your system menu bar after installation.");

  const download = tr("下载盯盯板", "Download ScriptBoard");
  const platforms = [
    "macOS",
    "Windows x64",
    "Windows ARM64",
    "Linux x64",
    "Linux ARM64",
    ...(isBar ? [] : ["Android"])
  ];
  const choices = platforms
    .map(
      platform =>
        `<a href="https://github.com/mcxen/ScriptBoard/releases/latest" data-package="${platform.toLowerCase().replace(" ", "-")}">${platform} ↓</a>`
    )
    .join("");
  const catalogHref = en ? "../../en.html" : "../../";
  const sourceURL = `https://github.com/mcxen/ScriptBoard-Market/tree/main/widgets/${id}`;
  const quarantineCmd = "xattr -dr com.apple.quarantine /Applications/ScriptBoard.app";

  return `<!doctype html><html lang="${en ? "en" : "zh-CN"}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name} — ScriptBoard</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='5' fill='%23181715'/%3E%3Crect x='4' y='4' width='7' height='7' rx='1.5' fill='%23ffffff'/%3E%3Crect x='13' y='4' width='7' height='4' rx='1' fill='%23ffffff' fill-opacity='0.5'/%3E%3Crect x='13' y='10' width='7' height='10' rx='1.5' fill='%23ffffff' fill-opacity='0.85'/%3E%3Crect x='4' y='13' width='7' height='7' rx='1.5' fill='%23ffffff' fill-opacity='0.4'/%3E%3C/svg%3E">
<link rel="canonical" href="${url}"><meta name="description" content="${intro}">
<meta property="og:type" content="website"><meta property="og:site_name" content="ScriptBoard">
<meta property="og:url" content="${url}"><meta property="og:title" content="${name} — ${kind}">
<meta property="og:description" content="${intro}"><meta property="og:image" content="${cover}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/png"><meta property="og:image:alt" content="${name}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${cover}">
<meta name="twitter:title" content="${name} — ScriptBoard"><meta name="twitter:description" content="${intro}">
<link rel="stylesheet" href="../../share.css?v=2"><script defer src="../../share.js?v=3"></script>
</head>
<body data-kind="${isBar ? "bar" : "js"}" data-platforms="${platformsAttr}">
<div class="top-wrap">
  <header class="shell top">
    <a class="brand" href="${catalogHref}">
      <svg class="brand-mark" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="2.5" y="2.5" width="8.5" height="8.5" rx="1.5" fill="currentColor"/>
        <rect x="13" y="2.5" width="8.5" height="4.5" rx="1" fill="currentColor" fill-opacity="0.45"/>
        <rect x="13" y="9" width="8.5" height="12.5" rx="1.5" fill="currentColor" fill-opacity="0.82"/>
        <rect x="2.5" y="13" width="8.5" height="8.5" rx="1.5" fill="currentColor" fill-opacity="0.38"/>
      </svg>
      <span>ScriptBoard</span>
    </a>
    <nav class="top-nav">
      <a class="nav-link" href="${catalogHref}">${tr("全部组件", "All widgets")}</a>
      <a class="nav-link" href="${en ? "./" : "./en.html"}" lang="${en ? "zh" : "en"}">${en ? "中文" : "EN"}</a>
      <button type="button" class="nav-btn" data-dialog="share">${tr("分享", "Share")}</button>
    </nav>
  </header>
</div>

<main class="shell page-main">
  <div class="crumb-row">
    <a class="back-link" href="${catalogHref}">← ${tr("返回社区组件", "Back to widgets")}</a>
    <a class="source-link" href="${sourceURL}" rel="noopener noreferrer" target="_blank">${tr("查看源码", "View source")} ↗</a>
  </div>

  <div class="detail-grid">
    <section class="stage-card">
      <div class="stage-bar">
        <span class="stage-label" id="stage-label">${light ? tr("实机效果预览", "Live preview") : tr("组件封面", "Widget cover")}</span>
        ${
          dual
            ? `<div class="seg" role="group" aria-label="${tr("预览外观", "Preview appearance")}">
                <button type="button" class="seg-btn active" data-preview-theme="light" aria-pressed="true">${tr("浅色", "Light")}</button>
                <button type="button" class="seg-btn" data-preview-theme="dark" aria-pressed="false">${tr("深色", "Dark")}</button>
              </div>`
            : ""
        }
      </div>
      <div class="stage-canvas">
        ${light ? `<img id="preview" src="${preview(light)}" alt="${name} ${tr("效果预览", "preview")}" ${dual ? `data-light="${preview(light)}" data-dark="${preview(dark)}"` : ""}>` : ""}
        <img id="cover" ${light ? 'hidden loading="lazy"' : ""} src="./cover.png?v=${revision(widget)}" alt="${name}">
      </div>
      <p class="stage-caption">${widget.sample ? tr("预览使用示例数据。", "Preview uses sample data. ") : ""}${placementCaption}</p>
    </section>

    <section class="info-col">
      <div class="meta-row">
        <span>${kind}</span>
        <span>${category}</span>
        <span>${author}</span>
        <span class="ver">v${version}</span>
        ${macOnly ? `<span class="meta-flag">${tr("仅 macOS", "macOS only")}</span>` : ""}
      </div>
      <h1>${name}</h1>
      <p class="intro">${intro}</p>
      ${widget.sqlite ? `<div class="notice"><div class="notice-body">
        <strong>${tr("本地存储升级", "Local storage upgrade")}</strong>
        <p>${tr("升级会把已有状态迁移到 SQLite 并保留原文件。之后仅可回退到支持 SQLite 的版本。", "Upgrading migrates existing state to SQLite and retains the original file. Rollback requires a version with SQLite support.")}</p>
      </div></div>` : ""}

      ${
        sensitiveLabels.length
          ? `<div class="notice notice-warn">
              <div class="notice-body">
                <strong>${tr("需要敏感权限", "Elevated permissions")}: ${sensitiveLabels.join(en ? ", " : "、")}</strong>
                <p>${tr("该组件会访问本机命令、摄像头或本地文件，建议安装前先审阅源码。", "This widget accesses local commands, camera, or files. Review the source before installing.")}</p>
              </div>
              <a class="notice-link" href="${sourceURL}" rel="noopener noreferrer" target="_blank">${tr("审阅源码", "Review code")} ↗</a>
            </div>`
          : ""
      }

      <div class="install-card">
        <div id="desktop">
          <div class="install-head">
            <h2>${tr("安装到盯盯板", "Install to ScriptBoard")}</h2>
            <div class="seg" role="tablist" aria-label="${tr("安装方式", "Installation mode")}">
              <button type="button" class="seg-btn active" data-install-path="installed" aria-selected="true">${tr("已安装客户端", "Have app")}</button>
              <button type="button" class="seg-btn" data-install-path="new" aria-selected="false">${tr("还没有客户端", "Get app")}</button>
            </div>
          </div>

          <div id="path-installed" class="install-pane">
            <a class="primary-btn" id="install" href="${link}">${tr("在盯盯板中打开并安装", "Open in ScriptBoard")} ↗</a>
            <p class="install-hint">${tr("唤起客户端后将直接打开此组件的预览与确认页。", "Opens the widget preview and permission review directly in ScriptBoard.")}</p>
            <details id="fallback" class="inline-details">
              <summary>${tr("没有自动弹出？改用手动安装", "Didn't open? Install manually")}</summary>
              <div class="manual-steps">
                <div class="step-row">
                  <span class="step-text">1. ${tr("在盯盯板左侧进入「社区」，搜索组件名称：", "Open Community in ScriptBoard and search for:")}</span>
                  <button type="button" class="copy-chip" data-copy="name">${tr("复制名称", "Copy name")}</button>
                </div>
                <p class="step-text">2. ${tr("核对权限后点「安装」，从组件设置中选择展示位置。", "Review permissions, click Install and choose where to display the widget in its settings.")}</p>
              </div>
            </details>
          </div>

          <div id="path-new" class="install-pane" hidden>
            <a class="primary-btn" id="download" href="https://github.com/mcxen/ScriptBoard/releases/latest" target="_blank" rel="noopener">${download} ↓</a>
            <ol class="onboard-steps">
              <li>${tr("下载并打开盯盯板（免费、开源、无需注册账号）。", "Download and open ScriptBoard (free, open source, no account needed).")}</li>
              <li>${tr(`安装完成后回到此页切回「已安装客户端」一键安装，或在社区搜索「${name}」。`, `Return here and switch to Have app, or search for "${name}" in Community.`)}</li>
            </ol>
            <details id="macos-quarantine" class="inline-details" hidden>
              <summary>${tr("macOS 提示“无法验证开发者”时怎么处理？", "macOS says unverified developer?")}</summary>
              <div class="cmd-row">
                <code>${quarantineCmd}</code>
                <button type="button" class="copy-chip" data-copy="quarantine">${tr("复制命令", "Copy")}</button>
              </div>
            </details>
            <div class="alt-row">
              <button type="button" class="text-btn" data-dialog="platforms">${tr("查看其他系统安装包", "Other platforms")}</button>
              <button type="button" class="text-btn" data-copy="name">${tr("复制组件名", "Copy name")}</button>
            </div>
          </div>
        </div>

        <div id="mobile" hidden>
          <div class="notice notice-warn notice-inline">
            <div class="notice-body">
              <strong id="mobile-title">${tr("当前设备暂不支持直接安装", "Not supported on this device")}</strong>
              <p id="mobile-reason">${tr("请在兼容的电脑上打开此链接安装该组件。", "Open this link on a compatible computer to install this widget.")}</p>
            </div>
          </div>
          <button type="button" class="primary-btn" id="send">${tr("发送到电脑", "Send to computer")} ↗</button>
          <div class="alt-row">
            <button type="button" class="text-btn" data-copy="url">${tr("复制页面链接", "Copy link")}</button>
            <button type="button" class="text-btn" data-copy="name">${tr("复制组件名", "Copy name")}</button>
          </div>
        </div>
      </div>

      <dl class="specs">
        <div class="spec-row">
          <dt>${tr("可用位置", "Placement")}</dt>
          <dd>${placementShort}</dd>
        </div>
        <div class="spec-row">
          <dt>${tr("所需权限", "Permissions")}</dt>
          <dd>${permsSummary}</dd>
        </div>
        <div class="spec-row">
          <dt>${tr("离线安装", "Manual install")}</dt>
          <dd><a class="spec-link" href="./${id}.sba" download="${id}.sba">${tr("下载组件包", "Download package")} (.sba) ↓</a></dd>
        </div>
        <div class="spec-row">
          <dt>${tr("开源审查", "Source")}</dt>
          <dd><a class="spec-link" href="${sourceURL}" rel="noopener noreferrer" target="_blank">widgets/${id} ↗</a></dd>
        </div>
      </dl>
    </section>
  </div>
</main>

<div class="bottom-wrap">
  <footer class="shell bottom">
    <a href="${guide(id)}" rel="noopener noreferrer" target="_blank">${tr("GitHub 安装说明", "GitHub installation guide")} ↗</a>
    <div class="bottom-meta">
      <span>${tr("开源免费", "Open source")}</span>
      <span>${tr("本地运行", "Runs locally")}</span>
      <span>${tr("无需注册", "No account required")}</span>
    </div>
  </footer>
</div>

<dialog id="platforms">
  <div class="dialog-head">
    <h2>${download}</h2>
    <form method="dialog"><button type="submit" aria-label="${tr("关闭", "Close")}">×</button></form>
  </div>
  <p class="dialog-desc">${tr("安装后回到此页，选择「在盯盯板中打开并安装」。", "After installing, return here and select Open in ScriptBoard.")}</p>
  <div class="choices">${choices}<a href="https://github.com/mcxen/ScriptBoard/releases/latest" rel="noopener noreferrer" target="_blank">${tr("全部版本", "All releases")} ↗</a></div>
</dialog>

<dialog id="share">
  <div class="dialog-head">
    <h2>${tr("分享组件", "Share widget")}</h2>
    <form method="dialog"><button type="submit" aria-label="${tr("关闭", "Close")}">×</button></form>
  </div>
  <div class="qr">${qrSVG(id)}</div>
  <input readonly aria-label="${tr("分享链接", "Share link")}" value="${guide(id)}">
  <div class="choices">
    <button type="button" data-copy="url">${tr("复制链接", "Copy link")}</button>
    <button type="button" data-copy="text">${tr("复制文案", "Copy text")}</button>
    <a href="./poster.png" download="${id}.png">${tr("保存海报", "Save poster")} ↓</a>
    <button type="button" id="native">${tr("系统分享", "Share…")}</button>
  </div>
  <small role="status"></small>
</dialog>

<div id="status" role="status"></div>
</body></html>`;
}
