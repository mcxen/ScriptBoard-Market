// 实时汇率看板：支持 10 种常见货币与人民币（CNY）双向实时汇率、分时/7天/30天/90天面积曲线、
// 参考基线、统计指标、卡片快捷切币按钮及菜单栏（Menubar）多币种速览。
// 数据源：Yahoo Finance 实时分时与日线（免 key，30s 轮询）+ open.er-api / Frankfurter 多级容灾回退。
// Resolve the UI language for each invocation.
function tOf(ctx) {
  const lang = String((ctx && ctx.lang) || "zh").toLowerCase().split(/[-_]/)[0];
  return (zh, en, ja, ru) => lang === "zh" ? zh : lang === "ja" ? (ja || en || zh) : lang === "ru" ? (ru || en || zh) : (en || zh);
}

const CURRENCIES = [
  { code: "USD", zh: "美元", en: "US Dollar", ja: "米ドル", ru: "Доллар США", unit: 1 },
  { code: "EUR", zh: "欧元", en: "Euro", ja: "ユーロ", ru: "Евро", unit: 1 },
  { code: "JPY", zh: "日元", en: "Japanese Yen", ja: "日本円", ru: "Японская иена", unit: 100 },
  { code: "HKD", zh: "港币", en: "HK Dollar", ja: "香港ドル", ru: "Гонконгский доллар", unit: 1 },
  { code: "GBP", zh: "英镑", en: "British Pound", ja: "英ポンド", ru: "Фунт стерлингов", unit: 1 },
  { code: "KRW", zh: "韩元", en: "Korean Won", ja: "韓国ウォン", ru: "Южнокорейская вона", unit: 1000 },
  { code: "AUD", zh: "澳元", en: "Australian Dollar", ja: "豪ドル", ru: "Австралийский доллар", unit: 1 },
  { code: "SGD", zh: "新加坡元", en: "Singapore Dollar", ja: "シンガポールドル", ru: "Сингапурский доллар", unit: 1 },
  { code: "CAD", zh: "加元", en: "Canadian Dollar", ja: "カナダドル", ru: "Канадский доллар", unit: 1 },
  { code: "CHF", zh: "瑞郎", en: "Swiss Franc", ja: "スイスフラン", ru: "Швейцарский франк", unit: 1 },
];

const BASES = CURRENCIES.map((c) => c.code);
const QUICK_SWITCH = ["USD", "EUR", "JPY", "HKD", "GBP"];
const BASKET_CODES = ["USD", "EUR", "HKD", "JPY", "GBP", "SGD"];

function currencyMeta(code) {
  for (let i = 0; i < CURRENCIES.length; i++) {
    if (CURRENCIES[i].code === code) return CURRENCIES[i];
  }
  return CURRENCIES[0];
}

