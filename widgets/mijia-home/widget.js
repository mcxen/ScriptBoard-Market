// 米家智控 (Mijia Home) — ScriptBoard JS 卡片组件
// 连接基于开源库 mijiaAPI（Do1e/mijia-api）的本地/局域网 HTTP 桥接服务
// （随附 bridge.py，亦兼容社区项目 http-mijia-api 的主要只读接口与属性设置接口）。
// 本组件与小米公司无隶属关系。
//
// 安全设计：
// 1. meta().sources 只包含只读 GET（认证状态、设备列表、场景列表、选中设备属性）。
//    定时刷新、切换网络、重启恢复都只会读状态，绝不重放开关机或场景指令。
// 2. API 密钥通过 X-Mijia-Secret 请求头传递（由 bridge.py 识别），不放进 URL，避免写入本地缓存元数据。
// 3. 所有写控制都放在 data() 的 sink 操作中：设置属性、执行动作、运行场景、小爱音箱指令、扫码登录。
//    只能在「数据详情」页手动点击运行，或通过 ScriptBoard 数据网关显式调用；永不缓存、永不自动重放。

let locale = "zh";
function setLocale(lang) {
  const tag = String(lang || "zh").toLowerCase().split(/[-_]/)[0];
  locale = tag === "zh" || tag === "ja" || tag === "ru" ? tag : "en";
}
const t = (zh, en, ja, ru) =>
  locale === "zh" ? zh : locale === "ja" ? (ja || en) : locale === "ru" ? (ru || en) : en;

const COMP_ID = "mijia-home";
const DEFAULT_BASE = "http://127.0.0.1:8080";

function cleanBase(v) {
  const raw = String(v || "").trim().replace(/\/+$/, "");
  return raw || DEFAULT_BASE;
}

function varsFrom(ctxOrVars) {
  const v = (ctxOrVars && ctxOrVars.vars) || ctxOrVars || {};
  return {
    baseUrl: cleanBase(v.baseUrl || v.bridgeUrl || DEFAULT_BASE),
    secret: String(v.apiSecret || v.secret || "").trim(),
    targetDid: String(v.targetDid || "").trim(),
    propName: String(v.propName || "on").trim() || "on",
    propValue: v.propValue === undefined || v.propValue === null ? "" : String(v.propValue).trim(),
    actionName: String(v.actionName || "toggle").trim() || "toggle",
    actionParams: v.actionParams === undefined || v.actionParams === null ? "" : String(v.actionParams).trim(),
    sceneId: String(v.sceneId || "").trim(),
    sceneHomeId: String(v.sceneHomeId || "").trim(),
    speakerText: String(v.speakerText || "").trim(),
    speakerName: String(v.speakerName || "").trim(),
  };
}

function withSecretQuery(url, vars) {
  if (!vars.secret) return url;
  return url + (url.indexOf("?") >= 0 ? "&" : "?") + "secret=" + encodeURIComponent(vars.secret);
}

function isObj(x) {
  return x !== null && typeof x === "object" && !Array.isArray(x);
}

function errText(v, fallback) {
  if (!v) return fallback || "";
  if (typeof v === "string") return v;
  if (typeof v.error === "string" && v.error) return v.error;
  if (isObj(v.error) && v.error.message) return String(v.error.message);
  if (typeof v.message === "string" && v.success === false) return v.message;
  if (v.detail !== undefined && v.detail !== null) {
    const d = v.detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d) && d[0] && d[0].msg) return String(d[0].msg);
    if (isObj(d)) {
      if (typeof d.msg === "string") return d.msg;
      if (typeof d.error === "string") return d.error;
      if (isObj(d.detail) && d.detail.error) return String(d.detail.error);
      if (typeof d.detail === "string") return d.detail;
    }
  }
  return fallback || "";
}

function isOffline(ctx) {
  return Boolean(ctx && ctx.settings && ctx.settings.offline);
}

function checkData(src, offlineFlag) {
  if (src && src.error) {
    const msg = String(src.error);
    if (/401|403|API Secret/i.test(msg)) {
      return t(
        "API 密钥不正确，请在参数里填写与 MIJIA_API_SECRET 一致的密钥",
        "Invalid API Secret. Set the matching MIJIA_API_SECRET in parameters.",
        "API Secret が正しくありません",
        "Неверный API Secret"
      );
    }
    if (offlineFlag && /offline|离线/i.test(msg)) return t("离线模式已开启", "Offline mode is enabled");
    if (/timeout|deadline|timed out/i.test(msg)) {
      return t("桥接服务响应超时，请检查服务负载或网络", "Bridge timed out. Check service load or network.");
    }
    return msg;
  }
  if (offlineFlag) return t("离线模式已开启", "Offline mode is enabled");
  return "";
}

