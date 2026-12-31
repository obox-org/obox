# DESIGN.md — obox Unified Visual & Component Design Specification

This document is the authoritative visual, typographic, component, and interaction specification for **obox** — covering the desktop workbench, Web Portal, system views, Vite-compiled micro-frontend apps (React / Vue / Svelte), standalone HTML sandboxes, and theme extensions. Every extension UI MUST adhere to this specification so that JS/TS, Rust, and Python extensions feel like one cohesive native desktop workbench.

---

## 1. Design Philosophy & Invariants

1. **Precision Desktop Workbench**: obox is a calm, high-density utility workbench — never a marketing page or noisy dashboard. Every pixel earns its space through clear typographic hierarchy, crisp 1px structural borders, and predictable keyboard-first workflows.
2. **Strict Token Binding (`--wb-*`)**: Extensions MUST NEVER hardcode surface, border, or foreground colors (`#121417`, `#ffffff`, `bg-slate-900`, `text-gray-400`). Always consume `--wb-*` semantic CSS custom properties so every screen adapts automatically to Dark, Light, Adaptive, and **iOS 27 Liquid Glass** themes.
3. **Zero-Pill Metadata Discipline**: Do not wrap static metadata (tags, categories, dates, counts, versions) in pill capsules or bordered chips. Render metadata as quiet inline text separated by `·` in `--wb-text-muted`. Reserve compact rectangular indicators (`rounded px-2 py-0.5 border`) strictly for live operational state (`Running`, `Error`, `Connected`, `Conflict`).
4. **Single-Elevation Depth**: Use `1px solid var(--wb-border)` boundaries and `divide-y divide-[var(--wb-border)]`. Never nest bordered cards inside bordered cards; inner items sit directly on flat `--wb-bg` recessed inset cells or clean hairline dividers.
5. **No Code-Internal Leaks in UI Copy**: Never display internal setting keys (`proxy.enabled`, `workbench.locale`), command IDs (`todo.create`), or API signatures (`obox.ai.chat(...)`) as explanatory text in user-facing surfaces unless the user explicitly opens raw `settings.json` or a Developer/Debug inspector.
6. **Native-Feeling Latency & Motion**: Interactive feedback settles within `120ms–180ms` using `cubic-bezier(0.16, 1, 0.3, 1)`. Animate only compositor properties (`transform`, `opacity`, `filter`). Always honor `prefers-reduced-motion: reduce`.
7. **Zero Native Browser Dialogs**: Never call `window.alert()`, `window.confirm()`, `window.prompt()`, or `window.open()`. Use inline confirmation modals or `@obox/api` (`showInformationMessage`, `showInputBox`, `showQuickPick`, `showNotification`).
8. **Zero Focus Outlines (`outline: none`)**: Never allow browser-default Chromium orange/yellow focus outlines on buttons, inputs, tabs, or interactive elements (`outline: none !important`). Express focus cleanly through border color (`border-[var(--wb-accent)]`) or subtle surface transitions (`--wb-surface-hover` / `--wb-accent-soft`).

---

## 2. Semantic Color Token System (`--wb-*`)

All themes register 19 core semantic tokens plus optional Liquid Glass optical tokens. Extensions receive these automatically on `:root` (React views, Vite micro-apps, Web Portal) and via `window.addEventListener('message', ...)` `obox:theme` broadcasts.