export function meta(a) {
  const t = tOf(a);
  return {
    name: t("实时汇率", "Live FX", "為替レート", "Курсы валют"),
    description: t(
      "CNY 与常见货币实时汇率、分时/历史曲线与菜单栏多币种速览",
      "Real-time CNY exchange rates, intraday & historical curves, and menu bar tracker", "人民元の為替レートと日中・過去の推移をカードやメニューバーで表示", "Текущие курсы юаня, графики за день и историю в карточке и строке меню"),
    version: "2.1.1",
    platforms: ["desktop", "mobile"],
    defaultSize: "large",
    needs: ["network"],
    icon: "dollar-sign",
    menubar: true,
    dims: [
      {
        key: "range",
        label: t("周期", "Range", "期間", "Период"),
        options: [
          { value: 1, label: t("分时", "1D Live", "当日", "1Д") },
          { value: 7, label: t("7 天", "7D", "7日", "7Д") },
          { value: 30, label: t("30 天", "30D", "30日", "30Д") },
          { value: 90, label: t("90 天", "90D", "90日", "90Д") },
        ],
      },
      {
        key: "dir",
        label: t("方向", "Direction", "換算方向", "Направление"),
        options: [
          { value: 0, label: t("外币 → CNY", "FX → CNY", "外貨 → CNY", "Валюта → CNY") },
          { value: 1, label: t("CNY → 外币", "CNY → FX", "CNY → 外貨", "CNY → валюта") },
        ],
      },
    ],
    vars: [
      {
        key: "base",
        label: t("货币", "Currency", "通貨", "Валюта"),
        default: "USD",
        options: CURRENCIES.map((c) => ({
          value: c.code,
          label: c.code + " · " + t(c.zh, c.en, c.ja, c.ru),
        })),
      },
    ],
    sources: {
      intraday: {
        url: "https://query1.finance.yahoo.com/v8/finance/chart/{base}CNY=X?range=1d&interval=5m",
        fallbacks: [
          "https://query2.finance.yahoo.com/v8/finance/chart/{base}CNY=X?range=1d&interval=5m",
          "https://open.er-api.com/v6/latest/{base}",
        ],
      },
      daily: {
        url: "https://query1.finance.yahoo.com/v8/finance/chart/{base}CNY=X?range=3mo&interval=1d",
        fallbacks: [
          "https://query2.finance.yahoo.com/v8/finance/chart/{base}CNY=X?range=3mo&interval=1d",
          "https://api.frankfurter.dev/v1/{start}..{end}?from={base}&to=CNY",
          "https://api.frankfurter.app/{start}..{end}?from={base}&to=CNY",
        ],
      },
      basket: {
        url: "https://open.er-api.com/v6/latest/CNY",
        fallbacks: ["https://api.frankfurter.dev/v1/latest?base=CNY"],
      },
    },
    live: { sources: ["intraday"], every: 30 },
  };
}

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(x);
  return n === n && isFinite(n) ? n : 0;
}

function pad(n) {
  return (n < 10 ? "0" : "") + n;
}

function fmtHM(sec, tz) {
  const d = new Date((sec + (tz || 0)) * 1000);
  return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
}

function fmtMD(sec, tz) {
  const d = new Date((sec + (tz || 0)) * 1000);
  return pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
}

function parseYahooChart(src, isIntraday, tz) {
  if (!src || src.error || !src.chart || !src.chart.result || !src.chart.result.length) {
    return null;
  }
  const r = src.chart.result[0];
  if (!r) return null;
  const m = r.meta || {};
  const ts = r.timestamp || [];
  const quote = r.indicators && r.indicators.quote && r.indicators.quote[0];
  const closes = (quote && quote.close) || [];
  const labels = [];
  const values = [];
  for (let i = 0; i < ts.length && i < closes.length; i++) {
    const v = num(closes[i]);
    if (v <= 0) continue;
    labels.push(isIntraday ? fmtHM(ts[i], tz) : fmtMD(ts[i], tz));
    values.push(v);
  }
  const spot = num(m.regularMarketPrice) || (values.length ? values[values.length - 1] : 0);
  const prevClose = num(m.chartPreviousClose) || num(m.previousClose) || (values.length ? values[0] : 0);
  const dayHigh = num(m.regularMarketDayHigh);
  const dayLow = num(m.regularMarketDayLow);
  const marketTime = num(m.regularMarketTime);
  if (spot <= 0 && values.length === 0) return null;
  return {
    source: "yahoo",
    spot: spot,
    prevClose: prevClose,
    dayHigh: dayHigh,
    dayLow: dayLow,
    marketTime: marketTime,
    labels: labels,
    values: values,
  };
}

function parseFrankfurterSeries(src) {
  if (!src || src.error || !src.rates) return null;
  const dates = Object.keys(src.rates).sort();
  const labels = [];
  const values = [];
  for (let i = 0; i < dates.length; i++) {
    const row = src.rates[dates[i]];
    const v = row ? num(row.CNY) : 0;
    if (v > 0) {
      labels.push(dates[i].slice(5));
      values.push(v);
    }
  }
  if (values.length === 0) return null;
  return {
    source: "frankfurter",
    spot: values[values.length - 1],
    prevClose: values.length > 1 ? values[values.length - 2] : values[0],
    dayHigh: 0,
    dayLow: 0,
    marketTime: 0,
    labels: labels,
    values: values,
  };
}