function normalizeAuth(raw) {
  if (!isObj(raw) || raw.error) return null;
  if (raw.authenticated !== undefined) {
    return { authenticated: Boolean(raw.authenticated), message: String(raw.message || "") };
  }
  return null;
}

function asList(raw, keys) {
  if (Array.isArray(raw)) return raw;
  if (isObj(raw)) {
    for (const k of keys) {
      if (Array.isArray(raw[k])) return raw[k];
    }
    const vals = Object.values(raw);
    if (vals.length && vals.every(v => isObj(v) && (v.did || v.scene_id))) return vals;
  }
  return [];
}

function roomMap(homes) {
  const map = {};
  for (const h of asList(homes, ["homes", "homelist", "list"])) {
    const hid = String(h.id || h.home_id || "");
    const hname = String(h.name || h.home_name || "");
    for (const r of h.roomlist || h.rooms || []) {
      const rn = String(r.name || r.room_name || "");
      for (const did of r.dids || r.devices || []) {
        map[String(did)] = { home: hname, room: rn, homeId: hid };
      }
    }
  }
  return map;
}

function classifyDevice(name, model, typeStr) {
  const s = (String(name || "") + " " + String(model || "") + " " + String(typeStr || "")).toLowerCase();
  if (/light|lamp|灯|台灯|吸顶灯/.test(s)) return "light";
  if (/plug|插座|插排|插线板/.test(s)) return "plug";
  if (/curtain|窗帘/.test(s)) return "curtain";
  if (/aircon|aircondition|空调|acpartner/.test(s)) return "ac";
  if (/fan|风扇|循环扇/.test(s)) return "fan";
  if (/purifier|净化器|humidifier|加湿器/.test(s)) return "air";
  if (/speaker|wifispeaker|小爱|音箱/.test(s)) return "speaker";
  if (/vacuum|扫地|robot/.test(s)) return "vacuum";
  if (/sensor|温湿度|温度计|湿度计|gateway|网关/.test(s)) return "sensor";
  return "device";
}

function normalizeDevices(rawDevices, rawHomes) {
  const rmap = roomMap(rawHomes);
  const seen = {};
  const out = [];
  for (const d of asList(rawDevices, ["devices", "list", "data"])) {
    if (!isObj(d)) continue;
    const did = String(d.did || d.id || "").trim();
    if (!did || seen[did]) continue;
    seen[did] = true;
    const loc = rmap[did] || { home: "", room: "", homeId: String(d.home_id || "") };
    const onlineRaw = d.isOnline !== undefined ? d.isOnline : (d.online !== undefined ? d.online : true);
    const online = !(onlineRaw === false || onlineRaw === 0 || onlineRaw === "0" || onlineRaw === "false");
    const model = String(d.model || "");
    const name = String(d.name || did);
    out.push({
      did,
      name,
      model,
      online,
      home: loc.home || "",
      room: loc.room || "",
      homeId: loc.homeId || String(d.home_id || ""),
      specType: String(d.spec_type || d.specType || ""),
      kind: classifyDevice(name, model, d.type),
    });
  }
  return out;
}

function normalizeScenes(raw) {
  const seen = {};
  const out = [];
  for (const s of asList(raw, ["scenes", "manual_scene_info_list", "list"])) {
    if (!isObj(s)) continue;
    const id = String(s.scene_id || s.id || "").trim();
    if (!id || seen[id]) continue;
    seen[id] = true;
    out.push({
      id,
      name: String(s.name || s.scene_name || id),
      homeId: String(s.home_id || s.homeId || ""),
    });
  }
  return out;
}

// Handles bridge.py batch list [{name,value,type,unit,desc}] and http-mijia-api
// outputs (including duplicated hyphen/underscore alias entries from mijiaDevice.prop_list).
function parseProps(raw) {
  const items = [];
  if (Array.isArray(raw)) {
    for (const it of raw) {
      if (!isObj(it)) continue;
      if (it.name) {
        items.push({
          name: String(it.name),
          value: it.value !== undefined ? it.value : null,
          type: String(it.type || ""),
          unit: String(it.unit && it.unit !== "undefined" ? it.unit : ""),
          desc: String(it.desc || it.description || ""),
          error: it.error ? String(it.error) : "",
        });
      }
    }
  } else if (isObj(raw)) {
    if (Array.isArray(raw.values)) return parseProps(raw.values);
    if (Array.isArray(raw.properties)) return parseProps(raw.properties);
    for (const k of Object.keys(raw)) {
      if (["error", "detail", "success", "did", "message", "code"].includes(k)) continue;
      items.push({ name: k, value: raw[k], type: "", unit: "", desc: "", error: "" });
    }
  }
  const seen = {};
  const out = [];
  for (const it of items) {
    const canon = it.name.replace(/_/g, "-").toLowerCase();
    if (!(canon in seen)) {
      seen[canon] = out.length;
      out.push(it);
    } else if ((out[seen[canon]].value === null || out[seen[canon]].value === undefined) && it.value !== null && it.value !== undefined) {
      out[seen[canon]] = it;
    }
  }
  return out;
}