| Token | Role | Contrast & Usage Rules |
| :--- | :--- | :--- |
| `--wb-bg` | Primary canvas background | Root container of views, micro-apps, and recessed inset blocks. |
| `--wb-surface` | Primary structural surface | Panels, list containers, settings sections, cards (single elevation). |
| `--wb-surface-elevated` | Floating overlay surface | Modals, popovers, dropdown menus, command palette, tooltips. |
| `--wb-surface-hover` | Interactive hover surface | Button hover, list row hover, sidebar navigation item hover. |
| `--wb-titlebar` | Top window chrome | Frameless 38px titlebar / micro-app modal header bar. |
| `--wb-activitybar` | Primary icon rail | Fixed 48px left navigation rail. |
| `--wb-sidebar` | Secondary pane | Master-detail list, settings category rail, calendar sidebar (`220px–264px`). |
| `--wb-statusbar` | Bottom status strip | Fixed 24px bottom bar. |
| `--wb-statusbar-text` | Status bar text | ≥4.5:1 contrast over `--wb-statusbar`. |
| `--wb-border` | Structural hairline divider | Standard 1px section borders, table dividers, card outlines. |
| `--wb-border-strong` | Interactive border | Inputs, selects, secondary buttons, focused/hovered frames. |
| `--wb-text` | Primary foreground | Headings, primary labels, active controls (target ≥7:1 contrast). |
| `--wb-text-secondary` | Secondary foreground | Descriptions, body prose, unselected nav links (target ≥4.5:1). |
| `--wb-text-muted` | Tertiary / hint text | Placeholders, timestamps, captions, secondary counts (≥3:1 large / readable). |
| `--wb-accent` | Primary action & focus | Primary CTA buttons, active rings, checked controls, active indicator bars. |
| `--wb-accent-hover` | Primary CTA hover | Hover/active state for solid `--wb-accent` controls. |
| `--wb-accent-fg` | Foreground on accent | Typically `#ffffff`; MUST maintain ≥4.5:1 contrast on `--wb-accent`. |
| `--wb-accent-soft` | Tinted selection fill | Active nav item background, selected card tint, focus halo. |
| `--wb-input-bg` | Form control fill | Text inputs, textareas, selects, code boxes. |

### Status Semantic Tokens (Host Defaults — Never Hue-Only)
Always pair semantic status color with explicit text or an icon so state never relies on color alone:
- **Success**: `--wb-success: #22c55e` (text: `text-emerald-500` / `text-emerald-400`, subtle fill: `bg-emerald-500/10 border-emerald-500/35`)
- **Warning**: `--wb-warning: #f59e0b` (text: `text-amber-500` / `text-amber-400`, subtle fill: `bg-amber-500/10 border-amber-500/35`)
- **Danger / Error**: `--wb-danger: #ef4444` (text: `text-red-500` / `text-red-400`, subtle fill: `bg-red-500/10 border-red-500/40`)
- **Info**: `--wb-accent` (subtle fill: `var(--wb-accent-soft)`)

### Optical & Liquid Glass Tokens (Optional Theme Extension)
Glass themes (such as **iOS 27 Liquid Glass**) declare `glass: true` (plus optional `glassDynamic: true`, `glassAdaptive: true`) and supply translucent `rgba(...)` surfaces along with:
- `--wb-glass-blur` (e.g., `26px`) & `--wb-glass-saturate` (e.g., `195%`)
- `--wb-glass-specular` (top-edge hairline specular highlight)
- `--wb-glass-rim` (Fresnel edge light), `--wb-glass-tint` (chromatic glass tint wash), `--wb-glass-caustic` (pointer-reactive specular bloom)
- `--wb-glass-backdrop` (ambient gradient mesh behind root canvas)
- `--wb-glass-mx`, `--wb-glass-my`, `--wb-glass-angle` (dynamically updated by pointer motion)

When `:root[data-theme-glass="true"]` is active, surfaces using `--wb-surface`, `--wb-sidebar`, `--wb-titlebar`, and `--wb-surface-elevated` inherit optical refraction automatically.

---

## 3. Typography & Text-Type Specification

### Font Stacks
- **UI Sans (`var(--wb-font-family)`)**: Defaults to locally bundled **HarmonyOS Sans** (`'HarmonyOS Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif`). Users may also pick any font installed on the **current operating system only** (or OS UI default) in Settings; all workbench surfaces and sandboxed micro-apps inherit `--wb-font-family` live.
- **Monospace & Tabular Numerals**: `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` with `font-variant-numeric: tabular-nums`.
- **Root Scale**: Inherited from `--wb-font-size` (default `14px`, user-configurable `13px–16px`).

### Exhaustive Text-Type Matrix

Every piece of text in an obox extension MUST map to one of these canonical text types:

