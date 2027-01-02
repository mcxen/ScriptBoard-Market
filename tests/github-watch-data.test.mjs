import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const barPath = new URL("../widgets/github-watch/widget.bar", import.meta.url);
const mockPath = new URL("../widgets/github-watch/mock.json", import.meta.url);

function loadWidget(options = {}) {
  const storageMap = new Map(Object.entries(options.storage || {}));
  const opened = [];
  const copied = [];
  const notified = [];
  const fetchCalls = [];
  const nav = {
    current: () => "overview",
    params: () => ({}),
    push() {},
    replace() {},
    pop() {},
  };
  const ui = new Proxy({}, {
    get: (_, key) => key === "createNav" ? () => nav : (...args) => ({ helper: key, args }),
  });
  const ctx = {
    h: (type, props, ...children) => ({ type, props, children }),
    $ui: ui,
    console,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [Date.UTC(2027, 0, 2, 2, 45, 0)])); }
      static now() { return Date.UTC(2027, 0, 2, 2, 45, 0); }
    },
    fetch: async (url, init) => {
      fetchCalls.push({ url, headers: (init && init.headers) || {} });
      return options.fetch ? options.fetch(url, init) : { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
    },
    $metrix: {
      lang: "zh-CN",
      storage: {
        get: (k) => storageMap.get(k) || "",
        set: (k, v) => storageMap.set(k, String(v)),
        getJSON: (k, fb) => {
          try { return storageMap.has(k) ? JSON.parse(storageMap.get(k)) : fb; } catch { return fb; }
        },
        setJSON: (k, v) => storageMap.set(k, JSON.stringify(v)),
      },
      openURL: (u) => opened.push(u),
      copy: (t) => copied.push(t),
      invalidate() {},
      openDetail() {},
      notify: async (n) => notified.push(n),
    },
  };
  return {
    ctx,
    storageMap,
    opened,
    copied,
    notified,
    fetchCalls,
    async eval(expr = "widget") {
      const xml = await readFile(barPath, "utf8");
      const script = xml.match(/<script><!\[CDATA\[([\s\S]*?)\]\]><\/script>/)?.[1];
      assert.ok(script, "missing CDATA script");
      const code = script.replace(/\bexport default\s+\{/, "globalThis.widget = {") + "\n" + expr;
      return vm.runInNewContext(code, ctx, { timeout: 1000 });
    },
  };
}

function jsonResp(status, data, headers = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => lower[String(k).toLowerCase()] ?? null },
    json: async () => data,
  };
}

test("validates owner/repo and safe GitHub URLs", async () => {
  const host = loadWidget();
  const helpers = await host.eval("({ validOwnerRepo, safeGitHubURL, safeAvatarURL })");
  assert.equal(helpers.validOwnerRepo("mcxen/ScriptBoard"), true);
  assert.equal(helpers.validOwnerRepo("../evil"), false);
  assert.equal(helpers.validOwnerRepo("owner/.."), false);
  assert.equal(helpers.validOwnerRepo("no-slash"), false);
  assert.equal(helpers.safeGitHubURL("https://github.com/mcxen/ScriptBoard/releases/download/v1/a.dmg"), "https://github.com/mcxen/ScriptBoard/releases/download/v1/a.dmg");
  assert.equal(helpers.safeGitHubURL("http://github.com/mcxen/ScriptBoard"), "");
  assert.equal(helpers.safeGitHubURL("https://evil.example.com/a.dmg"), "");
  assert.equal(helpers.safeAvatarURL("https://avatars.githubusercontent.com/u/1?v=4"), "https://avatars.githubusercontent.com/u/1?v=4");
  assert.equal(helpers.safeAvatarURL("https://evil.example.com/a.png"), "");
});

test("recommends matching installer per platform and skips drafts", async () => {
  const mock = JSON.parse(await readFile(mockPath, "utf8"));
  const host = loadWidget();
  const { projectRelease, pickRecommendedAsset } = await host.eval("({ projectRelease, pickRecommendedAsset })");
  assert.equal(projectRelease({ tag_name: "v0.3.17-beta.3", draft: true, assets: [] }), null);
  const rel = projectRelease(mock.repos["mcxen/ScriptBoard"].latestRelease);
  assert.equal(pickRecommendedAsset(rel, { platform: "darwin", inputs: { preferredAsset: "auto" } }).name, "scriptboard-0.3.16.dmg");
  assert.equal(pickRecommendedAsset(rel, { platform: "windows", inputs: { preferredAsset: "auto" } }).name, "scriptboard-setup-0.3.16-amd64.exe");
  assert.equal(pickRecommendedAsset(rel, { platform: "linux", inputs: { preferredAsset: "auto" } }).name, "scriptboard_0.3.16_amd64.deb");
  assert.equal(pickRecommendedAsset(rel, { platform: "android", inputs: { preferredAsset: "auto" } }).name, "scriptboard-0.3.16.apk");
  assert.equal(pickRecommendedAsset(rel, { platform: "darwin", inputs: { preferredAsset: "source" } }).isSource, true);
});