function parseSpotFallback(src) {
  if (!src || src.error || !src.rates) return 0;
  return num(src.rates.CNY);
}

function parseBasketCNY(src) {
  if (!src || src.error || !src.rates) return null;
  const out = {};
  const keys = Object.keys(src.rates);
  for (let i = 0; i < keys.length; i++) {
    const v = num(src.rates[keys[i]]);
    if (v > 0) out[keys[i]] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function decimalsFor(v) {
  if (v >= 100) return 2;
  if (v >= 10) return 3;
  if (v >= 0.1) return 4;
  return 5;
}

function signed(n, digits) {
  const s = n.toFixed(digits);
  return n >= 0 ? "+" + s : s;
}

function localizeFxError(t, e) {
  const s = String((e && e.message) || e || "");
  if (/timeout|deadline|timed out/i.test(s)) return t("请求超时，请稍后重试", "Request timed out; try again later", "タイムアウトしました。再度お試しください。", "Время ожидания истекло. Повторите позже.");
  if (/network|fetch|offline|connection|dial|dns|resolve/i.test(s)) return t("网络不可用，请检查连接", "Network unavailable; check the connection", "ネットに接続できません。接続をご確認ください。", "Нет доступа к сети. Проверьте подключение.");
  if (/^5\d\d|HTTP 5\d\d|status 5\d\d/i.test(s)) return t("汇率服务暂时不可用（5xx）", "FX service unavailable (5xx)", "為替サービスが利用できません（5xx）", "Сервис курсов недоступен (5xx)");
  if (/^4\d\d|HTTP 4\d\d|status 4\d\d/i.test(s)) return t("汇率服务拒绝了请求（4xx）", "FX service rejected the request (4xx)", "為替サービスが要求を拒否しました（4xx）", "Сервис отклонил запрос (4xx)");
  return s || t("未知错误", "Unknown error", "不明なエラー", "Неизвестная ошибка");
}

export function render(ctx) {
  const t = tOf(ctx);
  const fmt = (ctx && ctx.format) || {};
  const base = BASES.includes(ctx.vars && ctx.vars.base) ? ctx.vars.base : "USD";
  const cm = currencyMeta(base);
  const range = (ctx.view && ctx.view.range) != null ? ctx.view.range : 1;
  const dir = (ctx.view && ctx.view.dir) || 0; // 0: FX -> CNY, 1: CNY -> FX
  const tz = ctx.tzOffset || 0;

  // Host number formatter (grouping disabled for compact FX quotes); fall
  // back to the local toFixed implementation outside the host sandbox.
  const fmtRate = (v) =>
    fmt.number ? fmt.number(v, { decimals: decimalsFor(v), grouping: false }) : v.toFixed(decimalsFor(v));
  const fmtTrayRate = (v) => {
    const d = v >= 100 ? 1 : v >= 10 ? 2 : v >= 0.1 ? 3 : 4;
    return fmt.number ? fmt.number(v, { decimals: d, grouping: false }) : v.toFixed(d);
  };

  const intra = parseYahooChart(ctx.sources && ctx.sources.intraday, true, tz);
  const daily =
    parseYahooChart(ctx.sources && ctx.sources.daily, false, tz) ||
    parseFrankfurterSeries(ctx.sources && ctx.sources.daily);
  const spotFallback = parseSpotFallback(ctx.sources && ctx.sources.intraday);
  const basket = parseBasketCNY(ctx.sources && ctx.sources.basket);

  let spotCNY = 0;
  let prevCNY = 0;
  let dayHighCNY = 0;
  let dayLowCNY = 0;
  let marketTime = 0;

  if (intra && intra.spot > 0) {
    spotCNY = intra.spot;
    prevCNY = intra.prevClose;
    dayHighCNY = intra.dayHigh;
    dayLowCNY = intra.dayLow;
    marketTime = intra.marketTime;
  } else if (daily && daily.spot > 0) {
    spotCNY = daily.spot;
    prevCNY = daily.prevClose;
  } else if (spotFallback > 0) {
    spotCNY = spotFallback;
    prevCNY = spotFallback;
  } else if (basket && basket[base] > 0) {
    spotCNY = 1 / basket[base];
    prevCNY = spotCNY;
  }

  let seriesLabels = [];
  let seriesValues = [];
  let modeLabel = t("实时分时", "1D Live", "当日", "1Д");
  let refValCNY = 0;

  if (range === 1 && intra && intra.values.length >= 2) {
    seriesLabels = intra.labels;
    seriesValues = intra.values;
    refValCNY = intra.prevClose > 0 ? intra.prevClose : intra.values[0];
    modeLabel = t("实时分时", "1D Live", "当日", "1Д");
  } else if (daily && daily.values.length >= 2) {
    // Frankfurter's {start}..{end} window is fixed to the last 30 days by the
    // host, so a 90D request can only show ~30 points: label the real span.
    const requested = range > 1 ? range : 7;
    const n = daily.source === "frankfurter" && requested > daily.values.length
      ? daily.values.length
      : requested;
    seriesLabels = daily.labels.slice(-n);
    seriesValues = daily.values.slice(-n);
    if (spotCNY > 0 && seriesValues.length > 0) {
      seriesValues = seriesValues.slice();
      seriesValues[seriesValues.length - 1] = spotCNY;
    }
    let sum = 0;
    for (let i = 0; i < seriesValues.length; i++) sum += seriesValues[i];
    refValCNY = sum / seriesValues.length;
    // Label the span actually returned (Yahoo/Frankfurter may give fewer
    // points than the requested 90 days), never the requested window.
    modeLabel = range === 1
      ? t("近 7 天", "7D", "7日", "7Д")
      : t("近 " + seriesValues.length + " 天", seriesValues.length + "D", seriesValues.length + "日", seriesValues.length + "Д");
  } else if (intra && intra.values.length >= 2) {
    seriesLabels = intra.labels;
    seriesValues = intra.values;
    refValCNY = intra.prevClose > 0 ? intra.prevClose : intra.values[0];
    modeLabel = t("实时分时", "1D Live", "当日", "1Д");
  }

  // Quick currency switch buttons are needed in both success and error states.
  const switchActions = [];
  for (let i = 0; i < QUICK_SWITCH.length; i++) {
    const code = QUICK_SWITCH[i];
    switchActions.push({
      id: "fx-" + code,
      label: code,
      style: code === base ? "primary" : "",
      action: "set_var:base=" + code,
    });
  }

  // Offline / all sources failed: never invent a rate or curve. Show "--" with
  // the real reason and keep the menubar + switcher usable.
  if (spotCNY <= 0) {
    const errSrc = (ctx.sources && (ctx.sources.intraday || ctx.sources.daily || ctx.sources.basket)) || {};
    const why = errSrc.error ? localizeFxError(t, errSrc.error) : t("无数据", "no data", "データなし", "Нет данных");
    const pairTitle = dir === 0 ? base + " / CNY" : "CNY / " + base;
    const errMsg = t("未能取到实时汇率：", "Could not fetch live rate: ", "為替レートを取得できません：", "Не удалось получить курс: ") + why;
    return {
      title: pairTitle,
      icon: "dollar-sign",
      big: "--",
      sub: errMsg,
      lines: [errMsg],
      menubar: {
        title: base + " --",
        tooltip: pairTitle + " · " + errMsg,
        mono: true,
        click: "menu",
        icon: "dot",
        refreshSec: 30,
      },
      menu: [{ label: t("立即刷新", "Refresh now", "今すぐ更新", "Обновить"), action: "refresh" }],
      actions: switchActions,
      chart: null,
      layout: { title: "show" },
    };
  }

  // A basket-only fallback gives a spot quote but no series: say so honestly
  // and do not fabricate a 0.00% change or high/low range.
  const referenceOnly = seriesValues.length === 0;
  if (referenceOnly) {
    modeLabel = t("参考汇率", "Reference rate", "参考レート", "Справочный курс");
  }

  // Apply direction (0: base -> CNY, 1: CNY -> base).
  const conv = (v) => (dir === 0 ? v : v > 0 ? 1 / v : 0);
  const spot = conv(spotCNY);
  const prev = conv(prevCNY > 0 ? prevCNY : spotCNY);
  const pts = seriesValues.map(conv);
  const refVal = conv(refValCNY > 0 ? refValCNY : prevCNY);

  let hi = dayHighCNY > 0 && range === 1 ? conv(dir === 0 ? dayHighCNY : dayLowCNY) : 0;
  let lo = dayLowCNY > 0 && range === 1 ? conv(dir === 0 ? dayLowCNY : dayHighCNY) : 0;
  for (let i = 0; i < pts.length; i++) {
    if (hi <= 0 || pts[i] > hi) hi = pts[i];
    if (lo <= 0 || pts[i] < lo) lo = pts[i];
  }
  if (hi <= 0) hi = spot;
  if (lo <= 0) lo = spot;

  const baseRef = range === 1 && prev > 0 ? prev : pts.length > 0 ? pts[0] : spot;
  const delta = referenceOnly ? 0 : spot - baseRef;
  const pct = !referenceOnly && baseRef > 0 ? (delta / baseRef) * 100 : 0;
  const up = delta >= 0;
  // Semantic up/down hues stay distinguishable on both themes; the signed
  // numbers and +/- text carry the meaning, not color alone.
  const dark = !!(ctx && ctx.dark);
  const curveColor = up ? (dark ? "#4ADE80" : "#2A7B62") : (dark ? "#FB923C" : "#C2410C");

  const pair = dir === 0 ? base + " / CNY" : "CNY / " + base;
  const title = pair + " · " + modeLabel;
  const bigStr = fmtRate(spot);

  // Friendly conversion hint (e.g. 100 JPY = 4.12 CNY or 100 CNY = 15.04 USD).
  let convHint = "";
  if (dir === 0) {
    if (cm.unit > 1) {
      convHint = cm.unit + " " + base + " = " + (spotCNY * cm.unit).toFixed(2) + " CNY";
    } else {
      convHint = "100 CNY ≈ " + (100 / spotCNY).toFixed(2) + " " + base;
    }
  } else {
    convHint = "100 CNY = " + (spot * 100).toFixed(2) + " " + base;
  }

  const timeTag =
    marketTime > 0
      ? " · " +
        (fmt.time
          ? fmt.time(marketTime * 1000, { offset: tz, seconds: false })
          : fmtHM(marketTime, tz))
      : "";
  const changeText = signed(pct, 2) + "% (" + signed(delta, decimalsFor(spot)) + ")";
  const sub = referenceOnly
    ? t(cm.zh, cm.en, cm.ja, cm.ru) + " · " + modeLabel + timeTag
    : t(cm.zh, cm.en, cm.ja, cm.ru) + " · " + changeText + timeTag;

  const stats = referenceOnly
    ? [
        { label: range === 1 ? t("日内最高", "Day high", "本日の高値", "Макс. за день") : t("区间最高", "High", "高値", "Максимум"), value: "--" },
        { label: range === 1 ? t("日内最低", "Day low", "本日の安値", "Мин. за день") : t("区间最低", "Low", "安値", "Минимум"), value: "--" },
        { label: range === 1 ? t("今日涨跌", "Today", "本日", "Сегодня") : t("区间涨跌", "Change", "変動", "Изменение"), value: "--" },
        { label: t("快捷换算", "Convert", "換算", "Конвертация"), value: convHint },
      ]
    : [
        { label: range === 1 ? t("日内最高", "Day high", "本日の高値", "Макс. за день") : t("区间最高", "High", "高値", "Максимум"), value: fmtRate(hi) },
        { label: range === 1 ? t("日内最低", "Day low", "本日の安値", "Мин. за день") : t("区间最低", "Low", "安値", "Минимум"), value: fmtRate(lo) },
        {
          label: range === 1 ? t("今日涨跌", "Today", "本日", "Сегодня") : t("区间涨跌", "Change", "変動", "Изменение"),
          value: signed(pct, 2) + "%",
          tone: up ? "up" : "down",
        },
        { label: t("快捷换算", "Convert", "換算", "Конвертация"), value: convHint },
      ];

  // Build chart with the main curve (cards shade line charts as an area) plus
  // a dashed reference baseline. "line" is the registered JS chart type;
  // "area" is a render style, not a WidgetSpec type.
  let chart = null;
  if (pts.length >= 2) {
    const series = [{ name: pair, color: curveColor, points: pts }];
    if (refVal > 0) {
      const refPts = [];
      for (let i = 0; i < pts.length; i++) refPts.push(refVal);
      series.push({
        name: range === 1 ? t("昨收", "Prev", "前日終値", "Пред. закр.") : t("均线", "Avg", "平均", "Среднее"),
        color: "#9CA3AF",
        points: refPts,
        dashed: true,
      });
    }
    chart = {
      type: "line",
      series: series,
      labels: seriesLabels,
      xLabels: [String(seriesLabels[0]), String(seriesLabels[seriesLabels.length - 1])],
    };
  }

  // Build rich Menubar dropdown menu with live CNY basket overview + quick switchers.
  const headline = referenceOnly
    ? pair + "  " + bigStr + "  · " + modeLabel
    : pair + "  " + bigStr + "  (" + signed(pct, 2) + "%)";
  const menu = [
    { label: headline },
    { label: convHint },
  ];
  if (basket) {
    menu.push({ separator: true });
    for (let i = 0; i < BASKET_CODES.length; i++) {
      const code = BASKET_CODES[i];
      const r = basket[code];
      if (!r || r <= 0) continue;
      const info = currencyMeta(code);
      const perUnit = (1 / r) * info.unit;
      const prefix = info.unit > 1 ? info.unit + " " + code : "1 " + code;
      menu.push({
        label: prefix + " = " + perUnit.toFixed(info.unit > 1 ? 2 : 4) + " CNY",
        action: "set_var:base=" + code,
      });
    }
  }
  menu.push(
    { separator: true },
    { label: t("复制汇率", "Copy rate", "レートをコピー", "Скопировать курс"), action: "copy_headline" },
    { label: t("立即刷新", "Refresh now", "今すぐ更新", "Обновить"), action: "refresh" }
  );

  // Copy button joins the shared quick-switch row.
  const actions = switchActions.slice();
  actions.push({
    id: "fx-copy",
    label: t("复制", "Copy", "コピー", "Копировать"),
    icon: "copy",
    action: "copy:" + pair + " " + bigStr,
  });

  return {
    title: title,
    icon: "dollar-sign",
    big: bigStr,
    sub: sub,
    lines: [],
    stats: stats,
    menubar: {
      title: (dir === 0 ? base : "CNY") + " " + fmtTrayRate(spot),
      tooltip: referenceOnly
        ? pair + " " + bigStr + " · " + modeLabel + " · " + convHint
        : pair + " " + bigStr + " (" + signed(pct, 2) + "%) · " + convHint,
      mono: true,
      click: "menu",
      icon: "dot",
      refreshSec: 30,
    },
    menu: [{ label: t("查看汇率走势", "Open exchange rates", "為替レートの詳細を開く", "Открыть курсы валют"), action: "open" }, ...menu],
    actions: actions,
    chart: chart,
    layout: { title: "show", stats: "hide" },
  };
}