| Text Type | Font / Size | Weight | Line-Height / Tracking | Color Token | Rules & Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Page / App Title (`h1`)** | Sans · `18px` (`1.125rem`) | `600` (SemiBold) | `1.3` / `-0.015em` | `--wb-text` | Exactly one per view header; single-line or `text-wrap: balance`. |
| **Section Heading (`h2`)** | Sans · `14px` (`0.875rem`) | `600` (SemiBold) | `1.35` / `-0.01em` | `--wb-text` | Panel headers, modal titles, grouped setting section headers. |
| **Subsection / Group Title (`h3`)** | Sans · `13px` (`0.8125rem`) | `600` (SemiBold) | `1.4` / `0` | `--wb-text` | Sub-group labels, drawer sub-headers, day/week column headers. |
| **Control / Field Label** | Sans · `12px–13px` | `600` (SemiBold) | `1.4` / `0` | `--wb-text` | Form field labels, setting titles, primary list row titles. |
| **Body Prose** | Sans · `13px` (`0.8125rem`) | `400` (Regular) | `1.6` / `0` | `--wb-text` | Multi-line notes, task descriptions, dialog body copy (`max-w-[68ch]`). |
| **Secondary / Helper Text** | Sans · `12px` (`0.75rem`) | `400` (Regular) | `1.5` / `0` | `--wb-text-secondary` | Setting descriptions, list row subtitles, empty-state explanations. |
| **Caption / Metadata** | Sans · `11px` (`0.6875rem`) | `400`–`500` | `1.4` / `0` | `--wb-text-muted` | Inline `·`-separated metadata, category names, subtle hints, footers. |
| **Numeric / Metric / KPI** | Mono · `14px–20px` | `600` (SemiBold) | `1.2` / `-0.01em` | `--wb-text` | Always `font-mono tabular-nums`; counters, completion stats, durations. |
| **Timestamp / Date / Version** | Mono · `11px–12px` | `400`–`500` | `1.35` / `0` | `--wb-text-muted` | Always `font-mono tabular-nums`; `2026-12-25`, `09:30`, `v1.0.0`, `14ms`. |
| **Inline Code / Path** | Mono · `11.5px–12px` | `400` | `1.5` / `0` | `--wb-text-secondary` | File paths, JSON, expressions; `px-1.5 py-0.5 rounded bg-[var(--wb-input-bg)] border border-[var(--wb-border)]`. |
| **Interactive Link** | Sans · `12px–13px` | `500` (Medium) | `1.4` / `0` | `--wb-accent` | Underline on hover (`hover:underline`), never styled as a pill button. |
| **Keyboard Shortcut (`<kbd>`)** | Mono · `11px` | `500` | `1.2` / `0` | `--wb-text-secondary` | `px-1.5 py-0.5 rounded border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)]`. |
| **Placeholder Text** | Sans · `12px` | `400` | `1.4` / `0` | `--wb-text-muted` | Concise input example; never replaces a visible field label. |
| **Disabled Text** | Inherited | Inherited | Inherited | `--wb-text-muted` (`opacity-50`) | Always paired with `cursor-not-allowed` / `disabled`. |
| **Semantic Status Text** | Sans · `12px` | `500` (Medium) | `1.4` / `0` | Status token | Paired with concise label or icon (Success / Warning / Danger). |

**Typography Bans**:
- Never use `Inter`, `Roboto`, or system serif defaults for workbench UI.
- Never use ALL-CAPS micro-labels (`uppercase tracking-widest`) for section headers.
- Never place low-opacity ghost/watermark text behind headings or canvases.

---

## 4. Layout, Spacing & Geometry Scale

### Spatial Rhythm (`4px` base unit)
- **Outer Container Padding** ≥ **Inner Child Gap** (minimum container padding `16px` / `p-4`; view content `px-6 py-5`).
- **Workbench Chrome**:
  - TitleBar: `38px` (`.electron-drag` on drag strip; `.electron-no-drag` on every interactive control)
  - ActivityBar: `48px`
  - StatusBar: `24px`
  - Master-Detail / Navigation Sidebar: `224px–260px` (`shrink-0 border-r border-[var(--wb-border)] bg-[var(--wb-sidebar)]`)