function findProp(props, names) {
  const want = names.map(s => s.toLowerCase());
  for (const n of want) {
    for (const p of props) {
      if (p.name.toLowerCase() === n) return p;
    }
  }
  for (const n of want) {
    for (const p of props) {
      const pn = p.name.toLowerCase();
      if (pn.endsWith("-" + n) || pn.endsWith("_" + n)) return p;
    }
  }
  return null;
}

function toBool(v) {
  if (v === true || v === 1 || v === "1" || String(v).toLowerCase() === "true") return true;
  if (v === false || v === 0 || v === "0" || String(v).toLowerCase() === "false") return false;
  return null;
}

function targetDevice(devices, targetVar) {
  const q = String(targetVar || "").trim();
  if (q) {
    const byDid = devices.find(d => d.did === q);
    if (byDid) return byDid;
    const byName = devices.find(d => d.name === q);
    if (byName) return byName;
  }
  return devices.find(d => d.online && d.kind === "light") ||
    devices.find(d => d.online && (d.kind === "plug" || d.kind === "ac")) ||
    devices.find(d => d.online) || devices[0] || null;
}

function parseValue(str) {
  const s = String(str).trim();
  if (/^(true|yes)$/i.test(s)) return true;
  if (/^(false|no)$/i.test(s)) return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/^[\[{]/.test(s)) {
    try { return JSON.parse(s); } catch (_) {}
  }
  return s;
}

async function apiFetch(vars, path, opts) {
  const options = opts || {};
  const headers = Object.assign({ Accept: "application/json" }, options.headers || {});
  if (vars.secret) headers["X-Mijia-Secret"] = vars.secret;
  if (options.body !== undefined && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  const req = { method: options.method || "GET", headers };
  if (options.body !== undefined) req.body = options.body;
  const resp = await fetch(vars.baseUrl + path, req);
  const text = await resp.text();
  let raw = null;
  try { raw = JSON.parse(text); } catch (_) { raw = { raw: text }; }
  if (!resp.ok) {
    const msg = errText(raw, String(text || "").slice(0, 200));
    throw new Error("HTTP " + resp.status + (msg ? " " + msg : ""));
  }
  if (isObj(raw) && raw.success === false) {
    throw new Error(errText(raw, t("设备拒绝了该指令", "Device rejected the command")));
  }
  return raw;
}

function ensureWriteInput(input, ctx, keys) {
  const v = varsFrom(ctx);
  const merged = Object.assign({}, v);
  if (isObj(input)) {
    for (const k of Object.keys(input)) {
      if (input[k] !== undefined && input[k] !== null && input[k] !== "") merged[k] = input[k];
    }
  }
  const labels = { propValue: "value / propValue", actionName: "actionName" };
  for (const k of keys) {
    if (merged[k] === undefined || merged[k] === null || merged[k] === "") {
      throw new Error(t("缺少参数 ", "Missing parameter ") + (labels[k] || k) + t("（请在右侧「输入参数」里填写）", " (fill in Input Parameters)"));
    }
  }
  return merged;
}

// ---- Data Fabric operations (manual / gateway writes; never auto-polled) ----

export function data() {
  return {
    id: COMP_ID,
    version: "2.0.0",
    mode: "hybrid",
    description: "米家生态控制（基于 mijiaAPI HTTP 桥接；写入操作需手动触发，不会被卡片刷新自动执行）",
    permissions: ["http://*", "https://*"],
    operations: {
      setProperty: {
        kind: "sink",
        inputFields: [
          { key: "targetDid", label: "设备 DID（留空自动选）", type: "string" },
          { key: "propName", label: "属性名", type: "string", default: "on", required: true },
          { key: "propValue", label: "属性值", type: "string", placeholder: "true / false / 60", required: true }
        ],
        description: "设置设备属性：propName=on value=true/false；或 propName=brightness value=60",
        outputSchema: "mijia.result.v1",
        sideEffect: "write",
        readOnly: false,
        timeoutSeconds: 25,
      },
      runAction: {
        kind: "sink",
        inputFields: [
          { key: "targetDid", label: "设备 DID（留空自动选）", type: "string" },
          { key: "actionName", label: "动作名", type: "string", default: "toggle", required: true },
          { key: "actionParams", label: "参数 JSON（可选）", type: "string", placeholder: '["打开灯",1]' }
        ],
        description: "执行设备动作：actionName=toggle/start/stop；数组参数填 actionParams（如 [text,1]）",
        outputSchema: "mijia.result.v1",
        sideEffect: "write",
        readOnly: false,
        timeoutSeconds: 25,
      },
      runScene: {
        kind: "sink",
        inputFields: [
          { key: "sceneId", label: "场景 ID 或名称", type: "string", required: true, placeholder: "回家模式 或 9001" },
          { key: "sceneHomeId", label: "家庭 ID（可选）", type: "string" }
        ],
        description: "执行米家手动场景：在 sceneId 填场景 ID 或名称",
        outputSchema: "mijia.result.v1",
        sideEffect: "write",
        readOnly: false,
        timeoutSeconds: 25,
      },
      speakerCommand: {
        kind: "sink",
        inputFields: [
          { key: "speakerText", label: "小爱指令", type: "string", required: true, placeholder: "例如：打开客厅灯" },
          { key: "speakerName", label: "音箱名称（可选）", type: "string" }
        ],
        description: "让小爱音箱执行自然语言：在 speakerText 填如「打开客厅灯」",
        outputSchema: "mijia.result.v1",
        sideEffect: "write",
        readOnly: false,
        timeoutSeconds: 30,
      },
      qrLogin: {
        kind: "sink",
        description: "发起米家扫码登录：运行后返回二维码链接（也可直接用下方控制台链接打开二维码）",
        outputSchema: "mijia.login.v1",
        sideEffect: "write",
        readOnly: false,
        timeoutSeconds: 30,
      },
      loginStatus: {
        kind: "source",
        description: "查询当前扫码登录进度（只读）",
        outputSchema: "mijia.login-status.v1",
        cache: { ttlSeconds: 1 },
      },
    },
  };
}

async function putProperty(vars, did, propName, value) {
  const p = "/api/v1/devices/" + encodeURIComponent(did) + "/properties/" + encodeURIComponent(propName);
  const qVal = typeof value === "boolean" ? (value ? "true" : "false") : String(value);
  try {
    // http-mijia-api FastAPI signature treats value as a query parameter.
    const r = await apiFetch(vars, withSecretQuery(p + "?value=" + encodeURIComponent(qVal), vars), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
    });
    return { channel: "query", result: r };
  } catch (err) {
    const msg = String((err && err.message) || err);
    if (!/422|405|400/.test(msg)) throw err;
    // bridge.py also accepts clean JSON body {"value": ...}
    const r = await apiFetch(vars, withSecretQuery(p, vars), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: value }),
    });
    return { channel: "json-body", result: r };
  }
}

