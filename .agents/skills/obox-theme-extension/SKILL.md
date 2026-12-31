---
name: obox-theme-extension
description: Guide for authoring standalone obox theme extensions (.oix), including semantic ThemeTokens, WCAG contrast verification, and translucent Liquid Glass themes.
---

# obox Theme Extension Skill

Use this skill when creating a standalone color theme or Liquid Glass theme package for obox. Ensure all tokens satisfy root **`/DESIGN.md`** §2 contrast/optical rules; if the theme package also ships a preview or studio micro-app, delegate UI development to **`.agents/skills/obox-frontend-design/SKILL.md`**, build it strictly with obox's built-in `<obox-*>` Web Components (no third-party UI kits), and use `obox.workspace.fs.*` / `obox.net.fetch(...)` if any file or network access is needed.

## 1. Repository & Package Layout

Theme extensions are strictly platform-independent (`runtime: "js"` — never use Rust/C/C++/Python) and require only 4 lightweight files:

```text
theme-my-style/
├── manifest.json          # Declares contributes.themes (Light and/or Dark variants)
├── extensions.js          # Minimal activate(context, obox) / deactivate() lifecycle
├── i18n/
│   ├── zh-CN.json
│   ├── en-US.json
│   └── ja-JP.json
└── README.md
```

## 2. Required `ThemeContribution` Schema

Set `"category": "themes"` in `manifest.json` for pure theme packages. Every theme entry inside `contributes.themes` MUST supply all 19 semantic tokens in `tokens` and declare `type: "light" | "dark"`:

```json
{
  "id": "my-theme-light",
  "label": {
    "zh-CN": "我的浅色主题",
    "en-US": "My Light Theme",
    "ja-JP": "マイライトテーマ"
  },
  "type": "light",
  "glass": true,
  "tokens": {
    "bg": "#eef3f9",
    "surface": "rgba(255, 255, 255, 0.72)",
    "surfaceElevated": "rgba(255, 255, 255, 0.86)",
    "surfaceHover": "rgba(255, 255, 255, 0.90)",
    "titlebar": "rgba(244, 248, 253, 0.74)",
    "activitybar": "rgba(239, 245, 252, 0.72)",
    "sidebar": "rgba(243, 247, 253, 0.68)",
    "statusbar": "rgba(240, 245, 252, 0.78)",
    "statusbarText": "#3c4a5e",
    "border": "rgba(15, 23, 42, 0.10)",
    "borderStrong": "rgba(15, 23, 42, 0.18)",
    "text": "#0f172a",
    "textSecondary": "#3b4758",
    "textMuted": "#64748b",
    "accent": "#007aff",
    "accentHover": "#0062cc",
    "accentFg": "#ffffff",
    "accentSoft": "rgba(0, 122, 255, 0.14)",
    "inputBg": "rgba(255, 255, 255, 0.76)",
    "glassBlur": "26px",
    "glassSaturate": "185%",
    "glassSpecular": "rgba(255, 255, 255, 0.72)",
    "glassBackdrop": "radial-gradient(circle at 14% 12%, rgba(90, 200, 250, 0.24), transparent 44%), radial-gradient(circle at 86% 18%, rgba(175, 130, 255, 0.20), transparent 42%), radial-gradient(circle at 52% 90%, rgba(56, 189, 248, 0.16), transparent 48%), linear-gradient(155deg, #edf3fb 0%, #e4ecf8 50%, #eef2f9 100%)"
  }
}
```

## 3. Minimal Lifecycle (`extensions.js`)

```js
export function activate() {
  return { ready: true };
}

export function deactivate() {
  // No-op for pure theme extensions
}
```

## 4. Quality & Contrast Checklist

1. **Always pair Light + Dark** when designing a signature theme system.
2. **Contrast Audit**: Verify `text` over `bg`/`surface` achieves ≥7:1, `textSecondary` ≥4.5:1, and `accentFg` over `accent` ≥4.5:1.
3. **Liquid Glass Legibility**: Keep translucent surfaces between `0.62–0.86` alpha on Light glass and `0.56–0.78` alpha on Dark glass, paired with subtle specular top highlights and clean 1px borders so dense text and tables never turn muddy.
4. **Package cleanly**: Zip `manifest.json`, `extensions.js`, and `i18n/` into `{name}.{author}-{version}.oix` with `author !== "obox"`.
