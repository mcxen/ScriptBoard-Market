// 霓虹世界时钟：纯离线，支持一键切换多时区世界时钟、霓虹模拟指针表盘与数字大表，也支持放进菜单栏。
// Language: meta({lang}) and render(ctx) both get lang ("zh" or "en").
// Time zones: prefers host IANA bridge ctx.zonedTime(ms, iana) (DST-aware);
// falls back to fixed UTC offsets when the host is old or the zone is unknown.

// Per-render language helper (the JS sandbox keeps a fresh realm per run, but
// resolving lang on every call keeps meta/render consistent). zh/en/ja/ru are
// localized; any other language falls back to English.
function langCode(lang) {
  const l = String(lang || "");
  if (/^zh/i.test(l)) return "zh";
  if (/^ja/i.test(l)) return "ja";
  if (/^ru/i.test(l)) return "ru";
  return "en";
}
function tOf(ctx) {
  const lang = langCode(ctx && ctx.lang);
  return (zhText, enText, jaText, ruText) =>
    lang === "zh" ? zhText
    : lang === "ja" ? (jaText || enText)
    : lang === "ru" ? (ruText || enText)
    : enText;
}

const WD_ZH = ["日", "一", "二", "三", "四", "五", "六"];
const WD_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WD_JA = ["日", "月", "火", "水", "木", "金", "土"];
const WD_RU = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const MON_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Local civil date parts from an epoch ms + east-positive offset seconds.
function localDateParts(nowMs, offSec) {
  const d = new Date(nowMs + (offSec || 0) * 1000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() };
}

function formatLocalDate(p, lang) {
  if (lang === "zh") return p.m + "月" + p.d + "日 周" + WD_ZH[p.wd];
  if (lang === "ja") return p.m + "月" + p.d + "日(" + WD_JA[p.wd] + ")";
  if (lang === "ru") return WD_RU[p.wd] + ", " + pad(p.d) + "." + pad(p.m) + "." + p.y;
  return WD_EN[p.wd] + ", " + MON_EN[p.m - 1] + " " + p.d;
}

function pad(n) {
  return (n < 10 ? "0" : "") + n;
}

// Resolve the device-local UTC offset in seconds. New hosts inject ctx.tzOffset
// (seconds, east positive); old hosts without the bridge fall back to the
// runtime Date implementation, then UTC.
function localOffsetSeconds(ctx, nowMs) {
  const off = ctx && ctx.tzOffset;
  if (typeof off === "number" && isFinite(off)) return off;
  try {
    return -new Date(nowMs).getTimezoneOffset() * 60;
  } catch (_) {
    return 0;
  }
}

function localHHMM(nowMs, offSec) {
  let s = Math.floor(nowMs / 1000) + (offSec || 0);
  s = ((s % 86400) + 86400) % 86400;
  return pad(Math.floor(s / 3600)) + ":" + pad(Math.floor((s % 3600) / 60));
}

// Fixed-offset fallback wall-clock parts (UTC math, no sandbox Intl needed).
function fixedParts(epochMs, fixedOffsetMin) {
  const d = new Date(epochMs + fixedOffsetMin * 60000);
  return {
    source: "fixed",
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: d.getUTCDay(),
    offsetMinutes: fixedOffsetMin,
    abbreviation: "",
    zone: "",
  };
}

// Resolve wall-clock parts for one city. zonedTimeFn is ctx.zonedTime when the
// host provides it; null/throw/unknown-zone all degrade to the fixed offset.
export function resolveZoneParts(epochMs, ianaZone, fixedOffsetMin, zonedTimeFn) {
  if (typeof zonedTimeFn === "function") {
    let p = null;
    try {
      p = zonedTimeFn(epochMs, ianaZone);
    } catch (_) {
      p = null;
    }
    if (p && typeof p === "object" && isFinite(p.hour) && isFinite(p.minute)) {
      let offMin = p.offsetMinutes;
      if (typeof offMin !== "number" && typeof p.offsetSeconds === "number") {
        offMin = Math.round(p.offsetSeconds / 60);
      }
      if (typeof offMin !== "number" || !isFinite(offMin)) offMin = fixedOffsetMin;
      return {
        source: "iana",
        year: p.year,
        month: p.month,
        day: p.day,
        hour: p.hour,
        minute: p.minute,
        second: typeof p.second === "number" ? p.second : 0,
        weekday: typeof p.weekday === "number" ? p.weekday : 0,
        offsetMinutes: offMin,
        abbreviation: p.abbreviation || "",
        zone: p.zone || ianaZone,
      };
    }
  }
  const fb = fixedParts(epochMs, fixedOffsetMin);
  fb.zone = ianaZone;
  return fb;
}

// Format a signed minute offset as UTC-5 / UTC+5:30 / UTC+0.
export function formatOffsetMinutes(offsetMin) {
  const min = Number(offsetMin) || 0;
  const sign = min < 0 ? "-" : "+";
  const abs = Math.abs(min);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return "UTC" + sign + h + (m ? ":" + pad(m) : "");
}

