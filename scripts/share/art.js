import qrCode from "qrcode-generator";
import { Resvg } from "@resvg/resvg-wasm";

export const origin = "https://b.xpai.uk/ScriptBoard-Market";
export const repo = "https://github.com/mcxen/ScriptBoard-Market";
export const guide = id => `${repo}/blob/main/share/${id}.md`;
export const validID = id => /^[a-z0-9][a-z0-9-]{1,47}$/.test(id) && id !== "publish";
export const revision = widget => `${String(widget.sha256 || "").replace(/[^a-f0-9]/gi, "").slice(0, 12)}-${Number(widget.updated_at) || 0}`;
export const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

const palettes = {
  network: ["#101d42", "#3058a7", "#90edda"],
  life: ["#102e32", "#25696b", "#f7dc9f"],
  finance: ["#33271f", "#785031", "#ffdc9b"],
  dev: ["#1d2145", "#5859a0", "#d2c9ff"],
  system: ["#162936", "#375975", "#b8e5fa"],
  other: ["#242344", "#525681", "#dddaff"]
};

export function palette(widget) {
  return Object.hasOwn(palettes, widget.category) ? palettes[widget.category] : palettes.other;
}

export function previewFile(widget, dark = false) {
  const file = dark ? widget.preview_dark : widget.preview;
  return /^preview(-dark)?\.(png|jpe?g|webp)$/.test(file) ? file : "";
}

export function qrSVG(id, size = 256) {
  const code = qrCode(0, "M");
  code.addData(guide(id));
  code.make();
  const count = code.getModuleCount();
  const unit = Math.floor(size / (count + 8));
  const start = Math.floor((size - count * unit) / 2);
  let path = "";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.isDark(row, col)) path += `M${start + col * unit} ${start + row * unit}h${unit}v${unit}h-${unit}Z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="white" rx="12"/><path d="${path}" fill="#101b30"/></svg>`;
}

function lines(value, limit, max) {
  const result = [""];
  let width = 0;
  for (const char of String(value || "").replace(/\s+/g, " ").trim()) {
    const units = /[ -~]/.test(char) ? (/[MW@]/.test(char) ? 1 : .62) : 1;
    if (width + units > limit) {
      if (result.length === max) {
        result[max - 1] = result[max - 1].slice(0, -1) + "…";
        break;
      }
      result.push("");
      width = 0;
    }
    result[result.length - 1] += char;
    width += units;
  }
  return result;
}

export function previewData(bytes) {
  if (!bytes || bytes.length > 524288 || bytes.length < 24) return "";
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a ||
      header.getUint32(16) * header.getUint32(20) > 4000000) return "";
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return { uri: `data:image/png;base64,${btoa(binary)}`, width: header.getUint32(16), height: header.getUint32(20) };
}

function screenshot(preview, left, top, span, tall) {
  const scale = Math.min(span / preview.width, tall / preview.height);
  const width = preview.width * scale;
  const height = preview.height * scale;
  const inset = Math.min(width, height) * .036;
  return `<g transform="translate(${left + (span - width) / 2} ${top + (tall - height) / 2})">
    <clipPath id="preview"><rect x="${inset}" y="${inset}" width="${width - inset * 2}" height="${height - inset * 2}" rx="23"/></clipPath>
    <image clip-path="url(#preview)" width="${width}" height="${height}" xlink:href="${preview.uri}"/></g>`;
}