export async function setProperty(input, ctx) {
  const v = ensureWriteInput(input, ctx, ["propValue"]);
  let did = String(v.targetDid || "").trim();
  const propsInput = String(v.propName || "on").trim();
  const propLower = propsInput.toLowerCase();
  let value = parseValue(v.propValue);

  if (did && !/^\d+$/.test(did) || /^[A-Za-z0-9_-]{6,}$/.test(did)) {
    const devList = await apiFetch(v, withSecretQuery("/api/v1/devices/", v));
    const norm = normalizeDevices(devList, []);
    const found = norm.find(d => d.name === did) || norm.find(d => d.name.toLowerCase() === did.toLowerCase());
    if (found) did = found.did;
  }
  if (!did) {
    const list = normalizeDevices(await apiFetch(v, withSecretQuery("/api/v1/devices/", v)), []);
    const dev = targetDevice(list, "");
    if (!dev) throw new Error(t("未找到可用设备，请填写 targetDid", "No target device found. Fill targetDid."));
    did = dev.did;
  }
  if (propLower === "toggle" || String(v.propValue).trim().toLowerCase() === "toggle") {
    const curRaw = await apiFetch(v, withSecretQuery("/api/v1/devices/" + encodeURIComponent(did) + "/properties/on", v)).catch(() => null);
    const cur = toBool(isObj(curRaw) && "value" in curRaw ? curRaw.value : curRaw);
    value = cur === null ? true : !cur;
    const out = await putProperty(v, did, "on", value);
    return { ok: true, action: "setProperty", did, propName: "on", value, channel: out.channel, data: out.result };
  }
  try {
    const out = await putProperty(v, did, propsInput, value);
    return { ok: true, action: "setProperty", did, propName: propsInput, value, channel: out.channel, data: out.result };
  } catch (err) {
    const msg = String((err && err.message) || err);
    const alt = propLower === "power" ? "on" : (propLower === "on" ? "power" : "");
    if (alt && /不支持的属性|可用属性|Unknown property/i.test(msg)) {
      try {
        const out = await putProperty(v, did, alt, value);
        return { ok: true, action: "setProperty", did, propName: alt, value, channel: out.channel, data: out.result };
      } catch (err2) {
        throw new Error("HTTP 400 不支持的属性 " + propsInput + "（" + msg + "）");
      }
    }
    throw err;
  }
}

