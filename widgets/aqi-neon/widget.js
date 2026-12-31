// 空气质量霓虹条：复制自空气质量，改用独立霓虹/分段进度条直出 US AQI、PM2.5、PM10，
// 并按空气质量等级自动切换绿 / 黄 / 橙 / 红霓虹色，无多余图表与详情控件。
// Resolve the UI language for each invocation.
function tOf(ctx) {
  const lang = String((ctx && ctx.lang) || "zh").toLowerCase().split(/[-_]/)[0];
  return (zh, en, ja, ru) => lang === "zh" ? zh : lang === "ja" ? (ja || en || zh) : lang === "ru" ? (ru || en || zh) : (en || zh);
}

const CITIES = [
  { value: "latitude=31.23&longitude=121.47", zh: "上海", en: "Shanghai", ja: "上海", ru: "Шанхай" },
  { value: "latitude=39.90&longitude=116.41", zh: "北京", en: "Beijing", ja: "北京", ru: "Пекин" },
  { value: "latitude=23.13&longitude=113.26", zh: "广州", en: "Guangzhou", ja: "広州", ru: "Гуанчжоу" },
  { value: "latitude=22.54&longitude=114.06", zh: "深圳", en: "Shenzhen", ja: "深圳", ru: "Шэньчжэнь" },
  { value: "latitude=30.27&longitude=120.15", zh: "杭州", en: "Hangzhou", ja: "杭州", ru: "Ханчжоу" },
  { value: "latitude=30.57&longitude=104.07", zh: "成都", en: "Chengdu", ja: "成都", ru: "Чэнду" },
];

export function meta(a) {
  const t = tOf(a);
  return {
    name: t("空气质量", "Air quality", "大気質", "Качество воздуха"),
    description: t("用进度条展示所选城市的 US AQI、PM2.5 与 PM10 等级", "Progress bars for US AQI, PM2.5 and PM10", "US AQI、PM2.5、PM10 をバーで表示", "Шкалы US AQI, PM2.5 и PM10"),
    version: "1.3.1",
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
        label: t("进度条样式", "Bar style", "バーの種類", "Стиль шкалы"),
        options: [
          { value: 0, label: t("分段（默认）", "Segmented (default)", "分割（既定）", "Сегменты (по умолчанию)") },
          { value: 1, label: t("霓虹（高饱和）", "Neon (vivid)", "ネオン（鮮やか）", "Неоновая") },
        ],
      },
    ],
    vars: [
      {
        key: "city",
        label: t("城市", "City", "都市", "Город"),
        default: CITIES[0].value,
        options: CITIES.map((c) => ({ value: c.value, label: t(c.zh, c.en, c.ja, c.ru) })),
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
  { max: 50, label: ["优", "Good", "良好", "Хорошее"], color: "#2A7B62" },
  { max: 100, label: ["良", "Moderate", "普通", "Умеренное"], color: "#B08A2E" },
  { max: 150, label: ["轻度污染", "Sensitive", "敏感な方は注意", "Вредно для чувствительных"], color: "#C26D2D" },
  { max: 200, label: ["中度污染", "Unhealthy", "不健康", "Вредное"], color: "#B84A4A" },
  { max: Infinity, label: ["重度污染", "Hazardous", "危険", "Опасное"], color: "#5B5F97" },
];

function levelInfo(aqi, t, neon) {
  if (neon) {
    if (aqi <= 50) return { label: t("优", "Good", "良好", "Хорошее"), color: "#00F5D4", to: "#22C55E" };
    if (aqi <= 100) return { label: t("良", "Moderate", "普通", "Умеренное"), color: "#38BDF8", to: "#00F5D4" };
    if (aqi <= 150) return { label: t("轻度污染", "Sensitive", "敏感な方は注意", "Вредно для чувствительных"), color: "#F59E0B", to: "#FB923C" };
    if (aqi <= 200) return { label: t("中度污染", "Unhealthy", "不健康", "Вредное"), color: "#FB923C", to: "#FF2A85" };
    return { label: t("重度污染", "Hazardous", "危険", "Опасное"), color: "#FF2A85", to: "#A855F7" };
  }
  for (const lv of LEVELS_RESTRAINED) {
    if (aqi <= lv.max) return { label: t(lv.label[0], lv.label[1], lv.label[2], lv.label[3]), color: lv.color, to: lv.color };
  }
  return { label: t("重度污染", "Hazardous", "危険", "Опасное"), color: "#5B5F97", to: "#5B5F97" };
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
  const place = t(city.zh, city.en, city.ja, city.ru);
  // Numeric dim value: 1 = opt-in neon, anything else (incl. unset) = restrained segmented.
  const neon = !!(ctx.view && Number(ctx.view.style) === 1);
  const style = neon ? "neon" : "segmented";
  const title = neon
    ? t(place + "空气（霓虹）", place + " air (neon)", place + "の大気質（ネオン）", "Воздух · " + place + " (неон)")
    : t(place + "空气质量", place + " air quality", place + "の大気質", "Качество воздуха · " + place);
  const sep = /^zh/i.test(String(ctx.lang || "zh")) ? "，" : ", ";
  const src = ctx.sources && ctx.sources.air;
  const unavailable = {
    menubar: { title: "AQI —", tooltip: title, click: "menu", icon: "dot", refreshSec: 1800 },
    menu: [{ label: title, action: "open" }, { label: t("重试", "Retry", "再試行", "Повторить"), action: "refresh" }],
  };
  if (!src || src.error) {
    const why = src && src.error ? String(src.error) : t("无数据", "no data", "データなし", "Нет данных");
    return {
      title: title,
      icon: "wind",
      ...unavailable,
      big: "--",
      sub: t("未能取到空气质量：", "Could not fetch air quality: ", "大気質を取得できません：", "Не удалось получить данные о воздухе: ") + why,
      lines: [t("需要网络才能取实时空气质量", "Needs the network for live air quality", "最新の大気質の取得にはネット接続が必要です", "Для текущих данных требуется сеть")],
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
      sub: t("接口没有返回空气质量", "The feed returned no air quality", "大気質データがありません", "В ответе нет данных о качестве воздуха"),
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
    : place + sep + t("仅颗粒物数据", "Particulate data only", "粒子状物質データのみ", "Только данные о частицах");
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
      { label: t("刷新空气质量", "Refresh air quality", "大気質を更新", "Обновить данные"), action: "refresh" },
    ],
    big: bigText,
    sub: subText,
    lines: cur.time
      ? [t("当地时间 ", "Local ", "現地 ", "Местное время ") + String(cur.time).replace("T", " ")]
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