- **View Header Bar**: `px-5 py-3.5 border-b border-[var(--wb-border)] flex items-center justify-between gap-4` — Title + subtle counter left, at most 1–2 primary/secondary actions right (`whitespace-nowrap shrink-0`).
- **Content Widths**:
  - Form / Reading / Settings views: `max-w-3xl` (`768px`) or `max-w-4xl` (`896px`).
  - Workspaces (calendars, split master-detail, tables, canvases): full available width (`flex-1 min-w-0 min-h-0`).

### Border Radius Scale (Nested Radius Math: `r_inner = max(2px, r_outer - padding)`)
- **Micro chip / `<kbd>` / status tag**: `4px` (`rounded`)
- **Buttons, inputs, selects, checkboxes, list rows**: `6px` (`rounded-md`)
- **Panels, cards, calendar cells container, code editors**: `8px` (`rounded-lg`)
- **Modals, dialogs, floating command palette**: `12px` (`rounded-xl`)

---

## 5. Comprehensive Component Standards

Every component below defines its exact structure, spacing, tokens, and interactive states (`default`, `hover`, `active`, `focus-visible`, `disabled`). All button and tab labels MUST remain single-line (`whitespace-nowrap shrink-0`).

### 5.1 Buttons
- **Height & Padding**: Default `h-8 px-3` (`32px`, horizontal padding ≈ `2×` vertical); Compact toolbar `h-7 px-2.5` (`28px`); Icon-only square `w-7 h-7` or `w-8 h-8` (MUST include `aria-label` and `title`).
- **Primary CTA** (at most ONE per viewport/dialog — including Restart App actions):
  - `bg-[var(--wb-accent)] hover:bg-[var(--wb-accent-hover)] text-[var(--wb-accent-fg)] rounded-md text-xs font-medium`
  - **NEVER** use harsh orange/amber backgrounds with black text (`bg-amber-500 text-neutral-950` / `text-slate-950`) for restart or warning CTAs.
- **Secondary Button**:
  - `border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] rounded-md text-xs font-medium`
- **Ghost / Toolbar Button**:
  - `bg-transparent hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] rounded-md text-xs font-medium`
- **Destructive Button**:
  - `border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-md text-xs font-medium`
- **Focus & Disabled**: Strictly `outline-none` (no browser or accent `outline` ring). Disabled state uses `disabled:opacity-50 disabled:pointer-events-none`. Show an inline spinner (`14px`) during async actions.

### 5.2 Inputs, Textareas & Unified Connected Selects
- **Single-Line Input**: `h-8 px-3 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none focus:border-[var(--wb-accent)]`.
- **Unified Connected Dropdown (`OboxSelect` / `<obox-select>`)**: Do **NOT** use raw browser `<select>` popups (which look visually detached and ignore theme tokens). Always use `OboxSelect` (from `@obox/api`) or the built-in `<obox-select>` HTML Web Component, where trigger and dropdown panel fuse flush into one continuous elevated surface (`-1px` border overlap, shared `--wb-accent` active border, hairline seam divider, rotating chevron, smooth `140ms` reveal, keyboard navigation, and optional live search).
- **Search Input**: Leading `14px` search icon at `left-2.5`, `pl-8 pr-7`, optional clear `×` button when non-empty.
- **Textarea**: `px-3 py-2 text-xs leading-relaxed rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] outline-none focus:border-[var(--wb-accent)] resize-y`.
- **Validation Error**: Border switches to `border-red-500/60` with an inline `11px` error line (`text-red-400`) directly beneath the field.
- **Secret Fields**: Default `type="password"`, `autoComplete="off"`, with an explicit eye show/hide toggle button.

### 5.3 Checkboxes, Switches & Radio Groups
- **Checkbox**: `16px × 16px` (`w-4 h-4 rounded accent-[var(--wb-accent)]`) paired with clickable `<label>` (`inline-flex items-center gap-2 text-xs text-[var(--wb-text)] cursor-pointer select-none`).
- **Toggle Switch** (for instant on/off preferences): `34px × 18px` track (`rounded-full bg-[var(--wb-border-strong)]` off, `bg-[var(--wb-accent)]` on) with `14px` white thumb sliding via `transform: translateX(...)` (`150ms`).
- **Batch Checklist Toolbar** (multi-select extension/item lists): Header row with title + tabular selected count (`3 / 12`) on left, and `"全选"` / `"全部取消"` ghost/secondary buttons on right, followed by a bounded scrollable `divide-y divide-[var(--wb-border)]` list container (`max-h-64 overflow-y-auto`).

