const language = window.CATALOG_LANGUAGE || "zh";
const en = language === "en";

const labels = en
  ? {
      bar: "Menu bar",
      js: "Dashboard",
      finance: "Finance",
      system: "System",
      network: "Network",
      life: "Life",
      dev: "Developer",
      other: "Other",
      view: "View",
      totalCount: n => `${n} community widgets`,
      matchCount: n => `${n} matching widgets`,
      expandFeatured: n => `Show all ${n}`,
      collapseFeatured: "Show fewer",
      macOnly: "macOS only",
      incompatible: "Desktop only",
      permShell: "Local commands",
      permCamera: "Camera access",
      permFiles: "File access"
    }
  : {
      bar: "菜单栏",
      js: "首页卡片",
      finance: "金融",
      system: "系统",
      network: "网络",
      life: "生活",
      dev: "开发",
      other: "其他",
      view: "查看",
      totalCount: n => `共 ${n} 个社区组件`,
      matchCount: n => `找到 ${n} 个组件`,
      expandFeatured: n => `展开全部 ${n} 个`,
      collapseFeatured: "收起",
      macOnly: "仅 macOS",
      incompatible: "需在电脑安装",
      permShell: "本地命令",
      permCamera: "摄像头权限",
      permFiles: "文件权限"
    };

const catalog = JSON.parse(document.querySelector("#catalog-data").textContent);
const search = document.querySelector("#search");
const clearBtn = document.querySelector("#search-clear");
const searchKbd = document.querySelector("#search-kbd");
const sortSelect = document.querySelector("#sort");
const offlineChk = document.querySelector("#filter-offline");
const compatChk = document.querySelector("#filter-compat");
const featuredSection = document.querySelector("#featured-section");
const featuredGrid = document.querySelector("#featured-grid");
const featuredToggle = document.querySelector("#featured-toggle");
const grid = document.querySelector("#grid");
const results = document.querySelector("#results");
const resetBtn = document.querySelector("#reset-filters");
const emptyResetBtn = document.querySelector("#empty-reset");
const empty = document.querySelector("#empty");

const h = value =>
  String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[ch]);

function detectDevice() {
  const ua = navigator.userAgent || "";
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/mac/i.test(platform) && navigator.maxTouchPoints > 1);
  if (isIOS) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/mac/i.test(platform)) return "macos";
  if (/win/i.test(platform)) return "windows";
  if (/linux/i.test(platform)) return "linux";
  return "desktop";
}

const device = detectDevice();
const prefersDark = () => window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;

function isCompatible(item) {
  const plats = Array.isArray(item.platforms) ? item.platforms : [];
  if (device === "ios") return false;
  if (device === "android" && item.kind === "bar") return false;
  if (plats.length > 0 && device !== "desktop" && !plats.includes(device)) return false;
  return true;
}

function getExceptionFlags(item) {
  const flags = [];
  const plats = Array.isArray(item.platforms) ? item.platforms : [];
  if (plats.length === 1 && plats[0] === "macos") {
    flags.push({ text: labels.macOnly, warn: device !== "macos" && device !== "desktop" });
  } else if (!isCompatible(item)) {
    flags.push({ text: labels.incompatible, warn: true });
  }
  const perms = Array.isArray(item.permissions) ? item.permissions : [];
  for (const perm of perms) {
    const p = String(perm).toLowerCase();
    if (p === "shell" || p === "exec") {
      flags.push({ text: labels.permShell, warn: true });
      break;
    }
    if (p === "camera-preview" || p === "camera") {
      flags.push({ text: labels.permCamera, warn: true });
      break;
    }
    if (p === "files") {
      flags.push({ text: labels.permFiles, warn: true });
      break;
    }
  }
  return flags;
}

function kindIcon(kind) {
  if (kind === "bar") {
    return `<svg class="kind-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/></svg>`;
  }
  return `<svg class="kind-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>`;
}

const VALID_KINDS = new Set(["all", "home", "menuBar", "desktop", "dock", "detail"]);
const surfaces = item => Array.isArray(item.windows) ? item.windows : [item.kind === "bar" ? "menuBar" : "home"];
const fits = (item, placement) => placement === "all" || surfaces(item).includes(placement);
function placementLabel(item) {
  const windows = surfaces(item);
  if (windows.includes("home") && windows.includes("menuBar")) {
    return en ? "Home + menu bar" : "首页 · 菜单栏";
  }
  return windows.includes("home") ? labels.js : labels.bar;
}
const VALID_CATS = new Set(["all", "life", "finance", "network", "dev", "system", "other"]);
const VALID_SORTS = new Set(["updated", "preview", "name"]);

