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
}
await writeFile(`${guides}/README.md`, `# ScriptBoard · 组件安装指南\n\n${catalog.join("\n")}\n`);
await writeFile(`${out}/index.html`, `<meta charset="utf-8"><a href="${repo}/tree/main/share">ScriptBoard · 组件安装指南</a>`);
console.log(`Generated ${catalog.length} widget guides and posters`);
