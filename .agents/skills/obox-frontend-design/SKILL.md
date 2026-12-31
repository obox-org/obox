---
name: obox-frontend-design
description: Dedicated frontend design and Vite (React/Vue/Svelte) micro-frontend engineering skill grounded in root DESIGN.md. All other obox extension skills MUST delegate UI architecture, styling, component design, and Vite build setup to this skill.
---

# obox Frontend Design & Vite Micro-App Skill

This is the **single authoritative frontend design and Vite engineering skill** for all obox extensions (JS/TS, Rust, Python, and Web-compatible micro-apps). Whenever any extension requires a visual interface, **ALWAYS read root `/DESIGN.md` first** and follow this skill end-to-end.

---

## 1. Mandatory Design Constitution (Root `/DESIGN.md`)

Before writing a single line of CSS or JSX/TSX, enforce every rule from `/DESIGN.md`:

1. **Zero Hardcoded Colors**: Bind 100% of backgrounds, borders, text, inputs, and accents to `--wb-*` CSS custom properties (`--wb-bg`, `--wb-surface`, `--wb-surface-elevated`, `--wb-surface-hover`, `--wb-sidebar`, `--wb-titlebar`, `--wb-border`, `--wb-border-strong`, `--wb-text`, `--wb-text-secondary`, `--wb-text-muted`, `--wb-accent`, `--wb-accent-hover`, `--wb-accent-fg`, `--wb-accent-soft`, `--wb-input-bg`). Never use raw hex or fixed Tailwind slate/zinc/white fills.
2. **Exact Text-Type Mapping** (`/DESIGN.md` §3):
   - Page title (`h1`): `18px / 600 / tracking-tight` in `--wb-text` (one per view).
   - Section heading (`h2`): `14px / 600` in `--wb-text`.
   - Control label / primary row title: `12px–13px / 600` in `--wb-text`.
   - Body prose: `13px / 400 / leading-relaxed` in `--wb-text`.
   - Secondary / helper text: `12px / 400` in `--wb-text-secondary`.
   - Caption / metadata: `11px / 400` in `--wb-text-muted` with inline `·` separators (zero pill walls).
   - Metrics, dates, timestamps, versions, counts: `'JetBrains Mono', monospace` with `font-variant-numeric: tabular-nums`.
   - Shortcuts: `<kbd>` with `11px` monospace + `--wb-border-strong` + `--wb-surface-elevated`.
