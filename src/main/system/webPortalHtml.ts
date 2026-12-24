/**
 * obox — Lightweight Web Portal Shell (Zero-Framework Vanilla HTML/CSS/JS)
 *
 * Served directly by the Electron main-process HTTP server (`src/main/system/webServer.ts`).
 * - Renders the desktop-style left Activity Bar sidebar (from `contributes.activityBar`)
 *   with Views (`apps`, `extensions`, `settings`) and direct micro-app modal shortcuts.
 * - Lists all enabled micro-frontend apps discovered on disk.
 * - Opens every micro-frontend app inside a centered, resizable-feel Modal Dialog (`<iframe>`).
 * - Bridges `window.obox.*` `postMessage` calls from the modal iframe to `POST /api/rpc`
 *   in the Electron main process (so all business logic executes in the background process).
 * - Uses strict DOM textContent / createElementNS rendering (no unsafe innerHTML for dynamic data)
 *   and includes the per-session CSRF token in `X-Obox-Web-Token`.
 */

export interface WebPortalRenderOptions {
  csrfToken: string;
  locale: string;
  themeType: 'dark' | 'light';
  themeId: string;
  glass: boolean;
  tokens: Record<string, string>;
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

export function renderWebPortalHtml(opts: WebPortalRenderOptions): string {
  const mergedTokens = { ...DEFAULT_DARK_TOKENS, ...(opts.tokens || {}) };
  const tokenCss = [
    `--wb-bg:${escapeCssValue(mergedTokens.bg)}`,
    `--wb-surface:${escapeCssValue(mergedTokens.surface)}`,
    `--wb-surface-elevated:${escapeCssValue(mergedTokens.surfaceElevated)}`,
    `--wb-surface-hover:${escapeCssValue(mergedTokens.surfaceHover)}`,
    `--wb-titlebar:${escapeCssValue(mergedTokens.titlebar)}`,
    `--wb-activitybar:${escapeCssValue(mergedTokens.activitybar)}`,
    `--wb-sidebar:${escapeCssValue(mergedTokens.sidebar)}`,
    `--wb-statusbar:${escapeCssValue(mergedTokens.statusbar)}`,
    `--wb-statusbar-text:${escapeCssValue(mergedTokens.statusbarText)}`,
    `--wb-border:${escapeCssValue(mergedTokens.border)}`,
    `--wb-border-strong:${escapeCssValue(mergedTokens.borderStrong)}`,
    `--wb-text:${escapeCssValue(mergedTokens.text)}`,
    `--wb-text-secondary:${escapeCssValue(mergedTokens.textSecondary)}`,
    `--wb-text-muted:${escapeCssValue(mergedTokens.textMuted)}`,
    `--wb-accent:${escapeCssValue(mergedTokens.accent)}`,
    `--wb-accent-hover:${escapeCssValue(mergedTokens.accentHover)}`,
    `--wb-accent-fg:${escapeCssValue(mergedTokens.accentFg)}`,
    `--wb-accent-soft:${escapeCssValue(mergedTokens.accentSoft)}`,
    `--wb-input-bg:${escapeCssValue(mergedTokens.inputBg)}`,
  ].join(';');

  const bootstrap = escapeJsonForScript({
    token: opts.csrfToken,
    locale: opts.locale || 'zh-CN',
    themeType: opts.themeType === 'light' ? 'light' : 'dark',
    themeId: opts.themeId || 'obsidian-slate',
    glass: Boolean(opts.glass),
    tokens: mergedTokens,
    serverAddress: opts.serverAddress,
  });

  const colorScheme = opts.themeType === 'light' ? 'light' : 'dark';

  return `<!doctype html>
<html lang="${opts.locale === 'en-US' ? 'en' : opts.locale === 'ja-JP' ? 'ja' : 'zh-CN'}" data-theme="${colorScheme}" style="color-scheme:${colorScheme};${tokenCss}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>obox Web</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%;background:var(--wb-bg);color:var(--wb-text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:14px;-webkit-font-smoothing:antialiased}
body{display:flex;flex-direction:column;overflow:hidden}
button,input,select{font:inherit;color:inherit}
.topbar{height:44px;flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 16px;background:var(--wb-titlebar);border-bottom:1px solid var(--wb-border);z-index:30}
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
.btn-primary{background:var(--wb-accent);border-color:var(--wb-accent);color:var(--wb-accent-fg)}
.btn-primary:hover{background:var(--wb-accent-hover);color:var(--wb-accent-fg)}
.shell{flex:1;min-height:0;display:flex;overflow:hidden}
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
.container{max-width:1160px;margin:0 auto;display:flex;flex-direction:column;gap:18px}
.section-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;border-bottom:1px solid var(--wb-border);padding-bottom:10px}
.section-title{font-size:16px;font-weight:600;letter-spacing:-0.01em}
.section-meta{font-size:12px;color:var(--wb-text-muted);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(268px,1fr));gap:12px}
.card{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border-radius:8px;border:1px solid var(--wb-border);background:var(--wb-surface);cursor:pointer;text-align:left;transition:border-color .12s,background .12s}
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
.settings-panel{display:flex;flex-direction:column;gap:12px;max-width:680px}
.setting-card{border:1px solid var(--wb-border);border-radius:8px;background:var(--wb-surface);padding:14px 16px;display:flex;flex-direction:column;gap:12px}
.setting-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:10px;border-bottom:1px solid var(--wb-border)}
.setting-row:last-child{padding-bottom:0;border-bottom:0}
.setting-label{display:flex;flex-direction:column;gap:2px}
.setting-title{font-size:13px;font-weight:600;color:var(--wb-text)}
.setting-sub{font-size:12px;color:var(--wb-text-secondary)}
.setting-val{font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--wb-text-secondary)}
.setting-select{height:30px;padding:0 10px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-input-bg);color:var(--wb-text);font-size:12px;outline:none}
.setting-select:focus{border-color:var(--wb-accent)}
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
.dialog-input{width:100%;height:34px;padding:0 10px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-input-bg);color:var(--wb-text);outline:none;font-size:13px}
.dialog-input:focus{border-color:var(--wb-accent)}
.dialog-list{max-height:240px;overflow:auto;display:flex;flex-direction:column;gap:4px}
.dialog-item{padding:8px 10px;border-radius:6px;border:1px solid transparent;background:transparent;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:2px}
.dialog-item:hover{background:var(--wb-surface-hover);border-color:var(--wb-border)}
.dialog-item-sub{font-size:11px;color:var(--wb-text-muted)}
.dialog-foot{display:flex;justify-content:flex-end;gap:8px}
@media (max-width:640px){.main{padding:14px}.modal-backdrop{padding:8px}.modal{width:100%;height:92vh}.brand-sub{display:none}}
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

  <main class="main">
    <div class="container">
      <div class="section-head">
        <h1 class="section-title" id="sectionTitle"></h1>
        <span class="section-meta" id="sectionMeta">0</span>
      </div>
      <div id="viewRoot"></div>
    </div>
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
  var TEXT = {
    'zh-CN': {
      navApps: '应用',
      navExtensions: '扩展',
      navSettings: '设置',
      titleApps: '微前端应用',
      titleExtensions: '已安装扩展',
      titleSettings: 'Web 服务与设置',
      searchApps: '搜索微前端应用...',
      searchExtensions: '搜索已安装扩展...',
      refresh: '刷新',
      openModal: '模态框打开',
      emptyApps: '暂无可用的微前端应用。请在 obox 桌面端安装并启用带微前端界面的扩展后点击刷新。',
      emptyExt: '未发现已安装的扩展。',
      noMatch: '没有匹配的结果',
      countApps: '{n} 个应用 · 后台主进程运行',
      countExt: '{n} 个扩展',
      statusEnabled: '已启用',
      statusDisabled: '已禁用',
      sysTag: '系统',
      userTag: '用户',
      settingAddrTitle: 'Web 服务地址',
      settingAddrSub: '所有微前端业务逻辑均运行在 Electron 后台主进程中',
      settingThemeTitle: '当前桌面主题',
      settingThemeSub: '自动与 obox 桌面端主题 Token 同步',
      settingLocaleTitle: '网页界面语言',
      settingLocaleSub: '切换当前 Web 门户显示语言',
      settingArchTitle: '运行模式',
      settingArchSub: '零框架低内存 HTTP 宿主 · 微前端以模态框隔离显示',
      settingArchVal: 'Electron Main Process + Modal Sandbox',
      cancel: '取消',
      confirm: '确定',
      loadFailed: '加载数据失败：'
    },
    'en-US': {
      navApps: 'Apps',
      navExtensions: 'Extensions',
      navSettings: 'Settings',
      titleApps: 'Micro-Frontend Apps',
      titleExtensions: 'Installed Extensions',
      titleSettings: 'Web Service & Settings',
      searchApps: 'Filter micro-apps...',
      searchExtensions: 'Filter extensions...',
      refresh: 'Refresh',
      openModal: 'Open Modal',
      emptyApps: 'No enabled micro-frontend apps found. Install and enable a micro-app extension in obox, then refresh.',
      emptyExt: 'No extensions discovered.',
      noMatch: 'No matching results',
      countApps: '{n} apps · Electron background process',
      countExt: '{n} extensions',
      statusEnabled: 'Enabled',
      statusDisabled: 'Disabled',
      sysTag: 'system',
      userTag: 'user',
      settingAddrTitle: 'Web Service Endpoint',
      settingAddrSub: 'All micro-frontend business logic executes inside the Electron background process',
      settingThemeTitle: 'Active Workbench Theme',
      settingThemeSub: 'Synchronized with desktop obox theme tokens',
      settingLocaleTitle: 'Portal Language',
      settingLocaleSub: 'Switch display language for this Web portal session',
      settingArchTitle: 'Runtime Architecture',
      settingArchSub: 'Zero-framework low-memory HTTP host · Micro-apps displayed in modal dialogs',
      settingArchVal: 'Electron Main Process + Modal Sandbox',
      cancel: 'Cancel',
      confirm: 'OK',
      loadFailed: 'Failed to load catalog: '
    },
    'ja-JP': {
      navApps: 'アプリ',
      navExtensions: '拡張機能',
      navSettings: '設定',
      titleApps: 'マイクロフロントエンドアプリ',
      titleExtensions: 'インストール済み拡張機能',
      titleSettings: 'Web サービスと設定',
      searchApps: 'アプリを検索...',
      searchExtensions: '拡張機能を検索...',
      refresh: '更新',
      openModal: 'モーダルで開く',
      emptyApps: '有効なマイクロフロントエンドアプリがありません。obox で拡張機能を有効にして更新してください。',
      emptyExt: '拡張機能が見つかりません。',
      noMatch: '一致する結果がありません',
      countApps: '{n} 件のアプリ · バックグラウンド実行',
      countExt: '{n} 件の拡張機能',
      statusEnabled: '有効',
      statusDisabled: '無効',
      sysTag: 'システム',
      userTag: 'ユーザー',
      settingAddrTitle: 'Web サービスアドレス',
      settingAddrSub: 'すべての業務処理は Electron バックグラウンドプロセスで実行されます',
      settingThemeTitle: 'デスクトップテーマ',
      settingThemeSub: 'obox デスクトップのテーマトークンと同期',
      settingLocaleTitle: 'ポータル言語',
      settingLocaleSub: 'Web ポータルの表示言語を切り替え',
      settingArchTitle: '実行モード',
      settingArchSub: '超低メモリ HTTP ホスト · モーダルダイアログ表示',
      settingArchVal: 'Electron Main Process + Modal Sandbox',
      cancel: 'キャンセル',
      confirm: 'OK',
      loadFailed: 'カタログの読み込みに失敗しました: '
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
    activeView: 'apps',
    theme: { themeId: BOOT.themeId, themeType: BOOT.themeType, glass: BOOT.glass, tokens: BOOT.tokens },
    locale: BOOT.locale || 'zh-CN',
    serverAddress: BOOT.serverAddress || '',
    activeApp: null,
    activeFrame: null
  };

  function tr(key) {
    var dict = TEXT[state.locale] || TEXT['en-US'];
    return dict[key] || TEXT['en-US'][key] || key;
  }

  var elAddr = document.getElementById('serverAddr');
  var elSearchWrap = document.getElementById('searchWrap');
  var elSearch = document.getElementById('searchInput');
  var elRefresh = document.getElementById('refreshBtn');
  var elActTop = document.getElementById('actTop');
  var elActBottom = document.getElementById('actBottom');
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
    setTimeout(function() { if (div.parentNode) div.parentNode.removeChild(div); }, 3800);
  }

  function applyTheme(t) {
    if (!t || !t.tokens) return;
    state.theme = t;
    var root = document.documentElement;
    var map = {
      bg: '--wb-bg', surface: '--wb-surface', surfaceElevated: '--wb-surface-elevated',
      surfaceHover: '--wb-surface-hover', titlebar: '--wb-titlebar', activitybar: '--wb-activitybar',
      sidebar: '--wb-sidebar', statusbar: '--wb-statusbar', statusbarText: '--wb-statusbar-text',
      border: '--wb-border', borderStrong: '--wb-border-strong', text: '--wb-text',
      textSecondary: '--wb-text-secondary', textMuted: '--wb-text-muted', accent: '--wb-accent',
      accentHover: '--wb-accent-hover', accentFg: '--wb-accent-fg', accentSoft: '--wb-accent-soft',
      inputBg: '--wb-input-bg'
    };
    Object.keys(map).forEach(function(k) {
      if (typeof t.tokens[k] === 'string') root.style.setProperty(map[k], t.tokens[k]);
    });
    if (t.themeType === 'light' || t.themeType === 'dark') {
      root.setAttribute('data-theme', t.themeType);
      root.style.colorScheme = t.themeType;
    }
  }

  function getResolvedActivityBar() {
    var list = Array.isArray(state.activityBar) && state.activityBar.length > 0
      ? state.activityBar.slice()
      : [];
    var hasView = function(target) {
      return list.some(function(i) { return i.actionType === 'view' && i.targetId === target; });
    };
    if (!hasView('apps')) {
      list.unshift({ id: 'apps.obox.nav', title: tr('navApps'), icon: 'LayoutGrid', order: 1, position: 'top', actionType: 'view', targetId: 'apps', extensionId: 'apps.obox' });
    }
    if (!hasView('extensions')) {
      list.push({ id: 'extensions.obox.nav', title: tr('navExtensions'), icon: 'Blocks', order: 2, position: 'top', actionType: 'view', targetId: 'extensions', extensionId: 'extensions.obox' });
    }
    if (!hasView('settings')) {
      list.push({ id: 'settings.obox.nav', title: tr('navSettings'), icon: 'Settings', order: 99, position: 'bottom', actionType: 'view', targetId: 'settings', extensionId: 'settings.obox' });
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
        tokens: state.theme.tokens,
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
    if (app.appUrl) {
      iframe.src = app.appUrl;
    } else if (app.remoteUrl) {
      iframe.src = app.remoteUrl;
    } else if (app.inlineHtml) {
      iframe.srcdoc = app.inlineHtml;
    }
    elModalBody.appendChild(iframe);
    state.activeFrame = iframe;
    elModalBackdrop.classList.add('open');
    renderActivityBar();
  }

  function renderAppsView() {
    elSearchWrap.style.display = '';
    elSearch.placeholder = tr('searchApps');
    elTitle.textContent = tr('titleApps');

    var q = (elSearch.value || '').trim().toLowerCase();
    var filtered = state.apps.filter(function(a) {
      if (!q) return true;
      return (a.name || '').toLowerCase().indexOf(q) !== -1 ||
        (a.shortDescription || '').toLowerCase().indexOf(q) !== -1 ||
        (a.extensionId || '').toLowerCase().indexOf(q) !== -1 ||
        (a.id || '').toLowerCase().indexOf(q) !== -1;
    });
    elMeta.textContent = tr('countApps').replace('{n}', String(filtered.length));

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
    elTitle.textContent = tr('titleExtensions');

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

  function renderSettingsView() {
    elSearchWrap.style.display = 'none';
    elTitle.textContent = tr('titleSettings');
    elMeta.textContent = state.serverAddress || '';

    var panel = document.createElement('div');
    panel.className = 'settings-panel';
    var card = document.createElement('div');
    card.className = 'setting-card';

    function makeRow(titleText, subText, rightEl) {
      var row = document.createElement('div');
      row.className = 'setting-row';
      var lbl = document.createElement('div');
      lbl.className = 'setting-label';
      var t = document.createElement('span');
      t.className = 'setting-title';
      t.textContent = titleText;
      var s = document.createElement('span');
      s.className = 'setting-sub';
      s.textContent = subText;
      lbl.appendChild(t);
      lbl.appendChild(s);
      row.appendChild(lbl);
      row.appendChild(rightEl);
      return row;
    }

    var addrVal = document.createElement('span');
    addrVal.className = 'setting-val';
    addrVal.textContent = state.serverAddress || window.location.origin;
    card.appendChild(makeRow(tr('settingAddrTitle'), tr('settingAddrSub'), addrVal));

    var themeVal = document.createElement('span');
    themeVal.className = 'setting-val';
    themeVal.textContent = (state.theme.themeId || 'obsidian-slate') + ' (' + (state.theme.themeType || 'dark') + ')';
    card.appendChild(makeRow(tr('settingThemeTitle'), tr('settingThemeSub'), themeVal));

    var localeSel = document.createElement('select');
    localeSel.className = 'setting-select';
    [['zh-CN', '简体中文'], ['en-US', 'English'], ['ja-JP', '日本語']].forEach(function(opt) {
      var o = document.createElement('option');
      o.value = opt[0];
      o.textContent = opt[1];
      if (state.locale === opt[0]) o.selected = true;
      localeSel.appendChild(o);
    });
    localeSel.addEventListener('change', function() {
      state.locale = localeSel.value;
      renderAll();
      if (state.activeFrame && state.activeApp) {
        postHostContextToFrame(state.activeFrame, state.activeApp);
      }
    });
    card.appendChild(makeRow(tr('settingLocaleTitle'), tr('settingLocaleSub'), localeSel));

    var archVal = document.createElement('span');
    archVal.className = 'setting-val';
    archVal.textContent = tr('settingArchVal');
    card.appendChild(makeRow(tr('settingArchTitle'), tr('settingArchSub'), archVal));

    panel.appendChild(card);
    elViewRoot.appendChild(panel);
  }

  function renderMainView() {
    while (elViewRoot.firstChild) elViewRoot.removeChild(elViewRoot.firstChild);
    elRefresh.textContent = tr('refresh');
    if (state.activeView === 'extensions') {
      renderExtensionsView();
    } else if (state.activeView === 'settings') {
      renderSettingsView();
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
      showToast(args[0], 'info');
      reply(undefined);
      return;
    }
    if (method === 'window.showWarningMessage') {
      showToast(args[0], 'warn');
      reply(undefined);
      return;
    }
    if (method === 'window.showErrorMessage') {
      showToast(args[0], 'err');
      reply(undefined);
      return;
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
      if (data.serverAddress) {
        state.serverAddress = data.serverAddress;
        elAddr.textContent = state.serverAddress;
      }
      if (data.locale) state.locale = data.locale;
      if (data.theme) applyTheme(data.theme);
      renderAll();
    } catch (err) {
      showToast(tr('loadFailed') + (err && err.message ? err.message : String(err)), 'err');
    }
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

  renderAll();
  loadCatalog();
})();
</script>
</body>
</html>`;
}
