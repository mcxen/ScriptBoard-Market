import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = process.cwd();
const widgetsDir = path.join(root, "widgets");
const indexPath = path.join(root, "index.json");
const checkOnly = process.argv.includes("--check");

const VALID_KINDS = new Set(["js", "bar"]);
const VALID_CATEGORIES = new Set(["finance", "system", "network", "life", "dev", "other"]);
const VALID_WINDOWS = new Set(["home", "menuBar", "panel", "desktop", "dock", "detail"]);
const VALID_DETAIL_LAYOUTS = new Set(["centered", "split", "full"]);

function sha256(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

const entries = fs.existsSync(widgetsDir)
  ? fs.readdirSync(widgetsDir, { withFileTypes: true }).filter((d) => d.isDirectory())
  : [];

const widgets = [];
for (const dir of entries) {
  const id = dir.name;
  if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(id)) {
    throw new Error(`Invalid widget directory id: ${id}`);
  }
  const mPath = path.join(widgetsDir, id, "manifest.json");
  if (!fs.existsSync(mPath)) {
    throw new Error(`Missing manifest.json in widgets/${id}`);
  }
  const manifest = JSON.parse(fs.readFileSync(mPath, "utf8"));
  if (manifest.id !== id) {
    throw new Error(`manifest.id (${manifest.id}) != directory (${id})`);
  }
  if (!VALID_KINDS.has(manifest.kind)) {
    throw new Error(`Invalid kind in ${id}: ${manifest.kind}`);
  }
  if (!VALID_CATEGORIES.has(manifest.category || "other")) {
    throw new Error(`Invalid category in ${id}: ${manifest.category}`);
  }
  if (manifest.format !== "scriptboard.package" || manifest.formatVersion !== 1 || manifest.entry !== "component.ir.json") {
    throw new Error(`Widget ${id} must declare SBA v1 format/formatVersion/entry`);
  }
  if (!manifest.hostApi || manifest.hostApi.min !== 1) {
    throw new Error(`Widget ${id} must declare hostApi.min === 1`);
  }
  if (manifest.minAppVersion != null && !/^v?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(String(manifest.minAppVersion).trim())) {
    throw new Error(`Widget ${id} has invalid minAppVersion: ${manifest.minAppVersion}`);
  }
  const file = manifest.file || (manifest.kind === "bar" ? "widget.bar" : "widget.js");
  const srcPath = path.join(widgetsDir, id, file);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing source file widgets/${id}/${file}`);
  }
  const irPath = path.join(widgetsDir, id, "component.ir.json");
  if (!fs.existsSync(irPath)) {
    throw new Error(`Missing component.ir.json in widgets/${id}`);
  }
  const ir = JSON.parse(fs.readFileSync(irPath, "utf8"));
  if (ir.irVersion !== 1 || !ir.provider || ir.provider.adapter !== manifest.kind || ir.provider.entry !== file) {
    throw new Error(`Invalid component.ir.json in widgets/${id}`);
  }
  if (ir.storage != null && (manifest.kind !== "bar" || ir.storage !== "sqlite-kv.v1")) {
    throw new Error(`Unsupported storage in widgets/${id}`);
  }
  const required = ir.requires ?? [];
  if (!Array.isArray(required) || new Set(required).size !== required.length ||
      required.some(key => key !== "windows.v1" && !(key === "sqlite-kv.v1" && ir.storage === key))) {
    throw new Error(`Unsupported SBA requirements in widgets/${id}`);
  }
  if (ir.storage && !manifest.permissions?.includes("storage")) {
    throw new Error(`Missing storage declaration in widgets/${id}`);
  }
  if (ir.views || ir.windows || ir.params) {
    throw new Error(`Native provider in widgets/${id} must declare windows in manifest.presentation`);
  }
  const previews = [manifest.preview, manifest.preview_dark].filter(Boolean);
  if (new Set(previews).size !== previews.length || previews.some(name =>
    !/^preview(-dark)?\.(png|jpe?g|webp)$/.test(name) || !fs.existsSync(path.join(widgetsDir, id, name)))) {
    throw new Error(`Missing or invalid SBA preview in widgets/${id}`);
  }
  const pres = manifest.presentation;
  if (!pres || !Array.isArray(pres.windows) || pres.windows.length === 0) {
    throw new Error(`Widget ${id} missing presentation.windows`);
  }
  const seenWin = new Set();
  for (const w of pres.windows) {
    if (!VALID_WINDOWS.has(w) || seenWin.has(w)) {
      throw new Error(`Invalid or duplicate presentation window ${w} in ${id}`);
    }
    seenWin.add(w);
  }
  if (pres.primaryWindow && !seenWin.has(pres.primaryWindow)) {
    throw new Error(`Widget ${id} primaryWindow (${pres.primaryWindow}) not in windows`);
  }
  if (pres.detailLayout && (!seenWin.has("detail") || !VALID_DETAIL_LAYOUTS.has(pres.detailLayout))) {
    throw new Error(`Widget ${id} has invalid detailLayout (${pres.detailLayout})`);
  }
  const source = fs.readFileSync(srcPath, "utf8");
  const digest = sha256(source);
  if (manifest.sha256 && manifest.sha256 !== digest) {
    throw new Error(`SHA-256 mismatch for ${id}: expected ${manifest.sha256}, got ${digest}`);
  }
  manifest.sha256 = digest;
  manifest.file = file;
  widgets.push(manifest);
}

widgets.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0) || a.id.localeCompare(b.id));

const nextIndex = {
  version: 1,
  repo: "mcxen/ScriptBoard-Market",
  updated_at: widgets.reduce((mx, w) => Math.max(mx, w.updated_at || 0), 0),
  widgets,
};

if (checkOnly) {
  console.log(`Validated ${widgets.length} SBA widgets OK.`);
} else {
  fs.writeFileSync(indexPath, JSON.stringify(nextIndex, null, 2) + "\n", "utf8");
  console.log(`Wrote index.json with ${widgets.length} SBA widgets.`);
}
