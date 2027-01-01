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

在组件编辑页或右侧「输入参数」里配置全局连接信息（只有 3 项）：

| 参数 | 说明 |
| --- | --- |
| `baseUrl` | 桥接地址，默认 `http://127.0.0.1:8080`。手机端访问电脑上的桥接服务时，改成电脑的局域网 IP，例如 `http://192.168.1.20:8080`。 |
| `apiSecret` | 与服务端 `MIJIA_API_SECRET` 一致。密码框脱敏显示，通过 `X-Mijia-Secret` 请求头发送，不拼在 URL 里，不会出现在本地磁盘缓存键中。 |
| `targetDid` | 默认选中设备。可在卡片右上角 `…` 菜单的 **「选中设备」** 里直接点选，卡片上的「开 / 关 / 切换」就作用在这台设备上。 |

## 怎么控制设备？

本组件采用**读写严格分离**设计，定时刷新永远不会误开灯、误关电器：

### 1. 卡片首页直接一键控制（推荐，新版宿主）

- 首页卡片底部直接有 **「开 / 关 / 切换」** 三个按钮，控制当前选中的「目标设备」（在卡片右上角 `…` 菜单的 **「选中设备」** 里一键切换设备，支持键盘方向键和悬停查看）。
- 菜单栏图标下拉菜单或卡片菜单里的 **「一键执行场景」** 子菜单，点击场景名称立即执行对应手动场景。
- 每次点击后组件会弹出 Toast 回执提示执行结果，并自动拉取最新状态刷新显示。整个过程只发一次控制指令，绝不因后台刷新重放。

> 一键按钮依赖 ScriptBoard 的卡片 `fabric:` 触发动作能力（`ctx.features.triggerActions`）。如果你使用的是尚未包含此功能的旧版本客户端，组件会自动隐藏这些按钮并保留纯只读展示，不会留下点击无效的按钮。

### 2. 在「数据详情」参数面板执行更多控制

需要调亮度、色温、运行特定设备动作或给小爱音箱发指令时，打开组件详情点右上角 **「数据详情」**（或在组件工作台切到数据页）：

- 每个写操作都带有参数表单（`inputFields`），填写对应字段后点击 **「执行操作」** 即可：
  - `setProperty`：设置属性（如 `propName=brightness`、`propValue=60`；`propName` 填 `toggle` 可自动读取当前开关状态后反转）。
  - `runAction`：执行设备动作（`actionName=toggle/start/stop` 等，可填参数 JSON）。
  - `runScene`：执行手动场景（支持中文场景名）。
  - `speakerCommand`：小爱音箱自然语言指令（如 `打开客厅灯`）。
  - `qrLogin` / `loginStatus`：扫码登录与查询进度（推荐直接用桥接控制台网页扫码）。
- 也可以点表单右上角的 **「JSON 输入」** 直接输入 JSON 参数对象。

所有写入操作在 Data Fabric 中声明为 `kind: "sink"` 与 `sideEffect: "write"`，**从不缓存、从不自动重放**。

### 3. 用 CLI / 命令任务触发（高级用户，仅限桌面端）

如果你更习惯直接运行 `mijiaAPI` CLI（`mijiaAPI set --dev_name ...`），宿主也支持在卡片的 `actions` 里声明 `action: "command:<cmdId>"` 调用本机命令任务。使用此方式需要在 `meta().needs` 声明 `"exec"`、在组件编辑页授权「执行程序」，并在设置中开启「允许 exec」。对于米家组件本身，上面的 HTTP 桥接方案不需要开启任何本机命令权限。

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