test("handles 404 releases, rate limits, and never persists optional token", async () => {
  const mock = JSON.parse(await readFile(mockPath, "utf8"));
  const rl = { "x-ratelimit-remaining": "54", "x-ratelimit-limit": "60", "x-ratelimit-reset": "1798864000" };
  const secretToken = "ghp_TEST_SECRET_DO_NOT_STORE_123456";
  const host = loadWidget({
    fetch: async (url) => {
      if (url.endsWith("/users/mcxen")) return jsonResp(200, mock.account, rl);
      if (url.includes("/users/mcxen/repos")) return jsonResp(200, mock.accountRepos, rl);
      if (url.endsWith("/repos/mcxen/ScriptBoard")) return jsonResp(200, mock.repos["mcxen/ScriptBoard"].meta, rl);
      if (url.endsWith("/repos/mcxen/ScriptBoard/releases/latest")) return jsonResp(200, mock.repos["mcxen/ScriptBoard"].latestRelease, rl);
      if (url.includes("/repos/mcxen/ScriptBoard/actions/runs/53234959454/jobs")) return jsonResp(200, mock.repos["mcxen/ScriptBoard"].jobsByRun["53234959454"], rl);
      if (url.includes("/repos/mcxen/ScriptBoard/actions/runs")) return jsonResp(200, mock.repos["mcxen/ScriptBoard"].runs, rl);
      if (url.endsWith("/repos/mcxen/ScriptBoard-Market")) return jsonResp(200, mock.repos["mcxen/ScriptBoard-Market"].meta, rl);
      if (url.endsWith("/repos/mcxen/ScriptBoard-Market/releases/latest")) return jsonResp(404, { message: "Not Found" }, rl);
      if (url.includes("/repos/mcxen/ScriptBoard-Market/actions/runs")) return jsonResp(200, mock.repos["mcxen/ScriptBoard-Market"].runs, rl);
      return jsonResp(404, { message: "Not Found" }, rl);
    },
  });
  const widget = await host.eval("widget");
  const env = { lang: "zh-CN", platform: "darwin", inputs: { username: "mcxen", repos: "mcxen/ScriptBoard, mcxen/ScriptBoard-Market", token: secretToken } };
  await widget.scheduled(env);

  // Token sent only to api.github.com and never written to storage
  assert.ok(host.fetchCalls.length >= 6);
  assert.ok(host.fetchCalls.every(c => c.url.startsWith("https://api.github.com/") && c.headers.Authorization === "Bearer " + secretToken));
  const saved = host.storageMap.get("github_watch_v1") || "";
  assert.ok(saved.length > 100);
  assert.ok(!saved.includes(secretToken), "token must never be persisted");
  const parsed = JSON.parse(saved);
  assert.equal(parsed.repos["mcxen/ScriptBoard-Market"].noReleases, true);
  assert.equal(parsed.repos["mcxen/ScriptBoard"].releases[0].tagName, "v0.3.16");
  assert.equal(parsed.repos["mcxen/ScriptBoard"].jobsByRun["53234959454"].jobs.length, 6);

  const rendered = JSON.stringify(widget.render(env));
  assert.ok(rendered.includes("v0.3.16"));
  assert.ok(rendered.includes("Build darwin/universal"));
  assert.ok(!rendered.includes(secretToken), "token must never appear in rendered output");
});

test("backs off cleanly on 403 rate limit while keeping cached data", async () => {
  const host = loadWidget({
    storage: {
      github_watch_v1: JSON.stringify({
        v: 1,
        customRepos: [],
        rateLimit: { remaining: 0, limit: 60, reset: 1798864000 },
        accounts: {},
        repos: {
          "mcxen/ScriptBoard": {
            meta: { fullName: "mcxen/ScriptBoard", name: "ScriptBoard" },
            metaAt: 1,
            releases: [{ id: "1", tagName: "v0.3.16", name: "v0.3.16", publishedAt: "2026-12-31T00:00:00Z", assets: [] }],
            releasesAt: 1,
            releasesMode: "stable",
            noReleases: false,
            runs: [],
            runsAt: 1,
            jobsByRun: {},
          },
        },
        notified: {},
      }),
    },
    fetch: async () => jsonResp(403, { message: "rate limit" }, { "x-ratelimit-remaining": "0", "x-ratelimit-limit": "60", "x-ratelimit-reset": "1798864000" }),
  });
  const widget = await host.eval("widget");
  const env = { lang: "en-US", platform: "linux", inputs: { username: "mcxen", repos: "mcxen/ScriptBoard" } };
  await widget.scheduled(env);
  const out = JSON.stringify(widget.render(env));
  assert.ok(out.includes("v0.3.16"), "cached release must remain visible on rate limit");
  assert.ok(out.includes("rate limit"), "rate-limit warning should be displayed");
});
