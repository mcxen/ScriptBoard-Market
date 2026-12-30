// One image deck is shared by the home card, desktop and full detail view.
// Keep the original 1080p URLs so that existing cached photos are reused.
const origin = "https://www.bing.com";
const languages = ["zh", "en", "ja", "ru"];
const markets = ["zh-CN", "en-US", "ja-JP", "ru-RU"];
function locale(lang) {
  const index = languages.indexOf(lang || "zh");
  return index < 0 ? 1 : index;
}
const names = ["必应每日壁纸", "Bing wallpapers", "Bing の日替わり壁紙", "Обои Bing"];
const descriptions = [
  "浏览每日风景，查看地点和摄影署名，保存喜欢的壁纸。",
  "Explore daily photos, see the location and credits, and save your favorites.",
  "日替わりの写真を閲覧し、撮影場所やクレジットを確認して壁紙を保存できます。",
  "Смотрите фото дня, узнавайте место съёмки и автора, сохраняйте обои.",
];

export function meta(env) {
  const lang = locale(env && env.lang);
  return {
    name: names[lang], description: descriptions[lang], version: "1.3.0",
    platforms: ["desktop", "mobile"], needs: ["network"],
    icon: "image", category: "life", defaultSize: "large",
    sources: {
      bing: {
        url: origin + "/HPImageArchive.aspx?format=js&n=8&pid=hp&mkt=" + markets[lang],
        paging: { param: "idx", start: 0, step: 8, pages: 2, items: "images" },
      },
    },
  };
}

function text(value) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function bingURL(value) {
  const path = text(value);
  if (/^\/[^/\\]/.test(path)) return origin + path;
  return /^https:\/\/(?:www\.|cn\.)?bing\.com\//i.test(path) ? path : "";
}

function photo(item) {
  if (!item || typeof item !== "object") return null;
  const base = bingURL(item.urlbase);
  if (!base) return null;
  const stamp = String(item.startdate || "");
  const date = /^\d{8}$/.test(stamp)
    ? stamp.slice(0, 4) + "-" + stamp.slice(4, 6) + "-" + stamp.slice(6) : "";
  const copyright = text(item.copyright);
  const byline = /[（(]\s*(©[^）)]+)[）)]\s*$/.exec(copyright);
  const credit = byline ? byline[1].trim() : "";
  const subject = byline ? copyright.slice(0, byline.index).trim() : copyright;
  const title = text(item.title) || subject;
  const location = subject !== title ? subject : "";
  // A single caption remains useful for sharing, filenames and older clients.
  const caption = [date, title || location || "Bing"].filter(Boolean).join(" · ");
  return {
    url: base + "_1920x1080.jpg", source: bingURL(item.copyrightlink),
    caption, title, date, location, credit,
  };
}

export function render(ctx) {
  const lang = locale(ctx.lang);
  const src = ctx.sources && ctx.sources.bing;
  const images = [];
  const seen = new Set();
  if (Array.isArray(src)) {
    for (const item of src) {
      const img = photo(item);
      if (!img) continue;
      const match = /OHR\.([^_&./]+)/i.exec(img.url);
      const id = match ? match[1].toLowerCase() : img.url;
      if (seen.has(id)) continue;
      seen.add(id);
      images.push(img);
    }
  }
  const total = images.length;
  const result = {
    title: names[lang], icon: "image", images, chart: null, lines: [],
    big: total ? String(total) : "—",
    sub: ["每日一图", "Photo of the day", "今日の一枚", "Фото дня"][lang],
    layout: { image: "wallpaper", title: "hide", actions: "hover" },
  };
  if (!total) {
    result.layout.title = "show";
    result.sub = src && src.error
      ? ["无法获取壁纸，请检查网络后刷新", "Check your connection and refresh", "接続を確認して更新してください", "Проверьте подключение и обновите"][lang]
      : ["暂无可用壁纸，稍后刷新试试", "No photos yet. Refresh later.", "画像がありません。後でもう一度更新してください。", "Пока нет фото. Обновите позже."][lang];
    return result;
  }
  const page = Number.isInteger(ctx.page) ? ctx.page : 0;
  const index = ((page % total) + total) % total;
  result.pager = {
    key: "images", total, index, label: images[index].caption,
    showProgress: total > 1, drag: true, wrap: true,
  };
  // Let the host bind save, share, source and copy to the visible cached
  // image, including images that have already left the two archive pages.
  return result;
}
