# obox Extension API 参考手册 (`@obox/api`)

**obox** 提供与 **VS Code Extension API** 对齐的扩展编程接口（`@obox/api`），并针对桌面工具箱场景额外增强了**多窗体管理 API (`obox.window.openWindow`)**、微前端应用调度 (`obox.apps`) 与主题切换 (`obox.themes`)。

所有扩展只需在项目根目录的 `extensions/<扩展名>/` 下开发并从 `@obox/api` 导入接口，**完全不需要修改 `obox` 本体代码 (`src/`)**。

---

## 1. 零修改核心开发指南 (Zero-Touch Extension Development)

新增扩展只需在 `extensions/<扩展名>/` 目录中创建文件，宿主会在启动或热扫描时自动发现并加载：

| 扩展类型 | 所需文件 | 宿主自动接管能力 |
| :--- | :--- | :--- |
| **纯主题扩展** | `manifest.json` | 自动注册到设置中心主题列表并实时生效 |
| **HTML 沙箱微前端** | `manifest.json` + `index.html` (+ `i18n/*.json`) | 自动注入 `window.obox` RPC 桥、同步 CSS 主题令牌与多语言消息 |
| **React 微前端工具** | `manifest.json` + `src/MyApp.tsx` | 通过 Vite Glob 自动按需解析组件，直接 `import { obox, useObox } from '@obox/api'` |
| **生命周期命令扩展** | `manifest.json` (`"main": "src/extension.ts"`) + `src/extension.ts` | 启用时自动调用 `activate(context, obox)`，禁用/卸载时自动释放 `context.subscriptions` 并调用 `deactivate()` |

### 1.1 VS Code 风格生命周期入口示例 (`extensions/my-tool/src/extension.ts`)

与 VS Code 一致，支持 `import * as obox from '@obox/api'` 或按命名空间解构导入，通过 `activate(context)` 获取隔离上下文，并将所有 `DisposableLike` 推入 `context.subscriptions` 自动回收：

```ts
import * as obox from '@obox/api';

export function activate(context: obox.ExtensionContext) {
  // 1. 注册自定义命令（同步出现在 Ctrl/Cmd+K 命令面板）
  const cmd = obox.commands.registerCommand('myTool.openPreview', async () => {
    const keyword = await obox.window.showInputBox({
      title: 'Quick Preview',
      placeHolder: 'Enter a URL or note...',
    });
    if (!keyword) return;

    await context.globalState.update('lastKeyword', keyword);
    context.logger.info('Opening preview window', { keyword });

    // 2. 打开独立新窗体（Electron 下为原生 BrowserWindow，浏览器预览下自动降级为工作台浮动窗体）
    const win = await obox.window.openWindow({
      title: `Preview: ${keyword}`,
      width: 900,
      height: 620,
      target: 'native',
      html: `<!doctype html><html><body style="padding:20px;font-family:sans-serif;"><h2>${keyword}</h2></body></html>`,
    });

    win.onDidClose(() => {
      obox.window.showInformationMessage('Preview window closed.');
    });
  });

  // 3. 动态创建状态栏项
  const item = obox.window.createStatusBarItem(obox.StatusBarAlignment.Right, 50);
  item.text = 'My Tool';
  item.tooltip = 'Click to open preview window';
  item.command = 'myTool.openPreview';
  item.show();

  context.subscriptions.push(cmd, item);
}

export function deactivate() {
  // 可选清理逻辑；context.subscriptions 中的所有 Disposable 均会自动 dispose
}
```

### 1.2 在 React 微前端组件中使用 (`useExtensionContext` + `@obox/api`)

每个挂载的 React 微前端和视图都会自动包裹 `ExtensionContextProvider` 并注入 `props.context`，可随时调用 `useExtensionContext()` 访问该扩展专属的 `globalState`、`secrets`、`l10n`、`extensionUri`、`logger`：

```tsx
import {
  useExtensionContext,
  window as oboxWindow,
  type MicroAppProps,
} from '@obox/api';

export default function MyToolApp({ close }: MicroAppProps) {
  const context = useExtensionContext();

  const handlePopout = async () => {
    await oboxWindow.openWindow({
      id: `${context.extensionId}.popout`,
      title: 'Detached Tool Window',
      appId: 'my-tool-app',
      width: 920,
      height: 640,
      target: 'native',
    });
  };

  return (
    <div>
      <button onClick={() => void handlePopout()}>Pop Out Window</button>
      <button onClick={close}>Close</button>
    </div>
  );
}
```

