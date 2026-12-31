// 加密货币：币安现货 24h、日 K、U 本位资金费与实时价格线，无需 key。离线或失败时不造数。
// 币种是 vars 里的一个变量：要加币种，在 COINS 里加一行即可（需要币安有该 USDT 合约）。
// 实时：视图选「实时」时，ticker 每 5 秒取一次，历史画成一条会动的线（最近约 15 分钟）。
// Resolve the UI language for each invocation.
function tOf(ctx) {
  const lang = String((ctx && ctx.lang) || "zh").toLowerCase().split(/[-_]/)[0];
  return (zh, en, ja, ru) => lang === "zh" ? zh : lang === "ja" ? (ja || en || zh) : lang === "ru" ? (ru || en || zh) : (en || zh);
}
let t = tOf();
function localizeError(e) {
  const s = String((e && e.message) || e || "");
  if (/timeout|deadline|timed out/i.test(s)) return t("请求超时，请稍后重试", "Request timed out; try again later", "タイムアウトしました。再度お試しください。", "Время ожидания истекло. Повторите позже.");
  if (/network|fetch|offline|connection|dial|dns|resolve/i.test(s)) return t("网络不可用，请检查连接", "Network unavailable; check the connection", "ネットに接続できません。接続をご確認ください。", "Нет доступа к сети. Проверьте подключение.");
  if (/^5\d\d|HTTP 5\d\d|status 5\d\d/i.test(s)) return t("行情服务暂时不可用（5xx）", "Quote service unavailable (5xx)", "相場サービスが利用できません（5xx）", "Сервис котировок недоступен (5xx)");
  if (/^4\d\d|HTTP 4\d\d|status 4\d\d/i.test(s)) return t("行情服务拒绝了请求（4xx）", "Quote service rejected the request (4xx)", "相場サービスが要求を拒否しました（4xx）", "Сервис котировок отклонил запрос (4xx)");
  return s || t("未知错误", "Unknown error", "不明なエラー", "Неизвестная ошибка");
}

const COINS = ["BTC", "ETH", "SOL", "BNB", "XRP", "DOGE"];

export function meta(a) {
  t = tOf(a);
  return {
    name: t("加密货币", "Crypto", "暗号資産", "Криптовалюты"),
    description: t(
      "所选币种的实时价格线、现货、日 K 线和资金费率",
      "Spot price, a live price line, daily candles and funding rate for a coin", "暗号資産の現物価格、リアルタイム推移、日足、資金調達率", "Спотовая цена, график в реальном времени, дневные свечи и ставка финансирования"),
    version: "1.3.1",
    platforms: ["desktop", "mobile"],
    defaultSize: "large",
    menubar: true,
    needs: ["network"],
    icon: "circle-dollar-sign",
    dims: [
      {
        key: "range",
        label: t("视图", "View", "表示", "Вид"),
        options: [
          { value: 0, label: t("实时", "Live", "リアルタイム", "Сейчас") },
          { value: 7, label: t("7 天", "7 days", "7日", "7 дней") },
          { value: 30, label: t("30 天", "30 days", "30日", "30 дней") },
          { value: 60, label: t("60 天", "60 days", "60日", "60 дней") },
        ],
      },
    ],
    vars: [
      {
        key: "coin",
        label: t("币种", "Coin", "銘柄", "Монета"),
        default: "BTC",
        options: COINS.map((c) => ({ value: c, label: c + " / USDT" })),
      },
    ],
    sources: {
      ticker: {
        url: "https://api.binance.com/api/v3/ticker/24hr?symbol={coin}USDT",
        fallbacks: ["https://data-api.binance.vision/api/v3/ticker/24hr?symbol={coin}USDT"],
      },
      klines: {
        url: "https://api.binance.com/api/v3/klines?symbol={coin}USDT&interval=1d&limit=60",
        fallbacks: ["https://data-api.binance.vision/api/v3/klines?symbol={coin}USDT&interval=1d&limit=60"],
      },
      funding: "https://fapi.binance.com/fapi/v1/premiumIndex?symbol={coin}USDT",
    },
    // The ticker is asked for every 5 seconds while the card is on screen; its
    // past answers, 180 of them (15 minutes), are the live line.
    live: { sources: ["ticker"], every: 5 },
    history: ["ticker"],
    historyLimit: 180,
  };
}

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(x);
  return n === n ? n : 0;
}

