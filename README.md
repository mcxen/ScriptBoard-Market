# ScriptBoard Community Market

[🌐 浏览社区市场（全部组件、可搜索和筛选）](https://b.xpai.uk/ScriptBoard-Market/) · [中文安装指南](https://github.com/mcxen/ScriptBoard-Market/blob/main/share/README.md) · [Open SLUM 监控](https://github.com/mcxen/ScriptBoard-Market/blob/main/share/open-slum.md)

[浏览组件与安装指南](./share/) · [Open SLUM 监控](./share/open-slum.md) · [下载盯盯板](https://github.com/mcxen/ScriptBoard/releases/latest)

Open, GitHub-backed widget registry for [ScriptBoard](https://github.com/mcxen/ScriptBoard) supporting both home dashboard `.js` scripts and `.bar` XML menu-bar/sidebar components.

## How It Works

- **Zero-Login Direct Publish**: Users publish directly from the ScriptBoard app (no login, no manual PR needed). The stateless gateway at `https://scriptboard.pages.dev/api/market/publish` validates the widget and commits it atomically into `widgets/<id>/` along with `index.json`.
- **Transparent & Auditable**: Every published widget lives here in plain text with its `manifest.json` and source file (`widget.js` or `widget.bar`).
- **Open Catalog**: `index.json` is always up to date and can be consumed directly by ScriptBoard or any custom client.

## Directory Structure

```text
widgets/
└── <id>/
    ├── manifest.json
    └── widget.js | widget.bar
```

## Validation

Run locally with Node 20+:

```bash
node scripts/build-index.mjs --check
```
