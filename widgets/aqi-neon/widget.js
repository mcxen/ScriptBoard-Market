// 空气质量霓虹条：复制自空气质量，改用独立霓虹/分段进度条直出 US AQI、PM2.5、PM10，
// 并按空气质量等级自动切换绿 / 黄 / 橙 / 红霓虹色，无多余图表与详情控件。
// Language: meta(ctx) and render(ctx) receive ctx.lang and ctx.t(zh, en).
// Resolve t per invocation; no module-level language state.
function tOf(ctx) {
  if (ctx && typeof ctx.t === "function") return ctx.t;
  const lang = ctx && ctx.lang;
  return function fallbackT(zh, en) {
    const z = zh == null ? "" : String(zh);
    const e = en == null ? "" : String(en);
    return /^zh/i.test(String(lang || "zh")) ? z : e || z;
  };
}

const CITIES = [
  { value: "latitude=31.23&longitude=121.47", zh: "上海", en: "Shanghai" },
  { value: "latitude=39.90&longitude=116.41", zh: "北京", en: "Beijing" },
  { value: "latitude=23.13&longitude=113.26", zh: "广州", en: "Guangzhou" },
  { value: "latitude=22.54&longitude=114.06", zh: "深圳", en: "Shenzhen" },
  { value: "latitude=30.27&longitude=120.15", zh: "杭州", en: "Hangzhou" },
  { value: "latitude=30.57&longitude=104.07", zh: "成都", en: "Chengdu" },
];

export function meta(a) {
  const t = tOf(a);
  return {
    name: t("空气质量", "Air quality"),
    description: t("用进度条展示所选城市的 US AQI、PM2.5 与 PM10 等级", "Progress bars for US AQI, PM2.5 and PM10"),
    version: "1.3.0",
    platforms: ["desktop", "mobile"],
    defaultSize: "large",
    menubar: true,
    needs: ["network"],
    icon: "wind",
    // ctx.view values are numeric (engine.View is map[string]float64).
    // Restrained segmented bars are the default (Paper & Ink); the vivid
    // neon glow is an explicit opt-in for users who want the original look.
    dims: [
      {
        key: "style",
        label: t("进度条样式", "Bar style"),
        options: [
          { value: 0, label: t("分段（默认）", "Segmented (default)") },
          { value: 1, label: t("霓虹（高饱和）", "Neon (vivid)") },
        ],
      },
    ],
    vars: [
      {
        key: "city",
        label: t("城市", "City"),
        default: CITIES[0].value,
        options: CITIES.map((c) => ({ value: c.value, label: t(c.zh, c.en) })),
      },
    ],
    sources: {
      air: "https://air-quality-api.open-meteo.com/v1/air-quality?{city}&current=pm2_5,pm10,us_aqi&timezone=auto",
    },
  };
}

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(x);
  return n === n ? n : 0;
}

// Restrained Paper & Ink semantics (archival data palette + one muted ochre
// for the moderate band). Vivid gradient pairs are reserved for opt-in neon.
const LEVELS_RESTRAINED = [
  { max: 50, label: ["优", "Good"], color: "#2A7B62" },
  { max: 100, label: ["良", "Moderate"], color: "#B08A2E" },
  { max: 150, label: ["轻度污染", "Sensitive"], color: "#C26D2D" },
  { max: 200, label: ["中度污染", "Unhealthy"], color: "#B84A4A" },
  { max: Infinity, label: ["重度污染", "Hazardous"], color: "#5B5F97" },
];

function levelInfo(aqi, t, neon) {
  if (neon) {
    if (aqi <= 50) return { label: t("优", "Good"), color: "#00F5D4", to: "#22C55E" };
    if (aqi <= 100) return { label: t("良", "Moderate"), color: "#38BDF8", to: "#00F5D4" };
    if (aqi <= 150) return { label: t("轻度污染", "Sensitive"), color: "#F59E0B", to: "#FB923C" };
    if (aqi <= 200) return { label: t("中度污染", "Unhealthy"), color: "#FB923C", to: "#FF2A85" };
    return { label: t("重度污染", "Hazardous"), color: "#FF2A85", to: "#A855F7" };
  }
  for (const lv of LEVELS_RESTRAINED) {
    if (aqi <= lv.max) return { label: t(lv.label[0], lv.label[1]), color: lv.color, to: lv.color };
  }
  return { label: t("重度污染", "Hazardous"), color: "#5B5F97", to: "#5B5F97" };
}

function pmColor(v, good, warn, neon) {
  if (neon) {
    if (v <= good) return ["#00F5D4", "#22C55E"];
    if (v <= warn) return ["#F59E0B", "#FB923C"];
    return ["#FF2A85", "#A855F7"];
  }
  if (v <= good) return ["#2A7B62", "#2A7B62"];
  if (v <= warn) return ["#C26D2D", "#C26D2D"];
  return ["#B84A4A", "#B84A4A"];
}

