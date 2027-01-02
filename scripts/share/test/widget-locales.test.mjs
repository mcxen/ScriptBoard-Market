import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const widgets = new URL("../../../widgets/", import.meta.url);
const source = (id, ext) => readFile(new URL(id + "/widget." + ext, widgets), "utf8");

function denySideEffect() {
  throw new Error("Widget localization snapshots must not perform external actions");
}
function h(type, props, ...children) {
  return { type, props, children };
}
function runtimeGlobals(saved = {}) {
  const nav = { current: () => "list", params: () => ({}), push: denySideEffect, replace: denySideEffect, pop: denySideEffect };
  const ui = new Proxy({}, { get: (_, key) => key === "createNav" ? () => nav : (...args) => ({ helper: key, args }) });
  return {
    h, $ui: ui, fetch: denySideEffect,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [Date.UTC(2026, 11, 31, 12)])); }
      static now() { return Date.UTC(2026, 11, 31, 12); }
    },
    $metrix: {
      storage: { get: key => saved[key] || "", getJSON: (_key, fallback) => fallback, set: denySideEffect, setJSON: denySideEffect },
      fetch: denySideEffect, fetchJSON: denySideEffect, openURL: denySideEffect,
      invalidate: denySideEffect, openDetail: denySideEffect, copy: denySideEffect,
      resource: () => ({ data: null, loading: false }),
    },
  };
}
const bar = async (id, saved, expression = "widget") => {
  const xml = await source(id, "bar");
  const script = xml.match(/<script><!\[CDATA\[([\s\S]*?)\]\]><\/script>/)?.[1];
  assert.ok(script, "missing BAR script: " + id);
  const globals = runtimeGlobals(saved);
  return vm.runInNewContext(script.replace(/\bexport default\s+\{/, "globalThis.widget = {").replace(/\bexport\s+(?=(?:async\s+)?function\b)/g, "") + "\n" + expression, globals, { timeout: 1000 });
};
const js = async id => {
  const script = await source(id, "js");
  const globals = runtimeGlobals();
  return vm.runInNewContext(script.replace(/\bexport\s+(?=(?:async\s+)?function\b)/g, "") + "\n({ meta, render })", globals, { timeout: 1000 });
};

const barCases = [
  ["agy-resets", {}, ["Gemini の上限リセット", "Сброс квот Gemini", "配额重置追踪", "Gemini Quota Resets"]],
  ["open-slum", {}, ["データなし", "Нет данных", "暂无数据", "No data"]],
  ["v2ex-reader", {}, ["公開リーダー", "Публичный ридер", "公开阅读", "Public reader"]],
  ["anime-airing", {}, ["配信カレンダー", "Расписание аниме", "放送日历", "Airing Calendar"]],
  ["anime-trending", {}, ["今期の人気作", "Популярное в сезоне", "本季热度榜", "Trending This Season"]],
  ["douban-daily-poster", {}, ["Douban 日替わりポスター", "Постер дня Douban", "豆瓣每日海报", "Douban Daily Poster"]],
  ["edge-health-glass", {}, ["サンプルデータ", "Пример данных", "示例数据", "Sample data"]],
  ["github-watch", {}, ["フォロー中", "Отслеживаемые", "关注仓库", "Watched"]],
  ["weather-pastel-cards", { demo: true }, ["7日間予報", "Прогноз на 7 дней", "未来 7 日预报", "7-day forecast"]],
  ["world-clock-map", {}, ["世界時計", "Мировые часы", "世界时钟", "World Clock"]],
];
for (const [id, inputs, labels] of barCases) {
  test(id + " renders locale-specific UI on language changes in the same realm", async () => {
    const widget = await bar(id);
    for (const [i, lang] of ["ja-JP", "ru-RU", "zh-CN", "en-US"].entries()) {
      const view = widget.render({ lang, inputs, theme: "dark" });
      assert.ok(JSON.stringify(view).includes(labels[i]), lang + " needs " + labels[i]);
    }
    const expected = JSON.stringify(widget.render({ lang: "en", inputs }));
    assert.equal(JSON.stringify(widget.render({ lang: "fr", inputs })), expected);
  });
}

test("weather translations retain every interpolation placeholder", async () => {
  const copy = await bar("weather-pastel-cards", {}, "I18N");
  const tokens = text => Array.from(String(text).matchAll(/\{\w+\}/g), x => x[0]).sort();
  for (const lang of ["ja", "ru"]) {
    assert.deepEqual(Object.keys(copy[lang]).sort(), Object.keys(copy.en).sort());
    for (const [key, text] of Object.entries(copy.en)) {
      if (typeof text === "string") assert.deepEqual(tokens(copy[lang][key]), tokens(text), lang + " " + key);
    }
    assert.deepEqual(Object.keys(copy[lang].cond).sort(), Object.keys(copy.en.cond).sort());
    assert.equal(copy[lang].weekdays.length, 7);
  }
});

test("V2EX leaves titles and author names from the feed intact", async () => {
  const title = "用户发帖标题 Example";
  const author = "fixture_author";
  const widget = await bar("v2ex-reader", {
    "public-reading.v1": JSON.stringify({v: 2, items: [{
      key: "feed:hot", at: Date.UTC(2026, 11, 31, 12),
      data: [{id: "123", title, author, node: "node", count: 0}],
    }]}),
  });
  for (const lang of ["zh", "en", "ja", "ru"]) {
    const view = JSON.stringify(widget.render({lang}));
    assert.ok(view.includes(title), lang);
    assert.ok(view.includes(author), lang);
  }
});

const localizedDataCases = [
  ["agy-resets-card", ["リセット記録はまだありません", "Записей о сбросе пока нет", "暂无重置记录", "No reset record yet"], ["AgyResets", "AgyResets", "AgyResets", "AgyResets"]],
  ["ip-dashboard", ["ネットワーク情報を待っています", "Ожидание сведений о сети", "等待网络探测完成", "Waiting for network probe"], ["IP とネットワーク", "IP и сеть", "IP 与网络看板", "IP & Network"]],
  ["magpie-quotas-card", ["Magpie に接続できません", "Magpie недоступен", "Magpie 未连接", "Magpie unreachable"], ["Magpie 利用枠", "Квоты Magpie", "Magpie 额度", "Magpie Quotas"]],
  ["gold-kv", ["金価格を取得できません", "Не удалось получить цены", "未能取到金价", "Could not fetch gold"], ["店頭金価格", "Золото в магазинах", "门市金价", "Store gold"]],
  ["fx-rates", ["為替レートを取得できません", "Не удалось получить курс", "未能取到实时汇率", "Could not fetch live rate"], ["為替レート", "Курсы валют", "实时汇率", "Live FX"]],
  ["crypto-spot", ["価格を取得できません", "Не удалось получить котировки", "未能取到行情", "Could not fetch quotes"], ["暗号資産", "Криптовалюты", "加密货币", "Crypto"]],
  ["aqi-neon", ["大気質を取得できません", "Не удалось получить данные о воздухе", "未能取到空气质量", "Could not fetch air quality"], ["大気質", "Качество воздуха", "空气质量", "Air quality"]],
];
for (const [id, errors, names] of localizedDataCases) {
  test(id + " localizes both metadata and empty-state rendering", async () => {
    const widget = await js(id);
    const base = { sources: {}, vars: {}, view: {}, now: Date.UTC(2026, 11, 31, 12) };
    for (const [i, lang] of ["ja-JP", "ru-RU", "zh-CN", "en-US", "fr"].entries()) {
      const meta = widget.meta({ lang });
      assert.equal(meta.name, names[Math.min(i, 3)]);
      if (i < 2) assert.notEqual(meta.description, widget.meta({ lang: "en" }).description);
      assert.ok(widget.render({ ...base, lang }).sub.includes(errors[Math.min(i, 3)]));
    }
  });
}

function displayScript(xml) {
  const code = xml.match(/<script><!\[CDATA\[([\s\S]*?)\]\]><\/script>/)?.[1];
  assert.ok(code);
  new vm.Script(code.replace(/\bexport default\s+\{/, "globalThis.widget = {"));
  return code;
}

test("Coolapk locale dictionaries keep author placeholders in ordinary reading UI", async () => {
  const code = displayScript(await source("coolapk-reader", "bar"));
  // Evaluate only the copy dictionary and interpolation helper; do not start the provider.
  const part = code.match(/const I18N = \{[\s\S]+?^let lang = "zh";\nfunction tr\(key, vars\) \{[\s\S]+?^\}/m)?.[0];
  assert.ok(part);
  for (const [language, selected, author] of [
    ["ja", "投稿を選択", "@fixture_author に返信"],
    ["ru", "Выберите публикацию", "Ответ @fixture_author"],
  ]) {
    const checks = vm.runInNewContext(part + "\nlang = " + JSON.stringify(language) + "; [tr('selectPost'),tr('replyAuthorPrefix',{name:'fixture_author'}), tr('login')]", {}, { timeout: 1000 });
    assert.equal(checks[0], selected);
    assert.equal(checks[1], author);
    assert.equal(checks[2], "Sign in");
  }
});

test("Wi-Fi Permit translates only informational labels and uses original fallback", async () => {
  const code = displayScript(await source("wifi-permit", "bar"));
  // Read the presentation dictionaries only. No command bridge is initialized.
  const part = code.match(/const I18N = \{[\s\S]+?^    function t\(lang\) \{[\s\S]+?^    \}/m)?.[0];
  assert.ok(part);
  const checks = vm.runInNewContext(part + "\n[t('ja-JP').ssidLabel, t('ru-RU').ssidLabel, t('en').ssidLabel, t('zh').ssidLabel, t('id').ssidLabel]", {}, { timeout: 1000 });
  assert.deepEqual(Array.from(checks), ["ネットワーク名", "Имя сети", "Network SSID", "网络名称", "Network SSID"]);
});

test("Magpie panel's quota display localizes independently of the provider", async () => {
  const code = displayScript(await source("magpie-quotas", "bar"));
  const part = code.match(/let displayLocale = "zh";\n    function uiText\(en, english, zh, ja, ru\) \{[\s\S]+?^    \}/m)?.[0];
  const balance = code.match(/uiText\(en, "Balance", "[^"]+", "[^"]+", "[^"]+"\)/)?.[0];
  assert.ok(part && balance);
  for (const [lang, message] of [["ja", "残高"], ["ru", "Баланс"], ["en", "Balance"]]) {
    assert.equal(vm.runInNewContext(part + "\nlet en = true; displayLocale = " + JSON.stringify(lang) + "; " + balance, {}, { timeout: 1000 }), message);
  }
});
