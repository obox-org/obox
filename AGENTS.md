# AGENTS.md — obox Engineering & Extension Development Guide

This file defines the architectural boundaries, memory/performance invariants, security policies, and workflows for AI agents and engineers working on **obox** or authoring obox extensions.

---

## 1. Repository Boundaries & Extension Policy

- **Core System Extensions Only**: `./extensions/` MUST ONLY contain the four locked system extensions (`author: "obox"`, `system: true`, `locked: true`):
  - `extensions/apps` → packaged as `<obox>/extensions/apps.obox`
  - `extensions/extensions` → packaged as `<obox>/extensions/extensions.obox`
  - `extensions/settings` → packaged as `<obox>/extensions/settings.obox`
  - `extensions/web` → packaged as `<obox>/extensions/web.obox`
- **No User Extensions in Core Repo**: User extensions (`author !== "obox"`, such as file search, app search, matplotlib examples, or standalone theme packs) MUST live in their own independent repositories and be distributed as `.oix` archives installed into `~/obox/extensions/{name}.{author}`.
- **No Online Marketplace**: obox installs third-party extensions strictly from local `.oix` files. Never add remote extension marketplaces or auto-download registries.

---

## 2. Architecture Overview

| Layer | Path | Responsibility |
| :--- | :--- | :--- |
| **Electron Main** | `src/main/` | Process lifecycle, single-instance lock, `obox://` OS protocol handler, system tray, quick launcher (`#launcher`), bottom-right desktop notification window (`#notification`), child/floating windows, IPC handlers (`src/main/ipc/`), extension filesystem guard (`src/main/system/fsGuard.ts`), native Rust N-API loader (`src/main/native/`), embedded Python 3.14t + `pip` manager (`src/main/python/`), proxy engine (`src/main/system/netProxy.ts`), single-turn AI service (`src/main/system/aiService.ts`), and loopback host bridge + Vite extension static asset server (`src/main/system/internalBridge.ts`). |
| **Preload Bridge** | `src/preload/` | Context-isolated `window.electronAPI` bridge (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`). |
| **Renderer & SDK** | `src/renderer/src/` | Workbench shell, `ExtensionHost`, theme engine (`core/themes.ts`), i18n (`core/i18n.ts`), sandboxed HTML & Vite micro-app iframe RPC (`components/SandboxMicroApp.tsx`, `components/sandboxRpc.ts`), bottom-right notification renderer (`components/NotificationCenterWindow.tsx`), and `@obox/api` (`src/renderer/src/api/`). |
| **Rust Native Core** | `libs/` | `obox-napi` (N-API host addon), `obox-ext-host` (C-ABI native extension loader), `obox-ext-sdk` (Rust extension SDK), `obox-tasks`, `obox-render`, `obox-py` (PyO3 `.pyd`/`.so` bridge), and `obox-wasm`. |
| **Python Runtime & SDK** | `python/` | Embedded Python 3.14t (`python/3.14t/`, preloaded with `pip`, `paramiko`, `nuitka`, `numpy`, `pandas`, `matplotlib`, plus C headers/libs for `.py` → `.pyd`/`.so` compilation) and `python/obox_ext_sdk.py` (Python extension SDK with full `@obox/api` parity). |
| **Agent Skills** | `.agents/skills/` | Task-specific skill playbooks for building JS/TS, Rust, Python, Theme, and UI-compliant obox extensions. |

---

## 3. Hard Runtime & Memory Invariants

- **Strict Memory Ceiling**: Main workbench steady-state working set MUST remain **under 300 MB RAM**; opening a new micro-app window MUST add **at most 50 MB**.
  - Hardware acceleration is disabled by default (`OBOX_HARDWARE_ACCELERATION !== '1'`, configurable per-workbench and per-extension in Settings), V8 old-space is capped (`--max-old-space-size=64` main / `48` floating), OOPIF site-isolation is disabled, and `reclaimNow()` trims caches + OS working set.
  - **Window Reuse**: Reuse existing floating/child windows by ID rather than spawning duplicates.
  - **List Virtualization**: Any list exceeding ~40 rows MUST use `VirtualList` (from `@obox/api`) or equivalent windowing.
  - **On-Demand Media**: Images/canvases MUST load lazily and release offscreen buffers (`LazyImage`, `useOffscreenCanvasRelease`).
  - **Bounded State & Cleanup**: Cap caches/log rings; always dispose timers, `EventEmitter` subscriptions, `ResizeObserver`, and `window` listeners on unmount / `deactivate()`.
- **Transparent Quick Launcher & Notification Window**: `#launcher` and `#notification` use `transparent: true`, `frame: false`, and never toggle `setResizable()` at runtime so rounded corners render cleanly without opaque rectangular edge fills.
- **Extension Persistent Data & Storage Directories (`<extensionDir>/storage/` & `<extensionDir>/data/`)**: All extension runtime data — storage files, SQLite3 databases (`obox.db`), caches, and logs — MUST live under `<extensionDir>/storage/` or `<extensionDir>/data/`. Updating or reinstalling an `.oix` package MUST NEVER delete either directory (both JS `oixInstaller.ts` and Rust `libs/oix` preserve `data/` and `storage/` and skip archive entries inside them).
- **Vite-Compiled Extension Frontends**: Extensions compile React / Vue 3 / Svelte frontends with Vite into `dist/` (`entry: "dist/index.html"` or `"dist"`). `internalBridge.ts` and `webServer.ts` serve `dist/assets/*.js`, `*.css`, fonts, and images over loopback HTTP with strict `realpath` confinement (blocking `data/` and `storage/`), rewrite root-relative `/assets/` links automatically, and inject `window.obox` + `--wb-*` theme variables.
- **Extension Install Restart Detection**: When installing or updating an extension that requires a restart (active native `rust`/`python` upgrade or `manifest.requiresRestart === true`), the Extensions UI displays a prominent "Restart App" action backed by `app.relaunch()`.

---

## 4. Security & Privacy Rules

1. **Zero Secret Leakage**: User AI API keys (`ai.apiKey`) and proxy credentials are stored/used in the Electron main process (`src/main/system/aiService.ts` & `netProxy.ts`). Extensions call `obox.ai.chat(...)` and `obox.net.fetch(...)` via IPC/RPC and MUST NEVER receive raw API keys.
2. **Safe Subprocess Execution**: Embedded `pip install` / `pip uninstall` and `nuitka` compilation MUST run via `spawn(..., { shell: false })` with strict allowlist validation (reject shell metacharacters, arbitrary compiler/pip flags such as `--index-url`/`-e`, or invalid module identifiers).
3. **Proxy Compliance**: All host-managed network traffic (`obox.net.fetch`, `obox.ai.*`, embedded `pip`, embedded `nuitka` downloads, Chromium session) MUST honor user proxy settings (`http://`, `https://`, `socks5://`, `strictSSL`, `bypassList`).
4. **Zip-Slip & System Extension Protection**: `.oix` installation rejects path traversal (`..`, absolute paths) and rejects any archive claiming `author: "obox"`, `.obox` IDs, or `system`/`locked` flags.
5. **Single-Turn AI Contract**: `obox.ai.chat` is strictly **single-turn** (prompt + optional system prompt + optional images). Do not introduce server-side multi-turn session state.
6. **Extension Filesystem Confinement & Per-Operation Authorization**: `obox.workspace.fs` (`readFile`, `writeFile`, `writeBase64File`, `stat`, `readDirectory`, `createDirectory`, `delete`) is strictly confined by the main-process guard (`src/main/system/fsGuard.ts`, plus loopback `POST /fs/authorize` for Rust & Python runtimes) to the calling extension's own installation directory (`<extensionDir>`, including `<extensionDir>/storage/` & `<extensionDir>/data/`) and dedicated storage directory (`<oboxHome>/storage/<extensionId>`). Canonical symlink resolution and path-boundary checks prevent `..` or sibling-prefix escapes. Any access targeting a path outside those directories (or deleting the extension root itself) MUST prompt an interactive user authorization dialog on **every single operation** (never cached or remembered).
7. **`obox://` Protocol Command Ownership**: OS deep links follow `obox://{extensionName}.{author}/{command}[?key=value&...]`. The host validates the URL syntax, waits for target extension discovery/activation on cold start, and strictly restricts execution to commands registered/declared by that target extension only.

---

## 5. Extension Design & Development Workflow

Before building or modifying any extension, consult:
- **`DESIGN.md`**: Unified visual, text-type, and component design specification (semantic `--wb-*` tokens, exhaustive text-type matrix, component standards, light/dark/Liquid Glass theming, and Vite micro-frontend contract).
- **`.agents/skills/`**:
  - `obox-frontend-design` — Dedicated frontend design & Vite (React/Vue/Svelte) micro-frontend skill grounded in root `DESIGN.md`. **Mandatory for all extension UIs** and invoked by all other extension skills.
  - `obox-extension-dev` — Manifest schema, lifecycle hooks, `@obox/api` namespaces (`commands`, `window`, `workspace`, `extensions`, `env`, `l10n`, `apps`, `themes`, `search`, `python`, `net`, `ai`, `debug`, `native`, `db`), and `.oix` packaging.
  - `obox-ui-design` — Visual tokens, VirtualList, and lightweight HTML fallback rules (delegates Vite builds to `obox-frontend-design`).
  - `obox-rust-extension` — Building `runtime: "rust"` extensions with `obox-ext-sdk`, `storage/` persistence, and multi-platform GitHub Actions CI.
  - `obox-python-extension` — Building `runtime: "python"` Nuitka `.pyd`/`.so` extensions with `obox_ext_sdk.py`, Matplotlib WebAgg, and embedded `pip`/`paramiko`.
  - `obox-theme-extension` — Authoring standalone `.oix` theme packages (including translucent/glass themes).

---

## 6. Verification Commands

```bash
# Type-check all main, preload, renderer, and system extension sources
npm run lint

# Build web preview bundle
npm run build

# Stage system extensions into build/extensions/{name}.obox
npm run stage:extensions

# Provision embedded Python 3.14t + pip + paramiko + nuitka + numpy/pandas/matplotlib
node scripts/setup-python-3.14t.mjs --platform <win32|darwin|linux> --arch <x64|arm64> --clean

# Build Electron bundles (main + preload + renderer)
npx electron-vite build
```

Always run `npm run lint` and `npm run build` before committing or tagging a release. On GitHub Actions macOS runners, always use `macos-15` (never deprecated `macos-14`).
