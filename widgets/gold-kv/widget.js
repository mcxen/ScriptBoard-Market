// 门市与京东金融实时金价看板：
// - 京东金融实时积存金（浙商金 / 民生金，15s 自动轮询）
// - 金投网（api.jijinhao.com）6 大品牌实时门市足金价（周大福/周生生/老凤祥/金至尊/老庙/周六福）
// - 周大福官方（api2.ctfmall.com）足金饰品、投资金条、工艺金条与换购/回收价
// 支持首页卡片与菜单栏（Menubar）双能力。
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

// Paper & Ink palette (see host DESIGN.md); the old Tailwind amber/orange
// hex values were off-palette.
const C = {
  up: "#2A7B62",      // Pine: rising / positive
  down: "#B84A4A",    // Terracotta: falling / negative
  muted: "#625F59",
  accent: "#23537A",  // Prussian: premium vs spot, not a day change
};

function signText(raw) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s) return "";
  if (/^[+-]/.test(s)) return s;
  const n = parseFloat(s);
  return isFinite(n) && n > 0 ? "+" + s : s;
}

const JIJINHAO_BRANDS = [
  { code: "JO_42660", zh: "周大福", en: "Chow Tai Fook" },
  { code: "JO_42625", zh: "周生生", en: "Chow Sang Sang" },
  { code: "JO_42657", zh: "老凤祥", en: "Lao Feng Xiang" },
  { code: "JO_42632", zh: "金至尊", en: "3D-GOLD" },
  { code: "JO_42634", zh: "老庙黄金", en: "Lao Miao" },
  { code: "JO_42653", zh: "周六福", en: "Zhou Liu Fu" },
];

export function meta(a) {
  const t = tOf(a);
  const codes = JIJINHAO_BRANDS.map((b) => b.code).join(",");
  return {
    name: t("门市金价", "Store gold"),
    description: t(
      "京东金融秒级实时金价、周大福官方牌价与金投网品牌门市金价",
      "JD Finance live gold, Chow Tai Fook official prices & brand store quotes"
    ),
    version: "2.2.0",
    platforms: ["desktop", "mobile"],
    defaultSize: "large",
    needs: ["network"],
    icon: "coins",
    menubar: true,
    dims: [
      {
        key: "kind",
        label: t("种类", "Kind"),
        options: [
          { value: 0, label: t("金店", "Stores") },
          { value: 1, label: t("周大福官方", "CTF Official") },
          { value: 2, label: t("京东实时", "JD Live") },
        ],
      },
    ],
    sources: {
      jd: {
        url: "https://ms.jr.jd.com/gw/generic/hj/h5/m/latestPrice",
        fallbacks: [
          "https://api.jdjygold.com/gw2/generic/jrm/h5/m/stdLatestPrice?productSku=1961543816",
        ],
      },
      jdms: {
        url: "https://api.jdjygold.com/gw2/generic/jrm/h5/m/stdLatestPrice?productSku=1961543816",
      },
      stores: {
        url: "https://api.jijinhao.com/quoteCenter/realTime.htm?codes=" + codes,
        headers: { Referer: "https://quote.cngold.org/" },
      },
      ctf: {
        url: "https://api2.ctfmall.com/gateway/ctfmall-common2-server/common/ctfTodayGoldPrice",
      },
    },
    live: { sources: ["jd", "jdms"], every: 15 },
  };
}

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(x);
  return n === n && isFinite(n) ? n : 0;
}

function pad(n) {
  return (n < 10 ? "0" : "") + n;
}

function fmtHMS(ms, tz) {
  if (!ms || ms <= 0) return "";
  const d = new Date(ms + (tz || 0) * 1000);
  return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) + ":" + pad(d.getUTCSeconds());
}

function parseJD(src) {
  if (!src || src.error) return null;
  const d = src.resultData && src.resultData.datas;
  if (!d) return null;
  const px = num(d.price);
  if (px <= 0) return null;
  return {
    price: px,
    yesterday: num(d.yesterdayPrice),
    amt: String(d.upAndDownAmt || ""),
    rate: String(d.upAndDownRate || ""),
    time: num(d.time),
    sku: String(d.productSku || ""),
  };
}

function parseJijinhao(src, t) {
  if (!src || src.error) return [];
  const out = [];
  for (let i = 0; i < JIJINHAO_BRANDS.length; i++) {
    const b = JIJINHAO_BRANDS[i];
    const row = src[b.code];
    if (!row) continue;
    const px = num(row.q1) || num(row.q63);
    if (px <= 0) continue;
    const chg = num(row.q70);
    out.push({
      name: t(b.zh, b.en),
      v: px,
      chg: chg,
      time: num(row.time),
    });
  }
  return out;
}