export function artwork(widget, preview, poster) {
  const [base, tint, accent] = palette(widget);
  const [width, height] = poster ? [1080, 1440] : [1200, 630];
  const windows = widget.presentation?.windows || (widget.kind === "bar" ? ["menuBar"] : ["home"]);
  const kind = windows.includes("home") && windows.includes("menuBar")
    ? "多窗口 SBA" : windows.includes("home") ? "首页卡片" : "菜单栏组件";
  const title = lines(widget.name, poster ? 12 : 9.2, 2);
  const description = String(widget.description || "").split("。").slice(0, poster ? 2 : 1).join("。");
  const desc = lines(description, poster ? 32 : 21, 2);
  if (!poster && desc.length === 2 && description.includes("，")) {
    const split = description.indexOf("，");
    const parts = [description.slice(0, split), description.slice(split + 1)];
    if (parts.every(part => lines(part, 21, 2).length === 1)) desc.splice(0, 2, ...parts);
  }
  const text = (content, left, top, size, color = "white") =>
    `<text x="${left}" y="${top}" fill="${color}" font-size="${size}">${escape(content)}</text>`;
  const wave = Array.from({ length: 15 }, (_, index) =>
    `<path transform="translate(0 ${index * 13})" d="M-30 485C350 270 550 780 920 340S1250 220 1390 230" stroke="${accent}" stroke-opacity=".12" fill="none" stroke-width="1.4"/>`).join("");
  const [left, top, span, tall] = poster ? [108, 366 + (title.length - 1) * 74, 864, 745 - (title.length - 1) * 74] : [683, 46, 465, 538];
  const illustration = preview ?
    screenshot(preview, left, top, span, tall) :
    `<g transform="translate(${left + span / 2} ${top + tall / 2}) scale(${poster ? 1.45 : 1})">
      ${[204, 169, 134].map(radius => `<circle r="${radius}" fill="none" stroke="${accent}" stroke-opacity=".3" stroke-width="2"/>`).join("")}
      <circle cx="169" cy="0" r="9" fill="${accent}"/><circle cx="-144" cy="-144" r="6" fill="white"/>
      <rect x="-94" y="-94" width="188" height="188" rx="44" fill="white" fill-opacity=".96"/>
      <path fill="${base}" d="M-53-52h106v30H-53zM-53-9h43v61h-43zM3-9h50v61H3z"/>
    </g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" font-family="Noto Sans SC">
    <defs><linearGradient id="sky" x1="0%" y1="0%" x2="100%" y2="60%"><stop stop-color="${base}"/><stop offset="1" stop-color="${tint}"/></linearGradient>
    <pattern id="dots" width="32" height="32" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1.4" fill="#fff" fill-opacity=".12"/></pattern></defs>
    <rect width="100%" height="100%" fill="url(#sky)"/><rect width="100%" height="100%" fill="url(#dots)"/>
    <g transform="translate(0 ${poster ? 385 : 0})">${wave}</g>
    <path transform="translate(74 63)" fill="${accent}" d="M0 0h32v9H0zM0 13h13v19H0zM17 13h15v19H17z"/>
    ${text("ScriptBoard", 122, 91, 30)}${text(" /  " + kind, 304, 90, 23, accent)}
    ${title.map((line, index) => text(line, 70, (poster ? 200 : 250) + index * 74, poster ? 72 : 63)).join("")}
    ${desc.map((line, index) => text(line, 74, (poster ? 273 : 330) + (title.length - 1) * 74 + index * 42, poster ? 28 : 26, "#e2eaf9")).join("")}
    ${illustration}
    ${poster ? `<path d="M74 1152H1006" stroke="white" stroke-opacity=".36"/>
      ${text("扫码查看与安装", 74, 1256, 48)}${text("盯盯板  ·  ScriptBoard 社区", 76, 1315, 28, accent)}
      ${text(lines(`@${widget.author}    /    v${widget.version}`, 35, 1)[0], 76, 1366, 22, "#e2eaf9")}
      <g transform="translate(788 1187)">${qrSVG(widget.id, 216)}</g>` :
      `${text(lines(`@${widget.author}    /    v${widget.version}`, 40, 1)[0], 74, 552, 22, accent)}`}
  </svg>`;
}

export function renderPNG(svg, font) {
  const renderer = new Resvg(svg, { font: { fontBuffers: [font], defaultFontFamily: "Noto Sans SC" } });
  let image;
  try {
    image = renderer.render();
    return image.asPng();
  } finally {
    image?.free();
    renderer.free();
  }
}