export function render(ctx) {
  const t = tOf(ctx);
  const fmt = (ctx && ctx.format) || {};
  const city = CITIES.find((c) => c.value === (ctx.vars && ctx.vars.city)) || CITIES[0];
  const place = t(city.zh, city.en);
  // Numeric dim value: 1 = opt-in neon, anything else (incl. unset) = restrained segmented.
  const neon = !!(ctx.view && Number(ctx.view.style) === 1);
  const style = neon ? "neon" : "segmented";
  const title = neon
    ? t(place + "空气（霓虹）", place + " air (neon)")
    : t(place + "空气质量", place + " air quality");
  const sep = /^zh/i.test(String(ctx.lang || "zh")) ? "，" : ", ";
  const src = ctx.sources && ctx.sources.air;
  const unavailable = {
    menubar: { title: "AQI —", tooltip: title, click: "menu", icon: "dot", refreshSec: 1800 },
    menu: [{ label: title, action: "open" }, { label: t("重试", "Retry"), action: "refresh" }],
  };
  if (!src || src.error) {
    const why = src && src.error ? String(src.error) : t("无数据", "no data");
    return {
      title: title,
      icon: "wind",
      ...unavailable,
      big: "--",
      sub: t("未能取到空气质量：", "Could not fetch air quality: ") + why,
      lines: [t("需要网络才能取实时空气质量", "Needs the network for live air quality")],
      chart: null,
      layout: { title: "show" },
    };
  }
  const cur = src.current || {};
  const aqi = num(cur.us_aqi);
  const pm25 = num(cur.pm2_5);
  const pm10 = num(cur.pm10);
  if (aqi <= 0 && pm25 <= 0 && pm10 <= 0) {
    return {
      title: title,
      icon: "wind",
      ...unavailable,
      big: "--",
      sub: t("接口没有返回空气质量", "The feed returned no air quality"),
      lines: [],
      chart: null,
      layout: { title: "show" },
    };
  }

  // AQI may be absent while particulate readings are present. Never label a
  // missing AQI as "Good" (levelInfo(0)); only grade when a real AQI exists.
  const hasAqi = aqi > 0;
  const lv = hasAqi ? levelInfo(aqi, t, neon) : null;
  const c25 = pmColor(pm25, 35, 75, neon);
  const c10 = pmColor(pm10, 50, 150, neon);
  const aqiText = fmt.number ? fmt.number(Math.round(aqi), 0) : String(Math.round(aqi));
  const bigText = hasAqi
    ? "AQI " + aqiText
    : pm25 > 0
      ? "PM2.5 " + pm25.toFixed(1)
      : "PM10 " + pm10.toFixed(1);
  const subText = hasAqi
    ? place + sep + lv.label
    : place + sep + t("仅颗粒物数据", "Particulate data only");
  const items = [];
  if (aqi > 0) {
    items.push({ name: "US AQI", value: Math.round(aqi), max: 300, unit: "", color: lv.color, to: lv.to });
  }
  if (pm25 > 0) {
    items.push({ name: "PM2.5", value: Math.round(pm25 * 10) / 10, max: 150, unit: " µg/m³", color: c25[0], to: c25[1] });
  }
  if (pm10 > 0) {
    items.push({ name: "PM10", value: Math.round(pm10 * 10) / 10, max: 250, unit: " µg/m³", color: c10[0], to: c10[1] });
  }

  return {
    title: title,
    icon: "wind",
    menubar: {
      title: hasAqi ? "AQI " + aqiText : bigText, tooltip: subText, mono: true,
      icon: "pulse", click: "menu", refreshSec: 1800,
    },
    menu: [
      { label: place, sub: subText, action: "open" },
      ...items.map(item => ({ label: item.name, badge: String(item.value) + item.unit,
        copy: item.name + " " + item.value + item.unit })),
      { separator: true },
      { label: t("刷新空气质量", "Refresh air quality"), action: "refresh" },
    ],
    big: bigText,
    sub: subText,
    lines: cur.time
      ? [t("当地时间 ", "Local ") + String(cur.time).replace("T", " ")]
      : [],
    progressBar: {
      style: style,
      height: 10,
      // Near-black track belongs to the neon aesthetic; segmented bars use the
      // theme chip track so light mode stays Paper & Ink clean.
      track: neon ? "dark" : "neutral",
      glow: neon ? 1.0 : 0,
      segments: 12,
      items: items,
    },
    layout: { title: "show", legend: "hide", summary: "hide" },
  };
}
