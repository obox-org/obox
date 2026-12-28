# obox 扩展式框架与系统/用户扩展目录规范

## 1. 目录命名与系统/用户扩展分流规范

obox 严格区分**开发态目录名**与**打包/安装态目录名**，并以 `manifest.json` 中的 `author` 字段作为系统扩展与用户扩展的唯一判定依据：

| 维度 | 开发态 (源码仓库) | 打包/安装态 (运行环境) |
| :--- | :--- | :--- |
| **目录名格式** | `{扩展名}`（**不加作者后缀**） | `{扩展名}.{author}`（打包与安装时自动拼接作者名） |
| **系统扩展 (`author === "obox"`)** | `./extensions/{扩展名}` | `<obox安装目录>/extensions/{扩展名}.obox` |
| **用户扩展 (`author !== "obox"`)** | 独立仓库，例如 [file-search](https://github.com/obox-org/file-search) | `~/obox/extensions/{扩展名}.{author}` |

### 1.1 开发目录结构（项目根目录 `extensions/`）

```text
extensions/
├── apps/                  # 系统扩展 (author: obox, locked: true) → 打包为 <obox>/extensions/apps.obox
├── extensions/            # 系统扩展 (author: obox, locked: true) → 打包为 <obox>/extensions/extensions.obox
└── settings/              # 系统扩展 (author: obox, locked: true) → 打包为 <obox>/extensions/settings.obox
```

### 1.2 安装包打包与安装落盘策略

1. **打包前置脚本 (`scripts/stage-extensions.mjs`)**：
   - 执行 `npm run stage:extensions`（已串联到 `package:win` / `package:mac` / `package:linux`）；
   - 扫描开发目录 `./extensions/{扩展名}`，读取 `manifest.json` 的 `author`：
     - 仅将 **`author === "obox"` 的系统扩展**复制到 `build/extensions/{扩展名}.obox`；
     - `author !== "obox"` 的用户扩展**不打入安装包系统目录**，从独立仓库的发布页下载 `.oix` 并通过桌面端安装到 `~/obox/extensions/{扩展名}.{author}`。
2. **`electron-builder.yml` 配置**：
   ```yaml
   appId: com.obox.desktop
   productName: obox
   extraFiles:
     - from: build/extensions
       to: extensions
       filter:
         - '**/*'
   ```
   - Windows / Linux 安装后直接位于 `<obox安装目录>/extensions/{扩展名}.obox`；
   - macOS 位于 `obox.app/Contents/extensions/{扩展名}.obox`。
3. **主进程运行时扫描 (`src/main/index.ts`)**：
   - **开发态 (`!app.isPackaged`)**：扫描 `<projectRoot>/extensions`（按 `author` 自动分类）+ `~/obox/extensions`；
   - **生产态 (`app.isPackaged`)**：扫描 `<obox安装目录>/extensions`（系统扩展 `{扩展名}.obox`）+ `~/obox/extensions`（用户扩展 `{扩展名}.{author}`），并对 `~/obox/extensions` 建立 `fs.watch` 热重载监听；
   - **本地 `.oix` 扩展包安装（无在线下载/商店）**：
     - 应用中心与扩展管理均**不提供在线下载或扩展市场**，仅允许通过本地 `.oix`（ZIP 格式）扩展包进行安装；
     - 可通过 `npm run pack:oix -- <extensionName>` 将用户扩展打包为 `dist-oix/{name}.{author}-{version}.oix`；
     - 安装入口（`extensions:pick-and-install-oix` / `extensions:install-oix-buffer`）在渲染层与 Electron 主进程**双重强制校验**：仅允许安装用户扩展（`author !== "obox"`），自动校验防路径穿越后解压至 `~/obox/extensions/{扩展名}.{author}/`；任何 `author === "obox"`、ID 以 `.obox` 结尾或声明 `system` / `locked` 的系统扩展包均会被严格拒绝安装。

## 2. 声明式注册点 (Contribution Points) 与零修改核心开发

新增扩展只需在 `./extensions/{扩展名}/` 目录下创建 `manifest.json` 与对应源码/资源文件，**无需修改 `src/` 下的任何 obox 核心代码**。所有扩展统一通过 `@obox/api` 导入宿主能力，详见 [Extension API 参考手册](./api-reference.md)。

每个 `manifest.json` 通过 `contributes` 字段与可选 `main` 入口向 obox 宿主声明能力：

1. **`contributes.activityBar`**：在左侧纯图标导航栏注册图标（支持内置图标名、Emoji 或 `data:image/` / `https://` 图片地址）、`title`（悬停名称）、排序 `order`、上下分区 `position` 与目标 `actionType: "view" | "app"`。点击任意左侧图标均在右侧内容区直接显示。
2. **`contributes.views`**：供系统或自定义扩展注册右侧主工作区视图模块（如 `entry: "src/AppsView.tsx"`），`extensionModuleRegistry.ts` 通过通用 Glob 自动解析 `./extensions/*/src/**/*.{ts,tsx}`，同时兼容开发目录名（`apps`）与打包目录名（`apps.obox`）。
3. **`contributes.commands`**：向全局命令面板与 `obox.commands` 注册自定义命令。
4. **`contributes.statusBar`**：在底部状态栏注册左/右对齐组件（`alignment`、`priority`、任意内置或扩展命令 `command` + `commandArgs`，或自定义 `widgetEntry`）。
5. **`contributes.apps`**：向应用中心注册微前端工具（支持 React 模块 `*.tsx`、本地沙箱 `index.html` 或远程 `remoteUrl`；HTML 沙箱自动注入 `window.obox` RPC 桥）。
6. **`contributes.themes`**：向设置中心注册暗色/浅色主题令牌集（`ThemeTokens`）。
7. **`contributes.settings`**：声明扩展专属设置项（`boolean` / `string` / `number` / `select`），设置中心自动渲染控件并与 `obox.workspace.getConfiguration()` 双向同步。
8. **`main` 激活入口（与 VS Code 一致）**：配置 `"main": "src/extension.ts"` 后，扩展启用时宿主自动执行 `activate(context, obox)`，禁用或卸载时自动清理 `context.subscriptions` 并执行 `deactivate()`。

## 3. 动态扫描、解析与生命周期流水线

```text
[Electron Main IPC / Vite Glob / 本地目录选择器]
   │ 1. 扫描系统扩展目录与 ~/obox/extensions，收集 manifest.json、HTML 入口与 i18n/*.json
   ▼
[安全路径校验]
   │ 2. path.resolve 校验入口文件严格位于当前扩展目录内，杜绝路径穿越
   ▼
[Manifest 解析与分类 (src/renderer/src/core/pluginLoader.ts)]
   │ 3. 按 author === "obox" 判定系统扩展 vs 用户扩展；展开 %key% 多语言词条；计算安装路径
   ▼
[ExtensionHost 响应式注册表 & @obox/api 运行时]
   │ 4. 核心系统扩展 (locked: true) 强制锁定启用；对声明 main 的启用扩展自动执行 activate(context, obox)
   ▼
[UI 实时更新与多窗体调度]
      5. 导航栏、应用中心、命令面板、状态栏、设置中心（含扩展配置与主题）及独立新窗体实时同步
```

## 4. 扩展文件系统隔离与 `obox://` 深度链接规范

1. **`workspace.fs` 目录隔离与按次弹窗授权（全运行时统一执行）**：
   - 每个扩展通过 `obox.workspace.fs`（含 `readFile`、`writeFile`、`writeBase64File`、`stat`、`readDirectory`、`createDirectory`、`delete`）发起文件系统操作时，均会携带宿主绑定的 `extensionId` 并经过主进程守卫 `src/main/system/fsGuard.ts` 校验（Rust 原生扩展 `libs/ext-host` 与 Python 扩展 `python/obox_ext_sdk.py` 通过带令牌鉴权的本机环回接口 `POST /fs/authorize` 接入同一套守卫逻辑）。
   - **免弹窗白名单范围**：仅限该扩展自身的安装目录（`<extensionDir>`，包含 `<extensionDir>/storage/` 与 `<extensionDir>/data/`）以及其专属存储目录（`~/obox/storage/{extensionId}`）；内部基于真实路径（`realpath`）与目录分隔符边界严格校验，抵御 `..` 路径穿越、兄弟前缀目录仿冒与符号链接逃逸。
   - **外部目录按次授权**：任何访问或修改白名单外路径的请求（以及删除扩展根目录本身或未归属扩展 ID 的请求），都会弹出原生交互式授权对话框（默认聚焦“拒绝”），**每次操作均须用户重新确认，绝不缓存或记忆授权结果**。
2. **`obox://` 自定义协议与命令归属校验**：
   - 支持 `obox://{extensionName}.{author}/{command}[?key=value&...]` 深度链接，冷启动与运行态（`second-instance` / `open-url`）均由主进程接管并转发至渲染层 `useProtocolDeepLink`。
   - 宿主严格校验 `{command}` 必须属于目标扩展自身已注册或声明的命令（支持精确匹配或 `.{command}`/`:{command}` 后缀匹配），避免跨扩展命令越权触发。

