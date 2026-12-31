---
name: obox-extension-dev
description: End-to-end guide for developing, structuring, testing, and packaging obox user extensions (.oix) across JS/TS, Rust, Python, and Theme runtimes using @obox/api.
---

# obox Extension Development Skill

Use this skill when creating a new obox extension, adding commands/apps/search providers/settings, calling `@obox/api` (including `net`, `ai`, `python`, `db`), or packaging a `.oix` archive.

> **Frontend UI Delegation (Mandatory)**: Whenever your extension includes a micro-app UI (`contributes.apps`), you **MUST** invoke **`.agents/skills/obox-frontend-design/SKILL.md`** (grounded in root `/DESIGN.md`) to build the interface with **Vite + React** (or Vue/Svelte) into `dist/index.html`.

## 1. Identity & Directory Rules

- Every user extension MUST have a unique `author` **other than `"obox"`** (e.g. `"community"`, `"acme"`, or your GitHub handle).
- Canonical extension ID format: `{extensionName}.{author}` (e.g. `json-lens.community`).
- Installed path at runtime: `~/obox/extensions/{extensionName}.{author}/`.
- **Persistent Data & Storage Directories (`<extensionDir>/storage/` & `<extensionDir>/data/`)**: Store persistent user data, SQLite3 databases, caches, and logs inside `<extensionDir>/storage/` or `<extensionDir>/data/`. obox guarantees neither `storage/` nor `data/` is ever deleted on `.oix` update/reinstall, and both are strictly blocked from static HTTP serving.
- Never place user extensions inside the core `obox` repository's `./extensions/` directory — host each user extension in its own repository and ship `.oix` archives.

## 2. Manifest Schema (`manifest.json`)

```json
{
  "id": "my-tool.community",
  "name": "%ext.name%",
  "author": "community",
  "publisher": "community",
  "version": "1.0.0",
  "description": "%ext.description%",
  "icon": "Sparkles",
  "category": "utilities",
  "runtime": "js",
  "main": "extensions.js",
  "contributes": {
    "commands": [
      { "command": "myTool.run", "title": "%cmd.run%", "category": "%ext.name%" }
    ],
    "apps": [
      {
        "id": "my-tool-app",
        "name": "%ext.name%",
        "shortDescription": "%ext.description%",
        "icon": "Sparkles",
        "category": "utilities",
        "defaultLaunchMode": "window",
        "defaultSize": { "width": 860, "height": 600 },
        "entry": "ui/index.html"
      }
    ],
    "settings": [
      {
        "key": "myTool.maxItems",
        "section": "extensions",
        "title": { "zh-CN": "最大条目数", "en-US": "Max Items" },
        "description": { "zh-CN": "限制返回结果数量", "en-US": "Limit returned entries" },
        "type": "number",
        "defaultValue": 50
      }
    ]
  }
}
```

### Supported `contributes` Points
- `activityBar` — Left icon rail entries (`actionType: "view" | "app"`)
- `views` — Embedded workbench views
- `commands` — Command palette & programmatic commands
- `statusBar` — Bottom status bar items
- `apps` — Micro-frontend apps (recommended: Vite-compiled `entry: "dist/index.html"` built via `obox-frontend-design`; also supports standalone `entry: "ui/index.html"`). When compiled with Vite (`base: './'`), obox automatically serves all `dist/assets/*.js`, `*.css`, fonts, and images (while blocking `data/` and `storage/`), injects `window.obox`, registers all 54 AntD-inspired `<obox-*>` HTML Web Components (`window.oboxUI`), enforces global `outline: none`, and syncs `--wb-*` theme tokens, `--wb-font-family`, and i18n in both Desktop and Web Portal modes.
- `themes` — Color themes (`ThemeContribution[]`)
- `settings` — Declarative setting schemas surfaced automatically under Settings → Extensions → Your Extension
- `searchProviders` — Unified search bar & Quick Launcher providers
- Optional manifest flag: `"requiresRestart": true` displays a prominent "Restart App" button in the Extensions view after install/update (native `rust`/`python` extension updates trigger this automatically).

