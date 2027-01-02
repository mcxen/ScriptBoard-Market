# GitHub 追踪

用于在菜单栏、首页卡片和双栏详情工作台中关注 GitHub 账号开源项目与仓库的 **Release 发布版本** 和 **Actions 构建进度**。

默认配置：
- 关注账号：`mcxen`
- 关注仓库：`mcxen/ScriptBoard`、`mcxen/ScriptBoard-Market`

## 主要能力

- **一键下载 Release**：按当前系统（`env.platform`）自动推荐对应安装包（`.dmg`、`.exe`、`.deb`、`.rpm`、`.apk` 等），点击直接打开下载；详情页分组展示安装包、压缩包与脚本，并可展开增量更新与校验文件（`.delta`、`SHA256SUMS` 等），支持复制下载链接与查看 Markdown 更新说明。
- **Actions 实时进度**：按状态筛选全部 / 运行中 / 失败 / 通过的 Workflow 运行记录；点击运行项可查看 **Jobs 完成比例** 与可展开的 **Steps 时间线**（自动展开运行中、排队中或失败的 Job），并一键跳转 GitHub 查看完整日志。
- **关注账号与开源项目**：拉取关注账号（默认 `@mcxen`）的公开仓库，支持按最近更新或星标排序，点击任意项目即可查看其 Release 与 Actions 并随时加入/取消关注。
- **详情工作台动态管理仓库**：在双栏详情侧栏点击 `+` 可临时添加 `owner/repo`（缓存在本机 SQLite KV 中，不改写原始配置）。
- **额度保护与可选 Token**：
  - 使用 GitHub 公开 REST API（免登录 60 次/小时）；内置 `sqlite-kv.v1` 精简缓存与分频策略（无运行任务时降频，运行中任务加速轮询），避免无谓消耗额度。
  - 实时读取 `X-RateLimit-Remaining`，触发 403/429 限流时自动退避并保留旧缓存。
  - 可在组件设置中填写可选的 GitHub Token（`password` 输入项，仅发送至 `https://api.github.com`，不会写入缓存或日志），将额度提升至 5,000 次/小时并支持访问私有仓库。
- **可选通知**：开启 `发布与构建提醒` 并授权通知权限后，新版本发布或 Actions 从运行转为完成/失败时会推送系统通知。
- **多语言**：支持中文、English、日本語、Русский 实时切换。

## 配置项

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `username` | `mcxen` | 关注的 GitHub 用户名或组织名 |
| `repos` | `mcxen/ScriptBoard, mcxen/ScriptBoard-Market` | 关注仓库列表（逗号或换行分隔，支持 `owner/repo` 或仅仓库名） |
| `includePrerelease` | `false` | 是否包含预发布版本（如 `beta`、`rc`）；详情侧栏也可临时切换 |
| `preferredAsset` | `auto` | 首选安装包平台（`auto` 自动匹配当前系统） |
| `trayMode` | `status` | 菜单栏显示模式：状态与版本 / 仅构建状态 / 仅图标 |
| `token` | 空 | 可选 GitHub Personal Access Token（仅内存传参，不落盘） |
| `notifyEvents` | `false` | 发布与构建状态变化提醒 |

## 打包与校验

```sh
# 在 ScriptBoard 仓库根目录打包为 .sba
go run ./src/cmd/sba pack -in <ScriptBoard-Market>/widgets/github-watch -out github-watch-1.0.0.sba -optimize-previews
```

## 参考与署名

交互与信息层级参考以下开源项目，视图、图标与请求逻辑均为独立实现，未嵌入原项目代码或素材：

- [steipete/RepoBar](https://github.com/steipete/RepoBar)（MIT）：菜单栏仓库状态、CI 进度、Release 与 API 额度展示思路。
- [hbourget/Octowatch](https://github.com/hbourget/Octowatch)（MIT）：轻量化 Actions 工作流实时监控体验。
- [alejomaf/action-bar](https://github.com/alejomaf/action-bar)（MIT）：多仓库运行 / 排队 / 失败状态速览与直达日志交互。
