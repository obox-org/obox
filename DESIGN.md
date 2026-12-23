# DESIGN.md — obox Extension Unified Visual Design Specification

This document is the authoritative visual and interaction design specification for all **obox** system views, micro-frontend apps, standalone HTML sandboxes, and theme extensions. Every extension MUST adhere to this specification so that tools built in React, HTML/CSS, Rust-backed UIs, or Python-backed UIs feel like one cohesive native desktop workbench.

---

## 1. Design Philosophy

1. **Precision Desktop Workbench**: obox is a calm, high-density utility workbench — never a marketing page or noisy dashboard. Every pixel earns its space through clear hierarchy, sharp 1px structural borders, and predictable keyboard-first controls.
2. **Token-Driven Theme Adaptability**: Extensions MUST NEVER hardcode background or text colors (`#121417`, `#ffffff`, `bg-slate-900`, `text-gray-400`). Always bind to `--wb-*` CSS custom properties so extensions seamlessly adapt to Dark, Light, and translucent **Liquid Glass** themes.
3. **Calm Restraint (Zero-Pill Clutter)**: Avoid badge walls, floating pill tags on every metadata item, glowing neon borders, or nested card sandwiches. Communicate metadata via typographic weight, tabular monospace alignment, and subtle inline `·` separators.
4. **Native-Feeling Responsiveness**: Instant visual feedback (`120ms–180ms` ease-out transitions), full keyboard navigation (`Tab`, `Enter`, `Escape`, `↑`/`↓`), and automatic respect for `prefers-reduced-motion: reduce`.

---

## 2. Semantic Color Token System (`--wb-*`)

All themes register 19 core semantic tokens plus optional glass surface tokens. Extensions receive these automatically on `:root` (React views) and via `window.addEventListener('message', ...)` `obox:theme` broadcasts (sandboxed HTML micro-apps).

| Token | Role | Usage Rules |
| :--- | :--- | :--- |
| `--wb-bg` | Primary canvas background | Root container of views & micro-apps. |
| `--wb-surface` | Panel / card / section surface | Primary raised blocks, list containers, settings cards. |
| `--wb-surface-elevated` | Popover / modal / menu surface | Dropdowns, command palette, floating dialogs, tooltips. |
| `--wb-surface-hover` | Interactive hover surface | Button hover, list row hover, sidebar item hover. |
| `--wb-titlebar` | Top chrome bar | Frameless titlebar / micro-app header chrome. |
| `--wb-activitybar` | Narrow left icon rail | Fixed 48px navigation rail. |
| `--wb-sidebar` | Secondary navigation pane | Settings category rail, extension list sidebar (`220px–256px`). |
| `--wb-statusbar` | Bottom 24px bar | Compact status indicators & contextual triggers. |
| `--wb-statusbar-text` | Status bar foreground | Legible ≥4.5:1 contrast over `--wb-statusbar`. |
| `--wb-border` | Hairline structural divider | Standard 1px section borders, table dividers, card outlines. |
| `--wb-border-strong` | Input & interactive border | Form fields, secondary buttons, focused container edges. |
| `--wb-text` | Primary foreground text | Headings, primary labels, active controls (target ≥7:1 contrast). |
| `--wb-text-secondary` | Secondary body copy | Descriptions, subtitles, unselected nav items (target ≥4.5:1). |
| `--wb-text-muted` | Tertiary / hint / path text | File paths below names, placeholders, timestamps, metadata keys. |
| `--wb-accent` | Primary brand/action color | Primary CTA buttons, active rings, checked controls, active icons. |
| `--wb-accent-hover` | Primary CTA hover | Hover state for solid `--wb-accent` buttons. |
| `--wb-accent-fg` | Text on `--wb-accent` | Typically `#ffffff`; MUST maintain ≥4.5:1 contrast on `--wb-accent`. |
| `--wb-accent-soft` | Tinted selection fill | Active nav item fill, selected theme card tint, focus halo. |
| `--wb-input-bg` | Form input fill | Text inputs, textareas, selects, code boxes. |

