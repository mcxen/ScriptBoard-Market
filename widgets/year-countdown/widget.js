// 年度与节日倒计时：纯离线自动按当前日期计算下一年、月底、季末与下个周末倒计时。
// Language: meta({lang}) and render(ctx) both get lang ("zh", "en", "ja", "ru").
// Old hosts without ctx.tzOffset fall back to the runtime local offset (then UTC).
let LANG = "zh";
const setLang = (l) => {
  LANG = !l || /^zh/i.test(l) ? "zh" : l === "ja" || l === "ru" ? l : "en";
};
const t = (zh, en, ja, ru) => (LANG === "zh" ? zh : LANG === "ja" ? (ja || en) : LANG === "ru" ? (ru || en) : en);

export function meta(a) {
  setLang(a && a.lang);
  return {
    name: t("年度与节日倒计时", "Year & milestones", "年・節目カウントダウン", "Год и события"),
    description: t(
      "年度倒计时与近期时间节点列表，离线可用",
      "Year progress countdown and upcoming milestones, offline",
      "年間の進捗カウントダウンと直近の節目一覧（オフライン対応）",
      "Обратный отсчёт года и ближайшие вехи, офлайн"
    ),
    version: "1.1.0",
    platforms: ["desktop", "mobile"],
    defaultSize: "medium",
    menubar: true,
    needs: [],
    icon: "bell",
    dims: [
      {
        key: "view",
        label: t("视图", "View", "表示", "Вид"),
        options: [
          { value: 0, label: t("年度进度", "Year", "年間進捗", "Год") },
          { value: 1, label: t("近期节点", "Milestones", "直近の節目", "Вехи") },
        ],
      },
    ],
    sources: {},
  };
}

function pad(n) {
  return (n < 10 ? "0" : "") + n;
}

const WD_ZH = ["日", "一", "二", "三", "四", "五", "六"];
const WD_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WD_JA = ["日", "月", "火", "水", "木", "金", "土"];
const WD_RU = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const MON_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Local today line (east-positive offset seconds), used as the year-view caption.
function localDateLine(nowMs, offSec, lang) {
  const d = new Date(nowMs + (offSec || 0) * 1000);
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate(), wd = d.getUTCDay();
  if (lang === "zh") return y + "-" + pad(m) + "-" + pad(day) + " 周" + WD_ZH[wd];
  if (lang === "ja") return y + "/" + pad(m) + "/" + pad(day) + "(" + WD_JA[wd] + ")";
  if (lang === "ru") return WD_RU[wd] + ", " + pad(day) + "." + pad(m) + "." + y;
  return WD_EN[wd] + ", " + MON_EN[m - 1] + " " + day + ", " + y;
}

// Local UTC offset in seconds (east positive). ctx.tzOffset is injected by new
// hosts; old hosts may omit it, so fall back to Date.getTimezoneOffset.
function localOffsetSeconds(ctx, nowMs) {
  const off = ctx && ctx.tzOffset;
  if (typeof off === "number" && isFinite(off)) return off;
  try {
    return -new Date(nowMs).getTimezoneOffset() * 60;
  } catch (_) {
    return 0;
  }
}

function civilFromDays(z) {
  z += 719468;
  const era = Math.floor((z >= 0 ? z : z - 146096) / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: y + (m <= 2 ? 1 : 0), m: m, d: d };
}