export async function runAction(input, ctx) {
  const v = ensureWriteInput(input, ctx, ["actionName"]);
  let did = String(v.targetDid || "").trim();
  if (!did) {
    const list = normalizeDevices(await apiFetch(v, withSecretQuery("/api/v1/devices/", v)), []);
    const dev = targetDevice(list, "");
    if (!dev) throw new Error(t("未找到可用设备，请填写 targetDid", "No target device found. Fill targetDid."));
    did = dev.did;
  }
  const actionName = String(v.actionName).trim();
  const params = v.actionParams ? parseValue(v.actionParams) : null;
  const p = "/api/v1/devices/" + encodeURIComponent(did) + "/actions/" + encodeURIComponent(actionName);
  // bridge.py accepts {"params": [...]} or raw array JSON body; http-mijia-api accepts query params.
  const body = params !== null ? JSON.stringify(Array.isArray(params) ? params : { params }) : "{}";
  const q = params !== null && !Array.isArray(params) && isObj(params)
    ? "?" + Object.keys(params).map(k => encodeURIComponent(k) + "=" + encodeURIComponent(String(params[k]))).join("&")
    : "";
  const r = await apiFetch(v, withSecretQuery(p + q, v), { method: "POST", body });
  return { ok: true, action: "runAction", did, actionName, params, data: r };
}

export async function runScene(input, ctx) {
  const v = varsFrom(ctx);
  const merged = Object.assign({}, v, isObj(input) ? input : {});
  let sceneId = String(merged.sceneId || "").trim();
  if (!sceneId) throw new Error(t("请先在右侧「输入参数」里填写 sceneId（场景 ID 或名称）", "Fill sceneId in Input Parameters"));
  const sceneHomeId = String(merged.sceneHomeId || "").trim();
  if (!/^\d+$/.test(sceneId)) {
    const rawScenes = await apiFetch(v, withSecretQuery("/api/v1/scenes", v));
    const list = normalizeScenes(rawScenes);
    const match = list.find(s => s.name === sceneId) || list.find(s => s.name.toLowerCase().includes(sceneId.toLowerCase()));
    if (match) sceneId = match.id;
  }
  const hq = sceneHomeId ? "?home_id=" + encodeURIComponent(sceneHomeId) : "";
  const r = await apiFetch(v, withSecretQuery("/api/v1/scenes/" + encodeURIComponent(sceneId) + hq, v), {
    method: "POST",
    body: JSON.stringify(sceneHomeId ? { home_id: sceneHomeId } : {}),
  });
  return { ok: true, action: "runScene", sceneId, data: r };
}

export async function speakerCommand(input, ctx) {
  const v = varsFrom(ctx);
  const text = String((isObj(input) && (input.text || input.speakerText)) || v.speakerText).trim();
  if (!text) throw new Error(t("请先在右侧「输入参数」里填写 speakerText（例如：打开客厅灯）", "Fill speakerText in Input Parameters"));
  const speakerName = String((isObj(input) && (input.speakerName || input.speaker)) || v.speakerName || "").trim();
  try {
    const r = await apiFetch(v, withSecretQuery("/api/v1/speaker/command", v), {
      method: "POST",
      body: JSON.stringify({ text, prompt: text, speaker_name: speakerName || undefined, quiet: true }),
    });
    return { ok: true, action: "speakerCommand", text, data: r };
  } catch (err) {
    const msg = String((err && err.message) || err);
    if (!/404|405/.test(msg)) throw err;
  }
  // Fallback for plain http-mijia-api via speaker execute-text-directive action.
  const list = normalizeDevices(await apiFetch(v, withSecretQuery("/api/v1/devices/", v)), []);
  const found = (speakerName && list.find(d => d.name === speakerName)) || list.find(d => d.kind === "speaker");
  if (!found) throw new Error(t("未找到小爱音箱设备", "No Xiaomi speaker found"));
  const p = "/api/v1/devices/" + encodeURIComponent(found.did) + "/actions/execute-text-directive";
  const r = await apiFetch(v, withSecretQuery(p, v), {
    method: "POST",
    body: JSON.stringify({ in: [text, 1] }),
  });
  return { ok: true, action: "speakerCommand", text, fallback: "action", data: r };
}

