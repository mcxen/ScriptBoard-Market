import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { zipSync } from "fflate";
import { initWasm } from "@resvg/resvg-wasm";
import { artwork, escape, origin, previewData, previewFile, renderPNG, repo, validID } from "./art.js";
import { page } from "./page.js";
import { widgetCopy } from "./widget-copy.js";

const out = "dist";
const guides = "../../share";
const widgets = "../../widgets";
const releases = "https://github.com/mcxen/ScriptBoard/releases/latest";
const plain = value => escape(value).replace(/\s+/g, " ").replace(/[\\`*_{}\[\]()#!|~]/g, "\\$&");

function markdown(widget, video) {
  const id = widget.id;
  const base = `${origin}/w/${id}`;
  const name = plain(widget.name);
  const windows = widget.presentation.windows;
  const last = windows.includes("home") && windows.includes("menuBar")
    ? "可按需添加到首页或打开菜单栏开关"
    : windows.includes("home") ? "完成配置并添加到首页" : "打开菜单栏开关，按需配置组件";
  const slum = id === "open-slum";
  const migration = widget.sqlite
    ? "首次升级会将已有本地状态迁移到 SQLite，原数据文件保留。升级后仅能回退到同样支持 SQLite 的版本。\n\n" : "";
  const note = slum ? "绿色表示内容已验证，蓝色表示站点可达但内容未经验证。右侧是最新记录。默认每 10 分钟更新，故障和恢复提醒可选。\n\n" : "";
  return `[![${name}](${base}/cover.png)](${base}/)

# ${name}

${plain(widget.description)}

**[下载盯盯板](${releases})**　 ·　 [打开组件 / 选择系统](${base}/)　 ·　 [下载 SBA 包](${base}/${id}.sba)　 ·　 [保存二维码海报](${base}/poster.png)${video ? `　 ·　 [观看演示](${base}/demo.mp4)` : ""}

## 两步安装

1. 在盯盯板打开 **社区**，搜索 **${name}**，确认权限后点 **安装**。
2. 点 **查看**，${last}。${slum ? "点击菜单栏的数字查看分组，再点分组查看近 4 小时的变化。" : ""}

${migration}${note}如果旧版社区加载失败，在 **设置 → 社区** 把社区地址改为 \`${repo}\`，刷新后重新搜索。

<details>
<summary>预览与来源 · Preview and source</summary>

${[previewFile(widget), previewFile(widget, true)].filter(Boolean).map(file => `<img src="${base}/${file}" width="310" alt="Preview">`).join(" ")}

${plain(widget.author)} · v${plain(widget.version)} · [查看组件源码](../widgets/${id}/) · [English](${base}/en.html)

</details>
`;
}

// Include only the declared provider, previews and fixed optional documents.
// The share pages and the archive use the same preview bytes.
async function buildPackage(src, dest, widget) {
  const provider = widget.file || `widget.${widget.kind}`;
  const previews = [previewFile(widget), previewFile(widget, true)].filter(Boolean);
  const entries = await readdir(src, { withFileTypes: true });
  const files = new Set(entries.filter(entry => entry.isFile()).map(entry => entry.name));
  const names = ["manifest.json", "component.ir.json", provider, ...previews];
  for (const name of ["README.md", "CHANGELOG.md", "mock.json"]) {
    if (files.has(name)) names.push(name);
  }
  if (widget.format !== "scriptboard.package" || widget.formatVersion !== 1 ||
      widget.entry !== "component.ir.json" || !/^widget\.(js|bar)$/.test(provider) ||
      previews.length !== [widget.preview, widget.preview_dark].filter(Boolean).length ||
      new Set(names).size !== names.length) {
    throw new Error(`Invalid SBA declaration in ${widget.id}`);
  }
  const archive = {};
  let total = 0;
  for (const name of names.sort()) {
    if (!files.has(name)) throw new Error(`Missing package file ${widget.id}/${name}`);
    const data = await readFile(`${src}/${name}`);
    total += data.length;
    if (data.length > (2 << 20) || total > (16 << 20)) throw new Error(`SBA size limit exceeded in ${widget.id}`);
    if (name === "mock.json") JSON.parse(data.toString("utf8"));
    if (previews.includes(name)) await writeFile(`${dest}/${name}`, data);
    archive[name] = data;
  }
  const raw = zipSync(archive, { mtime: new Date(1980, 0, 1) });
  await writeFile(`${dest}/${widget.id}.sba`, raw);
  return {
    preview: previews.length ? previewData(archive[previews[0]]) : undefined,
    sqlite: JSON.parse(archive["component.ir.json"].toString("utf8")).storage === "sqlite-kv.v1",
    sample: files.has("mock.json")
  };
}

await rm(out, { recursive: true, force: true });
await mkdir(out);
await mkdir(guides, { recursive: true });
for (const file of ["share.css", "share.js", "NotoSansSC-OFL.txt"]) await cp(file, `${out}/${file}`);
await initWasm(await readFile(new URL(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm"))));
const font = await readFile("share-sc.ttf");
const catalog = [];
const entries = [];
for (const id of await readdir(widgets)) {
  if (!validID(id)) continue;
  const src = `${widgets}/${id}`;
  const widget = JSON.parse(await readFile(`${src}/manifest.json`, "utf8"));
  if (widget.id !== id) throw new Error(`Invalid manifest for ${id}`);
  const dest = `${out}/w/${id}`;
  await mkdir(dest, { recursive: true });
  const { preview, sqlite, sample } = await buildPackage(src, dest, widget);
  const listing = { ...widget, sqlite, sample };
  const video = id === "open-slum" && (await readdir("../../media")).includes("open-slum.mp4");
  if (video) await cp("../../media/open-slum.mp4", `${dest}/demo.mp4`);
  for (const poster of [false, true]) {
    const png = renderPNG(artwork(widget, preview, poster), font);
    await writeFile(`${dest}/${poster ? "poster" : "cover"}.png`, png);
  }
  await writeFile(`${dest}/index.html`, page(listing, false));
  await writeFile(`${dest}/en.html`, page(widgetCopy(listing, "en"), true));
  await writeFile(`${guides}/${id}.md`, markdown(listing, video));
  catalog.push(`- [${plain(widget.name)}](./${id}.md)`);
  entries.push({
    id,
    name: widget.name,
    description: widget.description || "",
    author: widget.author || "",
    version: widget.version || "1.0.0",
    kind: widget.kind,
    windows: widget.presentation.windows,
    primaryWindow: widget.presentation.primaryWindow,
    category: widget.category || "other",
    updatedAt: Number(widget.updated_at) || 0,
    icon: widget.icon || (widget.kind === "bar" ? "panel-top" : "layout-grid"),
    preview: previewFile(widget) || "",
    previewDark: previewFile(widget, true) || "",
    permissions: Array.isArray(widget.permissions) ? widget.permissions : [],
    platforms: Array.isArray(widget.platforms) ? widget.platforms : [],
    href: `./w/${id}/`
  });
}
entries.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
await writeFile(`${guides}/README.md`, `# ScriptBoard · 组件安装指南\n\n${catalog.join("\n")}\n`);

const catalogJSON = language => JSON.stringify(entries.map(widget => widgetCopy(widget, language))).replace(/</g, "\\u003c").replace(/&/g, "\\u0026").replace(/>/g, "\\u003e");
const railButtons = (attr, groups) =>
  Object.entries(groups)
    .map(
      ([key, label]) =>
        `<button type="button" class="rail-btn${key === "all" ? " active" : ""}" data-${attr}="${key}" aria-pressed="${key === "all"}"><span>${label}</span><span class="rail-count tabular"></span></button>`
    )
    .join("");

const labels = {
  zh: {
    title: "社区组件",
    search: "搜索名称、用途或作者",
    clear: "清除",
    sortLabel: "排序方式",
    sortUpdated: "最近更新",
    sortPreview: "优先实机预览",
    sortName: "按名称排序",
    surfaceTitle: "呈现位置",
    categoryTitle: "分类",
    kinds: { all: "全部位置", home: "首页卡片", menuBar: "菜单栏", desktop: "桌面悬浮窗", dock: "停靠面板", detail: "独立详情" },
    category: { all: "全部分类", life: "生活", finance: "金融", network: "网络", dev: "开发", system: "系统", other: "其他" },
    offlineOnly: "仅看纯离线可用",
    compatOnly: "仅看当前设备可用",
    featuredTitle: "实机界面预览",
    reset: "重置筛选",
    emptyTitle: "没有匹配的组件",
    emptyDesc: "试试放宽搜索词或清除当前筛选条件。",
    emptyReset: "重置全部筛选",
    download: "下载盯盯板",
    switchLang: "EN",
    switchHref: "./en.html",
    github: "GitHub 仓库",
    footerOpen: "开源免费",
    footerLocal: "本地运行"
  },
  en: {
    title: "Community widgets",
    search: "Search by name, description or author",
    clear: "Clear",
    sortLabel: "Sort order",
    sortUpdated: "Recently updated",
    sortPreview: "With screenshots first",
    sortName: "Name A–Z",
    surfaceTitle: "Placement",
    categoryTitle: "Category",
    kinds: { all: "All placements", home: "Home", menuBar: "Menu bar", desktop: "Desktop", dock: "Dock", detail: "Detail" },
    category: { all: "All categories", life: "Life", finance: "Finance", network: "Network", dev: "Developer", system: "System", other: "Other" },
    offlineOnly: "Offline-capable only",
    compatOnly: "Compatible with this device",
    featuredTitle: "Live interface previews",
    reset: "Reset filters",
    emptyTitle: "No matching widgets",
    emptyDesc: "Try a different search term or clear your active filters.",
    emptyReset: "Reset all filters",
    download: "Download ScriptBoard",
    switchLang: "中文",
    switchHref: "./",
    github: "GitHub",
    footerOpen: "Open source",
    footerLocal: "Runs locally"
  }
};

const brandSVG = `<svg class="brand-mark" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="2.5" y="2.5" width="8.5" height="8.5" rx="1.5" fill="currentColor"/><rect x="13" y="2.5" width="8.5" height="4.5" rx="1" fill="currentColor" fill-opacity="0.45"/><rect x="13" y="9" width="8.5" height="12.5" rx="1.5" fill="currentColor" fill-opacity="0.82"/><rect x="2.5" y="13" width="8.5" height="8.5" rx="1.5" fill="currentColor" fill-opacity="0.38"/></svg>`;
const searchSVG = `<svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`;

const ui = l => {
  const t = labels[l];
  return `<div class="top-wrap">
  <header class="shell top">
    <a class="brand" href="${l === "en" ? "./en.html" : "./"}">${brandSVG}<span>ScriptBoard</span></a>
    <nav class="top-nav">
      <a class="nav-link nav-github" href="${repo}" target="_blank" rel="noopener noreferrer">${t.github}</a>
      <a class="nav-link" href="${t.switchHref}" lang="${l === "en" ? "zh" : "en"}">${t.switchLang}</a>
      <a class="release-btn" href="${releases}" target="_blank" rel="noopener noreferrer">${t.download} ↗</a>
    </nav>
  </header>
</div>
<main class="shell catalog-main">
  <div class="masthead">
    <h1>${t.title}</h1>
    <div class="toolbar">
      <label class="searchbox">
        ${searchSVG}
        <input type="search" id="search" placeholder="${t.search}" autocomplete="off">
        <button type="button" id="search-clear" class="search-clear" hidden>${t.clear}</button>
        <kbd id="search-kbd" class="search-kbd">/</kbd>
      </label>
      <select id="sort" class="sort-select" aria-label="${t.sortLabel}">
        <option value="updated">${t.sortUpdated}</option>
        <option value="preview">${t.sortPreview}</option>
        <option value="name">${t.sortName}</option>
      </select>
    </div>
  </div>
  <div class="workspace">
    <aside class="rail" aria-label="${t.categoryTitle}">
      <div class="rail-group">
        <div class="rail-title">${t.surfaceTitle}</div>
        <div class="rail-list">${railButtons("kind", t.kinds)}</div>
      </div>
      <div class="rail-group">
        <div class="rail-title">${t.categoryTitle}</div>
        <div class="rail-list">${railButtons("category", t.category)}</div>
      </div>
      <div class="rail-checks">
        <label class="rail-check"><span>${t.offlineOnly}</span><input type="checkbox" id="filter-offline"></label>
        <label class="rail-check"><span>${t.compatOnly}</span><input type="checkbox" id="filter-compat"></label>
      </div>
    </aside>
    <div class="stream">
      <section id="featured-section" hidden>
        <div class="section-bar">
          <h2 class="section-title">${t.featuredTitle}</h2>
          <button type="button" id="featured-toggle" class="text-action"></button>
        </div>
        <div class="featured-grid" id="featured-grid"></div>
      </section>
      <section>
        <div class="section-bar">
          <span class="section-meta" id="results" aria-live="polite"></span>
          <button type="button" id="reset-filters" class="text-action" hidden>${t.reset}</button>
        </div>
        <div class="grid" id="grid"></div>
        <div class="empty" id="empty" hidden>
          <p class="empty-title">${t.emptyTitle}</p>
          <p class="empty-desc">${t.emptyDesc}</p>
          <button type="button" id="empty-reset" class="empty-reset">${t.emptyReset}</button>
        </div>
      </section>
    </div>
  </div>
</main>
<div class="bottom-wrap">
  <footer class="shell bottom">
    <div class="bottom-links">
      <a href="${repo}" target="_blank" rel="noopener noreferrer">${t.github}</a>
      <span>${t.footerOpen}</span>
      <span>${t.footerLocal}</span>
    </div>
    <a href="${releases}" target="_blank" rel="noopener noreferrer">${t.download} ↗</a>
  </footer>
</div>
<script type="application/json" id="catalog-data">${catalogJSON(l)}</script>
<script>window.CATALOG_LANGUAGE="${l}"</script>
<script defer src="./catalog.js?v=3"></script>`;
};

const favicon = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='5' fill='%23181715'/%3E%3Crect x='4' y='4' width='7' height='7' rx='1.5' fill='%23ffffff'/%3E%3Crect x='13' y='4' width='7' height='4' rx='1' fill='%23ffffff' fill-opacity='0.5'/%3E%3Crect x='13' y='10' width='7' height='10' rx='1.5' fill='%23ffffff' fill-opacity='0.85'/%3E%3Crect x='4' y='13' width='7' height='7' rx='1.5' fill='%23ffffff' fill-opacity='0.4'/%3E%3C/svg%3E`;

await cp("catalog.css", `${out}/catalog.css`);
await cp("catalog.js", `${out}/catalog.js`);
await writeFile(
  `${out}/index.html`,
  `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f5f4f0"><link rel="icon" type="image/svg+xml" href="${favicon}"><meta name="description" content="浏览、搜索、预览并安装 ScriptBoard 社区中的免费桌面卡片与菜单栏组件。"><meta property="og:title" content="社区组件 — ScriptBoard"><meta property="og:description" content="浏览社区组件，预览并安装到 ScriptBoard 桌面看板与菜单栏。"><meta property="og:image" content="${origin}/w/open-slum/cover.png"><title>社区组件 — ScriptBoard</title><link rel="stylesheet" href="./catalog.css?v=2"></head><body>${ui("zh")}</body></html>`
);
await writeFile(
  `${out}/en.html`,
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f5f4f0"><link rel="icon" type="image/svg+xml" href="${favicon}"><meta name="description" content="Discover, preview and install free community widgets for ScriptBoard."><meta property="og:title" content="Community widgets — ScriptBoard"><title>Community widgets — ScriptBoard</title><link rel="stylesheet" href="./catalog.css?v=2"></head><body>${ui("en")}</body></html>`
);
console.log(`Generated ${catalog.length} SBA packages, guides and posters`);