function pad(n) {
  return (n < 10 ? "0" : "") + n;
}

function mdUTC(ms) {
  const d = new Date(ms);
  return pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
}

// hmsOf is the clock time of ms in the user's zone (tz is its offset in seconds).
function hmsOf(ms, tz) {
  const d = new Date(ms + (tz || 0) * 1000);
  return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) + ":" + pad(d.getUTCSeconds());
}

function signed(n, digits) {
  const s = n.toFixed(digits);
  return n > 0 ? "+" + s : s;
}

// Adaptive quote precision: BTC-sized prices keep 2 decimals with thousands
// grouping; low-priced coins (DOGE/XRP) need 4-6 decimals or the headline
// rounds to "0.12" and the 24h range to "0 – 0".
function groupInt(intPart) {
  return String(intPart).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
function fmtPrice(p) {
  const n = num(p);
  if (!(n > 0)) return "--";
  let digits = n >= 1000 ? 2 : n >= 1 ? 4 : 6;
  let s = n.toFixed(digits);
  if (digits > 2) {
    s = s.replace(/0+$/, "");
    if (s.endsWith(".")) s += "00";
  }
  const dot = s.indexOf(".");
  if (dot >= 0) return groupInt(s.slice(0, dot)) + s.slice(dot);
  return groupInt(s);
}

function priceOf(src) {
  if (!src || src.error) return 0;
  const p = num(src.lastPrice || src.price);
  return p > 0 ? p : 0;
}

function barsOf(src) {
  if (!src || src.error || src.length == null) return [];
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const row = src[i];
    if (!row || row.length < 5) continue;
    const tms = num(row[0]);
    const o = num(row[1]);
    const h = num(row[2]);
    const l = num(row[3]);
    const c = num(row[4]);
    if (tms <= 0 || o <= 0 || h <= 0 || l <= 0 || c <= 0) continue;
    out.push({ t: tms, o: o, h: h, l: l, c: c });
  }
  return out;
}

// liveChart draws the prices the ticker gave, oldest first: each answer of the
// live source is a point (ctx.history.ticker). Two points make a line.
function liveChart(ctx, coin) {
  const hist = (ctx.history && ctx.history.ticker) || [];
  const pts = [];
  for (let i = 0; i < hist.length; i++) {
    const p = hist[i];
    const px = priceOf(p && p.v);
    if (px > 0 && p.t > 0) pts.push({ t: p.t, px: px });
  }
  if (pts.length < 2) return null;
  return {
    type: "line",
    series: [{ name: coin + " / USDT", points: pts.map((p) => p.px) }],
    labels: pts.map((p) => hmsOf(p.t, ctx.tzOffset)),
    xLabels: [hmsOf(pts[0].t, ctx.tzOffset), hmsOf(pts[pts.length - 1].t, ctx.tzOffset)],
  };
}

function empty(title, why, lines) {
  return {
    title: title,
    icon: "circle-dollar-sign",
    big: "--",
    menubar: { title: "—", tooltip: title + " · " + why, click: "menu", icon: "dot", refreshSec: 60 },
    menu: [{ label: title, sub: why, action: "open" }, { label: t("重试", "Retry", "再試行", "Повторить"), action: "refresh" }],
    sub: why,
    lines: lines || [],
    chart: null,
  };
}

