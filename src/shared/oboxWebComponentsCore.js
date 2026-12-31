/**
 * obox Ant Design-Inspired Built-in Standard HTML Web Components (`<obox-*>`)
 *
 * Single source of truth used in TWO places:
 *  1. Executed directly in the main Electron/Web renderer (`src/renderer/src/main.tsx`)
 *     so all system extensions (`apps`, `extensions`, `settings`, `web`) use `<obox-*>`.
 *  2. Serialized via `.toString()` into `injectOboxShim()` (`src/shared/sandboxShim.ts`)
 *     so every sandboxed HTML & Vite micro-frontend automatically gets all `<obox-*>` tags.
 *
 * IMPORTANT INVARIANTS for `.toString()` self-containment:
 *  - Zero external imports or outer-scope variable references inside `installOboxWebComponents`.
 *  - Never use ES6 class field initializers (always assign properties inside `constructor()`).
 *  - Never embed literal closing script tag sequences inside strings.
 *  - Always use safe DOM APIs (`textContent` / `createElement`) instead of `innerHTML` with user values.
 */

export function installOboxWebComponents() {
  if (typeof window === 'undefined' || typeof customElements === 'undefined') return;
  if (window.__oboxWebComponentsLoaded) return;
  window.__oboxWebComponentsLoaded = true;

  var ALL_TAGS = [
    'obox-button',
    'obox-typography',
    'obox-divider',
    'obox-space',
    'obox-flex',
    'obox-row',
    'obox-col',
    'obox-tabs',
    'obox-tab',
    'obox-breadcrumb',
    'obox-breadcrumb-item',
    'obox-dropdown',
    'obox-menu',
    'obox-menu-item',
    'obox-pagination',
    'obox-steps',
    'obox-step',
    'obox-input',
    'obox-textarea',
    'obox-input-number',
    'obox-select',
    'obox-checkbox',
    'obox-radio-group',
    'obox-radio',
    'obox-switch',
    'obox-slider',
    'obox-rate',
    'obox-segmented',
    'obox-form-item',
    'obox-card',
    'obox-badge',
    'obox-tag',
    'obox-avatar',
    'obox-collapse',
    'obox-collapse-panel',
    'obox-descriptions',
    'obox-descriptions-item',
    'obox-empty',
    'obox-list',
    'obox-list-item',
    'obox-popover',
    'obox-statistic',
    'obox-table',
    'obox-timeline',
    'obox-timeline-item',
    'obox-tooltip',
    'obox-alert',
    'obox-drawer',
    'obox-modal',
    'obox-popconfirm',
    'obox-progress',
    'obox-result',
    'obox-skeleton',
    'obox-spin',
  ];

  var SHARED_RESET = [
    ':host { box-sizing: border-box; font-family: var(--wb-font-family, "HarmonyOS Sans", system-ui, -apple-system, BlinkMacSystemFont, sans-serif); }',
    '*, *::before, *::after { box-sizing: border-box; outline: none !important; }',
    '*:focus, *:focus-visible { outline: none !important; }',
  ].join('\n');

  function define(tag, ctor) {
    if (!customElements.get(tag)) {
      customElements.define(tag, ctor);
    }
  }

  function addStyle(shadow, css) {
    var st = document.createElement('style');
    st.textContent = SHARED_RESET + '\n' + css;
    shadow.appendChild(st);
    return st;
  }

  function emit(el, name, detail) {
    var opts = { detail: detail || {}, bubbles: true, composed: true };
    el.dispatchEvent(new CustomEvent(name, opts));
    if (name.indexOf('obox-') !== 0) {
      el.dispatchEvent(new CustomEvent('obox-' + name, opts));
    }
  }

  function makeSvg(viewBox, pathDs, cls, strokeWidth) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', viewBox || '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', String(strokeWidth || 2));
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    if (cls) svg.setAttribute('class', cls);
    for (var i = 0; i < pathDs.length; i++) {
      var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', pathDs[i]);
      svg.appendChild(p);
    }
    return svg;
  }

  function boolAttr(el, name) {
    if (!el.hasAttribute(name)) return false;
    var v = el.getAttribute(name);
    return v !== 'false';
  }

  function setBoolAttr(el, name, val) {
    if (val) el.setAttribute(name, '');
    else el.removeAttribute(name);
  }

  function clampNum(val, min, max) {
    if (typeof min === 'number' && !isNaN(min) && val < min) return min;
    if (typeof max === 'number' && !isNaN(max) && val > max) return max;
    return val;
  }

  /* ======================================================================== */
  /*  CATEGORY 1: GENERAL (Button, Typography, Divider)                       */
  /* ======================================================================== */

  class OboxButtonElement extends HTMLElement {
    static get observedAttributes() {
      return ['variant', 'size', 'shape', 'disabled', 'loading', 'type', 'block'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; vertical-align: middle; }',
          ':host([block]) { display: flex; width: 100%; }',
          'button {',
          '  appearance: none; margin: 0; border: 1px solid transparent; border-radius: 6px;',
          '  display: inline-flex; align-items: center; justify-content: center; gap: 6px;',
          '  width: 100%; font-family: inherit; font-weight: 500; line-height: 1.25;',
          '  white-space: nowrap; user-select: none; cursor: pointer;',
          '  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, opacity 140ms ease;',
          '}',
          'button:disabled { opacity: 0.45; cursor: not-allowed; }',
          'button.size-xs { padding: 3px 8px; font-size: 11px; }',
          'button.size-sm { padding: 5px 11px; font-size: 12px; }',
          'button.size-md { padding: 7px 14px; font-size: 13px; }',
          'button.size-lg { padding: 9px 18px; font-size: 14px; }',
          'button.shape-round { border-radius: 999px; }',
          'button.shape-circle { border-radius: 999px; padding: 0; width: 28px; height: 28px; }',
          'button.shape-circle.size-xs { width: 22px; height: 22px; }',
          'button.shape-circle.size-md { width: 32px; height: 32px; }',
          'button.shape-circle.size-lg { width: 38px; height: 38px; }',
          'button.variant-primary { background: var(--wb-accent, #3b82f6); color: var(--wb-accent-fg, #fff); }',
          'button.variant-primary:hover:not(:disabled) { background: var(--wb-accent-hover, #2563eb); }',
          'button.variant-secondary { background: var(--wb-surface, rgba(255,255,255,0.06)); color: var(--wb-text, #f4f4f5); border-color: var(--wb-border-strong, rgba(255,255,255,0.16)); }',
          'button.variant-secondary:hover:not(:disabled) { background: var(--wb-surface-hover, rgba(255,255,255,0.1)); border-color: var(--wb-accent, #3b82f6); }',
          'button.variant-dashed { background: transparent; color: var(--wb-text, #f4f4f5); border-style: dashed; border-color: var(--wb-border-strong, rgba(255,255,255,0.22)); }',
          'button.variant-dashed:hover:not(:disabled) { color: var(--wb-accent, #3b82f6); border-color: var(--wb-accent, #3b82f6); background: var(--wb-accent-soft, rgba(59,130,246,0.08)); }',
          'button.variant-ghost { background: transparent; color: var(--wb-text-secondary, #a1a1aa); }',
          'button.variant-ghost:hover:not(:disabled) { background: var(--wb-surface-hover, rgba(255,255,255,0.08)); color: var(--wb-text, #f4f4f5); }',
          'button.variant-link { background: transparent; color: var(--wb-accent, #3b82f6); padding-left: 4px; padding-right: 4px; }',
          'button.variant-link:hover:not(:disabled) { text-decoration: underline; }',
          'button.variant-danger { background: rgba(239,68,68,0.12); color: #f87171; border-color: rgba(239,68,68,0.35); }',
          'button.variant-danger:hover:not(:disabled) { background: rgba(239,68,68,0.2); }',
          '.spinner { width: 12px; height: 12px; border-radius: 999px; border: 1.5px solid currentColor; border-top-color: transparent; display: none; animation: obox-spin 0.7s linear infinite; flex-shrink: 0; }',
          'button.is-loading .spinner { display: inline-block; }',
          '@keyframes obox-spin { to { transform: rotate(360deg); } }',
        ].join('\n'),
      );
      this._btn = document.createElement('button');
      this._spinner = document.createElement('span');
      this._spinner.className = 'spinner';
      this._spinner.setAttribute('aria-hidden', 'true');
      this._btn.appendChild(this._spinner);
      this._btn.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._btn);
      this._onCaptureClick = (e) => {
        if (this.disabled || this.loading) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        if ((this.getAttribute('type') || 'button') === 'submit') {
          var form = this.closest('form');
          if (form && typeof form.requestSubmit === 'function') {
            form.requestSubmit();
          }
        }
      };
    }
    get disabled() {
      return boolAttr(this, 'disabled');
    }
    set disabled(v) {
      setBoolAttr(this, 'disabled', Boolean(v));
    }
    get loading() {
      return boolAttr(this, 'loading');
    }
    set loading(v) {
      setBoolAttr(this, 'loading', Boolean(v));
    }
    get block() {
      return boolAttr(this, 'block');
    }
    set block(v) {
      setBoolAttr(this, 'block', Boolean(v));
    }
    connectedCallback() {
      this.addEventListener('click', this._onCaptureClick, true);
      this._sync();
    }
    disconnectedCallback() {
      this.removeEventListener('click', this._onCaptureClick, true);
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var v = this.getAttribute('variant') || 'secondary';
      if (['primary', 'secondary', 'dashed', 'ghost', 'link', 'danger'].indexOf(v) === -1) v = 'secondary';
      var sz = this.getAttribute('size') || 'sm';
      if (['xs', 'sm', 'md', 'lg'].indexOf(sz) === -1) sz = 'sm';
      var sh = this.getAttribute('shape') || 'default';
      if (['default', 'round', 'circle'].indexOf(sh) === -1) sh = 'default';
      var loading = this.loading;
      this._btn.type = this.getAttribute('type') || 'button';
      this._btn.disabled = this.disabled || loading;
      this._btn.className = 'variant-' + v + ' size-' + sz + ' shape-' + sh + (loading ? ' is-loading' : '');
    }
  }
  define('obox-button', OboxButtonElement);

  class OboxTypographyElement extends HTMLElement {
    static get observedAttributes() {
      return ['variant', 'copyable', 'ellipsis', 'mono'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline; }',
          ':host([variant="h1"]), :host([variant="h2"]), :host([variant="h3"]), :host([variant="h4"]) { display: block; }',
          '.wrap { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; }',
          '.txt { color: var(--wb-text, #f4f4f5); }',
          '.v-h1 { font-size: 18px; font-weight: 600; line-height: 1.3; letter-spacing: -0.015em; }',
          '.v-h2 { font-size: 14px; font-weight: 600; line-height: 1.35; letter-spacing: -0.01em; }',
          '.v-h3 { font-size: 13px; font-weight: 600; line-height: 1.4; }',
          '.v-h4 { font-size: 12px; font-weight: 600; line-height: 1.4; }',
          '.v-text { font-size: 13px; line-height: 1.6; }',
          '.v-secondary { font-size: 12px; line-height: 1.5; color: var(--wb-text-secondary, #a1a1aa); }',
          '.v-muted { font-size: 11px; line-height: 1.4; color: var(--wb-text-muted, #71717a); }',
          '.v-code { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 11.5px; padding: 1px 5px; border-radius: 4px; background: var(--wb-input-bg, rgba(0,0,0,0.22)); border: 1px solid var(--wb-border, rgba(255,255,255,0.1)); }',
          '.v-kbd { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 11px; padding: 1px 6px; border-radius: 4px; background: var(--wb-surface-elevated, #222); border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.18)); box-shadow: 0 1px 0 var(--wb-border-strong, rgba(255,255,255,0.18)); }',
          '.is-mono { font-family: "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; }',
          '.is-ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
          '.copy-btn { display: none; border: none; background: transparent; color: var(--wb-text-muted, #71717a); cursor: pointer; padding: 2px; border-radius: 4px; }',
          '.copy-btn.show { display: inline-flex; align-items: center; }',
          '.copy-btn:hover { color: var(--wb-accent, #3b82f6); background: var(--wb-surface-hover, rgba(255,255,255,0.08)); }',
          '.ico { width: 12px; height: 12px; }',
        ].join('\n'),
      );
      var wrap = document.createElement('span');
      wrap.className = 'wrap';
      this._txt = document.createElement('span');
      this._txt.appendChild(document.createElement('slot'));
      this._copyBtn = document.createElement('button');
      this._copyBtn.type = 'button';
      this._copyBtn.className = 'copy-btn';
      this._copyBtn.setAttribute('aria-label', 'Copy');
      this._copyBtn.appendChild(
        makeSvg('0 0 24 24', ['M8 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z', 'M4 16V6a2 2 0 0 1 2-2h10'], 'ico', 1.8),
      );
      this._copyBtn.addEventListener('click', () => {
        var text = (this.textContent || '').trim();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).catch(function () {});
        }
        emit(this, 'copy', { text: text });
      });
      wrap.appendChild(this._txt);
      wrap.appendChild(this._copyBtn);
      this.shadowRoot.appendChild(wrap);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var v = this.getAttribute('variant') || 'text';
      if (['h1', 'h2', 'h3', 'h4', 'text', 'secondary', 'muted', 'code', 'kbd'].indexOf(v) === -1) v = 'text';
      this._txt.className =
        'txt v-' + v + (boolAttr(this, 'mono') ? ' is-mono' : '') + (boolAttr(this, 'ellipsis') ? ' is-ellipsis' : '');
      this._copyBtn.className = boolAttr(this, 'copyable') ? 'copy-btn show' : 'copy-btn';
    }
  }
  define('obox-typography', OboxTypographyElement);

  class OboxDividerElement extends HTMLElement {
    static get observedAttributes() {
      return ['label', 'orientation', 'align', 'dashed'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; width: 100%; }',
          ':host([orientation="vertical"]) { display: inline-block; width: 1px; height: 1em; min-height: 14px; vertical-align: middle; }',
          '.h { display: flex; align-items: center; gap: 10px; width: 100%; }',
          '.line { flex: 1; height: 0; border-top: 1px solid var(--wb-border, rgba(255,255,255,0.1)); }',
          '.h.dashed .line { border-top-style: dashed; }',
          '.line.short { flex: 0 0 24px; }',
          '.lbl { font-size: 11px; color: var(--wb-text-muted, #71717a); white-space: nowrap; display: none; }',
          '.lbl.show { display: inline; }',
          '.v { width: 1px; height: 100%; border-left: 1px solid var(--wb-border, rgba(255,255,255,0.1)); }',
          '.v.dashed { border-left-style: dashed; }',
        ].join('\n'),
      );
      this._h = document.createElement('div');
      this._h.className = 'h';
      this._l1 = document.createElement('span');
      this._l1.className = 'line';
      this._lbl = document.createElement('span');
      this._lbl.className = 'lbl';
      this._l2 = document.createElement('span');
      this._l2.className = 'line';
      this._h.appendChild(this._l1);
      this._h.appendChild(this._lbl);
      this._h.appendChild(this._l2);
      this._v = document.createElement('div');
      this._v.className = 'v';
      this._v.style.display = 'none';
      this.shadowRoot.appendChild(this._h);
      this.shadowRoot.appendChild(this._v);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var vertical = this.getAttribute('orientation') === 'vertical';
      var dashed = boolAttr(this, 'dashed');
      this._h.style.display = vertical ? 'none' : 'flex';
      this._v.style.display = vertical ? 'block' : 'none';
      this._h.className = dashed ? 'h dashed' : 'h';
      this._v.className = dashed ? 'v dashed' : 'v';
      var label = this.getAttribute('label') || '';
      var align = this.getAttribute('align') || 'center';
      this._lbl.textContent = label;
      this._lbl.className = label ? 'lbl show' : 'lbl';
      this._l1.className = label && align === 'left' ? 'line short' : 'line';
      this._l2.className = label && align === 'right' ? 'line short' : 'line';
      this._l2.style.display = label ? 'block' : 'none';
    }
  }
  define('obox-divider', OboxDividerElement);

  /* ======================================================================== */
  /*  CATEGORY 2: LAYOUT (Space, Flex, Row, Col)                              */
  /* ======================================================================== */

  class OboxSpaceElement extends HTMLElement {
    static get observedAttributes() {
      return ['direction', 'size', 'align', 'justify', 'wrap'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(this.shadowRoot, ':host { display: inline-flex; } :host([direction="vertical"]) { display: flex; } .box { display: flex; width: 100%; }');
      this._box = document.createElement('div');
      this._box.className = 'box';
      this._box.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._box);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var dir = this.getAttribute('direction') === 'vertical' ? 'column' : 'row';
      var sz = this.getAttribute('size') || 'sm';
      var gapMap = { xs: '4px', sm: '8px', md: '12px', lg: '16px', xl: '24px' };
      var gap = gapMap[sz] || (/^\d+$/.test(sz) ? sz + 'px' : sz);
      var alignMap = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline' };
      var justMap = { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between', around: 'space-around' };
      this._box.style.flexDirection = dir;
      this._box.style.gap = gap;
      this._box.style.alignItems = alignMap[this.getAttribute('align') || (dir === 'row' ? 'center' : 'stretch')] || 'center';
      this._box.style.justifyContent = justMap[this.getAttribute('justify') || 'start'] || 'flex-start';
      this._box.style.flexWrap = boolAttr(this, 'wrap') ? 'wrap' : 'nowrap';
    }
  }
  define('obox-space', OboxSpaceElement);

  class OboxFlexElement extends HTMLElement {
    static get observedAttributes() {
      return ['vertical', 'gap', 'align', 'justify', 'wrap'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(this.shadowRoot, ':host { display: flex; } .f { display: flex; width: 100%; height: 100%; }');
      this._f = document.createElement('div');
      this._f.className = 'f';
      this._f.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._f);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var gap = this.getAttribute('gap') || '8px';
      if (/^\d+$/.test(gap)) gap = gap + 'px';
      this._f.style.flexDirection = boolAttr(this, 'vertical') ? 'column' : 'row';
      this._f.style.gap = gap;
      this._f.style.alignItems = this.getAttribute('align') || 'stretch';
      this._f.style.justifyContent = this.getAttribute('justify') || 'flex-start';
      this._f.style.flexWrap = boolAttr(this, 'wrap') ? 'wrap' : 'nowrap';
    }
  }
  define('obox-flex', OboxFlexElement);

  class OboxRowElement extends HTMLElement {
    static get observedAttributes() {
      return ['gutter', 'align', 'justify'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(this.shadowRoot, ':host { display: block; width: 100%; } .row { display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); width: 100%; }');
      this._row = document.createElement('div');
      this._row.className = 'row';
      this._row.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._row);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var g = Number(this.getAttribute('gutter'));
      this._row.style.gap = isFinite(g) && g >= 0 ? g + 'px' : '12px';
      if (this.getAttribute('align')) this._row.style.alignItems = this.getAttribute('align');
      if (this.getAttribute('justify')) this._row.style.justifyItems = this.getAttribute('justify');
    }
  }
  define('obox-row', OboxRowElement);

  class OboxColElement extends HTMLElement {
    static get observedAttributes() {
      return ['span', 'offset'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(this.shadowRoot, ':host { display: block; min-width: 0; }');
      this.shadowRoot.appendChild(document.createElement('slot'));
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var span = Math.max(1, Math.min(24, Number(this.getAttribute('span')) || 24));
      var offset = Math.max(0, Math.min(23, Number(this.getAttribute('offset')) || 0));
      this.style.gridColumn = offset > 0 ? (offset + 1) + ' / span ' + span : 'span ' + span + ' / span ' + span;
    }
  }
  define('obox-col', OboxColElement);

  /* ======================================================================== */
  /*  CATEGORY 3: NAVIGATION (Tabs, Breadcrumb, Dropdown, Menu, Pagination,   */
  /*              Steps)                                                      */
  /* ======================================================================== */

  class OboxTabElement extends HTMLElement {
    static get observedAttributes() {
      return ['active', 'disabled', 'variant'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; }',
          ':host([data-stretch="true"]) { flex: 1; }',
          'button {',
          '  appearance: none; border: none; border-radius: 5px; padding: 5px 12px; width: 100%;',
          '  font-family: inherit; font-size: 12px; font-weight: 500; line-height: 1.3;',
          '  display: inline-flex; align-items: center; justify-content: center; gap: 6px;',
          '  background: transparent; color: var(--wb-text-secondary, #a1a1aa);',
          '  cursor: pointer; white-space: nowrap; position: relative;',
          '  transition: background-color 140ms ease, color 140ms ease;',
          '}',
          'button:hover:not(:disabled) { color: var(--wb-text, #f4f4f5); }',
          'button.v-segmented.active { background: var(--wb-accent, #3b82f6); color: var(--wb-accent-fg, #fff); }',
          'button.v-line { border-radius: 0; padding: 7px 12px; }',
          'button.v-line.active { color: var(--wb-accent, #3b82f6); }',
          'button.v-line.active::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; background: var(--wb-accent, #3b82f6); border-radius: 2px; }',
          'button.v-card { border-radius: 6px 6px 0 0; border: 1px solid transparent; border-bottom: none; padding: 6px 12px; }',
          'button.v-card.active { background: var(--wb-surface, rgba(255,255,255,0.06)); border-color: var(--wb-border, rgba(255,255,255,0.12)); color: var(--wb-text, #f4f4f5); }',
          'button:disabled { opacity: 0.45; cursor: not-allowed; }',
        ].join('\n'),
      );
      this._btn = document.createElement('button');
      this._btn.type = 'button';
      this._btn.setAttribute('role', 'tab');
      this._btn.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._btn);
      this._btn.addEventListener('click', () => {
        if (boolAttr(this, 'disabled')) return;
        this.dispatchEvent(new CustomEvent('obox-tab-select', { detail: { value: this.getAttribute('value') || '' }, bubbles: true, composed: true }));
      });
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var active = boolAttr(this, 'active');
      var v = this.getAttribute('variant') || 'segmented';
      this._btn.className = 'v-' + v + (active ? ' active' : '');
      this._btn.setAttribute('aria-selected', active ? 'true' : 'false');
      this._btn.disabled = boolAttr(this, 'disabled');
    }
  }
  define('obox-tab', OboxTabElement);

  class OboxTabsElement extends HTMLElement {
    static get observedAttributes() {
      return ['value', 'variant', 'block'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; }',
          ':host([block]) { display: flex; width: 100%; }',
          '.bar { display: inline-flex; align-items: center; gap: 3px; width: 100%; }',
          '.bar.v-segmented { padding: 3px; border-radius: 7px; background: var(--wb-bg, rgba(0,0,0,0.2)); border: 1px solid var(--wb-border, rgba(255,255,255,0.1)); }',
          '.bar.v-line { border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.1)); gap: 4px; }',
          '.bar.v-card { border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.1)); gap: 4px; }',
        ].join('\n'),
      );
      this._bar = document.createElement('div');
      this._bar.className = 'bar v-segmented';
      this._bar.setAttribute('role', 'tablist');
      this._bar.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._bar);
      this._onTabSelect = (e) => {
        e.stopPropagation();
        var next = e.detail && typeof e.detail.value === 'string' ? e.detail.value : '';
        if (next === this.value) return;
        this.value = next;
        emit(this, 'change', { value: next });
      };
    }
    get value() {
      return this.getAttribute('value') || '';
    }
    set value(next) {
      this.setAttribute('value', next == null ? '' : String(next));
      this._syncTabs();
    }
    connectedCallback() {
      this.addEventListener('obox-tab-select', this._onTabSelect);
      this._observer = new MutationObserver(() => this._syncTabs());
      this._observer.observe(this, { childList: true });
      this._syncTabs();
    }
    disconnectedCallback() {
      this.removeEventListener('obox-tab-select', this._onTabSelect);
      if (this._observer) {
        this._observer.disconnect();
        this._observer = null;
      }
    }
    attributeChangedCallback() {
      this._syncTabs();
    }
    _syncTabs() {
      var v = this.getAttribute('variant') || 'segmented';
      if (['segmented', 'line', 'card'].indexOf(v) === -1) v = 'segmented';
      this._bar.className = 'bar v-' + v;
      var stretch = boolAttr(this, 'block');
      var cur = this.value;
      var tabs = this.querySelectorAll('obox-tab');
      for (var i = 0; i < tabs.length; i++) {
        var val = tabs[i].getAttribute('value') || '';
        tabs[i].setAttribute('variant', v);
        if (stretch) tabs[i].setAttribute('data-stretch', 'true');
        else tabs[i].removeAttribute('data-stretch');
        if (cur ? val === cur : i === 0) tabs[i].setAttribute('active', '');
        else tabs[i].removeAttribute('active');
      }
    }
  }
  define('obox-tabs', OboxTabsElement);

  class OboxBreadcrumbItemElement extends HTMLElement {
    static get observedAttributes() {
      return ['current', 'separator', 'hide-separator'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; }',
          '.item { color: var(--wb-text-secondary, #a1a1aa); cursor: pointer; transition: color 120ms ease; }',
          '.item:hover { color: var(--wb-text, #f4f4f5); }',
          '.item.current { color: var(--wb-text, #f4f4f5); font-weight: 500; cursor: default; }',
          '.sep { color: var(--wb-text-muted, #71717a); user-select: none; }',
          '.sep.hide { display: none; }',
        ].join('\n'),
      );
      this._item = document.createElement('span');
      this._item.className = 'item';
      this._item.appendChild(document.createElement('slot'));
      this._sep = document.createElement('span');
      this._sep.className = 'sep';
      this._sep.textContent = '/';
      this.shadowRoot.appendChild(this._item);
      this.shadowRoot.appendChild(this._sep);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      this._item.className = boolAttr(this, 'current') ? 'item current' : 'item';
      this._sep.textContent = this.getAttribute('separator') || '/';
      this._sep.className = boolAttr(this, 'hide-separator') ? 'sep hide' : 'sep';
    }
  }
  define('obox-breadcrumb-item', OboxBreadcrumbItemElement);

  class OboxBreadcrumbElement extends HTMLElement {
    static get observedAttributes() {
      return ['separator'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(this.shadowRoot, ':host { display: inline-flex; } nav { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px; }');
      var nav = document.createElement('nav');
      nav.setAttribute('aria-label', 'Breadcrumb');
      nav.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(nav);
    }
    connectedCallback() {
      this._observer = new MutationObserver(() => this._sync());
      this._observer.observe(this, { childList: true });
      this._sync();
    }
    disconnectedCallback() {
      if (this._observer) {
        this._observer.disconnect();
        this._observer = null;
      }
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var sep = this.getAttribute('separator') || '/';
      var items = this.querySelectorAll('obox-breadcrumb-item');
      for (var i = 0; i < items.length; i++) {
        items[i].setAttribute('separator', sep);
        if (i === items.length - 1) {
          items[i].setAttribute('hide-separator', '');
          items[i].setAttribute('current', '');
        } else {
          items[i].removeAttribute('hide-separator');
          items[i].removeAttribute('current');
        }
      }
    }
  }
  define('obox-breadcrumb', OboxBreadcrumbElement);

  class OboxDropdownElement extends HTMLElement {
    static get observedAttributes() {
      return ['placement', 'trigger', 'disabled'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._open = false;
      this._items = null;
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-block; position: relative; }',
          '.trig { display: inline-flex; align-items: center; }',
          '.menu {',
          '  display: none; position: absolute; z-index: 60; min-width: 160px; padding: 4px;',
          '  border-radius: 7px; border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16));',
          '  background: var(--wb-surface-elevated, #1f1f24); box-shadow: 0 12px 28px -8px rgba(0,0,0,0.45);',
          '  flex-direction: column; gap: 1px;',
          '}',
          '.menu.open { display: flex; }',
          '.menu.p-bottom-start { top: calc(100% + 4px); left: 0; }',
          '.menu.p-bottom-end { top: calc(100% + 4px); right: 0; }',
          '.menu.p-top-start { bottom: calc(100% + 4px); left: 0; }',
          '.menu.p-top-end { bottom: calc(100% + 4px); right: 0; }',
          '.m-item { width: 100%; border: none; background: transparent; border-radius: 5px; padding: 6px 10px; font-size: 12px; font-family: inherit; text-align: left; color: var(--wb-text, #f4f4f5); cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 10px; }',
          '.m-item:hover:not(:disabled) { background: var(--wb-surface-hover, rgba(255,255,255,0.08)); }',
          '.m-item.danger { color: #f87171; }',
          '.m-item:disabled { opacity: 0.45; cursor: not-allowed; }',
          '.m-sep { height: 1px; background: var(--wb-border, rgba(255,255,255,0.08)); margin: 3px 4px; }',
        ].join('\n'),
      );
      this._trig = document.createElement('div');
      this._trig.className = 'trig';
      this._trig.appendChild(document.createElement('slot'));
      this._menu = document.createElement('div');
      this._menu.className = 'menu p-bottom-start';
      this._menu.setAttribute('role', 'menu');
      this._slotMenu = document.createElement('slot');
      this._slotMenu.name = 'menu';
      this._itemsBox = document.createElement('div');
      this._menu.appendChild(this._slotMenu);
      this._menu.appendChild(this._itemsBox);
      this.shadowRoot.appendChild(this._trig);
      this.shadowRoot.appendChild(this._menu);

      this._trig.addEventListener('click', () => {
        if (boolAttr(this, 'disabled') || this.getAttribute('trigger') === 'hover') return;
        this._setOpen(!this._open);
      });
      this.addEventListener('mouseenter', () => {
        if (boolAttr(this, 'disabled') || this.getAttribute('trigger') !== 'hover') return;
        this._setOpen(true);
      });
      this.addEventListener('mouseleave', () => {
        if (this.getAttribute('trigger') === 'hover') this._setOpen(false);
      });
      this._onDocClick = (e) => {
        if (!this._open) return;
        var path = typeof e.composedPath === 'function' ? e.composedPath() : [];
        if (path.indexOf(this) === -1) this._setOpen(false);
      };
    }
    get items() {
      return this._items || [];
    }
    set items(list) {
      this._items = Array.isArray(list) ? list : [];
      this._renderItems();
    }
    connectedCallback() {
      this._updatePlacement();
    }
    disconnectedCallback() {
      document.removeEventListener('mousedown', this._onDocClick);
    }
    attributeChangedCallback() {
      this._updatePlacement();
    }
    _updatePlacement() {
      var p = this.getAttribute('placement') || 'bottom-start';
      if (['bottom-start', 'bottom-end', 'top-start', 'top-end'].indexOf(p) === -1) p = 'bottom-start';
      this._menu.className = 'menu p-' + p + (this._open ? ' open' : '');
    }
    _setOpen(next) {
      this._open = Boolean(next);
      this._updatePlacement();
      if (this._open) document.addEventListener('mousedown', this._onDocClick);
      else document.removeEventListener('mousedown', this._onDocClick);
    }
    _renderItems() {
      while (this._itemsBox.firstChild) this._itemsBox.removeChild(this._itemsBox.firstChild);
      var list = this._items || [];
      for (var i = 0; i < list.length; i++) {
        (function (self, item) {
          if (item.type === 'divider') {
            var sep = document.createElement('div');
            sep.className = 'm-sep';
            self._itemsBox.appendChild(sep);
            return;
          }
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('role', 'menuitem');
          btn.className = 'm-item' + (item.danger ? ' danger' : '');
          btn.disabled = Boolean(item.disabled);
          btn.textContent = String(item.label || item.key || '');
          btn.addEventListener('click', function () {
            self._setOpen(false);
            emit(self, 'select', { key: String(item.key || ''), item: item });
          });
          self._itemsBox.appendChild(btn);
        })(this, list[i]);
      }
    }
  }
  define('obox-dropdown', OboxDropdownElement);

  class OboxMenuItemElement extends HTMLElement {
    static get observedAttributes() {
      return ['active', 'disabled', 'danger'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; }',
          'button { width: 100%; border: none; border-radius: 6px; padding: 7px 10px; font-family: inherit; font-size: 12px; font-weight: 500; text-align: left; display: flex; align-items: center; gap: 8px; background: transparent; color: var(--wb-text-secondary, #a1a1aa); cursor: pointer; transition: background-color 120ms ease, color 120ms ease; }',
          'button:hover:not(:disabled) { background: var(--wb-surface-hover, rgba(255,255,255,0.08)); color: var(--wb-text, #f4f4f5); }',
          'button.active { background: var(--wb-accent-soft, rgba(59,130,246,0.16)); color: var(--wb-accent, #3b82f6); }',
          'button.danger { color: #f87171; }',
          'button:disabled { opacity: 0.45; cursor: not-allowed; }',
        ].join('\n'),
      );
      this._btn = document.createElement('button');
      this._btn.type = 'button';
      this._btn.setAttribute('role', 'menuitem');
      this._btn.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._btn);
      this._btn.addEventListener('click', () => {
        if (boolAttr(this, 'disabled')) return;
        this.dispatchEvent(new CustomEvent('obox-menu-item-select', { detail: { value: this.getAttribute('value') || '' }, bubbles: true, composed: true }));
      });
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      this._btn.disabled = boolAttr(this, 'disabled');
      this._btn.className = (boolAttr(this, 'active') ? 'active ' : '') + (boolAttr(this, 'danger') ? 'danger' : '');
    }
  }
  define('obox-menu-item', OboxMenuItemElement);

  class OboxMenuElement extends HTMLElement {
    static get observedAttributes() {
      return ['value', 'mode'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; }',
          '.nav { display: flex; flex-direction: column; gap: 2px; }',
          '.nav.horizontal { flex-direction: row; align-items: center; gap: 4px; }',
        ].join('\n'),
      );
      this._nav = document.createElement('div');
      this._nav.className = 'nav';
      this._nav.setAttribute('role', 'menu');
      this._nav.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._nav);
      this._onSel = (e) => {
        e.stopPropagation();
        var next = e.detail ? String(e.detail.value || '') : '';
        this.value = next;
        emit(this, 'select', { value: next });
        emit(this, 'change', { value: next });
      };
    }
    get value() {
      return this.getAttribute('value') || '';
    }
    set value(v) {
      this.setAttribute('value', v == null ? '' : String(v));
      this._sync();
    }
    connectedCallback() {
      this.addEventListener('obox-menu-item-select', this._onSel);
      this._sync();
    }
    disconnectedCallback() {
      this.removeEventListener('obox-menu-item-select', this._onSel);
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      this._nav.className = this.getAttribute('mode') === 'horizontal' ? 'nav horizontal' : 'nav';
      var cur = this.value;
      var items = this.querySelectorAll('obox-menu-item');
      for (var i = 0; i < items.length; i++) {
        if ((items[i].getAttribute('value') || '') === cur) items[i].setAttribute('active', '');
        else items[i].removeAttribute('active');
      }
    }
  }
  define('obox-menu', OboxMenuElement);

  class OboxPaginationElement extends HTMLElement {
    static get observedAttributes() {
      return ['current', 'total', 'page-size', 'simple', 'show-total'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; }',
          '.bar { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-family: "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; }',
          '.btn { min-width: 26px; height: 26px; padding: 0 6px; border-radius: 5px; border: 1px solid var(--wb-border, rgba(255,255,255,0.12)); background: var(--wb-surface, rgba(255,255,255,0.04)); color: var(--wb-text-secondary, #a1a1aa); font-size: 11px; font-family: inherit; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }',
          '.btn:hover:not(:disabled) { border-color: var(--wb-accent, #3b82f6); color: var(--wb-text, #f4f4f5); }',
          '.btn.active { background: var(--wb-accent, #3b82f6); border-color: var(--wb-accent, #3b82f6); color: var(--wb-accent-fg, #fff); }',
          '.btn:disabled { opacity: 0.4; cursor: not-allowed; }',
          '.info { color: var(--wb-text-muted, #71717a); font-size: 11px; margin-right: 6px; }',
        ].join('\n'),
      );
      this._bar = document.createElement('div');
      this._bar.className = 'bar';
      this.shadowRoot.appendChild(this._bar);
    }
    connectedCallback() {
      this._render();
    }
    attributeChangedCallback() {
      this._render();
    }
    _go(page, totalPages) {
      var next = Math.max(1, Math.min(totalPages, page));
      var cur = Math.max(1, Number(this.getAttribute('current')) || 1);
      if (next === cur) return;
      this.setAttribute('current', String(next));
      emit(this, 'change', { current: next, pageSize: Number(this.getAttribute('page-size')) || 10 });
    }
    _render() {
      while (this._bar.firstChild) this._bar.removeChild(this._bar.firstChild);
      var total = Math.max(0, Number(this.getAttribute('total')) || 0);
      var pageSize = Math.max(1, Number(this.getAttribute('page-size')) || 10);
      var totalPages = Math.max(1, Math.ceil(total / pageSize));
      var cur = Math.max(1, Math.min(totalPages, Number(this.getAttribute('current')) || 1));

      if (boolAttr(this, 'show-total')) {
        var info = document.createElement('span');
        info.className = 'info';
        info.textContent = total + ' items';
        this._bar.appendChild(info);
      }

      var prev = document.createElement('button');
      prev.type = 'button';
      prev.className = 'btn';
      prev.textContent = '‹';
      prev.disabled = cur <= 1;
      prev.addEventListener('click', () => this._go(cur - 1, totalPages));
      this._bar.appendChild(prev);

      if (boolAttr(this, 'simple')) {
        var sim = document.createElement('span');
        sim.className = 'info';
        sim.style.margin = '0 6px';
        sim.textContent = cur + ' / ' + totalPages;
        this._bar.appendChild(sim);
      } else {
        var start = Math.max(1, cur - 2);
        var end = Math.min(totalPages, start + 4);
        start = Math.max(1, end - 4);
        for (var p = start; p <= end; p++) {
          (function (self, num) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = num === cur ? 'btn active' : 'btn';
            b.textContent = String(num);
            b.addEventListener('click', function () {
              self._go(num, totalPages);
            });
            self._bar.appendChild(b);
          })(this, p);
        }
      }

      var nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'btn';
      nextBtn.textContent = '›';
      nextBtn.disabled = cur >= totalPages;
      nextBtn.addEventListener('click', () => this._go(cur + 1, totalPages));
      this._bar.appendChild(nextBtn);
    }
  }
  define('obox-pagination', OboxPaginationElement);

  class OboxStepElement extends HTMLElement {
    static get observedAttributes() {
      return ['title', 'description', 'status', 'index', 'is-last'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: flex; flex: 1; min-width: 0; }',
          '.step { display: flex; align-items: flex-start; gap: 8px; width: 100%; }',
          '.circle { width: 22px; height: 22px; border-radius: 999px; font-size: 11px; font-weight: 600; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.2)); color: var(--wb-text-muted, #71717a); background: var(--wb-surface, rgba(255,255,255,0.04)); }',
          '.step.s-process .circle { background: var(--wb-accent, #3b82f6); border-color: var(--wb-accent, #3b82f6); color: var(--wb-accent-fg, #fff); }',
          '.step.s-finish .circle { background: var(--wb-accent-soft, rgba(59,130,246,0.16)); border-color: var(--wb-accent, #3b82f6); color: var(--wb-accent, #3b82f6); }',
          '.step.s-error .circle { background: rgba(239,68,68,0.14); border-color: #ef4444; color: #f87171; }',
          '.meta { min-width: 0; display: flex; flex-direction: column; gap: 2px; }',
          '.title { font-size: 12px; font-weight: 500; color: var(--wb-text, #f4f4f5); white-space: nowrap; }',
          '.step.s-wait .title { color: var(--wb-text-muted, #71717a); }',
          '.desc { font-size: 11px; color: var(--wb-text-secondary, #a1a1aa); }',
          '.tail { flex: 1; height: 1px; background: var(--wb-border, rgba(255,255,255,0.12)); margin: 11px 8px 0 4px; }',
          '.step.s-finish .tail { background: var(--wb-accent, #3b82f6); }',
          '.tail.hide { display: none; }',
        ].join('\n'),
      );
      this._step = document.createElement('div');
      this._step.className = 'step s-wait';
      this._circle = document.createElement('span');
      this._circle.className = 'circle';
      var meta = document.createElement('div');
      meta.className = 'meta';
      this._title = document.createElement('div');
      this._title.className = 'title';
      this._desc = document.createElement('div');
      this._desc.className = 'desc';
      meta.appendChild(this._title);
      meta.appendChild(this._desc);
      this._tail = document.createElement('div');
      this._tail.className = 'tail';
      this._step.appendChild(this._circle);
      this._step.appendChild(meta);
      this._step.appendChild(this._tail);
      this.shadowRoot.appendChild(this._step);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var st = this.getAttribute('status') || 'wait';
      this._step.className = 'step s-' + st;
      var idx = Number(this.getAttribute('index')) || 1;
      this._circle.textContent = st === 'finish' ? '✓' : st === 'error' ? '!' : String(idx);
      this._title.textContent = this.getAttribute('title') || '';
      var d = this.getAttribute('description') || '';
      this._desc.textContent = d;
      this._desc.style.display = d ? 'block' : 'none';
      this._tail.className = boolAttr(this, 'is-last') ? 'tail hide' : 'tail';
    }
  }
  define('obox-step', OboxStepElement);

  class OboxStepsElement extends HTMLElement {
    static get observedAttributes() {
      return ['current', 'direction'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(this.shadowRoot, ':host { display: block; width: 100%; } .steps { display: flex; width: 100%; gap: 4px; } .steps.vertical { flex-direction: column; gap: 12px; }');
      this._el = document.createElement('div');
      this._el.className = 'steps';
      this._el.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._el);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var vertical = this.getAttribute('direction') === 'vertical';
      this._el.className = vertical ? 'steps vertical' : 'steps';
      var cur = Number(this.getAttribute('current')) || 0;
      var steps = this.querySelectorAll('obox-step');
      for (var i = 0; i < steps.length; i++) {
        steps[i].setAttribute('index', String(i + 1));
        if (!steps[i].hasAttribute('data-manual-status')) {
          steps[i].setAttribute('status', i < cur ? 'finish' : i === cur ? 'process' : 'wait');
        }
        if (i === steps.length - 1 || vertical) steps[i].setAttribute('is-last', '');
        else steps[i].removeAttribute('is-last');
      }
    }
  }
  define('obox-steps', OboxStepsElement);

  /* ======================================================================== */
  /*  CATEGORY 4: DATA ENTRY (Input, Textarea, InputNumber, Select, Checkbox, */
  /*              Radio, Switch, Slider, Rate, Segmented, FormItem)           */
  /* ======================================================================== */

  class OboxInputElement extends HTMLElement {
    static get observedAttributes() {
      return ['type', 'value', 'placeholder', 'label', 'hint', 'error', 'disabled', 'readonly', 'name', 'size', 'allow-clear', 'maxlength', 'show-count', 'mono', 'autocomplete', 'spellcheck'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._initialized = false;
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; width: 100%; }',
          '.wrap { display: flex; flex-direction: column; gap: 5px; width: 100%; }',
          '.label { font-size: 11px; font-weight: 500; color: var(--wb-text-secondary, #a1a1aa); display: none; }',
          '.label.show { display: block; }',
          '.box { position: relative; display: flex; align-items: center; width: 100%; border-radius: 6px; background: var(--wb-input-bg, rgba(0,0,0,0.22)); border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16)); transition: border-color 140ms ease; }',
          '.box:focus-within { border-color: var(--wb-accent, #3b82f6); }',
          '.box.has-error { border-color: rgba(239,68,68,0.65); }',
          '.box.is-disabled { opacity: 0.45; cursor: not-allowed; }',
          '.slot-pre, .slot-suf { display: inline-flex; align-items: center; justify-content: center; color: var(--wb-text-muted, #71717a); flex-shrink: 0; }',
          '.slot-pre.has-content { padding-left: 10px; }',
          '.slot-suf.has-content { padding-right: 10px; }',
          'input { flex: 1; min-width: 0; width: 100%; border: none; background: transparent; font-family: inherit; font-size: 12px; padding: 6px 10px; line-height: 1.4; color: var(--wb-text, #f4f4f5); }',
          '.box.has-pre input { padding-left: 7px; }',
          'input.size-md { padding: 7px 11px; font-size: 12.5px; }',
          '.box.has-pre input.size-md { padding-left: 8px; }',
          'input.size-lg { padding: 9px 12px; font-size: 13px; }',
          '.box.has-pre input.size-lg { padding-left: 8px; }',
          'input.is-mono { font-family: "JetBrains Mono", ui-monospace, monospace; }',
          'input::placeholder { color: var(--wb-text-muted, #71717a); }',
          '.clear-btn { display: none; border: none; background: transparent; color: var(--wb-text-muted, #71717a); cursor: pointer; padding: 2px 6px; font-size: 13px; line-height: 1; }',
          '.clear-btn.show { display: inline-flex; align-items: center; }',
          '.clear-btn:hover { color: var(--wb-text, #f4f4f5); }',
          '.count { display: none; font-size: 10px; font-family: "JetBrains Mono", ui-monospace, monospace; color: var(--wb-text-muted, #71717a); padding-right: 8px; }',
          '.count.show { display: inline; }',
          '.msg { font-size: 11px; display: none; }',
          '.msg.show { display: block; }',
          '.msg.hint { color: var(--wb-text-muted, #71717a); }',
          '.msg.error { color: #f87171; }',
        ].join('\n'),
      );
      var wrap = document.createElement('label');
      wrap.className = 'wrap';
      this._label = document.createElement('span');
      this._label.className = 'label';
      this._box = document.createElement('div');
      this._box.className = 'box';

      this._pre = document.createElement('span');
      this._pre.className = 'slot-pre';
      this._preSlot = document.createElement('slot');
      this._preSlot.name = 'prefix';
      this._pre.appendChild(this._preSlot);

      this._input = document.createElement('input');

      this._clearBtn = document.createElement('button');
      this._clearBtn.type = 'button';
      this._clearBtn.className = 'clear-btn';
      this._clearBtn.setAttribute('aria-label', 'Clear');
      this._clearBtn.textContent = '×';
      this._clearBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._input.value = '';
        this._syncClearAndCount();
        emit(this, 'clear', { value: '' });
        emit(this, 'input', { value: '' });
        emit(this, 'change', { value: '' });
        this._input.focus();
      });

      this._count = document.createElement('span');
      this._count.className = 'count';

      this._suf = document.createElement('span');
      this._suf.className = 'slot-suf';
      this._sufSlot = document.createElement('slot');
      this._sufSlot.name = 'suffix';
      this._suf.appendChild(this._sufSlot);

      var syncSlots = () => {
        var hasPre = this._preSlot.assignedNodes({ flatten: true }).length > 0;
        var hasSuf = this._sufSlot.assignedNodes({ flatten: true }).length > 0;
        this._pre.classList.toggle('has-content', hasPre);
        this._box.classList.toggle('has-pre', hasPre);
        this._suf.classList.toggle('has-content', hasSuf);
      };
      this._syncSlots = syncSlots;
      this._preSlot.addEventListener('slotchange', syncSlots);
      this._sufSlot.addEventListener('slotchange', syncSlots);

      this._box.appendChild(this._pre);
      this._box.appendChild(this._input);
      this._box.appendChild(this._clearBtn);
      this._box.appendChild(this._count);
      this._box.appendChild(this._suf);

      this._msg = document.createElement('span');
      this._msg.className = 'msg';
      wrap.appendChild(this._label);
      wrap.appendChild(this._box);
      wrap.appendChild(this._msg);
      this.shadowRoot.appendChild(wrap);

      this._input.addEventListener('input', () => {
        this._syncClearAndCount();
        emit(this, 'input', { value: this._input.value });
      });
      this._input.addEventListener('change', () => {
        this._syncClearAndCount();
        emit(this, 'change', { value: this._input.value });
      });
    }
    get value() {
      return this._input.value;
    }
    set value(next) {
      var str = next == null ? '' : String(next);
      if (this._input.value !== str) this._input.value = str;
      this._syncClearAndCount();
    }
    get disabled() {
      return boolAttr(this, 'disabled');
    }
    set disabled(v) {
      setBoolAttr(this, 'disabled', Boolean(v));
    }
    focus() {
      this._input.focus();
    }
    connectedCallback() {
      this._sync();
      this._syncSlots();
    }
    attributeChangedCallback(name, _o, newVal) {
      if (name === 'value' && newVal !== null && this._input.value !== newVal) {
        this._input.value = newVal;
      }
      this._sync();
    }
    _syncClearAndCount() {
      var allowClear = boolAttr(this, 'allow-clear') && !this.disabled && !boolAttr(this, 'readonly');
      this._clearBtn.className = allowClear && this._input.value.length > 0 ? 'clear-btn show' : 'clear-btn';
      if (boolAttr(this, 'show-count')) {
        var max = this.getAttribute('maxlength');
        this._count.textContent = max ? this._input.value.length + '/' + max : String(this._input.value.length);
        this._count.className = 'count show';
      } else {
        this._count.className = 'count';
      }
    }
    _sync() {
      var label = this.getAttribute('label');
      this._label.textContent = label || '';
      this._label.className = label ? 'label show' : 'label';
      this._input.type = this.getAttribute('type') || 'text';
      this._input.placeholder = this.getAttribute('placeholder') || '';
      this._input.name = this.getAttribute('name') || '';
      this._input.disabled = this.disabled;
      this._input.readOnly = boolAttr(this, 'readonly');
      if (this.hasAttribute('autocomplete')) this._input.autocomplete = this.getAttribute('autocomplete') || 'off';
      if (this.hasAttribute('spellcheck')) this._input.spellcheck = this.getAttribute('spellcheck') !== 'false';
      var max = this.getAttribute('maxlength');
      if (max) this._input.maxLength = Number(max);
      else this._input.removeAttribute('maxlength');
      if (this.hasAttribute('value') && !this._initialized) {
        this._input.value = this.getAttribute('value') || '';
        this._initialized = true;
      }
      var sz = this.getAttribute('size') || 'sm';
      if (['sm', 'md', 'lg'].indexOf(sz) === -1) sz = 'sm';
      this._input.className = 'size-' + sz + (boolAttr(this, 'mono') ? ' is-mono' : '');
      var err = this.getAttribute('error');
      var hint = this.getAttribute('hint');
      this._box.className = 'box' + (err ? ' has-error' : '') + (this.disabled ? ' is-disabled' : '');
      if (err) {
        this._msg.textContent = err;
        this._msg.className = 'msg error show';
      } else if (hint) {
        this._msg.textContent = hint;
        this._msg.className = 'msg hint show';
      } else {
        this._msg.textContent = '';
        this._msg.className = 'msg';
      }
      this._syncClearAndCount();
    }
  }
  define('obox-input', OboxInputElement);

  class OboxTextareaElement extends HTMLElement {
    static get observedAttributes() {
      return ['value', 'placeholder', 'label', 'rows', 'hint', 'error', 'disabled', 'readonly', 'maxlength', 'show-count', 'mono', 'spellcheck'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._initialized = false;
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; width: 100%; }',
          '.wrap { display: flex; flex-direction: column; gap: 5px; width: 100%; }',
          '.label { font-size: 11px; font-weight: 500; color: var(--wb-text-secondary, #a1a1aa); display: none; }',
          '.label.show { display: block; }',
          'textarea { width: 100%; border-radius: 6px; padding: 8px 10px; font-family: inherit; font-size: 12px; line-height: 1.5; resize: vertical; background: var(--wb-input-bg, rgba(0,0,0,0.22)); color: var(--wb-text, #f4f4f5); border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16)); transition: border-color 140ms ease; }',
          'textarea.is-mono { font-family: "JetBrains Mono", ui-monospace, monospace; }',
          'textarea::placeholder { color: var(--wb-text-muted, #71717a); }',
          'textarea:focus { border-color: var(--wb-accent, #3b82f6); }',
          'textarea.has-error { border-color: rgba(239,68,68,0.65); }',
          'textarea:disabled { opacity: 0.45; cursor: not-allowed; }',
          '.foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; }',
          '.msg { font-size: 11px; }',
          '.msg.hint { color: var(--wb-text-muted, #71717a); }',
          '.msg.error { color: #f87171; }',
          '.cnt { font-size: 10px; font-family: "JetBrains Mono", ui-monospace, monospace; color: var(--wb-text-muted, #71717a); margin-left: auto; }',
        ].join('\n'),
      );
      var wrap = document.createElement('label');
      wrap.className = 'wrap';
      this._label = document.createElement('span');
      this._label.className = 'label';
      this._ta = document.createElement('textarea');
      this._foot = document.createElement('div');
      this._foot.className = 'foot';
      this._msg = document.createElement('span');
      this._msg.className = 'msg';
      this._cnt = document.createElement('span');
      this._cnt.className = 'cnt';
      this._foot.appendChild(this._msg);
      this._foot.appendChild(this._cnt);
      wrap.appendChild(this._label);
      wrap.appendChild(this._ta);
      wrap.appendChild(this._foot);
      this.shadowRoot.appendChild(wrap);

      this._ta.addEventListener('input', () => {
        this._syncCount();
        emit(this, 'input', { value: this._ta.value });
      });
      this._ta.addEventListener('change', () => {
        this._syncCount();
        emit(this, 'change', { value: this._ta.value });
      });
    }
    get value() {
      return this._ta.value;
    }
    set value(next) {
      var str = next == null ? '' : String(next);
      if (this._ta.value !== str) this._ta.value = str;
      this._syncCount();
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback(name, _o, newVal) {
      if (name === 'value' && newVal !== null && this._ta.value !== newVal) this._ta.value = newVal;
      this._sync();
    }
    _syncCount() {
      if (boolAttr(this, 'show-count')) {
        var max = this.getAttribute('maxlength');
        this._cnt.textContent = max ? this._ta.value.length + '/' + max : String(this._ta.value.length);
        this._cnt.style.display = 'inline';
      } else {
        this._cnt.style.display = 'none';
      }
    }
    _sync() {
      var label = this.getAttribute('label');
      this._label.textContent = label || '';
      this._label.className = label ? 'label show' : 'label';
      this._ta.rows = Number(this.getAttribute('rows')) || 3;
      this._ta.placeholder = this.getAttribute('placeholder') || '';
      this._ta.disabled = boolAttr(this, 'disabled');
      this._ta.readOnly = boolAttr(this, 'readonly');
      if (this.hasAttribute('spellcheck')) this._ta.spellcheck = this.getAttribute('spellcheck') !== 'false';
      var max = this.getAttribute('maxlength');
      if (max) this._ta.maxLength = Number(max);
      if (this.hasAttribute('value') && !this._initialized) {
        this._ta.value = this.getAttribute('value') || '';
        this._initialized = true;
      }
      var err = this.getAttribute('error');
      var hint = this.getAttribute('hint');
      this._ta.className = (boolAttr(this, 'mono') ? 'is-mono ' : '') + (err ? 'has-error' : '');
      this._msg.textContent = err || hint || '';
      this._msg.className = err ? 'msg error' : 'msg hint';
      this._foot.style.display = err || hint || boolAttr(this, 'show-count') ? 'flex' : 'none';
      this._syncCount();
    }
  }
  define('obox-textarea', OboxTextareaElement);

  class OboxInputNumberElement extends HTMLElement {
    static get observedAttributes() {
      return ['label', 'value', 'min', 'max', 'step', 'disabled', 'size'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-block; width: 100%; }',
          '.wrap { display: flex; flex-direction: column; gap: 5px; width: 100%; }',
          '.label { font-size: 11px; font-weight: 500; color: var(--wb-text-secondary, #a1a1aa); display: none; }',
          '.label.show { display: block; }',
          '.ctrl { display: flex; align-items: stretch; border-radius: 6px; overflow: hidden; border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16)); background: var(--wb-input-bg, rgba(0,0,0,0.22)); transition: border-color 140ms ease; }',
          '.ctrl:focus-within { border-color: var(--wb-accent, #3b82f6); }',
          'input { flex: 1; min-width: 0; border: none; background: transparent; padding: 6px 10px; font-size: 12px; font-family: "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; color: var(--wb-text, #f4f4f5); }',
          'input::-webkit-inner-spin-button, input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }',
          '.step-btn { width: 24px; border: none; border-left: 1px solid var(--wb-border, rgba(255,255,255,0.1)); background: var(--wb-surface, rgba(255,255,255,0.04)); color: var(--wb-text-secondary, #a1a1aa); cursor: pointer; font-size: 12px; display: inline-flex; align-items: center; justify-content: center; }',
          '.step-btn:hover:not(:disabled) { background: var(--wb-surface-hover, rgba(255,255,255,0.1)); color: var(--wb-text, #f4f4f5); }',
          '.step-btn:disabled, input:disabled { opacity: 0.45; cursor: not-allowed; }',
        ].join('\n'),
      );
      var wrap = document.createElement('label');
      wrap.className = 'wrap';
      this._label = document.createElement('span');
      this._label.className = 'label';
      var ctrl = document.createElement('div');
      ctrl.className = 'ctrl';
      this._input = document.createElement('input');
      this._input.type = 'number';
      this._dec = document.createElement('button');
      this._dec.type = 'button';
      this._dec.className = 'step-btn';
      this._dec.textContent = '−';
      this._inc = document.createElement('button');
      this._inc.type = 'button';
      this._inc.className = 'step-btn';
      this._inc.textContent = '+';
      ctrl.appendChild(this._input);
      ctrl.appendChild(this._dec);
      ctrl.appendChild(this._inc);
      wrap.appendChild(this._label);
      wrap.appendChild(ctrl);
      this.shadowRoot.appendChild(wrap);

      this._dec.addEventListener('click', () => this._stepBy(-1));
      this._inc.addEventListener('click', () => this._stepBy(1));
      this._input.addEventListener('input', () => {
        var n = Number(this._input.value);
        if (!isNaN(n)) emit(this, 'input', { value: n });
      });
      this._input.addEventListener('change', () => {
        var n = Number(this._input.value);
        if (!isNaN(n)) {
          n = this._clamp(n);
          this._input.value = String(n);
          emit(this, 'change', { value: n });
        }
      });
    }
    get value() {
      return Number(this._input.value);
    }
    set value(v) {
      this._input.value = v == null ? '' : String(v);
    }
    _clamp(n) {
      var min = this.hasAttribute('min') ? Number(this.getAttribute('min')) : undefined;
      var max = this.hasAttribute('max') ? Number(this.getAttribute('max')) : undefined;
      return clampNum(n, min, max);
    }
    _stepBy(dir) {
      if (boolAttr(this, 'disabled')) return;
      var step = Number(this.getAttribute('step')) || 1;
      var cur = Number(this._input.value);
      if (isNaN(cur)) cur = 0;
      var raw = cur + dir * step;
      var decimals = (String(step).split('.')[1] || '').length;
      var next = this._clamp(decimals > 0 ? Number(raw.toFixed(decimals)) : raw);
      this._input.value = String(next);
      emit(this, 'input', { value: next });
      emit(this, 'change', { value: next });
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var label = this.getAttribute('label');
      this._label.textContent = label || '';
      this._label.className = label ? 'label show' : 'label';
      if (this.hasAttribute('value')) this._input.value = this.getAttribute('value') || '';
      if (this.hasAttribute('min')) this._input.min = this.getAttribute('min');
      if (this.hasAttribute('max')) this._input.max = this.getAttribute('max');
      if (this.hasAttribute('step')) this._input.step = this.getAttribute('step');
      var dis = boolAttr(this, 'disabled');
      this._input.disabled = dis;
      this._dec.disabled = dis;
      this._inc.disabled = dis;
    }
  }
  define('obox-input-number', OboxInputNumberElement);

  class OboxSelectElement extends HTMLElement {
    static get observedAttributes() {
      return ['value', 'placeholder', 'label', 'disabled', 'searchable', 'search-placeholder', 'empty-text', 'size', 'allow-clear', 'mono'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._open = false;
      this._placement = 'down';
      this._customOptions = null;
      this._options = [];
      this._value = '';
      this._search = '';
      this._activeIdx = -1;

      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-block; width: 100%; position: relative; vertical-align: middle; }',
          '.wrap { display: flex; flex-direction: column; gap: 5px; width: 100%; position: relative; }',
          '.label { font-size: 11px; font-weight: 500; color: var(--wb-text-secondary, #a1a1aa); display: none; }',
          '.label.show { display: block; }',
          '.trigger {',
          '  width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px;',
          '  border-radius: 6px; padding: 6px 10px; font-size: 12px; font-family: inherit; line-height: 1.4;',
          '  background: var(--wb-input-bg, rgba(0,0,0,0.22)); color: var(--wb-text, #f4f4f5);',
          '  border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16));',
          '  cursor: pointer; text-align: left; position: relative; z-index: 2;',
          '  transition: background-color 140ms ease, border-color 140ms ease, border-radius 120ms ease;',
          '}',
          '.trigger.size-sm { padding: 4px 8px; font-size: 11px; }',
          '.trigger.is-mono { font-family: "JetBrains Mono", ui-monospace, monospace; }',
          '.trigger:hover:not(:disabled) { background: var(--wb-surface-hover, rgba(255,255,255,0.08)); }',
          '.trigger:disabled { opacity: 0.45; cursor: not-allowed; }',
          '.trigger.open-down { background: var(--wb-surface-elevated, #1f1f24); border-color: var(--wb-accent, #3b82f6); border-bottom-left-radius: 0; border-bottom-right-radius: 0; }',
          '.trigger.open-up { background: var(--wb-surface-elevated, #1f1f24); border-color: var(--wb-accent, #3b82f6); border-top-left-radius: 0; border-top-right-radius: 0; }',
          '.val { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
          '.val.placeholder { color: var(--wb-text-muted, #71717a); }',
          '.chev { width: 14px; height: 14px; flex-shrink: 0; color: var(--wb-text-muted, #71717a); transition: transform 150ms ease, color 150ms ease; }',
          '.trigger.is-open .chev { transform: rotate(180deg); color: var(--wb-accent, #3b82f6); }',
          '.panel {',
          '  display: none; position: absolute; left: 0; right: 0; z-index: 80;',
          '  background: var(--wb-surface-elevated, #1f1f24); border: 1px solid var(--wb-accent, #3b82f6);',
          '  box-shadow: 0 12px 28px -8px rgba(0,0,0,0.45); overflow: hidden; flex-direction: column;',
          '}',
          '.panel.open-down { display: flex; top: calc(100% - 1px); border-top: 1px solid var(--wb-border, rgba(255,255,255,0.1)); border-radius: 0 0 6px 6px; animation: obox-dd-down 140ms cubic-bezier(0.16,1,0.3,1); }',
          '.panel.open-up { display: flex; bottom: calc(100% - 1px); border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.1)); border-radius: 6px 6px 0 0; animation: obox-dd-up 140ms cubic-bezier(0.16,1,0.3,1); }',
          '@keyframes obox-dd-down { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }',
          '@keyframes obox-dd-up { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }',
          '.search-box { padding: 6px 8px; border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.08)); display: none; }',
          '.search-box.show { display: block; }',
          '.search-input { width: 100%; border-radius: 5px; padding: 5px 8px; font-size: 11px; font-family: inherit; background: var(--wb-input-bg, rgba(0,0,0,0.22)); color: var(--wb-text, #f4f4f5); border: 1px solid var(--wb-border, rgba(255,255,255,0.12)); }',
          '.search-input:focus { border-color: var(--wb-accent, #3b82f6); }',
          '.list { max-height: 256px; overflow-y: auto; padding: 4px; display: flex; flex-direction: column; gap: 1px; }',
          '.opt { width: 100%; border: none; background: transparent; border-radius: 5px; padding: 6px 8px; font-size: 12px; font-family: inherit; text-align: left; color: var(--wb-text, #f4f4f5); cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 8px; transition: background-color 100ms ease, color 100ms ease; }',
          '.opt:hover:not(:disabled), .opt.is-active:not(:disabled) { background: var(--wb-surface-hover, rgba(255,255,255,0.08)); }',
          '.opt.is-selected { background: var(--wb-accent-soft, rgba(59,130,246,0.16)); color: var(--wb-accent, #3b82f6); font-weight: 500; }',
          '.opt:disabled { opacity: 0.4; cursor: not-allowed; }',
          '.opt-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
          '.opt-check { width: 13px; height: 13px; flex-shrink: 0; opacity: 0; }',
          '.opt.is-selected .opt-check { opacity: 1; }',
          '.empty { padding: 14px 8px; text-align: center; font-size: 11px; color: var(--wb-text-muted, #71717a); }',
        ].join('\n'),
      );

      var wrap = document.createElement('div');
      wrap.className = 'wrap';
      this._label = document.createElement('span');
      this._label.className = 'label';

      this._trigger = document.createElement('button');
      this._trigger.type = 'button';
      this._trigger.className = 'trigger';
      this._trigger.setAttribute('aria-haspopup', 'listbox');
      this._trigger.setAttribute('aria-expanded', 'false');
      this._valEl = document.createElement('span');
      this._valEl.className = 'val';
      this._trigger.appendChild(this._valEl);
      this._trigger.appendChild(makeSvg('0 0 24 24', ['m6 9 6 6 6-6'], 'chev', 2));

      this._panel = document.createElement('div');
      this._panel.className = 'panel';
      this._panel.setAttribute('role', 'listbox');
      this._searchBox = document.createElement('div');
      this._searchBox.className = 'search-box';
      this._searchInput = document.createElement('input');
      this._searchInput.type = 'text';
      this._searchInput.className = 'search-input';
      this._searchBox.appendChild(this._searchInput);
      this._list = document.createElement('div');
      this._list.className = 'list';
      this._panel.appendChild(this._searchBox);
      this._panel.appendChild(this._list);

      wrap.appendChild(this._label);
      wrap.appendChild(this._trigger);
      wrap.appendChild(this._panel);
      this.shadowRoot.appendChild(wrap);

      this._trigger.addEventListener('click', () => {
        if (this.disabled) return;
        this._open ? this._close() : this._openPanel();
      });
      this._trigger.addEventListener('keydown', (e) => this._onKeyDown(e));
      this._searchInput.addEventListener('input', () => {
        this._search = this._searchInput.value;
        this._activeIdx = 0;
        this._renderOptions();
      });
      this._searchInput.addEventListener('keydown', (e) => this._onKeyDown(e));
      this._onDocMouseDown = (e) => {
        if (!this._open) return;
        var path = typeof e.composedPath === 'function' ? e.composedPath() : [];
        if (path.indexOf(this) === -1) this._close();
      };
      this._onWinResize = () => {
        if (this._open) this._computePlacement();
      };
    }
    get value() {
      return this._value;
    }
    set value(next) {
      this._value = next == null ? '' : String(next);
      this._renderTrigger();
      if (this._open) this._renderOptions();
    }
    get disabled() {
      return boolAttr(this, 'disabled');
    }
    set disabled(v) {
      setBoolAttr(this, 'disabled', Boolean(v));
    }
    get searchable() {
      return boolAttr(this, 'searchable');
    }
    set searchable(v) {
      setBoolAttr(this, 'searchable', Boolean(v));
    }
    get options() {
      return this._options.slice();
    }
    set options(list) {
      this._customOptions = Array.isArray(list)
        ? list.map(function (item) {
            return {
              value: item.value == null ? '' : String(item.value),
              label: item.label == null ? String(item.value == null ? '' : item.value) : String(item.label),
              fontFamily: item.fontFamily ? String(item.fontFamily) : '',
              disabled: Boolean(item.disabled),
            };
          })
        : null;
      this._syncOptions();
    }
    connectedCallback() {
      if (this.hasAttribute('value')) this._value = this.getAttribute('value') || '';
      this._observer = new MutationObserver(() => this._syncOptions());
      this._observer.observe(this, { childList: true, subtree: true, characterData: true, attributes: true });
      this._syncOptions();
      this._syncAttrs();
    }
    disconnectedCallback() {
      this._close();
      if (this._observer) {
        this._observer.disconnect();
        this._observer = null;
      }
    }
    attributeChangedCallback(name, _o, newVal) {
      if (name === 'value' && newVal !== null) this._value = newVal;
      this._syncAttrs();
      this._renderTrigger();
      if (this._open) this._renderOptions();
    }
    _syncOptions() {
      if (this._customOptions) {
        this._options = this._customOptions;
      } else {
        var opts = [];
        var nodes = this.querySelectorAll('option');
        for (var i = 0; i < nodes.length; i++) {
          var el = nodes[i];
          var val = el.hasAttribute('value') ? el.getAttribute('value') : (el.textContent || '').trim();
          opts.push({
            value: val == null ? '' : String(val),
            label: (el.textContent || '').trim() || String(val == null ? '' : val),
            fontFamily: el.getAttribute('data-font-family') || '',
            disabled: el.hasAttribute('disabled'),
          });
        }
        this._options = opts;
      }
      this._renderTrigger();
      if (this._open) this._renderOptions();
    }
    _syncAttrs() {
      var label = this.getAttribute('label');
      this._label.textContent = label || '';
      this._label.className = label ? 'label show' : 'label';
      this._trigger.disabled = this.disabled;
      this._searchInput.placeholder = this.getAttribute('search-placeholder') || 'Search...';
      this._searchBox.className = this.searchable ? 'search-box show' : 'search-box';
      this._updateClasses();
    }
    _updateClasses() {
      var extra = (this.getAttribute('size') === 'sm' ? ' size-sm' : '') + (boolAttr(this, 'mono') ? ' is-mono' : '');
      if (this._open) {
        var dir = this._placement === 'up' ? ' open-up' : ' open-down';
        this._trigger.className = 'trigger is-open' + extra + dir;
        this._panel.className = 'panel' + dir;
        this._trigger.setAttribute('aria-expanded', 'true');
      } else {
        this._trigger.className = 'trigger' + extra;
        this._panel.className = 'panel';
        this._trigger.setAttribute('aria-expanded', 'false');
      }
    }
    _computePlacement() {
      var rect = this._trigger.getBoundingClientRect();
      var below = window.innerHeight - rect.bottom;
      var above = rect.top;
      this._placement = below < 180 && above > below ? 'up' : 'down';
      this._updateClasses();
    }
    _filtered() {
      var q = this._search.trim().toLowerCase();
      if (!q) return this._options;
      return this._options.filter(function (o) {
        return o.label.toLowerCase().indexOf(q) !== -1 || o.value.toLowerCase().indexOf(q) !== -1;
      });
    }
    _openPanel() {
      this._open = true;
      this._search = '';
      this._searchInput.value = '';
      this._computePlacement();
      var list = this._filtered();
      this._activeIdx = list.findIndex((o) => o.value === this._value);
      if (this._activeIdx < 0 && list.length > 0) this._activeIdx = 0;
      this._renderOptions();
      document.addEventListener('mousedown', this._onDocMouseDown);
      window.addEventListener('resize', this._onWinResize);
      if (this.searchable) {
        setTimeout(() => {
          try {
            this._searchInput.focus();
          } catch (_) {}
        }, 10);
      }
    }
    _close() {
      if (!this._open) return;
      this._open = false;
      this._updateClasses();
      document.removeEventListener('mousedown', this._onDocMouseDown);
      window.removeEventListener('resize', this._onWinResize);
    }
    _select(opt) {
      if (!opt || opt.disabled) return;
      var changed = this._value !== opt.value;
      this._value = opt.value;
      this.setAttribute('value', opt.value);
      this._renderTrigger();
      this._close();
      if (changed) emit(this, 'change', { value: opt.value, option: opt });
    }
    _onKeyDown(e) {
      var list = this._filtered();
      if (!this._open) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this._openPanel();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        this._close();
        this._trigger.focus();
      } else if (e.key === 'ArrowDown' && list.length > 0) {
        e.preventDefault();
        this._activeIdx = (this._activeIdx + 1) % list.length;
        this._renderOptions();
      } else if (e.key === 'ArrowUp' && list.length > 0) {
        e.preventDefault();
        this._activeIdx = (this._activeIdx - 1 + list.length) % list.length;
        this._renderOptions();
      } else if (e.key === 'Enter' && this._activeIdx >= 0 && list[this._activeIdx]) {
        e.preventDefault();
        this._select(list[this._activeIdx]);
        this._trigger.focus();
      }
    }
    _renderTrigger() {
      var matched = this._options.find((o) => o.value === this._value);
      if (matched) {
        this._valEl.textContent = matched.label;
        this._valEl.className = 'val';
        this._valEl.style.fontFamily = matched.fontFamily || '';
      } else {
        this._valEl.textContent = this.getAttribute('placeholder') || '';
        this._valEl.className = 'val placeholder';
        this._valEl.style.fontFamily = '';
      }
    }
    _renderOptions() {
      var list = this._filtered();
      while (this._list.firstChild) this._list.removeChild(this._list.firstChild);
      if (list.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = this.getAttribute('empty-text') || 'No matching options';
        this._list.appendChild(empty);
        return;
      }
      for (var i = 0; i < list.length; i++) {
        (function (self, opt, idx) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('role', 'option');
          var isSel = opt.value === self._value;
          btn.setAttribute('aria-selected', isSel ? 'true' : 'false');
          btn.disabled = Boolean(opt.disabled);
          btn.className = 'opt' + (isSel ? ' is-selected' : '') + (idx === self._activeIdx ? ' is-active' : '');
          var lbl = document.createElement('span');
          lbl.className = 'opt-label';
          lbl.textContent = opt.label;
          if (opt.fontFamily) lbl.style.fontFamily = opt.fontFamily;
          btn.appendChild(lbl);
          btn.appendChild(makeSvg('0 0 24 24', ['M20 6 9 17l-5-5'], 'opt-check', 2.4));
          btn.addEventListener('mouseenter', function () {
            self._activeIdx = idx;
          });
          btn.addEventListener('click', function () {
            self._select(opt);
          });
          self._list.appendChild(btn);
        })(this, list[i], i);
      }
    }
  }
  define('obox-select', OboxSelectElement);

  class OboxCheckboxElement extends HTMLElement {
    static get observedAttributes() {
      return ['checked', 'indeterminate', 'label', 'disabled'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; align-items: center; }',
          '.row { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; user-select: none; }',
          '.row.disabled { opacity: 0.45; cursor: not-allowed; }',
          '.box { width: 16px; height: 16px; border-radius: 4px; border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.22)); background: var(--wb-input-bg, rgba(0,0,0,0.2)); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; color: var(--wb-accent-fg, #fff); transition: background-color 130ms ease, border-color 130ms ease; }',
          '.box.on { background: var(--wb-accent, #3b82f6); border-color: var(--wb-accent, #3b82f6); }',
          '.lbl { font-size: 12px; color: var(--wb-text, #f4f4f5); }',
          '.ico { width: 11px; height: 11px; }',
        ].join('\n'),
      );
      this._row = document.createElement('div');
      this._row.className = 'row';
      this._box = document.createElement('span');
      this._box.className = 'box';
      this._box.setAttribute('role', 'checkbox');
      this._lbl = document.createElement('span');
      this._lbl.className = 'lbl';
      this._lbl.appendChild(document.createElement('slot'));
      this._row.appendChild(this._box);
      this._row.appendChild(this._lbl);
      this.shadowRoot.appendChild(this._row);
      this._row.addEventListener('click', () => {
        if (this.disabled) return;
        this.checked = !this.checked;
        emit(this, 'change', { checked: this.checked });
      });
    }
    get checked() {
      return boolAttr(this, 'checked');
    }
    set checked(v) {
      setBoolAttr(this, 'checked', Boolean(v));
    }
    get disabled() {
      return boolAttr(this, 'disabled');
    }
    set disabled(v) {
      setBoolAttr(this, 'disabled', Boolean(v));
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var on = this.checked;
      var ind = boolAttr(this, 'indeterminate');
      this._row.className = this.disabled ? 'row disabled' : 'row';
      this._box.className = on || ind ? 'box on' : 'box';
      this._box.setAttribute('aria-checked', ind ? 'mixed' : on ? 'true' : 'false');
      while (this._box.firstChild) this._box.removeChild(this._box.firstChild);
      if (ind) this._box.appendChild(makeSvg('0 0 24 24', ['M5 12h14'], 'ico', 2.6));
      else if (on) this._box.appendChild(makeSvg('0 0 24 24', ['M20 6 9 17l-5-5'], 'ico', 2.6));
      var lbl = this.getAttribute('label');
      if (lbl !== null) this._lbl.textContent = lbl;
    }
  }
  define('obox-checkbox', OboxCheckboxElement);

  class OboxRadioElement extends HTMLElement {
    static get observedAttributes() {
      return ['checked', 'disabled', 'variant'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; }',
          '.row { display: inline-flex; align-items: center; gap: 7px; cursor: pointer; user-select: none; font-size: 12px; color: var(--wb-text, #f4f4f5); }',
          '.row.disabled { opacity: 0.45; cursor: not-allowed; }',
          '.dot { width: 15px; height: 15px; border-radius: 999px; border: 1.5px solid var(--wb-border-strong, rgba(255,255,255,0.25)); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }',
          '.dot.on { border-color: var(--wb-accent, #3b82f6); }',
          '.dot.on::after { content: ""; width: 7px; height: 7px; border-radius: 999px; background: var(--wb-accent, #3b82f6); }',
          '.btn { border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16)); background: var(--wb-surface, rgba(255,255,255,0.04)); color: var(--wb-text-secondary, #a1a1aa); border-radius: 6px; padding: 5px 11px; font-size: 12px; font-family: inherit; cursor: pointer; }',
          '.btn.on { border-color: var(--wb-accent, #3b82f6); background: var(--wb-accent-soft, rgba(59,130,246,0.16)); color: var(--wb-accent, #3b82f6); font-weight: 500; }',
        ].join('\n'),
      );
      this._row = document.createElement('div');
      this._row.className = 'row';
      this._dot = document.createElement('span');
      this._dot.className = 'dot';
      this._lbl = document.createElement('span');
      this._lbl.appendChild(document.createElement('slot'));
      this._row.appendChild(this._dot);
      this._row.appendChild(this._lbl);
      this.shadowRoot.appendChild(this._row);
      this._row.addEventListener('click', () => {
        if (boolAttr(this, 'disabled')) return;
        this.dispatchEvent(new CustomEvent('obox-radio-select', { detail: { value: this.getAttribute('value') || '' }, bubbles: true, composed: true }));
      });
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var on = boolAttr(this, 'checked');
      var dis = boolAttr(this, 'disabled');
      var isBtn = this.getAttribute('variant') === 'button';
      if (isBtn) {
        this._dot.style.display = 'none';
        this._row.className = 'btn' + (on ? ' on' : '') + (dis ? ' disabled' : '');
      } else {
        this._dot.style.display = 'inline-flex';
        this._row.className = 'row' + (dis ? ' disabled' : '');
        this._dot.className = on ? 'dot on' : 'dot';
      }
    }
  }
  define('obox-radio', OboxRadioElement);

  class OboxRadioGroupElement extends HTMLElement {
    static get observedAttributes() {
      return ['value', 'variant', 'direction'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(this.shadowRoot, ':host { display: inline-flex; } .g { display: flex; flex-wrap: wrap; gap: 10px; } .g.vertical { flex-direction: column; gap: 8px; }');
      this._g = document.createElement('div');
      this._g.className = 'g';
      this._g.setAttribute('role', 'radiogroup');
      this._g.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._g);
      this._onSel = (e) => {
        e.stopPropagation();
        var v = e.detail ? String(e.detail.value || '') : '';
        if (v === this.value) return;
        this.value = v;
        emit(this, 'change', { value: v });
      };
    }
    get value() {
      return this.getAttribute('value') || '';
    }
    set value(v) {
      this.setAttribute('value', v == null ? '' : String(v));
      this._sync();
    }
    connectedCallback() {
      this.addEventListener('obox-radio-select', this._onSel);
      this._sync();
    }
    disconnectedCallback() {
      this.removeEventListener('obox-radio-select', this._onSel);
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      this._g.className = this.getAttribute('direction') === 'vertical' ? 'g vertical' : 'g';
      var v = this.getAttribute('variant') || 'default';
      var cur = this.value;
      var nodes = this.querySelectorAll('obox-radio');
      for (var i = 0; i < nodes.length; i++) {
        nodes[i].setAttribute('variant', v);
        if ((nodes[i].getAttribute('value') || '') === cur) nodes[i].setAttribute('checked', '');
        else nodes[i].removeAttribute('checked');
      }
    }
  }
  define('obox-radio-group', OboxRadioGroupElement);

  class OboxSwitchElement extends HTMLElement {
    static get observedAttributes() {
      return ['checked', 'label', 'description', 'disabled', 'size'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; align-items: center; }',
          '.row { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; user-select: none; }',
          '.row.disabled { opacity: 0.45; cursor: not-allowed; }',
          '.track { position: relative; width: 32px; height: 18px; border-radius: 999px; border: none; padding: 0; background: var(--wb-border-strong, rgba(255,255,255,0.2)); cursor: inherit; flex-shrink: 0; transition: background-color 150ms ease; }',
          '.track.size-sm { width: 26px; height: 15px; }',
          '.track.checked { background: var(--wb-accent, #3b82f6); }',
          '.thumb { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 999px; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,0.25); transition: transform 150ms cubic-bezier(0.16,1,0.3,1); }',
          '.track.size-sm .thumb { width: 11px; height: 11px; }',
          '.track.checked .thumb { transform: translateX(14px); }',
          '.track.size-sm.checked .thumb { transform: translateX(11px); }',
          '.text { display: flex; flex-direction: column; gap: 2px; }',
          '.label { font-size: 12px; color: var(--wb-text, #f4f4f5); }',
          '.desc { font-size: 11px; color: var(--wb-text-muted, #71717a); display: none; }',
          '.desc.show { display: block; }',
        ].join('\n'),
      );
      this._row = document.createElement('div');
      this._row.className = 'row';
      this._btn = document.createElement('button');
      this._btn.type = 'button';
      this._btn.setAttribute('role', 'switch');
      this._btn.className = 'track';
      var thumb = document.createElement('span');
      thumb.className = 'thumb';
      this._btn.appendChild(thumb);
      var textWrap = document.createElement('span');
      textWrap.className = 'text';
      this._labelEl = document.createElement('span');
      this._labelEl.className = 'label';
      this._labelEl.appendChild(document.createElement('slot'));
      this._descEl = document.createElement('span');
      this._descEl.className = 'desc';
      textWrap.appendChild(this._labelEl);
      textWrap.appendChild(this._descEl);
      this._row.appendChild(this._btn);
      this._row.appendChild(textWrap);
      this.shadowRoot.appendChild(this._row);
      this._row.addEventListener('click', () => {
        if (this.disabled) return;
        this.checked = !this.checked;
        emit(this, 'change', { checked: this.checked });
      });
    }
    get checked() {
      return boolAttr(this, 'checked');
    }
    set checked(v) {
      setBoolAttr(this, 'checked', Boolean(v));
    }
    get disabled() {
      return boolAttr(this, 'disabled');
    }
    set disabled(v) {
      setBoolAttr(this, 'disabled', Boolean(v));
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var on = this.checked;
      var sz = this.getAttribute('size') === 'sm' ? ' size-sm' : '';
      this._row.className = this.disabled ? 'row disabled' : 'row';
      this._btn.className = 'track' + sz + (on ? ' checked' : '');
      this._btn.disabled = this.disabled;
      this._btn.setAttribute('aria-checked', on ? 'true' : 'false');
      var label = this.getAttribute('label');
      if (label !== null) this._labelEl.textContent = label;
      var desc = this.getAttribute('description');
      this._descEl.textContent = desc || '';
      this._descEl.className = desc ? 'desc show' : 'desc';
    }
  }
  define('obox-switch', OboxSwitchElement);

  class OboxSliderElement extends HTMLElement {
    static get observedAttributes() {
      return ['value', 'min', 'max', 'step', 'label', 'show-value', 'disabled'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; width: 100%; }',
          '.wrap { display: flex; flex-direction: column; gap: 6px; }',
          '.head { display: none; justify-content: space-between; align-items: center; font-size: 11px; color: var(--wb-text-secondary, #a1a1aa); }',
          '.head.show { display: flex; }',
          '.val { font-family: "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; color: var(--wb-text, #f4f4f5); }',
          'input[type="range"] { width: 100%; accent-color: var(--wb-accent, #3b82f6); cursor: pointer; height: 4px; }',
          'input[type="range"]:disabled { opacity: 0.45; cursor: not-allowed; }',
        ].join('\n'),
      );
      var wrap = document.createElement('div');
      wrap.className = 'wrap';
      this._head = document.createElement('div');
      this._head.className = 'head';
      this._lbl = document.createElement('span');
      this._val = document.createElement('span');
      this._val.className = 'val';
      this._head.appendChild(this._lbl);
      this._head.appendChild(this._val);
      this._range = document.createElement('input');
      this._range.type = 'range';
      wrap.appendChild(this._head);
      wrap.appendChild(this._range);
      this.shadowRoot.appendChild(wrap);
      this._range.addEventListener('input', () => {
        var n = Number(this._range.value);
        this._val.textContent = String(n);
        emit(this, 'input', { value: n });
      });
      this._range.addEventListener('change', () => {
        var n = Number(this._range.value);
        this._val.textContent = String(n);
        emit(this, 'change', { value: n });
      });
    }
    get value() {
      return Number(this._range.value);
    }
    set value(v) {
      this._range.value = String(v);
      this._val.textContent = String(v);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      this._range.min = this.getAttribute('min') || '0';
      this._range.max = this.getAttribute('max') || '100';
      this._range.step = this.getAttribute('step') || '1';
      if (this.hasAttribute('value')) this._range.value = this.getAttribute('value') || '0';
      this._range.disabled = boolAttr(this, 'disabled');
      var lbl = this.getAttribute('label') || '';
      var showVal = boolAttr(this, 'show-value');
      this._lbl.textContent = lbl;
      this._val.textContent = showVal ? this._range.value : '';
      this._head.className = lbl || showVal ? 'head show' : 'head';
    }
  }
  define('obox-slider', OboxSliderElement);

  class OboxRateElement extends HTMLElement {
    static get observedAttributes() {
      return ['value', 'count', 'disabled', 'readonly'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._hover = 0;
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; }',
          '.stars { display: inline-flex; gap: 3px; }',
          '.star { border: none; background: transparent; padding: 0 1px; font-size: 16px; line-height: 1; color: var(--wb-border-strong, rgba(255,255,255,0.22)); cursor: pointer; transition: color 120ms ease, transform 120ms ease; }',
          '.star.on { color: #f59e0b; }',
          '.star:hover:not(:disabled) { transform: scale(1.1); }',
          '.star:disabled { cursor: default; }',
        ].join('\n'),
      );
      this._box = document.createElement('div');
      this._box.className = 'stars';
      this._box.addEventListener('mouseleave', () => {
        this._hover = 0;
        this._render();
      });
      this.shadowRoot.appendChild(this._box);
    }
    get value() {
      return Number(this.getAttribute('value')) || 0;
    }
    set value(v) {
      this.setAttribute('value', String(v || 0));
    }
    connectedCallback() {
      this._render();
    }
    attributeChangedCallback() {
      this._render();
    }
    _render() {
      while (this._box.firstChild) this._box.removeChild(this._box.firstChild);
      var count = Math.max(1, Math.min(10, Number(this.getAttribute('count')) || 5));
      var val = this._hover || this.value;
      var ro = boolAttr(this, 'disabled') || boolAttr(this, 'readonly');
      for (var i = 1; i <= count; i++) {
        (function (self, idx) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = idx <= val ? 'star on' : 'star';
          b.disabled = ro;
          b.textContent = '★';
          b.addEventListener('mouseenter', function () {
            if (!ro) {
              self._hover = idx;
              self._render();
            }
          });
          b.addEventListener('click', function () {
            if (ro) return;
            self.value = idx;
            emit(self, 'change', { value: idx });
          });
          self._box.appendChild(b);
        })(this, i);
      }
    }
  }
  define('obox-rate', OboxRateElement);

  class OboxSegmentedElement extends HTMLElement {
    static get observedAttributes() {
      return ['value', 'size', 'block', 'disabled'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._customOptions = null;
      this._options = [];
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; }',
          ':host([block]) { display: flex; width: 100%; }',
          '.bar { display: inline-flex; align-items: center; gap: 2px; padding: 2px; width: 100%; border-radius: 6px; background: var(--wb-bg, rgba(0,0,0,0.2)); border: 1px solid var(--wb-border, rgba(255,255,255,0.1)); }',
          '.seg { flex: 1; border: none; border-radius: 4px; padding: 4px 10px; font-family: inherit; font-size: 11.5px; font-weight: 500; background: transparent; color: var(--wb-text-secondary, #a1a1aa); cursor: pointer; white-space: nowrap; transition: background-color 140ms ease, color 140ms ease; }',
          '.seg.size-sm { padding: 3px 8px; font-size: 11px; }',
          '.seg:hover:not(:disabled) { color: var(--wb-text, #f4f4f5); }',
          '.seg.active { background: var(--wb-accent, #3b82f6); color: var(--wb-accent-fg, #fff); }',
          '.seg:disabled { opacity: 0.45; cursor: not-allowed; }',
        ].join('\n'),
      );
      this._bar = document.createElement('div');
      this._bar.className = 'bar';
      this._bar.setAttribute('role', 'radiogroup');
      this.shadowRoot.appendChild(this._bar);
    }
    get value() {
      return this.getAttribute('value') || '';
    }
    set value(v) {
      this.setAttribute('value', v == null ? '' : String(v));
      this._render();
    }
    get options() {
      return this._options.slice();
    }
    set options(list) {
      this._customOptions = Array.isArray(list) ? list : null;
      this._syncOptions();
    }
    connectedCallback() {
      this._observer = new MutationObserver(() => this._syncOptions());
      this._observer.observe(this, { childList: true, subtree: true, characterData: true });
      this._syncOptions();
    }
    disconnectedCallback() {
      if (this._observer) {
        this._observer.disconnect();
        this._observer = null;
      }
    }
    attributeChangedCallback() {
      this._render();
    }
    _syncOptions() {
      if (this._customOptions) {
        this._options = this._customOptions.map(function (o) {
          return typeof o === 'string' ? { value: o, label: o } : { value: String(o.value), label: String(o.label || o.value), disabled: Boolean(o.disabled) };
        });
      } else {
        var arr = [];
        var nodes = this.querySelectorAll('option');
        for (var i = 0; i < nodes.length; i++) {
          var v = nodes[i].hasAttribute('value') ? nodes[i].getAttribute('value') : (nodes[i].textContent || '').trim();
          arr.push({ value: String(v || ''), label: (nodes[i].textContent || '').trim() || String(v || ''), disabled: nodes[i].hasAttribute('disabled') });
        }
        this._options = arr;
      }
      this._render();
    }
    _render() {
      while (this._bar.firstChild) this._bar.removeChild(this._bar.firstChild);
      var cur = this.value;
      var disAll = boolAttr(this, 'disabled');
      var sz = this.getAttribute('size') === 'sm' ? ' size-sm' : '';
      for (var i = 0; i < this._options.length; i++) {
        (function (self, opt) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'seg' + sz + (opt.value === cur ? ' active' : '');
          b.disabled = disAll || Boolean(opt.disabled);
          b.textContent = opt.label;
          b.addEventListener('click', function () {
            if (b.disabled || opt.value === self.value) return;
            self.value = opt.value;
            emit(self, 'change', { value: opt.value, option: opt });
          });
          self._bar.appendChild(b);
        })(this, this._options[i]);
      }
    }
  }
  define('obox-segmented', OboxSegmentedElement);

  class OboxFormItemElement extends HTMLElement {
    static get observedAttributes() {
      return ['label', 'required', 'hint', 'error', 'layout'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; width: 100%; }',
          '.fi { display: flex; flex-direction: column; gap: 5px; }',
          '.fi.horizontal { flex-direction: row; align-items: flex-start; gap: 12px; }',
          '.lbl { font-size: 12px; font-weight: 500; color: var(--wb-text, #f4f4f5); display: none; }',
          '.lbl.show { display: inline-flex; align-items: center; gap: 4px; }',
          '.fi.horizontal .lbl { width: 120px; flex-shrink: 0; padding-top: 6px; }',
          '.req { color: #f87171; }',
          '.ctrl { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }',
          '.msg { font-size: 11px; display: none; }',
          '.msg.show { display: block; }',
          '.msg.hint { color: var(--wb-text-muted, #71717a); }',
          '.msg.error { color: #f87171; }',
        ].join('\n'),
      );
      this._fi = document.createElement('div');
      this._fi.className = 'fi';
      this._lbl = document.createElement('div');
      this._lbl.className = 'lbl';
      this._req = document.createElement('span');
      this._req.className = 'req';
      this._req.textContent = '*';
      this._lblText = document.createElement('span');
      this._lbl.appendChild(this._req);
      this._lbl.appendChild(this._lblText);
      var ctrl = document.createElement('div');
      ctrl.className = 'ctrl';
      ctrl.appendChild(document.createElement('slot'));
      this._msg = document.createElement('div');
      this._msg.className = 'msg';
      ctrl.appendChild(this._msg);
      this._fi.appendChild(this._lbl);
      this._fi.appendChild(ctrl);
      this.shadowRoot.appendChild(this._fi);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      this._fi.className = this.getAttribute('layout') === 'horizontal' ? 'fi horizontal' : 'fi';
      var lbl = this.getAttribute('label') || '';
      this._lblText.textContent = lbl;
      this._lbl.className = lbl ? 'lbl show' : 'lbl';
      this._req.style.display = boolAttr(this, 'required') ? 'inline' : 'none';
      var err = this.getAttribute('error') || '';
      var hint = this.getAttribute('hint') || '';
      this._msg.textContent = err || hint;
      this._msg.className = err ? 'msg error show' : hint ? 'msg hint show' : 'msg';
    }
  }
  define('obox-form-item', OboxFormItemElement);

  /* ======================================================================== */
  /*  CATEGORY 5: DATA DISPLAY (Card, Badge, Tag, Avatar, Collapse,           */
  /*              Descriptions, Empty, List, Popover, Statistic, Table,       */
  /*              Timeline, Tooltip)                                          */
  /* ======================================================================== */

  class OboxCardElement extends HTMLElement {
    static get observedAttributes() {
      return ['title', 'subtitle', 'padding', 'hoverable', 'bordered'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; }',
          '.card { border-radius: 8px; overflow: visible; border: 1px solid var(--wb-border, rgba(255,255,255,0.1)); background: var(--wb-surface, rgba(255,255,255,0.04)); color: var(--wb-text, #f4f4f5); transition: border-color 140ms ease, background-color 140ms ease; }',
          '.card.no-border { border-color: transparent; }',
          '.card.hoverable:hover { border-color: var(--wb-border-strong, rgba(255,255,255,0.22)); }',
          '.header { display: none; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border-radius: 8px 8px 0 0; border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.08)); }',
          '.header.show { display: flex; }',
          '.titles { min-width: 0; display: flex; flex-direction: column; gap: 2px; }',
          '.title { font-size: 13px; font-weight: 600; color: var(--wb-text, #f4f4f5); }',
          '.subtitle { font-size: 11px; color: var(--wb-text-muted, #71717a); }',
          '.actions { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }',
          '.body.pad-none { padding: 0; }',
          '.body.pad-sm { padding: 10px 12px; }',
          '.body.pad-md { padding: 14px; }',
          '.body.pad-lg { padding: 18px; }',
          '.footer { display: none; padding: 10px 14px; border-top: 1px solid var(--wb-border, rgba(255,255,255,0.08)); }',
          '.footer.show { display: block; }',
        ].join('\n'),
      );
      this._card = document.createElement('section');
      this._card.className = 'card';
      this._header = document.createElement('header');
      this._header.className = 'header';
      var titles = document.createElement('div');
      titles.className = 'titles';
      this._titleEl = document.createElement('div');
      this._titleEl.className = 'title';
      this._subEl = document.createElement('div');
      this._subEl.className = 'subtitle';
      titles.appendChild(this._titleEl);
      titles.appendChild(this._subEl);
      var actions = document.createElement('div');
      actions.className = 'actions';
      var actSlot = document.createElement('slot');
      actSlot.name = 'actions';
      actions.appendChild(actSlot);
      this._header.appendChild(titles);
      this._header.appendChild(actions);

      this._body = document.createElement('div');
      this._body.className = 'body pad-md';
      this._body.appendChild(document.createElement('slot'));

      this._footer = document.createElement('footer');
      this._footer.className = 'footer';
      var footSlot = document.createElement('slot');
      footSlot.name = 'footer';
      this._footer.appendChild(footSlot);

      this._card.appendChild(this._header);
      this._card.appendChild(this._body);
      this._card.appendChild(this._footer);
      this.shadowRoot.appendChild(this._card);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var title = this.getAttribute('title') || '';
      var sub = this.getAttribute('subtitle') || '';
      this._titleEl.textContent = title;
      this._subEl.textContent = sub;
      this._subEl.style.display = sub ? 'block' : 'none';
      var hasAct = Boolean(this.querySelector('[slot="actions"]'));
      var hasFoot = Boolean(this.querySelector('[slot="footer"]'));
      this._header.className = title || sub || hasAct ? 'header show' : 'header';
      this._footer.className = hasFoot ? 'footer show' : 'footer';
      var pad = this.getAttribute('padding') || 'md';
      if (['none', 'sm', 'md', 'lg'].indexOf(pad) === -1) pad = 'md';
      this._body.className = 'body pad-' + pad;
      var noBorder = this.getAttribute('bordered') === 'false';
      this._card.className = 'card' + (noBorder ? ' no-border' : '') + (boolAttr(this, 'hoverable') ? ' hoverable' : '');
    }
  }
  define('obox-card', OboxCardElement);

  class OboxBadgeElement extends HTMLElement {
    static get observedAttributes() {
      return ['tone', 'count', 'dot', 'overflow-count', 'status', 'text'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; vertical-align: middle; align-items: center; }',
          '.badge { display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; border-radius: 5px; font-size: 11px; font-weight: 500; line-height: 1.35; border: 1px solid transparent; white-space: nowrap; }',
          '.tone-neutral { background: var(--wb-surface, rgba(255,255,255,0.06)); border-color: var(--wb-border-strong, rgba(255,255,255,0.14)); color: var(--wb-text-secondary, #a1a1aa); }',
          '.tone-accent { background: var(--wb-accent-soft, rgba(59,130,246,0.15)); border-color: var(--wb-accent, #3b82f6); color: var(--wb-accent, #3b82f6); }',
          '.tone-success { background: rgba(16,185,129,0.12); border-color: rgba(16,185,129,0.35); color: #34d399; }',
          '.tone-warning { background: rgba(245,158,11,0.12); border-color: rgba(245,158,11,0.35); color: #fbbf24; }',
          '.tone-danger { background: rgba(239,68,68,0.12); border-color: rgba(239,68,68,0.35); color: #f87171; }',
          '.status-row { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--wb-text-secondary, #d4d4d8); }',
          '.sdot { width: 7px; height: 7px; border-radius: 999px; flex-shrink: 0; background: #71717a; }',
          '.sdot.s-success { background: #22c55e; }',
          '.sdot.s-processing { background: var(--wb-accent, #3b82f6); }',
          '.sdot.s-warning { background: #f59e0b; }',
          '.sdot.s-error { background: #ef4444; }',
          '.cnt { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; font-size: 10px; font-family: "JetBrains Mono", ui-monospace, monospace; background: var(--wb-accent, #3b82f6); color: var(--wb-accent-fg, #fff); }',
        ].join('\n'),
      );
      this._el = document.createElement('span');
      this._el.className = 'badge tone-neutral';
      this._el.appendChild(document.createElement('slot'));
      this._statusRow = document.createElement('span');
      this._statusRow.className = 'status-row';
      this._statusRow.style.display = 'none';
      this._sdot = document.createElement('span');
      this._sdot.className = 'sdot';
      this._stext = document.createElement('span');
      this._statusRow.appendChild(this._sdot);
      this._statusRow.appendChild(this._stext);
      this._cnt = document.createElement('span');
      this._cnt.className = 'cnt';
      this._cnt.style.display = 'none';
      this.shadowRoot.appendChild(this._el);
      this.shadowRoot.appendChild(this._statusRow);
      this.shadowRoot.appendChild(this._cnt);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var st = this.getAttribute('status');
      var cnt = this.getAttribute('count');
      if (st) {
        this._el.style.display = 'none';
        this._cnt.style.display = 'none';
        this._statusRow.style.display = 'inline-flex';
        this._sdot.className = 'sdot s-' + st;
        this._stext.textContent = this.getAttribute('text') || this.textContent || '';
        return;
      }
      if (cnt !== null) {
        var n = Number(cnt);
        var max = Number(this.getAttribute('overflow-count')) || 99;
        this._el.style.display = 'none';
        this._statusRow.style.display = 'none';
        this._cnt.style.display = n > 0 ? 'inline-flex' : 'none';
        this._cnt.textContent = n > max ? max + '+' : String(n);
        return;
      }
      this._statusRow.style.display = 'none';
      this._cnt.style.display = 'none';
      this._el.style.display = 'inline-flex';
      var tone = this.getAttribute('tone') || 'neutral';
      if (['neutral', 'accent', 'success', 'warning', 'danger'].indexOf(tone) === -1) tone = 'neutral';
      this._el.className = 'badge tone-' + tone;
    }
  }
  define('obox-badge', OboxBadgeElement);

  class OboxTagElement extends HTMLElement {
    static get observedAttributes() {
      return ['tone', 'closable', 'bordered'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; vertical-align: middle; }',
          '.tag { display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; border-radius: 5px; font-size: 11px; font-weight: 500; line-height: 1.35; border: 1px solid transparent; white-space: nowrap; }',
          '.tone-neutral { background: var(--wb-surface, rgba(255,255,255,0.06)); border-color: var(--wb-border-strong, rgba(255,255,255,0.14)); color: var(--wb-text-secondary, #a1a1aa); }',
          '.tone-accent { background: var(--wb-accent-soft, rgba(59,130,246,0.15)); border-color: var(--wb-accent, #3b82f6); color: var(--wb-accent, #3b82f6); }',
          '.tone-success { background: rgba(16,185,129,0.12); border-color: rgba(16,185,129,0.35); color: #34d399; }',
          '.tone-warning { background: rgba(245,158,11,0.12); border-color: rgba(245,158,11,0.35); color: #fbbf24; }',
          '.tone-danger { background: rgba(239,68,68,0.12); border-color: rgba(239,68,68,0.35); color: #f87171; }',
          '.tag.no-border { border-color: transparent; }',
          '.x { display: none; border: none; background: transparent; color: currentColor; opacity: 0.7; cursor: pointer; padding: 0; font-size: 12px; line-height: 1; }',
          '.x.show { display: inline-flex; }',
          '.x:hover { opacity: 1; }',
        ].join('\n'),
      );
      this._el = document.createElement('span');
      this._el.className = 'tag tone-neutral';
      this._el.appendChild(document.createElement('slot'));
      this._x = document.createElement('button');
      this._x.type = 'button';
      this._x.className = 'x';
      this._x.setAttribute('aria-label', 'Close');
      this._x.textContent = '×';
      this._x.addEventListener('click', (e) => {
        e.stopPropagation();
        emit(this, 'close', {});
      });
      this._el.appendChild(this._x);
      this.shadowRoot.appendChild(this._el);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var tone = this.getAttribute('tone') || 'neutral';
      if (['neutral', 'accent', 'success', 'warning', 'danger'].indexOf(tone) === -1) tone = 'neutral';
      this._el.className = 'tag tone-' + tone + (this.getAttribute('bordered') === 'false' ? ' no-border' : '');
      this._x.className = boolAttr(this, 'closable') ? 'x show' : 'x';
    }
  }
  define('obox-tag', OboxTagElement);

  class OboxAvatarElement extends HTMLElement {
    static get observedAttributes() {
      return ['src', 'alt', 'text', 'size', 'shape'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; vertical-align: middle; }',
          '.av { display: inline-flex; align-items: center; justify-content: center; overflow: hidden; background: var(--wb-accent-soft, rgba(59,130,246,0.16)); color: var(--wb-accent, #3b82f6); border: 1px solid var(--wb-border, rgba(255,255,255,0.12)); font-weight: 600; flex-shrink: 0; }',
          '.av.s-xs { width: 22px; height: 22px; font-size: 10px; }',
          '.av.s-sm { width: 28px; height: 28px; font-size: 11px; }',
          '.av.s-md { width: 36px; height: 36px; font-size: 13px; }',
          '.av.s-lg { width: 46px; height: 46px; font-size: 16px; }',
          '.av.sh-circle { border-radius: 999px; }',
          '.av.sh-square { border-radius: 7px; }',
          'img { width: 100%; height: 100%; object-fit: cover; display: block; }',
        ].join('\n'),
      );
      this._av = document.createElement('span');
      this._av.className = 'av s-md sh-circle';
      this._img = document.createElement('img');
      this._img.style.display = 'none';
      this._txt = document.createElement('span');
      this._txt.appendChild(document.createElement('slot'));
      this._av.appendChild(this._img);
      this._av.appendChild(this._txt);
      this.shadowRoot.appendChild(this._av);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var sz = this.getAttribute('size') || 'md';
      var sh = this.getAttribute('shape') === 'square' ? 'square' : 'circle';
      this._av.className = 'av s-' + sz + ' sh-' + sh;
      var src = this.getAttribute('src');
      if (src) {
        this._img.src = src;
        this._img.alt = this.getAttribute('alt') || '';
        this._img.style.display = 'block';
        this._txt.style.display = 'none';
      } else {
        this._img.style.display = 'none';
        this._txt.style.display = 'inline';
        var t = this.getAttribute('text');
        if (t !== null) this._txt.textContent = t.slice(0, 2).toUpperCase();
      }
    }
  }
  define('obox-avatar', OboxAvatarElement);

  class OboxCollapsePanelElement extends HTMLElement {
    static get observedAttributes() {
      return ['header', 'extra', 'open', 'disabled'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.1)); }',
          ':host(:last-child) { border-bottom: none; }',
          '.hd { width: 100%; border: none; background: transparent; padding: 10px 14px; display: flex; align-items: center; justify-content: space-between; gap: 8px; cursor: pointer; font-family: inherit; color: var(--wb-text, #f4f4f5); text-align: left; }',
          '.hd:hover:not(:disabled) { background: var(--wb-surface-hover, rgba(255,255,255,0.05)); }',
          '.hd:disabled { opacity: 0.45; cursor: not-allowed; }',
          '.left { display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 500; min-width: 0; }',
          '.chev { width: 14px; height: 14px; color: var(--wb-text-muted, #71717a); transition: transform 150ms ease; flex-shrink: 0; }',
          '.hd.open .chev { transform: rotate(90deg); }',
          '.extra { font-size: 11px; color: var(--wb-text-muted, #71717a); }',
          '.body { display: none; padding: 10px 14px 14px 36px; font-size: 12px; color: var(--wb-text-secondary, #d4d4d8); border-top: 1px solid var(--wb-border, rgba(255,255,255,0.06)); }',
          '.body.open { display: block; }',
        ].join('\n'),
      );
      this._hd = document.createElement('button');
      this._hd.type = 'button';
      this._hd.className = 'hd';
      var left = document.createElement('span');
      left.className = 'left';
      left.appendChild(makeSvg('0 0 24 24', ['m9 18 6-6-6-6'], 'chev', 2));
      this._title = document.createElement('span');
      left.appendChild(this._title);
      this._extra = document.createElement('span');
      this._extra.className = 'extra';
      this._hd.appendChild(left);
      this._hd.appendChild(this._extra);
      this._body = document.createElement('div');
      this._body.className = 'body';
      this._body.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._hd);
      this.shadowRoot.appendChild(this._body);
      this._hd.addEventListener('click', () => {
        if (boolAttr(this, 'disabled')) return;
        this.open = !this.open;
        this.dispatchEvent(new CustomEvent('obox-panel-toggle', { detail: { open: this.open, panel: this }, bubbles: true, composed: true }));
        emit(this, 'change', { open: this.open });
      });
    }
    get open() {
      return boolAttr(this, 'open');
    }
    set open(v) {
      setBoolAttr(this, 'open', Boolean(v));
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var o = this.open;
      this._hd.disabled = boolAttr(this, 'disabled');
      this._hd.className = o ? 'hd open' : 'hd';
      this._body.className = o ? 'body open' : 'body';
      this._title.textContent = this.getAttribute('header') || '';
      this._extra.textContent = this.getAttribute('extra') || '';
    }
  }
  define('obox-collapse-panel', OboxCollapsePanelElement);

  class OboxCollapseElement extends HTMLElement {
    static get observedAttributes() {
      return ['accordion'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(this.shadowRoot, ':host { display: block; border-radius: 8px; overflow: hidden; border: 1px solid var(--wb-border, rgba(255,255,255,0.1)); background: var(--wb-surface, rgba(255,255,255,0.04)); }');
      this.shadowRoot.appendChild(document.createElement('slot'));
      this._onToggle = (e) => {
        if (!boolAttr(this, 'accordion') || !e.detail || !e.detail.open) return;
        var panels = this.querySelectorAll('obox-collapse-panel');
        for (var i = 0; i < panels.length; i++) {
          if (panels[i] !== e.detail.panel) panels[i].removeAttribute('open');
        }
      };
    }
    connectedCallback() {
      this.addEventListener('obox-panel-toggle', this._onToggle);
    }
    disconnectedCallback() {
      this.removeEventListener('obox-panel-toggle', this._onToggle);
    }
  }
  define('obox-collapse', OboxCollapseElement);

  class OboxDescriptionsItemElement extends HTMLElement {
    static get observedAttributes() {
      return ['label', 'mono'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; min-width: 0; }',
          '.cell { display: flex; flex-direction: column; gap: 3px; padding: 8px 10px; border-radius: 6px; background: var(--wb-bg, rgba(0,0,0,0.18)); border: 1px solid var(--wb-border, rgba(255,255,255,0.08)); }',
          '.k { font-size: 11px; color: var(--wb-text-muted, #71717a); }',
          '.v { font-size: 12px; color: var(--wb-text, #f4f4f5); word-break: break-all; }',
          '.v.mono { font-family: "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; }',
        ].join('\n'),
      );
      var cell = document.createElement('div');
      cell.className = 'cell';
      this._k = document.createElement('div');
      this._k.className = 'k';
      this._v = document.createElement('div');
      this._v.className = 'v';
      this._v.appendChild(document.createElement('slot'));
      cell.appendChild(this._k);
      cell.appendChild(this._v);
      this.shadowRoot.appendChild(cell);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      this._k.textContent = this.getAttribute('label') || '';
      this._v.className = boolAttr(this, 'mono') ? 'v mono' : 'v';
    }
  }
  define('obox-descriptions-item', OboxDescriptionsItemElement);

  class OboxDescriptionsElement extends HTMLElement {
    static get observedAttributes() {
      return ['title', 'columns'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; width: 100%; }',
          '.title { font-size: 12.5px; font-weight: 600; color: var(--wb-text, #f4f4f5); margin-bottom: 8px; display: none; }',
          '.title.show { display: block; }',
          '.grid { display: grid; gap: 8px; }',
        ].join('\n'),
      );
      this._title = document.createElement('div');
      this._title.className = 'title';
      this._grid = document.createElement('div');
      this._grid.className = 'grid';
      this._grid.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(this._title);
      this.shadowRoot.appendChild(this._grid);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var t = this.getAttribute('title') || '';
      this._title.textContent = t;
      this._title.className = t ? 'title show' : 'title';
      var cols = Math.max(1, Math.min(4, Number(this.getAttribute('columns')) || 2));
      this._grid.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
    }
  }
  define('obox-descriptions', OboxDescriptionsElement);

  class OboxEmptyElement extends HTMLElement {
    static get observedAttributes() {
      return ['title', 'description', 'compact'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; width: 100%; }',
          '.empty { border-radius: 8px; border: 1px dashed var(--wb-border, rgba(255,255,255,0.14)); background: var(--wb-surface, rgba(255,255,255,0.02)); padding: 32px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; }',
          '.empty.compact { padding: 18px 14px; }',
          '.ico { color: var(--wb-text-muted, #71717a); opacity: 0.7; }',
          '.title { font-size: 13px; font-weight: 500; color: var(--wb-text, #f4f4f5); }',
          '.desc { font-size: 12px; color: var(--wb-text-muted, #71717a); max-width: 420px; line-height: 1.5; }',
          '.acts { margin-top: 4px; display: inline-flex; gap: 8px; }',
        ].join('\n'),
      );
      this._box = document.createElement('div');
      this._box.className = 'empty';
      var ico = document.createElement('div');
      ico.className = 'ico';
      var icoSlot = document.createElement('slot');
      icoSlot.name = 'icon';
      ico.appendChild(icoSlot);
      this._title = document.createElement('div');
      this._title.className = 'title';
      this._desc = document.createElement('div');
      this._desc.className = 'desc';
      var acts = document.createElement('div');
      acts.className = 'acts';
      acts.appendChild(document.createElement('slot'));
      this._box.appendChild(ico);
      this._box.appendChild(this._title);
      this._box.appendChild(this._desc);
      this._box.appendChild(acts);
      this.shadowRoot.appendChild(this._box);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      this._box.className = boolAttr(this, 'compact') ? 'empty compact' : 'empty';
      var t = this.getAttribute('title') || '';
      var d = this.getAttribute('description') || '';
      this._title.textContent = t;
      this._title.style.display = t ? 'block' : 'none';
      this._desc.textContent = d;
      this._desc.style.display = d ? 'block' : 'none';
    }
  }
  define('obox-empty', OboxEmptyElement);

  class OboxListItemElement extends HTMLElement {
    static get observedAttributes() {
      return ['title', 'description'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.08)); }',
          ':host(:last-child) { border-bottom: none; }',
          '.row { padding: 10px 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px; transition: background-color 120ms ease; }',
          '.row:hover { background: var(--wb-surface-hover, rgba(255,255,255,0.04)); }',
          '.main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }',
          '.title { font-size: 12.5px; font-weight: 500; color: var(--wb-text, #f4f4f5); }',
          '.desc { font-size: 11.5px; color: var(--wb-text-secondary, #a1a1aa); }',
          '.extra { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }',
        ].join('\n'),
      );
      var row = document.createElement('div');
      row.className = 'row';
      var main = document.createElement('div');
      main.className = 'main';
      this._title = document.createElement('div');
      this._title.className = 'title';
      this._desc = document.createElement('div');
      this._desc.className = 'desc';
      main.appendChild(this._title);
      main.appendChild(this._desc);
      main.appendChild(document.createElement('slot'));
      var extra = document.createElement('div');
      extra.className = 'extra';
      var exSlot = document.createElement('slot');
      exSlot.name = 'extra';
      extra.appendChild(exSlot);
      row.appendChild(main);
      row.appendChild(extra);
      this.shadowRoot.appendChild(row);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var t = this.getAttribute('title') || '';
      var d = this.getAttribute('description') || '';
      this._title.textContent = t;
      this._title.style.display = t ? 'block' : 'none';
      this._desc.textContent = d;
      this._desc.style.display = d ? 'block' : 'none';
    }
  }
  define('obox-list-item', OboxListItemElement);

  class OboxListElement extends HTMLElement {
    static get observedAttributes() {
      return ['bordered'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        ':host { display: block; border-radius: 8px; overflow: hidden; background: var(--wb-surface, rgba(255,255,255,0.03)); border: 1px solid var(--wb-border, rgba(255,255,255,0.1)); } :host([bordered="false"]) { border-color: transparent; background: transparent; }',
      );
      this.shadowRoot.appendChild(document.createElement('slot'));
    }
  }
  define('obox-list', OboxListElement);

  class OboxPopoverElement extends HTMLElement {
    static get observedAttributes() {
      return ['title', 'content', 'trigger', 'placement'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._open = false;
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-block; position: relative; }',
          '.pop { display: none; position: absolute; z-index: 70; min-width: 200px; max-width: 320px; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16)); background: var(--wb-surface-elevated, #1f1f24); color: var(--wb-text, #f4f4f5); box-shadow: 0 12px 28px -8px rgba(0,0,0,0.45); font-size: 12px; }',
          '.pop.open { display: block; }',
          '.pop.p-top { bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%); }',
          '.pop.p-bottom { top: calc(100% + 6px); left: 50%; transform: translateX(-50%); }',
          '.pop.p-left { right: calc(100% + 6px); top: 50%; transform: translateY(-50%); }',
          '.pop.p-right { left: calc(100% + 6px); top: 50%; transform: translateY(-50%); }',
          '.pt { font-weight: 600; margin-bottom: 4px; font-size: 12px; }',
          '.pc { color: var(--wb-text-secondary, #d4d4d8); line-height: 1.5; }',
        ].join('\n'),
      );
      this._trig = document.createElement('span');
      this._trig.appendChild(document.createElement('slot'));
      this._pop = document.createElement('div');
      this._pop.className = 'pop p-top';
      this._pt = document.createElement('div');
      this._pt.className = 'pt';
      this._pc = document.createElement('div');
      this._pc.className = 'pc';
      var cSlot = document.createElement('slot');
      cSlot.name = 'content';
      this._pc.appendChild(cSlot);
      this._pop.appendChild(this._pt);
      this._pop.appendChild(this._pc);
      this.shadowRoot.appendChild(this._trig);
      this.shadowRoot.appendChild(this._pop);

      this._trig.addEventListener('click', () => {
        if (this.getAttribute('trigger') === 'hover') return;
        this._setOpen(!this._open);
      });
      this.addEventListener('mouseenter', () => {
        if (this.getAttribute('trigger') === 'hover') this._setOpen(true);
      });
      this.addEventListener('mouseleave', () => {
        if (this.getAttribute('trigger') === 'hover') this._setOpen(false);
      });
      this._onDocClick = (e) => {
        if (!this._open) return;
        var path = typeof e.composedPath === 'function' ? e.composedPath() : [];
        if (path.indexOf(this) === -1) this._setOpen(false);
      };
    }
    connectedCallback() {
      this._sync();
    }
    disconnectedCallback() {
      document.removeEventListener('mousedown', this._onDocClick);
    }
    attributeChangedCallback() {
      this._sync();
    }
    _setOpen(next) {
      this._open = Boolean(next);
      this._sync();
      if (this._open) document.addEventListener('mousedown', this._onDocClick);
      else document.removeEventListener('mousedown', this._onDocClick);
    }
    _sync() {
      var p = this.getAttribute('placement') || 'top';
      if (['top', 'bottom', 'left', 'right'].indexOf(p) === -1) p = 'top';
      this._pop.className = 'pop p-' + p + (this._open ? ' open' : '');
      var t = this.getAttribute('title') || '';
      this._pt.textContent = t;
      this._pt.style.display = t ? 'block' : 'none';
      var c = this.getAttribute('content');
      if (c !== null && !this.querySelector('[slot="content"]')) this._pc.textContent = c;
    }
  }
  define('obox-popover', OboxPopoverElement);

  class OboxStatisticElement extends HTMLElement {
    static get observedAttributes() {
      return ['title', 'value', 'prefix', 'suffix', 'trend'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; }',
          '.box { padding: 10px 14px; border-radius: 8px; border: 1px solid var(--wb-border, rgba(255,255,255,0.1)); background: var(--wb-surface, rgba(255,255,255,0.04)); display: flex; flex-direction: column; gap: 3px; }',
          '.t { font-size: 11px; color: var(--wb-text-muted, #71717a); }',
          '.v-row { display: flex; align-items: baseline; gap: 4px; font-family: "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; font-size: 15px; font-weight: 600; color: var(--wb-text, #f4f4f5); min-width: 0; }',
          '.v-row.up { color: #34d399; }',
          '.v-row.down { color: #f87171; }',
          '.val { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
          '.fix { font-size: 12px; font-weight: 500; color: var(--wb-text-secondary, #a1a1aa); }',
        ].join('\n'),
      );
      var box = document.createElement('div');
      box.className = 'box';
      this._t = document.createElement('div');
      this._t.className = 't';
      this._vrow = document.createElement('div');
      this._vrow.className = 'v-row';
      this._pre = document.createElement('span');
      this._pre.className = 'fix';
      this._val = document.createElement('span');
      this._val.className = 'val';
      this._suf = document.createElement('span');
      this._suf.className = 'fix';
      this._vrow.appendChild(this._pre);
      this._vrow.appendChild(this._val);
      this._vrow.appendChild(this._suf);
      box.appendChild(this._t);
      box.appendChild(this._vrow);
      this.shadowRoot.appendChild(box);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      this._t.textContent = this.getAttribute('title') || '';
      this._pre.textContent = this.getAttribute('prefix') || '';
      this._val.textContent = this.getAttribute('value') || '—';
      this._suf.textContent = this.getAttribute('suffix') || '';
      var tr = this.getAttribute('trend') || '';
      this._vrow.className = tr === 'up' ? 'v-row up' : tr === 'down' ? 'v-row down' : 'v-row';
    }
  }
  define('obox-statistic', OboxStatisticElement);

  class OboxTableElement extends HTMLElement {
    static get observedAttributes() {
      return ['empty-text', 'compact'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._columns = [];
      this._data = [];
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; width: 100%; }',
          '.wrap { width: 100%; overflow: auto; border-radius: 8px; border: 1px solid var(--wb-border, rgba(255,255,255,0.1)); background: var(--wb-bg, rgba(0,0,0,0.12)); }',
          'table { width: 100%; border-collapse: collapse; font-size: 12px; text-align: left; }',
          'th { position: sticky; top: 0; background: var(--wb-surface, rgba(255,255,255,0.05)); color: var(--wb-text-muted, #71717a); font-size: 11px; font-weight: 600; padding: 8px 12px; border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.1)); white-space: nowrap; }',
          'td { padding: 8px 12px; color: var(--wb-text, #f4f4f5); border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.06)); }',
          'tr:last-child td { border-bottom: none; }',
          'tbody tr:hover td { background: var(--wb-surface-hover, rgba(255,255,255,0.04)); }',
          '.compact th, .compact td { padding: 6px 10px; font-size: 11.5px; }',
          '.mono { font-family: "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; }',
          '.empty { padding: 24px; text-align: center; font-size: 12px; color: var(--wb-text-muted, #71717a); }',
        ].join('\n'),
      );
      this._wrap = document.createElement('div');
      this._wrap.className = 'wrap';
      this.shadowRoot.appendChild(this._wrap);
    }
    get columns() {
      return this._columns;
    }
    set columns(cols) {
      this._columns = Array.isArray(cols) ? cols : [];
      this._render();
    }
    get dataSource() {
      return this._data;
    }
    set dataSource(rows) {
      this._data = Array.isArray(rows) ? rows : [];
      this._render();
    }
    connectedCallback() {
      this._render();
    }
    attributeChangedCallback() {
      this._render();
    }
    _render() {
      while (this._wrap.firstChild) this._wrap.removeChild(this._wrap.firstChild);
      this._wrap.className = boolAttr(this, 'compact') ? 'wrap compact' : 'wrap';
      if (this._columns.length === 0) return;
      var tbl = document.createElement('table');
      var thead = document.createElement('thead');
      var hr = document.createElement('tr');
      for (var i = 0; i < this._columns.length; i++) {
        var th = document.createElement('th');
        th.textContent = String(this._columns[i].title || this._columns[i].key || '');
        if (this._columns[i].align) th.style.textAlign = this._columns[i].align;
        hr.appendChild(th);
      }
      thead.appendChild(hr);
      tbl.appendChild(thead);

      var tbody = document.createElement('tbody');
      if (this._data.length === 0) {
        var er = document.createElement('tr');
        var ed = document.createElement('td');
        ed.colSpan = this._columns.length;
        ed.className = 'empty';
        ed.textContent = this.getAttribute('empty-text') || 'No data';
        er.appendChild(ed);
        tbody.appendChild(er);
      } else {
        for (var r = 0; r < this._data.length; r++) {
          (function (self, row, rowIdx) {
            var tr = document.createElement('tr');
            tr.style.cursor = 'pointer';
            tr.addEventListener('click', function () {
              emit(self, 'row-click', { record: row, index: rowIdx });
            });
            for (var c = 0; c < self._columns.length; c++) {
              var col = self._columns[c];
              var td = document.createElement('td');
              var key = col.dataIndex || col.key;
              var val = row && key ? row[key] : '';
              td.textContent = val == null ? '' : String(val);
              if (col.mono) td.className = 'mono';
              if (col.align) td.style.textAlign = col.align;
              tr.appendChild(td);
            }
            tbody.appendChild(tr);
          })(this, this._data[r], r);
        }
      }
      tbl.appendChild(tbody);
      this._wrap.appendChild(tbl);
    }
  }
  define('obox-table', OboxTableElement);

  class OboxTimelineItemElement extends HTMLElement {
    static get observedAttributes() {
      return ['tone', 'time'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: flex; gap: 10px; position: relative; padding-bottom: 14px; }',
          ':host(:last-child) { padding-bottom: 0; }',
          ':host(:last-child) .line { display: none; }',
          '.rail { display: flex; flex-direction: column; align-items: center; width: 14px; flex-shrink: 0; }',
          '.dot { width: 9px; height: 9px; border-radius: 999px; margin-top: 4px; background: var(--wb-accent, #3b82f6); }',
          '.dot.t-success { background: #22c55e; }',
          '.dot.t-warning { background: #f59e0b; }',
          '.dot.t-danger { background: #ef4444; }',
          '.dot.t-neutral { background: var(--wb-text-muted, #71717a); }',
          '.line { flex: 1; width: 1px; background: var(--wb-border, rgba(255,255,255,0.12)); margin-top: 4px; }',
          '.body { flex: 1; min-width: 0; font-size: 12px; color: var(--wb-text, #f4f4f5); }',
          '.time { font-size: 11px; font-family: "JetBrains Mono", ui-monospace, monospace; color: var(--wb-text-muted, #71717a); margin-bottom: 2px; }',
        ].join('\n'),
      );
      var rail = document.createElement('div');
      rail.className = 'rail';
      this._dot = document.createElement('span');
      this._dot.className = 'dot';
      var line = document.createElement('span');
      line.className = 'line';
      rail.appendChild(this._dot);
      rail.appendChild(line);
      var body = document.createElement('div');
      body.className = 'body';
      this._time = document.createElement('div');
      this._time.className = 'time';
      body.appendChild(this._time);
      body.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(rail);
      this.shadowRoot.appendChild(body);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      this._dot.className = 'dot t-' + (this.getAttribute('tone') || 'accent');
      var tm = this.getAttribute('time') || '';
      this._time.textContent = tm;
      this._time.style.display = tm ? 'block' : 'none';
    }
  }
  define('obox-timeline-item', OboxTimelineItemElement);

  class OboxTimelineElement extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(this.shadowRoot, ':host { display: flex; flex-direction: column; }');
      this.shadowRoot.appendChild(document.createElement('slot'));
    }
  }
  define('obox-timeline', OboxTimelineElement);

  class OboxTooltipElement extends HTMLElement {
    static get observedAttributes() {
      return ['title', 'placement'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; position: relative; }',
          '.tip { pointer-events: none; opacity: 0; position: absolute; z-index: 90; padding: 4px 8px; border-radius: 5px; white-space: nowrap; font-size: 11px; border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16)); background: var(--wb-surface-elevated, #1f1f24); color: var(--wb-text, #f4f4f5); box-shadow: 0 8px 20px rgba(0,0,0,0.35); transition: opacity 120ms ease; }',
          ':host(:hover) .tip { opacity: 1; }',
          '.tip.p-top { bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%); }',
          '.tip.p-bottom { top: calc(100% + 6px); left: 50%; transform: translateX(-50%); }',
          '.tip.p-left { right: calc(100% + 6px); top: 50%; transform: translateY(-50%); }',
          '.tip.p-right { left: calc(100% + 6px); top: 50%; transform: translateY(-50%); }',
        ].join('\n'),
      );
      this.shadowRoot.appendChild(document.createElement('slot'));
      this._tip = document.createElement('span');
      this._tip.className = 'tip p-top';
      this._tip.setAttribute('role', 'tooltip');
      this.shadowRoot.appendChild(this._tip);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var t = this.getAttribute('title') || '';
      var p = this.getAttribute('placement') || 'top';
      if (['top', 'bottom', 'left', 'right'].indexOf(p) === -1) p = 'top';
      this._tip.textContent = t;
      this._tip.style.display = t ? 'block' : 'none';
      this._tip.className = 'tip p-' + p;
    }
  }
  define('obox-tooltip', OboxTooltipElement);

  /* ======================================================================== */
  /*  CATEGORY 6: FEEDBACK (Alert, Drawer, Modal, Popconfirm, Progress,       */
  /*              Result, Skeleton, Spin, Message)                            */
  /* ======================================================================== */

  class OboxAlertElement extends HTMLElement {
    static get observedAttributes() {
      return ['tone', 'title', 'closable'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; }',
          '.alert { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border-radius: 8px; font-size: 12px; line-height: 1.5; border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16)); background: var(--wb-surface-elevated, rgba(255,255,255,0.06)); color: var(--wb-text, #f4f4f5); }',
          '.alert.tone-success { border-color: rgba(16,185,129,0.35); background: rgba(16,185,129,0.08); }',
          '.alert.tone-error { border-color: rgba(239,68,68,0.35); background: rgba(239,68,68,0.08); }',
          '.left { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }',
          '.badge-ico { width: 26px; height: 26px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; background: var(--wb-accent-soft, rgba(59,130,246,0.14)); color: var(--wb-accent, #3b82f6); font-size: 12px; font-weight: 700; }',
          '.alert.tone-success .badge-ico { background: rgba(16,185,129,0.15); color: #34d399; }',
          '.alert.tone-error .badge-ico { background: rgba(239,68,68,0.15); color: #f87171; }',
          '.content { min-width: 0; display: flex; flex-direction: column; gap: 2px; flex: 1; }',
          '.title { font-weight: 600; color: var(--wb-text, #f4f4f5); display: none; }',
          '.title.show { display: block; }',
          '.body { color: var(--wb-text-secondary, #d4d4d8); word-break: break-word; }',
          '.actions { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; }',
          '.close-btn { display: none; border: none; background: transparent; color: var(--wb-text-muted, #71717a); cursor: pointer; font-size: 14px; padding: 2px 4px; border-radius: 4px; }',
          '.close-btn.show { display: inline-flex; }',
          '.close-btn:hover { color: var(--wb-text, #f4f4f5); background: var(--wb-surface-hover, rgba(255,255,255,0.08)); }',
        ].join('\n'),
      );
      this._box = document.createElement('div');
      this._box.className = 'alert tone-info';
      var left = document.createElement('div');
      left.className = 'left';
      this._ico = document.createElement('span');
      this._ico.className = 'badge-ico';
      var content = document.createElement('div');
      content.className = 'content';
      this._titleEl = document.createElement('div');
      this._titleEl.className = 'title';
      var body = document.createElement('div');
      body.className = 'body';
      body.appendChild(document.createElement('slot'));
      content.appendChild(this._titleEl);
      content.appendChild(body);
      left.appendChild(this._ico);
      left.appendChild(content);

      var actions = document.createElement('div');
      actions.className = 'actions';
      var actSlot = document.createElement('slot');
      actSlot.name = 'actions';
      actions.appendChild(actSlot);
      this._closeBtn = document.createElement('button');
      this._closeBtn.type = 'button';
      this._closeBtn.className = 'close-btn';
      this._closeBtn.setAttribute('aria-label', 'Close');
      this._closeBtn.textContent = '×';
      this._closeBtn.addEventListener('click', () => emit(this, 'close', {}));
      actions.appendChild(this._closeBtn);

      this._box.appendChild(left);
      this._box.appendChild(actions);
      this.shadowRoot.appendChild(this._box);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var tone = this.getAttribute('tone') || 'info';
      if (['info', 'success', 'warning', 'error'].indexOf(tone) === -1) tone = 'info';
      this._box.className = 'alert tone-' + tone;
      this._ico.textContent = tone === 'success' ? '✓' : tone === 'error' ? '!' : tone === 'warning' ? '↻' : 'i';
      var title = this.getAttribute('title') || '';
      this._titleEl.textContent = title;
      this._titleEl.className = title ? 'title show' : 'title';
      this._closeBtn.className = boolAttr(this, 'closable') ? 'close-btn show' : 'close-btn';
    }
  }
  define('obox-alert', OboxAlertElement);

  class OboxModalElement extends HTMLElement {
    static get observedAttributes() {
      return ['open', 'title', 'width', 'closable', 'mask-closable', 'ok-text', 'cancel-text', 'ok-variant', 'hide-footer'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: contents; }',
          '.mask { display: none; position: fixed; inset: 0; z-index: 1000; background: rgba(0,0,0,0.52); backdrop-filter: blur(2px); align-items: center; justify-content: center; padding: 16px; }',
          '.mask.open { display: flex; }',
          '.dlg { width: 100%; max-width: 480px; border-radius: 12px; border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.18)); background: var(--wb-surface-elevated, #1f1f24); color: var(--wb-text, #f4f4f5); box-shadow: 0 24px 48px rgba(0,0,0,0.5); overflow: hidden; display: flex; flex-direction: column; max-height: 85vh; }',
          '.hd { padding: 14px 18px; border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.1)); display: flex; align-items: center; justify-content: space-between; gap: 12px; }',
          '.title { font-size: 14px; font-weight: 600; }',
          '.x { border: none; background: transparent; color: var(--wb-text-muted, #71717a); cursor: pointer; font-size: 16px; padding: 2px 6px; border-radius: 5px; }',
          '.x:hover { color: var(--wb-text, #f4f4f5); background: var(--wb-surface-hover, rgba(255,255,255,0.08)); }',
          '.bd { padding: 16px 18px; overflow-y: auto; font-size: 12.5px; line-height: 1.6; color: var(--wb-text-secondary, #d4d4d8); }',
          '.ft { padding: 12px 18px; border-top: 1px solid var(--wb-border, rgba(255,255,255,0.1)); display: flex; justify-content: flex-end; align-items: center; gap: 8px; }',
          '.ft.hide { display: none; }',
          '.btn { border-radius: 6px; padding: 6px 14px; font-size: 12px; font-weight: 500; font-family: inherit; cursor: pointer; border: 1px solid transparent; }',
          '.btn-cancel { border-color: var(--wb-border-strong, rgba(255,255,255,0.16)); background: var(--wb-surface, rgba(255,255,255,0.05)); color: var(--wb-text, #f4f4f5); }',
          '.btn-cancel:hover { background: var(--wb-surface-hover, rgba(255,255,255,0.1)); }',
          '.btn-ok { background: var(--wb-accent, #3b82f6); color: var(--wb-accent-fg, #fff); }',
          '.btn-ok:hover { background: var(--wb-accent-hover, #2563eb); }',
          '.btn-ok.danger { background: rgba(239,68,68,0.16); color: #f87171; border-color: rgba(239,68,68,0.4); }',
        ].join('\n'),
      );
      this._mask = document.createElement('div');
      this._mask.className = 'mask';
      this._dlg = document.createElement('div');
      this._dlg.className = 'dlg';
      this._dlg.setAttribute('role', 'dialog');
      this._dlg.setAttribute('aria-modal', 'true');

      var hd = document.createElement('div');
      hd.className = 'hd';
      this._title = document.createElement('div');
      this._title.className = 'title';
      this._x = document.createElement('button');
      this._x.type = 'button';
      this._x.className = 'x';
      this._x.textContent = '×';
      hd.appendChild(this._title);
      hd.appendChild(this._x);

      var bd = document.createElement('div');
      bd.className = 'bd';
      bd.appendChild(document.createElement('slot'));

      this._ft = document.createElement('div');
      this._ft.className = 'ft';
      this._footSlot = document.createElement('slot');
      this._footSlot.name = 'footer';
      this._defBtns = document.createElement('span');
      this._defBtns.style.display = 'inline-flex';
      this._defBtns.style.gap = '8px';
      this._cancelBtn = document.createElement('button');
      this._cancelBtn.type = 'button';
      this._cancelBtn.className = 'btn btn-cancel';
      this._okBtn = document.createElement('button');
      this._okBtn.type = 'button';
      this._okBtn.className = 'btn btn-ok';
      this._defBtns.appendChild(this._cancelBtn);
      this._defBtns.appendChild(this._okBtn);
      this._ft.appendChild(this._footSlot);
      this._ft.appendChild(this._defBtns);

      this._dlg.appendChild(hd);
      this._dlg.appendChild(bd);
      this._dlg.appendChild(this._ft);
      this._mask.appendChild(this._dlg);
      this.shadowRoot.appendChild(this._mask);

      var closeAction = () => {
        this.open = false;
        emit(this, 'cancel', {});
        emit(this, 'close', {});
      };
      this._x.addEventListener('click', closeAction);
      this._cancelBtn.addEventListener('click', closeAction);
      this._okBtn.addEventListener('click', () => emit(this, 'ok', {}));
      this._mask.addEventListener('click', (e) => {
        if (e.target === this._mask && this.getAttribute('mask-closable') !== 'false') closeAction();
      });
      this._onKeyDown = (e) => {
        if (e.key === 'Escape' && this.open) closeAction();
      };
    }
    get open() {
      return boolAttr(this, 'open');
    }
    set open(v) {
      setBoolAttr(this, 'open', Boolean(v));
    }
    connectedCallback() {
      this._sync();
    }
    disconnectedCallback() {
      window.removeEventListener('keydown', this._onKeyDown);
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var o = this.open;
      this._mask.className = o ? 'mask open' : 'mask';
      if (o) window.addEventListener('keydown', this._onKeyDown);
      else window.removeEventListener('keydown', this._onKeyDown);
      this._title.textContent = this.getAttribute('title') || '';
      var w = this.getAttribute('width');
      this._dlg.style.maxWidth = w ? (/^\d+$/.test(w) ? w + 'px' : w) : '480px';
      this._x.style.display = this.getAttribute('closable') === 'false' ? 'none' : 'inline-flex';
      var hasCustomFooter = Boolean(this.querySelector('[slot="footer"]'));
      this._defBtns.style.display = hasCustomFooter ? 'none' : 'inline-flex';
      this._ft.className = boolAttr(this, 'hide-footer') ? 'ft hide' : 'ft';
      this._cancelBtn.textContent = this.getAttribute('cancel-text') || 'Cancel';
      this._okBtn.textContent = this.getAttribute('ok-text') || 'OK';
      this._okBtn.className = this.getAttribute('ok-variant') === 'danger' ? 'btn btn-ok danger' : 'btn btn-ok';
    }
  }
  define('obox-modal', OboxModalElement);

  class OboxDrawerElement extends HTMLElement {
    static get observedAttributes() {
      return ['open', 'title', 'placement', 'width', 'closable', 'mask-closable'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: contents; }',
          '.mask { display: none; position: fixed; inset: 0; z-index: 1000; background: rgba(0,0,0,0.48); backdrop-filter: blur(2px); }',
          '.mask.open { display: block; }',
          '.panel { position: absolute; background: var(--wb-surface-elevated, #1f1f24); color: var(--wb-text, #f4f4f5); border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16)); box-shadow: 0 20px 44px rgba(0,0,0,0.5); display: flex; flex-direction: column; }',
          '.panel.p-right { top: 0; right: 0; bottom: 0; width: 380px; max-width: 92vw; border-right: none; }',
          '.panel.p-left { top: 0; left: 0; bottom: 0; width: 380px; max-width: 92vw; border-left: none; }',
          '.panel.p-top { top: 0; left: 0; right: 0; height: 320px; max-height: 85vh; border-top: none; }',
          '.panel.p-bottom { bottom: 0; left: 0; right: 0; height: 320px; max-height: 85vh; border-bottom: none; }',
          '.hd { padding: 14px 18px; border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.1)); display: flex; align-items: center; justify-content: space-between; }',
          '.title { font-size: 14px; font-weight: 600; }',
          '.x { border: none; background: transparent; color: var(--wb-text-muted, #71717a); cursor: pointer; font-size: 16px; padding: 2px 6px; border-radius: 5px; }',
          '.x:hover { color: var(--wb-text, #f4f4f5); background: var(--wb-surface-hover, rgba(255,255,255,0.08)); }',
          '.bd { flex: 1; padding: 16px 18px; overflow: auto; }',
          '.ft { padding: 12px 18px; border-top: 1px solid var(--wb-border, rgba(255,255,255,0.1)); display: none; justify-content: flex-end; gap: 8px; }',
          '.ft.show { display: flex; }',
        ].join('\n'),
      );
      this._mask = document.createElement('div');
      this._mask.className = 'mask';
      this._panel = document.createElement('div');
      this._panel.className = 'panel p-right';
      var hd = document.createElement('div');
      hd.className = 'hd';
      this._title = document.createElement('div');
      this._title.className = 'title';
      this._x = document.createElement('button');
      this._x.type = 'button';
      this._x.className = 'x';
      this._x.textContent = '×';
      hd.appendChild(this._title);
      hd.appendChild(this._x);
      var bd = document.createElement('div');
      bd.className = 'bd';
      bd.appendChild(document.createElement('slot'));
      this._ft = document.createElement('div');
      this._ft.className = 'ft';
      var fSlot = document.createElement('slot');
      fSlot.name = 'footer';
      this._ft.appendChild(fSlot);
      this._panel.appendChild(hd);
      this._panel.appendChild(bd);
      this._panel.appendChild(this._ft);
      this._mask.appendChild(this._panel);
      this.shadowRoot.appendChild(this._mask);

      var closeFn = () => {
        this.open = false;
        emit(this, 'close', {});
      };
      this._x.addEventListener('click', closeFn);
      this._mask.addEventListener('click', (e) => {
        if (e.target === this._mask && this.getAttribute('mask-closable') !== 'false') closeFn();
      });
      this._onKeyDown = (e) => {
        if (e.key === 'Escape' && this.open) closeFn();
      };
    }
    get open() {
      return boolAttr(this, 'open');
    }
    set open(v) {
      setBoolAttr(this, 'open', Boolean(v));
    }
    connectedCallback() {
      this._sync();
    }
    disconnectedCallback() {
      window.removeEventListener('keydown', this._onKeyDown);
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var o = this.open;
      this._mask.className = o ? 'mask open' : 'mask';
      if (o) window.addEventListener('keydown', this._onKeyDown);
      else window.removeEventListener('keydown', this._onKeyDown);
      var p = this.getAttribute('placement') || 'right';
      if (['right', 'left', 'top', 'bottom'].indexOf(p) === -1) p = 'right';
      this._panel.className = 'panel p-' + p;
      var w = this.getAttribute('width');
      if (w && (p === 'right' || p === 'left')) this._panel.style.width = /^\d+$/.test(w) ? w + 'px' : w;
      this._title.textContent = this.getAttribute('title') || '';
      this._x.style.display = this.getAttribute('closable') === 'false' ? 'none' : 'inline-flex';
      this._ft.className = this.querySelector('[slot="footer"]') ? 'ft show' : 'ft';
    }
  }
  define('obox-drawer', OboxDrawerElement);

  class OboxPopconfirmElement extends HTMLElement {
    static get observedAttributes() {
      return ['title', 'description', 'ok-text', 'cancel-text', 'ok-variant'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._open = false;
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-block; position: relative; }',
          '.pop { display: none; position: absolute; bottom: calc(100% + 6px); right: 0; z-index: 80; min-width: 220px; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16)); background: var(--wb-surface-elevated, #1f1f24); color: var(--wb-text, #f4f4f5); box-shadow: 0 12px 28px -8px rgba(0,0,0,0.45); }',
          '.pop.open { display: flex; flex-direction: column; gap: 8px; }',
          '.t { font-size: 12px; font-weight: 600; }',
          '.d { font-size: 11px; color: var(--wb-text-secondary, #a1a1aa); line-height: 1.45; }',
          '.acts { display: flex; justify-content: flex-end; gap: 6px; }',
          '.b { border-radius: 5px; padding: 4px 10px; font-size: 11px; font-weight: 500; font-family: inherit; cursor: pointer; border: 1px solid transparent; }',
          '.b-c { border-color: var(--wb-border-strong, rgba(255,255,255,0.16)); background: var(--wb-surface, rgba(255,255,255,0.05)); color: var(--wb-text, #f4f4f5); }',
          '.b-ok { background: var(--wb-accent, #3b82f6); color: var(--wb-accent-fg, #fff); }',
          '.b-ok.danger { background: rgba(239,68,68,0.16); color: #f87171; border-color: rgba(239,68,68,0.4); }',
        ].join('\n'),
      );
      this._trig = document.createElement('span');
      this._trig.appendChild(document.createElement('slot'));
      this._pop = document.createElement('div');
      this._pop.className = 'pop';
      this._t = document.createElement('div');
      this._t.className = 't';
      this._d = document.createElement('div');
      this._d.className = 'd';
      var acts = document.createElement('div');
      acts.className = 'acts';
      this._c = document.createElement('button');
      this._c.type = 'button';
      this._c.className = 'b b-c';
      this._ok = document.createElement('button');
      this._ok.type = 'button';
      this._ok.className = 'b b-ok';
      acts.appendChild(this._c);
      acts.appendChild(this._ok);
      this._pop.appendChild(this._t);
      this._pop.appendChild(this._d);
      this._pop.appendChild(acts);
      this.shadowRoot.appendChild(this._trig);
      this.shadowRoot.appendChild(this._pop);

      this._trig.addEventListener('click', (e) => {
        e.stopPropagation();
        this._setOpen(!this._open);
      });
      this._c.addEventListener('click', () => {
        this._setOpen(false);
        emit(this, 'cancel', {});
      });
      this._ok.addEventListener('click', () => {
        this._setOpen(false);
        emit(this, 'confirm', {});
      });
      this._onDocClick = (e) => {
        if (!this._open) return;
        var path = typeof e.composedPath === 'function' ? e.composedPath() : [];
        if (path.indexOf(this) === -1) this._setOpen(false);
      };
    }
    connectedCallback() {
      this._sync();
    }
    disconnectedCallback() {
      document.removeEventListener('mousedown', this._onDocClick);
    }
    attributeChangedCallback() {
      this._sync();
    }
    _setOpen(next) {
      this._open = Boolean(next);
      this._pop.className = this._open ? 'pop open' : 'pop';
      if (this._open) document.addEventListener('mousedown', this._onDocClick);
      else document.removeEventListener('mousedown', this._onDocClick);
    }
    _sync() {
      this._t.textContent = this.getAttribute('title') || 'Confirm?';
      var d = this.getAttribute('description') || '';
      this._d.textContent = d;
      this._d.style.display = d ? 'block' : 'none';
      this._c.textContent = this.getAttribute('cancel-text') || 'Cancel';
      this._ok.textContent = this.getAttribute('ok-text') || 'Confirm';
      this._ok.className = this.getAttribute('ok-variant') === 'danger' ? 'b b-ok danger' : 'b b-ok';
    }
  }
  define('obox-popconfirm', OboxPopconfirmElement);

  class OboxProgressElement extends HTMLElement {
    static get observedAttributes() {
      return ['percent', 'status', 'show-info', 'size'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; width: 100%; }',
          '.row { display: flex; align-items: center; gap: 10px; width: 100%; }',
          '.track { flex: 1; height: 6px; border-radius: 999px; background: var(--wb-border, rgba(255,255,255,0.12)); overflow: hidden; }',
          '.track.sm { height: 4px; }',
          '.bar { height: 100%; border-radius: 999px; background: var(--wb-accent, #3b82f6); transition: width 180ms ease; }',
          '.bar.s-success { background: #22c55e; }',
          '.bar.s-exception { background: #ef4444; }',
          '.info { font-size: 11px; font-family: "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; color: var(--wb-text-secondary, #a1a1aa); min-width: 34px; text-align: right; }',
        ].join('\n'),
      );
      var row = document.createElement('div');
      row.className = 'row';
      this._track = document.createElement('div');
      this._track.className = 'track';
      this._bar = document.createElement('div');
      this._bar.className = 'bar';
      this._track.appendChild(this._bar);
      this._info = document.createElement('span');
      this._info.className = 'info';
      row.appendChild(this._track);
      row.appendChild(this._info);
      this.shadowRoot.appendChild(row);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var p = clampNum(Number(this.getAttribute('percent')) || 0, 0, 100);
      var st = this.getAttribute('status') || (p >= 100 ? 'success' : 'normal');
      this._track.className = this.getAttribute('size') === 'sm' ? 'track sm' : 'track';
      this._bar.className = 'bar s-' + st;
      this._bar.style.width = p + '%';
      var show = this.getAttribute('show-info') !== 'false';
      this._info.style.display = show ? 'inline' : 'none';
      this._info.textContent = Math.round(p) + '%';
    }
  }
  define('obox-progress', OboxProgressElement);

  class OboxResultElement extends HTMLElement {
    static get observedAttributes() {
      return ['status', 'title', 'subtitle'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; }',
          '.res { padding: 28px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; }',
          '.ico { width: 40px; height: 40px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; font-size: 18px; font-weight: 700; background: var(--wb-accent-soft, rgba(59,130,246,0.16)); color: var(--wb-accent, #3b82f6); }',
          '.ico.s-success { background: rgba(16,185,129,0.15); color: #34d399; }',
          '.ico.s-warning { background: rgba(245,158,11,0.15); color: #fbbf24; }',
          '.ico.s-error { background: rgba(239,68,68,0.15); color: #f87171; }',
          '.t { font-size: 15px; font-weight: 600; color: var(--wb-text, #f4f4f5); }',
          '.s { font-size: 12px; color: var(--wb-text-secondary, #a1a1aa); max-width: 440px; }',
          '.acts { margin-top: 6px; display: inline-flex; gap: 8px; }',
        ].join('\n'),
      );
      var res = document.createElement('div');
      res.className = 'res';
      this._ico = document.createElement('div');
      this._ico.className = 'ico';
      this._t = document.createElement('div');
      this._t.className = 't';
      this._s = document.createElement('div');
      this._s.className = 's';
      var acts = document.createElement('div');
      acts.className = 'acts';
      acts.appendChild(document.createElement('slot'));
      res.appendChild(this._ico);
      res.appendChild(this._t);
      res.appendChild(this._s);
      res.appendChild(acts);
      this.shadowRoot.appendChild(res);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var st = this.getAttribute('status') || 'info';
      this._ico.className = 'ico s-' + st;
      this._ico.textContent = st === 'success' ? '✓' : st === 'error' ? '×' : st === 'warning' ? '!' : 'i';
      this._t.textContent = this.getAttribute('title') || '';
      var sub = this.getAttribute('subtitle') || '';
      this._s.textContent = sub;
      this._s.style.display = sub ? 'block' : 'none';
    }
  }
  define('obox-result', OboxResultElement);

  class OboxSkeletonElement extends HTMLElement {
    static get observedAttributes() {
      return ['rows', 'active'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: block; width: 100%; }',
          '.sk { display: flex; flex-direction: column; gap: 8px; }',
          '.line { height: 12px; border-radius: 5px; background: var(--wb-surface-hover, rgba(255,255,255,0.08)); }',
          '.sk.active .line { animation: obox-pulse 1.4s ease-in-out infinite; }',
          '@keyframes obox-pulse { 0%,100% { opacity: 0.45; } 50% { opacity: 0.9; } }',
        ].join('\n'),
      );
      this._sk = document.createElement('div');
      this._sk.className = 'sk active';
      this.shadowRoot.appendChild(this._sk);
    }
    connectedCallback() {
      this._render();
    }
    attributeChangedCallback() {
      this._render();
    }
    _render() {
      while (this._sk.firstChild) this._sk.removeChild(this._sk.firstChild);
      this._sk.className = this.getAttribute('active') === 'false' ? 'sk' : 'sk active';
      var rows = Math.max(1, Math.min(12, Number(this.getAttribute('rows')) || 3));
      for (var i = 0; i < rows; i++) {
        var ln = document.createElement('div');
        ln.className = 'line';
        ln.style.width = i === 0 ? '45%' : i === rows - 1 ? '70%' : '100%';
        this._sk.appendChild(ln);
      }
    }
  }
  define('obox-skeleton', OboxSkeletonElement);

  class OboxSpinElement extends HTMLElement {
    static get observedAttributes() {
      return ['size', 'tip', 'spinning'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      addStyle(
        this.shadowRoot,
        [
          ':host { display: inline-flex; align-items: center; justify-content: center; gap: 8px; }',
          '.ring { border-radius: 999px; border: 2px solid var(--wb-border-strong, rgba(255,255,255,0.2)); border-top-color: var(--wb-accent, #3b82f6); animation: obox-spin 0.7s linear infinite; }',
          '.ring.s-xs { width: 12px; height: 12px; border-width: 1.5px; }',
          '.ring.s-sm { width: 16px; height: 16px; }',
          '.ring.s-md { width: 22px; height: 22px; }',
          '.ring.s-lg { width: 30px; height: 30px; border-width: 2.5px; }',
          '.tip { font-size: 12px; color: var(--wb-text-muted, #71717a); }',
          '@keyframes obox-spin { to { transform: rotate(360deg); } }',
        ].join('\n'),
      );
      this._ring = document.createElement('span');
      this._ring.className = 'ring s-sm';
      this._tip = document.createElement('span');
      this._tip.className = 'tip';
      this.shadowRoot.appendChild(this._ring);
      this.shadowRoot.appendChild(this._tip);
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var sz = this.getAttribute('size') || 'sm';
      if (['xs', 'sm', 'md', 'lg'].indexOf(sz) === -1) sz = 'sm';
      var off = this.getAttribute('spinning') === 'false';
      this._ring.style.display = off ? 'none' : 'inline-block';
      this._ring.className = 'ring s-' + sz;
      var tip = this.getAttribute('tip') || '';
      this._tip.textContent = tip;
      this._tip.style.display = tip && !off ? 'inline' : 'none';
    }
  }
  define('obox-spin', OboxSpinElement);

  /* Lightweight AntD-style top-center message toast helper */
  function showMessage(tone, content, durationMs) {
    if (typeof document === 'undefined' || !document.body) return;
    var host = document.getElementById('obox-message-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'obox-message-host';
      host.style.cssText =
        'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:9999;display:flex;flex-direction:column;gap:8px;pointer-events:none;align-items:center;';
      document.body.appendChild(host);
    }
    var item = document.createElement('div');
    item.style.cssText =
      'pointer-events:auto;padding:8px 14px;border-radius:8px;font-size:12px;border:1px solid var(--wb-border-strong,rgba(255,255,255,0.18));background:var(--wb-surface-elevated,#1f1f24);color:var(--wb-text,#f4f4f5);box-shadow:0 10px 28px rgba(0,0,0,0.4);display:inline-flex;align-items:center;gap:8px;';
    var dot = document.createElement('span');
    dot.style.cssText =
      'width:7px;height:7px;border-radius:999px;flex-shrink:0;background:' +
      (tone === 'success' ? '#22c55e' : tone === 'error' ? '#ef4444' : tone === 'warning' ? '#f59e0b' : 'var(--wb-accent,#3b82f6)') +
      ';';
    var txt = document.createElement('span');
    txt.textContent = String(content || '');
    item.appendChild(dot);
    item.appendChild(txt);
    host.appendChild(item);
    setTimeout(function () {
      if (item.parentNode) item.parentNode.removeChild(item);
    }, typeof durationMs === 'number' && durationMs > 0 ? durationMs : 2800);
  }

  window.oboxUI = {
    version: '2.0.0',
    tags: ALL_TAGS,
    message: {
      info: function (c, d) { showMessage('info', c, d); },
      success: function (c, d) { showMessage('success', c, d); },
      warning: function (c, d) { showMessage('warning', c, d); },
      error: function (c, d) { showMessage('error', c, d); },
      loading: function (c, d) { showMessage('info', c, d || 2000); },
    },
  };
}
