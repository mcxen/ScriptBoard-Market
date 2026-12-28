const select = selector => document.querySelector(selector);
const en = document.documentElement.lang === "en";
const tr = (zh, english) => (en ? english : zh);

const name = select("h1")?.textContent || "";
const url = select("#share input")?.value || "";
const introText = select(".intro")?.textContent || "";
const text = `${name} — ScriptBoard\n${introText}\n${url}`;
const quarantineCmd = "xattr -dr com.apple.quarantine /Applications/ScriptBoard.app";

const system = navigator.userAgentData?.platform || navigator.platform || "";
const ua = navigator.userAgent || "";
const android = /Android/i.test(ua);
const phone =
  /iPhone|iPad|iPod/i.test(ua) || (/mac/i.test(system) && navigator.maxTouchPoints > 1);
const kind = document.body.dataset.kind || "js";
const allowedPlatforms = (document.body.dataset.platforms || "")
  .split(",")
  .map(s => s.trim().toLowerCase())
  .filter(Boolean);

const detectedOS = android
  ? "android"
  : /mac/i.test(system)
    ? "macos"
    : /win/i.test(system)
      ? "windows"
      : /linux/i.test(system)
        ? "linux"
        : "";

const platformIncompatible =
  allowedPlatforms.length > 0 && detectedOS && !allowedPlatforms.includes(detectedOS);
const computerOnly = phone || (android && kind === "bar") || platformIncompatible;

const share = select("#share");
const download = select("#download");
const fallback = select("#fallback");
const macQuarantine = select("#macos-quarantine");
let release;

if (computerOnly) {
  const desktopEl = select("#desktop");
  const mobileEl = select("#mobile");
  if (desktopEl) desktopEl.hidden = true;
  if (mobileEl) mobileEl.hidden = false;
  const reasonEl = select("#mobile-reason");
  if (reasonEl) {
    if (platformIncompatible && allowedPlatforms.length === 1 && allowedPlatforms[0] === "macos") {
      reasonEl.textContent = tr(
        "此组件仅支持 macOS。请复制链接到 Mac 电脑打开安装。",
        "This widget is available on macOS only. Open this link on a Mac to install."
      );
    } else if (kind === "bar") {
      reasonEl.textContent = tr(
        "菜单栏组件需要在电脑端安装。请发送到电脑或复制链接打开。",
        "Menu bar widgets require a desktop computer. Send this link to your computer to install."
      );
    }
  }
} else {
  const platform =
    detectedOS === "android"
      ? "Android"
      : detectedOS === "macos"
        ? "macOS"
        : detectedOS === "windows"
          ? "Windows"
          : detectedOS === "linux"
            ? "Linux"
            : "";
  if (detectedOS === "macos" && macQuarantine) {
    macQuarantine.hidden = false;
  }
  if (platform && download) {
    const updateDownload = arch => {
      const suffix = ["Windows", "Linux"].includes(platform)
        ? arch === "arm"
          ? " ARM64"
          : " x64"
        : "";
      download.dataset.package = `${platform.toLowerCase()}${suffix.toLowerCase().replace(" ", "-")}`;
      download.textContent = `${tr("下载盯盯板", "Download ScriptBoard")} (${platform}${suffix}) ↓`;
      resolveDownloads();
    };
    updateDownload(/arm|aarch64/i.test(system) ? "arm" : "");
    if (["Windows", "Linux"].includes(platform) && navigator.userAgentData?.getHighEntropyValues) {
      navigator.userAgentData
        .getHighEntropyValues(["architecture"])
        .then(info => updateDownload(info.architecture))
        .catch(() => {});
    }
  } else if (download) {
    download.onclick = event => {
      event.preventDefault();
      select("#platforms")?.showModal?.();
    };
  }
}

function setPackages({ tag_name: tag, assets }) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) return;
  const version = tag.slice(1);
  const names = {
    macos: `scriptboard-${version}.dmg`,
    android: `scriptboard-${version}.apk`,
    "windows-x64": `scriptboard-setup-${version}-amd64.exe`,
    "windows-arm64": `scriptboard-setup-${version}-arm64.exe`,
    "linux-x64": `scriptboard_${version}_amd64.deb`,
    "linux-arm64": `scriptboard_${version}_arm64.deb`
  };
  for (const anchor of document.querySelectorAll("[data-package]")) {
    if (!anchor) continue;
    const file = names[anchor.dataset.package];
    anchor.href =
      !assets || assets.some(asset => asset.name === file)
        ? `https://github.com/mcxen/ScriptBoard/releases/download/${tag}/${file}`
        : "https://github.com/mcxen/ScriptBoard/releases/latest";
  }
}

