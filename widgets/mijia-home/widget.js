const version = "2.1.0";
const localBridge = "http://127.0.0.1:8080";
const language = context => (zh, en) => !context || !context.lang || context.lang.startsWith("zh") ? zh : en;
const text = value => value == null ? "" : String(value).trim();
const list = (raw, key) => Array.isArray(raw) ? raw : raw && Array.isArray(raw[key]) ? raw[key] : [];
const identifier = value => /^[\w.:-]+$/.test(text(value)) && ![".", ".."].includes(text(value));

export function meta(context) {
  const translate = language(context);
  const source = path => ({ url: "{baseUrl}/api/v1/" + path, headers: { "X-Mijia-Secret": "{apiSecret}" } });
  return {
    version, name: translate("米家智控", "Mijia Home"), category: "life", icon: "house",
    description: translate("通过自建 mijiaAPI 桥接控制设备、调节灯光和运行场景。非小米官方组件。", "Control devices, lighting and scenes with your own mijiaAPI bridge. Unofficial."),
    defaultSize: "large", platforms: ["desktop", "mobile"], needs: ["network"], menubar: true,
    vars: [
      { key: "baseUrl", label: translate("桥接地址", "Bridge URL"), type: "string", default: localBridge },
      { key: "apiSecret", label: translate("桥接密钥", "Bridge key"), type: "password", default: "" },
      { key: "targetDid", label: translate("选中设备 ID", "Selected device ID"), type: "string", default: "auto" }
    ],
    dims: [{ key: "view", label: translate("视图", "View"), options: [
      { value: 0, label: translate("设备", "Devices") },
      { value: 1, label: translate("场景", "Scenes") },
      { value: 2, label: translate("调节", "Controls") }
    ] }],
    sources: {
      auth: source("auth/status"), devices: source("devices/"), homes: source("devices/homes"),
      scenes: source("scenes"), props: { url: "{baseUrl}/api/v1/devices/{targetDid}/properties?props=on,brightness,color-temperature,temperature,relative-humidity", headers: { "X-Mijia-Secret": "{apiSecret}" } }
    },
    live: { sources: ["props"], every: 30 }, historyLimit: 1
  };
}

export function data() {
  const field = (key, label, placeholder = "", required = true) => ({ key, label, placeholder, required, type: "string" });
  const device = field("targetDid", "设备 ID", "DID");
  const operation = (description, inputFields) => ({
    kind: "sink", sideEffect: "write", description, inputFields, outputSchema: "mijia.result.v1"
  });
  return {
    id: "mijia-home", version, mode: "hybrid", permissions: ["http://*", "https://*"],
    operations: {
      setProperty: operation("设置设备属性", [device, { ...field("propName", "属性名"), default: "on" }, field("propValue", "属性值", "true / false / 60")]),
      runScene: operation("运行手动场景", [field("sceneId", "场景 ID 或完整名称"), field("sceneHomeId", "家庭 ID", "", false)]),
      runAction: operation("执行设备动作", [device, field("actionName", "动作名", "toggle"), field("actionParams", "动作参数", "JSON", false)]),
      speakerCommand: operation("发送小爱指令", [field("speakerText", "指令"), field("speakerName", "音箱名称", "", false)]),
      qrLogin: operation("生成登录二维码", []),
      loginStatus: { kind: "source", description: "查询登录状态", outputSchema: "mijia.login-status.v1", cache: { ttlSeconds: 1 } }
    }
  };
}

