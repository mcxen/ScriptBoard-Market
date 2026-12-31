// Magpie 供应商额度监控（社区/本地卡片）：
// 通过本地 Magpie 网关（默认 http://127.0.0.1:3425）监控各订阅窗口剩余额度、余额、重置时间、实时并发与 30 日用量。
// API 协议来自开源项目 yetone/magpie（GET /v1/magpie/quotas?kept=1, /api/hello, /v1/magpie/usage, /v1/magpie/concurrency）。
let EN = false;
let locale = "zh";
function setLocale(lang) {
  const tag = String(lang || "zh").toLowerCase().split(/[-_]/)[0];
  locale = tag === "zh" || tag === "ja" || tag === "ru" ? tag : "en";
  EN = locale !== "zh";
}
const t = (zh, en, ja, ru) => locale === "zh" ? zh : locale === "ja" ? (ja || en) : locale === "ru" ? (ru || en) : en;

// Parse a user-pasted gateway without relying on the URL global (the card JS
// runtime does not provide it). Returns {base, host, proto}.
//   http://host:8080 | http://host:8080/ | http://host:8080/v1 |
//   http://host:8080/v1/ | host:8080  ->  http://host:8080
// A reverse-proxy path prefix other than a trailing /v1 is preserved.
function parseGateway(raw) {
  const fallback = { base: "http://127.0.0.1:3425", host: "127.0.0.1", proto: "http:" };
  let s = String(raw == null ? "" : raw).trim();
  if (!s) return fallback;
  let proto = "http:";
  const sm = /^([a-z][a-z0-9+.-]*):\/\//i.exec(s);
  if (sm) {
    proto = sm[1].toLowerCase() + ":";
    s = s.slice(sm[0].length);
  }
  // Drop any query/fragment pasted into the base.
  const q = s.search(/[?#]/);
  if (q >= 0) s = s.slice(0, q);
  let hostport = s;
  let path = "";
  const slash = s.indexOf("/");
  if (slash >= 0) {
    hostport = s.slice(0, slash);
    path = s.slice(slash);
  }
  path = path.replace(/\/+$/, "");
  if (/\/v1$/i.test(path)) path = path.replace(/\/v1$/i, "");
  path = path.replace(/\/+$/, "");
  if (!hostport) return fallback;
  const at = hostport.lastIndexOf("@");
  if (at >= 0) hostport = hostport.slice(at + 1);
  let host = hostport;
  if (hostport.charAt(0) === "[") {
    const close = hostport.indexOf("]");
    if (close > 0) host = hostport.slice(1, close);
  } else {
    const colon = hostport.lastIndexOf(":");
    if (colon >= 0) host = hostport.slice(0, colon);
  }
  const base = proto + "//" + hostport + (path && path !== "/" ? path : "");
  return { base, host: host.toLowerCase().replace(/\.$/, ""), proto };
}

function normalizeGateway(raw) {
  return parseGateway(raw).base;
}

function isLoopbackHostname(hostname) {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".localhost");
}

// True when the gateway is plain HTTP to a non-loopback host.
function isInsecureBearerGateway(gateway) {
  const g = parseGateway(gateway);
  return g.proto === "http:" && !isLoopbackHostname(g.host);
}

// The host expands {gateway} with a raw string replacement at request time
// (engine.ExpandVars): no vars transforms, no URL encoding, and meta(ctx) only
// receives {lang} (no chosen vars), so a declarative template cannot normalize
// the value itself. Enumerate suffix/scheme forms as host fallback candidates;
// the first candidate that returns valid JSON wins. The default bare-origin
// input always succeeds on candidate #1 with no extra request.
function v1SourceCandidates(pathWithQuery) {
  const p = String(pathWithQuery).replace(/^\/+/, "");
  const pNoV1 = p.replace(/^v1\//i, "");
  return [
    "{gateway}/" + p,
    "{gateway}" + p,
    "{gateway}/" + pNoV1,
    "{gateway}" + pNoV1,
    "http://{gateway}/" + p,
    "http://{gateway}" + p,
    "http://{gateway}/" + pNoV1,
    "http://{gateway}" + pNoV1,
  ];
}

function apiSourceCandidates(pathWithQuery) {
  const p = String(pathWithQuery).replace(/^\/+/, "");
  return [
    "{gateway}/" + p,
    "{gateway}" + p,
    "http://{gateway}/" + p,
    "http://{gateway}" + p,
  ];
}

const QUOTAS_CANDIDATES = v1SourceCandidates("v1/magpie/quotas?kept=1");
const USAGE_CANDIDATES = v1SourceCandidates("v1/magpie/usage");
const CONCURRENCY_CANDIDATES = v1SourceCandidates("v1/magpie/concurrency");
const HELLO_CANDIDATES = apiSourceCandidates("api/hello");

export function meta(a) {
  setLocale(a && a.lang);
  return {
    name: t("Magpie 额度", "Magpie Quotas", "Magpie 利用枠", "Квоты Magpie"),
    description: t(
      "监控本地 Magpie AI 网关的各供应商订阅窗口、余额、重置时间与 30 日调用统计",
      "Monitor local Magpie AI gateway provider quota windows, balances, reset times, and 30d usage", "Magpie の利用枠、残高、リセット時刻、30日間の使用量を表示", "Квоты, баланс, время сброса и расход за 30 дней в Magpie"),
    version: "1.1.2",
    platforms: ["desktop", "mobile"],
    defaultSize: "large",
    needs: ["network"],
    icon: "gauge",
    menubar: true,
    dims: [
      {
        key: "view",
        label: t("视图", "View", "表示", "Вид"),
        options: [
          { value: 0, label: t("额度进度", "Quota Bars", "利用枠バー", "Шкалы квот") },
          { value: 1, label: t("账号明细", "Accounts", "アカウント", "Аккаунты") },
          { value: 2, label: t("网关状态", "Gateway", "ゲートウェイ", "Шлюз") },
        ],
      },
    ],
    vars: [
      {
        key: "gateway",
        type: "string",
        label: t("网关地址", "Gateway Origin", "ゲートウェイの URL", "Адрес шлюза"),
        default: "http://127.0.0.1:3425",
        placeholder: "http://127.0.0.1:3425",
        help: t("支持本机或远程 Magpie 地址（如 http://127.0.0.1:3425 或 http://host:port/v1/）；可省略协议与末尾 /v1，组件会自动兼容。远程网关请优先使用 HTTPS，明文 HTTP 仅建议本机回环使用。", "Local or remote Magpie URL (e.g. http://127.0.0.1:3425 or http://host:port/v1/); scheme and trailing /v1 are optional. Prefer HTTPS for remote gateways; plain HTTP is only recommended for loopback."),
      },
      {
        key: "apiKey",
        type: "password",
        label: t("网关密钥", "Gateway Key"),
        default: "",
        placeholder: "magpie",
        help: t("远程或受限网关密钥（本机回环可留空）", "Optional Bearer token for remote/restricted gateway"),
      },
    ],
    sources: {
      quotas: {
        url: QUOTAS_CANDIDATES[0],
        headers: { Authorization: "Bearer {apiKey}" },
        fallbacks: QUOTAS_CANDIDATES.slice(1),
      },
      hello: {
        url: HELLO_CANDIDATES[0],
        headers: { Authorization: "Bearer {apiKey}" },
        fallbacks: HELLO_CANDIDATES.slice(1),
      },
      usage: {
        url: USAGE_CANDIDATES[0],
        headers: { Authorization: "Bearer {apiKey}" },
        fallbacks: USAGE_CANDIDATES.slice(1),
      },
      concurrency: {
        url: CONCURRENCY_CANDIDATES[0],
        headers: { Authorization: "Bearer {apiKey}" },
        fallbacks: CONCURRENCY_CANDIDATES.slice(1),
      },
    },
    live: { sources: ["concurrency"], every: 15 },
  };
}

function pad2(n) {
  return n < 10 ? "0" + n : String(n);
}

function clampPct(n) {
  if (typeof n !== "number" || !isFinite(n)) return 0;
  if (n < 0) return 0;
  if (n > 100) return 100;
  return n;
}

function fmtPct(n) {
  if (typeof n !== "number" || !isFinite(n)) return "--";
  const r = Math.round(n * 10) / 10;
  return Math.abs(r - Math.round(r)) < 0.05 ? String(Math.round(r)) : r.toFixed(1);
}

function fmtCost(n) {
  if (typeof n !== "number" || !isFinite(n)) return "--";
  if (n >= 100) return "$" + n.toFixed(0);
  if (n >= 10) return "$" + n.toFixed(1);
  return "$" + n.toFixed(2);
}

function fmtTokens(n) {
  if (typeof n !== "number" || !isFinite(n)) return "--";
  if (n >= 1000000) return (n / 1000000).toFixed(1) + "M";
  if (n >= 1000) return (n / 1000).toFixed(1) + "K";
  return String(Math.round(n));
}

function formatRelative(iso, nowMs) {
  if (!iso) return "--";
  const ts = Date.parse(iso);
  if (isNaN(ts)) return "--";
  const deltaSec = Math.round((ts - nowMs) / 1000);
  const absSec = Math.abs(deltaSec);
  if (absSec < 45) return t("刚刚", "now", "今", "сейчас");
  const units = [
    { s: 86400, zh: "天", en: "d" },
    { s: 3600, zh: "小时", en: "h" },
    { s: 60, zh: "分钟", en: "m" },
  ];
  for (let i = 0; i < units.length; i++) {
    if (absSec >= units[i].s) {
      const n = Math.max(1, Math.round(absSec / units[i].s));
      if (deltaSec >= 0) return EN ? `${n}${units[i].en}` : `${n}${units[i].zh}后`;
      return EN ? `${n}${units[i].en} ago` : `${n}${units[i].zh}前`;
    }
  }
  return t("1分钟", "1m", "1分", "1 мин.");
}

function resetPhrase(iso, nowMs) {
  const rel = formatRelative(iso, nowMs);
  if (!EN || !iso) return rel;
  if (rel === "now") return "resets now";
  if (/ago$/.test(rel)) return rel;
  return "resets in " + rel;
}

function formatLocalClock(iso, tzOff, nowMs) {
  if (!iso) return "--";
  const ts = Date.parse(iso);
  if (isNaN(ts)) return "--";
  const d = new Date(ts + (tzOff || 0) * 1000);
  const n = new Date(nowMs + (tzOff || 0) * 1000);
  const sameDay =
    d.getUTCFullYear() === n.getUTCFullYear() &&
    d.getUTCMonth() === n.getUTCMonth() &&
    d.getUTCDate() === n.getUTCDate();
  if (sameDay) return pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes());
  return pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate()) + " " + pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes());
}