function readInitialState() {
  const params = new URLSearchParams(window.location.search);
  const placement = params.get("kind");
  const kind = placement === "bar" ? "menuBar" : placement === "js" ? "home" :
    VALID_KINDS.has(placement) ? placement : "all";
  const category = VALID_CATS.has(params.get("cat")) ? params.get("cat") : "all";
  const sort = VALID_SORTS.has(params.get("sort")) ? params.get("sort") : "updated";
  return {
    query: params.get("q") || "",
    kind,
    category,
    offlineOnly: params.get("offline") === "1",
    compatOnly: params.get("compat") === "1",
    sort,
    showAllFeatured: false
  };
}

const state = readInitialState();

function syncUrl() {
  if (!window.history?.replaceState) return;
  const params = new URLSearchParams();
  if (state.query.trim()) params.set("q", state.query.trim());
  if (state.kind !== "all") params.set("kind", state.kind);
  if (state.category !== "all") params.set("cat", state.category);
  if (state.offlineOnly) params.set("offline", "1");
  if (state.compatOnly) params.set("compat", "1");
  if (state.sort !== "updated") params.set("sort", state.sort);
  const qs = params.toString();
  const next = window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
  try {
    window.history.replaceState(null, "", next);
  } catch {}
}

function hasFilters() {
  return Boolean(
    state.query.trim() ||
      state.kind !== "all" ||
      state.category !== "all" ||
      state.offlineOnly ||
      state.compatOnly
  );
}

function previewSrc(item) {
  const file = prefersDark() && item.previewDark ? item.previewDark : item.preview;
  return file ? `${item.href}${encodeURIComponent(file)}` : "";
}

function updateCounts() {
  document.querySelectorAll("[data-kind]").forEach(btn => {
    const key = btn.dataset.kind;
    const active = state.kind === key;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
    const countEl = btn.querySelector(".rail-count");
    if (countEl) {
      countEl.textContent = String(catalog.filter(item => fits(item, key)).length);
    }
  });

  document.querySelectorAll("[data-category]").forEach(btn => {
    const key = btn.dataset.category;
    const active = state.category === key;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
    const countEl = btn.querySelector(".rail-count");
    if (countEl) {
      countEl.textContent = String(
        key === "all" ? catalog.length : catalog.filter(item => item.category === key).length
      );
    }
  });
}

function syncSearchChrome() {
  const hasVal = state.query.length > 0;
  if (clearBtn) clearBtn.hidden = !hasVal;
  if (searchKbd) searchKbd.hidden = hasVal;
}

function renderFeatured() {
  if (!featuredSection || !featuredGrid) return;
  const featured = catalog.filter(item => Boolean(item.preview));
  const shouldShow = !hasFilters() && featured.length > 0;
  featuredSection.hidden = !shouldShow;
  if (!shouldShow) return;

  const visible = state.showAllFeatured ? featured : featured.slice(0, 4);
  if (featuredToggle) {
    featuredToggle.hidden = featured.length <= 4;
    featuredToggle.textContent = state.showAllFeatured
      ? labels.collapseFeatured
      : labels.expandFeatured(featured.length);
  }

  featuredGrid.innerHTML = visible
    .map(item => {
      const name = h(item.name);
      const desc = h(item.description);
      const cat = h(labels[item.category] || labels.other);
      const src = h(previewSrc(item));
      const href = h(en ? `${item.href}en.html` : item.href);
      return `<a class="featured-card" href="${href}">
        <div class="featured-stage"><img loading="lazy" src="${src}" alt="${name}"></div>
        <div class="featured-body">
          <div class="featured-head"><h3 class="featured-name" title="${name}">${name}</h3><span class="featured-cat">${cat}</span></div>
          <p class="featured-desc">${desc}</p>
        </div>
      </a>`;
    })
    .join("");
}