---

## 2. 核心命名空间与上下文总览 (与 VS Code 对齐)

### 2.0 `ExtensionContext`（与 `vscode.ExtensionContext` 对齐）

通过 `activate(context)`、`MicroAppProps.context` 或 `useExtensionContext()` 获取：

- **身份与路径**：`extensionId`、`extensionName`、`author`、`isSystem`、`extensionPath`、`extensionUri`（`Uri` 实例）、`asAbsolutePath(relativePath)`、`extensionMode`（`Production | Development | Test`）、`extension`（`ExtensionInfo`）。
- **生命周期管理**：`subscriptions: DisposableLike[]`（禁用或卸载扩展时自动逐个释放）。
- **隔离持久化与日志**：`globalState`（含 `setKeysForSync`）、`secrets`（`SecretStorage`）、`globalStoragePath` / `globalStorageUri`、`logPath` / `logUri`、`logger`（作用域日志器）。
- **扩展多语言**：`l10n`（优先从该扩展自身 `i18n/<locale>.json` 解析词条）。

### 2.1 `obox.commands`

| 方法 | 说明 |
| :--- | :--- |
| `registerCommand(command, callback)` | 注册命令处理器，返回 `DisposableLike`。 |
| `executeCommand<T>(command, ...args)` | 执行内置命令或扩展自定义命令。 |
| `getCommands(filterInternal?)` | 获取所有已注册命令 ID 列表。 |

**内置核心命令**：
- `obox.openApp` `(appId, mode?)` — 打开微前端应用
- `obox.openView` `(viewId)` — 切换右侧主工作区视图
- `obox.openSettings` `(section?)` — 打开设置中心指定分类
- `obox.openWindow` `(options)` — 打开独立新窗体
- `obox.closeWindow` `(windowId)` — 关闭指定窗体
- `obox.cycleLocale` `()` — 循环切换界面语言
- `obox.setTheme` `(themeId)` — 切换工作台主题
- `obox.rescanExtensions` `()` — 重新扫描本地扩展目录

### 2.2 `obox.window`（含新增打开新窗体 API）

#### 独立新窗体管理（obox 扩展增强）

| API | 说明 |
| :--- | :--- |
| `openWindow(options: OpenNewWindowOptions): Promise<OboxWindowHandle>` | **打开独立新窗体**。支持加载注册应用 (`appId`)、安全网页 (`url`) 或内联页面 (`html`)。支持 `target: 'native' \| 'floating' \| 'modal' \| 'embedded'`；Electron 桌面端默认创建原生 `BrowserWindow`，浏览器预览环境自动降级为工作台内浮动窗体。若提供相同 `id` 且窗体已打开，则直接聚焦复用。 |
| `createWindow(options)` | `openWindow` 的语义别名。 |
| `getOpenWindows()` | 返回当前所有由 API 打开的 `OboxWindowHandle[]`。 |
| `closeWindow(windowId)` | 关闭指定 ID 的新窗体。 |
| `onDidOpenWindow` / `onDidCloseWindow` | 监听新窗体的创建与关闭事件。 |

`OboxWindowHandle` 句柄方法：`close()`、`focus()`、`minimize()`、`maximize()`、`center()`、`setTitle(title)`、`setAlwaysOnTop(flag, level?)`、`setOpacity(opacity)`、`flashFrame(flag)`、`customize(patch)`、`postMessage(message)`、`onDidClose`。

#### 个性化窗口定制与远程 SSH/SFTP 选择器（新增）

| API | 说明 |
| :--- | :--- |
| `customizeCurrentWindow(patch: WindowCustomizationOptions)` | 动态修改当前扩展窗体外观与行为：`opacity`、`backgroundColor`、`backgroundMaterial`（`none` / `mica` / `acrylic` / `tabbed`）、`vibrancy`、`roundedCorners`、`hasShadow`、`titleBarStyle`、`titleBarOverlay`、`accentColor`、`borderColor`、`cornerRadius`、`alwaysOnTopLevel`、`contentProtection`、`skipTaskbar`、`movable`、`minimizable`、`maximizable`、`closable`、`maxWidth`、`maxHeight`、`ignoreMouseEvents`、`ignoreMouseForward`（受 `obox.permission.WINDOW_CUSTOMIZE` 权限保护）。 |
| `showRemoteOpenDialog(options: RemoteOpenDialogOptions)` | 打开模拟 Windows 资源管理器的 **SSH/SFTP 远程文件选择器**（支持密码/私钥认证、面包屑路径、前进/后退、隐藏文件、搜索过滤、排序、新建远程目录及单选/多选；受 `obox.permission.SSH_SFTP` 权限保护）。 |
| `showRemoteDirectoryDialog(options: RemoteDirectoryDialogOptions)` | 打开模拟 Windows 资源管理器的 **SSH/SFTP 远程目录选择器**。 |