function windowRemaining(w) {
  if (!w) return 0;
  if (typeof w.remaining === "number" && isFinite(w.remaining)) return clampPct(w.remaining);
  if (typeof w.used === "number" && isFinite(w.used)) return clampPct(100 - w.used);
  return 0;
}

function isPercentWindow(w) {
  return !!(w && !w.text && !w.unlimited && w.balance == null);
}

function mainWindows(card) {
  const ws = Array.isArray(card && card.windows) ? card.windows : [];
  const main = ws.filter((w) => !w.aside);
  return main.length > 0 ? main : ws;
}

function primaryWindow(card) {
  const ws = mainWindows(card);
  if (ws.length === 0) return null;
  const pct = ws.filter(isPercentWindow);
  if (pct.length === 0) return ws[0];
  let best = pct[0];
  let bestRem = windowRemaining(best);
  for (let i = 1; i < pct.length; i++) {
    const r = windowRemaining(pct[i]);
    if (r < bestRem) {
      best = pct[i];
      bestRem = r;
    }
  }
  return best;
}

function minRemaining(card) {
  const ws = mainWindows(card).filter(isPercentWindow);
  if (ws.length === 0) return null;
  let m = 100;
  for (let i = 0; i < ws.length; i++) {
    const r = windowRemaining(ws[i]);
    if (r < m) m = r;
  }
  return m;
}