### Category Selection Rules (Required for All User Extensions)
Every user extension MUST set an accurate `"category"` in `manifest.json` (and on each item in `contributes.apps[]` when an extension ships apps of different types) matching its actual functional type. Do NOT leave `"category"` blank or dump developer/utility/productivity tools into `"custom"`:

| `category` value | UI Label (zh / en / ja) | When to Choose |
| :--- | :--- | :--- |
| `"developer"` | 开发工具 / Developer / 開発ツール | JSON/YAML/XML/SQL/Regex/JWT/Base64/Hex tools, SSH/SFTP/Docker/Git/API clients, terminal, code formatters, linters, debuggers, matplotlib/data-science tooling. |
| `"utilities"` | 实用工具 / Utilities / ユーティリティ | File search, app launcher, screenshot/OCR, color picker, unit/currency/time/timezone converters, clipboard manager, archive/PDF/image tools, system monitors. |
| `"productivity"` | 效率专注 / Productivity / 生産性 | Notes/Markdown/Wiki, todo/kanban/calendar/reminders, pomodoro/focus timers, word-memory/flashcards/learning, translation/dictionary, AI writing assistants. |
| `"themes"` | 外观主题 / Themes / テーマ | Pure theme packages (`contributes.themes` without micro-apps). |
| `"custom"` | 其他 / Other / その他 | Entertainment, mini-games, desktop pets, widgets, or niche extensions that do not fit any category above. |

> `"system"` is strictly reserved for the 4 locked core extensions (`author: "obox"`). If a user extension omits `category` or sets `"custom"`/`"dynamic"`, obox automatically infers the best matching category from its metadata and contributions, while respecting explicit `"other"`/`"misc"`/`"game"`/`"pet"` classifications.

## 3. Lifecycle Contract (`extensions.js`)

Every JS/TS extension MUST export **both** `activate(context, obox)` and `deactivate()`:

```js
export function activate(context, obox) {
  const disposable = obox.commands.registerCommand('myTool.run', async (input) => {
    const res = await obox.ai.chat({
      prompt: `Summarize in one sentence: ${String(input || '')}`,
    });
    if (!res.ok) {
      obox.window.showErrorMessage(res.error || 'AI request failed');
      return null;
    }
    return res.content;
  });
  context.subscriptions.push(disposable);
}

export function deactivate() {
  // Release any custom timers, sockets, or handles not tracked in context.subscriptions
}
```

## 4. `@obox/api` Quick Reference

