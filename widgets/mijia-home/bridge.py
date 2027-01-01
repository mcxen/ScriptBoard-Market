#!/usr/bin/env python3
"""
bridge.py — 米家智控 (ScriptBoard JS 组件) 的轻量 HTTP 桥接服务

基于开源库 mijiaAPI (https://github.com/Do1e/mijia-api, GPL-3.0) 封装，提供稳定 HTTP 接口：
  1. 批量读取设备属性：用米家云端批量接口一次拉取可读属性并映射回属性名。
  2. 属性设置：同时支持 ?value=... 与 JSON body（{"value": ...} 或裸标量），返回严格布尔类型。
  3. 设备动作：支持 JSON 数组/对象参数（如小爱 execute-text-directive 的 ["打开灯", 1]）。
  4. 扫码登录：非阻塞后台线程 + 内置中文 Web 控制台（展示二维码图片与登录进度）。
  5. API 密钥：支持 ?secret=... 查询参数或 X-Mijia-Secret / Authorization 请求头。

安装与运行（Python >= 3.10）：
    pip install "mijiaAPI>=5.0.0" fastapi uvicorn qrcode pillow
    MIJIA_API_SECRET=your-secret python3 bridge.py --host 0.0.0.0 --port 8080
"""

from __future__ import annotations

import argparse
import os
import threading
from pathlib import Path
from typing import Any, Optional

from fastapi import Body, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

try:
    from mijiaAPI import mijiaAPI, mijiaDevice, get_device_info
except ImportError as exc:  # pragma: no cover
    raise SystemExit('未安装 mijiaAPI。请先运行：pip install "mijiaAPI>=5.0.0"') from exc


class BridgeConfig:
    def __init__(self) -> None:
        self.data_dir = Path(os.environ.get("MIJIA_DATA_DIR", str(Path.home() / ".config" / "mijia-bridge")))
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.auth_file = str(self.data_dir / "auth.json")
        self.secret = os.environ.get("MIJIA_API_SECRET", "").strip()
        self.host = os.environ.get("MIJIA_HOST", "127.0.0.1")
        self.port = int(os.environ.get("MIJIA_PORT", "8080"))


CFG = BridgeConfig()


