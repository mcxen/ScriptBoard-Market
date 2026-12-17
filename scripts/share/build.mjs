import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { initWasm } from "@resvg/resvg-wasm";
import { artwork, escape, origin, previewData, previewFile, renderPNG, repo, validID } from "./art.js";
import { page } from "./page.js";

const out = "dist";
const guides = "../../share";
const widgets = "../../widgets";
const releases = "https://github.com/mcxen/ScriptBoard/releases/latest";
const plain = value => escape(value).replace(/\s+/g, " ").replace(/[\\`*_{}\[\]()#!|~]/g, "\\$&");

function markdown(widget, video) {
  const id = widget.id;
  const base = `${origin}/w/${id}`;
  const name = plain(widget.name);
  const last = widget.kind === "bar" ? "打开菜单栏开关，按需允许联网" : "完成配置并添加到首页";
  const slum = id === "open-slum";
  const note = slum ? "绿色表示内容已验证，蓝色表示站点可达但内容未经验证。右侧是最新记录。默认每 10 分钟更新，故障和恢复提醒可选。\n\n" : "";
  return `[![${name}](${base}/cover.png)](${base}/)

# ${name}

${plain(widget.description)}

**[下载盯盯板](${releases})**　 ·　 [打开组件 / 选择系统](${base}/)　 ·　 [保存二维码海报](${base}/poster.png)${video ? `　 ·　 [观看演示](${base}/demo.mp4)` : ""}

## 两步安装

1. 在盯盯板打开 **社区**，搜索 **${name}**，确认权限后点 **安装**。
2. 点 **查看**，${last}。${slum ? "点击菜单栏的数字查看分组，再点分组查看近 4 小时的变化。" : ""}

${note}如果旧版社区加载失败，在 **设置 → 社区** 把社区地址改为 \`${repo}\`，刷新后重新搜索。

<details>
<summary>预览与来源 · Preview and source</summary>

${[previewFile(widget), previewFile(widget, true)].filter(Boolean).map(file => `<img src="${base}/${file}" width="310" alt="Preview">`).join(" ")}

${plain(widget.author)} · v${plain(widget.version)} · [查看组件源码](../widgets/${id}/) · [English](${base}/en.html)

</details>
`;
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
  let preview;
  for (const file of [previewFile(widget), previewFile(widget, true)].filter(Boolean)) {
    const data = await readFile(`${src}/${file}`);
    if (!preview) preview = previewData(data);
    await writeFile(`${dest}/${file}`, data);
  }
  const video = id === "open-slum" && (await readdir("../../media")).includes("open-slum.mp4");
  if (video) await cp("../../media/open-slum.mp4", `${dest}/demo.mp4`);
  for (const poster of [false, true]) {
    const png = renderPNG(artwork(widget, preview, poster), font);
    await writeFile(`${dest}/${poster ? "poster" : "cover"}.png`, png);
  }
  await writeFile(`${dest}/index.html`, page(widget, false));
  await writeFile(`${dest}/en.html`, page(widget, true));
  await writeFile(`${guides}/${id}.md`, markdown(widget, video));
  catalog.push(`- [${plain(widget.name)}](./${id}.md)`);
  entries.push({
    id, name: widget.name, description: widget.description || "", author: widget.author || "",
    version: widget.version || "1.0.0", kind: widget.kind, category: widget.category || "other",
    updatedAt: Number(widget.updated_at)||0,
    icon: widget.icon || (widget.kind === "bar" ? "panel-top" : "layout-grid"),
    preview: previewFile(widget) || "", href: `${origin}/w/${id}/`
  });
}
entries.sort((a,b)=>b.updatedAt-a.updatedAt||a.id.localeCompare(b.id));
await writeFile(`${guides}/README.md`, `# ScriptBoard · 组件安装指南\n\n${catalog.join("\n")}\n`);
const json = JSON.stringify(entries).replace(/</g, "\\u003c").replace(/&/g, "\\u0026").replace(/>/g, "\\u003e");
const section = (title, groups) => Object.entries(groups).map(([key,label]) =>
  `<button type="button" class="filter${key === "all" ? " active" : ""}" data-${title === "type" ? "kind" : "category"}="${key}" aria-pressed="${key === "all"}">${label}</button>`).join("");
const labels = {
  zh: { eyebrow:"SCRIPTBOARD · 社区市场", title:"给看板，添一块好组件。", subtitle:"浏览、预览并安装社区制作的桌面卡片与菜单栏组件。", search:"搜索组件名称、简介或作者", all:"全部", kinds:{all:"全部类型",bar:"菜单栏 .bar",js:"桌面卡片 .js"}, category:{all:"全部分类",finance:"金融",system:"系统",network:"网络",life:"生活",dev:"开发",other:"其他"}, empty:"没有找到匹配的组件，试试其他搜索词。", install:"查看与安装", source:"浏览 GitHub 源码", count:"个组件", download:"免费获取盯盯板", sourceLabel:"开源 · 免费 · 本地运行" },
  en: { eyebrow:"SCRIPTBOARD · COMMUNITY MARKET", title:"Make room for a good widget.", subtitle:"Discover, preview and install community made cards and menu bar widgets.", search:"Search widgets, descriptions or authors", all:"All", kinds:{all:"All types",bar:"Menu bar .bar",js:"Dashboard .js"}, category:{all:"All categories",finance:"Finance",system:"System",network:"Network",life:"Life",dev:"Developer",other:"Other"}, empty:"No matching widgets. Try a different search.", install:"Preview & install", source:"Browse on GitHub", count:"widgets", download:"Get ScriptBoard free", sourceLabel:"Open source · Free · Runs locally" }
};
const ui = l => `<header class="top"><a class="brand" href="${repo}"><span class="mark" aria-hidden="true">◧</span><span>ScriptBoard<small>COMMUNITY</small></span></a><a class="release" href="https://github.com/mcxen/ScriptBoard/releases/latest">${labels[l].download} ↗</a></header><main class="catalog-main"><p class="eyebrow">${labels[l].eyebrow} <span>· ${entries.length} ${labels[l].count}</span></p><h1>${labels[l].title}</h1><p class="subhead">${labels[l].subtitle}</p><label class="searchbox"><span aria-hidden="true">⌕</span><input type="search" id="search" placeholder="${labels[l].search}" autocomplete="off"><kbd>/</kbd></label><div class="filters" aria-label="${labels[l].kinds.all}">${section("type",labels[l].kinds)}<span class="filter-sep"></span>${section("category",labels[l].category)}</div><p class="results" id="results" aria-live="polite"></p><section class="grid" id="grid"></section><p class="empty" id="empty" hidden>${labels[l].empty}</p></main><footer class="bottom"><a href="${repo}">${labels[l].sourceLabel} · GitHub</a><a href="https://github.com/mcxen/ScriptBoard/releases/latest">${labels[l].download} ↗</a></footer><script type="application/json" id="catalog-data">${json}</script><script>window.CATALOG_LANGUAGE="${l}"</script><script defer src="${origin}/catalog.js?v=1"></script>`;
await cp("catalog.css", `${out}/catalog.css`);
await cp("catalog.js", `${out}/catalog.js`);
await writeFile(`${out}/index.html`, `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f4f3ef"><meta name="description" content="浏览、搜索、预览并安装 ScriptBoard 社区中的免费桌面卡片与菜单栏组件。"><meta property="og:title" content="ScriptBoard · 社区市场"><meta property="og:description" content="浏览社区组件，发现下一块桌面卡片或菜单栏组件。"><meta property="og:image" content="${origin}/w/open-slum/cover.png"><title>社区市场 · ScriptBoard</title><link rel="stylesheet" href="${origin}/catalog.css?v=1"></head><body>${ui("zh")}</body></html>`);
await writeFile(`${out}/en.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Discover and install free community made ScriptBoard widgets."><meta property="og:title" content="ScriptBoard · Community Market"><title>Community Market · ScriptBoard</title><link rel="stylesheet" href="${origin}/catalog.css?v=1"></head><body>${ui("en")}</body></html>`);
console.log(`Generated ${catalog.length} widget guides and posters`);
