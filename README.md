# obox

**obox** 是一款基于 **Electron + electron-vite + React + Tailwind CSS + Rust + Python 3.14t** 构建的模块化扩展式桌面工具箱工作台。核心采用类 VS Code 扩展架构，支持 TypeScript/JavaScript、Rust 原生动态库与 Python (Nuitka `.pyd`/`.so`) 三种扩展运行时，并通过本地 `.oix` 包离线安装扩展。

---

## 核心特性

### 1. 扩展开发规范与 Agent Skills
- **[`AGENTS.md`](./AGENTS.md)**：面向 AI 编程助手与贡献者的仓库架构约束、安全基线、扩展运行时规范与发布清单。
- **[`DESIGN.md`](./DESIGN.md)**：面向全部 obox 扩展的统一视觉设计规范（语义化主题变量、排版与等宽数字、密度与留白、组件契约、WCAG 对比度、透明搜索窗与 Liquid Glass 主题契约）。
- **[`.agents/skills/`](./.agents/skills/)**：内置 5 套开箱即用的扩展开发 Skills：
  - `obox-extension-dev`：扩展清单 Schema、生命周期、`@obox/api` 全量参考与脚手架模板
  - `obox-ui-design`：扩展 UI 视觉走查与反同质化规范
  - `obox-rust-extension`：Rust `cdylib` + `obox-ext-sdk` 原生扩展开发指南
  - `obox-python-extension`：Python Nuitka `.pyd`/`.so` + `obox_ext_sdk` + Matplotlib WebAgg 指南
  - `obox-theme-extension`：主题与 iOS 27 Liquid Glass 拟态玻璃扩展开发指南

### 2. 内置 Python 3.14t 运行时、`pip`、`paramiko` 与 `nuitka`
- 内置免安装 **Python 3.14t (Free-Threaded)** 运行时，预装 `numpy`、`pandas`、`matplotlib`、`paramiko`（SSH/SFTP 及加密依赖）、**`nuitka`**（含 `ordered-set` 与 Python C 头文件/导入库）以及完整的 **`pip`** 包管理器。
- **支持通过 Nuitka 将 `.py` 编译为 `.pyd` / `.so`**：内置 `obox.python.compileToPyd(options)` 接口，直接调用内嵌 Python 的 `nuitka --module` 将 Python 源文件或包目录编译为原生 `.pyd`（Windows）/ `.so`（macOS/Linux）扩展模块。
- **支持调用 `.py` 与 `.pyd`/`.so` 并执行函数**：新增 `obox.python.callFile({ filePath, functionName, args?, kwargs?, reload? })` 与 `obox.python.runFile(filePath, options?)`，在 `@obox/api`、HTML/Vite 沙箱、`obox-ext-sdk` (Rust) 与 `obox_ext_sdk.py` (Python) 全端提供统一调用体验。
- **设置 → Python 环境**：支持直接查看内置 Python 中已安装的所有第三方库及版本，支持输入包名/版本约束在线执行 `pip install` 与 `pip uninstall`（自动应用全局代理配置与 SSL 设置）。

### 3. 全局网络代理（HTTP / HTTPS / SOCKS5）
- **设置 → 网络代理**：支持配置 `http://`、`https://`、`socks5://`、`socks5h://` 代理地址、**Strict SSL** 证书校验开关、**忽略代理地址（Bypass List，支持域名通配符与 IPv4 CIDR）** 以及一键连通性测试。
- 启用后由主进程代理引擎统一接管，**自动应用**于：
  - `obox.net.fetch(url, options)`（JS/TS、HTML 沙箱、Rust SDK、Python SDK）
  - `obox.ai.chat` / `obox.ai.listModels`
  - 内置 Python `pip` 包安装与卸载子进程
  - Electron Chromium 会话网络请求

### 4. AI 模型配置与单轮多模态接口 (`obox.ai`)
- **设置 → AI 模型**：
  - 支持 **OpenAI 兼容接口** 与 **Anthropic (Claude) 接口**。
  - **严格单轮对话**（不维护多轮会话历史），支持配置 **上下文长度 (Context Length)**、最大输出 Token、温度与默认系统提示词。
  - 模型选择支持 **自动获取模型列表**（当上游接口不支持 `/models` 时优雅提示并降级）与 **直接手动输入任意模型 ID**。
  - API Key 仅隔离保存在主进程内存，自动从扩展可读的 `workspace.getConfiguration` 中脱敏屏蔽。
- 扩展统一通过 `obox.ai.chat({ prompt, images?, systemPrompt?, model?, contextLength?, maxTokens?, temperature? })` 调用单轮对话，**支持图片上传**（Data URL、Base64 + MIME Type 或图片 URL），已完整覆盖 `@obox/api`、HTML 沙箱、`obox-ext-sdk` (Rust) 与 `obox_ext_sdk.py` (Python)。