| Namespace | Key Methods | Notes |
| :--- | :--- | :--- |
| `obox.commands` | `registerCommand`, `executeCommand`, `getCommands` | All commands return `Disposable` on registration. |
| `obox.permissions` | `registerPermission`, `checkPermission`, `requestPermission`, `requestPermissions`, `shouldShowRequestPermissionRationale`, `getGrantedPermissions`, `listDefinitions` | Android/iOS-style runtime permission model (`OBOX_PERMISSIONS` + custom permissions). Users manage per-extension modes in **Settings → Security & Permissions**. |
| `obox.window` | `showInformationMessage`, `showWarningMessage`, `showErrorMessage`, `showNotification`, `closeNotification`, `onDidNotificationAction`, `showInputBox`, `showQuickPick`, `showRemoteOpenDialog`, `showRemoteDirectoryDialog`, `openWindow`, `customizeCurrentWindow`, `createStatusBarItem`, `createOutputChannel`, `createWebviewPanel` | Supports Windows Explorer-style SSH/SFTP remote file & directory pickers (`SSH_SFTP` perm) and personalized window customization (`opacity`, `backgroundMaterial`, `vibrancy`, `accentColor`, `cornerRadius`, `contentProtection`, `alwaysOnTopLevel`). |
| `obox.workspace` | `getConfiguration(section)`, `fs.readFile/writeFile/stat/readDirectory/createDirectory/copy/move/delete`, `onDidChangeConfiguration` | Rust N-API async accelerated `fs.*`. **Own extension dir & storage dir require zero prompts**; external paths require `FS_READ`/`FS_WRITE` permission. |
| `obox.net` | `fetch(url, options)`, `getProxyConfig()` | Proxy-aware & permission-gated (`NET_ACCESS`; loopback/LAN requires `NET_LOCAL`; internal bridge port and `169.254.x.x` metadata always blocked). |
| `obox.ai` | `chat(options)`, `getConfig()`, `listModels()` | **Single-turn only** (`AI_CHAT` permission). Never exposes raw `apiKey`. |
| `obox.python` | `exec(code, opts)`, `callFile(opts)`, `runFile(path, opts)`, `compileToPyd(opts)`, `getRuntimeInfo()`, `listPackages()`, `installPackage(spec)`, `matplotlib.renderPng/renderToCanvas/webaggCommand` | Runs in embedded Python 3.14t (`PYTHON_EXEC` / `PYTHON_PIP` permissions). |
| `obox.db` | `open`, `exec`, `run`, `query`, `get`, `close` | Auto-scoped local SQLite3 database inside `<extensionDir>/data/` (preserved across extension updates). |
| `obox.search` | `registerSearchProvider`, `getProviders` | Integrates directly into TitleBar Search & Quick Launcher. |
| `obox.env` | `language`, `platform`, `clipboard`, `openExternal`, `openPath`, `showItemInFolder`, `launchMstsc` | OS & environment helpers (clipboard/shell gated by permissions). |
| `obox.themes` | `getAll`, `getActiveTheme`, `setTheme`, `onDidChangeTheme` | Theme inspection & switching. |
| `obox.apps` | `getAll`, `open`, `pin`, `unpin` | Launch or pin micro-apps. |
| `obox.native` | `getInfo`, `tasks.*`, `render.*`, `compute.*` | Rust N-API background tasks, offscreen RGBA rendering & WASM compute (`NATIVE_EXEC` permission). |
| `obox.debug` | `log`, `openDevTools`, `toggleDevTools`, `getProcessMetrics` | Diagnostics & Chrome DevTools control. |

### 4.1 Node.js Sandbox, Permissions & Filesystem Confinement
- **Node.js `node:vm` Membrane Sandbox**: Third-party JS/TS `extensions.js` runs in Electron Main's isolated VM (`codeGeneration: { strings: false, wasm: false }`) with no `fs`, `net`, `child_process`, `process`, or `.node` addon access. Always use the injected `obox` API.
- **Manifest Permission Declarations**: Declare required built-in permissions in `manifest.json` (`"permissions": ["obox.permission.SSH_SFTP", "obox.permission.WINDOW_CUSTOMIZE"]`) and optional custom permissions (`"customPermissions": [...]`), or register custom permissions dynamically via `obox.permissions.registerPermission(...)`.
- **Direct (No-Prompt) Filesystem Scope**: An extension may read/write/create/copy/move/delete via `obox.workspace.fs` without prompting **only** inside:
  1. Its own extension directory (`context.extensionPath`, including `<extensionDir>/storage/` and `<extensionDir>/data/`), and
  2. Its dedicated storage directory (`context.globalStoragePath`, i.e. `~/obox/storage/{extensionId}`).
- **External Paths**: Any path outside those two directories (including symlinks pointing outside or sibling-prefix paths) requires `obox.permission.FS_READ` / `obox.permission.FS_WRITE` approval and is enforced uniformly across JS/TS, HTML/Vite, Rust, and Python runtimes.

