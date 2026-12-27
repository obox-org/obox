/**
 * obox — Lightweight Web Portal Shell (Zero-Framework Vanilla HTML/CSS/JS)
 *
 * Served directly by the Electron main-process HTTP server (`src/main/system/webServer.ts`).
 * - Applies the exact active desktop obox theme (all `--wb-*` + Liquid Glass optical tokens
 *   & dynamic specular pointer motion) and active desktop locale (`zh-CN` / `en-US` / `ja-JP`).
 * - Subscribes to live desktop state updates via SSE (`GET /api/events?token=...`) and syncs
 *   every Settings change bidirectionally back to desktop obox via `POST /api/settings`.
 * - Mirrors desktop obox Settings (categories, themes, glass tint, localization, windows &
 *   hardware acceleration per-extension selector, proxy, AI non-secret settings, web,
 *   extensions, user-extension schemas, reset / reset-all, and `settings.json` editor).
 * - Opens every micro-frontend app inside a centered Modal Dialog (`<iframe>`) and bridges
 *   `window.obox.*` `postMessage` calls to `POST /api/rpc` in the Electron main process.
 * - Uses strict DOM `textContent` / `createElementNS` rendering (no unsafe `innerHTML`)
 *   and includes the per-session CSRF token in `X-Obox-Web-Token`.
 */

import type {
  WebServerExtensionSettingSchema,
  WebServerExtensionSummary,
  WebServerGlassTintPresetItem,
  WebServerThemePresetItem,
} from './webServer';

export interface WebPortalRenderOptions {
  csrfToken: string;
  locale: string;
  fontSize?: number;
  glassTint?: string;
  hardwareAccelerationActive?: boolean;
  themeType: 'dark' | 'light';
  themeId: string;
  glass: boolean;
  glassDynamic?: boolean;
  glassAdaptive?: boolean;
  tokens: Record<string, string>;
  themes?: WebServerThemePresetItem[];
  glassTintPresets?: WebServerGlassTintPresetItem[];
  i18n?: Record<string, string>;
  extensionSettingSchemas?: WebServerExtensionSettingSchema[];
  extSummaries?: WebServerExtensionSummary[];
  settings?: Record<string, unknown>;
  serverAddress: string;
}

function escapeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeCssValue(value: string): string {
  return String(value || '').replace(/[<>;"'{}]/g, '');
}

const DEFAULT_DARK_TOKENS: Record<string, string> = {
  bg: '#121417',
  surface: '#181b20',
  surfaceElevated: '#1f232a',
  surfaceHover: '#242933',
  titlebar: '#15181d',
  activitybar: '#14171b',
  sidebar: '#16191e',
  statusbar: '#0f1114',
  statusbarText: '#a1a9b8',
  border: '#262b35',
  borderStrong: '#343b48',
  text: '#e6eaf0',
  textSecondary: '#9aa4b2',
  textMuted: '#6b7585',
  accent: '#3b82f6',
  accentHover: '#2563eb',
  accentFg: '#ffffff',
  accentSoft: 'rgba(59, 130, 246, 0.14)',
  inputBg: '#111418',
};

const CSS_TOKEN_MAP: ReadonlyArray<readonly [string, string]> = [
  ['bg', '--wb-bg'],
  ['surface', '--wb-surface'],
  ['surfaceElevated', '--wb-surface-elevated'],
  ['surfaceHover', '--wb-surface-hover'],
  ['titlebar', '--wb-titlebar'],
  ['activitybar', '--wb-activitybar'],
  ['sidebar', '--wb-sidebar'],
  ['statusbar', '--wb-statusbar'],
  ['statusbarText', '--wb-statusbar-text'],
  ['border', '--wb-border'],
  ['borderStrong', '--wb-border-strong'],
  ['text', '--wb-text'],
  ['textSecondary', '--wb-text-secondary'],
  ['textMuted', '--wb-text-muted'],
  ['accent', '--wb-accent'],
  ['accentHover', '--wb-accent-hover'],
  ['accentFg', '--wb-accent-fg'],
  ['accentSoft', '--wb-accent-soft'],
  ['inputBg', '--wb-input-bg'],
  ['glassBlur', '--wb-glass-blur'],
  ['glassSaturate', '--wb-glass-saturate'],
  ['glassSpecular', '--wb-glass-specular'],
  ['glassRim', '--wb-glass-rim'],
  ['glassTint', '--wb-glass-tint'],
  ['glassCaustic', '--wb-glass-caustic'],
  ['glassBackdrop', '--wb-glass-backdrop'],
  ['glassShadow', '--wb-glass-shadow'],
];

export function renderWebPortalHtml(opts: WebPortalRenderOptions): string {
  const mergedTokens: Record<string, string> = { ...DEFAULT_DARK_TOKENS, ...(opts.tokens || {}) };
  const fontSize = typeof opts.fontSize === 'number' && Number.isFinite(opts.fontSize) ? opts.fontSize : 13;
  const tokenPairs = CSS_TOKEN_MAP
    .filter(([key]) => typeof mergedTokens[key] === 'string' && mergedTokens[key].length > 0)
    .map(([key, cssVar]) => `${cssVar}:${escapeCssValue(mergedTokens[key])}`);
  tokenPairs.push(`--wb-font-size:${fontSize}px`);
  const tokenCss = tokenPairs.join(';');

  const bootstrap = escapeJsonForScript({
    token: opts.csrfToken,
    locale: opts.locale || 'zh-CN',
    fontSize,
    glassTint: opts.glassTint || 'auto',
    hardwareAccelerationActive: Boolean(opts.hardwareAccelerationActive),
    themeType: opts.themeType === 'light' ? 'light' : 'dark',
    themeId: opts.themeId || 'obsidian-slate',
    glass: Boolean(opts.glass),
    glassDynamic: opts.glassDynamic !== false,
    glassAdaptive: Boolean(opts.glassAdaptive),
    tokens: mergedTokens,
    themes: opts.themes ?? [],
    glassTintPresets: opts.glassTintPresets ?? [],
    i18n: opts.i18n ?? {},
    extensionSettingSchemas: opts.extensionSettingSchemas ?? [],
    extSummaries: opts.extSummaries ?? [],
    settings: opts.settings ?? {},
    serverAddress: opts.serverAddress,
  });

  const colorScheme = opts.themeType === 'light' ? 'light' : 'dark';
  const htmlLang = opts.locale === 'en-US' ? 'en' : opts.locale === 'ja-JP' ? 'ja' : 'zh-CN';
  const glassAttr = opts.glass ? ' data-theme-glass="true"' : '';
  const glassDynamicAttr = opts.glass && opts.glassDynamic !== false ? ' data-theme-glass-dynamic="true"' : '';

  return `<!doctype html>
<html lang="${htmlLang}" data-theme="${colorScheme}"${glassAttr}${glassDynamicAttr} style="color-scheme:${colorScheme};${tokenCss}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>obox Web</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
:root{--wb-font-size:13px;--wb-glass-mx:50%;--wb-glass-my:24%;--wb-glass-angle:135deg;--wb-glass-blur:26px;--wb-glass-saturate:185%;--wb-glass-specular:rgba(255,255,255,0.42);--wb-glass-rim:rgba(255,255,255,0.28);--wb-glass-tint:rgba(99,150,255,0.10);--wb-glass-caustic:rgba(255,255,255,0.14);--wb-glass-backdrop:none;--wb-glass-shadow:0 10px 30px rgba(0,0,0,0.24)}
html,body{height:100%;background:var(--wb-bg);color:var(--wb-text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:var(--wb-font-size);-webkit-font-smoothing:antialiased}
body{display:flex;flex-direction:column;overflow:hidden;position:relative}
html[data-theme-glass="true"] body{background-color:var(--wb-bg);background-image:var(--wb-glass-backdrop);background-attachment:fixed;background-size:cover}
html[data-theme-glass="true"] body::before{content:"";position:fixed;inset:0;pointer-events:none;z-index:0;background:radial-gradient(280px circle at var(--wb-glass-mx) var(--wb-glass-my),var(--wb-glass-caustic),transparent 62%)}
button,input,select,textarea{font:inherit;color:inherit}
.topbar{height:44px;flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 16px;background:var(--wb-titlebar);border-bottom:1px solid var(--wb-border);z-index:30;position:relative}
html[data-theme-glass="true"] .topbar,html[data-theme-glass="true"] .activitybar,html[data-theme-glass="true"] .settings-nav{backdrop-filter:blur(var(--wb-glass-blur)) saturate(var(--wb-glass-saturate));-webkit-backdrop-filter:blur(var(--wb-glass-blur)) saturate(var(--wb-glass-saturate))}
html[data-theme-glass="true"] .card,html[data-theme-glass="true"] .ext-list,html[data-theme-glass="true"] .setting-card,html[data-theme-glass="true"] .modal,html[data-theme-glass="true"] .dialog-box,html[data-theme-glass="true"] .toast,html[data-theme-glass="true"] .theme-card{backdrop-filter:blur(var(--wb-glass-blur)) saturate(var(--wb-glass-saturate));-webkit-backdrop-filter:blur(var(--wb-glass-blur)) saturate(var(--wb-glass-saturate));box-shadow:inset 0 1px 0 var(--wb-glass-specular),0 1px 0 var(--wb-glass-rim),var(--wb-glass-shadow)}
html[data-theme-glass="true"] .card::before,html[data-theme-glass="true"] .setting-card::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:linear-gradient(var(--wb-glass-angle),var(--wb-glass-tint),transparent 58%)}
.brand{display:flex;align-items:center;gap:10px;min-width:0}
.brand-mark{width:24px;height:24px;border-radius:6px;background:var(--wb-accent-soft);border:1px solid var(--wb-border-strong);color:var(--wb-accent);display:grid;place-items:center;flex-shrink:0}
.brand-name{font-size:13px;font-weight:600;letter-spacing:-0.01em}
.brand-sub{font-size:11px;color:var(--wb-text-muted);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.topbar-right{display:flex;align-items:center;gap:8px;min-width:0}
.search-wrap{position:relative;width:240px;max-width:40vw}
.search-input{width:100%;height:28px;padding:0 10px 0 28px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-input-bg);color:var(--wb-text);font-size:12px;outline:none}
.search-input:focus{border-color:var(--wb-accent)}
.search-ico{position:absolute;left:8px;top:50%;transform:translateY(-50%);color:var(--wb-text-muted);pointer-events:none}
.btn{height:28px;padding:0 10px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-surface);color:var(--wb-text-secondary);font-size:12px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;transition:background .12s,color .12s,border-color .12s;white-space:nowrap}
.btn:hover{background:var(--wb-surface-hover);color:var(--wb-text)}
.btn:disabled{opacity:.5;cursor:not-allowed}
.btn-primary{background:var(--wb-accent);border-color:var(--wb-accent);color:var(--wb-accent-fg)}
.btn-primary:hover{background:var(--wb-accent-hover);color:var(--wb-accent-fg)}
.btn-danger{border-color:rgba(239,68,68,0.45);color:#f87171}
.btn-danger:hover{background:rgba(239,68,68,0.14);color:#fca5a5}
.btn-sm{height:24px;padding:0 8px;font-size:11px}
.shell{flex:1;min-height:0;display:flex;overflow:hidden;position:relative;z-index:1}
.activitybar{width:48px;flex-shrink:0;display:flex;flex-direction:column;justify-content:space-between;padding:8px 0;background:var(--wb-activitybar);border-right:1px solid var(--wb-border);user-select:none;z-index:20}
.act-group{display:flex;flex-direction:column;align-items:center;gap:4px}
.act-group.bottom{padding-top:8px;border-top:1px solid var(--wb-border)}
.act-item{position:relative;width:100%;display:flex;align-items:center;justify-content:center}
.act-indicator{position:absolute;left:0;top:8px;bottom:8px;width:2px;border-radius:0 2px 2px 0;background:var(--wb-accent);display:none}
.act-item.active .act-indicator{display:block}
.act-btn{width:38px;height:38px;border-radius:6px;border:0;background:transparent;color:var(--wb-text-muted);display:flex;align-items:center;justify-content:center;cursor:pointer;transition:background .12s,color .12s}
.act-btn:hover{background:var(--wb-surface-hover);color:var(--wb-text)}
.act-item.active .act-btn{background:var(--wb-surface-elevated);color:var(--wb-text)}
.act-btn:focus-visible{outline:2px solid var(--wb-accent);outline-offset:-2px}
.act-tooltip{position:absolute;left:calc(100% + 8px);top:50%;transform:translateY(-50%);z-index:60;padding:5px 10px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-surface-elevated);color:var(--wb-text);font-size:12px;font-weight:500;white-space:nowrap;box-shadow:0 8px 20px rgba(0,0,0,0.34);pointer-events:none;opacity:0;transition:opacity .12s}
.act-item:hover .act-tooltip,.act-btn:focus-visible + .act-tooltip{opacity:1}
.main{flex:1;min-width:0;min-height:0;overflow:auto;padding:24px}
.main.settings-mode{padding:0;overflow:hidden;display:flex;flex-direction:column}
.container{max-width:1160px;margin:0 auto;display:flex;flex-direction:column;gap:18px}
.section-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;border-bottom:1px solid var(--wb-border);padding-bottom:10px}
.section-title{font-size:16px;font-weight:600;letter-spacing:-0.01em}
.section-meta{font-size:12px;color:var(--wb-text-muted);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(268px,1fr));gap:12px}
.card{position:relative;display:flex;flex-direction:column;gap:10px;padding:14px 16px;border-radius:8px;border:1px solid var(--wb-border);background:var(--wb-surface);cursor:pointer;text-align:left;transition:border-color .12s,background .12s}
.card:hover{border-color:var(--wb-accent);background:var(--wb-surface-hover)}
.card-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
.card-title-wrap{display:flex;align-items:center;gap:8px;min-width:0}
.card-ico{width:26px;height:26px;border-radius:6px;background:var(--wb-surface-elevated);border:1px solid var(--wb-border);color:var(--wb-accent);display:grid;place-items:center;flex-shrink:0}
.card-title{font-size:14px;font-weight:600;color:var(--wb-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.card-tag{font-size:11px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--wb-text-muted);flex-shrink:0}
.card-desc{font-size:12px;line-height:1.5;color:var(--wb-text-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:36px}
.card-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:8px;border-top:1px solid var(--wb-border);font-size:11px;color:var(--wb-text-muted)}
.card-open{color:var(--wb-accent);font-weight:500}
.ext-list{display:flex;flex-direction:column;border:1px solid var(--wb-border);border-radius:8px;overflow:hidden;background:var(--wb-surface)}
.ext-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:12px 16px;border-bottom:1px solid var(--wb-border)}
.ext-row:last-child{border-bottom:0}
.ext-left{display:flex;align-items:center;gap:12px;min-width:0;flex:1}
.ext-info{display:flex;flex-direction:column;gap:2px;min-width:0}
.ext-name-row{display:flex;align-items:center;gap:8px;min-width:0}
.ext-name{font-size:13px;font-weight:600;color:var(--wb-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ext-ver{font-size:11px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--wb-text-muted)}
.ext-desc{font-size:12px;color:var(--wb-text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ext-right{display:flex;align-items:center;gap:10px;flex-shrink:0;font-size:11px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--wb-text-muted)}
.ext-status{color:#22c55e}
.ext-status.off{color:var(--wb-text-muted)}
/* Full Desktop-Parity Settings Shell */
.settings-shell{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.settings-header{flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 20px;border-bottom:1px solid var(--wb-border);background:var(--wb-surface);flex-wrap:wrap}
.settings-header-left{display:flex;align-items:center;gap:12px;min-width:0;flex:1}
.settings-search{position:relative;flex:1;max-width:440px}
.settings-search input{width:100%;height:30px;padding:0 10px 0 30px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-input-bg);color:var(--wb-text);font-size:12px;outline:none}
.settings-search input:focus{border-color:var(--wb-accent)}
.settings-header-actions{display:flex;align-items:center;gap:8px;flex-shrink:0}
.settings-body{flex:1;min-height:0;display:flex;overflow:hidden}
.settings-nav{width:210px;flex-shrink:0;border-right:1px solid var(--wb-border);background:var(--wb-sidebar);overflow-y:auto;padding:10px 8px;display:flex;flex-direction:column;gap:2px}
.snav-btn{width:100%;text-align:left;padding:7px 10px;border-radius:6px;border:1px solid transparent;background:transparent;color:var(--wb-text-secondary);font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:6px;transition:background .12s,color .12s}
.snav-btn:hover{background:var(--wb-surface-hover);color:var(--wb-text)}
.snav-btn.active{background:var(--wb-accent-soft);color:var(--wb-accent);font-weight:600;border-color:var(--wb-border-strong)}
.snav-group-title{margin-top:10px;padding:6px 10px 4px;font-size:11px;font-weight:600;color:var(--wb-text-muted);text-transform:uppercase;letter-spacing:.04em;display:flex;align-items:center;justify-content:space-between;cursor:pointer;user-select:none}
.snav-sub{padding-left:18px}
.settings-content{flex:1;min-width:0;min-height:0;overflow-y:auto;padding:20px 28px}
.settings-inner{max-width:820px;display:flex;flex-direction:column;gap:14px}
.setting-card{position:relative;border:1px solid var(--wb-border);border-radius:8px;background:var(--wb-surface);padding:14px 16px;display:flex;flex-direction:column;gap:10px}
.setting-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.setting-title{font-size:13px;font-weight:600;color:var(--wb-text);line-height:1.35}
.setting-sub{font-size:12px;color:var(--wb-text-secondary);line-height:1.5;margin-top:2px}
.setting-control{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.setting-select,.setting-input{height:30px;padding:0 10px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-input-bg);color:var(--wb-text);font-size:12px;outline:none}
.setting-select:focus,.setting-input:focus,.setting-textarea:focus{border-color:var(--wb-accent)}
.setting-input{min-width:220px;max-width:100%}
.setting-input.num{width:110px;min-width:90px;font-variant-numeric:tabular-nums}
.setting-textarea{width:100%;min-height:84px;padding:8px 10px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-input-bg);color:var(--wb-text);font-size:12px;line-height:1.5;resize:vertical;outline:none}
.toggle-row{display:flex;align-items:center;gap:10px;cursor:pointer;user-select:none}
.toggle-check{width:15px;height:15px;accent-color:var(--wb-accent);cursor:pointer}
.theme-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px;margin-top:4px}
.theme-card{padding:10px;border-radius:7px;border:1px solid var(--wb-border);background:var(--wb-surface-elevated);cursor:pointer;text-align:left;display:flex;flex-direction:column;gap:8px;transition:border-color .12s}
.theme-card:hover{border-color:var(--wb-border-strong)}
.theme-card.active{border-color:var(--wb-accent);box-shadow:0 0 0 1px var(--wb-accent)}
.theme-preview{height:34px;border-radius:4px;border:1px solid rgba(128,128,128,0.22);display:flex;overflow:hidden}
.theme-preview-bar{width:18%;height:100%}
.theme-preview-body{flex:1;padding:5px 6px;display:flex;flex-direction:column;justify-content:space-between}
.theme-preview-line{height:4px;border-radius:2px;width:68%}
.theme-preview-accent{height:5px;border-radius:2px;width:36%}
.theme-name{font-size:12px;font-weight:600;color:var(--wb-text)}
.theme-kind{font-size:11px;color:var(--wb-text-muted)}
.tint-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}
.tint-btn{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-surface-elevated);color:var(--wb-text-secondary);font-size:12px;cursor:pointer}
.tint-btn.active{border-color:var(--wb-accent);color:var(--wb-text);background:var(--wb-accent-soft)}
.tint-swatch{width:12px;height:12px;border-radius:3px;border:1px solid rgba(128,128,128,0.35)}
.hw-list{display:flex;flex-direction:column;gap:6px;margin-top:4px}
.hw-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.hw-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border-radius:6px;border:1px solid var(--wb-border);background:var(--wb-input-bg);cursor:pointer}
.hw-item:hover{border-color:var(--wb-border-strong)}
.hw-item-left{display:flex;align-items:center;gap:10px;min-width:0}
.hw-item-name{font-size:12px;font-weight:600;color:var(--wb-text)}
.hw-item-meta{font-size:11px;color:var(--wb-text-muted)}
.notice-banner{padding:10px 12px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-accent-soft);color:var(--wb-text);font-size:12px;line-height:1.5}
.json-editor{width:100%;min-height:420px;padding:12px;border-radius:8px;border:1px solid var(--wb-border-strong);background:var(--wb-input-bg);color:var(--wb-text);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.55;resize:vertical;outline:none}
.json-error{font-size:12px;color:#f87171}
.empty{padding:56px 20px;text-align:center;color:var(--wb-text-muted);border:1px dashed var(--wb-border);border-radius:8px;font-size:13px;line-height:1.6}
.modal-backdrop{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,0.58);backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center;padding:24px}
.modal-backdrop.open{display:flex}
.modal{width:min(1080px,94vw);height:min(760px,88vh);background:var(--wb-bg);border:1px solid var(--wb-border-strong);border-radius:10px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,0.45)}
.modal.maximized{width:calc(100vw - 16px);height:calc(100vh - 16px);border-radius:6px}
.modal-head{height:40px;flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 12px 0 14px;background:var(--wb-titlebar);border-bottom:1px solid var(--wb-border)}
.modal-title-wrap{display:flex;align-items:center;gap:8px;min-width:0}
.modal-title{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.modal-ext{font-size:11px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--wb-text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.modal-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}
.icon-btn{width:28px;height:28px;border-radius:5px;border:1px solid transparent;background:transparent;color:var(--wb-text-secondary);display:grid;place-items:center;cursor:pointer}
.icon-btn:hover{background:var(--wb-surface-hover);color:var(--wb-text)}
.icon-btn.danger:hover{background:rgba(239,68,68,0.16);color:#f87171}
.modal-body{flex:1;min-height:0;position:relative;background:var(--wb-bg)}
.modal-frame{width:100%;height:100%;border:0;display:block;background:var(--wb-bg)}
.toasts{position:fixed;right:16px;bottom:16px;z-index:90;display:flex;flex-direction:column;gap:8px;max-width:360px;pointer-events:none}
.toast{pointer-events:auto;padding:10px 12px;border-radius:7px;border:1px solid var(--wb-border-strong);background:var(--wb-surface-elevated);color:var(--wb-text);font-size:12px;line-height:1.45;box-shadow:0 8px 24px rgba(0,0,0,0.32)}
.toast.warn{border-color:#d97706}
.toast.err{border-color:#dc2626}
.dialog-backdrop{position:fixed;inset:0;z-index:80;background:rgba(0,0,0,0.52);display:none;align-items:center;justify-content:center;padding:16px}
.dialog-backdrop.open{display:flex}
.dialog-box{width:min(440px,92vw);background:var(--wb-surface);border:1px solid var(--wb-border-strong);border-radius:8px;padding:16px;display:flex;flex-direction:column;gap:12px}
.dialog-title{font-size:13px;font-weight:600}
.dialog-desc{font-size:12px;color:var(--wb-text-secondary);line-height:1.5}
.dialog-input{width:100%;height:34px;padding:0 10px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-input-bg);color:var(--wb-text);outline:none;font-size:13px}
.dialog-input:focus{border-color:var(--wb-accent)}
.dialog-list{max-height:240px;overflow:auto;display:flex;flex-direction:column;gap:4px}
.dialog-item{padding:8px 10px;border-radius:6px;border:1px solid transparent;background:transparent;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:2px}
.dialog-item:hover{background:var(--wb-surface-hover);border-color:var(--wb-border)}
.dialog-item-sub{font-size:11px;color:var(--wb-text-muted)}
.dialog-foot{display:flex;justify-content:flex-end;gap:8px}
@media (max-width:760px){.settings-nav{width:152px}.settings-content{padding:14px}}
@media (max-width:640px){.main{padding:14px}.modal-backdrop{padding:8px}.modal{width:100%;height:92vh}.brand-sub{display:none}.settings-body{flex-direction:column}.settings-nav{width:100%;flex-direction:row;overflow-x:auto;border-right:0;border-bottom:1px solid var(--wb-border)}}
</style>
</head>
<body>
<header class="topbar">
  <div class="brand">
    <div class="brand-mark" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/></svg>
    </div>
    <span class="brand-name">obox Web</span>
    <span class="brand-sub" id="serverAddr"></span>
  </div>
  <div class="topbar-right">
    <div class="search-wrap" id="searchWrap">
      <svg class="search-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
      <input id="searchInput" class="search-input" type="search" autocomplete="off" />
    </div>
    <button id="refreshBtn" class="btn" type="button"></button>
  </div>
</header>

<div class="shell">
  <aside class="activitybar" aria-label="Primary Navigation">
    <nav class="act-group" id="actTop"></nav>
    <div class="act-group bottom" id="actBottom"></div>
  </aside>

  <main class="main" id="mainArea">
    <div class="container" id="defaultContainer">
      <div class="section-head">
        <h1 class="section-title" id="sectionTitle"></h1>
        <span class="section-meta" id="sectionMeta">0</span>
      </div>
      <div id="viewRoot"></div>
    </div>
    <div id="settingsHost" class="settings-shell" style="display:none"></div>
  </main>
</div>

<div id="modalBackdrop" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
  <div id="modalWindow" class="modal">
    <div class="modal-head">
      <div class="modal-title-wrap">
        <span id="modalTitle" class="modal-title"></span>
        <span id="modalExtId" class="modal-ext"></span>
      </div>
      <div class="modal-actions">
        <button id="modalReloadBtn" class="icon-btn" type="button" title="Reload" aria-label="Reload">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
        </button>
        <button id="modalMaxBtn" class="icon-btn" type="button" title="Maximize" aria-label="Maximize">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>
        </button>
        <button id="modalCloseBtn" class="icon-btn danger" type="button" title="Close" aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>
      </div>
    </div>
    <div id="modalBody" class="modal-body"></div>
  </div>
</div>

<div id="dialogBackdrop" class="dialog-backdrop" role="dialog" aria-modal="true">
  <div id="dialogBox" class="dialog-box"></div>
</div>
<div id="toasts" class="toasts" aria-live="polite"></div>

<script>
(function(){
  var BOOT = ${bootstrap};
  var FALLBACK_TEXT = {
    'zh-CN': {
      navApps: '应用', navExtensions: '扩展', navSettings: '设置',
      titleApps: '微前端应用', titleExtensions: '已安装扩展', titleSettings: '设置',
      searchApps: '搜索微前端应用...', searchExtensions: '搜索已安装扩展...', searchSettings: '搜索设置...',
      refresh: '刷新', openModal: '打开',
      emptyApps: '暂无可用的微前端应用。请在 obox 桌面端安装并启用带微前端界面的扩展后点击刷新。',
      emptyExt: '未发现已安装的扩展。', noMatch: '没有匹配的结果',
      countApps: '', countExt: '{n} 个扩展',
      statusEnabled: '已启用', statusDisabled: '已禁用', sysTag: '系统', userTag: '用户',
      cancel: '取消', confirm: '确定', loadFailed: '加载数据失败：',
      savedSync: '已同步至 obox 桌面端', saveFailed: '同步设置失败：',
      reset: '重置', resetAll: '全部重置', resetAllConfirm: '确认将所有设置恢复为默认值？此更改将同步到 obox 桌面端。',
      openJson: '编辑 JSON', backUi: '返回可视化视图', applyJson: '应用更改', jsonInvalid: 'JSON 格式无效，请检查语法。',
      aiKeyNotice: '出于安全考虑，AI API 密钥仅在 obox 桌面端主进程中配置与保存，不会通过 Web 页面传输或显示。',
      webEndpointLabel: '当前 Web 服务地址',
      enabledLabel: '已启用', disabledLabel: '已关闭',
      darkTag: '深色', lightTag: '浅色', glassTag: '拟态玻璃',
      proxyTypeLabel: '代理协议', proxyHostLabel: '主机地址', proxyPortLabel: '端口',
      proxyAuthUser: '用户名（可选）', proxyAuthPass: '密码（可选）', proxyBypass: '绕过列表（逗号分隔）',
      proxyStrictSsl: '严格验证 SSL 证书',
      aiProvider: '服务提供方', aiBaseUrl: '接口地址', aiModel: '默认模型',
      aiTemp: '采样温度', aiMaxTokens: '最大输出 Token', aiCtxLen: '上下文长度',
      aiTimeout: '请求超时（毫秒）', aiSysPrompt: '默认系统提示词',
      webHost: '监听地址', webPort: '监听端口',
      userExtsGroup: '扩展设置'
    },
    'en-US': {
      navApps: 'Apps', navExtensions: 'Extensions', navSettings: 'Settings',
      titleApps: 'Micro-Frontend Apps', titleExtensions: 'Installed Extensions', titleSettings: 'Settings',
      searchApps: 'Filter micro-apps...', searchExtensions: 'Filter extensions...', searchSettings: 'Search settings...',
      refresh: 'Refresh', openModal: 'Open',
      emptyApps: 'No enabled micro-frontend apps found. Install and enable a micro-app extension in obox, then refresh.',
      emptyExt: 'No extensions discovered.', noMatch: 'No matching results',
      countApps: '', countExt: '{n} extensions',
      statusEnabled: 'Enabled', statusDisabled: 'Disabled', sysTag: 'system', userTag: 'user',
      cancel: 'Cancel', confirm: 'OK', loadFailed: 'Failed to load catalog: ',
      savedSync: 'Synced with desktop obox', saveFailed: 'Failed to sync setting: ',
      reset: 'Reset', resetAll: 'Reset All', resetAllConfirm: 'Reset all settings to defaults? This will sync immediately to desktop obox.',
      openJson: 'Edit JSON', backUi: 'Back to UI', applyJson: 'Apply JSON', jsonInvalid: 'Invalid JSON syntax.',
      aiKeyNotice: 'For security, AI API keys are stored exclusively in the desktop obox main process and are never transmitted or displayed in the Web portal.',
      webEndpointLabel: 'Active Web Service Endpoint',
      enabledLabel: 'Enabled', disabledLabel: 'Disabled',
      darkTag: 'Dark', lightTag: 'Light', glassTag: 'Liquid Glass',
      proxyTypeLabel: 'Protocol', proxyHostLabel: 'Host', proxyPortLabel: 'Port',
      proxyAuthUser: 'Username (optional)', proxyAuthPass: 'Password (optional)', proxyBypass: 'Bypass List (comma-separated)',
      proxyStrictSsl: 'Strict SSL Verification',
      aiProvider: 'Provider', aiBaseUrl: 'Base URL', aiModel: 'Default Model',
      aiTemp: 'Temperature', aiMaxTokens: 'Max Output Tokens', aiCtxLen: 'Context Length',
      aiTimeout: 'Timeout (ms)', aiSysPrompt: 'Default System Prompt',
      webHost: 'Bind Host', webPort: 'Bind Port',
      userExtsGroup: 'Extension Settings'
    },
    'ja-JP': {
      navApps: 'アプリ', navExtensions: '拡張機能', navSettings: '設定',
      titleApps: 'マイクロフロントエンドアプリ', titleExtensions: 'インストール済み拡張機能', titleSettings: '設定',
      searchApps: 'アプリを検索...', searchExtensions: '拡張機能を検索...', searchSettings: '設定を検索...',
      refresh: '更新', openModal: '開く',
      emptyApps: '有効なマイクロフロントエンドアプリがありません。obox で拡張機能を有効にして更新してください。',
      emptyExt: '拡張機能が見つかりません。', noMatch: '一致する結果がありません',
      countApps: '', countExt: '{n} 件の拡張機能',
      statusEnabled: '有効', statusDisabled: '無効', sysTag: 'システム', userTag: 'ユーザー',
      cancel: 'キャンセル', confirm: 'OK', loadFailed: 'カタログの読み込みに失敗しました: ',
      savedSync: 'obox デスクトップと同期しました', saveFailed: '設定の同期に失敗しました: ',
      reset: 'リセット', resetAll: 'すべてリセット', resetAllConfirm: 'すべての設定を既定値に戻しますか？デスクトップ側にも即時反映されます。',
      openJson: 'JSON を編集', backUi: 'UI に戻る', applyJson: '変更を適用', jsonInvalid: 'JSON 構文が無効です。',
      aiKeyNotice: 'セキュリティのため、AI API キーはデスクトップ版 obox のメインプロセスでのみ管理され、Web ページには送信されません。',
      webEndpointLabel: 'Web サービスアドレス',
      enabledLabel: '有効', disabledLabel: '無効',
      darkTag: 'ダーク', lightTag: 'ライト', glassTag: 'リキッドグラス',
      proxyTypeLabel: 'プロトコル', proxyHostLabel: 'ホスト', proxyPortLabel: 'ポート',
      proxyAuthUser: 'ユーザー名（任意）', proxyAuthPass: 'パスワード（任意）', proxyBypass: 'バイパスリスト（カンマ区切り）',
      proxyStrictSsl: 'SSL 証明書を厳格に検証',
      aiProvider: 'プロバイダー', aiBaseUrl: 'ベース URL', aiModel: '既定モデル',
      aiTemp: '温度 (Temperature)', aiMaxTokens: '最大出力トークン', aiCtxLen: 'コンテキスト長',
      aiTimeout: 'タイムアウト (ms)', aiSysPrompt: '既定システムプロンプト',
      webHost: 'リッスンホスト', webPort: 'リッスンポート',
      userExtsGroup: '拡張機能の設定'
    }
  };

  var ICON_SHAPES = {
    LayoutGrid: [
      ['rect', { x: '3', y: '3', width: '7', height: '7', rx: '1' }],
      ['rect', { x: '14', y: '3', width: '7', height: '7', rx: '1' }],
      ['rect', { x: '14', y: '14', width: '7', height: '7', rx: '1' }],
      ['rect', { x: '3', y: '14', width: '7', height: '7', rx: '1' }]
    ],
    Blocks: [
      ['rect', { x: '14', y: '3', width: '7', height: '7', rx: '1' }],
      ['path', { d: 'M10 21V8a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5a1 1 0 0 0-1-1H3' }]
    ],
    Settings: [
      ['circle', { cx: '12', cy: '12', r: '3' }],
      ['path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z' }]
    ],
    Globe: [
      ['circle', { cx: '12', cy: '12', r: '9' }],
      ['path', { d: 'M3 12h18' }],
      ['path', { d: 'M12 3a14 14 0 0 1 0 18' }],
      ['path', { d: 'M12 3a14 14 0 0 0 0 18' }]
    ],
    BarChart3: [
      ['path', { d: 'M3 3v18h18' }],
      ['path', { d: 'M18 17V9' }],
      ['path', { d: 'M13 17V5' }],
      ['path', { d: 'M8 17v-3' }]
    ],
    LineChart: [
      ['path', { d: 'M3 3v18h18' }],
      ['path', { d: 'm19 9-5 5-4-4-3 3' }]
    ],
    Terminal: [
      ['polyline', { points: '4 17 10 11 4 5' }],
      ['line', { x1: '12', y1: '19', x2: '20', y2: '19' }]
    ],
    Code: [
      ['polyline', { points: '16 18 22 12 16 6' }],
      ['polyline', { points: '8 6 2 12 8 18' }]
    ],
    CheckSquare: [
      ['polyline', { points: '9 11 12 14 22 4' }],
      ['path', { d: 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' }]
    ],
    Folder: [
      ['path', { d: 'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z' }]
    ],
    FileText: [
      ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
      ['polyline', { points: '14 2 14 8 20 8' }],
      ['line', { x1: '16', y1: '13', x2: '8', y2: '13' }],
      ['line', { x1: '16', y1: '17', x2: '8', y2: '17' }]
    ],
    Search: [
      ['circle', { cx: '11', cy: '11', r: '8' }],
      ['path', { d: 'm21 21-4.3-4.3' }]
    ],
    Database: [
      ['ellipse', { cx: '12', cy: '5', rx: '9', ry: '3' }],
      ['path', { d: 'M3 5v14a9 3 0 0 0 18 0V5' }],
      ['path', { d: 'M3 12a9 3 0 0 0 18 0' }]
    ],
    Sparkles: [
      ['path', { d: 'm12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z' }]
    ],
    AppWindow: [
      ['rect', { x: '2', y: '4', width: '20', height: '16', rx: '2' }],
      ['path', { d: 'M10 4v4' }],
      ['path', { d: 'M2 8h20' }],
      ['path', { d: 'M6 4v4' }]
    ]
  };

  function createSvgIcon(name, size) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    var px = String(size || 18);
    svg.setAttribute('width', px);
    svg.setAttribute('height', px);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.75');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var shapes = ICON_SHAPES[name] || ICON_SHAPES.AppWindow;
    shapes.forEach(function(entry) {
      var el = document.createElementNS(ns, entry[0]);
      var attrs = entry[1];
      Object.keys(attrs).forEach(function(k) { el.setAttribute(k, attrs[k]); });
      svg.appendChild(el);
    });
    return svg;
  }

  var state = {
    apps: [],
    activityBar: [],
    extensions: [],
    extSummaries: Array.isArray(BOOT.extSummaries) ? BOOT.extSummaries : [],
    activeView: 'apps',
    settingsCategory: 'common',
    settingsSearch: '',
    settingsJsonMode: false,
    userExtsExpanded: true,
    theme: {
      themeId: BOOT.themeId,
      themeType: BOOT.themeType,
      glass: Boolean(BOOT.glass),
      glassDynamic: BOOT.glassDynamic !== false,
      glassAdaptive: Boolean(BOOT.glassAdaptive),
      tokens: BOOT.tokens || {}
    },
    themes: Array.isArray(BOOT.themes) ? BOOT.themes : [],
    glassTintPresets: Array.isArray(BOOT.glassTintPresets) ? BOOT.glassTintPresets : [],
    i18n: BOOT.i18n || {},
    extensionSettingSchemas: Array.isArray(BOOT.extensionSettingSchemas) ? BOOT.extensionSettingSchemas : [],
    settings: BOOT.settings || {},
    locale: BOOT.locale || 'zh-CN',
    fontSize: typeof BOOT.fontSize === 'number' ? BOOT.fontSize : 13,
    glassTint: BOOT.glassTint || 'auto',
    hardwareAccelerationActive: Boolean(BOOT.hardwareAccelerationActive),
    serverAddress: BOOT.serverAddress || '',
    activeApp: null,
    activeFrame: null
  };

  function tr(key) {
    var dict = FALLBACK_TEXT[state.locale] || FALLBACK_TEXT['en-US'];
    return dict[key] || FALLBACK_TEXT['en-US'][key] || key;
  }

  function tDesk(key, fallback, params) {
    var val = (state.i18n && typeof state.i18n[key] === 'string' && state.i18n[key])
      ? state.i18n[key]
      : (fallback || key);
    if (params && typeof params === 'object') {
      Object.keys(params).forEach(function(p) {
        val = val.split('{' + p + '}').join(String(params[p]));
      });
    }
    return val;
  }

  var elAddr = document.getElementById('serverAddr');
  var elSearchWrap = document.getElementById('searchWrap');
  var elSearch = document.getElementById('searchInput');
  var elRefresh = document.getElementById('refreshBtn');
  var elActTop = document.getElementById('actTop');
  var elActBottom = document.getElementById('actBottom');
  var elMainArea = document.getElementById('mainArea');
  var elDefaultContainer = document.getElementById('defaultContainer');
  var elSettingsHost = document.getElementById('settingsHost');
  var elTitle = document.getElementById('sectionTitle');
  var elMeta = document.getElementById('sectionMeta');
  var elViewRoot = document.getElementById('viewRoot');
  var elModalBackdrop = document.getElementById('modalBackdrop');
  var elModalWindow = document.getElementById('modalWindow');
  var elModalTitle = document.getElementById('modalTitle');
  var elModalExtId = document.getElementById('modalExtId');
  var elModalBody = document.getElementById('modalBody');
  var elToasts = document.getElementById('toasts');
  var elDialogBackdrop = document.getElementById('dialogBackdrop');
  var elDialogBox = document.getElementById('dialogBox');

  elAddr.textContent = state.serverAddress;

  function showToast(msg, tone) {
    var div = document.createElement('div');
    div.className = 'toast' + (tone === 'warn' ? ' warn' : tone === 'err' ? ' err' : '');
    div.textContent = String(msg || '');
    elToasts.appendChild(div);
    setTimeout(function() { if (div.parentNode) div.parentNode.removeChild(div); }, 3400);
  }

  // Dynamic Liquid Glass pointer optical tracking (matches desktop obox)
  var glassRaf = 0;
  var glassTargetX = 50;
  var glassTargetY = 24;
  var glassActive = false;

  function onGlassPointerMove(ev) {
    if (!glassActive) return;
    var w = window.innerWidth || 1;
    var h = window.innerHeight || 1;
    glassTargetX = Math.max(0, Math.min(100, (ev.clientX / w) * 100));
    glassTargetY = Math.max(0, Math.min(100, (ev.clientY / h) * 100));
    if (glassRaf) return;
    glassRaf = window.requestAnimationFrame(function() {
      glassRaf = 0;
      var root = document.documentElement;
      root.style.setProperty('--wb-glass-mx', glassTargetX.toFixed(1) + '%');
      root.style.setProperty('--wb-glass-my', glassTargetY.toFixed(1) + '%');
      var angle = 115 + ((glassTargetX - 50) * 0.45) - ((glassTargetY - 50) * 0.25);
      root.style.setProperty('--wb-glass-angle', angle.toFixed(1) + 'deg');
    });
  }
  window.addEventListener('pointermove', onGlassPointerMove, { passive: true });

  function applyTheme(t, fontSize) {
    if (!t || !t.tokens) return;
    state.theme = t;
    if (typeof fontSize === 'number' && Number.isFinite(fontSize)) {
      state.fontSize = fontSize;
    }
    var root = document.documentElement;
    var map = {
      bg: '--wb-bg', surface: '--wb-surface', surfaceElevated: '--wb-surface-elevated',
      surfaceHover: '--wb-surface-hover', titlebar: '--wb-titlebar', activitybar: '--wb-activitybar',
      sidebar: '--wb-sidebar', statusbar: '--wb-statusbar', statusbarText: '--wb-statusbar-text',
      border: '--wb-border', borderStrong: '--wb-border-strong', text: '--wb-text',
      textSecondary: '--wb-text-secondary', textMuted: '--wb-text-muted', accent: '--wb-accent',
      accentHover: '--wb-accent-hover', accentFg: '--wb-accent-fg', accentSoft: '--wb-accent-soft',
      inputBg: '--wb-input-bg', glassBlur: '--wb-glass-blur', glassSaturate: '--wb-glass-saturate',
      glassSpecular: '--wb-glass-specular', glassRim: '--wb-glass-rim', glassTint: '--wb-glass-tint',
      glassCaustic: '--wb-glass-caustic', glassBackdrop: '--wb-glass-backdrop', glassShadow: '--wb-glass-shadow'
    };
    Object.keys(map).forEach(function(k) {
      if (typeof t.tokens[k] === 'string' && t.tokens[k]) {
        root.style.setProperty(map[k], t.tokens[k]);
      } else if (k.indexOf('glass') === 0 && !t.glass) {
        root.style.removeProperty(map[k]);
      }
    });
    root.style.setProperty('--wb-font-size', String(state.fontSize || 13) + 'px');
    if (t.themeType === 'light' || t.themeType === 'dark') {
      root.setAttribute('data-theme', t.themeType);
      root.style.colorScheme = t.themeType;
    }
    if (t.glass) {
      root.setAttribute('data-theme-glass', 'true');
      var dyn = t.glassDynamic !== false;
      glassActive = dyn;
      if (dyn) root.setAttribute('data-theme-glass-dynamic', 'true');
      else root.removeAttribute('data-theme-glass-dynamic');
    } else {
      glassActive = false;
      root.removeAttribute('data-theme-glass');
      root.removeAttribute('data-theme-glass-dynamic');
    }
    var lang = state.locale === 'en-US' ? 'en' : state.locale === 'ja-JP' ? 'ja' : 'zh-CN';
    root.setAttribute('lang', lang);
    if (state.activeFrame && state.activeApp) {
      postHostContextToFrame(state.activeFrame, state.activeApp);
    }
  }

  function applySyncedPayload(payload) {
    if (!payload || typeof payload !== 'object') return;
    if (typeof payload.locale === 'string' && payload.locale) state.locale = payload.locale;
    if (typeof payload.fontSize === 'number') state.fontSize = payload.fontSize;
    if (typeof payload.glassTint === 'string') state.glassTint = payload.glassTint;
    if (typeof payload.hardwareAccelerationActive === 'boolean') {
      state.hardwareAccelerationActive = payload.hardwareAccelerationActive;
    }
    if (payload.i18n && typeof payload.i18n === 'object') state.i18n = payload.i18n;
    if (Array.isArray(payload.themes)) state.themes = payload.themes;
    if (Array.isArray(payload.glassTintPresets)) state.glassTintPresets = payload.glassTintPresets;
    if (Array.isArray(payload.extensionSettingSchemas)) state.extensionSettingSchemas = payload.extensionSettingSchemas;
    if (Array.isArray(payload.extSummaries)) state.extSummaries = payload.extSummaries;
    if (payload.settings && typeof payload.settings === 'object') state.settings = payload.settings;
    if (typeof payload.serverAddress === 'string' && payload.serverAddress) {
      state.serverAddress = payload.serverAddress;
      elAddr.textContent = state.serverAddress;
    }
    if (payload.theme) applyTheme(payload.theme, state.fontSize);
  }

  async function postSettingAction(body, silent) {
    try {
      var res = await fetch('/api/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Obox-Web-Token': BOOT.token
        },
        body: JSON.stringify(body)
      });
      var data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error((data && data.error) || ('HTTP ' + res.status));
      }
      if (!silent) showToast(tr('savedSync'), 'info');
      return true;
    } catch (err) {
      showToast(tr('saveFailed') + (err && err.message ? err.message : String(err)), 'err');
      return false;
    }
  }

  function updateSetting(key, value, silent) {
    state.settings = Object.assign({}, state.settings || {});
    state.settings[key] = value;
    if (key === 'workbench.locale' && typeof value === 'string') {
      state.locale = value;
    }
    if (key === 'workbench.fontSize' && typeof value === 'number') {
      state.fontSize = value;
      document.documentElement.style.setProperty('--wb-font-size', String(value) + 'px');
    }
    if (key === 'workbench.glassTint' && typeof value === 'string') {
      state.glassTint = value;
    }
    if (key === 'workbench.colorTheme' && typeof value === 'string') {
      var foundTheme = state.themes.find(function(th) { return th.id === value; });
      if (foundTheme) {
        applyTheme({
          themeId: foundTheme.id,
          themeType: foundTheme.type,
          glass: Boolean(foundTheme.glass),
          glassDynamic: foundTheme.glassDynamic !== false,
          glassAdaptive: Boolean(foundTheme.glassAdaptive),
          tokens: foundTheme.tokens
        }, state.fontSize);
      }
    }
    void postSettingAction({ action: 'set', key: key, value: value }, silent);
  }

  function resetSetting(key) {
    void postSettingAction({ action: 'reset', key: key }, false);
  }

  function getResolvedActivityBar() {
    var list = Array.isArray(state.activityBar) && state.activityBar.length > 0
      ? state.activityBar.slice()
      : [];
    var hasView = function(target) {
      return list.some(function(i) { return i.actionType === 'view' && i.targetId === target; });
    };
    if (!hasView('apps')) {
      list.unshift({ id: 'apps.obox.nav', title: tDesk('nav.apps', tr('navApps')), icon: 'LayoutGrid', order: 1, position: 'top', actionType: 'view', targetId: 'apps', extensionId: 'apps.obox' });
    }
    if (!hasView('extensions')) {
      list.push({ id: 'extensions.obox.nav', title: tDesk('nav.extensions', tr('navExtensions')), icon: 'Blocks', order: 2, position: 'top', actionType: 'view', targetId: 'extensions', extensionId: 'extensions.obox' });
    }
    if (!hasView('settings')) {
      list.push({ id: 'settings.obox.nav', title: tDesk('nav.settings', tr('navSettings')), icon: 'Settings', order: 99, position: 'bottom', actionType: 'view', targetId: 'settings', extensionId: 'settings.obox' });
    }
    list.sort(function(a, b) { return (a.order || 50) - (b.order || 50); });
    return list;
  }

  function renderActivityBar() {
    while (elActTop.firstChild) elActTop.removeChild(elActTop.firstChild);
    while (elActBottom.firstChild) elActBottom.removeChild(elActBottom.firstChild);

    var items = getResolvedActivityBar();
    items.forEach(function(item) {
      var isActive = item.actionType === 'view'
        ? state.activeView === item.targetId
        : Boolean(state.activeApp && state.activeApp.id === item.targetId);

      var wrap = document.createElement('div');
      wrap.className = 'act-item' + (isActive ? ' active' : '');

      var ind = document.createElement('span');
      ind.className = 'act-indicator';
      ind.setAttribute('aria-hidden', 'true');
      wrap.appendChild(ind);

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'act-btn';
      btn.setAttribute('aria-label', item.title || item.targetId);
      if (isActive) btn.setAttribute('aria-current', 'page');
      btn.appendChild(createSvgIcon(item.icon, 19));
      btn.addEventListener('click', function() {
        if (item.actionType === 'app') {
          var targetApp = state.apps.find(function(a) { return a.id === item.targetId; });
          if (targetApp) openAppModal(targetApp);
        } else {
          state.activeView = item.targetId;
          elSearch.value = '';
          renderAll();
        }
      });
      wrap.appendChild(btn);

      var tip = document.createElement('div');
      tip.className = 'act-tooltip';
      tip.setAttribute('role', 'tooltip');
      tip.textContent = item.title || item.targetId;
      wrap.appendChild(tip);

      if (item.position === 'bottom') elActBottom.appendChild(wrap);
      else elActTop.appendChild(wrap);
    });
  }

  function postHostContextToFrame(frame, app) {
    if (!frame || !frame.contentWindow) return;
    var targetOrigin = window.location.origin;
    try {
      frame.contentWindow.postMessage({
        type: 'obox:theme',
        themeId: state.theme.themeId,
        themeType: state.theme.themeType,
        glass: Boolean(state.theme.glass),
        glassDynamic: state.theme.glassDynamic !== false,
        glassAdaptive: Boolean(state.theme.glassAdaptive),
        tokens: state.theme.tokens,
        fontSize: state.fontSize,
        locale: state.locale
      }, targetOrigin);
      var bundles = app.i18nBundles || {};
      var merged = Object.assign({}, bundles['en-US'] || {}, bundles[state.locale] || {});
      frame.contentWindow.postMessage({
        type: 'obox:i18n',
        locale: state.locale,
        fallbackLocale: 'en-US',
        messages: merged
      }, targetOrigin);
    } catch (_) {}
  }

  function closeModal() {
    elModalBackdrop.classList.remove('open');
    elModalWindow.classList.remove('maximized');
    while (elModalBody.firstChild) {
      elModalBody.removeChild(elModalBody.firstChild);
    }
    state.activeApp = null;
    state.activeFrame = null;
    renderActivityBar();
  }

  function openAppModal(app) {
    closeModal();
    state.activeApp = app;
    elModalTitle.textContent = app.name || app.id;
    elModalExtId.textContent = app.extensionId || '';
    if (app.defaultSize && app.defaultSize.width && app.defaultSize.height) {
      var w = Math.max(460, Math.min(window.innerWidth - 48, app.defaultSize.width + 80));
      var h = Math.max(360, Math.min(window.innerHeight - 48, app.defaultSize.height + 64));
      elModalWindow.style.width = w + 'px';
      elModalWindow.style.height = h + 'px';
    } else {
      elModalWindow.style.width = '';
      elModalWindow.style.height = '';
    }

    var iframe = document.createElement('iframe');
    iframe.className = 'modal-frame';
    iframe.title = app.name || app.id;
    iframe.setAttribute('sandbox', 'allow-scripts allow-forms allow-downloads allow-popups allow-modals allow-same-origin');
    iframe.addEventListener('load', function() {
      postHostContextToFrame(iframe, app);
    });
    if (app.appUrl) iframe.src = app.appUrl;
    else if (app.remoteUrl) iframe.src = app.remoteUrl;
    else if (app.inlineHtml) iframe.srcdoc = app.inlineHtml;
    elModalBody.appendChild(iframe);
    state.activeFrame = iframe;
    elModalBackdrop.classList.add('open');
    renderActivityBar();
  }

  function showConfirmDialog(titleText, descText) {
    return new Promise(function(resolve) {
      while (elDialogBox.firstChild) elDialogBox.removeChild(elDialogBox.firstChild);
      var title = document.createElement('div');
      title.className = 'dialog-title';
      title.textContent = titleText;
      var desc = document.createElement('div');
      desc.className = 'dialog-desc';
      desc.textContent = descText;
      var foot = document.createElement('div');
      foot.className = 'dialog-foot';
      var cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn';
      cancelBtn.textContent = tr('cancel');
      var okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'btn btn-danger';
      okBtn.textContent = tr('confirm');
      function done(v) {
        elDialogBackdrop.classList.remove('open');
        resolve(v);
      }
      cancelBtn.onclick = function() { done(false); };
      okBtn.onclick = function() { done(true); };
      foot.appendChild(cancelBtn);
      foot.appendChild(okBtn);
      elDialogBox.appendChild(title);
      elDialogBox.appendChild(desc);
      elDialogBox.appendChild(foot);
      elDialogBackdrop.classList.add('open');
    });
  }

  function renderAppsView() {
    elSearchWrap.style.display = '';
    elSearch.placeholder = tr('searchApps');
    elTitle.textContent = tDesk('apps.title', tr('titleApps'));

    var q = (elSearch.value || '').trim().toLowerCase();
    var filtered = state.apps.filter(function(a) {
      if (!q) return true;
      return (a.name || '').toLowerCase().indexOf(q) !== -1 ||
        (a.shortDescription || '').toLowerCase().indexOf(q) !== -1 ||
        (a.extensionId || '').toLowerCase().indexOf(q) !== -1 ||
        (a.id || '').toLowerCase().indexOf(q) !== -1;
    });
    elMeta.textContent = '';

    if (filtered.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = state.apps.length === 0 ? tr('emptyApps') : tr('noMatch');
      elViewRoot.appendChild(empty);
      return;
    }

    var grid = document.createElement('div');
    grid.className = 'grid';
    filtered.forEach(function(app) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      card.addEventListener('click', function() { openAppModal(app); });

      var top = document.createElement('div');
      top.className = 'card-top';
      var titleWrap = document.createElement('div');
      titleWrap.className = 'card-title-wrap';
      var ico = document.createElement('span');
      ico.className = 'card-ico';
      ico.appendChild(createSvgIcon(app.icon, 15));
      var title = document.createElement('span');
      title.className = 'card-title';
      title.textContent = app.name || app.id;
      titleWrap.appendChild(ico);
      titleWrap.appendChild(title);

      var tag = document.createElement('span');
      tag.className = 'card-tag';
      tag.textContent = app.category || 'app';
      top.appendChild(titleWrap);
      top.appendChild(tag);

      var desc = document.createElement('div');
      desc.className = 'card-desc';
      desc.textContent = app.shortDescription || '';

      var foot = document.createElement('div');
      foot.className = 'card-foot';
      var extSpan = document.createElement('span');
      extSpan.textContent = app.extensionId || '';
      var openSpan = document.createElement('span');
      openSpan.className = 'card-open';
      openSpan.textContent = tr('openModal');
      foot.appendChild(extSpan);
      foot.appendChild(openSpan);

      card.appendChild(top);
      card.appendChild(desc);
      card.appendChild(foot);
      grid.appendChild(card);
    });
    elViewRoot.appendChild(grid);
  }

  function renderExtensionsView() {
    elSearchWrap.style.display = '';
    elSearch.placeholder = tr('searchExtensions');
    elTitle.textContent = tDesk('ext.title', tr('titleExtensions'));

    var q = (elSearch.value || '').trim().toLowerCase();
    var filtered = state.extensions.filter(function(ext) {
      if (!q) return true;
      return (ext.name || '').toLowerCase().indexOf(q) !== -1 ||
        (ext.id || '').toLowerCase().indexOf(q) !== -1 ||
        (ext.description || '').toLowerCase().indexOf(q) !== -1 ||
        (ext.author || '').toLowerCase().indexOf(q) !== -1;
    });
    elMeta.textContent = tr('countExt').replace('{n}', String(filtered.length));

    if (filtered.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = state.extensions.length === 0 ? tr('emptyExt') : tr('noMatch');
      elViewRoot.appendChild(empty);
      return;
    }

    var list = document.createElement('div');
    list.className = 'ext-list';
    filtered.forEach(function(ext) {
      var row = document.createElement('div');
      row.className = 'ext-row';

      var left = document.createElement('div');
      left.className = 'ext-left';
      var ico = document.createElement('span');
      ico.className = 'card-ico';
      ico.appendChild(createSvgIcon(ext.icon, 15));
      var info = document.createElement('div');
      info.className = 'ext-info';
      var nameRow = document.createElement('div');
      nameRow.className = 'ext-name-row';
      var nameEl = document.createElement('span');
      nameEl.className = 'ext-name';
      nameEl.textContent = ext.name || ext.id;
      var verEl = document.createElement('span');
      verEl.className = 'ext-ver';
      verEl.textContent = 'v' + (ext.version || '1.0.0') + ' · ' + (ext.id || '');
      nameRow.appendChild(nameEl);
      nameRow.appendChild(verEl);

      var descEl = document.createElement('div');
      descEl.className = 'ext-desc';
      descEl.textContent = ext.description || '';
      info.appendChild(nameRow);
      info.appendChild(descEl);
      left.appendChild(ico);
      left.appendChild(info);

      var right = document.createElement('div');
      right.className = 'ext-right';
      var rtSpan = document.createElement('span');
      rtSpan.textContent = (ext.system ? tr('sysTag') : tr('userTag')) + ' · ' + (ext.runtime || 'js');
      var stSpan = document.createElement('span');
      stSpan.className = 'ext-status' + (ext.enabled ? '' : ' off');
      stSpan.textContent = ext.enabled ? tr('statusEnabled') : tr('statusDisabled');
      right.appendChild(rtSpan);
      right.appendChild(stSpan);

      var extApp = state.apps.find(function(a) { return a.extensionId === ext.id; });
      if (extApp) {
        var openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'btn';
        openBtn.textContent = tr('openModal');
        openBtn.addEventListener('click', function() { openAppModal(extApp); });
        right.appendChild(openBtn);
      }
      row.appendChild(left);
      row.appendChild(right);
      list.appendChild(row);
    });
    elViewRoot.appendChild(list);
  }

  // ---- Full Desktop-Parity Bidirectional Settings View ----
  function makeSettingCard(titleText, descText, controlEl, onReset) {
    var card = document.createElement('div');
    card.className = 'setting-card';
    var head = document.createElement('div');
    head.className = 'setting-card-head';
    var lbl = document.createElement('div');
    var t = document.createElement('div');
    t.className = 'setting-title';
    t.textContent = titleText;
    lbl.appendChild(t);
    if (descText) {
      var s = document.createElement('div');
      s.className = 'setting-sub';
      s.textContent = descText;
      lbl.appendChild(s);
    }
    head.appendChild(lbl);
    if (typeof onReset === 'function') {
      var rbtn = document.createElement('button');
      rbtn.type = 'button';
      rbtn.className = 'btn btn-sm';
      rbtn.textContent = tDesk('settings.reset', tr('reset'));
      rbtn.addEventListener('click', onReset);
      head.appendChild(rbtn);
    }
    card.appendChild(head);
    if (controlEl) card.appendChild(controlEl);
    return card;
  }

  function makeToggleControl(checked, onChange) {
    var wrap = document.createElement('label');
    wrap.className = 'toggle-row';
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'toggle-check';
    cb.checked = Boolean(checked);
    cb.addEventListener('change', function() { onChange(Boolean(cb.checked)); });
    var txt = document.createElement('span');
    txt.textContent = cb.checked ? tr('enabledLabel') : tr('disabledLabel');
    cb.addEventListener('change', function() {
      txt.textContent = cb.checked ? tr('enabledLabel') : tr('disabledLabel');
    });
    wrap.appendChild(cb);
    wrap.appendChild(txt);
    return wrap;
  }

  function makeSelectControl(value, options, onChange) {
    var sel = document.createElement('select');
    sel.className = 'setting-select';
    options.forEach(function(opt) {
      var o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      if (String(value) === String(opt.value)) o.selected = true;
      sel.appendChild(o);
    });
    sel.addEventListener('change', function() { onChange(sel.value); });
    return sel;
  }

  function makeTextControl(value, placeholder, onCommit, type) {
    var inp = document.createElement('input');
    inp.className = 'setting-input' + (type === 'number' ? ' num' : '');
    inp.type = type || 'text';
    inp.value = value === undefined || value === null ? '' : String(value);
    if (placeholder) inp.placeholder = placeholder;
    var commit = function() {
      if (type === 'number') {
        var n = Number(inp.value);
        if (!Number.isNaN(n)) onCommit(n);
      } else {
        onCommit(inp.value);
      }
    };
    inp.addEventListener('change', commit);
    inp.addEventListener('keydown', function(ev) {
      if (ev.key === 'Enter') { commit(); inp.blur(); }
    });
    return inp;
  }

  function renderSettingsView() {
    elSearchWrap.style.display = 'none';
    while (elSettingsHost.firstChild) elSettingsHost.removeChild(elSettingsHost.firstChild);

    var s = state.settings || {};
    var q = (state.settingsSearch || '').trim().toLowerCase();

    // Header
    var header = document.createElement('div');
    header.className = 'settings-header';
    var hLeft = document.createElement('div');
    hLeft.className = 'settings-header-left';
    var hTitle = document.createElement('h1');
    hTitle.className = 'section-title';
    hTitle.textContent = tDesk('settings.title', tr('titleSettings'));
    var sWrap = document.createElement('div');
    sWrap.className = 'settings-search';
    var sIco = createSvgIcon('Search', 13);
    sIco.setAttribute('class', 'search-ico');
    var sInp = document.createElement('input');
    sInp.type = 'search';
    sInp.placeholder = tDesk('settings.searchPlaceholder', tr('searchSettings'));
    sInp.value = state.settingsSearch || '';
    sInp.addEventListener('input', function() {
      state.settingsSearch = sInp.value;
      renderSettingsBody();
    });
    sWrap.appendChild(sIco);
    sWrap.appendChild(sInp);
    hLeft.appendChild(hTitle);
    hLeft.appendChild(sWrap);

    var hActions = document.createElement('div');
    hActions.className = 'settings-header-actions';
    var jsonBtn = document.createElement('button');
    jsonBtn.type = 'button';
    jsonBtn.className = 'btn';
    jsonBtn.textContent = state.settingsJsonMode
      ? tDesk('settings.backToUi', tr('backUi'))
      : tDesk('settings.openJson', tr('openJson'));
    jsonBtn.addEventListener('click', function() {
      state.settingsJsonMode = !state.settingsJsonMode;
      renderSettingsView();
    });
    var resetAllBtn = document.createElement('button');
    resetAllBtn.type = 'button';
    resetAllBtn.className = 'btn btn-danger';
    resetAllBtn.textContent = tDesk('settings.resetAll', tr('resetAll'));
    resetAllBtn.addEventListener('click', function() {
      showConfirmDialog(tDesk('settings.resetAll', tr('resetAll')), tr('resetAllConfirm')).then(function(ok) {
        if (ok) void postSettingAction({ action: 'resetAll' }, false);
      });
    });
    hActions.appendChild(jsonBtn);
    hActions.appendChild(resetAllBtn);
    header.appendChild(hLeft);
    header.appendChild(hActions);
    elSettingsHost.appendChild(header);

    var body = document.createElement('div');
    body.className = 'settings-body';
    elSettingsHost.appendChild(body);

    function renderSettingsBody() {
      while (body.firstChild) body.removeChild(body.firstChild);
      var query = (state.settingsSearch || '').trim().toLowerCase();

      if (state.settingsJsonMode) {
        var jsonPane = document.createElement('div');
        jsonPane.className = 'settings-content';
        var inner = document.createElement('div');
        inner.className = 'settings-inner';
        var ta = document.createElement('textarea');
        ta.className = 'json-editor';
        ta.value = JSON.stringify(state.settings || {}, null, 2);
        var errLine = document.createElement('div');
        errLine.className = 'json-error';
        var bar = document.createElement('div');
        bar.className = 'setting-control';
        var applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = 'btn btn-primary';
        applyBtn.textContent = tDesk('settings.applyJson', tr('applyJson'));
        applyBtn.addEventListener('click', function() {
          try {
            var parsed = JSON.parse(ta.value);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              errLine.textContent = tr('jsonInvalid');
              return;
            }
            errLine.textContent = '';
            void postSettingAction({ action: 'replace', settings: parsed }, false);
          } catch (_) {
            errLine.textContent = tr('jsonInvalid');
          }
        });
        bar.appendChild(applyBtn);
        inner.appendChild(ta);
        inner.appendChild(errLine);
        inner.appendChild(bar);
        jsonPane.appendChild(inner);
        body.appendChild(jsonPane);
        return;
      }

      // Group user extension schemas
      var extGroups = [];
      var extGroupMap = {};
      (state.extensionSettingSchemas || []).forEach(function(sc) {
        var gid = sc.extensionId || sc.section || 'ext';
        if (!extGroupMap[gid]) {
          extGroupMap[gid] = { id: gid, name: sc.extensionName || sc.section || gid, schemas: [] };
          extGroups.push(extGroupMap[gid]);
        }
        extGroupMap[gid].schemas.push(sc);
      });

      var nav = document.createElement('nav');
      nav.className = 'settings-nav';
      var cats = [
        { id: 'common', label: tDesk('settings.cat.common', '常用') },
        { id: 'appearance', label: tDesk('settings.cat.appearance', '外观') },
        { id: 'localization', label: tDesk('settings.cat.localization', '语言与地区') },
        { id: 'windows', label: tDesk('settings.cat.windows', '窗口与性能') },
        { id: 'proxy', label: tDesk('settings.cat.proxy', '网络代理') },
        { id: 'ai', label: tDesk('settings.cat.ai', 'AI 服务') },
        { id: 'web', label: tDesk('settings.cat.web', 'Web 服务') },
        { id: 'extensions', label: tDesk('settings.cat.extensions', '扩展') }
      ];
      cats.forEach(function(cat) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'snav-btn' + (state.settingsCategory === cat.id ? ' active' : '');
        b.textContent = cat.label;
        b.addEventListener('click', function() {
          state.settingsCategory = cat.id;
          renderSettingsBody();
        });
        nav.appendChild(b);
      });

      if (extGroups.length > 0) {
        var gHead = document.createElement('div');
        gHead.className = 'snav-group-title';
        var gLabel = document.createElement('span');
        gLabel.textContent = tDesk('settings.cat.userExtensions', tr('userExtsGroup'));
        var gArrow = document.createElement('span');
        gArrow.textContent = state.userExtsExpanded ? '▾' : '▸';
        gHead.appendChild(gLabel);
        gHead.appendChild(gArrow);
        gHead.addEventListener('click', function() {
          state.userExtsExpanded = !state.userExtsExpanded;
          renderSettingsBody();
        });
        nav.appendChild(gHead);

        if (state.userExtsExpanded) {
          extGroups.forEach(function(grp) {
            var catId = 'ext:' + grp.id;
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'snav-btn snav-sub' + (state.settingsCategory === catId ? ' active' : '');
            b.textContent = grp.name;
            b.addEventListener('click', function() {
              state.settingsCategory = catId;
              renderSettingsBody();
            });
            nav.appendChild(b);
          });
        }
      }

      var content = document.createElement('div');
      content.className = 'settings-content';
      var inner = document.createElement('div');
      inner.className = 'settings-inner';

      var activeCat = state.settingsCategory || 'common';
      var matchCat = function(catsArr, titleText, descText) {
        if (query) {
          var hay = ((titleText || '') + ' ' + (descText || '')).toLowerCase();
          return hay.indexOf(query) !== -1;
        }
        return catsArr.indexOf(activeCat) !== -1;
      };

      // 1. Language
      var localeTitle = tDesk('setting.locale.title', '界面语言');
      var localeDesc = tDesk('setting.locale.desc', '切换工作台与 Web 门户显示语言');
      if (matchCat(['common', 'localization'], localeTitle, localeDesc)) {
        inner.appendChild(makeSettingCard(
          localeTitle, localeDesc,
          makeSelectControl(s['workbench.locale'] || state.locale || 'zh-CN', [
            { value: 'zh-CN', label: '简体中文 (zh-CN)' },
            { value: 'en-US', label: 'English (en-US)' },
            { value: 'ja-JP', label: '日本語 (ja-JP)' }
          ], function(v) { updateSetting('workbench.locale', v, false); }),
          function() { resetSetting('workbench.locale'); }
        ));
      }

      // 2. Theme Selector
      var themeTitle = tDesk('setting.theme.title', '颜色主题');
      var themeDesc = tDesk('setting.theme.desc', '选择工作台与 Web 页面颜色主题');
      if (matchCat(['common', 'appearance'], themeTitle, themeDesc)) {
        var tGrid = document.createElement('div');
        tGrid.className = 'theme-grid';
        var themeList = state.themes.length > 0 ? state.themes : [{
          id: state.theme.themeId || 'obsidian-slate',
          label: state.theme.themeId || 'Obsidian Slate',
          type: state.theme.themeType || 'dark',
          glass: Boolean(state.theme.glass),
          tokens: state.theme.tokens || {}
        }];
        var currentThemeId = s['workbench.colorTheme'] || state.theme.themeId;
        themeList.forEach(function(th) {
          var tc = document.createElement('button');
          tc.type = 'button';
          tc.className = 'theme-card' + (th.id === currentThemeId ? ' active' : '');
          var prev = document.createElement('div');
          prev.className = 'theme-preview';
          prev.style.background = (th.tokens && th.tokens.bg) || '#121417';
          var bar = document.createElement('div');
          bar.className = 'theme-preview-bar';
          bar.style.background = (th.tokens && th.tokens.activitybar) || '#181b20';
          var pb = document.createElement('div');
          pb.className = 'theme-preview-body';
          var ln = document.createElement('div');
          ln.className = 'theme-preview-line';
          ln.style.background = (th.tokens && th.tokens.textSecondary) || '#9aa4b2';
          var ac = document.createElement('div');
          ac.className = 'theme-preview-accent';
          ac.style.background = (th.tokens && th.tokens.accent) || '#3b82f6';
          pb.appendChild(ln);
          pb.appendChild(ac);
          prev.appendChild(bar);
          prev.appendChild(pb);
          var tn = document.createElement('div');
          tn.className = 'theme-name';
          tn.textContent = th.label || th.id;
          var tk = document.createElement('div');
          tk.className = 'theme-kind';
          tk.textContent = (th.type === 'light' ? tr('lightTag') : tr('darkTag')) + (th.glass ? ' · ' + tr('glassTag') : '');
          tc.appendChild(prev);
          tc.appendChild(tn);
          tc.appendChild(tk);
          tc.addEventListener('click', function() { updateSetting('workbench.colorTheme', th.id, false); });
          tGrid.appendChild(tc);
        });
        inner.appendChild(makeSettingCard(themeTitle, themeDesc, tGrid, function() { resetSetting('workbench.colorTheme'); }));
      }

      // 3. Liquid Glass Tint (only visible when a Liquid Glass theme extension is installed)
      var tintTitle = tDesk('setting.glassTint.title', '玻璃着色');
      var tintDesc = tDesk('setting.glassTint.desc', '自定义拟态玻璃主题的环境着色基调');
      var hasGlassTheme = Array.isArray(state.themes) && state.themes.some(function(th) { return Boolean(th && th.glass); });
      if (hasGlassTheme && state.glassTintPresets.length > 0 && matchCat(['appearance'], tintTitle, tintDesc)) {
        var tintRow = document.createElement('div');
        tintRow.className = 'tint-row';
        var curTint = s['workbench.glassTint'] || state.glassTint || 'auto';
        state.glassTintPresets.forEach(function(preset) {
          var tb = document.createElement('button');
          tb.type = 'button';
          tb.className = 'tint-btn' + (curTint === preset.id ? ' active' : '');
          var sw = document.createElement('span');
          sw.className = 'tint-swatch';
          sw.style.background = preset.swatch;
          var lb = document.createElement('span');
          lb.textContent = preset.label;
          tb.appendChild(sw);
          tb.appendChild(lb);
          tb.addEventListener('click', function() { updateSetting('workbench.glassTint', preset.id, false); });
          tintRow.appendChild(tb);
        });
        inner.appendChild(makeSettingCard(tintTitle, tintDesc, tintRow, function() { resetSetting('workbench.glassTint'); }));
      }

      // 4. Font Size
      var fsTitle = tDesk('setting.fontSize.title', '界面字号');
      var fsDesc = tDesk('setting.fontSize.desc', '调整工作台基础字体大小（像素）');
      if (matchCat(['appearance'], fsTitle, fsDesc)) {
        var fsCtrl = document.createElement('div');
        fsCtrl.className = 'setting-control';
        var curFs = typeof s['workbench.fontSize'] === 'number' ? s['workbench.fontSize'] : state.fontSize || 13;
        var fsRange = document.createElement('input');
        fsRange.type = 'range';
        fsRange.min = '11';
        fsRange.max = '18';
        fsRange.step = '1';
        fsRange.value = String(curFs);
        var fsLabel = document.createElement('span');
        fsLabel.textContent = String(curFs) + 'px';
        fsRange.addEventListener('input', function() { fsLabel.textContent = fsRange.value + 'px'; });
        fsRange.addEventListener('change', function() { updateSetting('workbench.fontSize', Number(fsRange.value), false); });
        fsCtrl.appendChild(fsRange);
        fsCtrl.appendChild(fsLabel);
        inner.appendChild(makeSettingCard(fsTitle, fsDesc, fsCtrl, function() { resetSetting('workbench.fontSize'); }));
      }

      // 5. Status Bar Visibility
      var sbTitle = tDesk('setting.statusBarVisible.title', '显示底部状态栏');
      var sbDesc = tDesk('setting.statusBarVisible.desc', '控制桌面工作台底部状态栏是否显示');
      if (matchCat(['appearance'], sbTitle, sbDesc)) {
        inner.appendChild(makeSettingCard(
          sbTitle, sbDesc,
          makeToggleControl(s['workbench.statusBar.visible'] !== false, function(v) { updateSetting('workbench.statusBar.visible', v, false); }),
          function() { resetSetting('workbench.statusBar.visible'); }
        ));
      }

      // 6. Tooltip Delay
      var tdTitle = tDesk('setting.tooltipDelay.title', '侧边栏提示延迟');
      var tdDesc = tDesk('setting.tooltipDelay.desc', '鼠标悬停在活动栏图标上显示提示前的延迟（毫秒）');
      if (matchCat(['appearance'], tdTitle, tdDesc)) {
        inner.appendChild(makeSettingCard(
          tdTitle, tdDesc,
          makeTextControl(typeof s['workbench.activityBar.tooltipDelay'] === 'number' ? s['workbench.activityBar.tooltipDelay'] : 180, '180', function(v) {
            updateSetting('workbench.activityBar.tooltipDelay', Math.max(0, Math.min(2000, Math.round(v))), false);
          }, 'number'),
          function() { resetSetting('workbench.activityBar.tooltipDelay'); }
        ));
      }

      // 7. 24-Hour Clock
      var c24Title = tDesk('setting.clock24.title', '使用 24 小时制时钟');
      var c24Desc = tDesk('setting.clock24.desc', '在状态栏与时间组件中使用 24 小时制显示');
      if (matchCat(['localization'], c24Title, c24Desc)) {
        inner.appendChild(makeSettingCard(
          c24Title, c24Desc,
          makeToggleControl(s['localization.use24HourClock'] !== false, function(v) { updateSetting('localization.use24HourClock', v, false); }),
          function() { resetSetting('localization.use24HourClock'); }
        ));
      }

      // 8. Close Action
      var caTitle = tDesk('setting.closeAction.title', '关闭窗口行为');
      var caDesc = tDesk('setting.closeAction.desc', '点击主窗口关闭按钮时的默认行为');
      if (matchCat(['common', 'windows'], caTitle, caDesc)) {
        inner.appendChild(makeSettingCard(
          caTitle, caDesc,
          makeSelectControl(s['window.closeAction'] || 'minimizeToTray', [
            { value: 'minimizeToTray', label: tDesk('setting.closeAction.minimizeToTray', '最小化到系统托盘') },
            { value: 'exit', label: tDesk('setting.closeAction.exit', '直接退出应用') }
          ], function(v) { updateSetting('window.closeAction', v, false); }),
          function() { resetSetting('window.closeAction'); }
        ));
      }

      // 9. Quick Launcher Enabled & Open On Close
      var qlTitle = tDesk('setting.quickLauncher.title', '独立快捷搜索框');
      var qlDesc = tDesk('setting.quickLauncher.desc', '启用全局悬浮搜索框以快速启动应用与命令');
      if (matchCat(['common', 'windows'], qlTitle, qlDesc)) {
        inner.appendChild(makeSettingCard(
          qlTitle, qlDesc,
          makeToggleControl(s['window.quickLauncher.enabled'] !== false, function(v) { updateSetting('window.quickLauncher.enabled', v, false); }),
          function() { resetSetting('window.quickLauncher.enabled'); }
        ));
      }
      var qloTitle = tDesk('setting.quickLauncherOpenOnClose.title', '关闭主窗体时自动显示独立搜索框');
      var qloDesc = tDesk('setting.quickLauncherOpenOnClose.desc', '关闭或隐藏主窗口时自动弹出独立搜索框');
      if (matchCat(['common', 'windows'], qloTitle, qloDesc)) {
        inner.appendChild(makeSettingCard(
          qloTitle, qloDesc,
          makeToggleControl(Boolean(s['window.quickLauncher.openOnClose']), function(v) { updateSetting('window.quickLauncher.openOnClose', v, false); }),
          function() { resetSetting('window.quickLauncher.openOnClose'); }
        ));
      }

      // 10. Hardware Acceleration Global Toggle
      var hwTitle = tDesk('setting.hardwareAcceleration.title', '硬件加速');
      var hwDesc = tDesk('setting.hardwareAcceleration.desc', '开启 GPU 硬件加速以提升图形与 WebGL 渲染性能（默认关闭以保持低内存占用）');
      if (matchCat(['common', 'windows'], hwTitle, hwDesc)) {
        var hwWrap = document.createElement('div');
        hwWrap.style.display = 'flex';
        hwWrap.style.flexDirection = 'column';
        hwWrap.style.gap = '8px';
        var hwEnabled = Boolean(s['window.hardwareAcceleration.enabled']);
        hwWrap.appendChild(makeToggleControl(hwEnabled, function(v) { updateSetting('window.hardwareAcceleration.enabled', v, false); }));
        if (hwEnabled !== state.hardwareAccelerationActive) {
          var note = document.createElement('div');
          note.className = 'notice-banner';
          note.textContent = tDesk('setting.hardwareAcceleration.restartHint', '主进程硬件加速状态变更将在重启 obox 后生效。');
          hwWrap.appendChild(note);
        }
        inner.appendChild(makeSettingCard(hwTitle, hwDesc, hwWrap, function() { resetSetting('window.hardwareAcceleration.enabled'); }));
      }

      // 11. Per-Extension Hardware Acceleration (Select All / Deselect All)
      var hweTitle = tDesk('setting.hardwareAccelerationExts.title', '扩展硬件加速列表');
      var hweDesc = tDesk('setting.hardwareAccelerationExts.desc', '勾选需要使用 GPU 硬件加速的扩展，打开时将自动启用硬件加速');
      if (matchCat(['windows'], hweTitle, hweDesc)) {
        var extPool = (state.extSummaries.length > 0 ? state.extSummaries : state.extensions).filter(function(ex) { return !ex.system; });
        var selected = Array.isArray(s['window.hardwareAcceleration.extensions'])
          ? s['window.hardwareAcceleration.extensions'].map(String)
          : [];
        var hweWrap = document.createElement('div');
        hweWrap.className = 'hw-list';
        var tb = document.createElement('div');
        tb.className = 'hw-toolbar';
        var countSpan = document.createElement('span');
        countSpan.className = 'hw-item-meta';
        countSpan.textContent = tDesk('setting.hardwareAccelerationExts.selectedCount', '已选择 {count} / {total}', {
          count: selected.filter(function(id) { return extPool.some(function(e) { return e.id === id; }); }).length,
          total: extPool.length
        });
        var btnGroup = document.createElement('div');
        btnGroup.className = 'setting-control';
        var selAllBtn = document.createElement('button');
        selAllBtn.type = 'button';
        selAllBtn.className = 'btn btn-sm';
        selAllBtn.textContent = tDesk('setting.hardwareAccelerationExts.selectAll', '全选');
        selAllBtn.disabled = extPool.length === 0;
        selAllBtn.addEventListener('click', function() {
          updateSetting('window.hardwareAcceleration.extensions', extPool.map(function(e) { return e.id; }), false);
          renderSettingsBody();
        });
        var deselAllBtn = document.createElement('button');
        deselAllBtn.type = 'button';
        deselAllBtn.className = 'btn btn-sm';
        deselAllBtn.textContent = tDesk('setting.hardwareAccelerationExts.deselectAll', '全部取消');
        deselAllBtn.disabled = selected.length === 0;
        deselAllBtn.addEventListener('click', function() {
          updateSetting('window.hardwareAcceleration.extensions', [], false);
          renderSettingsBody();
        });
        btnGroup.appendChild(selAllBtn);
        btnGroup.appendChild(deselAllBtn);
        tb.appendChild(countSpan);
        tb.appendChild(btnGroup);
        hweWrap.appendChild(tb);

        if (extPool.length === 0) {
          var noExt = document.createElement('div');
          noExt.className = 'hw-item-meta';
          noExt.textContent = tDesk('setting.hardwareAccelerationExts.empty', '暂无已安装的用户扩展');
          hweWrap.appendChild(noExt);
        } else {
          extPool.forEach(function(ex) {
            var row = document.createElement('label');
            row.className = 'hw-item';
            var left = document.createElement('div');
            left.className = 'hw-item-left';
            var cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.className = 'toggle-check';
            cb.checked = selected.indexOf(ex.id) !== -1;
            cb.addEventListener('change', function() {
              var next = selected.filter(function(id) { return id !== ex.id; });
              if (cb.checked) next.push(ex.id);
              updateSetting('window.hardwareAcceleration.extensions', next, false);
              renderSettingsBody();
            });
            var nm = document.createElement('span');
            nm.className = 'hw-item-name';
            nm.textContent = ex.name || ex.id;
            left.appendChild(cb);
            left.appendChild(nm);
            var meta = document.createElement('span');
            meta.className = 'hw-item-meta';
            meta.textContent = 'v' + (ex.version || '1.0.0');
            row.appendChild(left);
            row.appendChild(meta);
            hweWrap.appendChild(row);
          });
        }
        inner.appendChild(makeSettingCard(hweTitle, hweDesc, hweWrap, function() { resetSetting('window.hardwareAcceleration.extensions'); }));
      }

      // 12. Launch Mode & Backdrop Blur
      var lmTitle = tDesk('setting.launchMode.title', '应用默认打开方式');
      var lmDesc = tDesk('setting.launchMode.desc', '选择桌面端微前端应用的默认打开形式');
      if (matchCat(['common', 'windows'], lmTitle, lmDesc)) {
        inner.appendChild(makeSettingCard(
          lmTitle, lmDesc,
          makeSelectControl(s['apps.defaultLaunchMode'] || 'floating', [
            { value: 'floating', label: tDesk('setting.launchMode.floating', '独立浮窗') },
            { value: 'modal', label: tDesk('setting.launchMode.modal', '居中模态窗') }
          ], function(v) { updateSetting('apps.defaultLaunchMode', v, false); }),
          function() { resetSetting('apps.defaultLaunchMode'); }
        ));
      }
      var bbTitle = tDesk('setting.backdropBlur.title', '模态背景模糊');
      var bbDesc = tDesk('setting.backdropBlur.desc', '打开模态对话框时为背景应用高斯模糊效果');
      if (matchCat(['windows'], bbTitle, bbDesc)) {
        inner.appendChild(makeSettingCard(
          bbTitle, bbDesc,
          makeToggleControl(s['apps.backdropBlur'] !== false, function(v) { updateSetting('apps.backdropBlur', v, false); }),
          function() { resetSetting('apps.backdropBlur'); }
        ));
      }

      // 13. Proxy Settings
      var pTitle = tDesk('settings.cat.proxy', '网络代理');
      if (matchCat(['proxy'], pTitle, 'proxy http https socks5 host port ssl')) {
        inner.appendChild(makeSettingCard(
          tDesk('proxy.enabled.title', '启用全局代理'),
          tDesk('proxy.enabled.desc', '为扩展网络请求、AI 服务与嵌入式工具统一配置代理'),
          makeToggleControl(Boolean(s['proxy.enabled']), function(v) { updateSetting('proxy.enabled', v, false); }),
          function() { resetSetting('proxy.enabled'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('proxyTypeLabel'), '',
          makeSelectControl(s['proxy.type'] || 'http', [
            { value: 'http', label: 'HTTP' },
            { value: 'https', label: 'HTTPS' },
            { value: 'socks5', label: 'SOCKS5' }
          ], function(v) { updateSetting('proxy.type', v, false); }),
          function() { resetSetting('proxy.type'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('proxyHostLabel'), '',
          makeTextControl(s['proxy.host'] || '127.0.0.1', '127.0.0.1', function(v) { updateSetting('proxy.host', v.trim(), false); }),
          function() { resetSetting('proxy.host'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('proxyPortLabel'), '',
          makeTextControl(typeof s['proxy.port'] === 'number' ? s['proxy.port'] : 7890, '7890', function(v) {
            updateSetting('proxy.port', Math.max(1, Math.min(65535, Math.round(v))), false);
          }, 'number'),
          function() { resetSetting('proxy.port'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('proxyBypass'), '',
          makeTextControl(s['proxy.bypassList'] || 'localhost,127.0.0.1,::1', 'localhost,127.0.0.1,::1', function(v) { updateSetting('proxy.bypassList', v, false); }),
          function() { resetSetting('proxy.bypassList'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('proxyStrictSsl'), '',
          makeToggleControl(s['proxy.strictSSL'] !== false, function(v) { updateSetting('proxy.strictSSL', v, false); }),
          function() { resetSetting('proxy.strictSSL'); }
        ));
      }

      // 14. AI Settings (non-secret fields only)
      var aiTitle = tDesk('settings.cat.ai', 'AI 服务');
      if (matchCat(['ai'], aiTitle, 'ai openai anthropic model url temperature tokens')) {
        var notice = document.createElement('div');
        notice.className = 'notice-banner';
        notice.textContent = tr('aiKeyNotice');
        inner.appendChild(notice);

        inner.appendChild(makeSettingCard(
          tr('aiProvider'), '',
          makeSelectControl(s['ai.provider'] || 'openai', [
            { value: 'openai', label: 'OpenAI Compatible' },
            { value: 'anthropic', label: 'Anthropic' }
          ], function(v) { updateSetting('ai.provider', v, false); }),
          function() { resetSetting('ai.provider'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('aiBaseUrl'), '',
          makeTextControl(s['ai.baseUrl'] || '', 'https://api.openai.com/v1', function(v) { updateSetting('ai.baseUrl', v.trim(), false); }),
          function() { resetSetting('ai.baseUrl'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('aiModel'), '',
          makeTextControl(s['ai.model'] || '', 'gpt-4o-mini', function(v) { updateSetting('ai.model', v.trim(), false); }),
          function() { resetSetting('ai.model'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('aiTemp'), '',
          makeTextControl(typeof s['ai.temperature'] === 'number' ? s['ai.temperature'] : 0.7, '0.7', function(v) { updateSetting('ai.temperature', v, false); }, 'number'),
          function() { resetSetting('ai.temperature'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('aiMaxTokens'), '',
          makeTextControl(typeof s['ai.maxTokens'] === 'number' ? s['ai.maxTokens'] : 2048, '2048', function(v) { updateSetting('ai.maxTokens', Math.round(v), false); }, 'number'),
          function() { resetSetting('ai.maxTokens'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('aiCtxLen'), '',
          makeTextControl(typeof s['ai.contextLength'] === 'number' ? s['ai.contextLength'] : 32768, '32768', function(v) { updateSetting('ai.contextLength', Math.round(v), false); }, 'number'),
          function() { resetSetting('ai.contextLength'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('aiTimeout'), '',
          makeTextControl(typeof s['ai.timeoutMs'] === 'number' ? s['ai.timeoutMs'] : 60000, '60000', function(v) { updateSetting('ai.timeoutMs', Math.round(v), false); }, 'number'),
          function() { resetSetting('ai.timeoutMs'); }
        ));
        var sysTa = document.createElement('textarea');
        sysTa.className = 'setting-textarea';
        sysTa.value = typeof s['ai.systemPrompt'] === 'string' ? s['ai.systemPrompt'] : '';
        sysTa.addEventListener('change', function() { updateSetting('ai.systemPrompt', sysTa.value, false); });
        inner.appendChild(makeSettingCard(tr('aiSysPrompt'), '', sysTa, function() { resetSetting('ai.systemPrompt'); }));
      }

      // 15. Web Service Settings
      var webTitle = tDesk('settings.cat.web', 'Web 服务');
      if (matchCat(['web'], webTitle, 'web host port endpoint server')) {
        var epVal = document.createElement('div');
        epVal.className = 'setting-sub';
        epVal.textContent = state.serverAddress || window.location.origin;
        inner.appendChild(makeSettingCard(tr('webEndpointLabel'), '', epVal));
        inner.appendChild(makeSettingCard(
          tr('webHost'), '',
          makeTextControl(s['web.server.host'] || '127.0.0.1', '127.0.0.1', function(v) { updateSetting('web.server.host', v.trim(), false); }),
          function() { resetSetting('web.server.host'); }
        ));
        inner.appendChild(makeSettingCard(
          tr('webPort'), '',
          makeTextControl(typeof s['web.server.port'] === 'number' ? s['web.server.port'] : 18080, '18080', function(v) {
            updateSetting('web.server.port', Math.max(1, Math.min(65535, Math.round(v))), false);
          }, 'number'),
          function() { resetSetting('web.server.port'); }
        ));
      }

      // 16. Extensions Settings
      var dynTitle = tDesk('setting.allowDynamic.title', '允许动态微应用');
      var dynDesc = tDesk('setting.allowDynamic.desc', '允许用户扩展加载自定义微前端界面');
      if (matchCat(['extensions'], dynTitle, dynDesc)) {
        inner.appendChild(makeSettingCard(
          dynTitle, dynDesc,
          makeToggleControl(s['extensions.allowDynamicMicroApps'] !== false, function(v) { updateSetting('extensions.allowDynamicMicroApps', v, false); }),
          function() { resetSetting('extensions.allowDynamicMicroApps'); }
        ));
      }

      // 17. User Extension Contributed Settings Schemas
      extGroups.forEach(function(grp) {
        var catId = 'ext:' + grp.id;
        grp.schemas.forEach(function(sc) {
          if (!matchCat([catId], sc.title, sc.description)) return;
          var curVal = s[sc.key] !== undefined ? s[sc.key] : sc.defaultValue;
          var ctrl = null;
          if (sc.readOnly) {
            var roBox = document.createElement('div');
            roBox.style.cssText = 'padding:6px 10px;border-radius:6px;border:1px solid var(--wb-border);background:var(--wb-surface-elevated);font-size:12px;color:var(--wb-text-secondary);line-height:1.5;max-width:520px;word-break:break-word;';
            roBox.textContent = String(curVal !== undefined && curVal !== '' ? curVal : (sc.defaultValue || '—'));
            ctrl = roBox;
          } else if (sc.type === 'boolean') {
            ctrl = makeToggleControl(Boolean(curVal), function(v) { updateSetting(sc.key, v, false); });
          } else if (sc.type === 'select' && Array.isArray(sc.options)) {
            ctrl = makeSelectControl(String(curVal), sc.options, function(v) { updateSetting(sc.key, v, false); });
          } else if (sc.type === 'timeList') {
            var parseTimes = function(raw) {
              var out = [];
              var seen = {};
              String(raw || '').split(/[,，;\\n\\s]+/).forEach(function(tok) {
                var m = /^(\\d{1,2}):(\\d{2})$/.exec(tok.trim());
                if (!m) return;
                var h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
                if (h < 0 || h > 23 || mi < 0 || mi > 59) return;
                var fmt = (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
                if (!seen[fmt]) { seen[fmt] = true; out.push(fmt); }
              });
              out.sort();
              return out;
            };
            var tlWrap = document.createElement('div');
            tlWrap.style.cssText = 'display:flex;flex-direction:column;gap:8px;max-width:440px;';
            var chips = document.createElement('div');
            chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
            var curTimes = parseTimes(curVal);
            var commitTimes = function(arr) {
              var next = parseTimes(arr.join(','));
              updateSetting(sc.key, next.join(', '), false);
            };
            if (curTimes.length === 0) {
              var emptySpan = document.createElement('span');
              emptySpan.style.cssText = 'font-size:12px;color:var(--wb-text-muted);';
              emptySpan.textContent = '未设置提醒时间';
              chips.appendChild(emptySpan);
            } else {
              curTimes.forEach(function(tStr) {
                var chip = document.createElement('div');
                chip.style.cssText = 'display:inline-flex;align-items:center;gap:4px;padding:3px 6px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-input-bg);';
                var tInp = document.createElement('input');
                tInp.type = 'time';
                tInp.value = tStr;
                tInp.style.cssText = 'border:0;background:transparent;color:var(--wb-text);font-size:12px;outline:none;font-variant-numeric:tabular-nums;';
                tInp.addEventListener('change', function() {
                  if (!tInp.value) return;
                  var nextArr = curTimes.map(function(x) { return x === tStr ? tInp.value : x; });
                  commitTimes(nextArr);
                });
                var delBtn = document.createElement('button');
                delBtn.type = 'button';
                delBtn.className = 'btn btn-sm';
                delBtn.style.cssText = 'height:20px;padding:0 5px;border:0;background:transparent;color:var(--wb-text-muted);';
                delBtn.textContent = '×';
                delBtn.addEventListener('click', function() {
                  commitTimes(curTimes.filter(function(x) { return x !== tStr; }));
                });
                chip.appendChild(tInp);
                chip.appendChild(delBtn);
                chips.appendChild(chip);
              });
            }
            var addRow = document.createElement('div');
            addRow.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
            var addPicker = document.createElement('input');
            addPicker.type = 'time';
            addPicker.className = 'setting-input';
            addPicker.style.cssText = 'min-width:116px;width:116px;font-variant-numeric:tabular-nums;';
            addPicker.value = '12:00';
            var addBtn = document.createElement('button');
            addBtn.type = 'button';
            addBtn.className = 'btn';
            addBtn.textContent = '+ 添加时间';
            addBtn.addEventListener('click', function() {
              if (!addPicker.value) return;
              commitTimes(curTimes.concat([addPicker.value]));
            });
            addRow.appendChild(addPicker);
            addRow.appendChild(addBtn);
            tlWrap.appendChild(chips);
            tlWrap.appendChild(addRow);
            ctrl = tlWrap;
          } else if (sc.type === 'color') {
            var colorWrap = document.createElement('div');
            colorWrap.style.cssText = 'display:inline-flex;align-items:center;gap:8px;';
            var picker = document.createElement('input');
            picker.type = 'color';
            var hexVal = /^#[0-9a-fA-F]{6}$/.test(String(curVal || '')) ? String(curVal) : '#ef4444';
            picker.value = hexVal;
            picker.style.cssText = 'width:34px;height:28px;padding:2px;border:1px solid var(--wb-border-strong);border-radius:6px;background:var(--wb-input-bg);cursor:pointer;';
            var hexInp = document.createElement('input');
            hexInp.type = 'text';
            hexInp.className = 'setting-input';
            hexInp.style.width = '112px';
            hexInp.value = String(curVal || hexVal);
            picker.addEventListener('change', function() {
              hexInp.value = picker.value;
              updateSetting(sc.key, picker.value, false);
            });
            hexInp.addEventListener('change', function() {
              var next = String(hexInp.value || '').trim();
              if (/^#[0-9a-fA-F]{6}$/.test(next)) picker.value = next;
              updateSetting(sc.key, next, false);
            });
            colorWrap.appendChild(picker);
            colorWrap.appendChild(hexInp);
            ctrl = colorWrap;
          } else if (sc.type === 'directory') {
            ctrl = makeTextControl(
              String(curVal || '').replace(/\\\\/g, '/').replace(/\\\\/g, '/'),
              sc.placeholder || String(sc.defaultValue || ''),
              function(v) {
                var norm = String(v || '').trim().replace(/\\\\/g, '/').replace(/\\\\/g, '/');
                updateSetting(sc.key, norm, false);
              },
              'text'
            );
          } else if (sc.type === 'number') {
            ctrl = makeTextControl(curVal, String(sc.defaultValue), function(v) {
              var n = Number(v);
              if (!isFinite(n)) n = Number(sc.defaultValue) || 0;
              if (typeof sc.min === 'number') n = Math.max(sc.min, n);
              if (typeof sc.max === 'number') n = Math.min(sc.max, n);
              updateSetting(sc.key, n, false);
            }, 'number');
          } else {
            ctrl = makeTextControl(curVal, sc.placeholder || String(sc.defaultValue || ''), function(v) { updateSetting(sc.key, v, false); }, 'text');
          }
          inner.appendChild(makeSettingCard(sc.title, sc.description, ctrl, sc.readOnly ? null : function() { resetSetting(sc.key); }));
        });
      });

      if (!inner.firstChild) {
        var em = document.createElement('div');
        em.className = 'empty';
        em.textContent = tr('noMatch');
        inner.appendChild(em);
      }

      content.appendChild(inner);
      body.appendChild(nav);
      body.appendChild(content);
    }

    renderSettingsBody();
  }

  function renderMainView() {
    elRefresh.textContent = tr('refresh');
    if (state.activeView === 'settings') {
      elMainArea.classList.add('settings-mode');
      elDefaultContainer.style.display = 'none';
      elSettingsHost.style.display = 'flex';
      renderSettingsView();
      return;
    }
    elMainArea.classList.remove('settings-mode');
    elSettingsHost.style.display = 'none';
    elDefaultContainer.style.display = '';
    while (elViewRoot.firstChild) elViewRoot.removeChild(elViewRoot.firstChild);
    if (state.activeView === 'extensions') {
      renderExtensionsView();
    } else {
      renderAppsView();
    }
  }

  function renderAll() {
    renderActivityBar();
    renderMainView();
  }

  function showInputDialog(opts) {
    return new Promise(function(resolve) {
      while (elDialogBox.firstChild) elDialogBox.removeChild(elDialogBox.firstChild);
      var title = document.createElement('div');
      title.className = 'dialog-title';
      title.textContent = (opts && (opts.title || opts.prompt)) || 'Input';
      var input = document.createElement('input');
      input.className = 'dialog-input';
      input.type = (opts && opts.password) ? 'password' : 'text';
      input.value = (opts && opts.value) || '';
      input.placeholder = (opts && opts.placeHolder) || '';
      var foot = document.createElement('div');
      foot.className = 'dialog-foot';
      var cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn';
      cancelBtn.textContent = tr('cancel');
      var okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'btn btn-primary';
      okBtn.textContent = tr('confirm');

      function done(val) {
        elDialogBackdrop.classList.remove('open');
        resolve(val);
      }
      cancelBtn.onclick = function() { done(undefined); };
      okBtn.onclick = function() { done(input.value); };
      input.onkeydown = function(ev) {
        if (ev.key === 'Enter') done(input.value);
        if (ev.key === 'Escape') done(undefined);
      };
      foot.appendChild(cancelBtn);
      foot.appendChild(okBtn);
      elDialogBox.appendChild(title);
      elDialogBox.appendChild(input);
      elDialogBox.appendChild(foot);
      elDialogBackdrop.classList.add('open');
      setTimeout(function() { input.focus(); }, 20);
    });
  }

  function showQuickPickDialog(items, opts) {
    return new Promise(function(resolve) {
      while (elDialogBox.firstChild) elDialogBox.removeChild(elDialogBox.firstChild);
      var title = document.createElement('div');
      title.className = 'dialog-title';
      title.textContent = (opts && (opts.title || opts.placeHolder)) || 'Select';
      var list = document.createElement('div');
      list.className = 'dialog-list';
      function done(val) {
        elDialogBackdrop.classList.remove('open');
        resolve(val);
      }
      (Array.isArray(items) ? items : []).forEach(function(item) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dialog-item';
        var label = document.createElement('span');
        label.textContent = typeof item === 'string' ? item : String(item.label || '');
        btn.appendChild(label);
        if (item && typeof item === 'object' && item.description) {
          var sub = document.createElement('span');
          sub.className = 'dialog-item-sub';
          sub.textContent = String(item.description);
          btn.appendChild(sub);
        }
        btn.onclick = function() { done(item); };
        list.appendChild(btn);
      });
      var foot = document.createElement('div');
      foot.className = 'dialog-foot';
      var cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn';
      cancelBtn.textContent = tr('cancel');
      cancelBtn.onclick = function() { done(undefined); };
      foot.appendChild(cancelBtn);
      elDialogBox.appendChild(title);
      elDialogBox.appendChild(list);
      elDialogBox.appendChild(foot);
      elDialogBackdrop.classList.add('open');
    });
  }

  async function callMainRpc(extensionId, method, args) {
    var res = await fetch('/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Obox-Web-Token': BOOT.token
      },
      body: JSON.stringify({ extensionId: extensionId, method: method, args: args || [] })
    });
    var data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error((data && data.error) || ('HTTP ' + res.status));
    }
    return data.result;
  }

  window.addEventListener('message', function(event) {
    if (!state.activeFrame || event.source !== state.activeFrame.contentWindow) return;
    var msg = event.data;
    if (!msg || typeof msg !== 'object' || msg.type !== 'obox:rpc') return;
    var requestId = msg.requestId;
    var method = String(msg.method || '');
    var args = Array.isArray(msg.args) ? msg.args : [];
    var extId = (state.activeApp && state.activeApp.extensionId) || '';

    function reply(result, err) {
      if (!state.activeFrame || !state.activeFrame.contentWindow) return;
      try {
        state.activeFrame.contentWindow.postMessage({
          type: 'obox:rpc:result',
          requestId: requestId,
          result: result,
          error: err ? (err.message || String(err)) : undefined
        }, window.location.origin);
      } catch (_) {}
    }

    if (method === 'window.showInformationMessage') {
      showToast(args[0], 'info'); reply(undefined); return;
    }
    if (method === 'window.showWarningMessage') {
      showToast(args[0], 'warn'); reply(undefined); return;
    }
    if (method === 'window.showErrorMessage') {
      showToast(args[0], 'err'); reply(undefined); return;
    }
    if (method === 'window.showInputBox') {
      showInputDialog(args[0]).then(function(v) { reply(v); }, function(e) { reply(undefined, e); });
      return;
    }
    if (method === 'window.showQuickPick') {
      showQuickPickDialog(args[0], args[1]).then(function(v) { reply(v); }, function(e) { reply(undefined, e); });
      return;
    }
    if (method === 'window.openWindow') {
      var opts = args[0] || {};
      var found = opts.appId ? state.apps.find(function(a) { return a.id === opts.appId; }) : null;
      if (found) openAppModal(found);
      reply({ id: (found && found.id) || 'web-modal', title: opts.title || (found && found.name) || 'Modal' });
      return;
    }

    callMainRpc(extId, method, args).then(
      function(result) { reply(result); },
      function(err) { reply(undefined, err); }
    );
  });

  async function loadCatalog() {
    try {
      var res = await fetch('/api/catalog', {
        headers: { 'X-Obox-Web-Token': BOOT.token },
        cache: 'no-store'
      });
      var data = await res.json();
      if (!res.ok || !data.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
      state.apps = Array.isArray(data.apps) ? data.apps : [];
      state.activityBar = Array.isArray(data.activityBar) ? data.activityBar : [];
      state.extensions = Array.isArray(data.extensions) ? data.extensions : [];
      applySyncedPayload(data);
      renderAll();
    } catch (err) {
      showToast(tr('loadFailed') + (err && err.message ? err.message : String(err)), 'err');
    }
  }

  // Real-time bidirectional sync via Server-Sent Events (desktop -> web)
  var sseSource = null;
  function connectSse() {
    if (typeof EventSource !== 'function' || !BOOT.token) return;
    try {
      if (sseSource) sseSource.close();
      sseSource = new EventSource('/api/events?token=' + encodeURIComponent(BOOT.token));
      sseSource.addEventListener('state', function(ev) {
        try {
          var prevLocale = state.locale;
          var data = JSON.parse(ev.data);
          applySyncedPayload(data);
          // Avoid disrupting active text input focus unless locale/theme changed or not typing
          var activeEl = document.activeElement;
          var isTyping = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
          if (!isTyping || prevLocale !== state.locale) {
            renderAll();
            if (prevLocale !== state.locale) {
              void loadCatalog();
            }
          }
        } catch (_) {}
      });
    } catch (_) {}
  }

  document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
  document.getElementById('modalMaxBtn').addEventListener('click', function() {
    elModalWindow.classList.toggle('maximized');
  });
  document.getElementById('modalReloadBtn').addEventListener('click', function() {
    if (state.activeApp) openAppModal(state.activeApp);
  });
  elModalBackdrop.addEventListener('click', function(ev) {
    if (ev.target === elModalBackdrop) closeModal();
  });
  window.addEventListener('keydown', function(ev) {
    if (ev.key === 'Escape' && elModalBackdrop.classList.contains('open')) closeModal();
  });
  elSearch.addEventListener('input', renderMainView);
  elRefresh.addEventListener('click', loadCatalog);

  applyTheme(state.theme, state.fontSize);
  renderAll();
  loadCatalog();
  connectSse();
})();
</script>
</body>
</html>`;
}