### 5. 主题系统与 Liquid Glass 拟态玻璃引擎
- 支持通过主题扩展注册深色/浅色主题，原生支持 **`glass: true` 拟态玻璃光学渲染引擎**（`backdrop-filter` 磨砂模糊、饱和度增强、顶部高光边缘反射与光学渐变背景）。
- 官方仿 **iOS 27 拟态玻璃（Liquid Glass）** 主题扩展已在独立仓库发布：
  - **[`obox-org/theme-ios27-glass`](https://github.com/obox-org/theme-ios27-glass/releases)**（包含浅色与深色两套拟态玻璃主题，下载 `v1.0.0` `.oix` 即可安装）

### 6. 扩展运行时增强：数据目录保护、重启提示、右下角提醒与 Vite 前端
- **扩展数据目录保护 (`<extensionDir>/data/`)**：扩展的 SQLite3 数据库、缓存与日志统一存放在扩展目录内的 `data/` 子目录；升级或重新安装 `.oix` 扩展时严格保留 `data/` 目录不被删除。
- **安装重启状态检测**：安装或更新需要重启生效的扩展（如已加载的 Rust/Python 原生扩展更新或声明 `requiresRestart: true`）时，扩展管理界面自动在列表与详情页显示「重启应用」按钮并支持一键重启；列表中的「已启用」状态统一右对齐展示。
- **右下角桌面提醒 API (`obox.window.showNotification`)**：支持透明无边框桌面右下角弹窗提醒，既支持**固定结构化格式**（标题、副标题、正文、语气色条、操作按钮），也支持**自定义 HTML 界面**（`customHtml` + `window.oboxNotification` 交互桥），已在 `@obox/api`、HTML/Vite 沙箱、Rust SDK 与 Python SDK 全量支持。
- **Vite 编译前端支持**：微应用扩展可直接用 Vue 3 / React / Svelte + Vite 编译输出 `dist/`（`entry: "dist/index.html"`），加载时由本机环回静态资源服务自动加载 `dist/assets/*.js`、`*.css` 等全部静态资源，并自动注入 `window.obox` 与 `--wb-*` 主题变量。

### 7. 内置超低内存 Web 服务系统扩展 (`web.obox`)
- 集成于 `extensions/web/`（打包为 `web.obox`），**仅显示在底部状态栏**，点击一键启动、再次点击立即关闭并回收连接与内存，图标颜色随状态切换（已停止/运行中/切换中/异常），鼠标悬停可查看当前状态与监听地址。
- **设置 → Web 服务**：支持自定义监听 `Host`（默认 `127.0.0.1`，可设为 `0.0.0.0`）与端口（默认 `18080`）。
- 浏览器访问后可将全部已启用的微前端应用改为**网页模态框**打开，所有业务调用（SQLite3、内置 Python、代理网络请求、单轮 AI、原生 Rust/Python 扩展命令、桌面提醒等）均由 Electron 后台主进程执行，并提供会话令牌与同源校验保护。

### 8. 极致内存控制与三端扩展生态
- 严格限制 V8 堆内存上限、启用独立窗口复用、离屏图片/Canvas 释放、状态缓存裁剪与长列表虚拟化。
- 独立无边框透明快捷搜索窗（`#launcher`），支持可插拔搜索提供者与微应用扩展：
  - 待办微应用（Rust + Vue 3 + Vite + SQLite3）：[`obox-org/todo`](https://github.com/obox-org/todo/releases)
  - 文件搜索：[`obox-org/file-search`](https://github.com/obox-org/file-search/releases)
  - 应用查找：[`obox-org/app-search`](https://github.com/obox-org/app-search/releases)
  - Matplotlib 示例扩展：[`matplotlib-examples-node`](https://github.com/obox-org/matplotlib-examples-node) / [`matplotlib-examples-py`](https://github.com/obox-org/matplotlib-examples-py) / [`matplotlib-examples-rust`](https://github.com/obox-org/matplotlib-examples-rust)

---

## 快速开始

```bash
# 安装依赖
npm install

# （可选）拉取并配置内置 Python 3.14t + numpy/pandas/matplotlib/paramiko/nuitka/pip
npm run setup:python

# 启动桌面开发环境
npm run dev

# 类型检查与构建
npm run lint
npm run build
```

## 目录说明

- `extensions/`：仅包含四个核心系统扩展（`apps`、`extensions`、`settings`、`web`，`author: "obox"`）；所有用户扩展通过独立仓库开发并打包为 `.oix` 安装至 `~/obox/extensions/`。
- `src/main/`：Electron 主进程（窗口、托盘、代理引擎 `netProxy.ts`、单轮 AI 服务 `aiService.ts`、Python 3.14t + `pip` 桥接 `pyRuntime.ts`、内置 Web 服务 `webServer.ts`、本机环回鉴权桥 `internalBridge.ts`）。
- `src/renderer/src/api/`：`@obox/api` 完整前端扩展 SDK。
- `libs/ext-sdk/` & `libs/ext-host/`：Rust 扩展 SDK 与原生宿主动态库加载器。
- `python/obox_ext_sdk.py`：Python 扩展 SDK。
- `docs/`：完整架构设计文档，见 [`docs/README.md`](./docs/README.md)。
