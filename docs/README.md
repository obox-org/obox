# obox 桌面工具箱设计文档索引

**obox** 是一个基于 **electron-vite + React + Tailwind CSS** 构建的类 VS Code 扩展式桌面工具箱程序（定位于模块化工具箱，不含代码编辑器）。

## 核心架构文档

| 文档 | 说明 |
| :--- | :--- |
| [01. 桌面程序架构设计](./desktop-architecture.md) | 基于 `electron-vite` 的目录分层、无边框自绘标题栏、上中下三段式结构、左侧导航栏禁止弹出独立窗体规范、IPC 安全桥接与微前端宿主机制。 |
| [02. 扩展式框架设计](./extension-architecture.md) | 开发目录 `{扩展名}` 与打包/安装目录 `{扩展名}.{author}` 命名规范、`author === "obox"` 系统扩展（安装至 `<obox安装目录>/extensions/`）与用户扩展（安装至 `~/obox/extensions/`）分流规则、五大贡献点与动态加载流水线。 |
| [03. 国际化 (i18n) 架构设计](./i18n-design.md) | 宿主全局 i18n 引擎与**扩展多语言支持方案**（内联多语言对象 + `i18n/<locale>.json` `%key%` 占位符解析、命名空间隔离、回退链及沙箱 `obox:i18n` 实时同步）。 |
| [04. 主题系统与设置架构设计](./theme-design.md) | 语义化 CSS 变量令牌体系、Tailwind v4 `.dark` 同步、扩展主题注册及 `extensions/settings`（打包为 `settings.obox`）仿 VS Code 分层设置中心。 |
| [05. Extension API 参考手册 (`@obox/api`)](./api-reference.md) | 与 VS Code 对齐的完整 `obox` 扩展 SDK（`commands`、`window`、`workspace`、`extensions`、`env`、`l10n`、`apps`、`themes`、`python`）、**独立新窗体 API (`obox.window.openWindow`)**、生命周期激活与零修改核心开发指南。 |
| [06. Python 3.14t / PyO3 与 Matplotlib WebAgg 架构](./python-runtime.md) | `python/3.14t` 内嵌包（预装 `numpy`/`pandas`/`matplotlib`）、Rust N-API 中间件直接调用 `libs/py` `.pyd` 接口、Matplotlib WebAgg 原生渲染与自绘工具栏、`matplotlib-studio` 示例扩展说明。 |

## `electron-vite` 标准目录结构

