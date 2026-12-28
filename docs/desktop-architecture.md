# obox 桌面程序架构设计 (Desktop Architecture)

## 1. 基于 `electron-vite` 的三端分层

obox 严格遵循 [electron-vite](https://electron-vite.org/guide/) 的官方三端目录结构（`src/main`、`src/preload`、`src/renderer`），并结合根目录开发扩展 `extensions/{扩展名}` 与安装态双目录模型实现宿主外壳与业务扩展的彻底解耦：

```text
┌──────────────────────────────────────────────────────────────────────┐
│              src/main/index.ts (Electron Main Process)               │
│  - BrowserWindow (title: 'obox', frame: false, titleBarStyle: hidden)│
│  - Window IPC: minimize / toggle-maximize / close / toggle-pin       │
│  - Extensions Scanner:                                               │
│      开发态 → <cwd>/extensions/{name} (目录名不含作者)               │
│      系统扩展 (author==="obox") → <obox安装目录>/extensions/{name}.obox│
│      用户扩展 (author!=="obox") → ~/obox/extensions/{name}.{author}  │
│      热监测 → fs.watch(~/obox/extensions) + 安装落盘 IPC             │
└────────────────────────────────▲─────────────────────────────────────┘
                                 │ contextBridge (contextIsolation: true)
                                 │ src/preload/index.ts → window.electronAPI
┌────────────────────────────────▼─────────────────────────────────────┐
│          src/renderer/src/ (React + Tailwind CSS Renderer)           │
│  - App.tsx 仅负责桌面外壳布局，不硬编码任何业务页面                   │
│  - Top:    自绘无边框标题栏 (TitleBar)                               │
│  - Middle: 纯图标左侧导航栏 (ActivityBar) + 右侧内容展示区 (Main)    │
│  - Bottom: 可扩展状态栏 (StatusBar)                                  │
│  - 右侧内容区动态渲染 apps / extensions / settings 等系统扩展视图    │
└──────────────────────────────────────────────────────────────────────┘
```

## 2. 禁止系统标题栏与自绘标题栏

1. **主进程设置 (`src/main/index.ts`)**：`frame: false`、`titleBarStyle: 'hidden'`，并开启 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。
2. **自绘标题栏 (`src/renderer/src/components/TitleBar.tsx`)**：
   - 空白区应用 `.electron-drag` 支持原生窗口拖拽与双击最大化；
   - 交互区应用 `.electron-no-drag`，包含品牌标识与视图面包屑、全局命令面板入口（`Ctrl+K`）、置顶/最小化/最大化/关闭四个窗口控制按钮。

## 3. 上中下三段式结构与交互约束

| 区域 | 尺寸 | 行为规范 |
| :--- | :--- | :--- |
| **顶部 TitleBar** | `40px` (`h-10`) | 自绘标题栏与窗口控制。 |
| **中部左 ActivityBar** | `48px` (`w-12`) | **纯图标显示**，鼠标悬停延迟显示名称 Tooltip；**严格禁止通过左侧导航栏弹出独立窗体或模态框**，点击任意导航栏图标（无论是系统视图还是应用快捷图标）均**直接在右侧内容栏中内嵌渲染**。 |
| **中部右 Content Area** | `flex-1` | 承载当前激活的系统扩展视图（`apps.obox` / `extensions.obox` / `settings.obox`）或由左侧导航直接打开的微前端应用。 |
| **底部 StatusBar** | `28px` (`h-7`) | 渲染 `statusBar` 注册点组件、活跃扩展统计、最小化浮窗恢复入口、主题与语言快捷切换。 |

## 4. 微前端应用容器规范

- **从左侧导航栏点击**：强制 `embedded` 模式，直接在右侧内容展示区打开，顶部工具条可随时返回应用列表或手动分离为独立窗体/模态框。
- **从应用中心 (`apps.obox`) 点击**：按用户在设置中配置的默认方式打开（独立浮窗 `window` / 居中模态框 `modal` / 右侧内嵌 `embedded`），且每个应用卡片均提供三种模式的直达快捷按钮。
- **沙箱隔离**：来自扩展目录的 HTML/JS 或远程 URL 微前端运行在 `SandboxMicroApp` 隔离 `iframe` 内，仅通过结构化 `postMessage`（`obox:theme`、`obox:i18n`）与宿主通信。

## 5. 共用图标、系统托盘与关闭保留快速命令输入栏

1. **共用品牌图标**：
   - 主程序图标（`resources/icon.png`，512×512）用于 Electron 主窗口、macOS Dock、Windows/Linux 任务栏及 `electron-builder.yml` 安装包；
   - 托盘图标（`resources/tray-icon.png`，32×32）由 `src/main/assets/iconResolver.ts` 统一解析并挂载至系统托盘；
   - 渲染层使用 `src/assets/images/obox_icon.png`（`OboxBrandIcon`）保持标题栏、快速命令栏、托盘与 favicon 视觉一致。
2. **系统托盘 (`src/main/tray/trayManager.ts`)**：
   - 常驻操作系统托盘区，左键单击恢复主窗口；
   - 右键菜单提供「打开 obox 主窗口」、「快速命令输入栏 (Ctrl+K)」、「退出 obox」三项操作（仅点击「退出 obox」才会真正退出主进程）。
3. **关闭切换为纯输入命令栏 (`src/main/windows/launcherWindowManager.ts` & `QuickLauncherBar.tsx`)**：
   - 点击主窗口关闭按钮（`X`）时，主进程拦截 `close` 事件，隐藏主窗口并弹出置顶无边框透明的 `#launcher` 窗体（初始尺寸 `620×68`，仅显示输入框与恢复主窗口按钮）；
   - 输入关键词、按 `↓` 或 `Ctrl+K` 时动态展开命令候选列表并自动调整窗体高度，底层与 `CommandPalette` 共享 `usePaletteActions()` 引擎，支持打开微前端应用、切换系统视图、切换主题、切换语言及所有已注册扩展命令，与主界面 `Ctrl+K` 功能完全一致；
   - 执行命令后通过 `launcher:dispatch-action` IPC 通知主窗口执行并在需要时自动恢复主窗口。

## 6. `obox://` 操作系统协议与主进程文件系统守卫

1. **`obox://` 自定义协议 (`src/main/index.ts` & `src/shared/protocolUrl.ts`)**：
   - 启动时通过 `app.setAsDefaultProtocolClient('obox')` 注册系统级协议，并通过 `electron-builder.yml` 声明 `protocols` 打包配置；
   - 同时处理冷启动命令行参数（Windows / Linux）、运行态 `second-instance` 事件以及 macOS `open-url` 事件；主进程解析并暂存合法链接，通过 `protocol:url` / `protocol:consume-pending` IPC 交付渲染层按扩展归属安全路由至目标命令。
2. **主进程文件系统守卫 (`src/main/system/fsGuard.ts` & `internalBridge.ts`)**：
   - 所有 `fs:*` IPC 处理器及环回桥 `POST /fs/authorize`（要求 `X-Obox-Bridge-Token` 鉴权）均由 `createExtensionFsGuard` 统一把关；
   - 通过深度祖先 `fs.realpathSync` 解析规范路径并比对扩展自身目录与 `~/obox/storage/{extensionId}` 边界，越界操作通过串行化的 `dialog.showMessageBox` 逐次请求用户授权（绝不缓存）。