#### 与 VS Code 对齐的交互与 UI API

| API | 说明 |
| :--- | :--- |
| `showInformationMessage(msg, ...items)` / `showWarningMessage` / `showErrorMessage` | 弹出通知提示并支持可选交互按钮，返回用户点击的按钮文本。 |
| `setStatusBarMessage(text, hideAfterTimeout?)` | 在状态栏显示临时状态消息，返回 `DisposableLike`。 |
| `showQuickPick(items, options?)` | 打开类 VS Code 顶部快速选择列表，返回选中项。 |
| `showInputBox(options?)` | 打开类 VS Code 顶部输入框，支持密码遮罩与实时 `validateInput`。 |
| `withProgress(options, task)` | 展示右下角任务进度通知卡片，支持进度百分比 `report({ message, increment })` 与 `CancellationToken` 取消。 |
| `showOpenDialog(options?)` / `showSaveDialog(options?)` | 调用 Electron 原生系统文件/目录选择或保存对话框。 |
| `createStatusBarItem(alignment?, priority?)` | 动态创建并控制状态栏项（`text`、`tooltip`、`icon`、`command`、`show()`、`hide()`、`dispose()`）。 |
| `createOutputChannel(name)` | 创建命名输出通道用于日志收集与排查。 |
| `createWebviewPanel(viewType, title, options?)` | 创建 Webview 面板并支持动态更新 `html` 与 `postMessage`。 |
| `activeColorTheme` / `onDidChangeActiveColorTheme` | 获取或监听当前颜色主题（`id`、`kind: Light \| Dark`、`tokens`）。 |
| `state` / `onDidChangeWindowState` | 获取或监听主窗口焦点、最大化与置顶状态。 |

### 2.3 `obox.workspace`

| API | 说明 |
| :--- | :--- |
| `getConfiguration(section?)` | 返回 `WorkspaceConfiguration`（`get`、`has`、`inspect`、`update`），读写全局或扩展自定义配置项。 |
| `onDidChangeConfiguration` | 监听配置变更事件（提供 `e.affectsConfiguration(section)`）。 |
| `fs` | 异步文件系统接口（底层由 Rust N-API `AsyncTask` 非阻塞加速，兼容 `string` 与 `Uri`）：`readFile`、`writeFile`、`stat`、`readDirectory`、`createDirectory`、`copy`、`move`、`delete`。**受主进程目录隔离与权限体系保护**：扩展默认仅可直接操作自身扩展目录（含 `storage/`、`data/`）与专属存储目录（`~/obox/storage/{extensionId}`）而无需弹窗；访问或修改范围外的任何路径须经 `obox.permission.FS_READ` / `FS_WRITE` 授权。 |
| `extensionsPath` / `userExtensionsPath` | 获取当前系统扩展目录与用户扩展目录 (`~/obox/extensions`) 路径。 |

### 2.3.1 `obox.permissions`（仿 iOS / Android 运行时权限注册与申请）

| API | 说明 |
| :--- | :--- |
| `registerPermission(def)` | 仿 Android 动态注册自定义权限（不可覆盖内置 15 项 `OBOX_PERMISSIONS` 或其他扩展注册的权限，默认模式强制收敛至 `ask`/`deny`）。 |
| `checkPermission(permission)` | 查询指定权限当前状态（`status`、`mode`、`granted`、`implicit`）。 |
| `requestPermission(permission, rationale?)` | 向用户发起单项权限弹窗申请（支持「始终允许 / 仅本次使用允许 / 仅本次允许 / 拒绝」）。 |
| `requestPermissions(permissions[], rationale?)` | 一次性批量申请多项权限，返回 `{ allGranted, results }`。 |
| `shouldShowRequestPermissionRationale(permission)` | 判断是否应先向用户解释权限用途。 |
| `getGrantedPermissions()` | 返回当前扩展已获授的权限 ID 列表。 |
| `listDefinitions()` | 返回所有内置与自定义权限定义。 |