// Archival Data Palette colors (Paper & Ink)
function archivalColor(rem, hasError) {
  if (hasError) return "#B84A4A";
  if (rem == null) return "#23537A";
  if (rem <= 10) return "#B84A4A";
  if (rem <= 30) return "#C26D2D";
  return "#2A7B62";
}

function shortIdentity(card) {
  const raw = String((card && (card.alias || card.user || card.plan)) || "");
  if (!raw) return "";
  const at = raw.indexOf("@");
  if (at > 0) {
    const prefix = raw.slice(0, at);
    return prefix.length > 14 ? prefix.slice(0, 12) + "…" : prefix;
  }
  return raw.length > 16 ? raw.slice(0, 14) + "…" : raw;
}

function shortErr(err) {
  const s = String(err == null ? "" : err).replace(/\s+/g, " ").trim();
  return s.length > 20 ? s.slice(0, 19) + "…" : s;
}

function shortTag(provider, name) {
  const p = String(provider || "").toLowerCase();
  const map = {
    codex: "CDX",
    claude: "CLD",
    workbuddy: "WB",
    copilot: "CPL",
    zcode: "ZC",
    antigravity: "AGY",
    gemini: "GEM",
    deepseek: "DS",
    openrouter: "OR",
    moonshot: "KIMI",
  };
  if (map[p]) return map[p];
  const raw = String(name || provider || "MGP").replace(/[^A-Za-z0-9]/g, "");
  return (raw.slice(0, 3) || "MGP").toUpperCase();
}

