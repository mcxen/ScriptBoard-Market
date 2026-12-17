import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { initWasm } from "@resvg/resvg-wasm";
import { artwork, previewData, renderPNG, validID } from "../art.js";
import { page } from "../page.js";

const widget = {
  id: "demo-1", name: '演示"><script>alert(0)</script>', kind: "bar",
  description: "<img src=x onerror=alert(1)>", author: "A&B", version: "1.0",
  preview: "../../bad.png", category: "__proto__", sha256: "abc123"
};

test("public share pages escape market text and provide metadata without JavaScript", () => {
  assert.ok(validID(widget.id));
  for (const id of ["a", "publish", "a/b", "id?x", "x".repeat(49)]) assert.equal(validID(id), false);
  const html = page(widget, false);
  assert.ok(!html.includes("<script>") && !html.includes("bad.png") && !html.includes("<img src=x"));
  assert.match(html, /og:image" content="https:\/\/b\.xpai\.uk\/ScriptBoard-Market\/w\/demo-1\/cover\.png/);
  assert.match(html, /github\.com\/mcxen\/ScriptBoard-Market\/blob\/main\/share\/demo-1.md/);
  assert.ok(!html.includes("pages.dev"));
  assert.match(html, /scriptboard:\/\/widget\/demo-1/);
  assert.match(html, /A&amp;B/);
  assert.ok(!html.includes('data-package="android"'));
  assert.ok(page({ ...widget, kind: "js" }, true).includes('data-package="android"'));
});

test("poster and social image render using the shipped font without a preview", async () => {
  await initWasm(await readFile(new URL(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm"))));
  const font = await readFile("share-sc.ttf");
  assert.equal(previewData(new Uint8Array(30)), "");
  for (const [poster, width, height] of [[true, 1080, 1440], [false, 1200, 630]]) {
    const bytes = Buffer.from(renderPNG(artwork(widget, null, poster), font));
    assert.equal(bytes.readUInt32BE(16), width);
    assert.equal(bytes.readUInt32BE(20), height);
  }
});

test("desktop recommendations and mobile handoff", async () => {
  const script = await readFile("share.js", "utf8");
  for (const [platform, agent, arch, kind, expected] of [
    ["macOS", "", "", "bar", "macos"], ["Win32", "", "arm", "js", "windows-arm64"],
    ["Linux", "", "x86", "bar", "linux-x64"], ["Linux", "Android", "", "js", "android"],
    ["Linux", "Android", "", "bar", null], ["MacIntel", "iPhone", "", "js", null]
  ]) {
    const elements = new Map();
    const document = {
      body: { dataset: { kind } }, documentElement: { lang: "zh-CN" },
      querySelectorAll: selector => selector === "[data-package]" ? [elements.get("#download")] : [],
      querySelector(key) {
        if (!elements.has(key)) elements.set(key, {dataset:{}});
        return elements.get(key);
      }
    };
    const fetch = async () => ({json: async () => platform === "macOS" ? {tag_name:"v2.0.0",assets:[{name:"scriptboard-2.0.0.dmg"}]} : {message:"rate limited"}});
    runInNewContext(script, { document, fetch, navigator: {
      userAgent: agent, userAgentData: { platform, getHighEntropyValues: async () => ({ architecture: arch }) }
    } });
    await new Promise(resolve => setImmediate(resolve));
    if (expected) assert.equal(elements.get("#download").dataset.package, expected);
    else assert.equal(elements.get("#desktop").hidden, true);
    if (expected === "macos") assert.equal(elements.get("#download").href, "https://github.com/mcxen/ScriptBoard/releases/download/v2.0.0/scriptboard-2.0.0.dmg");
    if (expected === "windows-arm64") assert.equal(elements.get("#download").href, "https://github.com/mcxen/ScriptBoard/releases/download/v0.1.40/scriptboard-setup-0.1.40-arm64.exe");
  }
});