export async function qrLogin(input, ctx) {
  const v = varsFrom(ctx);
  const r = await apiFetch(v, withSecretQuery("/api/v1/auth/login", v), { method: "POST", body: "{}" });
  if (r && r.status === "error") throw new Error(String(r.error || r.message || "Login error"));
  return r;
}

export async function loginStatus(input, ctx) {
  const v = varsFrom(ctx);
  return apiFetch(v, withSecretQuery("/api/v1/auth/login/status", v));
}

// ---- Card metadata & rendering ----

export function meta(a) {
  setLocale(a && a.lang);
  return {
    name: t("米家智控", "Mijia Home Control", "Mi Home スマートホーム", "Умный дом Mijia"),
    description: t(
      "连接基于 mijiaAPI 的本地/局域网 HTTP 服务，查看米家设备与场景状态并支持安全手动控制（非小米官方出品）",
      "Connect to a local or LAN mijiaAPI HTTP bridge to view Xiaomi Mi Home devices and scenes and run explicit manual controls. Unofficial.",
      "mijiaAPI HTTP ブリッジで米家デバイスとシーンを表示・制御します（非公式）",
      "Просмотр и ручное управление устройствами Mijia через mijiaAPI HTTP (неофициально)"
    ),
    version: "2.0.0",
    platforms: ["desktop", "mobile"],
    defaultSize: "medium",
    needs: ["network"],
    icon: "house",
    category: "life",
    menubar: true,
    vars: [
      {
        key: "baseUrl",
        label: t("桥接服务地址", "Bridge URL"),
        type: "string",
        default: DEFAULT_BASE,
        placeholder: "http://127.0.0.1:8080",
        help: t("bridge.py 服务地址；手机访问请填电脑的局域网 IP", "bridge.py address; use LAN IP on phones"),
      },
      {
        key: "apiSecret",
        label: t("API 密钥（可选）", "API Secret (optional)"),
        type: "password",
        default: "",
        placeholder: "MIJIA_API_SECRET",
        help: t("与服务端 MIJIA_API_SECRET 一致；通过请求头传递", "Matches MIJIA_API_SECRET; sent via header"),
      },
      {
        key: "targetDid",
        label: t("目标设备", "Target device"),
        type: "string",
        default: "",
        placeholder: t("点卡片菜单「选中设备」快速切换", "Pick from card menu"),
      },
    ],
    dims: [
      {
        key: "view",
        label: t("视图", "View"),
        options: [
          { value: 0, label: t("设备", "Devices") },
          { value: 1, label: t("场景", "Scenes") },
          { value: 2, label: t("属性", "Properties") },
        ],
      },
    ],
    sources: {
      auth: { url: "{baseUrl}/api/v1/auth/status", headers: { "X-Mijia-Secret": "{apiSecret}" } },
      devices: { url: "{baseUrl}/api/v1/devices/", headers: { "X-Mijia-Secret": "{apiSecret}" } },
      homes: { url: "{baseUrl}/api/v1/devices/homes", headers: { "X-Mijia-Secret": "{apiSecret}" } },
      scenes: { url: "{baseUrl}/api/v1/scenes", headers: { "X-Mijia-Secret": "{apiSecret}" } },
      props: { url: "{baseUrl}/api/v1/devices/{targetDid}/properties", headers: { "X-Mijia-Secret": "{apiSecret}" } },
    },
    live: { sources: ["auth"], every: 60 },
  };
}