function parseCTF(src) {
  if (!src || src.error || !src.data) return null;
  const d = src.data;
  const jewelry = num(d.todayPriceHK);
  const bar = num(d.todayPriceTzjt);
  const craftBar = num(d.todayPriceHgjGong);
  const recycle = num(d.todayPriceHgjShi);
  if (jewelry <= 0 && bar <= 0 && recycle <= 0) return null;
  return {
    jewelry: jewelry,
    bar: bar,
    craftBar: craftBar,
    recycle: recycle,
    updated: String(d.todayDate || d.inputTime || ""),
  };
}

export function render(ctx) {
  const t = tOf(ctx);
  const lang = /^zh/i.test(String((ctx && ctx.lang) || "zh")) ? "zh" : "en";
  const fmt = (ctx && ctx.format) || {};
  const tz = ctx.tzOffset || 0;
  const title = t("门市金价", "Gold Prices");

  const jd = parseJD(ctx.sources && ctx.sources.jd);
  const jdms = parseJD(ctx.sources && ctx.sources.jdms);
  const liveJD = jd || jdms;
  const ctf = parseCTF(ctx.sources && ctx.sources.ctf);
  let storeRows = parseJijinhao(ctx.sources && ctx.sources.stores, t);

  // If jijinhao failed but CTF official succeeded, still show CTF store price.
  if (storeRows.length === 0 && ctf && ctf.jewelry > 0) {
    storeRows = [{ name: t("周大福（官方）", "Chow Tai Fook"), v: ctf.jewelry, chg: 0, time: 0 }];
  }

  if (!liveJD && !ctf && storeRows.length === 0) {
    const why =
      (ctx.sources &&
        ((ctx.sources.stores && ctx.sources.stores.error) ||
          (ctx.sources.ctf && ctx.sources.ctf.error) ||
          (ctx.sources.jd && ctx.sources.jd.error))) ||
      t("无数据", "no data");
    return {
      title: title,
      icon: "coins",
      big: "--",
      sub: t("未能取到金价：", "Could not fetch gold: ") + String(why),
      lines: [t("需要网络才能取京东实时金价与门市报价", "Needs the network for JD live gold & store prices")],
      menubar: {
        title: "¥--",
        tooltip: title + (lang === "zh" ? "：" : ": ") + String(why),
        mono: true,
        click: "menu",
        icon: "dot",
        refreshSec: 15,
      },
      menu: [{ label: t("立即刷新", "Refresh now"), action: "refresh" }],
      chart: null,
    };
  }

  // Coerce dim values: current hosts send numeric ctx.view values, but older
  // hosts / string dims may deliver "1" — strict === comparisons would silently
  // fall through to the default view.
  const kindRaw = ctx.view && ctx.view.kind;
  const kind = kindRaw === undefined || kindRaw === null || kindRaw === "" ? 0 : Number(kindRaw) || 0;
  // Spot reference used for store-row diff badges; without a live JD quote
  // there is no independent spot, so diff badges are omitted (previously the
  // never-declared ctx.sources.gold legacy mock always yielded 0 here).
  const spot = liveJD ? liveJD.price : 0;
  const kv = [];
  let kindName = t("金店", "Stores");

  if (kind === 1) {
    kindName = t("周大福官方", "CTF Official");
    if (ctf) {
      const premium = price => spot > 0 ? Math.round(price - spot) : null;
      const pushCtf = (label, price) => {
        if (!(price > 0)) return;
        const diff = premium(price);
        kv.push({
          label,
          value: price.toFixed(0) + t(" 元/克", " CNY/g"),
          badge: diff === null ? "" : signText(String(diff)),
          color: diff === null ? C.muted : C.accent,
        });
      };
      pushCtf(t("周大福足金饰品", "CTF Jewelry"), ctf.jewelry);
      pushCtf(t("周大福投资金条", "CTF Gold Bar"), ctf.bar);
      pushCtf(t("周大福工艺金条", "CTF Craft Bar"), ctf.craftBar);
      pushCtf(t("周大福换购/回收", "CTF Trade-in"), ctf.recycle);
    }
  } else if (kind === 2) {
    kindName = t("京东实时", "JD Live");
    if (jd) {
      kv.push({
        label: t("浙商金（京东金融）", "Zheshang (JD Finance)"),
        value: jd.price.toFixed(2) + t(" 元/克", " CNY/g"),
        badge: signText(jd.rate || jd.amt),
        color: String(jd.rate || jd.amt).trim().indexOf("-") === 0 ? C.down : C.up,
      });
    }
    if (jdms && (!jd || jdms.sku !== jd.sku)) {
      kv.push({
        label: t("民生金（京东金融）", "Minsheng (JD Finance)"),
        value: jdms.price.toFixed(2) + t(" 元/克", " CNY/g"),
        badge: signText(jdms.rate || jdms.amt),
        color: String(jdms.rate || jdms.amt).trim().indexOf("-") === 0 ? C.down : C.up,
      });
    }
    if (liveJD && liveJD.yesterday > 0) {
      kv.push({
        label: t("昨日收盘参考", "Prev close"),
        value: liveJD.yesterday.toFixed(2) + t(" 元/克", " CNY/g"),
        badge: signText(liveJD.amt),
        color: C.muted,
      });
    }
    if (ctf && ctf.jewelry > 0) {
      const diff = spot > 0 ? Math.round(ctf.jewelry - spot) : null;
      kv.push({
        label: t("周大福官方饰金", "CTF Official"),
        value: ctf.jewelry.toFixed(0) + t(" 元/克", " CNY/g"),
        badge: diff === null ? "" : signText(String(diff)),
        color: diff === null ? C.muted : C.accent,
      });
    }
  } else {
    // kind === 0: JD live real-time prices + Jijinhao brand stores.
    if (jd) {
      kv.push({
        label: t("浙商金（京东金融）", "Zheshang (JD Finance)"),
        value: jd.price.toFixed(2) + t(" 元/克", " CNY/g"),
        badge: signText(jd.rate || jd.amt),
        color: String(jd.rate || jd.amt).trim().indexOf("-") === 0 ? C.down : C.up,
      });
    }
    if (jdms && (!jd || jdms.sku !== jd.sku)) {
      kv.push({
        label: t("民生金（京东金融）", "Minsheng (JD Finance)"),
        value: jdms.price.toFixed(2) + t(" 元/克", " CNY/g"),
        badge: signText(jdms.rate || jdms.amt),
        color: String(jdms.rate || jdms.amt).trim().indexOf("-") === 0 ? C.down : C.up,
      });
    }
    const remain = Math.max(0, 8 - kv.length);
    for (let i = 0; i < storeRows.length && i < remain; i++) {
      const r = storeRows[i];
      let badge = "";
      let badgeColor = C.muted;
      if (r.chg !== 0) {
        badge = signText(String(Math.round(r.chg)));
        badgeColor = r.chg > 0 ? C.up : C.down;
      } else if (spot > 0) {
        const diff = Math.round(r.v - spot);
        if (diff !== 0) {
          badge = signText(String(diff));
          badgeColor = C.accent; // premium vs JD spot, not a day change
        }
      }
      kv.push({
        label: r.name,
        value: r.v.toFixed(0) + t(" 元/克", " CNY/g"),
        badge: badge,
        color: badgeColor,
      });
    }
  }

  if (kv.length === 0) {
    return {
      title: title,
      icon: "coins",
      big: "--",
      sub: t("当前视图暂无报价", "No prices in this view"),
      lines: [],
      chart: null,
    };
  }

  const lines = [];
  let dataAt = 0;
  if (liveJD && liveJD.time > 0) {
    const hms = fmt.time
      ? fmt.time(liveJD.time, { offset: tz, seconds: true })
      : fmtHMS(liveJD.time, tz);
    lines.push(t("京东实时 ", "JD live ") + hms);
    dataAt = Math.max(dataAt, liveJD.time);
  }
  if (ctf && ctf.updated) {
    lines.push(t("周大福官方 ", "CTF official ") + ctf.updated);
    const ctfTime = Date.parse(ctf.updated);
    if (isFinite(ctfTime)) dataAt = Math.max(dataAt, ctfTime);
  }
  for (const row of storeRows) {
    if (row.time) dataAt = Math.max(dataAt, row.time);
  }

  const stats = [];
  if (liveJD) {
    const isDown = liveJD.amt.indexOf("-") === 0 || liveJD.rate.indexOf("-") === 0;
    stats.push({ label: t("京东实时（元/克）", "JD Live (CNY/g)"), value: liveJD.price.toFixed(2) });
    if (liveJD.rate || liveJD.amt) {
      stats.push({
        label: t("今日涨跌", "Today"),
        value: signText(liveJD.rate || liveJD.amt),
        tone: isDown ? "down" : "up",
      });
    }
  }
  if (ctf && ctf.jewelry > 0) {
    stats.push({ label: t("周大福饰金（元/克）", "CTF Jewelry (CNY/g)"), value: ctf.jewelry.toFixed(0) });
  }
  if (ctf && ctf.bar > 0) {
    stats.push({ label: t("周大福金条（元/克）", "CTF Bar (CNY/g)"), value: ctf.bar.toFixed(0) });
  }

  let bigNum = liveJD ? liveJD.price : storeRows.length > 0 ? storeRows[0].v : 0;
  if (!bigNum && ctf) {
    bigNum = ctf.jewelry || ctf.bar || ctf.craftBar || ctf.recycle || 0;
  }
  if (!bigNum && kv.length > 0) {
    const m = String(kv[0].value == null ? "" : kv[0].value).match(/-?\d+(?:\.\d+)?/);
    if (m) bigNum = parseFloat(m[0]);
  }
  const bigStr = fmt.number
    ? fmt.number(bigNum, { decimals: 2, grouping: false })
    : bigNum.toFixed(2);
  const subParts = [t("京东金融实时", "JD Finance live")];
  if (liveJD) {
    if (liveJD.rate) subParts.push(signText(liveJD.rate));
    if (liveJD.amt) subParts.push("(" + signText(liveJD.amt) + t(" 元)", " CNY)"));
  }
  const subStr = liveJD
    ? subParts.join(" ")
    : (storeRows.length > 0 ? storeRows[0].name : t("周大福官方", "CTF Official")) +
      "（" + kindName + "）";

  const trayVal = liveJD
    ? (fmt.number ? fmt.number(liveJD.price, { decimals: 2, grouping: false }) : liveJD.price.toFixed(2))
    : spot > 0
      ? (fmt.number ? fmt.number(spot, { decimals: 0, grouping: false }) : spot.toFixed(0))
      : (fmt.number ? fmt.number(bigNum, { decimals: 0, grouping: false }) : bigNum.toFixed(0));
  const menu = [];
  if (jd) {
    menu.push({ label: t("京东浙商 ¥", "JD Zheshang ¥") + jd.price.toFixed(2) + (jd.rate ? " " + signText(jd.rate) : "") });
  }
  if (jdms && (!jd || jdms.sku !== jd.sku)) {
    menu.push({ label: t("京东民生 ¥", "JD Minsheng ¥") + jdms.price.toFixed(2) + (jdms.rate ? " " + signText(jdms.rate) : "") });
  }
  if (ctf && ctf.jewelry > 0) {
    menu.push({ label: t("周大福饰金 ¥", "CTF Jewelry ¥") + ctf.jewelry.toFixed(0) + (ctf.bar > 0 ? t("，金条 ¥", ", Bar ¥") + ctf.bar.toFixed(0) : "") });
  }
  for (let i = 0; i < storeRows.length && i < 3; i++) {
    menu.push({ label: storeRows[i].name + "  " + storeRows[i].v.toFixed(0) + t(" 元/克", " CNY/g") });
  }
  menu.push(
    { separator: true },
    { label: t("复制金价", "Copy gold price"), action: "copy_headline" },
    { label: t("立即刷新", "Refresh now"), action: "refresh" }
  );

  const actions = [
    { id: "g-stores", label: t("金店", "Stores"), style: kind === 0 ? "primary" : "", action: "set_view:kind=0" },
    { id: "g-ctf", label: t("周大福官方", "CTF"), style: kind === 1 ? "primary" : "", action: "set_view:kind=1" },
    { id: "g-jd", label: t("京东实时", "JD Live"), style: kind === 2 ? "primary" : "", action: "set_view:kind=2" },
    { id: "g-copy", label: t("复制", "Copy"), icon: "copy", action: "copy:¥" + bigStr },
  ];

  return {
    title: title,
    icon: "coins",
    big: bigStr,
    sub: subStr,
    lines: lines,
    stats: stats,
    menubar: {
      title: "¥" + trayVal,
      tooltip: title + (lang === "zh" ? "：" : ": ") + subStr,
      mono: true,
      click: "menu",
      icon: "dot",
      refreshSec: 15,
    },
    menu: [{ label: t("打开黄金看板", "Open gold dashboard"), action: "open" }, ...menu],
    actions: actions,
    chart: { type: "kv", kv: kv },
    layout: { title: "show", legend: "hide" },
    dataAt: dataAt,
  };
}
