// Pure-JS Mi Home cloud protocol running inside ScriptBoard's sandbox.
// Uses host crypto + encrypted kv + webapi fetch. No external process.

const MI_API = "https://api.mijia.tech/app";
const MI_PASSPORT = "https://account.xiaomi.com";
const STORE_KEY = "mijia.session.v1";
const SPEC_CACHE_PREFIX = "mijia.spec.v2.";
const LANG = "zh_CN";

function randomHex(bytes) {
  return byteStringToHex(byteStringFromBase64(crypto.randomBytes(bytes)));
}
function randomHexUpper(n) { return randomHex(Math.ceil(n / 2)).toUpperCase().slice(0, n); }

function randomDeviceId() {
  const abc = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_-";
  const seed = byteStringFromBase64(crypto.randomBytes(24));
  let out = "";
  for (let i = 0; i < 16; i++) out += abc[seed.charCodeAt(i) & 63];
  return out;
}

function bytesToBase64(bytes) {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] & 255;
    const has1 = i + 1 < bytes.length, has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] & 255 : 0;
    const b2 = has2 ? bytes[i + 2] & 255 : 0;
    out += abc[b0 >> 2] + abc[((b0 & 3) << 4) | (b1 >> 4)] + (has1 ? abc[((b1 & 15) << 2) | (b2 >> 6)] : "=") + (has2 ? abc[b2 & 63] : "=");
  }
  return out;
}

function byteStringFromBase64(b64) {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const clean = String(b64 || "").replace(/[^A-Za-z0-9+/=]/g, "");
  let bits = 0, acc = 0, out = "";
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === "=") break;
    acc = (acc << 6) | abc.indexOf(ch);
    bits += 6;
    if (bits >= 8) { bits -= 8; out += String.fromCharCode((acc >> bits) & 255); }
  }
  return out;
}

function byteStringToHex(byteStr) {
  let out = "";
  for (let i = 0; i < byteStr.length; i++) out += (byteStr.charCodeAt(i) & 255).toString(16).padStart(2, "0");
  return out;
}