export function render(ctx) {
  t = tOf(ctx);
  // Defensive guards: older hosts / bare sandboxes may omit vars or view.
  const vars = (ctx && ctx.vars) || {};
  const view = (ctx && ctx.view) || {};
  const coin = COINS.includes(vars.coin) ? vars.coin : "BTC";
  const title = coin + " · USDT";
  const sources = (ctx && ctx.sources) || {};
  const n = view.range ?? 30;
  const live = n === 0;
  let bars = barsOf(sources.klines);
  if (!live && n > 0 && bars.length > n) bars = bars.slice(-n);
  const lastBar = bars.length ? bars[bars.length - 1] : null;
  const px = priceOf(sources.ticker) || (lastBar ? lastBar.c : 0);
  if (px <= 0) {
    const rawWhy =
      (sources.ticker && sources.ticker.error) ||
      (sources.klines && sources.klines.error) ||
      "";
    const why = rawWhy ? localizeError(rawWhy) : t("无数据", "no data", "データなし", "Нет данных");
    return empty(title, t("未能取到行情：", "Could not fetch quotes: ", "価格を取得できません：", "Не удалось получить котировки: ") + why, [
      t("需要网络才能取币安行情", "Needs the network for Binance quotes", "Binance の価格取得にはネット接続が必要です", "Для котировок Binance требуется сеть"),
    ]);
  }
  const ticker = sources.ticker && !sources.ticker.error ? sources.ticker : null;
  const fromTicker = ticker && ticker.priceChangePercent != null && ticker.priceChangePercent !== "";
  let pct = 0;
  if (fromTicker) {
    pct = num(ticker.priceChangePercent);
  } else if (lastBar && bars.length > 1) {
    const prev = bars[bars.length - 2].c;
    if (prev !== 0) pct = ((lastBar.c - prev) / prev) * 100;
  }
  const lines = [];
  if (ticker) {
    const hi = num(ticker.highPrice);
    const lo = num(ticker.lowPrice);
    if (hi > 0 && lo > 0) {
      lines.push(t("24h ", "24h ", "24時間 ", "24 ч ") + fmtPrice(lo) + " – " + fmtPrice(hi));
    }
  } else if (lastBar) {
    // Ticker failed: the headline is the last daily candle close, not a live quote.
    lines.push(t("实时行情不可用，显示日线收盘价", "Live ticker unavailable; showing last daily close", "リアルタイム価格が取得できないため前日終値を表示", "Текущая цена недоступна. Показано последнее закрытие."));
  }
  if (!live && !lastBar && sources.klines && sources.klines.error) {
    lines.push(t("日 K 线暂不可用：", "Daily candles unavailable: ", "日足を表示できません：", "Дневные свечи недоступны: ") + String(sources.klines.error));
  }
  const fund = sources.funding && !sources.funding.error ? sources.funding : null;
  if (fund && fund.lastFundingRate != null) {
    lines.push(t("资金费 ", "Funding ", "資金調達率 ", "Финансирование ") + signed(num(fund.lastFundingRate) * 100, 4) + "%");
  }
  let chart = null;
  if (live) {
    chart = liveChart(ctx, coin);
    if (!chart) lines.push(t("实时线：正在记录，几秒后出现", "Live line: recording, it appears in a few seconds", "価格を記録しています。数秒でグラフが表示されます。", "Данные записываются. График появится через несколько секунд."));
  }
  // The live series needs two observations. Use daily candles while the
  // first points arrive, and label the temporary timeframe explicitly.
  const warmingUp = live && !chart && !!lastBar;
  if (!chart && lastBar) {
    if (warmingUp) bars = bars.slice(-30);
    chart = {
      type: "candle",
      candles: bars.map((b) => ({ o: b.o, h: b.h, l: b.l, c: b.c })),
      labels: bars.map((b) => mdUTC(b.t)),
      xLabels: [mdUTC(bars[0].t), mdUTC(lastBar.t)],
    };
  }
  return {
    title: warmingUp ? title + t(" · 日线预览", " · Daily preview", " · 日足プレビュー", " · Дневной график") : title,
    icon: "circle-dollar-sign",
    menubar: {
      title: coin + " " + fmtPrice(px), mono: true, icon: pct >= 0 ? "up" : "down",
      tooltip: title + " · " + signed(pct, 2) + "%", click: "menu", refreshSec: 60,
    },
    menu: [
      { label: title, sub: fmtPrice(px), badge: signed(pct, 2) + "%", action: "open" },
      ...lines.map(label => ({ label, disabled: true })),
      { separator: true },
      { label: t("复制价格", "Copy price", "価格をコピー", "Скопировать цену"), copy: String(px) },
      { label: t("刷新行情", "Refresh quote", "価格を更新", "Обновить котировку"), action: "refresh" },
    ],
    big: fmtPrice(px),
    sub: (fromTicker ? t("24h ", "24h ", "24時間 ", "24 ч ") : t("较前一根 ", "vs previous ", "前の足と比べて ", "к пред. свече ")) + signed(pct, 2) + "%",
    lines: lines,
    chart: chart,
    layout: { title: "show" },
  };
}