export function render(ctx) {
  setLocale(ctx && ctx.lang);
  const nowMs = (ctx && ctx.now) || Date.now();
  const tzOff = (ctx && ctx.tzOffset) || 0;
  const qSrc = ctx && ctx.sources && ctx.sources.quotas;
  const helloSrc = ctx && ctx.sources && ctx.sources.hello;
  const usageSrc = ctx && ctx.sources && ctx.sources.usage;
  const concSrc = ctx && ctx.sources && ctx.sources.concurrency;
  const rawGateway = String((ctx && ctx.vars && ctx.vars.gateway) || "");
  const gatewayUrl = normalizeGateway(rawGateway);
  const apiKey = String((ctx && ctx.vars && ctx.vars.apiKey) || "").trim();
  // Capability boundary: declarative source headers are expanded and sent by
  // the host before render() runs, so the card cannot block a plain-HTTP
  // Bearer request itself. Warn loudly in the UI and recommend HTTPS.
  const insecureBearer = !!apiKey && isInsecureBearerGateway(gatewayUrl);
  const securityWarning = insecureBearer
    ? t(
        "安全警告：网关为非本机明文 HTTP，宿主声明式数据源会携带 Bearer 密钥且卡片无法在发送前拦截；请改用 HTTPS，或清空网关密钥。",
        "Security warning: non-loopback plain-HTTP gateway; the host declarative sources send the Bearer key and the card cannot intercept before send. Use HTTPS or clear the key."
      )
    : "";

  if (!qSrc || qSrc.error || !Array.isArray(qSrc.data)) {
    const errMsg = (qSrc && qSrc.error) || t(`无法连接 ${gatewayUrl}`, `Cannot reach ${gatewayUrl}`);
    if (typeof log === "function") log("[error] " + gatewayUrl + " -> " + errMsg);
    return {
      title: t("Magpie 额度", "Magpie Quotas", "Magpie 利用枠", "Квоты Magpie"),
      icon: "gauge",
      big: "--",
      sub: t("Magpie 未连接", "Magpie unreachable", "Magpie に接続できません", "Magpie недоступен"),
      lines: [securityWarning, String(errMsg)].filter(Boolean),
      chart: null,
      layout: { title: "show" },
      // Keep the tray present with an honest "--" state and a refresh action
      // instead of silently dropping the menu bar item on transient errors.
      menubar: {
        title: "--",
        tooltip: t("Magpie 未连接", "Magpie unreachable", "Magpie に接続できません", "Magpie недоступен") + ": " + String(errMsg),
        mono: true,
        click: "menu",
        icon: "pulse",
        refreshSec: 60,
      },
      menu: [
        { label: t("刷新数据", "Refresh", "更新", "Обновить"), action: "refresh" },
        { label: t("打开 Magpie Web", "Open Magpie Web", "Magpie Web を開く", "Открыть Magpie Web"), url: gatewayUrl },
      ],
    };
  }
  if (typeof log === "function") log("OK " + gatewayUrl + " -> " + qSrc.data.length + " accounts");

  const cards = qSrc.data;
  const active = cards.find((c) => c.last) || cards[0] || null;
  const version = helloSrc && !helloSrc.error && helloSrc.version ? String(helloSrc.version) : "";
  const activeReq = concSrc && !concSrc.error && typeof concSrc.requests === "number" ? concSrc.requests : 0;
  const usageCalls = usageSrc && !usageSrc.error && typeof usageSrc.calls === "number" ? usageSrc.calls : null;
  const usageCost = usageSrc && !usageSrc.error && typeof usageSrc.cost === "number" ? usageSrc.cost : null;
  const usageTokens = usageSrc && !usageSrc.error && typeof usageSrc.input === "number"
    ? (usageSrc.input + (usageSrc.output || 0))
    : null;

  let big = "--";
  let sub = t("暂未配置供应商", "No providers configured", "プロバイダーがありません", "Нет провайдеров");
  let trayTitle = "--";
  const paren = (s) => EN ? " (" + s + ")" : "（" + s + "）";
  const joinParts = (parts) => parts.filter(Boolean).join(EN ? ", " : "，");
  if (active) {
    const pw = primaryWindow(active);
    const who = shortIdentity(active);
    const isBalanceCard = active.kind === "balance";
    const label = (active.name || active.provider || "") +
      (!isBalanceCard && active.plan ? " " + active.plan : "");
    const whoPart = who ? paren(who) : "";
    if (pw && isPercentWindow(pw)) {
      const rem = windowRemaining(pw);
      big = fmtPct(rem) + "%";
      trayTitle = shortTag(active.provider, active.name) + " " + Math.round(rem) + "%";
      sub = joinParts([label + whoPart, pw.name, resetPhrase(pw.resetsAt, nowMs)]);
    } else if (pw && pw.balance != null) {
      big = String(pw.balanceText || pw.balance);
      trayTitle = big.slice(0, 10);
      sub = label + whoPart;
    } else if (active.balance) {
      big = String(active.balanceText || active.balance);
      trayTitle = big.slice(0, 10);
      sub = label + whoPart;
    } else {
      sub = label + whoPart;
    }
  }

  const lowCount = cards.filter((c) => {
    const r = minRemaining(c);
    return (r != null && r <= 30) || !!c.error;
  }).length;

  const stats = [
    { label: t("账号", "Accounts", "アカウント", "Аккаунты"), value: String(cards.length) },
    { label: t("低额度", "Low ≤30%", "残り ≤30%", "Остаток ≤30%"), value: String(lowCount) },
    { label: t("并发", "In-Flight", "処理中", "В процессе"), value: String(activeReq) },
  ];
  if (usageCost != null && usageCost > 0) {
    stats.push({ label: t("30日估算", "30d Cost", "30日間の費用", "Затраты за 30 д."), value: fmtCost(usageCost) });
  } else if (usageCalls != null) {
    stats.push({ label: t("30日请求", "30d Calls", "30日間の呼び出し", "Вызовы за 30 д."), value: String(usageCalls) });
  }

  // Coerce dim value (older hosts may deliver ctx.view.view as a string).
  const viewRaw = ctx && ctx.view && ctx.view.view;
  const view = viewRaw === undefined || viewRaw === null || viewRaw === "" ? 0 : (Number(viewRaw) || 0);
  let outChart = null;
  let outProgressBar = null;

  if (view === 1) {
    const rows = [];
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const ws = mainWindows(c);
      const who = shortIdentity(c) || c.plan || "--";
      if (c.kind === "balance" && c.balance && ws.length === 0) {
        rows.push([
          c.name || c.provider,
          who,
          t("余额", "Balance", "残高", "Баланс"),
          String(c.balanceText || c.balance),
          c.error ? (shortErr(c.error) || t("异常", "Error", "エラー", "Ошибка")) : "--",
        ]);
        continue;
      }
      if (ws.length === 0) {
        rows.push([
          c.name || c.provider,
          who,
          "--",
          c.error ? (shortErr(c.error) || t("异常", "Error", "エラー", "Ошибка")) : "--",
          "--",
        ]);
        continue;
      }
      for (let j = 0; j < ws.length; j++) {
        const w = ws[j];
        const val = isPercentWindow(w)
          ? (fmtPct(windowRemaining(w)) + "%")
          : (w.balance != null ? String(w.balanceText || w.balance) : String(w.display || "--"));
        const rst = w.resetsAt ? formatLocalClock(w.resetsAt, tzOff, nowMs) : (w.runsOutAt ? formatLocalClock(w.runsOutAt, tzOff, nowMs) : "--");
        rows.push([
          c.name || c.provider,
          who,
          String(w.name || "--"),
          val,
          rst,
        ]);
      }
    }
    outChart = {
      type: "table",
      table: {
        searchable: true,
        compact: 5,
        striped: true,
        columns: [
          { title: t("供应商", "Provider", "プロバイダー", "Провайдер"), align: "left", format: "text", width: 2 },
          { title: t("账号", "Account", "アカウント", "Аккаунт"), align: "left", format: "text", width: 2 },
          { title: t("窗口", "Window", "期間", "Период"), align: "left", format: "text", width: 2 },
          { title: t("剩余/余额", "Left", "残り", "Остаток"), align: "right", format: "badge", width: 2 },
          { title: t("重置", "Reset", "リセット", "Сброс"), align: "right", format: "text", width: 2 },
        ],
        rows: rows,
      },
    };
  } else if (view === 2) {
    const kvItems = [];
    if (insecureBearer) {
      kvItems.push({
        label: t("明文密钥风险", "Plaintext key risk"),
        value: t("请改用 HTTPS", "Use HTTPS"),
        sub: gatewayUrl,
        status: "err",
      });
    }
    kvItems.push(
      {
        label: "Magpie",
        value: version ? "v" + version : t("在线", "Online", "オンライン", "В сети"),
        sub: gatewayUrl,
        status: "ok",
      },
      {
        label: t("实时并发", "In-Flight Requests", "処理中のリクエスト", "Запросы в процессе"),
        value: String(activeReq),
        sub: concSrc && concSrc.waiting ? t(`排队 ${concSrc.waiting}`, `${concSrc.waiting} waiting`) : t("空闲或直通中", "Gateway active", "ゲートウェイ稼働中", "Шлюз активен"),
        status: activeReq > 0 ? "info" : "ok",
      },
      {
        label: t("30 日调用", "30d Requests", "30日間のリクエスト", "Запросы за 30 д."),
        value: usageCalls != null ? String(usageCalls) : "--",
        sub: usageTokens != null ? fmtTokens(usageTokens) + " tokens" : "",
        status: "info",
      },
      {
        label: t("30 日估算成本", "30d API Cost", "30日間の API 費用", "Затраты API за 30 д."),
        value: usageCost != null ? fmtCost(usageCost) : "--",
        sub: usageSrc && usageSrc.credits ? `${Math.round(usageSrc.credits)} credits` : "",
        status: "info",
      },
    );
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const pw = primaryWindow(c);
      const rem = pw && isPercentWindow(pw) ? windowRemaining(pw) : null;
      const val = rem != null
        ? `${fmtPct(rem)}%`
        : (c.balanceText || c.balance || (pw && pw.display) || "--");
      const kvLabel = (c.name || c.provider) +
        (c.kind !== "balance" && c.plan ? " " + c.plan : "");
      const kvSubParts = [shortIdentity(c)];
      if (pw && pw.resetsAt) kvSubParts.push(resetPhrase(pw.resetsAt, nowMs));
      kvItems.push({
        label: kvLabel,
        value: val,
        sub: kvSubParts.filter(Boolean).join(EN ? ", " : "，"),
        badge: c.last ? t("当前", "Active", "使用中", "Активно") : "",
        status: c.error ? "err" : (rem != null && rem <= 10 ? "err" : (rem != null && rem <= 30 ? "warn" : "ok")),
      });
    }
    outChart = { type: "kv", kv: kvItems };
  } else {
    const items = [];
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const ws = mainWindows(c).filter(isPercentWindow);
      const who = shortIdentity(c);
      for (let j = 0; j < ws.length; j++) {
        const w = ws[j];
        const rem = Math.round(windowRemaining(w) * 10) / 10;
        const prefix = c.name || c.provider;
        const tag = who ? who : (c.plan || "");
        const itemName = tag ? `${prefix} (${tag}) ${w.name}` : `${prefix} ${w.name}`;
        items.push({
          name: itemName,
          value: rem,
          max: 100,
          unit: "%",
          color: archivalColor(rem, !!c.error),
        });
      }
    }
    if (items.length > 0) {
      outProgressBar = {
        style: "solid",
        height: 6,
        items: items,
      };
    } else {
      // Fallback to KV when only balance-type keys exist
      outChart = {
        type: "kv",
        kv: cards.map((c) => ({
          label: c.name || c.provider,
          value: c.balance || "--",
          sub: shortIdentity(c),
          status: c.error ? "err" : "ok",
        })),
      };
    }
  }

  const menu = [];
  for (let i = 0; i < Math.min(cards.length, 6); i++) {
    const c = cards[i];
    const pw = primaryWindow(c);
    const val = pw && isPercentWindow(pw)
      ? `${fmtPct(windowRemaining(pw))}% (${pw.name})`
      : (c.balanceText || c.balance || (pw && pw.display) || "--");
    const identity = shortIdentity(c) || c.plan || "";
    menu.push({
      label: `${c.name || c.provider}${identity ? " (" + identity + ")" : ""}: ${val}`,
    });
  }
  if (menu.length > 0) menu.push({ separator: true });
  menu.push({ label: t("打开 Magpie Web", "Open Magpie Web", "Magpie Web を開く", "Открыть Magpie Web"), url: gatewayUrl });
  menu.push({ label: t("刷新数据", "Refresh", "更新", "Обновить"), action: "refresh" });

  const res = {
    title: t("Magpie 额度", "Magpie Quotas", "Magpie 利用枠", "Квоты Magpie"),
    icon: "gauge",
    big: big,
    sub: sub,
    lines: [
      securityWarning,
      version
        ? `Magpie v${version}${EN ? ", " : "，"}${cards.length} ${t("个账号", "accounts", "アカウント", "акк.")}`
        : "",
    ].filter(Boolean),
    stats: stats,
    chart: outChart,
    layout: { title: "show", stats: "bottom" },
    menubar: {
      title: trayTitle,
      tooltip: `Magpie ${version ? "v" + version + (EN ? ", " : "，") : ""}${sub}`,
      mono: true,
      click: "menu",
      icon: "pulse",
      refreshSec: 60,
    },
    menu: [{ label: t("查看额度明细", "Open quota details", "利用枠の詳細を開く", "Открыть сведения о квотах"), action: "open" }, ...menu],
  };
  if (outProgressBar) res.progressBar = outProgressBar;
  return res;
}
