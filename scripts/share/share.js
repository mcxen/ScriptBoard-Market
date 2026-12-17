const select = selector => document.querySelector(selector);
const en = document.documentElement.lang === "en";
const tr = (zh, english) => en ? english : zh;
const name = select("h1").textContent;
const url = select("#share input").value;
const text = `${name} · ScriptBoard\n${select(".intro").textContent}\n${url}`;
const system = navigator.userAgentData?.platform || navigator.platform || "";
const android = /Android/i.test(navigator.userAgent);
const phone = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/mac/i.test(system) && navigator.maxTouchPoints > 1);
const computerOnly = phone || (android && document.body.dataset.kind === "bar");
const share = select("#share");
const download = select("#download");
const fallback = select("#fallback");
let release;

if (computerOnly) {
  select("#desktop").hidden = true;
  select("#mobile").hidden = false;
} else {
  const platform = android ? "Android" : /mac/i.test(system) ? "macOS" :
    /win/i.test(system) ? "Windows" : /linux/i.test(system) ? "Linux" : "";
  if (platform) {
    const updateDownload = arch => {
      const suffix = ["Windows", "Linux"].includes(platform) ? (arch === "arm" ? " ARM64" : " x64") : "";
      download.dataset.package = `${platform.toLowerCase()}${suffix.toLowerCase().replace(" ", "-")}`;
      download.textContent = `${tr("下载盯盯板", "Download")} · ${platform}${suffix} ↓`;
      resolveDownloads();
    };
    updateDownload(/arm|aarch64/i.test(system) ? "arm" : "");
    if (["Windows", "Linux"].includes(platform) && navigator.userAgentData?.getHighEntropyValues) {
      navigator.userAgentData.getHighEntropyValues(["architecture"]).then(info => updateDownload(info.architecture)).catch(() => {});
    }
  } else {
    download.onclick = event => {
      event.preventDefault();
      select("#platforms").showModal();
    };
  }
}

function setPackages({tag_name:tag,assets}) {
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) return;
    const version = tag.slice(1);
    const names = {
      macos:`scriptboard-${version}.dmg`, android:`scriptboard-${version}.apk`,
      "windows-x64":`scriptboard-setup-${version}-amd64.exe`, "windows-arm64":`scriptboard-setup-${version}-arm64.exe`,
      "linux-x64":`scriptboard_${version}_amd64.deb`, "linux-arm64":`scriptboard_${version}_arm64.deb`
    };
    for (const anchor of document.querySelectorAll("[data-package]")) {
      const file = names[anchor.dataset.package];
      anchor.href = !assets || assets.some(asset => asset.name === file)
        ? `https://github.com/mcxen/ScriptBoard/releases/download/${tag}/${file}`
        : "https://github.com/mcxen/ScriptBoard/releases/latest";
    }
}
async function resolveDownloads() {
  setPackages({tag_name:"v0.1.40"});
  try {
    release ??= fetch("https://api.github.com/repos/mcxen/ScriptBoard/releases/latest").then(response => response.json());
    setPackages(await release);
  } catch {}
}
resolveDownloads();
select("#install").onclick = () => {
  setTimeout(() => { if (!document.hidden) fallback.open = true; }, 1300);
};
for (const trigger of document.querySelectorAll("[data-dialog]")) {
  trigger.onclick = () => select(`#${trigger.dataset.dialog}`).showModal();
}
const preview = select("#preview");
const theme = select("#theme");
function showCover() {
  preview.hidden = true;
  select("#cover").hidden = false;
  select(".caption span").textContent = tr("组件封面", "Widget cover");
  if (theme) theme.hidden = true;
}
if (preview) {
  preview.onerror = showCover;
  if (preview.complete && !preview.naturalWidth) showCover();
}
if (theme) theme.onclick = () => {
  const dark = theme.getAttribute("aria-pressed") !== "true";
  theme.setAttribute("aria-pressed", String(dark));
  preview.src = dark ? preview.dataset.dark : preview.dataset.light;
  theme.textContent = dark ? tr("查看浅色", "Light preview") : tr("查看深色", "Dark preview");
};
let timer;
async function copy(value) {
  const status = select(share.open ? "#share small" : "#status");
  try {
    await navigator.clipboard.writeText(value);
    status.textContent = tr("已复制", "Copied");
  } catch {
    window.prompt(tr("请手动复制", "Copy manually"), value);
  }
  clearTimeout(timer);
  select(share.open ? "#status" : "#share small").textContent = "";
  timer = setTimeout(() => { status.textContent = ""; }, 2000);
}
for (const button of document.querySelectorAll("[data-copy]")) {
  button.onclick = () => copy({ name, text, url }[button.dataset.copy]);
}
async function send() {
  if (!navigator.share) return share.showModal();
  try {
    await navigator.share({ title: name, text: name, url });
  } catch (error) {
    if (error.name !== "AbortError") await copy(url);
  }
}
select("#native").hidden = !navigator.share;
select("#native").onclick = send;
select("#send").onclick = send;