function render() {
  const terms = state.query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  let items = catalog.filter(item => {
    if (!fits(item, state.kind)) return false;
    if (state.category !== "all" && item.category !== state.category) return false;
    const perms = Array.isArray(item.permissions) ? item.permissions : [];
    if (state.offlineOnly && perms.some(p => String(p).toLowerCase() === "network")) return false;
    if (state.compatOnly && !isCompatible(item)) return false;
    if (terms.length) {
      const cat = labels[item.category] || labels.other;
      const hay = `${item.name} ${item.description} ${item.author} ${item.id} ${cat}`.toLocaleLowerCase();
      if (!terms.every(term => hay.includes(term))) return false;
    }
    return true;
  });

  if (state.sort === "preview") {
    items = [...items].sort(
      (a, b) => Number(Boolean(b.preview)) - Number(Boolean(a.preview)) || b.updatedAt - a.updatedAt
    );
  } else if (state.sort === "name") {
    items = [...items].sort((a, b) => a.name.localeCompare(b.name, en ? "en" : "zh"));
  }

  updateCounts();
  syncSearchChrome();
  renderFeatured();

  const filtered = hasFilters();
  results.textContent = filtered ? labels.matchCount(items.length) : labels.totalCount(items.length);
  if (resetBtn) resetBtn.hidden = !filtered;
  empty.hidden = items.length > 0;
  grid.hidden = items.length === 0;

  grid.innerHTML = items
    .map(item => {
      const name = h(item.name);
      const description = h(item.description);
      const category = h(labels[item.category] || labels.other);
      const kind = h(placementLabel(item));
      const author = h(item.author);
      const href = h(en ? `${item.href}en.html` : item.href);
      const flags = getExceptionFlags(item)
        .map(f => `<span class="flag${f.warn ? " flag-warn" : ""}">${h(f.text)}</span>`)
        .join("");
      return `<a class="widget-card" href="${href}">
        <div class="card-main">
          <div class="card-head">
            <div class="card-title-wrap">${kindIcon(item.primaryWindow ? (item.primaryWindow === "home" ? "js" : "bar") : item.kind)}<h2 class="card-name" title="${name}">${name}</h2></div>
            <span class="card-go">${labels.view} →</span>
          </div>
          <p class="card-desc">${description}</p>
        </div>
        <div class="card-foot">
          <div class="card-meta">
            <span class="card-author">${author}</span>
            <span class="card-meta-item">${category}</span>
            <span class="card-meta-item">${kind}</span>
          </div>
          ${flags ? `<div class="card-flags">${flags}</div>` : ""}
        </div>
      </a>`;
    })
    .join("");

  syncUrl();
}

function resetFilters() {
  state.query = "";
  state.kind = "all";
  state.category = "all";
  state.offlineOnly = false;
  state.compatOnly = false;
  search.value = "";
  if (offlineChk) offlineChk.checked = false;
  if (compatChk) compatChk.checked = false;
  render();
}

// Hydrate initial controls from URL state
search.value = state.query;
if (sortSelect) sortSelect.value = state.sort;
if (offlineChk) offlineChk.checked = state.offlineOnly;
if (compatChk) compatChk.checked = state.compatOnly;

search.addEventListener("input", () => {
  state.query = search.value;
  render();
});

if (clearBtn) {
  clearBtn.addEventListener("click", () => {
    state.query = "";
    search.value = "";
    render();
    search.focus();
  });
}

if (sortSelect) {
  sortSelect.addEventListener("change", () => {
    state.sort = sortSelect.value;
    render();
  });
}

if (offlineChk) {
  offlineChk.addEventListener("change", () => {
    state.offlineOnly = offlineChk.checked;
    render();
  });
}

if (compatChk) {
  compatChk.addEventListener("change", () => {
    state.compatOnly = compatChk.checked;
    render();
  });
}

if (featuredToggle) {
  featuredToggle.addEventListener("click", () => {
    state.showAllFeatured = !state.showAllFeatured;
    renderFeatured();
  });
}

if (resetBtn) resetBtn.addEventListener("click", resetFilters);
if (emptyResetBtn) emptyResetBtn.addEventListener("click", resetFilters);

document.querySelectorAll("[data-kind]").forEach(button =>
  button.addEventListener("click", () => {
    state.kind = button.dataset.kind;
    render();
  })
);

document.querySelectorAll("[data-category]").forEach(button =>
  button.addEventListener("click", () => {
    state.category = button.dataset.category;
    render();
  })
);

document.addEventListener("keydown", event => {
  if (event.key === "/" && document.activeElement !== search) {
    event.preventDefault();
    search.focus();
  }
  if (event.key === "Escape" && document.activeElement === search) {
    search.value = "";
    state.query = "";
    render();
    search.blur();
  }
});

if (window.matchMedia) {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", renderFeatured);
}

render();
