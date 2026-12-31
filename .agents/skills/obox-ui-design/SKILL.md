---
name: obox-ui-design
description: Visual and UX design playbook for building obox extension interfaces compliant with DESIGN.md, --wb-* semantic tokens, Liquid Glass themes, VirtualList, and low-memory rules. Delegates Vite (React/Vue/Svelte) frontend engineering to obox-frontend-design.
---

# obox Extension UI Design Skill

> **Mandatory Delegation**: Whenever building an extension UI with **Vite** (React / Vue / Svelte — recommended for all rich micro-apps), you **MUST** load and follow **`.agents/skills/obox-frontend-design/SKILL.md`** together with root **`/DESIGN.md`**.

Use this skill alongside `obox-frontend-design` whenever styling React views or lightweight single-file HTML sandboxes (`ui/index.html`). Always align strictly with `/DESIGN.md` (including §3 Text-Type Matrix and §5 Component Standards).

## 1. Mandatory Styling Rules

1. **Zero Hardcoded Colors**: Never write raw hex fills (`#1e1e1e`, `#ffffff`) or fixed Tailwind palette backgrounds (`bg-zinc-900`, `bg-white`). Use `--wb-*` tokens exclusively:
   - Canvas: `var(--wb-bg)`
   - Surfaces / Panels: `var(--wb-surface)`, `var(--wb-surface-elevated)`, `var(--wb-surface-hover)`
   - Borders: `var(--wb-border)`, `var(--wb-border-strong)`
   - Text: `var(--wb-text)`, `var(--wb-text-secondary)`, `var(--wb-text-muted)`
   - Accent: `var(--wb-accent)`, `var(--wb-accent-hover)`, `var(--wb-accent-fg)`, `var(--wb-accent-soft)`
   - Inputs: `var(--wb-input-bg)`
