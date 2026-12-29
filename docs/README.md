# obox 桌面工具箱设计文档索引

**obox** 是一个基于 **electron-vite + React + Tailwind CSS** 构建的类 VS Code 扩展式桌面工具箱程序（定位于模块化工具箱，不含代码编辑器）。

用户扩展由 [obox-org](https://github.com/obox-org) 下的独立仓库维护和发布。例如：
- [iOS 27 拟态玻璃主题 (`theme-ios27-glass`)](https://github.com/obox-org/theme-ios27-glass/releases)
- [文件搜索 (`file-search`)](https://github.com/obox-org/file-search/releases)
- [应用查找 (`app-search`)](https://github.com/obox-org/app-search/releases)
- [SSH/SFTP 远程文件选择器示例 (`remote-sftp-picker`)](https://github.com/obox-org/remote-sftp-picker/releases)

## 规范与核心架构文档

| 文档 | 说明 |
| :--- | :--- |
| [AGENTS.md](../AGENTS.md) | 仓库架构约束、安全基线、扩展运行时规范与发布清单。 |
| [DESIGN.md](../DESIGN.md) | 扩展统一视觉设计规范（语义变量、排版、密度、无障碍对比度与 Liquid Glass 主题契约）。 |
| [01. 桌面程序架构设计](./desktop-architecture.md) | 基于 `electron-vite` 的目录分层、无边框自绘标题栏、上中下三段式结构、IPC 安全桥接与微前端宿主机制。 |
| [02. 扩展式框架设计](./extension-architecture.md) | 开发目录 `{扩展名}` 与安装目录 `{扩展名}.{author}` 命名规范、`author === "obox"` 系统扩展与用户扩展分流规则、五大贡献点与动态加载流水线。 |
| [03. 国际化 (i18n) 架构设计](./i18n-design.md) | 宿主全局 i18n 引擎与扩展多语言支持方案（内联对象 + `i18n/<locale>.json` `%key%` 占位符解析及沙箱实时同步）。 |
| [04. 主题系统与设置架构设计](./theme-design.md) | 语义化 CSS 变量令牌体系、Liquid Glass 拟态玻璃主题引擎、Tailwind v4 `.dark` 同步及 `settings.obox` 设置中心（含网络代理、AI 模型、安全与权限、Python `pip` 管理）。 |
| [05. Extension API 参考手册 (`@obox/api`)](./api-reference.md) | 完整 `obox` 扩展 SDK（`commands`、`window`、`workspace`、`permissions`、`extensions`、`env`、`l10n`、`apps`、`themes`、`net`、`ai`、`python`、`db`、`native`、`search`、内置 UI 组件库）及 Rust / Python SDK。 |
| [06. Python 3.14t / PyO3 与 Matplotlib WebAgg 架构](./python-runtime.md) | `python/3.14t` 内嵌运行时（预装 `numpy`/`pandas`/`matplotlib`/`paramiko`/`pip`）、Rust PyO3 中间件、`pip` 包管理与 Matplotlib WebAgg 原生渲染。 |
| [07. 安全沙箱、权限体系与运行时边界架构](./security-sandbox-architecture.md) | Node.js `node:vm` 隔离膜沙箱、iOS/Android 运行时权限体系、N-API 与 Python 安全边界分析、Rust N-API 异步文件操作、SSH/SFTP 远程选择器与窗口个性化定制。 |

## `electron-vite` 标准目录结构

```text
obox/
├── AGENTS.md                         # 仓库开发规范与安全基线
├── DESIGN.md                         # 扩展统一视觉设计规范
├── README.md                         # 项目总览与快速开始
├── electron.vite.config.ts           # electron-vite 三端构建配置 (main / preload / renderer + @obox/api 别名)
├── electron-builder.yml              # 安装包构建配置（extraFiles / extraResources）
├── scripts/
│   ├── stage-extensions.mjs          # 打包前脚本：将 author==="obox" 的开发扩展转为 build/extensions/{name}.obox
│   ├── pack-oix.mjs                  # 用户扩展 .oix 打包脚本（禁止打包系统扩展）
│   ├── setup-python-3.14t.mjs        # Python 3.14t embed 包与 numpy/pandas/matplotlib/paramiko/pip 预装脚本
│   ├── optimize-python-runtime.mjs   # Python 运行时裁剪（保留 pip 所需 dist-info）
│   └── build-py-lib.mjs              # Rust PyO3 libs/py 编译脚本（产物 libs/py/dist/obox_py.pyd）
├── python/
│   ├── 3.14t/                        # Python 3.14t Free-Threaded embed 运行时（含 numpy/pandas/matplotlib/paramiko/pip）
│   └── obox_ext_sdk.py               # Python 扩展 SDK（含 net / ai / python.list_packages）
├── libs/
│   ├── py/                           # Rust + PyO3 本地库（obox_py.pyd）
│   ├── ext-sdk/                      # Rust 扩展 SDK（含 net / ai / python）
│   └── ext-host/                     # Rust 原生动态库加载器与本机环回桥客户端
├── extensions/                       # 仅保留三个系统扩展
│   ├── apps/                         # [系统扩展 author:obox] 应用中心
│   ├── extensions/                   # [系统扩展 author:obox] 扩展管理
│   └── settings/                     # [系统扩展 author:obox] 系统设置（含代理、AI 模型、Python pip 管理与核心主题）
├── .agents/
│   └── skills/                       # 扩展开发全套 Agent Skills
│       ├── obox-extension-dev/
│       ├── obox-ui-design/
│       ├── obox-rust-extension/
│       ├── obox-python-extension/
│       └── obox-theme-extension/
├── src/
│   ├── main/
│   │   ├── index.ts                  # Electron 主进程引导入口
│   │   ├── system/netProxy.ts        # 全局 HTTP/HTTPS/SOCKS5 代理、strictSSL 与 bypass 引擎
│   │   ├── system/aiService.ts       # 单轮 OpenAI/Anthropic AI 服务（支持图片上传与模型自动获取）
│   │   ├── system/fsGuard.ts         # 扩展 workspace.fs 目录隔离与越界按次弹窗授权守卫
│   │   ├── system/internalBridge.ts  # 仅监听 127.0.0.1 的鉴权环回桥（含 /fs/authorize 供 Rust/Python SDK 调用）
│   │   ├── python/pyRuntime.ts       # Python 3.14t + pip 包管理 + obox_py.pyd 主进程桥接
│   │   ├── extensions/               # 磁盘扫描与 .oix 安全安装器
│   │   ├── windows/                  # 独立子窗体与透明快捷搜索窗体 (`#launcher`)
│   │   └── ipc/                      # IPC 分模块注册
│   ├── preload/                      # Preload 安全桥接脚本与类型声明
│   └── renderer/src/                 # React 桌面外壳与 @obox/api SDK
└── docs/                             # 完整设计文档
```