class MijiaBridge:
    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.spec_lock = threading.Lock()
        self._spec_cache: dict[str, dict] = {}
        self.api = mijiaAPI(CFG.auth_file)
        self._auth_ok = False
        self.user_id: Optional[str] = None
        self._check_saved_auth()
        self.login_state: dict[str, Any] = {
            "status": "idle",
            "message": "",
            "qr_image": None,
            "qr_url": None,
            "user_id": None,
            "error": None,
        }
        self._login_thread: Optional[threading.Thread] = None
        self._cancel_login = False

    def _check_saved_auth(self) -> None:
        try:
            if Path(CFG.auth_file).exists() and os.path.getsize(CFG.auth_file) > 10:
                self.api.get_homes_list()
                self._auth_ok = True
                self.user_id = str(self.api.auth_data.get("userId") or "")
        except Exception:
            self._auth_ok = False
            self.user_id = None

    def is_authenticated(self) -> bool:
        return self._auth_ok

    def _require_auth(self) -> None:
        if not self._auth_ok:
            raise HTTPException(status_code=401, detail="Not authenticated. Please scan QR code at / or run qrLogin.")

    def spec_for(self, spec_type: str) -> dict:
        if not spec_type:
            return {}
        with self.spec_lock:
            if spec_type in self._spec_cache:
                return self._spec_cache[spec_type]
            info = get_device_info(spec_type, cache_path=CFG.data_dir)
            if not info or not (info.get("properties") or info.get("actions")):
                raise HTTPException(status_code=502, detail=f"未能加载设备规格：{spec_type}")
            self._spec_cache[spec_type] = info
            return self._spec_cache[spec_type]

    def start_login(self) -> dict:
        with self.lock:
            try:
                new_api = mijiaAPI(CFG.auth_file)
                login_data = new_api._get_qr_login_data()
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"获取登录二维码失败：{exc}") from exc

            if login_data.get("refreshed"):
                self.api = new_api
                self._auth_ok = True
                self.user_id = str(new_api.auth_data.get("userId") or "")
                self.login_state = {
                    "status": "success",
                    "message": "已登录（Token 有效）",
                    "qr_image": None,
                    "qr_url": None,
                    "user_id": self.user_id,
                    "error": None,
                }
                return dict(self.login_state)

            if self._login_thread and self._login_thread.is_alive():
                return dict(self.login_state)

            qr_b64 = None
            try:
                import base64
                import io
                import qrcode

                img = qrcode.make(login_data["loginUrl"])
                buf = io.BytesIO()
                img.save(buf, format="PNG")
                qr_b64 = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
            except Exception:
                qr_b64 = None

            self._cancel_login = False
            self.login_state = {
                "status": "waiting",
                "message": "请用米家 App 扫描二维码（2 分钟内有效）",
                "qr_image": qr_b64,
                "qr_url": login_data.get("qr") or login_data.get("loginUrl"),
                "user_id": None,
                "error": None,
            }

            def worker() -> None:
                try:
                    auth_data = new_api._complete_qr_login(login_data)
                    if self._cancel_login:
                        return
                    with self.lock:
                        self.api = new_api
                        self._auth_ok = True
                        self.user_id = str(auth_data.get("userId") or "")
                        self.login_state.update({
                            "status": "success",
                            "message": "登录成功",
                            "user_id": self.user_id,
                        })
                except Exception as exc:
                    if self._cancel_login:
                        return
                    with self.lock:
                        self.login_state.update({
                            "status": "error",
                            "error": str(exc),
                            "message": "登录失败或二维码超时",
                        })

            self._login_thread = threading.Thread(target=worker, daemon=True)
            self._login_thread.start()
            return dict(self.login_state)

    def cancel_login(self) -> dict:
        self._cancel_login = True
        if self.login_state.get("status") == "waiting":
            self.login_state["status"] = "idle"
            self.login_state["message"] = "已取消登录"
        return {"success": True}

    def get_homes(self) -> list:
        self._require_auth()
        try:
            return self.api.get_homes_list()
        except Exception as exc:
            self._handle_api_exc(exc)

    def get_devices(self, home_id: Optional[str] = None) -> list:
        self._require_auth()
        try:
            raw = list(self.api.get_devices_list(home_id))
            if not home_id:
                try:
                    raw.extend(self.api.get_shared_devices_list())
                except Exception:
                    pass
            seen = set()
            out = []
            for d in raw:
                did = str(d.get("did") or "")
                if not did or did in seen:
                    continue
                seen.add(did)
                item = {key: d.get(key) for key in ("name", "model", "home_id", "spec_type")}
                item["did"] = did
                item["isOnline"] = d.get("isOnline", d.get("online"))
                out.append(item)
            return out
        except Exception as exc:
            self._handle_api_exc(exc)

    def get_scenes(self, home_id: Optional[str] = None) -> list:
        self._require_auth()
        try:
            return self.api.get_scenes_list(home_id)
        except Exception as exc:
            self._handle_api_exc(exc)

    def _device_record(self, did: str) -> dict:
        for d in self.get_devices():
            if str(d.get("did")) == str(did):
                return d
        raise HTTPException(status_code=404, detail=f"设备 {did} 不存在")

    def _prop_specs(self, did: str) -> list[dict]:
        dev = self._device_record(did)
        info = self.spec_for(dev.get("spec_type") or "")
        specs = []
        seen_methods = set()
        for p in info.get("properties", []):
            method = p.get("method") or {}
            rw = str(p.get("rw", ""))
            key = (int(method.get("siid", 0)), int(method.get("piid", 0)))
            if key in seen_methods:
                continue
            seen_methods.add(key)
            specs.append({
                "name": p.get("name", ""),
                "desc": p.get("description", "") or p.get("desc", "") or "",
                "type": str(p.get("type", "")),
                "rw": rw,
                "range": p.get("range"),
                "siid": key[0],
                "piid": key[1],
            })
        return specs

    def get_properties(self, did: str) -> list[dict]:
        self._require_auth()
        specs = [s for s in self._prop_specs(did) if "r" in s["rw"]]
        if not specs:
            return []
        results: list[dict] = []
        for i in range(0, len(specs), 30):
            chunk = specs[i : i + 30]
            payload = [{"did": str(did), "siid": s["siid"], "piid": s["piid"]} for s in chunk]
            try:
                resp = self.api.get_devices_prop(payload)
                if isinstance(resp, dict):
                    resp = [resp]
            except Exception as exc:
                resp = [{"code": -1, "message": str(exc)} for _ in chunk]
            by_pair = {(int(r.get("siid", -1)), int(r.get("piid", -1))): r for r in resp if isinstance(r, dict)}
            for s in chunk:
                r = by_pair.get((s["siid"], s["piid"]))
                code = int(r.get("code", -1)) if r else -1
                item = {
                    "name": s["name"],
                    "value": r.get("value") if (r and code == 0) else None,
                    "type": s["type"],
                    "unit": "",
                    "rw": s["rw"],
                    "range": s["range"],
                    "desc": s["desc"],
                    "siid": s["siid"],
                    "piid": s["piid"],
                }
                if code != 0:
                    item["error"] = str((r or {}).get("message") or f"code {code}")
                results.append(item)
        return results

    def get_property(self, did: str, prop_name: str) -> dict:
        self._require_auth()
        specs = self._prop_specs(did)
        target = self._find_prop_spec(specs, prop_name)
        if not target:
            raise HTTPException(status_code=400, detail=f"不支持的属性 {prop_name}，可用属性：{[s['name'] for s in specs]}")
        try:
            r = self.api.get_devices_prop({"did": str(did), "siid": target["siid"], "piid": target["piid"]})
            if isinstance(r, list):
                r = r[0] if r else {}
            if int(r.get("code", 0)) != 0:
                raise HTTPException(status_code=400, detail=f"读取属性失败 code={r.get('code')}")
            return {"name": target["name"], "value": r.get("value")}
        except HTTPException:
            raise
        except Exception as exc:
            self._handle_api_exc(exc)

    @staticmethod
    def _find_prop_spec(specs: list[dict], name: str) -> Optional[dict]:
        low = name.lower()
        for s in specs:
            if s["name"].lower() == low:
                return s
        for s in specs:
            if s["name"].lower().replace("-", "_") == low.replace("-", "_"):
                return s
        for s in specs:
            if s["name"].lower().endswith("-" + low):
                return s
        return None

    def set_property(self, did: str, prop_name: str, value: Any) -> dict:
        self._require_auth()
        specs = self._prop_specs(did)
        target = self._find_prop_spec(specs, prop_name)
        if not target:
            raise HTTPException(status_code=400, detail=f"不支持的属性 {prop_name}，可用属性：{[s['name'] for s in specs]}")
        if "w" not in target["rw"]:
            raise HTTPException(status_code=400, detail=f"属性 {target['name']} 不可写 (rw={target['rw']})")
        try:
            t = target["type"].lower()
            if t == "bool":
                if isinstance(value, str):
                    sv = value.strip().lower()
                    if sv in ("true", "1", "yes", "on"):
                        value = True
                    elif sv in ("false", "0", "no", "off"):
                        value = False
                    else:
                        raise ValueError(f"无效布尔值: {value}")
                else:
                    value = bool(value)
            elif t in ("int", "uint"):
                value = int(float(value))
            elif t == "float":
                value = float(value)
            r = self.api.set_devices_prop({
                "did": str(did),
                "siid": target["siid"],
                "piid": target["piid"],
                "value": value,
            })
            if isinstance(r, list):
                r = r[0] if r else {}
            code = int(r.get("code", -1))
            if code not in (0, 1):
                raise HTTPException(status_code=400, detail=f"设置属性失败 code={code} {r.get('message', '')}")
            return {
                "success": True,
                "did": str(did),
                "name": target["name"],
                "value": value,
                "message": "网关已接收，请核对设备状态" if code == 1 else f"{target['name']} 已设置为 {value}",
            }
        except HTTPException:
            raise
        except Exception as exc:
            self._handle_api_exc(exc)

    def run_action(self, did: str, action_name: str, params: Any = None, extra_query: Optional[dict] = None) -> dict:
        self._require_auth()
        dev = self._device_record(did)
        info = self.spec_for(dev.get("spec_type") or "")
        acts = {a["name"].lower(): a["name"] for a in info.get("actions", [])}
        real_name = acts.get(action_name.lower(), action_name)
        try:
            wrapper = mijiaDevice(self.api, did=str(did))
            if isinstance(params, list):
                wrapper.run_action(real_name, value=params)
            elif isinstance(params, dict):
                cleaned = {k: v for k, v in params.items() if k not in ("value", "siid", "aiid", "did")}
                value_arr = params.get("value")
                if isinstance(value_arr, list):
                    wrapper.run_action(real_name, value=value_arr)
                elif "in" in params and isinstance(params["in"], list):
                    wrapper.run_action(real_name, value=params["in"])
                elif cleaned:
                    wrapper.run_action(real_name, **cleaned)
                else:
                    wrapper.run_action(real_name)
            else:
                wrapper.run_action(real_name)
            return {"success": True, "did": str(did), "action": real_name, "message": f"动作 {real_name} 已执行"}
        except HTTPException:
            raise
        except Exception as exc:
            self._handle_api_exc(exc)

    def run_scene(self, scene_id: str, home_id: Optional[str] = None) -> dict:
        self._require_auth()
        try:
            scenes = self.get_scenes()
            match = next((s for s in scenes if str(s.get("scene_id") or s.get("id")) == str(scene_id)), None)
            hid = home_id or (match and match.get("home_id")) or ""
            if not hid:
                homes = self.get_homes()
                hid = str(homes[0]["id"]) if homes else ""
            self.api.run_scene(str(scene_id), str(hid))
            return {"success": True, "scene_id": str(scene_id), "home_id": str(hid), "message": "场景已执行"}
        except HTTPException:
            raise
        except Exception as exc:
            self._handle_api_exc(exc)

    def speaker_command(self, text: str, speaker_name: Optional[str] = None, quiet: bool = True) -> dict:
        self._require_auth()
        try:
            devices = self.get_devices()
            candidates = [d for d in devices if "wifispeaker" in str(d.get("model", "")).lower()]
            if speaker_name:
                candidates = [d for d in devices if d.get("name") == speaker_name]
            if not candidates:
                raise HTTPException(status_code=404, detail="未找到小爱音箱设备")
            dev = candidates[0]
            wrapper = mijiaDevice(self.api, did=str(dev["did"]))
            wrapper.run_action("execute-text-directive", _in=[text, 1 if quiet else 0])
            return {"success": True, "speaker": dev.get("name"), "text": text, "message": "指令已发送"}
        except HTTPException:
            raise
        except Exception as exc:
            self._handle_api_exc(exc)

    @staticmethod
    def _handle_api_exc(exc: Exception) -> None:
        msg = str(exc)
        if "auth" in msg.lower() or "login" in msg.lower() or "登录" in msg:
            raise HTTPException(status_code=401, detail=msg) from exc
        raise HTTPException(status_code=400, detail=msg) from exc


