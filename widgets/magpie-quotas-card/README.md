# Magpie 额度卡片（`.js` 首页卡片 & 菜单栏组件）

用于 [ScriptBoard](https://github.com/mcxen/ScriptBoard) 桌面与移动端首页网格的 [Magpie](https://github.com/yetone/magpie) AI 网关额度监控卡片，支持三视图切换、菜单栏速览与实时并发轮询。

> 如果你在 macOS 桌面使用且偏好毛玻璃菜单栏浮窗与 7 日趋势钻取，推荐搭配安装 `.bar` 旗舰版：[`magpie-quotas`](../magpie-quotas)。

## 核心功能

- **三视图自由切换**：
  1. **额度进度（`progressBar`）**：按剩余比例直观展示所有订阅窗口的可用余量，自动按健康 / 预警（≤30%）/ 告警（≤10%）着色。
  2. **账号明细（`table`）**：可搜索表格，列出每个供应商、账号/套餐、窗口名称、剩余百分比/余额与本地重置时间。
  3. **网关状态（`kv`）**：汇总 Magpie 版本、当前实时并发请求数、30 日调用量、估算成本及各账号状态点。
- **实时并发轮询（`live`）**：卡片可见时每 15 秒轮询 `/v1/magpie/concurrency`（不触发上游供应商查询）。
- **支持本机与远程网关**：通过内置变量配置任意地址与 Bearer 密钥；网关地址可填 `http://host:8080`、`http://host:8080/`、`http://host:8080/v1`、`http://host:8080/v1/` 或省略协议的 `host:8080`，组件会在渲染层归一化显示，并通过宿主声明式数据源的备用请求候选兼容各种拼接形态（默认裸 origin 首次即命中，不产生额外请求）。
- **菜单栏集成（`menubar: true`）**：支持直接挂载到系统菜单栏，展示当前活跃账号的剩余额度与快捷菜单。
- **双语适配**：自动跟随 ScriptBoard 语言设置切换中文 / English。

## 协议端点（`yetone/magpie`）

- `GET {gateway}/v1/magpie/quotas?kept=1`
- `GET {gateway}/api/hello`
- `GET {gateway}/v1/magpie/usage`
- `GET {gateway}/v1/magpie/concurrency`

## 配置变量（Vars）

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `gateway` | `http://127.0.0.1:3425` | Magpie 网关地址，支持本机、局域网或远程地址；可省略 `http://` 协议与末尾 `/v1`、`/v1/`，也兼容反向代理子路径 |
| `apiKey` | 空 | 可选网关密钥（`Authorization: Bearer <key>`），连接远程或受限密钥时填写 |

> **明文 HTTP 安全提示**：`Authorization: Bearer` 由宿主声明式数据源在发起请求时注入，卡片渲染逻辑无法在请求发出前按网关地址拦截。若网关为非本机回环地址（非 `localhost` / `127.0.0.1` / `::1`）且使用 `http://` 明文协议并填写了密钥，卡片会在界面顶部与「网关状态」页显示醒目安全警告。远程网关请优先使用 `https://`；本机回环与匿名局域网访问可继续使用 `http://`。

## 安装使用

1. 打开 **ScriptBoard → 社区（Community）**。
2. 搜索 `magpie-quotas-card`（或 **Magpie 额度卡片**），点击 **安装到本地**。
3. 在首页卡片配置或「编辑」页填写远程网关地址与密钥（本机默认端口 `3425` 无需修改即可直接读取）。