### Status Semantic Tokens (Host Defaults)
- `--wb-success`: `#22c55e` (Ready / Connected / Installed)
- `--wb-warning`: `#f59e0b` (In-progress / Caution / Unverified)
- `--wb-danger`: `#ef4444` (Error / Destructive action / Failure)

### Translucent & Liquid Glass Theme Tokens (Optional)
Glass themes (such as **iOS 27 Liquid Glass**) may declare `glass: true` and supply translucent `rgba(...)` values for `--wb-surface`, `--wb-sidebar`, `--wb-titlebar`, and `--wb-surface-elevated`, plus optional:
- `--wb-glass-blur` (e.g., `24px`)
- `--wb-glass-saturate` (e.g., `185%`)
- `--wb-glass-specular` (top-edge hairline specular highlight `rgba(255, 255, 255, 0.35)` / `0.14`)
- `--wb-glass-shadow` (soft optical depth shadow)

When `:root[data-theme-glass="true"]` is active, obox automatically elevates translucent surfaces with frosted backdrop filters and crisp specular hairlines. Extensions that rely purely on `--wb-*` tokens inherit Liquid Glass fidelity automatically.

---

## 3. Typography & Hierarchy

- **UI Sans Font**: `'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
- **Monospace & Numerals**: `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace` with `font-variant-numeric: tabular-nums`
- **Base Size**: Inherited from `--wb-font-size` (default `14px`, user-configurable `13px–16px`).

| Level | Size / Weight | Tracking / Leading | Usage |
| :--- | :--- | :--- | :--- |
| **Page / App Title** | `18px` (`text-lg`) / `600` | `tracking-tight`, `leading-snug` | Top header of a view or micro-app (one per view). |
| **Section Heading** | `14px` (`text-sm`) / `600` | `tracking-tight`, `leading-snug` | Group headings, panel titles, modal headers. |
| **Control Label / Item Title** | `12px–13px` (`text-xs`) / `600` | `leading-normal` | Setting titles, list primary row, toolbar labels. |
| **Body / Description** | `12px` (`text-xs`) / `400` | `leading-relaxed` (`1.6`) | Helper text, descriptions in `--wb-text-secondary`. |
| **Caption / Path / Metadata** | `11px` (`text-[11px]`) / `400` | `leading-normal`, `font-mono` | File paths under names, extension IDs, timestamps, version numbers. |

**Mandatory Rule**: Every numeric counter, duration (`12ms`, `1.42s`), version (`v1.0.0`), port, token count, and timestamp MUST use `font-mono tabular-nums` so numbers align cleanly and never jitter during updates.

---

## 4. Layout, Spacing & Elevation Geometry

### Grid & Spacing Rhythm (`4px` base unit)
- **Workbench Chrome**:
  - TitleBar height: `38px` (frameless draggable region `.electron-drag`; buttons MUST carry `.electron-no-drag`)
  - ActivityBar width: `48px` (icon-only, tooltip on hover)
  - StatusBar height: `24px`
  - Settings / Master-Detail Sidebar width: `224px–256px`
- **View Header**: `px-6 pt-5 pb-3 border-b border-[var(--wb-border)]` with title left and at most `1–2` primary action buttons right (`whitespace-nowrap shrink-0`).
- **Content Max Width**: Reading/form views (Settings, forms, detail panes) constrain to `max-w-3xl` (`768px`) or `max-w-4xl` (`896px`) with `px-6 py-5` padding. Data-dense workspaces (tables, charts, split canvases) may use full available width.
- **Section Separation**: Prefer `divide-y divide-[var(--wb-border)]` with `py-5` vertical rhythm over stacking separate bordered cards for every field.

### Border Radius Scale
- **Inline badge / kbd / micro chip**: `4px` (`rounded`)
- **Inputs, selects, buttons, list items**: `6px` (`rounded-md`)
- **Cards, panels, code editors, chart frames**: `8px` (`rounded-lg`)
- **Modals, floating search bar, command palette**: `12px` (`rounded-xl`)

### Single-Elevation Depth Rule
- Use crisp `1px solid var(--wb-border)` boundaries for structural separation.
- **Never nest cards inside cards** (at most one elevated surface container per logical group; inner items use subtle dividers or flat `--wb-bg` recessed inset cells).

---

## 5. Component Standards

### Buttons
- **Primary Action**: `bg-[var(--wb-accent)] hover:bg-[var(--wb-accent-hover)] text-[var(--wb-accent-fg)] px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0`
- **Secondary Action**: `border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0`
- **Subtle / Ghost Action**: `hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] px-2.5 py-1.5 rounded-md text-xs`
- **Destructive Action**: `border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-400 px-3 py-1.5 rounded-md text-xs font-medium`
- Always include `disabled:opacity-50 disabled:pointer-events-none` and an inline `Loader2 animate-spin` during async operations.

### Inputs, Selects & Toggles
- Height: `30px–34px` (`py-1.5 px-3 text-xs rounded-md`).
- Border & Focus: `border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none focus:border-[var(--wb-accent)]`.
- Secret Inputs (API Keys, Passwords): Always `type="password"` by default with an explicit eye show/hide toggle button and `autoComplete="off"`.

### Lists, Search Rows & High-Density Tables
- Row height: `36px–48px` (`px-3 py-2`).
- Primary title on line 1 (`text-xs font-medium text-[var(--wb-text)] truncate`), secondary detail/path directly below (`text-[11px] text-[var(--wb-text-muted)] truncate`).
- Lists with `>40` items MUST use `VirtualList` from `@obox/api` to keep DOM node count low and memory under budget.

### State Completeness (Mandatory for Every Extension View)
Every view MUST cleanly handle all four states:
1. **Populated**: Structured rows, panels, or charts with clear primary action.
2. **Empty**: Concise explanation of why it is empty + one actionable CTA or hint.
3. **Loading**: Inline spinner or geometry-matched skeleton placeholder.
4. **Error**: Inline semantic alert strip (`border-red-500/40 bg-red-500/10 text-red-400 text-xs px-3 py-2 rounded-md`) with actionable recovery text — never use `window.alert()`.

---

## 6. Sandboxed HTML & Vite-Compiled Micro-App Theme Sync Contract

Standalone HTML (`entry: "ui/index.html"`) and Vite-compiled (`entry: "dist/index.html"`, Vue 3 / React / Svelte) micro-apps run inside `SandboxMicroApp`. obox automatically injects `window.obox` and applies all `--wb-*` CSS variables to `:root` whenever `obox:theme` messages arrive. Extensions may also subscribe programmatically:

```js
window.obox?.window?.onDidChangeTheme?.((theme) => {
  document.documentElement.classList.toggle('dark', theme.themeType === 'dark');
});
```

### Bottom-Right Desktop Notifications (`obox.window.showNotification`)
- **Fixed Structured Format** (default): Renders a tone-coded left accent bar (`info` / `success` / `warning` / `error`), icon, title, optional subtitle, body text, optional action buttons (`actions: [{ id, label, primary? }]`), and dismiss button anchored cleanly to the bottom-right workArea.
- **Custom HTML Format** (`customHtml`): Renders inside a sandboxed transparent card (`width`, `height`) with `window.oboxNotification = { id, close(), emitAction(actionId, payload) }` and all `--wb-*` tokens pre-injected so custom reminders match the active workbench theme.

---

## 7. Internationalization (i18n) & Accessibility Checklist

- Provide `i18n/zh-CN.json`, `i18n/en-US.json`, and `i18n/ja-JP.json` (or localized objects `{ "zh-CN": "...", "en-US": "...", "ja-JP": "..." }`) for all user-facing strings.
- Never concatenate untranslated English fragments into Chinese/Japanese sentences; use parameterized placeholders (`{count}`, `{name}`).
- Every icon-only button MUST have `aria-label` and `title`.
- Maintain WCAG AA contrast (`≥4.5:1` for normal text, `≥3:1` for large text and UI controls) across BOTH light and dark themes, including translucent glass themes.
- Avoid `window.alert`, `window.confirm`, `window.prompt`, and `window.open`; use `obox.window.showInformationMessage`, `obox.window.showInputBox`, `obox.window.showQuickPick`, or inline confirmation UI.