async function resolveDownloads() {
  setPackages({ tag_name: "v0.3.10" });
  try {
    release ??= fetch("https://api.github.com/repos/mcxen/ScriptBoard/releases/latest").then(
      response => response.json()
    );
    setPackages(await release);
  } catch {}
}
resolveDownloads();

// Install path tabs (Have app vs Get app)
const pathButtons = document.querySelectorAll("[data-install-path]");
for (const button of pathButtons) {
  button.onclick = () => {
    const mode = button.dataset.installPath;
    for (const other of pathButtons) {
      const active = other === button;
      other.classList?.toggle?.("active", active);
      other.setAttribute?.("aria-selected", String(active));
    }
    const installedPane = select("#path-installed");
    const newPane = select("#path-new");
    if (installedPane) installedPane.hidden = mode !== "installed";
    if (newPane) newPane.hidden = mode !== "new";
  };
}

const installBtn = select("#install");
if (installBtn) {
  installBtn.onclick = () => {
    setTimeout(() => {
      if (!document.hidden && fallback) fallback.open = true;
    }, 1300);
  };
}

for (const trigger of document.querySelectorAll("[data-dialog]")) {
  trigger.onclick = () => select(`#${trigger.dataset.dialog}`)?.showModal?.();
}

const preview = select("#preview");
const previewButtons = document.querySelectorAll("[data-preview-theme]");

let currentPreviewTheme = "light";

function setActivePreviewBtn(mode) {
  currentPreviewTheme = mode;
  for (const other of previewButtons) {
    const active = other.dataset.previewTheme === mode;
    other.classList?.toggle?.("active", active);
    other.setAttribute?.("aria-pressed", String(active));
  }
}

function showCover() {
  if (preview) preview.hidden = true;
  const cover = select("#cover");
  if (cover) cover.hidden = false;
  const label = select("#stage-label");
  if (label) label.textContent = tr("组件封面", "Widget cover");
  for (const btn of previewButtons) {
    if (btn.parentElement) btn.parentElement.hidden = true;
  }
}

if (preview) {
  preview.onerror = () => {
    if (currentPreviewTheme === "dark" && preview.dataset.light) {
      setActivePreviewBtn("light");
      preview.src = preview.dataset.light;
      return;
    }
    showCover();
  };
  if (preview.complete && !preview.naturalWidth) showCover();
}

for (const btn of previewButtons) {
  btn.onclick = () => {
    const mode = btn.dataset.previewTheme;
    setActivePreviewBtn(mode);
    if (preview) {
      preview.src = mode === "dark" ? preview.dataset.dark : preview.dataset.light;
    }
  };
}

let timer;
async function copy(value) {
  const inShare = Boolean(share?.open);
  const status = select(inShare ? "#share small" : "#status");
  try {
    await navigator.clipboard.writeText(value);
    if (status) status.textContent = tr("已复制", "Copied");
  } catch {
    window.prompt(tr("请手动复制", "Copy manually"), value);
  }
  clearTimeout(timer);
  const other = select(inShare ? "#status" : "#share small");
  if (other) other.textContent = "";
  timer = setTimeout(() => {
    if (status) status.textContent = "";
  }, 2000);
}

for (const button of document.querySelectorAll("[data-copy]")) {
  button.onclick = () =>
    copy({ name, text, url, quarantine: quarantineCmd }[button.dataset.copy] || "");
}

async function send() {
  if (!navigator.share) return share?.showModal?.();
  try {
    await navigator.share({ title: name, text: name, url });
  } catch (error) {
    if (error.name !== "AbortError") await copy(url);
  }
}

const nativeBtn = select("#native");
if (nativeBtn) {
  nativeBtn.hidden = !navigator.share;
  nativeBtn.onclick = send;
}
const sendBtn = select("#send");
if (sendBtn) sendBtn.onclick = send;