function hexToBytes(hex) {
  const out = [];
  for (let i = 0; i < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

function hexToUTF8(hex) {
  const bytes = hexToBytes(hex);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b0 = bytes[i];
    if (b0 < 0x80) out += String.fromCharCode(b0);
    else if (b0 < 0xE0 && i + 1 < bytes.length) { out += String.fromCharCode(((b0 & 0x1F) << 6) | (bytes[i + 1] & 0x3F)); i += 1; }
    else if (b0 < 0xF0 && i + 2 < bytes.length) { out += String.fromCharCode(((b0 & 0x0F) << 12) | ((bytes[i + 1] & 0x3F) << 6) | (bytes[i + 2] & 0x3F)); i += 2; }
    else if (i + 3 < bytes.length) { out += String.fromCharCode(((b0 & 7) << 18) | ((bytes[i + 1] & 0x3F) << 12) | ((bytes[i + 2] & 0x3F) << 6) | (bytes[i + 3] & 0x3F)); i += 3; }
  }
  return out;
}

function parseForm(str) {
  const out = {};
  String(str || "").split("&").forEach(pair => {
    if (!pair) return;
    const idx = pair.indexOf("=");
    const k = idx >= 0 ? pair.slice(0, idx) : pair;
    const v = idx >= 0 ? pair.slice(idx + 1) : "";
    try {
      out[decodeURIComponent(k.replace(/\+/g, " "))] = decodeURIComponent(v.replace(/\+/g, " "));
    } catch (_) {}
  });
  return out;
}

function formEncode(obj) {
  return Object.keys(obj).map(k => encodeURIComponent(k) + "=" + encodeURIComponent(obj[k])).join("&");
}

function cleanMiJSON(text) {
  return String(text || "").replace(/^&&&START&&&/, "").trim();
}

function genNonce() {
  const minsHex = Math.floor(Date.now() / 60000).toString(16).padStart(8, "0");
  return bytesToBase64(hexToBytes(randomHex(8) + minsHex));
}

function getSignedNonce(ssecurityB64, nonceB64) {
  const combinedHex = byteStringToHex(byteStringFromBase64(ssecurityB64) + byteStringFromBase64(nonceB64));
  return crypto.sha256(combinedHex, "hex", "base64");
}

function sha1B64(text) {
  return crypto.sha1(text, "utf8", "base64");
}

function rc4B64(signedNonceB64, payloadText) {
  return crypto.rc4(signedNonceB64, payloadText, "base64", "utf8", "base64");
}

function rc4DecryptToText(signedNonceB64, cipherB64) {
  const hexOut = crypto.rc4(signedNonceB64, cipherB64, "base64", "base64", "hex");
  if (hexOut.startsWith("1f8b")) {
    return crypto.gunzip(bytesToBase64(hexToBytes(hexOut)));
  }
  return hexToUTF8(hexOut);
}

function genSignature(method, uri, paramsObj, signedNonce) {
  const pairs = [String(method).toUpperCase(), uri];
  for (const k of Object.keys(paramsObj)) pairs.push(k + "=" + paramsObj[k]);
  if (signedNonce) pairs.push(signedNonce);
  return sha1B64(pairs.join("&"));
}

function parseCookiesFromHeaderValues(values, jar) {
  for (const raw of values || []) {
    // Each Set-Cookie value is one cookie; attributes follow ';'
    const first = String(raw || "").split(";")[0];
    const idx = first.indexOf("=");
    if (idx > 0) {
      const k = first.slice(0, idx).trim();
      const v = first.slice(idx + 1).trim();
      if (k && !/^(Path|Domain|Expires|Max-Age|SameSite|HttpOnly|Secure)$/i.test(k)) jar[k] = v;
    }
  }
}

function collectHeaderCookies(headers, jar) {
  if (!headers) return;
  if (typeof headers.getSetCookie === "function") {
    parseCookiesFromHeaderValues(headers.getSetCookie(), jar);
  }
  // Fallback for runtimes without getSetCookie: iterate entries (moejs preserves separate set-cookie entries)
  if (typeof headers.forEach === "function") {
    headers.forEach((val, key) => {
      if (String(key).toLowerCase() !== "set-cookie") return;
      if (String(val).includes("=")) {
        // Only parse if not already captured via getSetCookie
        const first = String(val).split(";")[0];
        const eq = first.indexOf("=");
        if (eq > 0) {
          const k = first.slice(0, eq).trim();
          if (!(k in jar)) parseCookiesFromHeaderValues([val], jar);
        }
      }
    });
  }
}

function assertMiURL(rawURL, allowLocal = false) {
  const u = new URL(rawURL);
  const h = (u.hostname || "").toLowerCase();
  const official = u.protocol === "https:" && (h === "api.mijia.tech" || h === "miot-spec.org" || h.endsWith(".mijia.tech") || h === "xiaomi.com" || h.endsWith(".xiaomi.com") || h === "mi.com" || h.endsWith(".mi.com"));
  const local = allowLocal && (u.protocol === "http:" || u.protocol === "https:") && (h === "127.0.0.1" || h === "localhost");
  if (!official && !local) throw new Error("不允许的米家域名: " + h);
  return u.toString();
}

class NativeMijiaClient {
  constructor(opts = null) {
    this.apiBase = opts && opts.apiBase || MI_API;
    this.passportBase = opts && opts.passportBase || MI_PASSPORT;
    this.specBase = opts && opts.specBase || "https://miot-spec.org";
    this.allowLocal = Boolean(opts && opts.allowLocal);
    this.session = null;
    this.loaded = false;
    this.locale = LANG;
  }

  loadSession() {
    if (this.loaded) return;
    this.loaded = true;
    const saved = kv.getJSON(STORE_KEY, null);
    this.session = saved && typeof saved === "object" ? saved : {};
  }

  saveSession() {
    if (this.session) kv.set(STORE_KEY, JSON.stringify(this.session));
  }

  clearSession() {
    this.session = { deviceId: this.deviceId, pass_o: this.passO, ua: this.userAgent };
    kv.set(STORE_KEY, JSON.stringify(this.session));
  }

  get passO() {
    this.loadSession();
    if (!this.session.pass_o) { this.session.pass_o = randomHex(8); this.saveSession(); }
    return this.session.pass_o;
  }

  get deviceId() {
    this.loadSession();
    if (!this.session.deviceId) { this.session.deviceId = randomDeviceId(); this.saveSession(); }
    return this.session.deviceId;
  }

  get userAgent() {
    this.loadSession();
    if (!this.session.ua) {
      const u1 = randomHexUpper(40), u2 = randomHexUpper(32), u3 = randomHexUpper(32), u4 = randomHexUpper(40);
      this.session.ua = `Android-15-11.0.701-Xiaomi-23046RP50C-OS2.0.212.0.VMYCNXM-${u1}-CN-${u3}-${u2}-SmartHome-MI_APP_STORE-${u1}|${u4}|${this.passO}-64`;
      this.saveSession();
    }
    return this.session.ua;
  }

  passportCookies() {
    this.loadSession();
    const parts = [
      `deviceId=${this.deviceId}`, `pass_o=${this.passO}`, `uLocale=${this.locale}`,
      `passToken=${this.session.passToken || ""}`, `userId=${this.session.userId || ""}`, `cUserId=${this.session.cUserId || ""}`,
    ];
    return parts.join("; ");
  }

  apiHeaders() {
    this.loadSession();
    const tzOffset = new Date().getTimezoneOffset();
    const sign = -tzOffset / 60;
    const gmt = "GMT" + (sign >= 0 ? "+" : "-") + Math.abs(sign) + ":00";
    return {
      "User-Agent": this.userAgent,
      "accept-encoding": "identity",
      "Content-Type": "application/x-www-form-urlencoded",
      "miot-accept-encoding": "GZIP",
      "miot-encrypt-algorithm": "ENCRYPT-RC4",
      "x-xiaomi-protocal-flag-cli": "PROTOCAL-HTTP2",
      "Cookie": `cUserId=${this.session.cUserId || ""};yetAnotherServiceToken=${this.session.serviceToken || ""};serviceToken=${this.session.serviceToken || ""};timezone_id=Asia/Shanghai;timezone=${gmt};is_daylight=0;dst_offset=0;channel=MI_APP_STORE;countryCode=CN;PassportDeviceId=${this.deviceId};uLocale=${this.locale};locale=${this.locale}`,
    };
  }

  isAuthenticated() {
    this.loadSession();
    return Boolean(this.session.serviceToken && this.session.ssecurity && this.session.userId);
  }

  // Follow redirects manually so Set-Cookie on every hop is captured into one jar.
  async fetchJar(url, headers = {}, maxHops = 5, jar = {}) {
    let current = assertMiURL(url, this.allowLocal);
    for (let hop = 0; hop <= maxHops; hop++) {
      const h = { ...headers };
      const cookieParts = Object.keys(jar).map(k => `${k}=${jar[k]}`);
      if (cookieParts.length) h["Cookie"] = (h["Cookie"] ? h["Cookie"] + "; " : "") + cookieParts.join("; ");
      const resp = await fetch(current, { method: "GET", headers: h, redirect: "manual" });
      collectHeaderCookies(resp.headers, jar);
      const loc = resp.headers && resp.headers.get("location");
      if (loc && resp.status >= 300 && resp.status < 400) {
        current = assertMiURL(new URL(loc, current).toString(), this.allowLocal);
        continue;
      }
      const text = await resp.text();
      return { status: resp.status, text, cookies: jar };
    }
    return { status: 0, text: "", cookies: jar };
  }

  async fetchLocationData() {
    const resp = await fetch(`${this.passportBase}/pass/serviceLogin?_json=true&sid=mijia&_locale=${this.locale}`, {
      method: "GET",
      headers: { "User-Agent": this.userAgent, "Connection": "keep-alive", "Content-Type": "application/x-www-form-urlencoded", Cookie: this.passportCookies() },
      redirect: "manual",
    });
    const data = JSON.parse(cleanMiJSON(await resp.text()));
    return data || {};
  }

  async tryTokenRefresh(force = false) {
    this.loadSession();
    if (!force && this.isAuthenticated()) return true;
    if (!this.session.passToken) return false;
    try {
      const locData = await this.fetchLocationData();
      if (locData.code === 0 && locData.location) {
        const jar = {};
        const r = await this.fetchJar(locData.location, { "User-Agent": this.userAgent, "Content-Type": "application/x-www-form-urlencoded" }, 5, jar);
        if (jar.serviceToken || (r.status === 200 && r.text.trim() === "ok")) {
          if (!jar.serviceToken && this.session.serviceToken) jar.serviceToken = this.session.serviceToken;
          if (jar.serviceToken) {
            this.session.serviceToken = jar.serviceToken;
            if (jar.userId) this.session.userId = String(jar.userId);
            if (jar.cUserId) this.session.cUserId = String(jar.cUserId);
            if (locData.ssecurity) this.session.ssecurity = locData.ssecurity;
            this.session.expireTime = Date.now() + 30 * 86400000;
            this.saveSession();
            return this.isAuthenticated();
          }
        }
      }
    } catch (_) {}
    return false;
  }

  async beginQRLogin() {
    this.loadSession();
    if (await this.tryTokenRefresh(false)) {
      return { status: "success", message: "已自动恢复登录" };
    }
    const locData = await this.fetchLocationData();
    const params = parseForm((locData.location || "").split("?")[1] || "");
    params.theme = "";
    params.bizDeviceType = "";
    params._hasLogo = "false";
    params._qrsize = "240";
    params._dc = String(Date.now());
    const url = `${this.passportBase}/longPolling/loginUrl?` + formEncode(params);
    const qrResp = await fetch(url, {
      method: "GET",
      headers: { "User-Agent": this.userAgent, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    });
    const qrData = JSON.parse(cleanMiJSON(await qrResp.text()));
    if (!qrData.loginUrl || !qrData.lp) throw new Error(qrData.desc || "无法获取米家登录二维码");
    this.session._pendingLP = qrData.lp;
    this.session._pendingSince = Date.now();
    this.session._loginUrl = qrData.loginUrl;
    this.saveSession();
    return { status: "waiting", loginUrl: qrData.loginUrl, qr: qrData.qr, expiresAt: Date.now() + 120000 };
  }

  // Non-blocking short poll with explicit error reporting for proxy/HTTP blocks.
  async pollQRLogin() {
    this.loadSession();
    const lp = this.session._pendingLP;
    if (!lp) return { status: "idle", loginUrl: this.session._loginUrl || "" };
    if (Date.now() - (this.session._pendingSince || 0) > 115000) {
      delete this.session._pendingLP;
      this.saveSession();
      return { status: "expired", message: "二维码已过期，已为你自动换新" };
    }
    const self = this;
    const ctrl = new AbortController();
    let timer = null;
    const timeoutP = new Promise(resolve => {
      timer = setTimeout(() => {
        try { ctrl.abort(); } catch (_) {}
        resolve({ status: "waiting", loginUrl: self.session._loginUrl || "" });
      }, 4500);
    });
    const workP = (async () => {
      try {
        const resp = await fetch(lp, {
          method: "GET",
          headers: { "User-Agent": self.userAgent, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
          signal: ctrl.signal,
          redirect: "manual",
        });
        const body = cleanMiJSON(await resp.text());
        if (resp.status === 401 || resp.status === 403 || resp.status === 404) {
          delete self.session._pendingLP;
          self.saveSession();
          return { status: "expired", message: "二维码已失效（HTTP " + resp.status + "）" };
        }
        if (!body || body === "timeout") return { status: "waiting", loginUrl: self.session._loginUrl || "" };
        if (!body.startsWith("{")) {
          // HTML challenge / proxy error page: surface it instead of silently waiting
          return { status: "error", loginUrl: self.session._loginUrl || "", message: "长轮询返回异常内容（HTTP " + resp.status + "），可能被代理规则拦截，建议将 *.xiaomi.com 设为直连" };
        }
        const data = JSON.parse(body);
        if (data.code !== undefined && Number(data.code) !== 0 && !data.location) {
          // 70016 / expired ticket etc: report code so user isn't stuck
          const code = Number(data.code);
          if (code !== 0 && (data.desc || data.message)) {
            return { status: "waiting", loginUrl: self.session._loginUrl || "", message: data.desc || data.message };
          }
          return { status: "waiting", loginUrl: self.session._loginUrl || "" };
        }
        if (data.userId && data.location) {
          self.session.userId = String(data.userId);
          self.session.cUserId = String(data.cUserId || data.userId);
          self.session.ssecurity = data.ssecurity;
          self.session.passToken = data.passToken;
          self.session.psecurity = data.psecurity || self.session.psecurity || "";
          self.session.nonce = data.nonce || "";
          self.saveSession();
          const jar = {};
          await self.fetchJar(data.location, { "User-Agent": self.userAgent, "Content-Type": "application/x-www-form-urlencoded" }, 5, jar);
          if (jar.serviceToken) self.session.serviceToken = jar.serviceToken;
          if (jar.userId) self.session.userId = String(jar.userId);
          if (jar.cUserId) self.session.cUserId = String(jar.cUserId);
          if (!self.session.serviceToken) {
            collectHeaderCookies(resp.headers, jar);
            if (jar.serviceToken) self.session.serviceToken = jar.serviceToken;
            self.saveSession();
            await self.tryTokenRefresh(true);
          }
          if (!self.isAuthenticated()) {
            return { status: "error", message: "已扫码但未取得 serviceToken，请重试" };
          }
          delete self.session._pendingLP;
          self.session.expireTime = Date.now() + 30 * 86400000;
          self.saveSession();
          return { status: "success", userId: self.session.userId };
        }
      } catch (_) {
        return { status: "waiting", loginUrl: self.session._loginUrl || "" };
      }
      return { status: "waiting", loginUrl: self.session._loginUrl || "" };
    })();
    try {
      return await Promise.race([workP, timeoutP]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async ensureReady() {
    this.loadSession();
    if (!this.isAuthenticated()) {
      const ok = await this.tryTokenRefresh(false);
      if (!ok) throw Object.assign(new Error("请先使用米家 App 扫码登录"), { code: "NEED_LOGIN" });
    }
  }

  async request(uri, dataObj, retried = false) {
    await this.ensureReady();
    const ssecurity = this.session.ssecurity;
    const nonce = genNonce();
    const signedNonce = getSignedNonce(ssecurity, nonce);
    const params = { data: JSON.stringify(dataObj) };
    params.rc4_hash__ = genSignature("POST", uri, params, signedNonce);
    for (const k of Object.keys(params)) {
      params[k] = rc4B64(signedNonce, params[k]);
    }
    params.signature = genSignature("POST", uri, params, signedNonce);
    params.ssecurity = ssecurity;
    params._nonce = nonce;

    const resp = await fetch(this.apiBase + uri, {
      method: "POST",
      headers: this.apiHeaders(),
      body: formEncode(params),
      redirect: "manual",
    });
    const text = await resp.text();
    if (resp.status === 401 || resp.status === 403 || (resp.status >= 300 && resp.status < 400)) {
      if (!retried && await this.tryTokenRefresh(true)) return this.request(uri, dataObj, true);
      throw Object.assign(new Error("登录已过期，请重新扫码"), { code: "NEED_LOGIN" });
    }
    let result = null;
    const trimmed = text.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      result = JSON.parse(trimmed);
    } else if (trimmed.startsWith("<")) {
      if (!retried && await this.tryTokenRefresh(true)) return this.request(uri, dataObj, true);
      throw Object.assign(new Error("登录已过期，请重新扫码"), { code: "NEED_LOGIN" });
    } else {
      const dec = rc4DecryptToText(signedNonce, trimmed);
      result = JSON.parse(dec);
    }
    if (result && typeof result.code === "number" && result.code !== 0) {
      if ([401, 403, -100, 20013].includes(result.code) && !retried) {
        if (await this.tryTokenRefresh(true)) return this.request(uri, dataObj, true);
      }
      throw new Error("米家接口错误 code=" + result.code + " " + (result.message || result.desc || ""));
    }
    if (result && result.result !== undefined) return result.result;
    if (result && result.data !== undefined) return result.data;
    return result;
  }

  async homes() {
    const r = await this.request("/v2/homeroom/gethome_merged", { fg: true, fetch_share: true, fetch_share_dev: true, fetch_cariot: true, limit: 300, app_ver: 7, plat_form: 0 });
    return r && r.homelist ? r.homelist : [];
  }

  async homeOwner(homeId, homesCache = null) {
    const homes = homesCache || await this.homes();
    const h = homes.find(x => String(x.id) === String(homeId));
    return h && h.uid !== undefined ? Number(h.uid) : undefined;
  }

  async devices(homeId = null, homesCache = null) {
    const out = [];
    const homes = homesCache || await this.homes();
    const ids = homeId ? [String(homeId)] : homes.map(h => String(h.id));
    for (const id of ids) {
      const owner = await this.homeOwner(id, homes);
      let startDid = "", hasMore = true, guard = 0;
      while (hasMore && guard++ < 10) {
        const body = {
          home_id: isNaN(Number(id)) ? id : Number(id),
          limit: 200, start_did: startDid, get_split_device: true, support_smart_home: true, get_cariot_device: true, get_third_device: true,
        };
        if (owner !== undefined) body.home_owner = owner;
        const r = await this.request("/home/home_device_list", body);
        if (r && Array.isArray(r.device_info) && r.device_info.length) {
          for (const d of r.device_info) out.push({ ...d, home_id: String(id) });
          startDid = r.max_did || "";
          hasMore = Boolean(r.has_more) && Boolean(startDid);
        } else hasMore = false;
      }
    }
    return dedupByDid(out);
  }

  async scenes(homeId = null, homesCache = null) {
    const out = [];
    const homes = homesCache || await this.homes();
    const ids = homeId ? [String(homeId)] : homes.map(h => String(h.id));
    for (const id of ids) {
      try {
        const owner = await this.homeOwner(id, homes);
        const body = { app_version: 12, get_type: 2, home_id: String(id) };
        if (owner !== undefined) body.owner_uid = owner;
        const r = await this.request("/appgateway/miot/appsceneservice/AppSceneService/GetSimpleSceneList", body);
        const arr = (r && (r.manual_scene_info_list || r.scene_info_list)) || [];
        for (const s of arr) out.push({ ...s, home_id: String(s.home_id || id) });
      } catch (_) {}
    }
    return out;
  }

  async specForDevice(did, knownDevice = null) {
    let d = knownDevice;
    if (!d) {
      const list = await this.devices();
      d = list.find(x => String(x.did) === String(did));
    }
    const specType = d && d.spec_type || "";
    const cacheKey = SPEC_CACHE_PREFIX + (specType || (d && d.model) || did);
    const cached = kv.getJSON(cacheKey, null);
    if (cached && Array.isArray(cached.properties)) return cached;
    if (specType) {
      try {
        const r = await fetch(this.specBase + "/miot-spec-v2/instance?type=" + encodeURIComponent(specType), { headers: { Accept: "application/json" } });
        if (r.ok) {
          const spec = normalizeSpec(await r.json());
          if (spec.properties.length) {
            kv.set(cacheKey, JSON.stringify(spec));
            return spec;
          }
        }
      } catch (_) {}
    }
    if (d && d.model) {
      try {
        const r = await this.request("/miotspec/device/getinfo", { did: String(did), model: d.model });
        const spec = normalizeSpec(r);
        if (spec.properties.length) {
          kv.set(cacheKey, JSON.stringify(spec));
          return spec;
        }
      } catch (_) {}
    }
    return { properties: [] };
  }

  async getProperties(did, knownDevice = null, onlyNames = null) {
    const spec = await this.specForDevice(did, knownDevice);
    const want = onlyNames ? new Set(onlyNames) : null;
    const seenBase = new Set();
    const props = (spec.properties || []).filter(p => {
      if (!p.rw.includes("r")) return false;
      const baseName = p.name.replace(/-\d+$/, "");
      if (want && !(want.has(p.name) || want.has(baseName) || want.has(baseName.replace(/-/g, "_")))) return false;
      // Prefer primary (non-suffixed) property for duplicate names across services
      if (seenBase.has(baseName)) return false;
      seenBase.add(baseName);
      return true;
    });
    if (!props.length) return [];
    const out = [];
    for (let i = 0; i < props.length; i += 30) {
      const batch = props.slice(i, i + 30);
      const payload = batch.map(p => ({ did: String(did), siid: p.siid, piid: p.piid }));
      const raw = await this.request("/miotspec/prop/get", { params: payload, datasource: 1 });
      const arr = Array.isArray(raw) ? raw : [raw];
      for (let j = 0; j < batch.length; j++) {
        const p = batch[j];
        const match = arr.find(r => r && r.did !== undefined && Number(r.siid) === p.siid && Number(r.piid) === p.piid) || arr[j] || {};
        const ok = Number(match.code) === 0;
        out.push({
          name: p.name, desc: p.desc || p.name, type: p.type, rw: p.rw, range: p.range || null, list: p.list || null,
          value: ok ? match.value : null,
          error: ok ? "" : ("code " + (match.code != null ? match.code : -1)),
        });
      }
    }
    return out;
  }

  findProp(spec, name) {
    const low = String(name).toLowerCase();
    const props = spec.properties || [];
    return props.find(p => p.name.toLowerCase() === low) ||
      props.find(p => p.name.toLowerCase().replace(/-/g, "_") === low.replace(/-/g, "_")) ||
      props.find(p => p.name.toLowerCase().endsWith("-" + low)) || null;
  }

  async setProperty(did, propName, rawValue, knownDevice = null) {
    if (!did) throw new Error("缺少设备 did");
    // Toggle is resolved client-side by reading the current power state first.
    if (String(propName).toLowerCase() === "toggle" || String(rawValue).toLowerCase() === "toggle") {
      const vals = await this.getProperties(did, knownDevice, ["on", "power"]);
      const cur = vals.find(v => v.name === "on") || vals.find(v => v.name === "power") || vals[0];
      if (!cur || cur.value === null || cur.value === undefined) throw new Error("无法读取当前开关状态");
      const on = cur.value === true || cur.value === 1 || cur.value === "true" || cur.value === "1";
      rawValue = !on;
      propName = cur.name || "on";
    }
    const spec = await this.specForDevice(did, knownDevice);
    const prop = this.findProp(spec, propName) || this.findProp(spec, propName === "on" ? "power" : propName === "power" ? "on" : propName);
    if (!prop) throw new Error("设备不支持属性 " + propName);
    if (!prop.rw.includes("w")) throw new Error("属性 " + prop.name + " 不可写");
    let value = rawValue;
    const t = String(prop.type).toLowerCase();
    if (t === "bool") {
      const s = String(value).toLowerCase().trim();
      if (["true", "1", "yes", "on"].includes(s)) value = true;
      else if (["false", "0", "no", "off"].includes(s)) value = false;
      else throw new Error("无效布尔值: " + rawValue);
    } else if (t === "int" || t === "uint" || t === "float") {
      value = Number(value);
      if (!Number.isFinite(value)) throw new Error("无效数值: " + rawValue);
      if (Array.isArray(prop.range) && prop.range.length >= 2) {
        const [lo, hi] = prop.range;
        if (value < lo || value > hi) throw new Error(`${value} 超出范围 ${lo}~${hi}`);
      }
    }
    const r = await this.request("/miotspec/prop/set", { params: [{ did: String(did), siid: prop.siid, piid: prop.piid, value }] });
    const item = Array.isArray(r) ? r[0] : r;
    const code = item && item.code !== undefined ? Number(item.code) : -1;
    if (code !== 0 && code !== 1) throw new Error("设备拒绝设置 (code=" + code + ")");
    return { success: true, did: String(did), name: prop.name, value, message: `${prop.desc || prop.name} 已设为 ${value}` };
  }

  async runAction(did, actionName, actionParams, knownDevice = null) {
    const spec = await this.specForDevice(did, knownDevice);
    const low = String(actionName).toLowerCase();
    const act = (spec.actions || []).find(a => a.name.toLowerCase() === low || a.name.toLowerCase().endsWith("-" + low));
    if (act) {
      let args = actionParams || [];
      if (typeof args === "string") { try { args = JSON.parse(args); } catch (_) { args = args ? [args] : []; } }
      if (!Array.isArray(args)) args = [args];
      const r = await this.request("/miotspec/action", { did: String(did), siid: act.siid, aiid: act.aiid, in: args });
      const code = r && r.code !== undefined ? Number(r.code) : 0;
      if (code !== 0) throw new Error("动作执行失败 code=" + code);
      return { success: true, message: `动作 ${act.desc || act.name} 已执行` };
    }
    throw new Error("未找到设备动作 " + actionName);
  }

  async runScene(sceneId, homeId) {
    if (!sceneId) throw new Error("缺少场景 ID");
    const homes = await this.homes();
    const scenes = await this.scenes(homeId || null, homes);
    const matches = scenes.filter(s => String(s.scene_id || s.id) === String(sceneId) && (!homeId || String(s.home_id) === String(homeId)));
    if (!matches.length) throw new Error("场景不存在");
    const s = matches[0];
    const hid = String(homeId || s.home_id);
    const h = homes.find(x => String(x.id) === hid);
    const owner = h && h.uid !== undefined ? Number(h.uid) : undefined;
    const body = { scene_id: String(s.scene_id || s.id), scene_type: 2, phone_id: "null", home_id: hid };
    if (owner !== undefined) body.owner_uid = owner;
    await this.request("/appgateway/miot/appsceneservice/AppSceneService/NewRunScene", body);
    return { success: true, message: `场景「${s.name || sceneId}」已执行` };
  }
}

function normalizeSpec(raw) {
  if (!raw || typeof raw !== "object") return { properties: [] };
  if (Array.isArray(raw.properties) && !Array.isArray(raw.services)) {
    return {
      properties: raw.properties.map(p => ({
        name: p.name, desc: p.desc || p.description || p.name, type: String(p.type || "string"),
        rw: p.rw || "r", range: p.range || null, list: p.list || null,
        siid: Number(p.siid || 0), piid: Number(p.piid || 0),
      })).filter(p => p.siid && p.piid),
      actions: Array.isArray(raw.actions) ? raw.actions : [],
    };
  }
  const out = [], actions = [];
  for (const svc of raw.services || []) {
    if (!svc || /device-information/i.test(svc.type || "")) continue;
    for (const prop of svc.properties || []) {
      const parts = String(prop.type || "").split(":");
      const name = parts[3] || prop.description || "prop";
      let type = String(prop.format || "string");
      if (type.startsWith("uint")) type = "uint"; else if (type.startsWith("int")) type = "int";
      const access = prop.access || [];
      const rw = (access.includes("read") ? "r" : "") + (access.includes("write") ? "w" : "");
      const vlist = Array.isArray(prop["value-list"]) ? prop["value-list"].map(v => [v.value, v.description || String(v.value)]) : null;
      out.push({ name, desc: prop.description || name, type, rw, range: prop["value-range"] || prop.range || null, list: vlist, siid: Number(svc.iid), piid: Number(prop.iid) });
    }
    for (const a of svc.actions || []) {
      const parts = String(a.type || "").split(":");
      actions.push({ name: parts[3] || a.description || "action", desc: a.description || "", siid: Number(svc.iid), aiid: Number(a.iid) });
    }
  }
  const counts = {};
  for (const p of out) counts[p.name] = (counts[p.name] || 0) + 1;
  for (const p of out) if (counts[p.name] > 1) p.name = p.name + "-" + p.siid;
  return { properties: out, actions };
}

function dedupByDid(list) {
  const seen = new Set(), out = [];
  for (const d of list) {
    const did = String(d.did || "");
    if (!did || seen.has(did)) continue;
    seen.add(did);
    out.push(d);
  }
  return out;
}


// ---------------------------------------------------------------------------
// Card data sources, Fabric operations and Paper & Ink tile rendering (pure JS).
// ---------------------------------------------------------------------------

const CACHE_DEVICES_KEY = "mijia.cache.devices.v1";
const CACHE_HOMES_KEY = "mijia.cache.homes.v1";
const CACHE_SCENES_KEY = "mijia.cache.scenes.v1";

function text(v) { return v == null ? "" : String(v).trim(); }
function list(raw, key) {
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw[key])) return raw[key];
  return [];
}
function translateOf(ctx) {
  return (zh, en) => !ctx || !ctx.lang || String(ctx.lang).startsWith("zh") ? zh : en;
}

function newClient() {
  return new NativeMijiaClient();
}

// Load homes/devices/scenes using short-lived in-memory and encrypted-kv caches
// so the parallel host data sources share one upstream fetch per cycle.
let memCache = { at: 0, homes: null, devices: null, scenes: null };

async function loadTopology(force = false, homeFilter = "") {
  const now = Date.now();
  if (!force && memCache.homes && memCache.devices && now - memCache.at < 20000) {
    return memCache;
  }
  const client = newClient();
  await client.ensureReady();
  let homes = null, devices = null, scenes = null;
  if (!force) {
    homes = kv.getJSON(CACHE_HOMES_KEY, null);
    devices = kv.getJSON(CACHE_DEVICES_KEY, null);
    scenes = kv.getJSON(CACHE_SCENES_KEY, null);
    const cachedAt = Number(kv.get("mijia.cache.topology.at") || 0);
    if (homes && devices && now - cachedAt < 60000) {
      memCache = { at: now, homes, devices, scenes: scenes || [] };
      return memCache;
    }
  }
  homes = await client.homes();
  const wantedHome = text(homeFilter);
  const targetHomes = wantedHome ? homes.filter(h => String(h.id) === wantedHome) : homes;
  if (wantedHome && targetHomes.length === 0) throw new Error("未找到家庭 " + wantedHome);
  devices = await client.devices(wantedHome || null, targetHomes);
  scenes = await client.scenes(wantedHome || null, targetHomes);
  kv.set(CACHE_HOMES_KEY, JSON.stringify(homes));
  kv.set(CACHE_DEVICES_KEY, JSON.stringify(devices));
  kv.set(CACHE_SCENES_KEY, JSON.stringify(scenes));
  kv.set("mijia.cache.topology.at", String(now));
  memCache = { at: now, homes, devices, scenes };
  return memCache;
}

export function meta(context) {
  const t = translateOf(context);
  return {
    version: "3.2.0",
    name: t("米家智控", "Mijia Home"),
    category: "life",
    icon: "house",
    description: t(
      "内置纯 JavaScript 米家直连控制：支持米家 App 扫码登录，按房间展示设备磁贴、一键执行场景，以及亮度、色温和温湿度调节。非小米官方。",
      "Built-in pure JS Mi Home control: QR sign-in with the Mi Home app, room-grouped device tiles, one-tap scenes, and brightness, color temperature, and climate controls. Unofficial."
    ),
    defaultSize: "large",
    platforms: ["desktop", "mobile"],
    needs: ["network"],
    menubar: true,
    vars: [
      { key: "homeId", label: t("选择家庭", "Home"), type: "select", default: "",
        options: [{ value: "", label: t("全部家庭", "All homes") }],
        optionsFrom: { source: "homes", value: "id", label: "name" } },
      { key: "targetDid", label: t("主调节设备", "Primary accessory"), type: "select", default: "auto",
        options: [{ value: "auto", label: t("自动（首台可控在线设备）", "Auto (first online controllable)") }],
        optionsFrom: { source: "devices", value: "did", label: "label" } },
      { key: "showOffline", label: t("显示离线设备", "Show offline devices"), type: "boolean", default: "false" },
      { key: "showFilter", label: t("展开设备筛选栏", "Show device filter chips"), type: "boolean", default: "false" },
      { key: "visibleDids", label: t("只显示勾选设备（可多选）", "Only show selected devices"), type: "multi", default: "",
        options: [],
        optionsFrom: { source: "devices", value: "did", label: "label" } }
    ],
    refreshSources: ["props"],
    dims: [
      {
        key: "view", label: t("视图", "View"), options: [
          { value: 0, label: t("设备", "Devices") },
          { value: 1, label: t("场景", "Scenes") },
          { value: 2, label: t("调节", "Controls") }
        ]
      }
    ],
    sources: {
      auth: { fetch: "fetchAuth", ttl: 2 },
      homes: { fetch: "fetchHomes", args: { homeId: "{homeId}" }, ttl: 30 },
      devices: { fetch: "fetchDevices", args: { homeId: "{homeId}" }, ttl: 20 },
      scenes: { fetch: "fetchScenes", args: { homeId: "{homeId}" }, ttl: 30 },
      props: { fetch: "fetchProps", args: { targetDid: "{targetDid}", homeId: "{homeId}", showOffline: "{showOffline}" }, ttl: 8 }
    },
    live: { sources: ["auth"], every: 5 },
    historyLimit: 1
  };
}

async function clientOrNull() {
  const client = newClient();
  client.loadSession();
  if (!client.isAuthenticated()) {
    const ok = await client.tryTokenRefresh(false);
    if (!ok) return client;
  }
  return client;
}

export async function fetchAuth(args, ctx) {
  const client = newClient();
  client.loadSession();
  if (client.isAuthenticated()) {
    return { authenticated: true, userId: String(client.session.userId || ""), message: "已登录" };
  }
  let lastMessage = "";
  const hadPending = Boolean(client.session._pendingLP);
  const lastPollAt = Number(kv.get("mijia.poll.at") || 0);
  if (hadPending && Date.now() - lastPollAt >= 4200) {
    kv.set("mijia.poll.at", String(Date.now()));
    const poll = await client.pollQRLogin();
    client.loadSession();
    if (client.isAuthenticated() || poll.status === "success") {
      return { authenticated: true, userId: String(client.session.userId || ""), message: "登录成功" };
    }
    if (poll.status === "expired") {
      delete client.session._pendingLP;
      client.saveSession();
    } else if (poll.message && poll.status === "error") {
      lastMessage = poll.message;
    }
  }
  const since = Number(client.session._pendingSince || 0);
  const remainMs = client.session._pendingLP ? (since + 115000 - Date.now()) : 0;
  let loginUrl = text(client.session._loginUrl);
  // Regenerate when missing, expired or < 20s left so user never scans a stale QR
  if (!client.session._pendingLP || remainMs < 20000) {
    try {
      const begun = await client.beginQRLogin();
      if (begun.status === "success" || client.isAuthenticated()) {
        return { authenticated: true, userId: String(client.session.userId || ""), message: "已登录" };
      }
      loginUrl = text(begun.loginUrl) || loginUrl;
    } catch (e) {
      return { authenticated: false, needLogin: true, qrLoginUrl: "", error: "获取登录二维码失败：" + (e && e.message ? e.message : String(e)) };
    }
  }
  const freshSince = Number(client.session._pendingSince || Date.now());
  const expiresInSec = Math.max(0, Math.round((freshSince + 115000 - Date.now()) / 1000));
  return {
    authenticated: false,
    needLogin: true,
    qrLoginUrl: loginUrl,
    expiresInSec,
    pollStatus: lastMessage ? "error" : (client.session._pendingLP ? "pending" : "idle"),
    message: lastMessage || (loginUrl ? "用米家 App 扫码登录" : "点击下方按钮生成登录二维码")
  };
}

export async function fetchHomes(args, ctx) {
  const c = await clientOrNull();
  if (!c.isAuthenticated()) return { needLogin: true, list: [] };
  const topo = await loadTopology(false, "");
  return topo.homes.map(h => ({ id: String(h.id), name: h.name || "", uid: h.uid, roomlist: h.roomlist || [] }));
}

export async function fetchDevices(args, ctx) {
  const c = await clientOrNull();
  if (!c.isAuthenticated()) return [];
  const topo = await loadTopology(false, text(args && args.homeId));
  const roomMap = new Map();
  for (const h of topo.homes || []) {
    for (const r of h.roomlist || []) if (r.id !== undefined) roomMap.set(String(r.id), String(r.name || ""));
  }
  return topo.devices.map(d => {
    const isOn = d.isOnline !== false && d.online !== false;
    const rn = text(d.room_id) ? (roomMap.get(String(d.room_id)) || "") : "";
    const nm = d.name || String(d.did);
    return {
      did: String(d.did), name: nm, model: d.model || "",
      spec_type: d.spec_type || "", isOnline: isOn,
      home_id: String(d.home_id || ""), room_id: text(d.room_id),
      label: (isOn ? "" : "[离线] ") + (rn ? rn + " " : "") + nm
    };
  });
}

export async function fetchScenes(args, ctx) {
  const c = await clientOrNull();
  if (!c.isAuthenticated()) return [];
  const topo = await loadTopology(false, text(args && args.homeId));
  return topo.scenes.map(s => ({ scene_id: text(s.scene_id || s.id), name: s.name || s.scene_name || "场景", home_id: text(s.home_id) }));
}

export async function fetchProps(args, ctx) {
  const c = await clientOrNull();
  if (!c.isAuthenticated()) return { did: "", values: [] };
  const topo = await loadTopology(false, text(args && args.homeId));
  const devices = topo.devices;
  const homeId = text(args && args.homeId);
  const filtered = homeId ? devices.filter(d => String(d.home_id) === homeId) : devices;
  let requested = text(args && args.targetDid);
  let selected = requested && requested !== "auto" ? filtered.find(d => String(d.did) === requested) : null;
  const showOff = String((args && args.showOffline) || (ctx.vars && ctx.vars.showOffline) || "false") === "true";
  const onlinePool = filtered.filter(d => d.isOnline !== false);
  const pool = showOff ? filtered : onlinePool;
  if (!selected || (!showOff && selected.isOnline === false)) {
    const isCtrl = d => /light|lamp|plug|switch|aircondition|humidifier|fan|heater|curtain|acpartner|lightbulb/i.test(String(d.model || "") + " " + String(d.name || ""));
    selected = pool.find(d => isCtrl(d)) || pool[0];
  }
  if (!selected) return { did: requested || "auto", values: [] };
  const did = String(selected.did);
  const rawProps = await c.getProperties(did, selected, ["on", "power", "brightness", "color-temperature", "temperature", "relative-humidity", "target-temperature", "target-humidity", "mode", "fan-level"]);
  return applyOptimisticToProps({ did, values: rawProps }, did);
}

export function data() {
  const field = (key, label, placeholder = "", required = true, type = "string") => ({ key, label, placeholder, required, type });
  return {
    id: "mijia-home",
    version: "3.2.0",
    mode: "hybrid",
    permissions: ["https://api.mijia.tech", "https://account.xiaomi.com", "https://sts.api.mijia.tech", "https://*.xiaomi.com", "https://miot-spec.org"],
    operations: {
      setProperty: {
        kind: "sink", sideEffect: "write", description: "设置设备属性（开关、亮度、色温等）",
        inputFields: [field("targetDid", "设备 ID", "DID"), { ...field("propName", "属性名"), default: "on" }, field("propValue", "属性值", "true / false / 60")],
        outputSchema: "mijia.result.v1"
      },
      runScene: {
        kind: "sink", sideEffect: "write", description: "运行手动场景",
        inputFields: [field("sceneId", "场景 ID 或名称"), field("sceneHomeId", "家庭 ID", "", false)],
        outputSchema: "mijia.result.v1"
      },
      logout: {
        kind: "sink", sideEffect: "write", description: "退出米家登录并清除本机加密会话",
        inputFields: [],
        outputSchema: "mijia.result.v1"
      },
      loginStatus: { kind: "source", description: "查询登录状态", outputSchema: "mijia.login-status.v1", cache: { ttlSeconds: 2 } }
    }
  };
}

export async function setProperty(input, context) {
  const did = text((input && input.targetDid) || (context.vars && context.vars.targetDid));
  let propName = text(input && input.propName) || "on";
  if (!did || did === "auto") throw new Error("请先选择具体设备");
  const rawVal = input ? input.propValue : undefined;
  if (rawVal === undefined || rawVal === "") throw new Error("缺少属性值 propValue");
  const c = await clientOrNull();
  await c.ensureReady();
  let known = null;
  try {
    const topo = await loadTopology(false, "");
    known = topo.devices.find(d => String(d.did) === did) || null;
  } catch (_) {}
  const res = await c.setProperty(did, propName, rawVal, known);
  writeOptimistic(did, res.name || propName, res.value);
  return { ...res, ok: true };
}

export async function runScene(input, context) {
  let sceneId = text(input && input.sceneId);
  if (!sceneId) throw new Error("缺少场景 ID 或名称");
  const home = text(input && input.sceneHomeId);
  const c = await clientOrNull();
  await c.ensureReady();
  // Support matching by exact scene name too (when user types name into detail form)
  const topo = await loadTopology(false, home);
  const matches = topo.scenes.filter(s => text(s.scene_id || s.id) === sceneId || text(s.name) === sceneId);
  if (matches.length) sceneId = text(matches[0].scene_id || matches[0].id);
  const res = await c.runScene(sceneId, home || undefined);
  return { ...res, ok: true };
}

export async function logout() {
  const c = newClient();
  c.clearSession();
  memCache = { at: 0, homes: null, devices: null, scenes: null };
  return { success: true, ok: true, message: "已退出米家登录，会话已从加密存储清除" };
}

export async function loginStatus() {
  return fetchAuth({}, { now: Date.now() });
}


const OPT_KEY_PREFIX = "mijia.opt.v1.";
function readOptimisticMap(did) {
  try {
    const o = kv.getJSON(OPT_KEY_PREFIX + did, null);
    if (!o || typeof o !== "object" || !o.props) return {};
    if (Date.now() - Number(o.at || 0) > 12000) return {};
    return o.props;
  } catch (_) { return {}; }
}
function writeOptimistic(did, propName, value) {
  try {
    const cur = readOptimisticMap(did);
    cur[propName] = value;
    kv.set(OPT_KEY_PREFIX + did, JSON.stringify({ props: cur, at: Date.now() }));
  } catch (_) {}
}
function applyOptimisticToProps(propsRaw, did) {
  const map = readOptimisticMap(did);
  const keys = Object.keys(map);
  if (!keys.length) return propsRaw;
  const out = { did, values: [] };
  const srcVals = (propsRaw && Array.isArray(propsRaw.values)) ? propsRaw.values : [];
  const seen = new Set();
  for (const item of srcVals) {
    const base = String(item.name || "").replace(/-\d+$/, "");
    seen.add(base);
    if (Object.hasOwn(map, base)) {
      out.values.push({ ...item, value: map[base], error: "" });
    } else {
      out.values.push(item);
    }
  }
  return out;
}

function switchState(value) {
  if ([true, "true", 1, "1", "on"].includes(value)) return true;
  if ([false, "false", 0, "0", "off"].includes(value)) return false;
  return null;
}

function enumLabel(key, raw, listItems) {
  const entry = (listItems || []).find(v => Number(v[0]) === Number(raw));
  const en = entry ? String(entry[1]) : String(raw);
  const map = { none: "无", level1: "1档", level2: "2档", level3: "3档", level4: "4档", level5: "5档", auto: "自动", cool: "制冷", dry: "除湿", heat: "制热", fan: "送风", fresh: "新风", warm: "暖风", silent: "静音", sleep: "睡眠", manual: "手动", off: "关闭", low: "低档", medium: "中档", high: "高档", strong: "强劲", favorite: "最爱" };
  const low = en.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const k of Object.keys(map)) {
    if (low === k || low.includes(k)) return map[k];
  }
  return en;
}

function deviceIcon(device) {
  const kind = text(device.model) + " " + text(device.name);
  if (/台灯|lamp/i.test(kind)) return "lamp";
  if (/灯|light|ceiling/i.test(kind)) return "lightbulb";
  if (/插座|plug/i.test(kind)) return "plug";
  if (/空调|aircondition|acpartner/i.test(kind)) return "snowflake";
  if (/音箱|speaker/i.test(kind)) return "speaker";
  if (/风扇|fan/i.test(kind)) return "fan";
  if (/净化|purifier/i.test(kind)) return "wind";
  if (/窗帘|curtain/i.test(kind)) return "blinds";
  if (/温湿|温湿度/i.test(kind)) return "thermometer";
  if (/温度|sensor/i.test(kind)) return "thermometer";
  if (/摄像|camera/i.test(kind)) return "camera";
  if (/扫地|vacuum/i.test(kind)) return "bot";
  return "power";
}

function sceneIcon(name) {
  if (/晚安|睡|night/i.test(name)) return "moon";
  if (/电影|观影|影院|movie/i.test(name)) return "film";
  if (/早|晨|morning/i.test(name)) return "sun";
  if (/离家|离开|away/i.test(name)) return "log-out";
  return "house";
}

function deviceList(sources, t) {
  const roomByDid = new Map();
  const roomById = new Map();
  const didHome = new Map();
  const homesRaw = sources.homes && sources.homes.list ? sources.homes.list : list(sources.homes, "list");
  for (const home of homesRaw || []) {
    for (const room of home.roomlist || []) {
      if (room.id !== undefined) roomById.set(text(room.id), text(room.name));
      for (const did of room.dids || []) {
        roomByDid.set(text(did), text(room.name));
        didHome.set(text(did), text(home.name));
      }
    }
  }
  const seen = new Set(), devices = [];
  for (const item of list(sources.devices, "devices")) {
    if (!item || !text(item.did) || seen.has(text(item.did))) continue;
    const did = text(item.did);
    seen.add(did);
    const online = switchState(item.isOnline ?? item.online);
    const status = online === null ? t("状态未知", "Unknown") : online ? t("在线", "Online") : t("离线", "Offline");
    const rName = (text(item.room_id) && roomById.get(text(item.room_id))) || roomByDid.get(did) || "";
    devices.push({ did, name: text(item.name) || did, room: rName, home: didHome.get(did) || "", home_id: text(item.home_id), online, status, icon: deviceIcon(item), model: text(item.model) });
  }
  return devices;
}

function validPropsForSel(raw, selected) {
  if (!raw) return false;
  const values = Array.isArray(raw) ? raw : raw.values;
  if (!Array.isArray(values)) return false;
  const did = String(raw.did || "");
  return !selected || !did || did === selected.did;
}

function propertyList(raw, t) {
  const names = {
    on: [t("电源", "Power"), "", "power", "amber"],
    power: [t("电源", "Power"), "", "power", "amber"],
    brightness: [t("亮度", "Brightness"), "%", "sun", "amber"],
    "color-temperature": [t("色温", "Color temperature"), " K", "lamp", "lilac"],
    temperature: [t("温度", "Temperature"), "°C", "thermometer", "rose"],
    "target-temperature": [t("目标温度", "Target temp"), "°C", "thermometer", "sky"],
    "target-humidity": [t("目标湿度", "Target humidity"), "%", "droplet", "mint"],
    "relative-humidity": [t("湿度", "Humidity"), "%", "droplet", "sky"],
    mode: [t("模式", "Mode"), "", "sliders-horizontal", "lilac"],
    "fan-level": [t("风速档位", "Fan level"), "", "fan", "mint"]
  };
  const properties = new Map();
  for (const item of list(raw, "values")) {
    if (!item || item.error || item.value == null || !item.name) continue;
    const key = text(item.name).replace(/-\d+$/, "").replace(/_/g, "-");
    if (properties.has(key)) continue;
    const [title, unit, icon, tone] = Object.hasOwn(names, key) ? names[key] : [text(item.desc) || key, "", "activity", "sky"];
    const state = typeof item.value === "boolean" || item.type === "bool" ? switchState(item.value) : null;
    const value = state === null ? (Array.isArray(item.list) ? enumLabel(key, item.value, item.list) : text(item.value) + (unit || text(item.unit))) : state ? t("已开启", "On") : t("已关闭", "Off");
    properties.set(key, { title, value, icon, tone, name: item.name, raw: item.value, range: item.range, unit: unit === "%" ? "%" : unit === " K" ? " K" : unit === "°C" ? "°C" : (unit || ""), list: Array.isArray(item.list) ? item.list : null, writable: item.rw == null || String(item.rw).includes("w"), type: item.type });
  }
  return properties;
}

function isControllableDevice(d) {
  return /light|lamp|plug|switch|aircondition|humidifier|fan|heater|curtain|acpartner|lightbulb/i.test(String(d.model || "") + " " + String(d.name || ""));
}

function toggleDeviceAction(t, canWrite, device) {
  if (!canWrite || !device || device.online === false) return undefined;
  return {
    label: t("开关 ", "Toggle ") + device.name,
    action: "fabric:self/setProperty",
    icon: "power",
    params: { targetDid: device.did, propName: "toggle", propValue: "toggle" }
  };
}

function selectDeviceAction(t, device) {
  return {
    label: t("调节 ", "Adjust ") + device.name,
    icon: "sliders-horizontal",
    action: "set_var:targetDid=" + device.did
  };
}

function toAccessoryTile(t, canWrite, device, selected, selectedOn) {
  const isSelected = Boolean(selected && device.did === selected.did);
  const isLight = device.icon === "lightbulb" || device.icon === "lamp";
  const optMap = readOptimisticMap(device.did);
  const optPower = optMap.on !== undefined ? switchState(optMap.on) : (optMap.power !== undefined ? switchState(optMap.power) : null);
  const tileOn = isSelected && selectedOn !== null ? selectedOn : optPower;

  let tone = "neutral";
  if (device.online !== false) {
    if (isSelected) {
      tone = tileOn === false ? "neutral" : (isLight ? "amber" : "sky");
    } else if (tileOn === true) {
      tone = "amber";
    }
  }

  return {
    title: device.name,
    value: device.online === false ? t("离线", "Offline") : (tileOn !== null ? (tileOn ? t("已开启", "On") : t("已关闭", "Off")) : device.status),
    note: device.room || "",
    icon: device.icon,
    tone,
    state: device.online === false ? "offline" : (tileOn !== null ? (tileOn ? "on" : "off") : undefined),
    action: toggleDeviceAction(t, canWrite, device) || selectDeviceAction(t, device),
    detail: selectDeviceAction(t, device)
  };
}

function buildStatusSub(t, stale, devices, online, homeLabel, pickedSet, showOffline) {
  if (stale) return t("缓存数据", "Cached");
  if (pickedSet.size > 0) {
    const countText = t("已选 ", "Selected ") + devices.length + t(" 台设备", " devices");
    return homeLabel ? homeLabel + "  " + countText : countText;
  }
  const countText = (showOffline || online < devices.length)
    ? online + "/" + devices.length + t(" 台在线", " online")
    : online + t(" 台在线", " online");
  return homeLabel ? homeLabel + "  " + countText : countText;
}

function buildFilterChips({ t, allHomes, activeHome, vars, allDevices, showOffline, pickedSet, toggleDidInVars }) {
  const isOpen = String(vars.showFilter || "") === "true";
  if (allHomes.length <= 1 && !isOpen && pickedSet.size === 0) {
    return [];
  }
  const chips = [];
  if (allHomes.length > 1) {
    chips.push({
      label: t("全部", "All"),
      checked: !activeHome,
      action: { label: t("显示全部家庭", "All homes"), action: "set_vars", params: { homeId: "", targetDid: "auto" } }
    });
    for (const h of allHomes.slice(0, 5)) {
      const shortName = /^\d+$/.test(h.name.replace(/的家$/, "")) ? t("我的家", "My Home") : h.name.replace(/的家庭$|的家$/, "");
      chips.push({
        label: shortName,
        checked: activeHome === h.id,
        action: { label: t("只看家庭：", "Home: ") + h.name, action: "set_vars", params: { homeId: h.id, visibleDids: "", targetDid: "auto" } }
      });
    }
  }
  chips.push({
    label: (isOpen || pickedSet.size > 0 ? "✓ " : "") + t("筛选设备", "Filter devices") + (pickedSet.size > 0 ? "(" + pickedSet.size + ")" : ""),
    checked: isOpen || pickedSet.size > 0,
    action: { label: t("展开或收起筛选", "Toggle filter"), action: "set_var:showFilter=" + (isOpen ? "false" : "true") }
  });
  if (isOpen) {
    if (pickedSet.size > 0) {
      chips.push({
        label: t("重置为全部在线", "Reset to all"),
        checked: false,
        action: { label: t("清空筛选", "Clear filter"), action: "set_var:visibleDids=" }
      });
    }
    for (const d of allDevices) {
      if (!showOffline && d.online === false && !pickedSet.has(d.did)) continue;
      chips.push({
        label: d.name,
        checked: pickedSet.size === 0 || pickedSet.has(d.did),
        action: { label: t("切换显示 ", "Toggle ") + d.name, action: "set_var:visibleDids=" + toggleDidInVars(d.did) }
      });
    }
  }
  return chips.slice(0, isOpen ? 10 : 6);
}

function buildHero({ t, canWrite, selected, properties, propsFresh, on, level, isLightDevice }) {
  if (!selected) {
    return { title: t("暂无设备", "No devices"), icon: "house", value: "--", tone: "neutral" };
  }
  const power = properties.get("on") || properties.get("power");
  const temperatureColor = properties.get("color-temperature");
  const tempProp = properties.get("temperature");
  const modeProp = properties.get("mode");
  const targetTempProp = properties.get("target-temperature");
  const nonLightValue = modeProp ? modeProp.value
    : targetTempProp ? targetTempProp.value
    : (tempProp && !power) ? tempProp.value
    : (propsFresh && power) ? (on ? t("已开启", "On") : t("已关闭", "Off"))
    : selected.status;

  const heroTone = on === false ? "neutral" : (isLightDevice ? "amber" : "sky");
  const heroValue = on === false
    ? t("已关闭", "Off")
    : (isLightDevice && level !== null) ? Math.round(level) + "%" : nonLightValue;

  const noteParts = [];
  if (selected.room) noteParts.push(selected.room);
  if (on !== false && temperatureColor) {
    noteParts.push(temperatureColor.value);
  } else if (on === true && isLightDevice && level === null) {
    noteParts.push(t("已开启", "On"));
  }

  return {
    title: selected.name,
    icon: selected.icon,
    tone: heroTone,
    value: heroValue,
    note: noteParts.join("  "),
    progress: on !== false && isLightDevice && level !== null ? level : undefined,
    state: on === true ? "on" : on === false ? "off" : undefined,
    action: toggleDeviceAction(t, canWrite, selected),
    options: []
  };
}

function buildHeroOptions({ t, selected, properties, writable, on, isLightDevice }) {
  if (!selected || !writable) return [];
  const modeOptions = [];
  for (const key of ["mode", "fan-level"]) {
    const mp = properties.get(key);
    if (!mp) continue;
    if (mp.list && mp.list.length) {
      for (const v of mp.list.slice(0, 6)) {
        const label = enumLabel(key, v[0], mp.list);
        modeOptions.push({
          label: String(label),
          checked: Number(mp.raw) === Number(v[0]),
          action: { label: mp.title + " " + label, action: "fabric:self/setProperty", params: { targetDid: selected.did, propName: mp.name, propValue: String(v[0]) } }
        });
      }
    } else if (mp.range) {
      const stepL = Number(mp.range[2] || 1);
      const lo = Number(mp.range[0]), hi = Math.min(Number(mp.range[1]), lo + 8 * stepL);
      for (let lv = lo; lv <= hi; lv += stepL) {
        const label = key === "fan-level" ? t("档位 ", "Level ") + lv : lv;
        modeOptions.push({
          label: String(label),
          checked: Number(mp.raw) === lv,
          action: { label: mp.title + " " + label, action: "fabric:self/setProperty", params: { targetDid: selected.did, propName: mp.name, propValue: String(lv) } }
        });
      }
    }
  }
  if (modeOptions.length) return modeOptions;

  const brightness = properties.get("brightness");
  const lightOptions = [];
  if (isLightDevice && brightness && brightness.range && on !== false) {
    const rawB = Number(brightness.raw);
    for (const preset of [25, 50, 75, 100]) {
      if (preset < Number(brightness.range[0]) || preset > Number(brightness.range[1])) continue;
      lightOptions.push({
        label: preset + "%",
        checked: Math.abs(rawB - preset) <= 3,
        action: { label: t("亮度设为 ", "Brightness ") + preset + "%", action: "fabric:self/setProperty", params: { targetDid: selected.did, propName: brightness.name, propValue: String(preset) } }
      });
    }
  }
  return lightOptions;
}

function buildRanges({ t, selected, properties, writable, on, isLightDevice }) {
  if (!selected || !writable || on === false) return [];
  const brightness = properties.get("brightness");
  const temperatureColor = properties.get("color-temperature");
  const targetTemp = properties.get("target-temperature");
  const targetHumid = properties.get("target-humidity");
  const candidates = [
    [isLightDevice ? brightness : null, "sun"],
    [temperatureColor, "sun"],
    [targetTemp, "thermometer"],
    [targetHumid, "droplet"]
  ];
  const ranges = [];
  for (const [property, icon] of candidates) {
    if (!property || !property.writable) continue;
    const bounds = property.range || (property === brightness ? [1, 100, 1] : null);
    if (!bounds || !Number.isFinite(Number(property.raw))) continue;
    const minB = Number(bounds[0]), maxB = Number(bounds[1]), step = Number(bounds[2] || 1);
    if (!(maxB > minB && step > 0)) continue;
    ranges.push({
      label: property.title,
      icon,
      min: minB,
      max: maxB,
      step,
      value: Math.min(maxB, Math.max(minB, Number(property.raw))),
      unit: property.unit || (property === brightness ? "%" : ""),
      param: "propValue",
      action: { label: t("应用 ", "Apply ") + property.title, action: "fabric:self/setProperty", params: { targetDid: selected.did, propName: property.name } }
    });
  }
  return ranges;
}

function buildDevicesView({ t, canWrite, devices, selected, on, baseHero, scenes }) {
  const roomOrder = [];
  const roomMap = new Map();
  for (const d of devices) {
    const r = d.room || d.home || t("未分房间", "Other");
    if (!roomMap.has(r)) { roomMap.set(r, []); roomOrder.push(r); }
    roomMap.get(r).push(d);
  }
  const groups = roomOrder.map(r => ({
    title: r,
    items: roomMap.get(r).map(d => toAccessoryTile(t, canWrite, d, selected, on))
  })).filter(g => g.items.length > 0);

  const items = groups.length ? [] : devices.slice(0, 6).map(d => toAccessoryTile(t, canWrite, d, selected, on));
  const shortcuts = scenes.slice(0, 4).map((s, i) => ({ ...s, tone: i % 2 ? "green" : "blue" }));

  return {
    hero: baseHero,
    items,
    groups,
    shortcuts,
    ranges: []
  };
}

function buildScenesView({ t, scenes }) {
  return {
    hero: {
      title: t("手动场景", "Manual scenes"),
      value: String(scenes.length),
      note: scenes.length ? t("轻点执行", "Tap to run") : t("暂无场景", "No scenes"),
      icon: "play",
      tone: "lilac"
    },
    items: scenes,
    groups: [],
    shortcuts: [],
    ranges: []
  };
}

function buildControlsView({ t, canWrite, devices, selected, properties, writable, on, isLightDevice, baseHero }) {
  const hero = {
    ...baseHero,
    options: buildHeroOptions({ t, selected, properties, writable, on, isLightDevice })
  };
  const ranges = buildRanges({ t, selected, properties, writable, on, isLightDevice });
  const items = [];
  for (const sKey of ["temperature", "relative-humidity"]) {
    const sp = properties.get(sKey);
    if (sp && selected) {
      items.push({
        title: sp.title,
        value: sp.value,
        note: selected.room || "",
        icon: sp.icon,
        tone: sKey === "temperature" ? "rose" : "sky",
        action: selectDeviceAction(t, selected)
      });
    }
  }
  const others = devices.filter(d => !selected || d.did !== selected.did).slice(0, 6);
  for (const d of others) {
    items.push({
      title: d.name,
      value: d.status,
      note: d.room || "",
      icon: d.icon,
      tone: "neutral",
      state: d.online === false ? "offline" : undefined,
      action: selectDeviceAction(t, d),
      detail: toggleDeviceAction(t, canWrite, d)
    });
  }
  return {
    hero,
    items,
    groups: [],
    shortcuts: [],
    ranges
  };
}

function buildNativeMenu({ t, canWrite, devices, allDevices, selected, on, scenes, vars, showOffline, pickedSet, toggleDidInVars, refresh }) {
  const menu = [];
  menu.push({ label: t("打开 HomeKit 配件面板", "Open HomeKit accessory panel"), action: "panel", icon: "layout-grid" });
  if (selected) {
    const pAction = toggleDeviceAction(t, canWrite, selected);
    if (pAction) {
      menu.push({
        label: (on ? t("关闭 ", "Turn off ") : t("打开 ", "Turn on ")) + selected.name,
        action: "fabric:self/setProperty",
        params: { targetDid: selected.did, propName: "toggle", propValue: "toggle" }
      });
    }
  }
  if (devices.length) {
    const byRoom = new Map();
    for (const d of devices) {
      const key = d.room || d.home || t("其他", "Other");
      if (!byRoom.has(key)) byRoom.set(key, []);
      byRoom.get(key).push(d);
    }
    const roomMenus = [];
    for (const [room, listD] of byRoom.entries()) {
      const devMenus = listD.map(d => {
        const subItems = [];
        if (canWrite && d.online !== false) {
          subItems.push({ label: t("开关切换", "Toggle Power"), action: "fabric:self/setProperty", params: { targetDid: d.did, propName: "toggle", propValue: "toggle" } });
          for (const p of [25, 50, 75, 100]) {
            subItems.push({ label: t("亮度 ", "Brightness ") + p + "%", action: "fabric:self/setProperty", params: { targetDid: d.did, propName: "brightness", propValue: String(p) } });
          }
        }
        subItems.push({ label: t("设为当前调节设备", "Set as active"), action: "set_var:targetDid=" + d.did, checked: Boolean(selected && selected.did === d.did) });
        subItems.push({ label: t("打开独立调节窗口", "Open detail window"), action: "detail" });
        return {
          label: d.name + (d.online === false ? t("（离线）", " (Offline)") : ""),
          items: subItems
        };
      });
      roomMenus.push({ label: room + "（" + listD.length + "）", items: devMenus });
    }
    menu.push({ label: t("房间与设备", "Rooms & devices"), items: roomMenus });
  }
  if (allDevices.length) {
    const filterSubmenu = allDevices.map(d => ({
      label: (d.online === false ? "[离线] " : "") + (d.room ? d.room + " " : "") + d.name,
      action: "set_var:visibleDids=" + toggleDidInVars(d.did),
      checked: pickedSet.size > 0 && pickedSet.has(d.did)
    }));
    menu.push({ label: t("只显示选中的设备", "Only show selected devices"), items: filterSubmenu });
  }
  if (scenes.length && canWrite) {
    menu.push({
      label: t("执行场景", "Run scene"),
      items: scenes.slice(0, 20).map(s => s.action)
    });
  }
  menu.push({ separator: true });
  menu.push({ label: (showOffline ? "✓ " : "") + t("显示离线设备", "Show offline devices"), action: "set_var:showOffline=" + (showOffline ? "false" : "true") });
  menu.push({ label: (String(vars.showFilter || "") === "true" ? "✓ " : "") + t("在卡片上显示设备筛选胶囊", "Show filter chips on card"), action: "set_var:showFilter=" + (String(vars.showFilter || "") === "true" ? "false" : "true") });
  if (pickedSet.size > 0) {
    menu.push({ label: t("清空已选设备过滤", "Clear device filter"), action: "set_var:visibleDids=" });
  }
  menu.push({ label: t("打开米家控制窗口", "Open control window"), action: "detail" });
  menu.push(refresh);
  menu.push({ label: t("退出米家登录", "Sign out of Mi Home"), action: "fabric:self/logout" });
  return menu;
}

export function render(context) {
  const t = translateOf(context);
  const sources = context.sources || {};
  const vars = context.vars || {};
  const features = context.features || {};
  const title = t("米家智控", "Mijia Home");
  const offline = Boolean(context.settings && context.settings.offline);
  const stale = offline || Object.values(context.sourceInfo || {}).some(info => info && info.stale);
  const auth = sources.auth || {};
  const authError = text(auth.error) && !auth.authenticated ? text(auth.error) : "";
  const layout = { title: "show", stats: "hide", legend: "hide" };
  const refresh = { label: t("刷新", "Refresh"), action: "refresh", icon: "refresh-cw" };

  if (!auth.authenticated) {
    const qrUrl = text(auth.qrLoginUrl);
    const sub = offline ? t("离线模式", "Offline") :
      authError ? authError :
      (auth.pollStatus === "error" && auth.message) ? text(auth.message) :
      auth.expiresInSec ? t("米家 App 扫码  剩余 ", "Scan with Mi Home  ") + auth.expiresInSec + "s" : t("请用米家 App 扫码登录", "Scan with Mi Home App");
    return {
      title, icon: "house", layout,
      big: qrUrl ? t("扫码登录", "Scan to sign in") : t("准备登录", "Preparing"),
      sub,
      qr: qrUrl && features.nativeQR ? { value: qrUrl, label: sub === t("请用米家 App 扫码登录", "Scan with Mi Home App") ? t("用米家 App 扫一扫", "Scan with Mi Home App") : sub, sub } : undefined,
      actions: qrUrl ? [{ label: t("刷新二维码", "Refresh QR"), action: "refresh", icon: "refresh-cw" }] : [{ label: t("生成二维码", "Generate QR"), action: "refresh", icon: "qr-code" }],
      menu: [refresh],
      chart: qrUrl ? null : { type: "kv", kv: [{ label: t("登录方式", "Sign-in"), value: t("米家 App 扫码（无密码）", "Mi Home QR scan") }] },
      menubar: { title: t("未登录", "Sign in"), tooltip: sub, icon: "house" }
    };
  }

  const homesList = list(sources.homes && sources.homes.list ? sources.homes.list : sources.homes, "list");
  const allHomes = [];
  const homeNameById = new Map();
  const seenHome = new Set();
  for (const h of homesList) {
    const hid = text(h && h.id);
    if (!hid || seenHome.has(hid)) continue;
    seenHome.add(hid);
    const hName = text(h.name) || hid;
    allHomes.push({ id: hid, name: hName });
    homeNameById.set(hid, hName);
  }

  const activeHome = text(vars.homeId);
  const allDevices = deviceList(sources, t);
  const showOffline = String(vars.showOffline || "false") === "true";
  const pickedRaw = text(vars.visibleDids);
  const pickedSet = new Set(pickedRaw ? pickedRaw.split(",").map(s => s.trim()).filter(Boolean) : []);
  const toggleDidInVars = did => {
    const cur = new Set(pickedRaw ? pickedRaw.split(",").map(s => s.trim()).filter(Boolean) : []);
    if (cur.has(did)) cur.delete(did); else cur.add(did);
    const ordered = [];
    for (const d of allDevices) {
      if (cur.has(d.did)) ordered.push(d.did);
    }
    return ordered.join(",");
  };

  const devices = allDevices.filter(d => {
    if (activeHome && String(d.home_id) !== activeHome) return false;
    if (!showOffline && d.online === false) return false;
    if (pickedSet.size > 0 && !pickedSet.has(d.did)) return false;
    return true;
  });

  const online = devices.filter(d => d.online).length;
  const homeObj = activeHome ? allHomes.find(h => h.id === activeHome) : null;
  const homeLabel = homeObj ? homeObj.name : (allHomes.length > 1 ? t("全部家庭", "All homes") : "");
  const sub = buildStatusSub(t, stale, devices, online, homeLabel, pickedSet, showOffline);
  const canWrite = Boolean(features.triggerActions && !stale && auth.authenticated);

  const requested = text(vars.targetDid);
  const reported = text(sources.props && sources.props.did);
  const explicit = requested && requested !== "auto";
  const selected = devices.find(d => d.did === (explicit ? requested : reported))
    || devices.find(d => d.online && isControllableDevice(d))
    || devices.find(d => d.online)
    || devices[0]
    || allDevices.find(d => d.did === explicit);

  const basePropsRaw = validPropsForSel(sources.props, selected) ? sources.props : { did: selected ? selected.did : "", values: [] };
  const propsWithOpt = selected ? applyOptimisticToProps(basePropsRaw, selected.did) : basePropsRaw;
  const properties = propertyList(propsWithOpt, t);
  const propsFresh = Boolean(selected && properties.size > 0);
  const power = properties.get("on") || properties.get("power");
  const on = propsFresh && power ? switchState(power.raw) : null;
  const brightness = properties.get("brightness");
  const level = propsFresh && brightness && Number.isFinite(Number(brightness.raw)) ? Number(brightness.raw) : null;
  const isLightDevice = Boolean(selected && (selected.icon === "lightbulb" || selected.icon === "lamp"));
  const writable = Boolean(canWrite && selected && selected.online === true);

  const allSceneItems = list(sources.scenes, "scenes").filter(s => s && text(s.scene_id || s.id));
  const scenes = allSceneItems
    .filter(s => !activeHome || !s.home_id || String(s.home_id) === activeHome)
    .map(scene => {
      const name = text(scene.name || scene.scene_name || scene.scene_id);
      const hid = text(scene.home_id);
      const sceneHome = !activeHome && allHomes.length > 1 && hid ? (homeNameById.get(hid) || "") : "";
      return {
        title: name,
        value: sceneHome,
        tone: "neutral",
        icon: sceneIcon(name),
        action: canWrite ? {
          label: t("执行 ", "Run ") + name,
          action: "fabric:self/runScene",
          params: { sceneId: text(scene.scene_id || scene.id), sceneHomeId: hid }
        } : undefined
      };
    });

  const view = Number(context.view && context.view.view) || 0;
  const baseHero = buildHero({ t, canWrite, selected, properties, propsFresh, on, level, isLightDevice });
  const viewBoard = view === 1
    ? buildScenesView({ t, scenes })
    : view === 2
      ? buildControlsView({ t, canWrite, devices, selected, properties, writable, on, isLightDevice, baseHero })
      : buildDevicesView({ t, canWrite, devices, selected, on, baseHero, scenes });

  const filters = buildFilterChips({ t, allHomes, activeHome, vars, allDevices, showOffline, pickedSet, toggleDidInVars });
  const detailActions = [
    { label: t("独立窗口调节", "Open detail window"), action: "detail", icon: "maximize-2" },
    refresh
  ];
  const menu = buildNativeMenu({ t, canWrite, devices, allDevices, selected, on, scenes, vars, showOffline, pickedSet, toggleDidInVars, refresh });

  const fallback = viewBoard.items.length ? viewBoard.items : (viewBoard.groups.flatMap(g => g.items).length ? viewBoard.groups.flatMap(g => g.items) : scenes);
  const kvItems = fallback.map(item => ({ label: item.title, value: item.value || "", sub: item.note || "" }));

  return {
    title,
    icon: "house",
    layout,
    menu,
    big: viewBoard.hero.value,
    sub,
    actions: view === 2 ? detailActions : (writable && power ? [
      { label: on ? t("关闭当前设备", "Turn off") : t("打开当前设备", "Turn on"), action: "fabric:self/setProperty", icon: "power", params: { targetDid: selected.did, propName: "toggle", propValue: "toggle" } },
      { label: t("独立窗口调节", "Controls"), action: "detail", icon: "sliders-horizontal" }
    ] : [refresh]),
    tiles: features.tileBoard ? {
      hero: viewBoard.hero,
      items: viewBoard.items,
      groups: viewBoard.groups,
      shortcuts: viewBoard.shortcuts,
      ranges: viewBoard.ranges,
      filters,
      controls: detailActions
    } : undefined,
    chart: kvItems.length ? { type: "kv", kv: kvItems } : null,
    menubar: {
      title: online + "/" + devices.length,
      tooltip: title + "  " + sub,
      mono: true,
      click: "menu",
      icon: "house",
      refreshSec: 30
    }
  };
}