2. **Typography & Tabular Data**:
   - UI sans: inherit `var(--wb-font-family)` (defaults to bundled HarmonyOS Sans, or any installed font on the user's current OS).
   - Numeric / code / timestamps / paths: `'JetBrains Mono', monospace` with `font-variant-numeric: tabular-nums`.
3. **Built-in `<obox-*>` Components First & Zero Focus Outlines**:
   - **Always prefer the 54 built-in `<obox-*>` Web Components** (`<obox-button>`, `<obox-input>`, `<obox-select>`, `<obox-switch>`, `<obox-checkbox>`, `<obox-tabs>`, `<obox-card>`, `<obox-tag>`, `<obox-modal>`, `<obox-alert>`, `<obox-empty>`, `<obox-spin>`, etc.) over raw HTML `<button>`/`<input>`/`<select>`/`<textarea>` elements or external UI libraries.
   - ALL buttons, inputs, and interactive controls MUST set `outline: none` (never allow browser orange/yellow focus outlines).
   - NEVER use orange/amber-filled buttons with black text (`bg-amber-500 text-neutral-950`); use `<obox-alert>` paired with `<obox-button slot="actions" variant="primary">`.
4. **Zero-Pill Discipline**:
   - Do NOT wrap every tag, category, version, or status label in rounded pill badges.
   - Use plain inline metadata separated by `·` in `--wb-text-muted`, reserving subtle rectangular status indicators (`<obox-tag>` or `<obox-badge>`) for genuinely actionable state (e.g. `Running`, `Error`, `Connected`).
5. **Single-Elevation Depth**:
   - Use crisp `1px solid var(--wb-border)` boundaries and `divide-y divide-[var(--wb-border)]`.
   - Never nest bordered cards inside bordered cards.
6. **Host APIs Only & No Native Browser Dialogs**:
   - Never call `window.alert()`, `window.confirm()`, `window.prompt()`, or `window.open()` — use `<obox-modal>`, `<obox-popconfirm>`, `<obox-alert>`, or `window.oboxUI.message`.
   - Perform all file I/O, storage, and external network calls exclusively via `window.obox.workspace.fs.*`, `window.obox.db.*`, `window.obox.net.fetch(...)`, `window.obox.ai.chat(...)`, and `window.obox.native.*` (backed by Rust host implementations inside `obox`, never bypassed via raw external `fetch()` or extension-side Rust/C/C++/Python file/network scripts).

## 2. Built-in `<obox-*>` Standard HTML Web Components (54 AntD-Inspired Tags)

For both standalone `ui/index.html` micro-apps and Vite React/Vue/Svelte apps (as well as all 4 core system extensions), obox automatically injects **54 Ant Design-inspired Shadow DOM Web Components** (`window.oboxUI.tags`) plus `window.oboxUI.message`, `window.obox`, global `outline: none`, and live `--wb-*` theme & `--wb-font-family` sync. Zero imports or external CSS required:

- **General**: `<obox-button>`, `<obox-typography>`, `<obox-divider>`
- **Layout**: `<obox-space>`, `<obox-flex>`, `<obox-row>`, `<obox-col>`
- **Navigation**: `<obox-tabs>`, `<obox-tab>`, `<obox-breadcrumb>`, `<obox-breadcrumb-item>`, `<obox-dropdown>`, `<obox-menu>`, `<obox-menu-item>`, `<obox-pagination>`, `<obox-steps>`, `<obox-step>`
- **Data Entry**: `<obox-input>`, `<obox-textarea>`, `<obox-input-number>`, `<obox-select>`, `<obox-checkbox>`, `<obox-radio-group>`, `<obox-radio>`, `<obox-switch>`, `<obox-slider>`, `<obox-rate>`, `<obox-segmented>`, `<obox-form-item>`
- **Data Display**: `<obox-card>`, `<obox-badge>`, `<obox-tag>`, `<obox-avatar>`, `<obox-collapse>`, `<obox-collapse-panel>`, `<obox-descriptions>`, `<obox-descriptions-item>`, `<obox-empty>`, `<obox-list>`, `<obox-list-item>`, `<obox-popover>`, `<obox-statistic>`, `<obox-table>`, `<obox-timeline>`, `<obox-timeline-item>`, `<obox-tooltip>`
- **Feedback**: `<obox-alert>`, `<obox-drawer>`, `<obox-modal>`, `<obox-popconfirm>`, `<obox-progress>`, `<obox-result>`, `<obox-skeleton>`, `<obox-spin>`, `window.oboxUI.message`

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    :root {
      --wb-bg: #121417; --wb-surface: #181b20; --wb-surface-elevated: #20242b;
      --wb-surface-hover: #262b33; --wb-border: #262b34; --wb-border-strong: #363d49;
      --wb-text: #eef1f6; --wb-text-secondary: #a8b0be; --wb-text-muted: #727b8a;
      --wb-accent: #3b82f6; --wb-accent-hover: #2563eb; --wb-accent-fg: #ffffff;
      --wb-accent-soft: rgba(59, 130, 246, 0.15); --wb-input-bg: #111418;
      --wb-font-family: 'HarmonyOS Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      --wb-font-size: 14px;
    }
    * { box-sizing: border-box; outline: none !important; }
    html, body {
      margin: 0; height: 100%; background: var(--wb-bg); color: var(--wb-text);
      font-family: var(--wb-font-family); font-size: var(--wb-font-size); line-height: 1.5;
    }
    main { height: 100%; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
    .mono { font-family: 'JetBrains Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums; }
  </style>
</head>
<body>
  <main>
    <obox-card title="My Utility" subtitle="Auto-themed with Dark / Light / Liquid Glass">
      <obox-button slot="actions" variant="primary" id="runBtn">Run</obox-button>
      <div style="display:flex;flex-direction:column;gap:12px">
        <obox-tabs id="modeTabs" value="fast">
          <obox-tab value="fast">Fast</obox-tab>
          <obox-tab value="deep">Deep</obox-tab>
        </obox-tabs>
        <obox-input id="queryInput" label="Target" placeholder="Enter value..."></obox-input>
        <obox-select id="fmtSelect" label="Format" value="json" searchable>
          <option value="json">JSON</option>
          <option value="yaml">YAML</option>
        </obox-select>
        <obox-switch id="autoSwitch" checked label="Auto-save results"></obox-switch>
      </div>
    </obox-card>
  </main>
  <script>
    document.getElementById('fmtSelect').addEventListener('change', (e) => {
      console.log('Selected format:', e.detail.value);
    });
    document.getElementById('runBtn').addEventListener('click', async () => {
      if (window.obox?.commands) {
        await window.obox.commands.executeCommand('myTool.run', document.getElementById('queryInput').value);
      }
    });
  </script>
</body>
</html>
```

## 3. Performance & Memory Checklist for Extension UIs

- **Virtualize long lists**: Any list `> 40` items MUST use `VirtualList` (`@obox/api`) or fixed-row-height scroll windowing.
- **Lazy media & canvas cleanup**: Use `LazyImage` / `loading="lazy"` and zero out `<canvas>` dimensions (`canvas.width = 0; canvas.height = 0`) on `pagehide` / unmount.
- **Cleanup listeners**: Always pair every `addEventListener`, `setInterval`, `setTimeout`, and `ResizeObserver` with teardown in `useEffect` cleanup or `pagehide`.
- **Complete UI states**: Always implement populated, empty, loading, and inline error states.