```text
obox/
├── electron.vite.config.ts           # electron-vite 三端构建配置 (main / preload / renderer + @obox/api 别名)
├── electron-builder.yml              # 安装包构建配置（extraFiles 将 build/extensions/ 放入 <obox安装目录>/extensions/）
├── scripts/
│   ├── stage-extensions.mjs          # 打包前脚本：将 author==="obox" 的开发扩展转为 build/extensions/{name}.obox
│   ├── pack-oix.mjs                  # 用户扩展 .oix 打包脚本（禁止打包系统扩展）
│   ├── setup-python-3.14t.mjs        # Python 3.14t embed 包与 numpy/pandas/matplotlib 预装脚本
│   └── build-py-lib.mjs              # Rust PyO3 libs/py 编译脚本（产物 libs/py/dist/obox_py.pyd）
├── python/
│   └── 3.14t/                        # Python 3.14t Free-Threaded embed 运行时目录（预装 numpy/pandas/matplotlib）
├── libs/
│   └── py/                           # Rust + PyO3 本地库（暴露 obox_py.pyd 的 exec 与 runtime_info 接口）
├── extensions/                       # 扩展开发目录：新增扩展只需在此开发，无需修改 src/；目录名仅为 {扩展名}
│   ├── apps/                         # [系统扩展 author:obox] 应用中心 → 打包为 <obox>/extensions/apps.obox
│   ├── extensions/                   # [系统扩展 author:obox] 扩展管理 → 打包为 <obox>/extensions/extensions.obox
│   ├── settings/                     # [系统扩展 author:obox] 系统设置与核心主题 → 打包为 <obox>/extensions/settings.obox
│   ├── json-toolkit/                 # [系统扩展 author:obox] JSON 格式化工具箱
│   ├── regex-lab/                    # [系统扩展 author:obox] 正则表达式实验室
│   ├── crypto-hash/                  # [系统扩展 author:obox] 加密摘要与 JWT 解析
│   ├── timestamp-bytes/              # [系统扩展 author:obox] 时间戳与字节换算（含状态栏实时时钟）
│   ├── theme-pack/                   # [系统扩展 author:obox] 精选工作台主题包
│   ├── matplotlib-studio/            # [用户扩展 author:pydata] Matplotlib 图表工作室（Rust PyO3 .pyd + Matplotlib WebAgg + 自绘完整工具栏）
│   ├── base64-inspector/             # [用户扩展 author:community] HTML 沙箱微前端 → 通过 .oix 安装至 ~/obox/extensions/base64-inspector.community
│   ├── emerald-night-theme/          # [用户扩展 author:community] 翡翠暗夜主题 → 通过 .oix 安装至 ~/obox/extensions/emerald-night-theme.community
│   ├── color-studio/                 # [用户扩展 author:studio] 色彩工作室
│   ├── focus-timer/                  # [用户扩展 author:focuslab] 专注计时器
│   └── http-reference/               # [用户扩展 author:nettools] HTTP 状态码速查
├── resources/
│   ├── icon.png                      # obox 主程序应用图标（主窗口、任务栏/Dock 与安装包共用）
│   └── tray-icon.png                 # obox 系统托盘图标（Electron Tray 专用 32x32 PNG）
├── .agents/
│   └── skills/
│       └── obox-extension-dev/       # 扩展开发 Agent Skill（规范、清单 Schema、API 速查与四类脚手架模板）
├── src/
│   ├── assets/images/obox_icon.png   # 渲染进程与浏览器预览共用的 obox 品牌图标
│   ├── main/
│   │   ├── index.ts                  # Electron 主进程引导入口（拦截关闭事件切换至托盘+命令输入栏）
│   │   ├── types.ts                  # 主进程类型定义
│   │   ├── assets/iconResolver.ts    # 开发态/打包态主程序图标与托盘图标路径解析
│   │   ├── tray/trayManager.ts       # 原生系统托盘图标与右键菜单（恢复主窗口 / 快速命令栏 / 退出）
│   │   ├── python/pyRuntime.ts       # Python 3.14t + libs/py (obox_py.pyd) 主进程桥接与 Matplotlib 路由
│   │   ├── extensions/scanner.ts     # 系统/用户扩展磁盘扫描与路径安全校验
│   │   ├── extensions/oixInstaller.ts # .oix 扩展包解压、Zip-Slip 校验与仅允许用户扩展安装落盘
│   │   ├── windows/childWindowManager.ts    # 独立子窗体生命周期管理 (`obox.window.openWindow`)
│   │   ├── windows/launcherWindowManager.ts # 点击关闭后保留的无边框透明快速命令输入栏窗体 (`#launcher`)
│   │   └── ipc/registerIpc.ts        # 窗口、子窗体、托盘/命令栏、.oix 安装、Python exec 与扩展 IPC 注册
│   ├── preload/
│   │   ├── index.ts                  # Preload 安全桥接脚本 (contextBridge)
│   │   └── index.d.ts                # window.electronAPI 类型声明
│   └── renderer/
│       ├── index.html                # electron-vite 渲染进程入口 HTML
│       └── src/
│           ├── main.tsx              # React 渲染入口
│           ├── App.tsx               # 极简桌面外壳（支持主工作台、独立子窗体与 `#launcher` 快速命令栏）
│           ├── index.css             # Tailwind CSS v4 与语义主题令牌
│           ├── api/                  # @obox/api 分层 SDK（types / primitives / storage / context / namespaces / runtime）
│           ├── core/                 # ExtensionHost 组合层 + state/* 状态分层 + hooks/usePaletteActions
│           └── components/           # TitleBar、ActivityBar、StatusBar、WindowManager、CommandPalette、QuickLauncherBar、SystemTrayDock、OboxBrandIcon
└── docs/                             # 完整设计文档
```