### 2.3.2 `@obox/api` 内置可复用 UI 组件库

所有遵循 `/DESIGN.md` 规范的 React 扩展可直接从 `@obox/api` 导入 19 个内置语义化组件（自动适配浅色、深色与 Liquid Glass 主题）：
`OboxButton`、`OboxInput`、`OboxSearchInput`、`OboxSelect`、`OboxSwitch`、`OboxCheckbox`、`OboxModal`、`OboxTabs`、`OboxPanel`、`OboxStatCard`、`OboxEmptyState`、`OboxBanner`、`OboxStatusTag`、`OboxBreadcrumb`、`OboxDataTable`、`OboxTreeView`、`OboxSplitPane`、`OboxToolbar`、`OboxSpinner`。

### 2.4 `obox.extensions`

| API | 说明 |
| :--- | :--- |
| `all` | 返回所有已发现扩展的 `ExtensionInfo[]`（含 `id`、`extensionName`、`author`、`isSystem`、`extensionPath`、`extensionUri`、`isActive`、`packageJSON`、`exports`）。 |
| `getExtension<T>(extensionId)` | 按扩展 ID 获取指定扩展信息与导出对象。 |
| `onDidChange` | 监听扩展安装、卸载、启用/禁用或热扫描变更。 |
| `rescan()` | 触发本地扩展目录重新扫描。 |

### 2.5 `obox.env`

| API | 说明 |
| :--- | :--- |
| `appName` / `language` / `platform` / `isElectron` / `machineId` / `sessionId` | 运行时环境元信息。 |
| `clipboard.readText()` / `clipboard.writeText(value)` | 系统剪贴板读写（优先使用 Electron 原生剪贴板 IPC）。 |
| `openExternal(uri)` | 使用系统默认浏览器安全打开 `http://`、`https://` 或 `mailto:` 链接。 |
| `onDidChangeLanguage` | 监听全局语言切换事件。 |

### 2.6 `obox.l10n`

| API | 说明 |
| :--- | :--- |
| `locale` / `bundle` | 当前语言代码与当前作用域语言包。 |
| `t(message, ...args)` / `t({ message, args })` | 翻译文本并插值 `{0}` / `{key}` 参数；`ExtensionContext.l10n` 会自动优先查找该扩展自身的 `i18n/<locale>.json`。 |

### 2.7 `obox.apps` & `obox.themes`（工具箱专属命名空间）

- **`obox.apps`**：`getAll()`、`open(appId, mode?)`、`pin(appId)`、`unpin(appId)`、`onDidChangeApps`。
- **`obox.themes`**：`getAll()`、`getActiveTheme()`、`setTheme(themeId)`、`onDidChangeTheme`。

### 2.8 通用原语类 (`Uri` / `ThemeIcon` / `Disposable` / `EventEmitter` / `CancellationTokenSource`)

均直接由 `@obox/api` 导出，与 VS Code 同名原语语义一致。

### 2.9 `obox://` 自定义协议深度链接

obox 已向操作系统注册 `obox://` 协议，支持从外部应用、系统快捷方式、桌面通知或浏览器直接触发指定扩展已注册的命令：

```text
obox://{extensionName}.{author}/{command}[?key=value&...]
```

例如：`obox://word-memory.chenzhi/study` 或 `obox://word-memory.chenzhi/lexicon?q=abandon`。

- **严格归属校验**：宿主仅在目标扩展自身注册或声明的命令集合中解析 `{command}`（支持精确匹配、忽略大小写匹配以及 `.{command}` / `:{command}` 后缀匹配，例如 `/study` 匹配 `wordMemory.study`），防止跨扩展误调或越权调用。
- **冷启动与参数透传**：若调用链接时 obox 尚未启动，主进程会先暂存协议 URL，待扩展扫描与激活完成后自动执行；查询参数会合并为首参对象 `{ ...params, __oboxProtocol: { url, extensionId, command, params } }` 传递给命令处理器。
- **已打开微前端实时跳转**：当命令调用 `obox.apps.open(appId)` 聚焦一个已打开的微前端窗口时，宿主会向其 iframe 派发 `{ type: 'obox:app-activated', appId }` 消息，微前端可据此无刷新切换到对应子页面。

### 2.10 `web.obox` HTTP POST 命令执行接口

