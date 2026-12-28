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
- `apps` — Micro-frontend apps (recommended: Vite-compiled `entry: "dist/index.html"` built via `obox-frontend-design`; also supports standalone `entry: "ui/index.html"`). When compiled with Vite (`base: './'`), obox automatically serves all `dist/assets/*.js`, `*.css`, fonts, and images (while blocking `data/` and `storage/`), injects `window.obox`, and syncs `--wb-*` theme tokens and i18n in both Desktop and Web Portal modes.
- `themes` — Color themes (`ThemeContribution[]`)
- `settings` — Declarative setting schemas surfaced automatically under Settings → Extensions → Your Extension
- `searchProviders` — Unified search bar & Quick Launcher providers
- Optional manifest flag: `"requiresRestart": true` displays a prominent "Restart App" button in the Extensions view after install/update (native `rust`/`python` extension updates trigger this automatically).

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
| `obox.window` | `showInformationMessage`, `showWarningMessage`, `showErrorMessage`, `showNotification`, `closeNotification`, `onDidNotificationAction`, `showInputBox`, `showQuickPick`, `openWindow`, `createStatusBarItem`, `createOutputChannel`, `createWebviewPanel` | `showNotification` displays bottom-right desktop reminders in fixed structured format (`title`, `subtitle`, `body`, `tone`, `actions`) OR custom UI (`customHtml`, `width`, `height`). |
| `obox.workspace` | `getConfiguration(section)`, `fs.readFile/writeFile/stat/readDirectory/createDirectory/delete`, `onDidChangeConfiguration` | Settings sync across windows. **`fs.*` is confined to the extension's own directory & storage**; accessing any outside path prompts user authorization on **every single call** (never cached). |
| `obox.net` | `fetch(url, options)`, `getProxyConfig()` | **Automatically applies obox Proxy settings** (`http`, `https`, `socks5`, `strictSSL`, `bypassList`). Always prefer `obox.net.fetch` over raw `fetch` for external endpoints. |
| `obox.ai` | `chat(options)`, `getConfig()`, `listModels()` | **Single-turn only** (no multi-turn history). Supports `prompt`, `systemPrompt`, `images` (base64 data URLs or `{ base64, mediaType }`), `model`, `maxTokens`, `temperature`. Uses configured OpenAI/Anthropic provider & Proxy automatically without exposing raw `apiKey`. |
| `obox.python` | `exec(code, opts)`, `callFile(opts)`, `runFile(path, opts)`, `compileToPyd(opts)`, `getRuntimeInfo()`, `listPackages()`, `installPackage(spec)`, `matplotlib.renderPng/renderToCanvas/webaggCommand` | Runs in embedded Python 3.14t (`pip`, `paramiko`, `nuitka`, `numpy`, `pandas`, `matplotlib`). Supports calling functions in `.py` or `.pyd`/`.so` modules and compiling `.py` files to `.pyd`/`.so` via Nuitka. |
| `obox.db` | `open`, `exec`, `run`, `query`, `get`, `close` | Auto-scoped local SQLite3 database inside `<extensionDir>/data/` (preserved across extension updates). |
| `obox.search` | `registerSearchProvider`, `getProviders` | Integrates directly into TitleBar Search & Quick Launcher. |
| `obox.env` | `language`, `platform`, `clipboard`, `openExternal`, `openPath`, `showItemInFolder`, `launchMstsc` | OS & environment helpers. |
| `obox.themes` | `getAll`, `getActiveTheme`, `setTheme`, `onDidChangeTheme` | Theme inspection & switching. |
| `obox.apps` | `getAll`, `open`, `pin`, `unpin` | Launch or pin micro-apps. |
| `obox.native` | `getInfo`, `tasks.*`, `render.*`, `compute.*` | Rust N-API background tasks, offscreen RGBA rendering & WASM compute. |
| `obox.debug` | `log`, `openDevTools`, `toggleDevTools`, `getProcessMetrics` | Diagnostics & Chrome DevTools control. |

### 4.1 Filesystem Confinement (`obox.workspace.fs`)
- **Direct (No-Prompt) Scope**: An extension may read/write/create/delete via `obox.workspace.fs` without prompting **only** inside:
  1. Its own extension directory (`context.extensionPath`, including `<extensionDir>/storage/` and `<extensionDir>/data/`), and
  2. Its dedicated storage directory (`context.globalStoragePath`, i.e. `~/obox/storage/{extensionId}`).
- **Per-Operation User Authorization**: Any `workspace.fs` call targeting a path outside those directories (including symlinks pointing outside, `..` traversal, or deleting the extension root itself) triggers an OS modal confirmation dialog asking the user to approve or deny that specific operation. **Authorization is strictly single-use and never cached** — every out-of-scope operation prompts again.
- **Applies Across All Runtimes**: Enforced uniformly by Electron Main (`fsGuard.ts` & loopback `POST /fs/authorize`) for JS/TS extensions, Sandboxed HTML/Vite micro-apps (`window.obox.workspace.fs`), Rust extensions (`obox-ext-sdk`), and Python extensions (`obox_ext_sdk.py`).
- **Best Practice**: Always store extension data under `<extensionDir>/storage/` or `<extensionDir>/data/` (or use `obox.db`) so normal operations never interrupt the user with permission dialogs.

### 4.2 Custom Protocol Deep Links (`obox://`)
External apps, browser bookmarks, desktop notifications, or OS shortcuts can trigger an extension's registered command via:
```text
obox://{extensionName}.{author}/{command}[?key=value&...]
```
Example: `obox://word-memory.chenzhi/study` or `obox://word-memory.chenzhi/lexicon?q=abandon`.
- **Command Matching & Ownership**: The host resolves `{command}` strictly within the target extension's own registered/declared commands (exact match, case-insensitive match, or suffix match like `wordMemory.study` for `/study`). One extension's URL can never invoke another extension's commands.
- **Arguments**: Query parameters are passed as the first argument object `{ ...params, __oboxProtocol: { url, extensionId, command, params } }` to the command handler.
- **Live Micro-App Re-Focus**: When a command opens or focuses an already-open micro-app window (`obox.apps.open(appId)`), obox dispatches `{ type: 'obox:app-activated', appId }` to the micro-app iframe so the UI can immediately pull pending navigation state and switch tabs/views without reloading.

### Sandboxed HTML & Vite Micro-Apps (`window.obox`)
Inside `ui/index.html` or Vite-compiled `dist/index.html`, obox injects `window.obox` automatically. Supported namespaces include:
`window.obox.commands`, `window.obox.window` (including `showNotification`, `closeNotification`, `onDidNotificationAction`, `onDidChangeTheme`), `window.obox.env`, `window.obox.db`, `window.obox.python`, `window.obox.net`, `window.obox.ai`, and `window.obox.workspace` (including `window.obox.workspace.fs.*`, automatically scoped to the host-verified extension ID with per-operation approval for external paths).
Micro-apps also receive `window.addEventListener('message', ...)` events for `obox:theme`, `obox:i18n`, and `obox:app-activated`.

## 5. Packaging as `.oix`

An `.oix` file is a standard ZIP archive containing `manifest.json` at its root along with `extensions.js` (or native binary), `ui/`, and `i18n/`.

- Name convention: `{extensionName}.{author}-{version}.oix` (or `-{platform}-{arch}.oix` for native Rust/Python binaries).
- Exclude `.git`, `node_modules`, `target`, `__pycache__`, and source maps.
- Verify the archive installs cleanly via **Extensions → Install .oix** and passes `activate()` + `deactivate()` with zero console errors.