SERVICE = MijiaBridge()

app = FastAPI(title="ScriptBoard Mijia Bridge", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def check_auth(
    secret: Optional[str] = Query(None),
    x_mijia_secret: Optional[str] = Header(None, alias="X-Mijia-Secret"),
    authorization: Optional[str] = Header(None),
) -> None:
    if not CFG.secret:
        return
    candidates = [c for c in (secret, x_mijia_secret) if c]
    if authorization and authorization.startswith("Bearer "):
        candidates.append(authorization[7:].strip())
    if CFG.secret not in candidates:
        raise HTTPException(status_code=401, detail="API Secret required or invalid (use ?secret= or X-Mijia-Secret header)")


@app.get("/health")
async def health() -> dict:
    return {"status": "ok", "authenticated": SERVICE.is_authenticated()}


@app.get("/api/v1/auth/status")
async def auth_status(_: None = Depends(check_auth)) -> dict:
    return {
        "authenticated": SERVICE.is_authenticated(),
        "user_id": SERVICE.user_id,
        "message": "Already logged in" if SERVICE.is_authenticated() else "Not logged in",
    }


@app.post("/api/v1/auth/login")
async def auth_login(_: None = Depends(check_auth)) -> dict:
    return SERVICE.start_login()


@app.get("/api/v1/auth/login/status")
async def auth_login_status(_: None = Depends(check_auth)) -> dict:
    st = dict(SERVICE.login_state)
    st["authenticated"] = SERVICE.is_authenticated()
    return st


@app.post("/api/v1/auth/login/cancel")
async def auth_login_cancel(_: None = Depends(check_auth)) -> dict:
    return SERVICE.cancel_login()


@app.get("/api/v1/devices/homes")
async def list_homes(_: None = Depends(check_auth)) -> list:
    return SERVICE.get_homes()


@app.get("/api/v1/devices/")
@app.get("/api/v1/devices")
async def list_devices(home_id: Optional[str] = Query(None), _: None = Depends(check_auth)) -> list:
    return SERVICE.get_devices(home_id)


@app.get("/api/v1/scenes")
async def list_scenes(home_id: Optional[str] = Query(None), _: None = Depends(check_auth)) -> list:
    return SERVICE.get_scenes(home_id)


@app.get("/api/v1/devices//properties")
@app.get("/api/v1/devices/auto/properties")
def default_props(props: Optional[str] = Query(None), _: None = Depends(check_auth)) -> dict:
    available = [device for device in SERVICE.get_devices() if device["isOnline"] in (True, 1, "1", "true") and device["spec_type"]]
    preferred = next((device for device in available if ":light:" in device["spec_type"]), None)
    if not available:
        return {"did": None, "values": []}
    did = (preferred or available[0])["did"]
    values = SERVICE.get_properties(did)
    if props:
        allowed = {name.strip() for name in props.split(",") if name.strip()}
        values = [item for item in values if item["name"] in allowed]
    return {"did": did, "values": values}


@app.get("/api/v1/devices/{did}/properties")
async def get_props(did: str, props: Optional[str] = Query(None), _: None = Depends(check_auth)) -> list:
    values = SERVICE.get_properties(did)
    if props:
        allowed = {name.strip() for name in props.split(",") if name.strip()}
        values = [item for item in values if item["name"] in allowed]
    return values


@app.get("/api/v1/devices/{did}/properties/{prop_name}")
async def get_prop(did: str, prop_name: str, _: None = Depends(check_auth)) -> dict:
    return SERVICE.get_property(did, prop_name)


@app.put("/api/v1/devices/{did}/properties/{prop_name}")
async def put_prop(
    did: str,
    prop_name: str,
    value: Optional[str] = Query(None),
    body: Any = Body(None),
    _: None = Depends(check_auth),
) -> dict:
    chosen: Any = value
    if chosen is None and body is not None:
        if isinstance(body, dict) and "value" in body:
            chosen = body["value"]
        elif isinstance(body, (str, int, float, bool)):
            chosen = body
    if chosen is None:
        raise HTTPException(status_code=422, detail="value is required (query param or JSON body)")
    return SERVICE.set_property(did, prop_name, chosen)


@app.post("/api/v1/devices/{did}/actions/{action_name}")
async def post_action(
    did: str,
    action_name: str,
    request: Request,
    params: Optional[str] = Query(None),
    body: Any = Body(None),
    _: None = Depends(check_auth),
) -> dict:
    import json as _json

    qp: dict = {}
    p: Any = None
    if params:
        try:
            p = _json.loads(params)
        except Exception:
            p = params
    elif isinstance(body, dict) and "params" in body:
        p = body["params"]
    elif isinstance(body, (list, dict)) and body != {}:
        p = body
    if p is None:
        qp = {k: v for k, v in request.query_params.items() if k != "secret"}
        if qp:
            p = qp
    return SERVICE.run_action(did, action_name, p, qp if p is not None else None)


@app.post("/api/v1/scenes/{scene_id}")
async def post_scene(
    scene_id: str,
    home_id: Optional[str] = Query(None),
    body: Optional[dict] = Body(None),
    _: None = Depends(check_auth),
) -> dict:
    hid = home_id or (body or {}).get("home_id")
    return SERVICE.run_scene(scene_id, hid)


class SpeakerBody(BaseModel):
    text: Optional[str] = None
    prompt: Optional[str] = None
    speaker_name: Optional[str] = None
    quiet: bool = True


@app.post("/api/v1/speaker/command")
async def speaker_cmd(payload: SpeakerBody, _: None = Depends(check_auth)) -> dict:
    text = payload.text or payload.prompt or ""
    if not text.strip():
        raise HTTPException(status_code=400, detail="text is required")
    return SERVICE.speaker_command(text.strip(), payload.speaker_name, payload.quiet)


CONSOLE_HTML = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>米家智控 · 桥接控制台</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;background:#f5f4f0;color:#181715;margin:0;padding:32px 20px}
.wrap{max-width:720px;margin:0 auto}
.card{background:#fff;border:1px solid rgba(28,25,23,.1);border-radius:14px;padding:22px;margin-bottom:16px}
h1{font-size:22px;font-weight:600;margin:0 0 6px}
.muted{color:#625f59;font-size:13px}
button{background:#181715;color:#fff;border:0;border-radius:8px;padding:9px 16px;font-size:14px;cursor:pointer;margin-right:8px}
button.sec{background:#eceae4;color:#181715}
input{padding:8px 10px;border:1px solid #d6d3cc;border-radius:8px;font-size:14px;width:100%;box-sizing:border-box;margin-bottom:8px}
pre{background:#181715;color:#f0efea;padding:12px;border-radius:8px;overflow:auto;font-size:12px;max-height:360px}
img.qr{width:220px;height:220px;background:#fff;border:1px solid #eee;border-radius:8px;margin:12px 0;display:block}
.row{display:flex;gap:8px;align-items:center}
.row input{margin-bottom:0}
.ok{color:#1f7a5a;font-weight:600}
.warn{color:#b46914;font-weight:600}
</style>
</head>
<body><div class="wrap">
<div class="card">
  <h1>米家智控 · 桥接控制台</h1>
  <div class="muted">基于 mijiaAPI · 与 ScriptBoard 米家智控组件配套使用</div>
  <div style="height:14px"></div>
  <div class="row">
    <input id="secret" type="password" placeholder="API Secret（若服务端未设置可留空）">
    <button class="sec" onclick="saveSecret()">保存密钥</button>
  </div>
  <p>登录状态：<span id="authState">检查中…</span></p>
  <button onclick="startLogin()">生成登录二维码</button>
  <button class="sec" onclick="loadDevices()">读取设备与场景</button>
  <div id="qrBox"></div>
</div>
<div class="card">
  <h3 style="margin-top:0">快速测试</h3>
  <div class="muted">在这里发出的指令会立即下发到设备；ScriptBoard 卡片本身只负责读取状态。</div>
  <div id="devList" style="margin-top:12px"></div>
  <pre id="out">{}</pre>
</div>
</div>
<script>
const secretEl = document.getElementById('secret');
secretEl.value = new URLSearchParams(location.search).get('secret') || localStorage.getItem('mijiaSecret') || '';
function saveSecret(){ localStorage.setItem('mijiaSecret', secretEl.value); refreshStatus(); }
function hdrs(extra){ const h = Object.assign({}, extra||{}); if(secretEl.value) h['X-Mijia-Secret'] = secretEl.value; return h; }
async function req(path, opts={}){
  opts.headers = hdrs(opts.headers||{});
  const r = await fetch(path, opts);
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch(e){ j = t; }
  if(!r.ok) throw new Error('HTTP ' + r.status + ' ' + (typeof j === 'string' ? j : JSON.stringify(j.detail||j)));
  return j;
}
async function refreshStatus(){
  try {
    const s = await req('/api/v1/auth/status');
    const el = document.getElementById('authState');
    el.textContent = s.authenticated ? ('已登录（账号 ID: ' + (s.user_id||'') + '）') : '未登录（请扫码）';
    el.className = s.authenticated ? 'ok' : 'warn';
  } catch(e){ document.getElementById('authState').textContent = e.message; }
}
async function startLogin(){
  const r = await req('/api/v1/auth/login', {method:'POST'});
  renderLogin(r);
}
function renderLogin(r){
  const box = document.getElementById('qrBox');
  let html = '<p><b>' + (r.message||r.status||'') + '</b></p>';
  if(r.qr_image) html += '<img class="qr" src="' + r.qr_image + '">';
  else if(r.qr_url) html += '<p><a target="_blank" href="' + r.qr_url + '">打开二维码图片</a></p>';
  box.innerHTML = html;
}
async function pollLogin(){
  try { const s = await req('/api/v1/auth/login/status'); if(s.status === 'waiting'){ renderLogin(s); setTimeout(pollLogin, 2000); } else { refreshStatus(); if(s.status === 'success') loadDevices(); } } catch(e){}
}
async function loadDevices(){
  try {
    const [ds, ss] = await Promise.all([req('/api/v1/devices/'), req('/api/v1/scenes')]);
    document.getElementById('out').textContent = JSON.stringify({devices: ds.length, scenes: ss.length}, null, 2);
    const list = document.getElementById('devList');
    list.innerHTML = ds.map(d => '<div style="margin-bottom:8px"><b>' + d.name + '</b> <span class="muted">' + (d.isOnline?'在线':'离线') + ' · did ' + d.did + '</span> ' +
      '<button class="sec" onclick="setProp(\\'' + d.did + '\\',\\'on\\',true)">开</button>' +
      '<button class="sec" onclick="setProp(\\'' + d.did + '\\',\\'on\\',false)">关</button></div>').join('');
  } catch(e){ document.getElementById('out').textContent = e.message; }
}
async function setProp(did, prop, val){
  try { const r = await req('/api/v1/devices/' + encodeURIComponent(did) + '/properties/' + prop + '?value=' + val, {method:'PUT'}); document.getElementById('out').textContent = JSON.stringify(r, null, 2); }
  catch(e){ document.getElementById('out').textContent = e.message; }
}
refreshStatus();
pollLogin();
</script></body></html>"""


@app.get("/", response_class=HTMLResponse)
async def console_home() -> HTMLResponse:
    return HTMLResponse(CONSOLE_HTML)


def main() -> None:
    parser = argparse.ArgumentParser(description="ScriptBoard Mijia Bridge (mijiaAPI HTTP server)")
    parser.add_argument("--host", default=CFG.host, help="监听地址，局域网访问用 0.0.0.0")
    parser.add_argument("--port", type=int, default=CFG.port, help="监听端口（默认 8080）")
    args = parser.parse_args()
    import uvicorn

    uvicorn.run(app, host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    main()
