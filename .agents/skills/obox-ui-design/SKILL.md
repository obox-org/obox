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
   - UI sans: `'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
   - Numeric / code / timestamps / paths: `'JetBrains Mono', monospace` with `font-variant-numeric: tabular-nums`
3. **Zero-Pill Discipline**:
   - Do NOT wrap every tag, category, version, or status label in rounded pill badges.
   - Use plain inline metadata separated by `·` in `--wb-text-muted`, reserving subtle rectangular status indicators (`rounded px-2 py-0.5 border`) for genuinely actionable state (e.g. `Running`, `Error`, `Connected`).
4. **Single-Elevation Depth**:
   - Use crisp `1px solid var(--wb-border)` boundaries and `divide-y divide-[var(--wb-border)]`.
   - Never nest bordered cards inside bordered cards.
5. **No Native Browser Dialogs**:
   - Never call `window.alert()`, `window.confirm()`, `window.prompt()`, or `window.open()`.

## 2. Sandboxed HTML Micro-App Starter Template

Copy this baseline into `ui/index.html` to guarantee automatic Dark, Light, and iOS 27 Liquid Glass theme adaptation plus i18n sync:

```html
<!doctype html>
<html lang="en">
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
      --wb-glass-blur: 24px; --wb-glass-saturate: 185%;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; height: 100%; background: var(--wb-bg); color: var(--wb-text);
      font: 13px/1.5 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    }
    .panel {
      background: var(--wb-surface); border: 1px solid var(--wb-border); border-radius: 8px;
    }
    :root[data-theme-glass="true"] .panel {
      backdrop-filter: blur(var(--wb-glass-blur)) saturate(var(--wb-glass-saturate));
      -webkit-backdrop-filter: blur(var(--wb-glass-blur)) saturate(var(--wb-glass-saturate));
      box-shadow: inset 0 1px 0 var(--wb-glass-specular, rgba(255,255,255,0.22));
    }
    .mono { font-family: 'JetBrains Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums; }
  </style>
</head>
<body>
  <main id="app" style="height:100%;display:flex;flex-direction:column;"></main>
  <script>
    window.addEventListener('message', (e) => {
      const m = e.data;
      if (!m || m.type !== 'obox:theme') return;
      const r = document.documentElement;
      r.classList.toggle('dark', m.themeType === 'dark');
      r.dataset.themeGlass = m.glass ? 'true' : 'false';
      const keys = {
        bg: '--wb-bg', surface: '--wb-surface', surfaceElevated: '--wb-surface-elevated',
        surfaceHover: '--wb-surface-hover', border: '--wb-border', borderStrong: '--wb-border-strong',
        text: '--wb-text', textSecondary: '--wb-text-secondary', textMuted: '--wb-text-muted',
        accent: '--wb-accent', accentHover: '--wb-accent-hover', accentFg: '--wb-accent-fg',
        accentSoft: '--wb-accent-soft', inputBg: '--wb-input-bg',
        glassBlur: '--wb-glass-blur', glassSaturate: '--wb-glass-saturate',
        glassSpecular: '--wb-glass-specular',
      };
      if (m.tokens) {
        for (const [k, cssVar] of Object.entries(keys)) {
          if (m.tokens[k]) r.style.setProperty(cssVar, m.tokens[k]);
        }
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
