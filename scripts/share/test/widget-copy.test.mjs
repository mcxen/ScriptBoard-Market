import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { englishWidgetCopy, widgetCopy } from "../widget-copy.js";

test("shipped manifests have English titles and descriptions without changing source metadata", async () => {
  const root = new URL("../../../widgets/", import.meta.url);
  const ids = (await readdir(root, { withFileTypes: true })).filter(x => x.isDirectory()).map(x => x.name);
  for (const id of Object.keys(englishWidgetCopy)) {
    assert.ok(ids.includes(id), "orphaned translation: " + id);
    const manifest = JSON.parse(await readFile(new URL(id + "/manifest.json", root), "utf8"));
    const english = widgetCopy(manifest, "en");
    assert.match(english.name, /[A-Za-z]/);
    assert.match(english.description, /[A-Za-z]/);
    assert.doesNotMatch(english.name + english.description, /[\u3400-\u9fff]/);
    assert.deepEqual({ ...english, name: manifest.name, description: manifest.description }, manifest);
    assert.equal(widgetCopy(manifest, "zh"), manifest);
  }
});

test("unknown widgets retain author copy", () => {
  const widget = { id: "future-component", name: "Source name", description: "Source copy" };
  assert.equal(widgetCopy(widget, "en"), widget);
});
