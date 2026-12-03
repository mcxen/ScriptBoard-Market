import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = process.cwd();
const widgetsDir = path.join(root, "widgets");
const indexPath = path.join(root, "index.json");
const checkOnly = process.argv.includes("--check");

const VALID_KINDS = new Set(["js", "bar"]);
const VALID_CATEGORIES = new Set(["finance", "system", "network", "life", "dev", "other"]);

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
  const file = manifest.file || (manifest.kind === "bar" ? "widget.bar" : "widget.js");
  const srcPath = path.join(widgetsDir, id, file);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing source file widgets/${id}/${file}`);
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
  console.log(`Validated ${widgets.length} widgets OK.`);
} else {
  fs.writeFileSync(indexPath, JSON.stringify(nextIndex, null, 2) + "\n", "utf8");
  console.log(`Wrote index.json with ${widgets.length} widgets.`);
}