async function request(context, path, method = "GET", body) {
  const vars = context.vars || {};
  const base = (text(vars.baseUrl) || localBridge).replace(/\/+$/, "");
  if (!/^https?:\/\/[^/@?#\s]+(?:\/[\w.-]+)*$/.test(base)) throw new Error("请检查桥接地址");
  const headers = { Accept: "application/json", "X-Mijia-Secret": text(vars.apiSecret) };
  const options = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(base + "/api/v1/" + path, options);
  if (!response.ok) throw new Error("米家桥接 HTTP " + response.status);
  const result = await response.json();
  if (result && (result.error || result.success === false || result.status === "error")) throw new Error("桥接服务未能完成操作");
  if (method !== "GET" && path !== "auth/login" && (!result || result.success !== true)) throw new Error("未收到设备确认，请刷新状态");
  return result;
}

function targetPath(input, context) {
  const did = text(input.targetDid || context.vars.targetDid);
  if (!identifier(did) || did === "auto") throw new Error("请先选择设备");
  return "devices/" + encodeURIComponent(did);
}

export async function setProperty(input, context) {
  const name = text(input.propName) || "on";
  const value = text(input.propValue);
  if (!identifier(name) || !value) throw new Error("请填写属性名和属性值");
  const toggle = name === "toggle" || value === "toggle";
  const path = targetPath(input, context) + "/properties/" + encodeURIComponent(name === "toggle" ? "on" : name);
  let next = value;
  if (toggle) {
    const current = await request(context, path);
    const state = switchState(current && current.value !== undefined ? current.value : current);
    if (state === null) throw new Error("开关状态未知，请刷新");
    next = String(!state);
  }
  return request(context, path + "?value=" + encodeURIComponent(next), "PUT");
}

export async function runScene(input, context) {
  const scene = text(input.sceneId);
  const home = text(input.sceneHomeId);
  if (!scene) throw new Error("请选择场景");
  const scenes = list(await request(context, "scenes"), "scenes").filter(item => item && (!home || text(item.home_id) === home));
  const byID = scenes.filter(item => text(item.scene_id || item.id) === scene);
  const matches = byID.length ? byID : scenes.filter(item => item.name === scene);
  if (matches.length !== 1) throw new Error("未找到唯一场景，请核对家庭与场景 ID");
  const found = matches[0];
  const sceneID = text(found.scene_id || found.id);
  const homeID = text(found.home_id);
  if (!identifier(sceneID) || !homeID) throw new Error("缺少场景或家庭 ID");
  return request(context, "scenes/" + encodeURIComponent(sceneID) + "?home_id=" + encodeURIComponent(homeID), "POST", { home_id: homeID });
}

export async function runAction(input, context) {
  if (!identifier(input.actionName)) throw new Error("请填写设备动作名");
  const params = typeof input.actionParams === "string" ? JSON.parse(input.actionParams || "{}") : input.actionParams || {};
  if (!params || typeof params !== "object") throw new Error("动作参数应为 JSON 数组或对象");
  return request(context, targetPath(input, context) + "/actions/" + encodeURIComponent(input.actionName), "POST", { params });
}

export async function speakerCommand(input, context) {
  const prompt = text(input.speakerText || input.text);
  if (!prompt) throw new Error("请填写小爱指令");
  return request(context, "speaker/command", "POST", { text: prompt, speaker_name: text(input.speakerName), quiet: true });
}

export async function qrLogin(input, context) {
  return request(context, "auth/login", "POST");
}

export async function loginStatus(input, context) {
  const result = await request(context, "auth/login/status");
  return { status: result.status, authenticated: result.authenticated };
}

function switchState(value) {
  if ([true, "true", 1, "1", "on"].includes(value)) return true;
  if ([false, "false", 0, "0", "off"].includes(value)) return false;
  return null;
}

function deviceIcon(device) {
  const kind = text(device.model) + " " + text(device.name);
  if (/台灯|lamp/i.test(kind)) return "lamp";
  if (/灯|light/i.test(kind)) return "lightbulb";
  if (/插座|plug/i.test(kind)) return "plug";
  if (/空调|aircondition|acpartner/i.test(kind)) return "snowflake";
  if (/音箱|speaker/i.test(kind)) return "speaker";
  if (/风扇|净化|fan|purifier/i.test(kind)) return "wind";
  if (/温度|温湿|sensor/i.test(kind)) return "thermometer";
  return "power";
}

function sceneIcon(name) {
  if (/晚安|睡|night/i.test(name)) return "moon";
  if (/电影|观影|影院|movie/i.test(name)) return "film";
  if (/早|晨|morning/i.test(name)) return "sun";
  return "house";
}

function deviceList(sources, translate) {
  const location = new Map();
  for (const home of list(sources.homes, "homes")) {
    for (const room of home.roomlist || []) {
      for (const did of room.dids || []) location.set(text(did), text(room.name));
    }
  }
  const seen = new Set();
  const devices = [];
  for (const item of list(sources.devices, "devices")) {
    if (!item || !identifier(item.did) || seen.has(text(item.did))) continue;
    const did = text(item.did);
    seen.add(did);
    const online = switchState(item.isOnline ?? item.online);
    const status = online === null ? translate("状态未知", "Unknown") : online ? translate("在线", "Online") : translate("离线", "Offline");
    devices.push({ did, name: text(item.name) || did, room: location.get(did) || "", online, status, icon: deviceIcon(item) });
  }
  return devices;
}

function propertyList(raw, translate) {
  const names = {
    on: [translate("电源", "Power"), "", "power", "mint"],
    power: [translate("电源", "Power"), "", "power", "mint"],
    brightness: [translate("亮度", "Brightness"), "%", "sun", "amber"],
    "color-temperature": [translate("色温", "Color temperature"), " K", "lamp", "lilac"],
    temperature: [translate("室温", "Temperature"), "°C", "thermometer", "rose"],
    "relative-humidity": [translate("湿度", "Humidity"), "%", "droplet", "sky"]
  };
  const properties = new Map();
  for (const item of list(raw, "values")) {
    if (!item || item.error || item.value == null || !item.name) continue;
    const key = text(item.name).replace(/_/g, "-");
    if (properties.has(key)) continue;
    const [title, unit, icon, tone] = Object.hasOwn(names, key) ? names[key] : [text(item.desc) || key, "", "activity", "sky"];
    const state = typeof item.value === "boolean" || item.type === "bool" ? switchState(item.value) : null;
    const value = state === null ? text(item.value) + (unit || text(item.unit)) : state ? translate("已开启", "On") : translate("已关闭", "Off");
    properties.set(key, { title, value, icon, tone, name: item.name, raw: item.value, range: item.range, writable: item.rw == null || item.rw.includes("w") });
  }
  return properties;
}

export function render(context) {
  const translate = language(context);
  const sources = context.sources || {};
  const vars = context.vars || {};
  const features = context.features || {};
  const base = (text(vars.baseUrl) || localBridge).replace(/\/+$/, "");
  const title = translate("米家智控", "Mijia Home");
  const offline = Boolean(context.settings && context.settings.offline);
  const stale = offline || Object.values(context.sourceInfo || {}).some(info => info && info.stale);
  const loggedOut = sources.auth && sources.auth.authenticated === false;
  const canWrite = Boolean(features.triggerActions && !stale && sources.auth && sources.auth.authenticated === true && !sources.auth.error);
  const bridge = { label: translate("打开控制台", "Open console"), action: "open_url:" + base + "/", icon: "external-link" };
  const refresh = { label: translate("刷新", "Refresh"), action: "refresh", icon: "refresh-cw" };
  const layout = { title: "show", stats: "hide", legend: "hide" };
  const menu = [{ label: refresh.label, action: "refresh" }, { label: bridge.label, url: base + "/" }];
  const unavailable = !Array.isArray(sources.devices) && !Array.isArray(sources.devices && sources.devices.devices);
  if (loggedOut || unavailable) {
    const denied = /401|403/.test(text(sources.auth && sources.auth.error));
    const sub = offline ? translate("离线模式", "Offline") : loggedOut ? translate("请用米家 App 扫码登录", "Scan with Mi Home") :
      denied ? translate("请核对桥接密钥", "Check the bridge key") : translate("未连接桥接服务", "Bridge unavailable");
    const hero = { title: sub, value: loggedOut ? translate("扫码登录", "Sign in") : translate("连接设置", "Setup"), icon: "wifi-off", tone: "amber", action: bridge };
    return { title, icon: "house", big: "--", sub, layout, menu, actions: [bridge, refresh],
      tiles: features.tileBoard ? { hero, controls: [bridge, refresh] } : undefined,
      menubar: { title: "--", tooltip: sub, icon: "dot" } };
  }

  const devices = deviceList(sources, translate);
  const online = devices.filter(device => device.online).length;
  const requested = text(vars.targetDid);
  const reported = text(sources.props && sources.props.did);
  const explicit = requested && requested !== "auto";
  const selected = devices.find(device => device.did === (explicit ? requested : reported));
  const validProps = selected && (!reported || reported === selected.did);
  const properties = propertyList(validProps && propertiesReady(sources.props) ? sources.props : null, translate);
  const propsFresh = Boolean(validProps && propertiesReady(sources.props) && (!sources.props || sources.props.did == null || text(sources.props.did) === selected.did));
  const power = properties.get("on") || properties.get("power");
  const on = propsFresh && power ? switchState(power.raw) : null;
  const brightness = properties.get("brightness");
  const temperature = properties.get("color-temperature");
  const level = propsFresh && brightness && Number.isFinite(Number(brightness.raw)) ? Number(brightness.raw) : null;
  const count = online + "/" + devices.length;
  const sub = stale ? translate("缓存数据", "Cached") : count + translate(" 台在线", " online");
  const writable = canWrite && selected && selected.online === true;
  const propertyAction = (property, value, label) => ({
    label, action: "fabric:self/setProperty", icon: "power",
    params: { targetDid: selected.did, propName: property.name, propValue: String(value) }
  });
  const powerButton = writable && power && power.writable && on !== null ?
    propertyAction(power, !on, (on ? translate("关闭", "Turn off ") : translate("打开", "Turn on ")) + selected.name) : undefined;
  const status = !selected ? "" : !selected.online || on === null ? selected.status : on ? translate("已开启", "On") : translate("已关闭", "Off");
  const lit = selected && selected.online && on !== false && level !== null;
  const hero = selected ? {
    title: selected.name, icon: selected.icon, tone: !selected.online ? "neutral" : propsFresh && on === false ? "sky" : "amber",
    value: lit ? brightness.value : !propsFresh && selected.online ? translate("读取中…", "Reading…") : status,
    note: lit ? [status, temperature && temperature.value].filter(Boolean).join("   ") : propsFresh ? selected.room : translate("读取电源与亮度", "Reading power & brightness"),
    progress: lit ? level : undefined, action: powerButton
  } : {
    title: devices.length ? translate("点选下方设备", "Select a device") : translate("暂无设备", "No devices"),
    icon: "house", value: devices.length ? count : "--", tone: "amber", note: translate("在线设备", "Online devices")
  };
  const tones = ["mint", "rose", "sky", "lilac"];
  const pick = device => ({ label: translate("选择", "Select ") + device.name, action: "set_var:targetDid=" + device.did });
  const otherDevices = devices.filter(device => device !== selected).map((device, index) => ({
    title: device.name, value: device.status, note: device.room, icon: device.icon, tone: tones[index % tones.length], action: pick(device)
  }));
  const scenes = list(sources.scenes, "scenes").filter(scene => scene && identifier(scene.scene_id || scene.id)).map((scene, index) => {
    const name = text(scene.name || scene.scene_name || scene.scene_id);
    const action = canWrite ? { label: translate("执行", "Run ") + name, action: "fabric:self/runScene",
      params: { sceneId: text(scene.scene_id || scene.id), sceneHomeId: text(scene.home_id) } } : undefined;
    return { title: name, value: canWrite ? translate("轻点运行", "Tap to run") : translate("只读", "Read only"),
      tone: tones[index % tones.length], icon: sceneIcon(name), action };
  });
  const ranges = [];
  const view = Number(context.view && context.view.view) || 0;
  if (view === 2 && writable && on !== false) {
    for (const property of [brightness, temperature]) {
      if (!property || !property.writable) continue;
      const bounds = property.range || (property === brightness ? [1, 100, 1] : null);
      if (!bounds || !Number.isFinite(Number(property.raw))) continue;
      const [min, max, step = 1] = bounds;
      if (!(max > min && step > 0)) continue;
      ranges.push({ label: property.title, min, max, step, value: Number(property.raw),
        unit: property === brightness ? "%" : " K", param: "propValue",
        action: propertyAction(property, property.raw, translate("应用", "Apply ") + property.title) });
    }
  }
  const items = view === 1 ? scenes : view === 2 ? Array.from(properties.values()) : otherDevices;
  const shortcuts = view === 0 && selected && canWrite ? scenes.map((scene, index) => ({ ...scene, tone: index % 2 ? "green" : "blue" })) : [];
  if (view === 1) {
    hero.title = translate("手动场景", "Manual scenes");
    hero.value = sources.scenes && sources.scenes.error ? "--" : String(scenes.length);
    hero.note = sources.scenes && sources.scenes.error ? translate("读取失败", "Unavailable") : translate("个场景", "scenes");
    hero.tone = "lilac";
    hero.icon = "film";
    delete hero.action;
    delete hero.progress;
  }
  if (view === 2 && !properties.size) {
    hero.note = !selected ? translate("请先选择设备", "Select a device first") : !propsFresh ? translate("正在读取属性…", "Reading properties…") : translate("没有可读属性", "No readings");
  }
  if (devices.length) menu.unshift({ label: translate("选择设备", "Select device"), items: devices.map(device => ({
    ...pick(device), label: device.name, checked: selected === device
  })) });
  if (scenes.length && canWrite) menu.unshift({ label: translate("执行场景", "Run scene"), items: scenes.map(scene => scene.action) });
  if (powerButton) menu.unshift(powerButton);
  const fallback = view === 0 ? devices.map(device => ({ title: device.name, value: device.status, note: device.room })) : items;
  const kv = fallback.map(item => ({ label: item.title, value: item.value, sub: item.note || "" }));
  const actions = powerButton && view !== 1 ? [powerButton, refresh] : [bridge, refresh];
  return {
    title, icon: "house", layout, menu, big: hero.value, sub, actions,
    tiles: features.tileBoard ? { hero, items, shortcuts, ranges } : undefined,
    chart: kv.length ? { type: "kv", kv } : null,
    menubar: { title: count, tooltip: title + "  " + sub, mono: true, click: "menu", icon: "dot", refreshSec: 60 }
  };
}

function propertiesReady(raw) { return Array.isArray(raw) || Boolean(raw && Array.isArray(raw.values)); }