### 4.2 Custom Protocol Deep Links (`obox://`)
External apps, browser bookmarks, desktop notifications, or OS shortcuts can trigger an extension's registered command via:
```text
obox://{extensionName}.{author}/{command}[?key=value&...]
```
Example: `obox://word-memory.chenzhi/study` or `obox://word-memory.chenzhi/lexicon?q=abandon`.
- **Command Matching & Ownership**: The host resolves `{command}` strictly within the target extension's own registered/declared commands (exact match, case-insensitive match, or suffix match like `wordMemory.study` for `/study`). One extension's URL can never invoke another extension's commands.
- **Arguments**: Query parameters are passed as the first argument object `{ ...params, __oboxProtocol: { url, extensionId, command, params } }` to the command handler.
- **Live Micro-App Re-Focus**: When a command opens or focuses an already-open micro-app window (`obox.apps.open(appId)`), obox dispatches `{ type: 'obox:app-activated', appId }` to the micro-app iframe so the UI can immediately pull pending navigation state and switch tabs/views without reloading.

### Sandboxed HTML & Vite Micro-Apps (`window.obox` & 54 `<obox-*>` Components)
Inside `ui/index.html` or Vite-compiled `dist/index.html`, obox injects both `window.obox` and the full **54-tag AntD-inspired HTML Web Components suite (`window.oboxUI`)** automatically:
- **RPC Bridge (`window.obox`)**: `window.obox.commands`, `window.obox.permissions`, `window.obox.window` (including `showRemoteOpenDialog`, `showRemoteDirectoryDialog`, `customizeCurrentWindow`, `showNotification`, `closeNotification`, `onDidNotificationAction`, `onDidChangeTheme`), `window.obox.env`, `window.obox.db`, `window.obox.python`, `window.obox.net`, `window.obox.ai`, and `window.obox.workspace` (including `window.obox.workspace.fs.*` with `copy`/`move`).
- **Standard HTML Web Components (`<obox-*>`, 54 Tags + `window.oboxUI.message`)**: Directly use `<obox-button>`, `<obox-typography>`, `<obox-divider>`, `<obox-space>`, `<obox-flex>`, `<obox-row>`, `<obox-col>`, `<obox-tabs>`, `<obox-tab>`, `<obox-breadcrumb>`, `<obox-dropdown>`, `<obox-menu>`, `<obox-pagination>`, `<obox-steps>`, `<obox-input>`, `<obox-textarea>`, `<obox-input-number>`, `<obox-select>`, `<obox-checkbox>`, `<obox-radio-group>`, `<obox-switch>`, `<obox-slider>`, `<obox-rate>`, `<obox-segmented>`, `<obox-form-item>`, `<obox-card>`, `<obox-badge>`, `<obox-tag>`, `<obox-avatar>`, `<obox-collapse>`, `<obox-descriptions>`, `<obox-empty>`, `<obox-list>`, `<obox-popover>`, `<obox-statistic>`, `<obox-table>`, `<obox-timeline>`, `<obox-tooltip>`, `<obox-alert>`, `<obox-drawer>`, `<obox-modal>`, `<obox-popconfirm>`, `<obox-progress>`, `<obox-result>`, `<obox-skeleton>`, and `<obox-spin>` in plain HTML, React 19, Vue 3, or Svelte with zero imports — they automatically inherit live `--wb-*` theme tokens, `--wb-font-family`, `--wb-font-size`, and `outline: none` (see `obox-frontend-design` / `/DESIGN.md` §6.1).
Micro-apps also receive `window.addEventListener('message', ...)` events for `obox:theme`, `obox:i18n`, and `obox:app-activated`. Reference demo repo: `https://github.com/obox-org/remote-sftp-picker`.

## 5. Packaging as `.oix`

An `.oix` file is a standard ZIP archive containing `manifest.json` at its root along with `extensions.js` (or native binary), `ui/`, and `i18n/`.

- Name convention: `{extensionName}.{author}-{version}.oix` (or `-{platform}-{arch}.oix` for native Rust/Python binaries).
- Exclude `.git`, `node_modules`, `target`, `__pycache__`, and source maps.
- Verify the archive installs cleanly via **Extensions → Install .oix** and passes `activate()` + `deactivate()` with zero console errors.
