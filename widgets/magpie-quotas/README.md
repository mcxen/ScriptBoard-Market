# Magpie 额度监控（`.bar` 菜单栏 / 桌面浮窗组件）

用于 [ScriptBoard](https://github.com/mcxen/ScriptBoard) 的 [Magpie](https://github.com/yetone/magpie) AI 网关供应商额度监控组件，基于 `yetone/magpie` 开源 HTTP API 协议，支持本机回环、局域网共享与任意远程 Magpie 网关。

## 预览 / Preview

<p align="left">
  <img src="./preview.png" alt="Magpie 额度 浅色预览" width="320" />
  <img src="./preview-dark.png" alt="Magpie 额度 深色预览" width="320" />
</p>

## 核心功能

- **多类型供应商额度统一监控**：
  - **订阅窗口型（`subscription`）**：如 ChatGPT/Codex（5h / 7d / 30d）、Claude、WorkBuddy、Copilot、ZCode 等，展示剩余百分比进度条、重置倒计时与积分读数（`amount / limit unit`）。
  - **套餐与余额型（`plan` / `balance`）**：展示 API Key 余额、赠送/充值拆分（`balanceSplit`）与到期时间（`runsOutAt`）。
  - **当前活跃账号标识**：自动识别 Magpie `last: true` 正在路由的账号，并在菜单栏托盘展示紧凑百分比/余额。
- **筛选与多级钻取详情**：
  - 支持 **全部 / 订阅 / 余额 / 低额（≤30%）** 一键筛选。
  - 点击任意账号行钻取二级详情页（支持 `< 返回` 与 `Esc`），查看全量窗口（含 `aside` 附属积分池）、整窗估算（`holds`  tokens 与 API 折算费用 / `holdsWhy` 原因）、7 日剩余额度趋势曲线（`/v1/magpie/quotas/history`）及复制账号 Pin ID。
  - 支持打开完整窗口视图（`$metrix.openDetail()`），集中查看并发请求列表与 30 日用量统计。
- **开箱即用 & 离线容错**：
  - 默认允许任意 `http://*` 与 `https://*` 网关源，并自动识别并剥离地址末尾的 `/v1/` 后缀。
  - 自动持久化最近一次成功快照（`$metrix.storage`），网关重启或短暂断连时保留历史数据并展示错误提示。
  - 支持中文 / English 自动切换。

## 协议端点（`yetone/magpie`）

| 端点 | 说明 |
| --- | --- |
| `GET /v1/magpie/quotas`（支持 `?kept=1`） | 获取全部供应商账号、订阅窗口与余额 |
| `GET /v1/magpie/quotas/history?days=7` | 获取指定账号 7 日历史剩余额度采样 |
| `GET /v1/magpie/concurrency` | 获取当前正在网关执行的并发请求数 |
| `GET /v1/magpie/usage` | 获取 30 日调用次数、Token 与估算成本 |
| `GET /api/hello` | 获取 Magpie 网关运行状态与版本号 |

## 配置参数（Inputs）

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `baseUrl` | `http://127.0.0.1:3425` | Magpie 网关地址，支持本机、局域网或远程地址（如 `http://host:port/v1/`，末尾 `/v1` 会自动处理） |
| `apiKey` | 空 | 可选网关密钥（`Authorization: Bearer <key>`），连接远程或受限密钥时填写 |
| `queryMode` | `kept` | `kept`：定时拉取使用 `?kept=1` 缓存快照（低开销），点击右上角刷新按钮强制实时查询；`live`：每次自动向供应商实时拉取 |
| `sortBy` | `magpie` | 支持按 Magpie 默认顺序、剩余额度升序或降序排列 |
| `showBalances` | `true` | 是否在列表中显示余额型 API Key |
| `showAside` | `false` | 是否在总览中展开附属积分池（详情页始终显示全部窗口） |

## 安装使用

1. 打开 **ScriptBoard → 社区（Community）**。
2. 搜索 `magpie-quotas`（或 **Magpie 额度**），点击 **安装到本地**。
3. 在菜单栏启用，或右键固定为桌面悬浮窗；如需连接远程 Magpie，在组件参数中填写网关地址与密钥即可。

> 本组件为社区作品，数据来自你本地或自建的 [yetone/magpie](https://github.com/yetone/magpie) 实例。