启用内置 `web.obox` Web 服务后（可在 **设置 → Web** 中配置 `web.host`、`web.port` 与 `web.commandApiEnabled`），外部自动化脚本、快捷键工具或第三方程序可通过 HTTP 接口查询并执行 obox 内置命令及已安装扩展（JS/TS 沙箱、系统扩展、原生 Rust/Python）注册的命令：

| 接口 | 方法 | 说明 |
| :--- | :--- | :--- |
| `/api/commands` | `GET` | 列出当前已注册的 obox 内置命令与扩展命令清单。 |
| `/api/commands/execute` | `POST` | 执行指定命令。请求体：`{ "command": string, "args"?: unknown[], "arg"?: unknown, "timeoutMs"?: number }`。 |
| `/api/commands/:command` | `POST` | REST 快捷形式，路径参数 `:command` 为命令 ID（URL 编码）。请求体支持 `{ "args": [...] }`、`{ "arg": ... }`、空对象 `{}`，或直接传任意 JSON 对象作为首个参数 `[payload]`。 |

**鉴权与安全约束**：
- 每次启动 Web 服务时主进程在内存中生成高熵 192-bit 随机令牌（也可通过环境变量 `OBOX_WEB_API_TOKEN` 指定不少于 16 位固定令牌）；令牌不会写入 `localStorage` 或暴露给公开 Web 页面。
- 请求必须携带 `Authorization: Bearer <token>` 或 `X-Obox-Web-Token: <token>`，支持在状态栏悬停菜单或命令面板中一键复制/重置（`web.copyApiToken`、`web.copyCommandCurl`、`web.rotateApiToken`）。
- 仅允许同源或无 `Origin` 头的非浏览器客户端访问，拦截跨站浏览器 CSRF 请求。

```bash
# 1. 查询已注册命令列表
curl "http://127.0.0.1:18080/api/commands" \
  -H "Authorization: Bearer <YOUR_TOKEN>"

# 2. 通过统一端点执行命令
curl -X POST "http://127.0.0.1:18080/api/commands/execute" \
  -H "Authorization: Bearer <YOUR_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"command": "obox.openSettings", "args": ["appearance"]}'

# 3. 通过 REST 路径快捷调用扩展命令
curl -X POST "http://127.0.0.1:18080/api/commands/wordMemory.study" \
  -H "Authorization: Bearer <YOUR_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

## 3. 沙箱 HTML / Vite 微前端的 `window.obox` RPC 桥

对于 HTML/JS 或 Vite 编译的微前端扩展，`SandboxMicroApp` 会自动注入 `window.obox` 对象，通过 `postMessage` 与宿主安全通信，支持 `commands`、`window`、`env`、`db`、`python`、`net`、`ai` 以及 `workspace`（含受宿主目录隔离与按次弹窗授权约束的 `window.obox.workspace.fs.*`）：

```js
// 在沙箱微前端中直接调用：
await window.obox.window.openWindow({
  title: 'Output Preview',
  width: 640,
  height: 420,
  html: '<h1>Hello from HTML extension!</h1>',
});

await window.obox.window.showInformationMessage('Copied!');
const name = await window.obox.window.showInputBox({ prompt: 'Enter title' });
await window.obox.env.clipboard.writeText('hello');
await window.obox.commands.executeCommand('obox.openSettings', 'appearance');

// 读写扩展自身 storage/ 目录无需弹窗；读写外部目录每次都会弹窗请求用户授权
const content = await window.obox.workspace.fs.readFile('storage/notes.json');

// 监听 obox:// 深度链接或 obox.apps.open 触发的窗口重新激活事件
window.addEventListener('message', (event) => {
  if (event.data?.type === 'obox:app-activated') {
    // 拉取待处理的路由/视图跳转状态
  }
});
```

---

## 4. `manifest.json` 声明式扩展点扩展

除既有的 `activityBar`、`views`、`statusBar`、`apps`、`themes` 外，扩展还可直接声明：

- **`main`**：生命周期模块入口（例如 `"main": "src/extension.ts"`）。
- **`contributes.commands`**：声明命令元数据，自动注册到命令面板。
- **`contributes.settings`**：声明扩展专属配置项（`boolean` / `string` / `number` / `select`），设置中心 (`extensions/settings`) 会自动渲染对应控件并与 `obox.workspace.getConfiguration()` 双向同步。
- **自定义图标**：`icon` 字段不仅支持内置图标名，还支持 `emoji` 字符、SVG/PNG `data:image/...` 或 `https://...` 图片地址，新增扩展无需改动任何图标注册表。