function daysFromCivil(y, m, d) {
  const yr = m <= 2 ? y - 1 : y;
  const era = Math.floor((yr >= 0 ? yr : yr - 399) / 400);
  const yoe = yr - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function fmtDate(y, m, d) {
  return y + "-" + pad(m) + "-" + pad(d);
}

export function render(ctx) {
  ctx = ctx || {};
  setLang(ctx.lang);
  const dark = !!(ctx && ctx.dark);
  const nowMs = typeof ctx.now === "number" && isFinite(ctx.now) ? ctx.now : Date.now();
  const off = localOffsetSeconds(ctx, nowMs);
  const dayNum = Math.floor((nowMs + off * 1000) / 86400000);
  const cur = civilFromDays(dayNum);

  const yearStart = fmtDate(cur.y, 1, 1);
  const nextYear = fmtDate(cur.y + 1, 1, 1);
  const daysToNextYear = Math.max(0, daysFromCivil(cur.y + 1, 1, 1) - dayNum);

  // Next month start & quarter end.
  const nmY = cur.m === 12 ? cur.y + 1 : cur.y;
  const nmM = cur.m === 12 ? 1 : cur.m + 1;
  const monthStart = fmtDate(cur.y, cur.m, 1);
  const nextMonth = fmtDate(nmY, nmM, 1);

  const qStartM = Math.floor((cur.m - 1) / 3) * 3 + 1;
  const qEndY = qStartM + 3 > 12 ? cur.y + 1 : cur.y;
  const qEndM = qStartM + 3 > 12 ? 1 : qStartM + 3;
  const qStart = fmtDate(cur.y, qStartM, 1);
  const nextQuarter = fmtDate(qEndY, qEndM, 1);

  // Next Saturday (1970-01-01 was Thursday = 4). On Saturday the next
  // upcoming Saturday is seven days later, matching the host built-in.
  const dow = (((dayNum + 4) % 7) + 7) % 7; // 0=Sun..6=Sat
  const toSat = dow === 6 ? 7 : 6 - dow;
  const sat = civilFromDays(dayNum + toSat);
  const nextSat = fmtDate(sat.y, sat.m, sat.d);

  const title = t("年度与节日倒计时", "Year & milestones", "年・節目カウントダウン", "Год и события");
  const view = Number(ctx.view && ctx.view.view) || 0;
  const bigDays = t(
    daysToNextYear + " 天",
    daysToNextYear + "d",
    daysToNextYear + "日",
    daysToNextYear + " д."
  );

  const milestones = [
    [t("下个周末", "Next weekend", "次の週末", "Ближайшие выходные"), nextSat, toSat],
    [t("下个月", "Next month", "翌月", "Следующий месяц"), nextMonth, daysFromCivil(nmY, nmM, 1) - dayNum],
    [t("下个季度", "Next quarter", "次の四半期", "Следующий квартал"), nextQuarter, daysFromCivil(qEndY, qEndM, 1) - dayNum],
    [String(cur.y + 1), nextYear, daysToNextYear],
  ];
  const menu = milestones.map(([label, date, days]) => ({
    label, sub: date, copy: date, badge: days + t(" 天", "d", "日", " д."),
  }));
  menu.push({ separator: true }, { label: title, action: "open" });
  const menubar = {
    title: bigDays, icon: "ring", mono: true, click: "menu", refreshSec: 300,
    tooltip: nextYear + " · " + bigDays,
  };

  if (view === 1) {
    return {
      title, menubar, menu,
      icon: "bell",
      big: bigDays,
      sub: t(`距离 ${cur.y + 1} 年`, `Until ${cur.y + 1}`, `${cur.y + 1}年まで`, `До ${cur.y + 1} г.`),
      lines: [],
      chart: {
        type: "countdown",
        countdown: [
          { label: t("下个周末", "Next weekend", "次の週末", "Ближайшие выходные"), target: nextSat, note: t("周六", "Saturday", "土曜日", "Суббота"), color: dark ? "#4AA884" : "#2A7B62", style: "solid" },
          { label: t("本月末", "End of month", "今月末", "Конец месяца"), target: nextMonth, start: monthStart, note: fmtDate(cur.y, cur.m, 1).slice(0, 7), color: dark ? "#5B94CC" : "#23537A", style: "solid" },
          { label: t("本季末", "End of quarter", "今期末", "Конец квартала"), target: nextQuarter, start: qStart, note: "Q" + (Math.floor((cur.m - 1) / 3) + 1), color: dark ? "#E09A56" : "#C26D2D", style: "solid" },
          { label: t(`${cur.y + 1} 新年`, `New Year ${cur.y + 1}`, `${cur.y + 1}年 元日`, `Новый ${cur.y + 1} год`), target: nextYear, start: yearStart, color: dark ? "#8D92D1" : "#5B5F97", style: "solid" },
        ],
      },
      layout: { title: "show", legend: "hide", summary: "hide" },
    };
  }

  return {
    title, menubar, menu,
    icon: "bell",
    big: bigDays,
    sub: localDateLine(nowMs, off, LANG),
    lines: [],
    chart: {
      type: "countdown",
      countdown: [
        {
          label: t(`距离 ${cur.y + 1} 年`, `Countdown to ${cur.y + 1}`, `${cur.y + 1}年まで`, `До ${cur.y + 1} года`),
          target: nextYear,
          start: yearStart,
          note: t("年度时光进度", "Year progress", "今年の経過", "Прогресс года"),
          color: dark ? "#5B94CC" : "#23537A",
          style: "solid",
        },
      ],
    },
    layout: { title: "show", legend: "hide", summary: "hide" },
  };
}
