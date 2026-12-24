/**
 * obox — Lightweight Web Portal Shell (Zero-Framework Vanilla HTML/CSS/JS)
 *
 * Served directly by the Electron main-process HTTP server (`src/main/system/webServer.ts`).
 * - Lists all enabled micro-frontend apps discovered on disk.
 * - Opens every micro-frontend app inside a centered, resizable-feel Modal Dialog (`<iframe>`).
 * - Bridges `window.obox.*` `postMessage` calls from the modal iframe to `POST /api/rpc`
 *   in the Electron main process (so all business logic executes in the background process).
 * - Uses strict DOM textContent rendering (no unsafe innerHTML for dynamic data) and
 *   includes the per-session CSRF token in `X-Obox-Web-Token`.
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
button,input{font:inherit;color:inherit}
.topbar{height:48px;flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 20px;background:var(--wb-titlebar);border-bottom:1px solid var(--wb-border)}
.brand{display:flex;align-items:center;gap:10px;min-width:0}
.brand-mark{width:24px;height:24px;border-radius:6px;background:var(--wb-accent-soft);border:1px solid var(--wb-border-strong);color:var(--wb-accent);display:grid;place-items:center;flex-shrink:0}
.brand-name{font-size:14px;font-weight:600;letter-spacing:-0.01em}
.brand-sub{font-size:12px;color:var(--wb-text-muted);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.topbar-right{display:flex;align-items:center;gap:8px;min-width:0}
.search-wrap{position:relative;width:260px;max-width:42vw}
.search-input{width:100%;height:30px;padding:0 10px 0 30px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-input-bg);color:var(--wb-text);font-size:12px;outline:none}
.search-input:focus{border-color:var(--wb-accent)}
.search-ico{position:absolute;left:9px;top:50%;transform:translateY(-50%);color:var(--wb-text-muted);pointer-events:none}
.btn{height:30px;padding:0 10px;border-radius:6px;border:1px solid var(--wb-border-strong);background:var(--wb-surface);color:var(--wb-text-secondary);font-size:12px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;transition:background .12s,color .12s,border-color .12s;white-space:nowrap}
.btn:hover{background:var(--wb-surface-hover);color:var(--wb-text)}
.btn-primary{background:var(--wb-accent);border-color:var(--wb-accent);color:var(--wb-accent-fg)}
.btn-primary:hover{background:var(--wb-accent-hover);color:var(--wb-accent-fg)}
.main{flex:1;min-height:0;overflow:auto;padding:24px}
.container{max-width:1160px;margin:0 auto;display:flex;flex-direction:column;gap:18px}
.section-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;border-bottom:1px solid var(--wb-border);padding-bottom:10px}
.section-title{font-size:16px;font-weight:600;letter-spacing:-0.01em}
.section-meta{font-size:12px;color:var(--wb-text-muted);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(268px,1fr));gap:12px}
.card{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border-radius:8px;border:1px solid var(--wb-border);background:var(--wb-surface);cursor:pointer;text-align:left;transition:border-color .12s,background .12s}
.card:hover{border-color:var(--wb-accent);background:var(--wb-surface-hover)}
.card-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
.card-title{font-size:14px;font-weight:600;color:var(--wb-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.card-tag{font-size:11px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--wb-text-muted);flex-shrink:0}
.card-desc{font-size:12px;line-height:1.5;color:var(--wb-text-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:36px}
.card-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:8px;border-top:1px solid var(--wb-border);font-size:11px;color:var(--wb-text-muted)}
.card-open{color:var(--wb-accent);font-weight:500}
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
    <div class="search-wrap">
      <svg class="search-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
      <input id="searchInput" class="search-input" type="search" autocomplete="off" />
    </div>
    <button id="refreshBtn" class="btn" type="button"></button>
  </div>
</header>

<main class="main">
  <div class="container">
    <div class="section-head">
      <h1 class="section-title" id="sectionTitle"></h1>
      <span class="section-meta" id="appCount">0</span>
    </div>
    <div id="appGrid" class="grid"></div>
    <div id="emptyState" class="empty" style="display:none"></div>
  </div>
</main>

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
      title: '微前端应用',
      search: '搜索微前端应用...',
      refresh: '刷新',
      openModal: '模态框打开',
      empty: '暂无可用的微前端应用。请在 obox 桌面端安装并启用带微前端界面的扩展后点击刷新。',
      noMatch: '没有匹配的微前端应用',
      count: '{n} 个应用 · 后台主进程运行',
      cancel: '取消',
      confirm: '确定',
      loadFailed: '加载应用列表失败：'
    },
    'en-US': {
      title: 'Micro-Frontend Apps',
      search: 'Filter micro-apps...',
      refresh: 'Refresh',
      openModal: 'Open Modal',
      empty: 'No enabled micro-frontend apps found. Install and enable a micro-app extension in obox, then refresh.',
      noMatch: 'No matching micro-frontend apps',
      count: '{n} apps · Electron background process',
      cancel: 'Cancel',
      confirm: 'OK',
      loadFailed: 'Failed to load app catalog: '
    },
    'ja-JP': {
      title: 'マイクロフロントエンドアプリ',
      search: 'アプリを検索...',
      refresh: '更新',
      openModal: 'モーダルで開く',
      empty: '有効なマイクロフロントエンドアプリがありません。obox で拡張機能を有効にして更新してください。',
      noMatch: '一致するアプリがありません',
      count: '{n} 件のアプリ · バックグラウンド実行',
      cancel: 'キャンセル',
      confirm: 'OK',
      loadFailed: 'アプリ一覧の読み込みに失敗しました: '
    }
  };

  var state = {
    apps: [],
    theme: { themeId: BOOT.themeId, themeType: BOOT.themeType, glass: BOOT.glass, tokens: BOOT.tokens },
    locale: BOOT.locale || 'zh-CN',
    activeApp: null,
    activeFrame: null
  };

  function tr(key) {
    var dict = TEXT[state.locale] || TEXT['en-US'];
    return dict[key] || TEXT['en-US'][key] || key;
  }

  var elAddr = document.getElementById('serverAddr');
  var elSearch = document.getElementById('searchInput');
  var elRefresh = document.getElementById('refreshBtn');
  var elTitle = document.getElementById('sectionTitle');
  var elCount = document.getElementById('appCount');
  var elGrid = document.getElementById('appGrid');
  var elEmpty = document.getElementById('emptyState');
  var elModalBackdrop = document.getElementById('modalBackdrop');
  var elModalWindow = document.getElementById('modalWindow');
  var elModalTitle = document.getElementById('modalTitle');
  var elModalExtId = document.getElementById('modalExtId');
  var elModalBody = document.getElementById('modalBody');
  var elToasts = document.getElementById('toasts');
  var elDialogBackdrop = document.getElementById('dialogBackdrop');
  var elDialogBox = document.getElementById('dialogBox');

  elAddr.textContent = BOOT.serverAddress || '';

  function syncUiText() {
    elTitle.textContent = tr('title');
    elSearch.placeholder = tr('search');
    elRefresh.textContent = tr('refresh');
  }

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
      surfaceHover: '--wb-surface-hover', titlebar: '--wb-titlebar', border: '--wb-border',
      borderStrong: '--wb-border-strong', text: '--wb-text', textSecondary: '--wb-text-secondary',
      textMuted: '--wb-text-muted', accent: '--wb-accent', accentHover: '--wb-accent-hover',
      accentFg: '--wb-accent-fg', accentSoft: '--wb-accent-soft', inputBg: '--wb-input-bg'
    };
    Object.keys(map).forEach(function(k) {
      if (typeof t.tokens[k] === 'string') root.style.setProperty(map[k], t.tokens[k]);
    });
    if (t.themeType === 'light' || t.themeType === 'dark') {
      root.setAttribute('data-theme', t.themeType);
      root.style.colorScheme = t.themeType;
    }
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
  }

  function renderApps() {
    var q = (elSearch.value || '').trim().toLowerCase();
    var filtered = state.apps.filter(function(a) {
      if (!q) return true;
      return (a.name || '').toLowerCase().indexOf(q) !== -1 ||
        (a.shortDescription || '').toLowerCase().indexOf(q) !== -1 ||
        (a.extensionId || '').toLowerCase().indexOf(q) !== -1 ||
        (a.id || '').toLowerCase().indexOf(q) !== -1;
    });
    elCount.textContent = tr('count').replace('{n}', String(filtered.length));
    while (elGrid.firstChild) elGrid.removeChild(elGrid.firstChild);

    if (filtered.length === 0) {
      elEmpty.style.display = 'block';
      elEmpty.textContent = state.apps.length === 0 ? tr('empty') : tr('noMatch');
      return;
    }
    elEmpty.style.display = 'none';

    filtered.forEach(function(app) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      card.addEventListener('click', function() { openAppModal(app); });

      var top = document.createElement('div');
      top.className = 'card-top';
      var title = document.createElement('span');
      title.className = 'card-title';
      title.textContent = app.name || app.id;
      var tag = document.createElement('span');
      tag.className = 'card-tag';
      tag.textContent = app.category || 'app';
      top.appendChild(title);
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
      elGrid.appendChild(card);
    });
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
      if (data.locale) state.locale = data.locale;
      if (data.theme) applyTheme(data.theme);
      syncUiText();
      renderApps();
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
  elSearch.addEventListener('input', renderApps);
  elRefresh.addEventListener('click', loadCatalog);

  syncUiText();
  loadCatalog();
})();
</script>
</body>
</html>`;
}