### 5.4 Segmented Controls & Tabs
- **Segmented View Switcher** (e.g., Daily / Weekly / Monthly / Calendar):
  - Container: `inline-flex items-center p-0.5 rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)]`
  - Tab button: `h-7 px-2.5 rounded-[5px] text-xs font-medium whitespace-nowrap transition-colors`
  - Active tab: `bg-[var(--wb-accent-soft)] text-[var(--wb-text)]` (or `bg-[var(--wb-surface-elevated)] text-[var(--wb-text)]`)
  - Inactive tab: `text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)]`
- **Underline Tabs** (for secondary sub-views): `border-b border-[var(--wb-border)]` with `2px` bottom `--wb-accent` indicator on the active tab.

### 5.5 Panels, Cards & Stat Strips
- **Section Panel**: `rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] p-4`. Never nest a bordered card inside another bordered card.
- **Settings Row**: Inside a `divide-y divide-[var(--wb-border)]` stack, `py-4 flex flex-col gap-2` (or horizontal `flex items-center justify-between gap-4` for compact toggles) with Control Label (`13px 600`), Helper Text (`12px --wb-text-secondary`), and control below/right.
- **Metric / Stat Cell**: Recessed flat cell (`rounded-md border border-[var(--wb-border)] bg-[var(--wb-bg)] px-3 py-2`) showing a `11px --wb-text-muted` label above a `16px–18px font-mono font-semibold tabular-nums` value.

### 5.6 Lists, High-Density Tables & Master-Detail Rows
- **List Row**: `min-h-[40px] px-3 py-2 flex items-center justify-between gap-3 hover:bg-[var(--wb-surface-hover)] transition-colors`, separated by `divide-y divide-[var(--wb-border)]`.
- **Selected Row**: `bg-[var(--wb-accent-soft)]` with crisp text contrast; never use thick `border-l-4` accent bars on cards or list containers.
- **Tables**: Sticky `34px` header (`bg-[var(--wb-surface)] border-b border-[var(--wb-border)] text-[11px] font-semibold text-[var(--wb-text-secondary)]`), `38px` rows, left-aligned text, right-aligned `font-mono tabular-nums` numeric columns.
- **Virtualization**: Any list exceeding `40` rows MUST use `VirtualList` (`@obox/api`) or fixed-row-height windowing to stay under memory limits.

### 5.7 Modals, Dialogs & Drawers
- **Backdrop**: `fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4`.
- **Dialog Box**: `w-full max-w-lg rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] shadow-2xl flex flex-col overflow-hidden`.
- **Anatomy**:
  1. Header (`px-5 py-3.5 border-b border-[var(--wb-border)] flex items-center justify-between`): `14px font-semibold` title + close icon button.
  2. Body (`px-5 py-4 overflow-y-auto max-h-[70vh]`): form or confirmation copy.
  3. Footer (`px-5 py-3 border-t border-[var(--wb-border)] flex items-center justify-end gap-2`): Secondary Cancel button + Primary (or Destructive) Confirm button.
- **Keyboard Contract**: `Escape` closes/cancels, backdrop click cancels (unless mid-submission), focus moves inside dialog on open.

### 5.8 Inline Alerts, Restart Banners & Toasts
- **Restart / Action Banner**: Calm elevated surface (`px-4 py-3 rounded-lg border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] text-[var(--wb-text)] text-xs flex items-center justify-between gap-3`) with a subtle `28px` tinted icon badge (`bg-[var(--wb-accent-soft)] text-[var(--wb-accent)]`) and a standard `--wb-accent` / `--wb-accent-fg` action button. Never use orange/amber-filled buttons with black text.
- **Inline Status Banner**: `px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3` using subtle semantic fill/border/text (`emerald` for success, `red` for error, `--wb-surface-elevated` for info/restart). Never add thick left accent stripes.
- **Bottom-Right Desktop Notification (`obox.window.showNotification`)**:
  - Structured format: `title`, optional `subtitle`, `body`, `tone` (`info | success | warning | error`), optional `actions: [{ id, label, primary? }]`.
  - Custom HTML format: `customHtml`, `width`, `height` with `--wb-*` tokens automatically injected.

