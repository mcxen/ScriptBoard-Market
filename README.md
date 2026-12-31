# ScriptBoard Community Market

[🌐 浏览社区市场（全部组件、可搜索和筛选）](https://b.xpai.uk/ScriptBoard-Market/) · [中文安装指南](https://github.com/mcxen/ScriptBoard-Market/blob/main/share/README.md) · [Open SLUM 监控](https://github.com/mcxen/ScriptBoard-Market/blob/main/share/open-slum.md)

[浏览组件与安装指南](./share/) · [Open SLUM 监控](./share/open-slum.md) · [下载盯盯板](https://github.com/mcxen/ScriptBoard/releases/latest)

The [ScriptBoard](https://github.com/mcxen/ScriptBoard) community market publishes one SBA v1 package per component. Open the component in ScriptBoard or choose **Download package (.sba)** on its share page to install manually.

## How it works

- Publish directly from the ScriptBoard app without signing in or opening a pull request. The gateway at `https://scriptboard.pages.dev/api/market/publish` validates the submission and commits the component sources and `index.json` together.
- Each directory under `widgets/` contains the auditable sources for one component. The manifest declares its windows and the IR selects a single provider.
- `index.json` lists the components. The share build emits `w/<id>/<id>.sba` along with each install page.
- When authoring through ScriptBoard MCP, use `sba_create` with the manifest and provider source. Include optional previews and documentation in the same package.

## Directory structure

```text
widgets/<id>/
    manifest.json
    component.ir.json
    widget.js or widget.bar
    preview.png and preview-dark.png (optional)
    README.md, CHANGELOG.md and mock.json (optional)
```

## Languages

The Market website has Chinese and English pages. Built-in listing copy is localized in `scripts/share/widget-copy.js`; other packages keep their original names and descriptions. Listing translations do not change installed package metadata. Runtime interface languages are defined by each widget.

## Validation

Run locally with Node 20+:

```bash
node scripts/build-index.mjs --check
npm ci --prefix scripts/share --ignore-scripts
npm run build --prefix scripts/share
```