export function meta(a) {
  const t = tOf(a || {});
  return {
    name: t("世界时钟", "World clock", "世界時計", "Мировые часы"),
    description: t(
      "支持世界多时区、指针表盘与数字大表，离线可用",
      "World time zones, analog dial and digital clock, offline",
      "世界のタイムゾーン、アナログ文字盤、デジタル時計をオフラインで利用",
      "Мировые часовые пояса, аналоговый циферблат и цифровые часы, офлайн"
    ),
    version: "1.3.0",
    platforms: ["desktop", "mobile"],
    defaultSize: "large",
    needs: [],
    icon: "calendar-days",
    menubar: true,
    sources: {},
    // ctx.view only carries numbers (engine.View map[string]float64), so the
    // style dim uses numeric option values aligned with the render mode index.
    dims: [
      {
        key: "style",
        label: t("表盘样式", "Clock style", "文字盤スタイル", "Стиль циферблата"),
        options: [
          { value: 0, label: t("世界时钟", "World", "ワールド", "Мировые") },
          { value: 1, label: t("模拟指针", "Analog", "アナログ", "Аналог") },
          { value: 2, label: t("数字大表", "Digital", "デジタル", "Цифровые") },
        ],
      },
    ],
  };
}

export function render(ctx) {
  ctx = ctx || {};
  const lang = langCode(ctx.lang);
  const t = tOf(ctx);
  const modes = ["world", "analog", "digital"];
  const rawStyle = Number(ctx.view && ctx.view.style);
  const idx = rawStyle === 1 || rawStyle === 2 ? rawStyle : 0;
  const style = modes[idx];
  const nowMs = typeof ctx.now === "number" && isFinite(ctx.now) ? ctx.now : Date.now();
  const offSec = localOffsetSeconds(ctx, nowMs);
  const hhmm = localHHMM(nowMs, offSec);
  const today = formatLocalDate(localDateParts(nowMs, offSec), lang);

  // fixed offset hours are the legacy fallback (also used when the host has
  // no IANA bridge); iana is the real zone name for DST-aware resolution.
  // Kolkata is included to exercise half-hour offsets (UTC+5:30).
  const cityDefs = [
    { label: t("北京 / 上海", "Shanghai", "上海", "Шанхай"), fixedOffsetMin: 480, iana: "Asia/Shanghai" },
    { label: t("东京", "Tokyo", "東京", "Токио"), fixedOffsetMin: 540, iana: "Asia/Tokyo" },
    { label: t("加尔各答", "Kolkata", "コルカタ", "Калькутта"), fixedOffsetMin: 330, iana: "Asia/Kolkata" },
    { label: t("伦敦", "London", "ロンドン", "Лондон"), fixedOffsetMin: 0, iana: "Europe/London" },
    { label: t("纽约", "New York", "ニューヨーク", "Нью-Йорк"), fixedOffsetMin: -300, iana: "America/New_York" },
    { label: t("旧金山", "San Francisco", "サンフランシスコ", "Сан-Франциско"), fixedOffsetMin: -480, iana: "America/Los_Angeles" },
  ];

  const hasZoned = typeof ctx.zonedTime === "function";
  const cityMenu = [];
  const zones = cityDefs.map((c) => {
    const parts = resolveZoneParts(nowMs, c.iana, c.fixedOffsetMin, hasZoned ? ctx.zonedTime : null);
    const local = new Date(nowMs + parts.offsetMinutes * 60000);
    const time = String(local.getUTCHours()).padStart(2, "0") + ":" + String(local.getUTCMinutes()).padStart(2, "0");
    const date = local.toISOString().slice(0, 10);
    cityMenu.push({ label: c.label, sub: date + " · " + formatOffsetMinutes(parts.offsetMinutes),
      badge: time, copy: c.label + " " + date + " " + time });
    // ClockZone spec only persists label+offset (hours, fractional supported);
    // pass the DST-correct current offset so the host-drawn world dial is right.
    return {
      label: c.label,
      offset: parts.offsetMinutes / 60,
      tz: c.iana,
      offsetLabel: formatOffsetMinutes(parts.offsetMinutes),
      source: parts.source,
    };
  });

  return {
    title: t("世界时钟", "World clock", "世界時計", "Мировые часы"),
    icon: "calendar-days",
    big: hhmm,
    sub: today,
    lines: [],
    menubar: {
      title: hhmm,
      tooltip: t("本地时间 ", "Local time ", "ローカル時刻 ", "Местное время ") + hhmm,
      mono: true,
      click: "open",
      icon: "ring",
    },
    menu: [
      ...cityMenu,
      { separator: true },
      { label: t("复制当前时间", "Copy time", "時刻をコピー", "Копировать время"), action: "copy_headline" },
      { separator: true },
      { label: t("打开设置", "Open Settings", "設定を開く", "Открыть настройки"), action: "settings" },
    ],
    chart: {
      type: "clock",
      clock: {
        style: style,
        seconds: true,
        color: "",
        neon: false,
        zones: zones,
      },
    },
    layout: { title: "show", legend: "hide", summary: "hide" },
  };
}