### 5.9 Tooltips & Popover Menus
- **Tooltip**: `px-2.5 py-1.5 rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] text-[11px] text-[var(--wb-text)] shadow-lg pointer-events-none`.
- **Popover / Context Menu**: `py-1 rounded-lg border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] shadow-xl min-w-[160px]`; items `px-3 py-1.5 text-xs hover:bg-[var(--wb-surface-hover)] flex items-center justify-between gap-4`.

### 5.10 Calendar & Scheduler Grids
- **Month Grid**: 7 equal columns (`grid-cols-7`), `1px solid var(--wb-border)` gridlines, fixed weekday header row (`text-[11px] font-medium text-[var(--wb-text-muted)]`), date numerals in `font-mono tabular-nums`, subtle `--wb-accent` circular indicator for Today, muted text for overflow days from adjacent months, compact single-line event bars with truncation and `+N` overflow trigger.
- **Day / Week Timeline**: Clear date header strip with Today highlight, concise task rows with completion checkbox, due time (`font-mono tabular-nums`), subtle inline category/priority metadata (`·` separated), and quick inline actions on hover.

### 5.11 Mandatory Four-State Completeness
Every view and data container MUST cleanly implement:
1. **Populated**: Structured content with clear focal anchor and primary action.
2. **Empty**: Centered calm container (`border border-dashed border-[var(--wb-border)] rounded-lg py-12 px-6`), clear explanation in `--wb-text-secondary`, and one actionable Primary CTA button.
3. **Loading**: Inline `14px` spinner or geometry-matched subtle shimmer skeleton (`bg-[var(--wb-surface-hover)] animate-pulse`).
4. **Error**: Inline semantic danger banner with human-readable message and a Retry button.

---

## 6. Vite Micro-Frontend & Sandboxed HTML Theme/i18n Contract

Extensions built with **Vite + React / Vue / Svelte** (`entry: "dist/index.html"`) or standalone HTML (`entry: "ui/index.html"`) run inside `SandboxMicroApp` (desktop) and the Web Portal modal (browser). obox automatically:
- Serves `dist/assets/*.js`, `*.css`, fonts, and images with strict path confinement (blocking `data/` and `storage/`).
- Rewrites root-relative `/assets/` paths (setting `base: './'` in `vite.config.ts` is still mandatory best practice).
- Injects `window.obox` RPC bridge (`commands`, `window`, `workspace`, `env`, `db`, `python`, `net`, `ai`, `permissions`).
- Injects **Standard HTML Web Components (`<obox-*>`)** and global `outline: none` base styles automatically (zero imports required).
- Applies all `--wb-*` CSS variables (including `--wb-font-family`, `--wb-font-size`, and Liquid Glass tokens) to `:root` and dispatches `obox:theme` and `obox:i18n` `postMessage` events on load and on every live theme/locale change.

### 6.1 Built-in Standard HTML Web Components (`<obox-*>`) — 54 Ant Design-Inspired Tags

Both the main Electron workbench (used directly by all four core system extensions: `apps`, `extensions`, `settings`, `web`) and every sandboxed HTML (`ui/index.html`) or Vite micro-frontend (`dist/index.html`, whether plain HTML, React 19, Vue 3, or Svelte) automatically register **54 Ant Design-inspired Shadow DOM Custom Elements** (`window.oboxUI.tags`) plus `window.oboxUI.message.{info,success,warning,error,loading}()` before scripts run. Because Shadow DOM inherits CSS Custom Properties from `:root`, every `<obox-*>` tag automatically adapts to Dark, Light, Liquid Glass, and custom `.oix` themes as well as `--wb-font-family`, `--wb-font-size`, and global `outline: none` with zero imports or boilerplate CSS:

