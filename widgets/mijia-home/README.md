# 米家智控（mijia-home）

连接基于开源项目 **[mijiaAPI（Do1e/mijia-api）](https://github.com/Do1e/mijia-api)** 的本地或局域网 HTTP 桥接服务，在 ScriptBoard 首页、菜单栏、桌面浮窗或手机上查看米家设备与场景状态，并执行手动控制。

> 本组件是非官方社区作品，与小米公司无隶属关系。`mijiaAPI` 采用 GPL-3.0 开源许可证，通过本机独立进程方式运行，本卡片脚本只与其 HTTP 接口通信。

## 它用什么后端？

`mijiapai` 对应的是 PyPI 上的 **`mijiaAPI`**（`Do1e/mijia-api`，主流的开源米家控制库，支持 Python 代码、CLI 与 MCP）。JS 卡片沙箱本身不允许直接执行系统命令，因此通过 HTTP 与 `mijiaAPI` 桥接服务通信——这样卡片只需普通 `network` 权限，不需要开启高风险的「允许执行本机命令」。

组件目录附带了单文件桥接服务 **`bridge.py`**，也兼容已有的社区服务 [zxbdzh/http-mijia-api](https://github.com/zxbdzh/http-mijia-api)。

### 快速启动桥接服务（推荐随附的 bridge.py）

环境要求：Python 3.10+。先把 `bridge.py` 下载到本机任意目录：

```bash
curl -fsSL https://raw.githubusercontent.com/mcxen/ScriptBoard-Market/main/widgets/mijia-home/bridge.py -o bridge.py
```

```bash
# 方式 A：用 uv 免安装直接运行（推荐）
uv run --with "mijiaAPI>=5.0.0" --with fastapi --with "uvicorn[standard]" --with qrcode --with pillow \
  python bridge.py --host 0.0.0.0 --port 8080

# 方式 B：pip 安装后运行
pip install "mijiaAPI>=5.0.0" fastapi "uvicorn[standard]" qrcode pillow
export MIJIA_API_SECRET="换成你自己的密钥"
python3 bridge.py --host 0.0.0.0 --port 8080
```

建议同时设置环境变量 `MIJIA_API_SECRET="你的密钥"` 开启访问保护。

`bridge.py` 自带中文控制台页面：

1. 浏览器打开 `http://127.0.0.1:8080`（设置了密钥的话，在页面输入框填入密钥点「保存密钥」）。
2. 点击 **「生成登录二维码」**，用手机上的 **米家 App → 右上角 + → 扫一扫** 扫码确认。
3. 登录成功后凭证保存在 `~/.config/mijia-bridge/auth.json`，后续自动复用和刷新 Token，无需反复扫码。

### 使用已有的 `http-mijia-api`

如果已经在运行 `http-mijia-api`（默认端口 `8080`），直接把地址和 `MIJIA_API_SECRET` 填进组件参数即可。注意它的属性接口是逐个属性串行读取的，属性很多的设备在「属性」视图里可能较慢；换用随附的 `bridge.py` 走云端批量接口一次读完，速度更快也更稳。

## 组件配置参数

安装后到组件编辑页或右侧「输入参数」里填：

| 参数 | 说明 |
| --- | --- |
| `baseUrl` | 桥接地址，默认 `http://127.0.0.1:8080`。手机端访问电脑上的桥接服务时，改成电脑的局域网 IP，例如 `http://192.168.1.20:8080`。 |
| `apiSecret` | 与服务端 `MIJIA_API_SECRET` 一致。密码框脱敏显示，通过 `X-Mijia-Secret` 请求头发送，不拼在 URL 里，不会出现在本地磁盘缓存键中。 |
| `targetDid` | 目标设备的 `did` 或名称。可在卡片右上角菜单 **「选中设备（查看/控制）」** 里直接点选，不用手抄。 |
| `propName` / `propValue` | 控制属性名与值，例如 `on` + `true`（开）、`on` + `false`（关）、`brightness` + `60`（亮度 60%）。 |
| `actionName` / `actionParams` | 设备动作名与可选 JSON 参数，例如 `toggle`、`start`。 |
| `sceneId` / `sceneHomeId` | 场景 ID 或场景名称（支持中文名，组件自动查列表匹配 ID）。可从菜单 **「填入场景」** 快速选择。 |
| `speakerText` / `speakerName` | 小爱音箱自然语言指令（如 `打开客厅灯`）与可选的音箱名称。 |

## 怎么执行控制指令？（重要：为什么卡片上没有直接开关灯按钮）

ScriptBoard 的 JS 卡片按钮只支持宿主内置动作（切页、刷新、改参数等），无法直接执行一次性网络 POST/PUT。如果把控制 URL 放进卡片数据源，那么定时刷新、菜单栏每分钟轮询或重启恢复时都可能**重复执行开关灯指令**。

为了安全，本组件采用**读写严格分离**设计：

- **卡片自动刷新 / 菜单栏 / 数据源**：只发只读 GET（设备列表、场景列表、认证状态、选中设备属性），怎么刷新都不会误开灯、误关电器。
- **控制指令入口**：打开组件全屏详情，点击右上角 **「数据详情」**（或在组件工作台切换到数据视图），右侧「输入参数」填好参数后，选中对应操作点击 **「运行并缓存 / 立即运行」**：
  - `setProperty`：设置属性（开关、亮度、色温、温度等）。支持快捷值：`propValue` 填 `toggle` 可自动读取当前开关状态并反转。
  - `runAction`：执行设备规格里的动作（`toggle`、`start`、`stop` 等）。
  - `runScene`：执行手动场景（`sceneId` 支持 ID 或名称）。
  - `speakerCommand`：通过小爱音箱执行自然语言指令（静默下发）。
  - `qrLogin` / `loginStatus`：发起扫码登录与查询进度（也可直接用桥接 Web 控制台扫码，更直观）。

所有这些写入操作在 ScriptBoard Data Fabric 里都声明了 `kind: "sink"`、`readOnly: false`、`sideEffect: "write"`，**从不缓存、从不定时重放**。

## 常见问题

- **卡片显示 `--` 提示连不上？**
  - 确认 `bridge.py` 正在运行：`curl http://127.0.0.1:8080/health` 应返回 `{"status":"ok",...}`。
  - 手机端检查 `baseUrl` 是否还是 `127.0.0.1`（手机上这指的是手机自己），并确认和电脑在同一个局域网。
- **提示「API 密钥不正确」？**
  - 核对参数 `apiSecret` 与服务端环境变量 `MIJIA_API_SECRET` 完全一致，改完密钥后点卡片「刷新」。
- **提示未登录米家？**
  - 浏览器打开桥接控制台首页，生成二维码用米家 App 扫码即可；或者点卡片上的「扫码登录」按钮。

## 数据与隐私

- 设备与场景数据从你自己的桥接服务实时读取，不经过任何第三方中间服务器。
- `bridge.py` 仅把认证 Token 保存在本机 `MIJIA_DATA_DIR`（默认 `~/.config/mijia-bridge/auth.json`）下。
- 组件市场预览图使用内置 `mock.json` 演示数据生成，仅用于界面展示，不代表真实设备读数。