export function render(ctx) {
  setLocale(ctx && ctx.lang);
  const s = (ctx && ctx.sources) || {};
  const si = (ctx && ctx.sourceInfo) || {};
  const v = varsFrom(ctx);
  const viewIdx = Number((ctx && ctx.view && ctx.view.view) || 0);
  const offline = isOffline(ctx);

  const devErr = checkData(s.devices, offline);
  const auth = normalizeAuth(s.auth);
  const devicesList = normalizeDevices(s.devices, s.homes);
  const scenesList = normalizeScenes(s.scenes);
  const onlineCount = devicesList.filter(d => d.online).length;
  const stale = Object.keys(si).some(k => si[k] && si[k].stale);

  const homeNames = [];
  for (const h of asList(s.homes, ["homes", "list"])) {
    if (h && h.name && !homeNames.includes(h.name)) homeNames.push(h.name);
  }

  const canTrigger = Boolean(ctx && ctx.features && ctx.features.triggerActions);
  const bridgeWebUrl = v.baseUrl + (v.secret ? "/?secret=" + encodeURIComponent(v.secret) : "/");
  const commonMenu = [
    { label: t("刷新状态", "Refresh status"), action: "refresh" },
    { label: t("打开桥接控制台（扫码登录）", "Open bridge console (QR login)"), url: bridgeWebUrl },
    { label: t("打开桥接 API 文档", "Bridge API docs"), url: v.baseUrl + "/docs" },
    { separator: true },
    { label: canTrigger ? t("打开数据详情（参数面板）", "Open parameter panel") : t("前往「数据详情」执行控制指令", "Run controls in Data Detail"), action: "open" },
  ];

  if (devErr || (auth && !auth.authenticated)) {
    const needLogin = auth && !auth.authenticated;
    const helpLines = needLogin
      ? [
          t("桥接服务运行正常，还差一步米家账号登录", "Bridge is up; Mi Home login is still required"),
          t("点下方「扫码登录」打开桥接页，用米家 App 扫码", "Click QR Login below and scan with the Mi Home app"),
          t("扫码完成后回来点「重新连接」", "Come back and tap Retry after scanning"),
        ]
      : [
          t("1. 在电脑或 NAS 上运行桥接服务 bridge.py（基于 mijiaAPI）", "1. Run bridge.py (mijiaAPI-based) on your PC or NAS"),
          t("2. 在组件参数中核对桥接地址和 API 密钥", "2. Check Bridge URL and API Secret in parameters"),
          t("3. 手机访问时请把 127.0.0.1 改成电脑的局域网 IP", "3. On phones, replace 127.0.0.1 with your computer's LAN IP"),
        ];
    return {
      title: t("米家智控", "Mijia Home"),
      icon: "house",
      big: "--",
      sub: needLogin ? t("待扫码登录米家账号", "Mi Home login needed") : devErr.slice(0, 44),
      lines: helpLines,
      actions: [
        { id: "retry", label: t("重新连接", "Retry"), icon: "rotate-ccw", action: "refresh" },
        { id: "bridge", label: needLogin ? t("扫码登录", "QR Login") : t("打开桥接页", "Open Bridge"), icon: "globe", action: "open_url:" + bridgeWebUrl },
      ],
      menu: commonMenu,
      menubar: { title: "Mi --", tooltip: "Mijia: " + devErr, mono: true, click: "open", icon: "dot" },
      layout: { title: "show", actions: "always" },
    };
  }

  const target = targetDevice(devicesList, v.targetDid);
  const wantProps = viewIdx === 2 || Boolean(v.targetDid);
  const propsErr = wantProps ? checkData(s.props, false) : "";
  const props = !propsErr && wantProps ? parseProps(s.props) : [];
  const targetName = target ? target.name : t("未选择设备", "No device selected");
  const nextView = String((viewIdx + 1) % 3);
  const dimLabels = [t("设备", "Devices"), t("场景", "Scenes"), t("属性", "Properties")];

  const dimSwitchBtn = { id: "tab", label: t("切到：" + dimLabels[(viewIdx + 1) % 3], "Tab: " + dimLabels[(viewIdx + 1) % 3]), icon: "chevron-right", action: "set_view:view=" + nextView };
  let actions;
  if (canTrigger && target) {
    const did = target.did;
    actions = [
      { id: "turn-on", label: t("开", "On"), action: "fabric:self/setProperty", params: { targetDid: did, propName: "on", propValue: "true" } },
      { id: "turn-off", label: t("关", "Off"), action: "fabric:self/setProperty", params: { targetDid: did, propName: "on", propValue: "false" } },
      { id: "toggle", label: t("切换", "Toggle"), action: "fabric:self/setProperty", params: { targetDid: did, propName: "toggle", propValue: "toggle" } },
      dimSwitchBtn,
      { id: "refresh", label: t("刷新", "Refresh"), action: "refresh" },
    ];
  } else if (canTrigger) {
    actions = [ { id: "open-controls", label: t("去控制", "Controls"), icon: "play", action: "open" }, dimSwitchBtn, { id: "refresh", label: t("刷新", "Refresh"), action: "refresh" } ];
  } else {
    actions = [ { id: "open-controls", label: t("去数据详情控制", "Open Data Detail"), icon: "play", action: "open" }, dimSwitchBtn, { id: "refresh", label: t("刷新", "Refresh"), action: "refresh" } ];
  }

  const subMenu = [];
  if (devicesList.length) {
    subMenu.push({
      label: t("选中设备（查看/控制）", "Select device"),
      items: devicesList.slice(0, 8).map(d => ({
        label: d.name + (d.online ? "" : " (" + t("离线", "Offline") + ")"),
        action: "set_var:targetDid=" + d.did,
        checked: Boolean(target && target.did === d.did),
      })),
    });
  }
  if (scenesList.length) {
    subMenu.push({
      label: canTrigger ? t("一键执行场景", "Run scene now") : t("填入场景（供 runScene 使用）", "Fill scene for runScene"),
      items: scenesList.slice(0, 8).map(sc => canTrigger
        ? { label: sc.name, action: "fabric:self/runScene", params: { sceneId: sc.id } }
        : { label: sc.name, action: "set_var:sceneId=" + sc.id, checked: v.sceneId === sc.id }),
    });
  }

  let chart = null;
  let bigStr = "";
  let subParts = [];
  if (viewIdx === 2) {
    bigStr = props.length ? String(props.length) : "--";
    subParts.push(targetName);
    subParts.push(t("项可读属性", "properties"));
    if (propsErr) subParts.push(t("读取属性超时或失败，请稍候刷新", "Property read failed; retry"));
    const kv = [];
    const slice = props.slice(0, 8);
    if (!slice.length) {
      kv.push({ label: targetName, value: "--", status: "info", sub: propsErr ? propsErr.slice(0, 36) : t("暂无属性或正在读取", "No properties or still loading") });
    } else {
      for (const p of slice) {
        let valStr = String(p.value);
        let isOn = null;
        if (typeof p.value === "boolean") {
          isOn = p.value;
          valStr = p.value ? t("开启", "On") : t("关闭", "Off");
        } else if (p.name.toLowerCase() === "on") {
          isOn = toBool(p.value);
        }
        if (p.unit) valStr += " " + p.unit;
        kv.push({
          label: p.name,
          value: valStr,
          status: isOn === null ? "info" : (isOn ? "ok" : "warn"),
          badge: isOn === null ? undefined : (isOn ? "ON" : "OFF"),
        });
      }
    }
    chart = { type: "kv", kv };
  } else if (viewIdx === 1) {
    bigStr = String(scenesList.length);
    subParts.push(t("个手动场景", "manual scenes"));
    if (homeNames.length) subParts.push(homeNames[0]);
    const rows = scenesList.slice(0, 20).map(sc => {
      const h = asList(s.homes, []).find(hh => String(hh.id || hh.home_id) === sc.homeId);
      return [sc.name, h && h.name ? String(h.name) : "—", sc.id];
    });
    chart = {
      type: "table",
      table: {
        columns: [
          { title: t("场景名称", "Scene") },
          { title: t("家庭", "Home") },
          { title: "ID", align: "right" },
        ],
        rows: rows.length ? rows : [[t("暂无手动场景", "No manual scenes"), "—", "--"]],
        compact: 4,
      },
    };
  } else {
    bigStr = String(onlineCount);
    subParts.push(t("台在线，共 " + devicesList.length + " 台", "online of " + devicesList.length));
    if (scenesList.length) subParts.push(scenesList.length + " " + t("个场景", "scenes"));
    const kvCount = canTrigger ? 2 : 4;
    const kv = devicesList.slice(0, kvCount).map(d => {
      const isTarget = target && target.did === d.did;
      const subLabel = d.room || d.home || "";
      return {
        label: canTrigger && subLabel ? d.name + " · " + subLabel : d.name,
        value: d.online ? t("在线", "Online") : t("离线", "Offline"),
        sub: canTrigger ? "" : subLabel,
        status: d.online ? "ok" : "warn",
        badge: isTarget ? t("目标", "Target") : (d.kind === "light" ? t("灯", "Light") : (d.kind === "plug" ? t("插座", "Plug") : (d.kind === "speaker" ? t("音箱", "Speaker") : undefined))),
      };
    });
    if (!kv.length) kv.push({ label: t("暂无设备", "No devices"), value: "--", status: "info" });
    chart = { type: "kv", kv };
  }
  if (stale) subParts.push(t("（缓存）", "(cached)"));

  return {
    title: viewIdx === 1 ? t("米家场景", "Mijia Scenes") : t("米家智控", "Mijia Home"),
    icon: "house",
    big: bigStr,
    sub: subParts.join("  "),
    stats: [
      { label: t("在线设备", "Online"), value: String(onlineCount), sub: "/" + devicesList.length },
      { label: t("场景", "Scenes"), value: String(scenesList.length), sub: homeNames[0] || "" },
      { label: t("目标设备", "Target"), value: target ? target.name.slice(0, 4) : "--", sub: target ? (target.room || "") : "" },
    ],
    chart,
    actions: actions,
    menu: [...subMenu, ...commonMenu],
    menubar: {
      title: onlineCount + "/" + devicesList.length,
      tooltip: t("米家在线 " + onlineCount + "/" + devicesList.length, "Mijia online " + onlineCount + "/" + devicesList.length),
      mono: true,
      click: "open",
      icon: "dot",
      refreshSec: 60,
    },
    layout: { title: "show", legend: "hide", stats: "hide", actions: "hover" },
  };
}