| Category | Built-in Tags (`<obox-*>`) | Highlights & Events |
| :--- | :--- | :--- |
| **General (3)** | `<obox-button>`, `<obox-typography>`, `<obox-divider>` | `variant="primary\|secondary\|dashed\|text\|link\|ghost\|danger"`, `size="xs\|sm\|md\|lg"`, `shape`, `loading`, `copyable` (`obox-copy`) |
| **Layout (4)** | `<obox-space>`, `<obox-flex>`, `<obox-row>`, `<obox-col>` | 24-column grid (`span`, `offset`, `gutter`), flex & spacing containers |
| **Navigation (10)** | `<obox-tabs>`, `<obox-tab>`, `<obox-breadcrumb>`, `<obox-breadcrumb-item>`, `<obox-dropdown>`, `<obox-menu>`, `<obox-menu-item>`, `<obox-pagination>`, `<obox-steps>`, `<obox-step>` | `variant="segmented\|line\|card"`, `.items` dropdowns, keyboard/click events (`obox-change`, `obox-select`) |
| **Data Entry (12)** | `<obox-input>`, `<obox-textarea>`, `<obox-input-number>`, `<obox-select>`, `<obox-checkbox>`, `<obox-radio-group>`, `<obox-radio>`, `<obox-switch>`, `<obox-slider>`, `<obox-rate>`, `<obox-segmented>`, `<obox-form-item>` | `allow-clear`, `mono`, `searchable` flush-connected `<obox-select>` (`.options` or `<option>`), `obox-input` / `obox-change` / `obox-clear` |
| **Data Display (17)** | `<obox-card>`, `<obox-badge>`, `<obox-tag>`, `<obox-avatar>`, `<obox-collapse>`, `<obox-collapse-panel>`, `<obox-descriptions>`, `<obox-descriptions-item>`, `<obox-empty>`, `<obox-list>`, `<obox-list-item>`, `<obox-popover>`, `<obox-statistic>`, `<obox-table>`, `<obox-timeline>`, `<obox-timeline-item>`, `<obox-tooltip>` | Status dot `<obox-badge status="...">`, `.columns`/`.dataSource` `<obox-table>` (`obox-row-click`), `slot="actions"`, `slot="extra"` |
| **Feedback (8)** | `<obox-alert>`, `<obox-drawer>`, `<obox-modal>`, `<obox-popconfirm>`, `<obox-progress>`, `<obox-result>`, `<obox-skeleton>`, `<obox-spin>` + `window.oboxUI.message` | Calm elevated `<obox-alert>`, `<obox-modal>` (`obox-ok`, `obox-cancel`), `<obox-popconfirm>` (`obox-confirm`), `line\|circle` `<obox-progress>` |

> **React 19 JSX Event Binding**: In React 19 (including all system extensions and Vite React micro-apps), bind custom element events with lowercase `onobox-*` props (e.g. `onobox-change`, `onobox-input`, `onobox-clear`, `onobox-ok`, `onobox-cancel`, `onobox-select`, `onobox-confirm`, `onobox-close`), reading `e.detail`. In vanilla HTML / Vue / Svelte, both `obox-*` and standard `change` / `input` events are dispatched.

```ts
// Recommended React hook inside Vite micro-frontends
window.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'obox:theme') {
    document.documentElement.classList.toggle('dark', msg.themeType === 'dark');
    document.documentElement.dataset.themeGlass = msg.glass ? 'true' : 'false';
  }
  if (msg.type === 'obox:i18n' && typeof msg.locale === 'string') {
    document.documentElement.lang = msg.locale;
  }
});
```

---

## 7. Internationalization (i18n), Accessibility & Memory Checklist

- **i18n**: Ship `i18n/zh-CN.json` and `i18n/en-US.json` (and optionally `i18n/ja-JP.json`). Never concatenate raw English fragments into Chinese/Japanese copy; use `{count}`, `{name}` placeholders.
- **Accessibility**: WCAG AA contrast (`≥4.5:1` body text, `≥3:1` large text & UI borders) across Dark, Light, and Liquid Glass themes; strictly `outline: none` on buttons and inputs (use `--wb-accent` border/background cues instead); `aria-label` + `title` on every icon-only button; full `Escape` / `Enter` keyboard support.
- **Low-Memory Discipline**: Keep micro-app bundles lean (tree-shaken icons, no heavy unused frameworks), virtualize lists `>40` rows, release canvases (`width = 0; height = 0`) and `addEventListener`/`setInterval` handles on unmount.
