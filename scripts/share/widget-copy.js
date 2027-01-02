// The Market website ships Chinese and English pages. Keep English display copy
// separate from package metadata: this never renames an installed widget.
export const englishWidgetCopy = Object.freeze({
  "agy-resets": ["AgyResets", "Follow public Gemini quota reset announcements for Google Antigravity, with a countdown, interval statistics, a heatmap, and a timeline. Unofficial."],
  "agy-resets-card": ["AgyResets Card", "Track public Gemini quota reset announcements for Google Antigravity with a 26-week heatmap, a searchable timeline, and interval statistics. Unofficial."],
  "anime-airing": ["Anime Airing Calendar", "See upcoming AniList episodes, scores, and airing times, with a countdown in the menu bar."],
  "anime-trending": ["Anime Trending", "Browse AniList's seasonal rankings with artwork, scores, popularity, and upcoming episodes."],
  "aqi-neon": ["Neon Air Quality", "See US AQI, PM2.5, and PM10 in color-coded progress bars for your selected city."],
  "bing-wallpapers": ["Bing Daily Wallpapers", "Browse Bing's photo of the day, see locations and photography credits, and save an image or open its source."],
  "coolapk-reader": ["Coolapk Reader", "Browse popular, news, and digital posts in the menu bar, then open full posts, images, and replies in Detail."],
  "crypto-spot": ["Crypto Spot", "Follow BTC, ETH, SOL, and other coins with live prices, 24-hour changes, daily candles, and funding rates."],
  "douban-daily-poster": ["Douban Daily Poster", "Browse random picks from Douban's Top 250, hidden gems, and trending films. Open a poster to read the synopsis and credits."],
  "edge-health-glass": ["Edge Health", "A glass-style edge status layout using built-in sample data, not live monitoring."],
  "fx-rates": ["Live Exchange Rates", "Track CNY against ten major currencies in either direction, with intraday and historical views."],
  "github-watch": ["GitHub Watch", "Follow a GitHub account's open-source repositories, latest releases, and Actions progress. Defaults to mcxen/ScriptBoard and ScriptBoard-Market, with one-click installer downloads, expandable job and step progress, and an optional token."],
  "gold-kv": ["Live Gold Prices", "See live JD Finance quotes and retail gold prices from six brands on Home or in the menu bar."],
  "ip-dashboard": ["IP and Network Dashboard", "Show public IPv4, location, and connectivity across six sites, with an optional privacy mask."],
  "magpie-quotas": ["Magpie Quotas", "See provider subscription quotas, balances, reset times, concurrency, and seven-day trends from a Magpie gateway."],
  "magpie-quotas-card": ["Magpie Quota Card", "See quotas, search account details, and check gateway status on Home or from the menu bar."],
  "mijia-home": ["Mijia Home", "Built-in pure JS Mi Home control (no Python or bridge): QR sign-in with the Mi Home app, room-grouped device tiles, one-tap scenes, and brightness, color temperature, and climate sliders. Unofficial."],
  "makeup-mirror": ["Makeup Mirror for macOS", "Open the native mirror from its menu-bar icon. Available only on macOS with camera preview."],
  "open-slum": ["Open SLUM Monitor", "View public Open SLUM results, open four hours of status history, follow groups, and optionally get recovery notices. Unofficial."],
  "sb-ping-bar": ["Ping Monitor", "Monitor round-trip latency, jitter, packet loss, and history. Switch among preset hosts from the menu bar."],
  "sb-weather-bar": ["Weather Menu Bar", "Open-Meteo conditions, a 12-hour trend chart, and a six-day temperature outlook in the menu bar."],
  "v2ex-reader": ["V2EX Reader", "Browse popular and recent topics and five public channels. Read posts and replies in a three-column layout, with a recent reading cache."],
  "weather-pastel-cards": ["Pastel Weather", "Open-Meteo forecasts in a compact panel or a wide detail view with 24-hour charts and a seven-day outlook."],
  "wifi-permit": ["Wi-Fi Permit", "View live Wi-Fi details from the host in a permit-style card, with a retry option when information is unavailable."],
  "world-clock": ["World Clock", "See world time zones in an analog or digital clock on Home or in the menu bar. Works offline."],
  "world-clock-map": ["World Clock Map", "Switch between dot and vector world maps, see the live day–night boundary, and select a city to see its local time."],
  "year-countdown": ["Year and holiday countdown", "Track the year's progress and count down to next month, next quarter, and the next weekend. Works offline."],
});

export function widgetCopy(widget, language) {
  if (language !== "en" || !Object.hasOwn(englishWidgetCopy, widget.id)) return widget;
  const [name, description] = englishWidgetCopy[widget.id];
  return { ...widget, name, description };
}