3. **Built-in `<obox-*>` Components First & Exact Component Standards** (`/DESIGN.md` §5 & §6.1):
   - **Maximize Built-in `<obox-*>` Usage**: ALWAYS use obox's 54 built-in AntD-inspired HTML Web Components (`<obox-button>`, `<obox-input>`, `<obox-textarea>`, `<obox-input-number>`, `<obox-select>`, `<obox-switch>`, `<obox-checkbox>`, `<obox-radio-group>`, `<obox-slider>`, `<obox-segmented>`, `<obox-tabs>`, `<obox-card>`, `<obox-tag>`, `<obox-badge>`, `<obox-table>`, `<obox-descriptions>`, `<obox-modal>`, `<obox-drawer>`, `<obox-popconfirm>`, `<obox-alert>`, `<obox-empty>`, `<obox-spin>`, `window.oboxUI.message`, etc.) instead of hand-rolled `<button>`/`<input>`/`<select>`/`<textarea>` controls or third-party UI kits (`antd`, `element-plus`, `@mui/material`, `naive-ui`). Zero extra bundle weight and guaranteed live Dark / Light / Liquid Glass theme & OS font sync.
   - **Host APIs Only for File & Network Operations (Rust-Backed in obox)**: Perform all file I/O, database persistence, HTTP/HTTPS requests, AI calls, native ops, and SSH/SFTP picking via `window.obox.workspace.fs.*`, `window.obox.db.*`, `window.obox.net.fetch(...)`, `window.obox.ai.chat(...)`, `window.obox.native.*`, and `window.obox.window.*` (whose underlying host functions in `obox` are implemented in **Rust** for native speed and unified permission/proxy governance). NEVER use raw browser `fetch()` to external hosts or re-implement raw file/network I/O in extension-side Rust/C/C++/Python code.
   - Single-elevation depth (`1px solid var(--wb-border)`, NEVER nest bordered cards inside bordered cards, NEVER use thick `border-l-4` left stripes).
   - **Zero Focus Outlines**: ALL buttons, inputs, selects, tabs, and interactive controls MUST enforce `outline: none !important`. Never let Chromium's default orange/yellow focus outline appear.
   - **Buttons & Restart Banners**: Only ONE primary CTA (`<obox-button variant="primary">`) per viewport or dialog. **NEVER** use orange/amber background + black text buttons (`bg-amber-500 text-neutral-950`); use `<obox-alert>` paired with `<obox-button slot="actions" variant="primary">`.
   - **Connected Dropdowns**: NEVER use raw native `<select>` popups. Always use `<obox-select>` so the trigger and dropdown panel merge flush into one continuous elevated surface.
   - **Typography & OS Fonts**: Always inherit `font-family: var(--wb-font-family)` (defaults to bundled HarmonyOS Sans, or any font installed on the user's current OS).
   - Four-State Completeness: Every screen MUST handle **Populated**, **Empty** (`<obox-empty>` with primary CTA), **Loading** (`<obox-spin>` / `<obox-skeleton>`), and **Error** (`<obox-alert tone="error">` with Retry — never `window.alert`/`window.confirm`/`window.prompt`).
4. **Liquid Glass & Dark/Light Support**:
   - Style elevated panels/sidebars/headers so `:root[data-theme-glass="true"]` automatically activates `backdrop-filter: blur(var(--wb-glass-blur, 24px)) saturate(var(--wb-glass-saturate, 185%))` and top specular highlight `inset 0 1px 0 var(--wb-glass-specular)`.
5. **Clean User-Facing Copy**: Never expose internal config keys (`foo.bar`), command IDs, or API names in visible labels/descriptions.

---

## 2. Standard Vite + React Project Architecture (Recommended Default)

Prefer **Vite + React + TypeScript** (with Tailwind CSS v4 or lightweight semantic CSS bound to `--wb-*`) compiled into `../dist/` so obox serves it directly from `entry: "dist/index.html"`.

### Directory Layout inside an Extension Repo

```text
my-extension/
├── manifest.json            # contributes.apps[].entry = "dist/index.html"
├── src/                     # Rust / Python / JS backend logic
├── frontend/                # Vite + React + TypeScript frontend source
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts       # base: './', build.outDir: '../dist'
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── styles/tokens.css # --wb-* defaults + Liquid Glass + typography classes
│       ├── hooks/useOboxHost.ts # Live theme, locale & notification action sync
│       ├── api/client.ts    # Typed wrapper around window.obox.commands.executeCommand
│       ├── i18n/messages.ts # zh-CN / en-US UI dictionaries
│       └── components/      # Modular DESIGN.md-compliant components
├── dist/                    # Vite build output (packed into .oix; gitignored)
├── i18n/
│   ├── zh-CN.json
│   └── en-US.json
└── scripts/build_oix.py     # Runs Vite build if dist/ missing, then packs .oix
```

### Canonical `frontend/vite.config.ts`

```ts
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: path.resolve(__dirname, '../dist'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2020',
    assetsInlineLimit: 4096,
  },
});
```

### Canonical `frontend/package.json`

```json
{
  "name": "my-ext-frontend",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "lucide-react": "^0.475.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  },
  "devDependencies": {
    "@types/node": "^22.10.0",
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "@vitejs/plugin-react": "^4.3.4",
    "typescript": "^5.7.3",
    "vite": "^6.1.0"
  }
}
```

*(Vue 3 or Svelte with Vite are also supported using the exact same `base: './'` and `outDir: '../dist'` contract whenever an extension specifically chooses them.)*

---

## 3. Host Theme, Liquid Glass & i18n Sync Hook (`useOboxHost.ts`)

Every Vite micro-app MUST include a lightweight host sync hook so themes, Liquid Glass optical properties, font sizes, and locale changes apply instantaneously in both Desktop obox and Web Portal modes:

```ts
import { useEffect, useState } from 'react';

export type LocaleCode = 'zh-CN' | 'en-US' | 'ja-JP';

export interface OboxHostState {
  locale: LocaleCode;
  themeType: 'dark' | 'light';
  glass: boolean;
}

const TOKEN_VAR_MAP: Record<string, string> = {
  bg: '--wb-bg',
  surface: '--wb-surface',
  surfaceElevated: '--wb-surface-elevated',
  surfaceHover: '--wb-surface-hover',
  titlebar: '--wb-titlebar',
  activitybar: '--wb-activitybar',
  sidebar: '--wb-sidebar',
  statusbar: '--wb-statusbar',
  statusbarText: '--wb-statusbar-text',
  border: '--wb-border',
  borderStrong: '--wb-border-strong',
  text: '--wb-text',
  textSecondary: '--wb-text-secondary',
  textMuted: '--wb-text-muted',
  accent: '--wb-accent',
  accentHover: '--wb-accent-hover',
  accentFg: '--wb-accent-fg',
  accentSoft: '--wb-accent-soft',
  inputBg: '--wb-input-bg',
  glassBlur: '--wb-glass-blur',
  glassSaturate: '--wb-glass-saturate',
  glassSpecular: '--wb-glass-specular',
  glassShadow: '--wb-glass-shadow',
  glassBackdrop: '--wb-glass-backdrop',
  glassRim: '--wb-glass-rim',
  glassTint: '--wb-glass-tint',
  glassCaustic: '--wb-glass-caustic',
};

function normalizeLocale(raw?: string): LocaleCode {
  if (raw === 'en-US' || raw === 'ja-JP' || raw === 'zh-CN') return raw;
  if (raw?.toLowerCase().startsWith('en')) return 'en-US';
  if (raw?.toLowerCase().startsWith('ja')) return 'ja-JP';
  return 'zh-CN';
}

export function useOboxHost(): OboxHostState {
  const [host, setHost] = useState<OboxHostState>(() => ({
    locale: normalizeLocale(document.documentElement.lang || navigator.language),
    themeType: document.documentElement.classList.contains('dark') ? 'dark' : 'dark',
    glass: document.documentElement.dataset.themeGlass === 'true',
  }));

  useEffect(() => {
    const applyThemePayload = (msg: {
      themeType?: string;
      glass?: boolean;
      fontSize?: number;
      locale?: string;
      tokens?: Record<string, string>;
    }) => {
      const root = document.documentElement;
      const isDark = msg.themeType !== 'light';
      const isGlass = Boolean(msg.glass);
      root.classList.toggle('dark', isDark);
      root.dataset.theme = isDark ? 'dark' : 'light';
      root.dataset.themeGlass = isGlass ? 'true' : 'false';
      root.style.colorScheme = isDark ? 'dark' : 'light';
      if (typeof msg.fontSize === 'number' && msg.fontSize >= 11 && msg.fontSize <= 22) {
        root.style.setProperty('--wb-font-size', `${msg.fontSize}px`);
      }
      if (msg.tokens) {
        for (const [key, cssVar] of Object.entries(TOKEN_VAR_MAP)) {
          if (typeof msg.tokens[key] === 'string') {
            root.style.setProperty(cssVar, msg.tokens[key]);
          }
        }
      }
      setHost((prev) => ({
        locale: msg.locale ? normalizeLocale(msg.locale) : prev.locale,
        themeType: isDark ? 'dark' : 'light',
        glass: isGlass,
      }));
    };

    const onMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'obox:theme') {
        applyThemePayload(msg);
      } else if (msg.type === 'obox:i18n' && typeof msg.locale === 'string') {
        const nextLocale = normalizeLocale(msg.locale);
        document.documentElement.lang = nextLocale;
        setHost((prev) => ({ ...prev, locale: nextLocale }));
      }
    };

    window.addEventListener('message', onMessage);

    // Query initial runtime language from host bridge if available
    const obox = (window as unknown as { obox?: { env?: { getRuntimeInfo?: () => Promise<{ language?: string }> } } }).obox;
    void obox?.env?.getRuntimeInfo?.().then((info) => {
      if (info?.language) {
        const nextLocale = normalizeLocale(info.language);
        document.documentElement.lang = nextLocale;
        setHost((prev) => ({ ...prev, locale: nextLocale }));
      }
    }).catch(() => {});

    return () => window.removeEventListener('message', onMessage);
  }, []);

  return host;
}
```

### Built-in Standard HTML Web Components (`<obox-*>`) — 54 AntD-Inspired Tags, Zero Imports

obox automatically registers **54 Ant Design-inspired Shadow DOM HTML Web Components** (`window.oboxUI.tags`), `window.oboxUI.message.{info,success,warning,error,loading}()`, and a global `outline: none` base stylesheet into **both** the main workbench (used by all 4 core system extensions) and **every** HTML (`ui/index.html`) or Vite (`dist/index.html`) extension micro-app. Use them directly in **plain HTML, React 19, Vue 3, or Svelte** with zero imports; they automatically track live Dark, Light, Liquid Glass, `--wb-font-family`, and `--wb-font-size`:

- **General**: `<obox-button>`, `<obox-typography>`, `<obox-divider>`
- **Layout**: `<obox-space>`, `<obox-flex>`, `<obox-row>`, `<obox-col>`
- **Navigation**: `<obox-tabs>`, `<obox-tab>`, `<obox-breadcrumb>`, `<obox-breadcrumb-item>`, `<obox-dropdown>`, `<obox-menu>`, `<obox-menu-item>`, `<obox-pagination>`, `<obox-steps>`, `<obox-step>`
- **Data Entry**: `<obox-input>`, `<obox-textarea>`, `<obox-input-number>`, `<obox-select>`, `<obox-checkbox>`, `<obox-radio-group>`, `<obox-radio>`, `<obox-switch>`, `<obox-slider>`, `<obox-rate>`, `<obox-segmented>`, `<obox-form-item>`
- **Data Display**: `<obox-card>`, `<obox-badge>`, `<obox-tag>`, `<obox-avatar>`, `<obox-collapse>`, `<obox-collapse-panel>`, `<obox-descriptions>`, `<obox-descriptions-item>`, `<obox-empty>`, `<obox-list>`, `<obox-list-item>`, `<obox-popover>`, `<obox-statistic>`, `<obox-table>`, `<obox-timeline>`, `<obox-timeline-item>`, `<obox-tooltip>`
- **Feedback**: `<obox-alert>`, `<obox-drawer>`, `<obox-modal>`, `<obox-popconfirm>`, `<obox-progress>`, `<obox-result>`, `<obox-skeleton>`, `<obox-spin>`, plus `window.oboxUI.message`

```html
<!-- Works directly in ui/index.html or inside React 19 / Vue 3 / Svelte templates -->
<obox-card title="Export Settings" subtitle="Inherits active obox theme & font">
  <obox-button slot="actions" variant="primary" size="sm" id="saveBtn">Save</obox-button>
  <obox-space direction="vertical" size="md" style="width:100%">
    <obox-segmented id="modeSeg" value="pretty" size="sm"></obox-segmented>
    <obox-select id="formatSelect" label="Output Format" value="json" searchable>
      <option value="json">JSON</option>
      <option value="csv">CSV</option>
      <option value="md">Markdown</option>
    </obox-select>
    <obox-switch id="prettySwitch" checked label="Pretty print output"></obox-switch>
    <obox-alert tone="info" title="Ready">Changes apply immediately.</obox-alert>
  </obox-space>
</obox-card>
```

### Handling `obox://` Deep-Link Re-Focus, React Events & Host API Mandate
- **Mandatory `<obox-*>` First**: Use the 54 built-in `<obox-*>` tags across all HTML, React 19 (`onobox-change`, `onobox-input`, `onobox-clear`, `onobox-ok`, `onobox-cancel`), Vue 3, and Svelte frontends so every extension matches the 4 core system extensions automatically. Do NOT install `antd`, `element-plus`, `mui`, or duplicate raw HTML controls when `<obox-*>` provides the component.
- **`obox:app-activated` Message**: When an already-open micro-app is re-focused via `obox://{extensionName}.{author}/{command}` or `obox.apps.open(appId)`, obox sends `{ type: 'obox:app-activated', appId }` via `postMessage`. Listen for this event alongside `obox:theme` / `obox:i18n` to consume any pending deep-link route/tab queued by your extension backend without reloading the iframe.
- **Host APIs Only for File, Network, DB & Permissions**: Sandboxed micro-apps MUST call `window.obox.workspace.fs.{readFile,writeFile,stat,readDirectory,createDirectory,copy,move,delete}`, `window.obox.net.fetch(...)`, `window.obox.db.*`, `window.obox.ai.chat(...)`, `window.obox.permissions.{registerPermission,checkPermission,requestPermission,requestPermissions,getGrantedPermissions}`, and `window.obox.window.{showRemoteOpenDialog,showRemoteDirectoryDialog,customizeCurrentWindow}`. Never bypass obox proxy/permissions with direct `fetch()` to external endpoints or custom Rust/C/C++/Python file/network wrappers. Always handle user denial gracefully with `<obox-alert tone="error">`.

---

## 4. Base Stylesheet (`frontend/src/styles/tokens.css`)

Define fallback `--wb-*` values (overridden instantly by obox on load), glass refraction rules, and typography utilities matching `/DESIGN.md`:

```css
:root {
  --wb-bg: #121417;
  --wb-surface: #181b20;
  --wb-surface-elevated: #20242b;
  --wb-surface-hover: #262b33;
  --wb-titlebar: #15181d;
  --wb-sidebar: #16191e;
  --wb-border: #262b34;
  --wb-border-strong: #363d49;
  --wb-text: #eef1f6;
  --wb-text-secondary: #a8b0be;
  --wb-text-muted: #727b8a;
  --wb-accent: #3b82f6;
  --wb-accent-hover: #2563eb;
  --wb-accent-fg: #ffffff;
  --wb-accent-soft: rgba(59, 130, 246, 0.15);
  --wb-input-bg: #111418;
  --wb-font-family: 'HarmonyOS Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  --wb-font-size: 14px;
  --wb-glass-blur: 24px;
  --wb-glass-saturate: 185%;
  --wb-glass-specular: rgba(255, 255, 255, 0.24);
  --wb-glass-rim: rgba(255, 255, 255, 0.18);
  --wb-glass-shadow: 0 12px 32px rgba(0, 0, 0, 0.22);
}

*, *::before, *::after { box-sizing: border-box; outline: none !important; }
*:focus, *:focus-visible { outline: none !important; }

html, body, #root {
  height: 100%;
  margin: 0;
  background-color: var(--wb-bg);
  color: var(--wb-text);
  font-family: var(--wb-font-family);
  font-size: var(--wb-font-size);
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}

:root[data-theme-glass="true"] body {
  background-image: var(--wb-glass-backdrop, none);
  background-attachment: fixed;
  background-size: cover;
}

:root[data-theme-glass="true"] .wb-glass-panel {
  backdrop-filter: blur(var(--wb-glass-blur)) saturate(var(--wb-glass-saturate));
  -webkit-backdrop-filter: blur(var(--wb-glass-blur)) saturate(var(--wb-glass-saturate));
  box-shadow: inset 0 1px 0 var(--wb-glass-specular), var(--wb-glass-shadow);
}

.wb-mono {
  font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
```

---

## 5. Manifest & Packaging Integration

1. In `manifest.json`, point your micro-app entry to Vite's build output:
   ```json
   "entry": "dist/index.html"
   ```
2. In CI (GitHub Actions), add a dedicated `build-frontend` job (`npm ci && npm run build`) before native Rust/Python packaging so `dist/` is built once and shared across all target platforms.
3. Exclude `frontend/node_modules`, `*.map`, and `storage/`/`data/` from `.oix` archives.

---

## 6. Pre-Delivery Frontend Audit Checklist

- [ ] **Built-in `<obox-*>` First**: All buttons, inputs, textareas, numbers, selects, switches, checkboxes, sliders, tabs, cards, tags, modals, alerts, empty states, and spinners use the 54 built-in `<obox-*>` tags (zero external UI component kits, zero raw `<select>`).
- [ ] **obox Host APIs Only**: All file I/O uses `window.obox.workspace.fs.*` / `window.obox.db.*` and all network calls use `window.obox.net.fetch(...)` / `window.obox.ai.chat(...)` (no direct external `fetch()` and no Rust/C/C++/Python I/O wrappers).
- [ ] All colors use `--wb-*` tokens (verified in both Dark, Light, and iOS 27 Liquid Glass themes); zero amber+black CTA buttons.
- [ ] All interactive controls enforce `outline: none` (zero browser-default orange/yellow focus rings).
- [ ] Font inherits `var(--wb-font-family)` (HarmonyOS Sans default / current-OS installed font) and numbers/dates/times use `.wb-mono` (`tabular-nums`).
- [ ] Single-elevation surfaces only (no nested cards, no `border-l-4` accent bars, no static metadata pill walls).
- [ ] Populated, Empty (`<obox-empty>`), Loading (`<obox-spin>`/`<obox-skeleton>`), and inline Error (`<obox-alert>`) states all implemented; zero `window.alert`/`confirm`/`prompt`.
- [ ] Lists `>40` rows are windowed/virtualized; all listeners and timers clean up on unmount.
- [ ] `tsc --noEmit && vite build` succeeds cleanly with `base: './'` and produces `dist/index.html` + `dist/assets/*`.
