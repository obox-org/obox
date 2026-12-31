/**
 * obox Standard HTML Web Components (`<obox-*>`)
 *
 * Automatically injected into all sandboxed HTML & Vite extension micro-frontends via
 * `injectOboxShim()` (used by `internalBridge.ts`, `webServer.ts`, and `sandboxRpc.ts`).
 *
 * Extensions authored in plain HTML, React, Vue 3, or Svelte can directly use:
 *   <obox-button>, <obox-input>, <obox-select>, <obox-switch>,
 *   <obox-card>, <obox-badge>, <obox-alert>, <obox-tabs>, <obox-tab>, <obox-divider>
 *
 * All components use Shadow DOM + CSS Custom Properties (`--wb-*`, `--wb-font-family`,
 * `--wb-font-size`), inherit live Dark / Light / Liquid Glass themes with zero imports,
 * and enforce `outline: none` across all interactive controls.
 */

export const OBOX_WEB_COMPONENT_TAGS = [
  'obox-button',
  'obox-input',
  'obox-select',
  'obox-switch',
  'obox-card',
  'obox-badge',
  'obox-alert',
  'obox-tabs',
  'obox-tab',
  'obox-divider',
] as const;

export const SANDBOX_OBOX_BASE_STYLE = `<style id="obox-base-ui">
*,
*::before,
*::after,
button,
input,
select,
textarea,
a,
[role="button"],
[role="tab"],
[role="menuitem"],
[role="option"],
[tabindex],
*:focus,
*:focus-visible,
button:focus,
button:focus-visible,
input:focus,
input:focus-visible,
select:focus,
select:focus-visible,
textarea:focus,
textarea:focus-visible {
  outline: none !important;
}
html, body {
  font-family: var(--wb-font-family, 'HarmonyOS Sans', system-ui, -apple-system, BlinkMacSystemFont, sans-serif);
}
</style>`;

export const OBOX_WEB_COMPONENTS_SCRIPT = `<script id="obox-web-components">
(function () {
  if (typeof window === 'undefined' || typeof customElements === 'undefined') return;
  if (window.__oboxWebComponentsLoaded) return;
  window.__oboxWebComponentsLoaded = true;

  var SHARED_RESET = [
    ':host { box-sizing: border-box; font-family: var(--wb-font-family, "HarmonyOS Sans", system-ui, -apple-system, BlinkMacSystemFont, sans-serif); }',
    '*, *::before, *::after { box-sizing: border-box; outline: none !important; }',
    '*:focus, *:focus-visible { outline: none !important; }'
  ].join('\\n');

  function define(tag, ctor) {
    if (!customElements.get(tag)) {
      customElements.define(tag, ctor);
    }
  }

  /* ------------------------------------------------------------------------ */
  /*  <obox-button variant="primary|secondary|ghost|danger" size="xs|sm|md">  */
  /* ------------------------------------------------------------------------ */
  class OboxButtonElement extends HTMLElement {
    static get observedAttributes() {
      return ['variant', 'size', 'disabled', 'loading', 'type'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      var style = document.createElement('style');
      style.textContent = SHARED_RESET + '\\n' + [
        ':host { display: inline-flex; vertical-align: middle; }',
        ':host([block]) { display: flex; width: 100%; }',
        'button {',
        '  appearance: none; margin: 0; border: 1px solid transparent; border-radius: 6px;',
        '  display: inline-flex; align-items: center; justify-content: center; gap: 6px;',
        '  width: 100%; font-family: inherit; font-weight: 500; line-height: 1.2;',
        '  white-space: nowrap; user-select: none; cursor: pointer;',
        '  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, opacity 140ms ease;',
        '}',
        'button:disabled { opacity: 0.45; cursor: not-allowed; }',
        'button.size-xs { padding: 4px 8px; font-size: 11px; }',
        'button.size-sm { padding: 6px 12px; font-size: 12px; }',
        'button.size-md { padding: 8px 14px; font-size: 13px; }',
        'button.variant-primary {',
        '  background: var(--wb-accent, #3b82f6);',
        '  color: var(--wb-accent-fg, #ffffff);',
        '  border-color: transparent;',
        '}',
        'button.variant-primary:hover:not(:disabled) { background: var(--wb-accent-hover, #2563eb); }',
        'button.variant-secondary {',
        '  background: var(--wb-surface, rgba(255,255,255,0.06));',
        '  color: var(--wb-text, #f4f4f5);',
        '  border-color: var(--wb-border-strong, rgba(255,255,255,0.16));',
        '}',
        'button.variant-secondary:hover:not(:disabled) {',
        '  background: var(--wb-surface-hover, rgba(255,255,255,0.1));',
        '  border-color: var(--wb-accent, #3b82f6);',
        '}',
        'button.variant-ghost {',
        '  background: transparent;',
        '  color: var(--wb-text-secondary, #a1a1aa);',
        '  border-color: transparent;',
        '}',
        'button.variant-ghost:hover:not(:disabled) {',
        '  background: var(--wb-surface-hover, rgba(255,255,255,0.08));',
        '  color: var(--wb-text, #f4f4f5);',
        '}',
        'button.variant-danger {',
        '  background: rgba(239, 68, 68, 0.12);',
        '  color: #f87171;',
        '  border-color: rgba(239, 68, 68, 0.35);',
        '}',
        'button.variant-danger:hover:not(:disabled) { background: rgba(239, 68, 68, 0.2); }',
        '.spinner {',
        '  width: 12px; height: 12px; border-radius: 999px;',
        '  border: 1.5px solid currentColor; border-top-color: transparent;',
        '  display: none; animation: obox-spin 0.7s linear infinite; flex-shrink: 0;',
        '}',
        'button.is-loading .spinner { display: inline-block; }',
        '@keyframes obox-spin { to { transform: rotate(360deg); } }'
      ].join('\\n');
      this._btn = document.createElement('button');
      this._spinner = document.createElement('span');
      this._spinner.className = 'spinner';
      this._spinner.setAttribute('aria-hidden', 'true');
      this._slot = document.createElement('slot');
      this._btn.appendChild(this._spinner);
      this._btn.appendChild(this._slot);
      this.shadowRoot.appendChild(style);
      this.shadowRoot.appendChild(this._btn);
      this._onHostClick = (e) => {
        if (this.hasAttribute('disabled') || this.hasAttribute('loading')) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      };
    }
    connectedCallback() {
      this.addEventListener('click', this._onHostClick, true);
      this._sync();
    }
    disconnectedCallback() {
      this.removeEventListener('click', this._onHostClick, true);
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var variant = this.getAttribute('variant') || 'secondary';
      if (variant !== 'primary' && variant !== 'secondary' && variant !== 'ghost' && variant !== 'danger') {
        variant = 'secondary';
      }
      var size = this.getAttribute('size') || 'sm';
      if (size !== 'xs' && size !== 'sm' && size !== 'md') size = 'sm';
      var loading = this.hasAttribute('loading');
      var disabled = this.hasAttribute('disabled') || loading;
      this._btn.type = this.getAttribute('type') || 'button';
      this._btn.disabled = disabled;
      this._btn.className = 'variant-' + variant + ' size-' + size + (loading ? ' is-loading' : '');
    }
  }
  define('obox-button', OboxButtonElement);

  /* ------------------------------------------------------------------------ */
  /*  <obox-input label placeholder value type disabled readonly error hint>  */
  /* ------------------------------------------------------------------------ */
  class OboxInputElement extends HTMLElement {
    static get observedAttributes() {
      return ['type', 'value', 'placeholder', 'label', 'hint', 'error', 'disabled', 'readonly', 'name', 'size'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      var style = document.createElement('style');
      style.textContent = SHARED_RESET + '\\n' + [
        ':host { display: block; width: 100%; }',
        '.wrap { display: flex; flex-direction: column; gap: 5px; width: 100%; }',
        '.label { font-size: 11px; font-weight: 500; color: var(--wb-text-secondary, #a1a1aa); display: none; }',
        '.label.show { display: block; }',
        'input {',
        '  width: 100%; border-radius: 6px; font-family: inherit; font-size: 12px;',
        '  padding: 6px 10px; line-height: 1.4;',
        '  background: var(--wb-input-bg, rgba(0,0,0,0.22));',
        '  color: var(--wb-text, #f4f4f5);',
        '  border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16));',
        '  transition: border-color 140ms ease, background-color 140ms ease;',
        '}',
        'input.size-md { padding: 8px 12px; font-size: 13px; }',
        'input::placeholder { color: var(--wb-text-muted, #71717a); }',
        'input:hover:not(:disabled) { border-color: var(--wb-border-strong, rgba(255,255,255,0.28)); }',
        'input:focus { border-color: var(--wb-accent, #3b82f6); }',
        'input.has-error { border-color: rgba(239, 68, 68, 0.65); }',
        'input:disabled { opacity: 0.45; cursor: not-allowed; }',
        '.msg { font-size: 11px; display: none; }',
        '.msg.show { display: block; }',
        '.msg.hint { color: var(--wb-text-muted, #71717a); }',
        '.msg.error { color: #f87171; }'
      ].join('\\n');
      var wrap = document.createElement('label');
      wrap.className = 'wrap';
      this._label = document.createElement('span');
      this._label.className = 'label';
      this._input = document.createElement('input');
      this._msg = document.createElement('span');
      this._msg.className = 'msg';
      wrap.appendChild(this._label);
      wrap.appendChild(this._input);
      wrap.appendChild(this._msg);
      this.shadowRoot.appendChild(style);
      this.shadowRoot.appendChild(wrap);

      this._input.addEventListener('input', () => {
        var val = this._input.value;
        this.dispatchEvent(new CustomEvent('input', { detail: { value: val }, bubbles: true, composed: true }));
      });
      this._input.addEventListener('change', () => {
        var val = this._input.value;
        this.dispatchEvent(new CustomEvent('change', { detail: { value: val }, bubbles: true, composed: true }));
      });
    }
    get value() {
      return this._input.value;
    }
    set value(next) {
      var str = next == null ? '' : String(next);
      if (this._input.value !== str) this._input.value = str;
    }
    focus() {
      this._input.focus();
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback(name, _oldVal, newVal) {
      if (name === 'value' && newVal !== null && this._input.value !== newVal) {
        this._input.value = newVal;
      }
      this._sync();
    }
    _sync() {
      var label = this.getAttribute('label');
      this._label.textContent = label || '';
      this._label.className = label ? 'label show' : 'label';
      this._input.type = this.getAttribute('type') || 'text';
      this._input.placeholder = this.getAttribute('placeholder') || '';
      this._input.name = this.getAttribute('name') || '';
      this._input.disabled = this.hasAttribute('disabled');
      this._input.readOnly = this.hasAttribute('readonly');
      if (this.hasAttribute('value') && !this._initialized) {
        this._input.value = this.getAttribute('value') || '';
        this._initialized = true;
      }
      var size = this.getAttribute('size') === 'md' ? 'size-md' : 'size-sm';
      var err = this.getAttribute('error');
      var hint = this.getAttribute('hint');
      this._input.className = size + (err ? ' has-error' : '');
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
    }
  }
  define('obox-input', OboxInputElement);

  /* ------------------------------------------------------------------------ */
  /*  <obox-select value placeholder label searchable disabled size="sm|md">  */
  /*  Supports declarative <option value="...">Label</option> OR .options     */
  /* ------------------------------------------------------------------------ */
  class OboxSelectElement extends HTMLElement {
    static get observedAttributes() {
      return ['value', 'placeholder', 'label', 'disabled', 'searchable', 'search-placeholder', 'empty-text', 'size'];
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

      var style = document.createElement('style');
      style.textContent = SHARED_RESET + '\\n' + [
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
        '.trigger:hover:not(:disabled) { background: var(--wb-surface-hover, rgba(255,255,255,0.08)); }',
        '.trigger:disabled { opacity: 0.45; cursor: not-allowed; }',
        '.trigger.open-down {',
        '  background: var(--wb-surface-elevated, #1f1f24);',
        '  border-color: var(--wb-accent, #3b82f6);',
        '  border-bottom-left-radius: 0; border-bottom-right-radius: 0;',
        '}',
        '.trigger.open-up {',
        '  background: var(--wb-surface-elevated, #1f1f24);',
        '  border-color: var(--wb-accent, #3b82f6);',
        '  border-top-left-radius: 0; border-top-right-radius: 0;',
        '}',
        '.val { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.val.placeholder { color: var(--wb-text-muted, #71717a); }',
        '.chev { width: 14px; height: 14px; flex-shrink: 0; color: var(--wb-text-muted, #71717a); transition: transform 150ms ease, color 150ms ease; }',
        '.trigger.is-open .chev { transform: rotate(180deg); color: var(--wb-accent, #3b82f6); }',
        '.panel {',
        '  display: none; position: absolute; left: 0; right: 0; z-index: 50;',
        '  background: var(--wb-surface-elevated, #1f1f24);',
        '  border: 1px solid var(--wb-accent, #3b82f6);',
        '  box-shadow: 0 12px 28px -8px rgba(0,0,0,0.42);',
        '  overflow: hidden; flex-direction: column;',
        '}',
        '.panel.open-down {',
        '  display: flex; top: calc(100% - 1px);',
        '  border-top: 1px solid var(--wb-border, rgba(255,255,255,0.1));',
        '  border-radius: 0 0 6px 6px;',
        '  animation: obox-dd-down 140ms cubic-bezier(0.16, 1, 0.3, 1);',
        '}',
        '.panel.open-up {',
        '  display: flex; bottom: calc(100% - 1px);',
        '  border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.1));',
        '  border-radius: 6px 6px 0 0;',
        '  animation: obox-dd-up 140ms cubic-bezier(0.16, 1, 0.3, 1);',
        '}',
        '@keyframes obox-dd-down { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }',
        '@keyframes obox-dd-up { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }',
        '.search-box { padding: 6px 8px; border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.08)); display: none; }',
        '.search-box.show { display: block; }',
        '.search-input {',
        '  width: 100%; border-radius: 5px; padding: 5px 8px; font-size: 11px; font-family: inherit;',
        '  background: var(--wb-input-bg, rgba(0,0,0,0.22)); color: var(--wb-text, #f4f4f5);',
        '  border: 1px solid var(--wb-border, rgba(255,255,255,0.12));',
        '}',
        '.search-input:focus { border-color: var(--wb-accent, #3b82f6); }',
        '.list { max-height: 240px; overflow-y: auto; padding: 4px; display: flex; flex-direction: column; gap: 1px; }',
        '.opt {',
        '  width: 100%; border: none; background: transparent; border-radius: 5px;',
        '  padding: 6px 8px; font-size: 12px; font-family: inherit; text-align: left;',
        '  color: var(--wb-text, #f4f4f5); cursor: pointer;',
        '  display: flex; align-items: center; justify-content: space-between; gap: 8px;',
        '  transition: background-color 100ms ease, color 100ms ease;',
        '}',
        '.opt:hover:not(:disabled), .opt.is-active:not(:disabled) { background: var(--wb-surface-hover, rgba(255,255,255,0.08)); }',
        '.opt.is-selected { background: var(--wb-accent-soft, rgba(59,130,246,0.16)); color: var(--wb-accent, #3b82f6); font-weight: 500; }',
        '.opt:disabled { opacity: 0.4; cursor: not-allowed; }',
        '.opt-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.opt-check { width: 13px; height: 13px; flex-shrink: 0; opacity: 0; }',
        '.opt.is-selected .opt-check { opacity: 1; }',
        '.empty { padding: 14px 8px; text-align: center; font-size: 11px; color: var(--wb-text-muted, #71717a); }'
      ].join('\\n');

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

      var chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      chev.setAttribute('viewBox', '0 0 24 24');
      chev.setAttribute('fill', 'none');
      chev.setAttribute('stroke', 'currentColor');
      chev.setAttribute('stroke-width', '2');
      chev.setAttribute('stroke-linecap', 'round');
      chev.setAttribute('stroke-linejoin', 'round');
      chev.setAttribute('class', 'chev');
      var chevPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      chevPath.setAttribute('d', 'm6 9 6 6 6-6');
      chev.appendChild(chevPath);

      this._trigger.appendChild(this._valEl);
      this._trigger.appendChild(chev);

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

      this.shadowRoot.appendChild(style);
      this.shadowRoot.appendChild(wrap);

      this._trigger.addEventListener('click', () => {
        if (this.hasAttribute('disabled')) return;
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
      var str = next == null ? '' : String(next);
      this._value = str;
      this._renderTrigger();
      if (this._open) this._renderOptions();
    }
    get options() {
      return this._options.slice();
    }
    set options(list) {
      this._customOptions = Array.isArray(list) ? list.map(function (item) {
        return {
          value: String(item.value ?? ''),
          label: String(item.label ?? item.value ?? ''),
          disabled: Boolean(item.disabled)
        };
      }) : null;
      this._syncOptions();
    }

    connectedCallback() {
      this._value = this.getAttribute('value') || this._value || '';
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
    attributeChangedCallback(name, _oldVal, newVal) {
      if (name === 'value' && newVal !== null) {
        this._value = newVal;
      }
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
            value: String(val ?? ''),
            label: (el.textContent || '').trim() || String(val ?? ''),
            disabled: el.hasAttribute('disabled')
          });
          if (!this._value && el.hasAttribute('selected')) {
            this._value = String(val ?? '');
          }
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
      this._trigger.disabled = this.hasAttribute('disabled');
      this._searchInput.placeholder = this.getAttribute('search-placeholder') || 'Search...';
      var searchable = this.hasAttribute('searchable');
      this._searchBox.className = searchable ? 'search-box show' : 'search-box';
      this._updateClasses();
    }

    _updateClasses() {
      var sizeCls = this.getAttribute('size') === 'sm' ? ' size-sm' : '';
      if (this._open) {
        var dir = this._placement === 'up' ? ' open-up' : ' open-down';
        this._trigger.className = 'trigger is-open' + sizeCls + dir;
        this._panel.className = 'panel' + dir;
        this._trigger.setAttribute('aria-expanded', 'true');
      } else {
        this._trigger.className = 'trigger' + sizeCls;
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
      if (this.hasAttribute('searchable')) {
        setTimeout(() => { try { this._searchInput.focus(); } catch (_) {} }, 10);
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
      if (changed) {
        this.dispatchEvent(new CustomEvent('change', {
          detail: { value: opt.value, option: opt },
          bubbles: true,
          composed: true
        }));
      }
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
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (list.length > 0) {
          this._activeIdx = (this._activeIdx + 1) % list.length;
          this._renderOptions();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (list.length > 0) {
          this._activeIdx = (this._activeIdx - 1 + list.length) % list.length;
          this._renderOptions();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (this._activeIdx >= 0 && list[this._activeIdx]) {
          this._select(list[this._activeIdx]);
          this._trigger.focus();
        }
      }
    }

    _renderTrigger() {
      var matched = this._options.find((o) => o.value === this._value);
      if (matched) {
        this._valEl.textContent = matched.label;
        this._valEl.className = 'val';
      } else {
        this._valEl.textContent = this.getAttribute('placeholder') || '';
        this._valEl.className = 'val placeholder';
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
          var isSelected = opt.value === self._value;
          btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
          btn.disabled = Boolean(opt.disabled);
          btn.className = 'opt' + (isSelected ? ' is-selected' : '') + (idx === self._activeIdx ? ' is-active' : '');

          var lbl = document.createElement('span');
          lbl.className = 'opt-label';
          lbl.textContent = opt.label;

          var chk = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          chk.setAttribute('viewBox', '0 0 24 24');
          chk.setAttribute('fill', 'none');
          chk.setAttribute('stroke', 'currentColor');
          chk.setAttribute('stroke-width', '2.4');
          chk.setAttribute('stroke-linecap', 'round');
          chk.setAttribute('stroke-linejoin', 'round');
          chk.setAttribute('class', 'opt-check');
          var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('d', 'M20 6 9 17l-5-5');
          chk.appendChild(path);

          btn.appendChild(lbl);
          btn.appendChild(chk);
          btn.addEventListener('mouseenter', function () { self._activeIdx = idx; });
          btn.addEventListener('click', function () { self._select(opt); });
          self._list.appendChild(btn);
        })(this, list[i], i);
      }
    }
  }
  define('obox-select', OboxSelectElement);

  /* ------------------------------------------------------------------------ */
  /*  <obox-switch checked label description disabled>                        */
  /* ------------------------------------------------------------------------ */
  class OboxSwitchElement extends HTMLElement {
    static get observedAttributes() {
      return ['checked', 'label', 'description', 'disabled'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      var style = document.createElement('style');
      style.textContent = SHARED_RESET + '\\n' + [
        ':host { display: inline-flex; align-items: center; }',
        '.row { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; user-select: none; }',
        '.row.disabled { opacity: 0.45; cursor: not-allowed; }',
        '.track {',
        '  position: relative; width: 32px; height: 18px; border-radius: 999px; border: none; padding: 0;',
        '  background: var(--wb-border-strong, rgba(255,255,255,0.2)); cursor: inherit; flex-shrink: 0;',
        '  transition: background-color 150ms ease;',
        '}',
        '.track.checked { background: var(--wb-accent, #3b82f6); }',
        '.thumb {',
        '  position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 999px;',
        '  background: #ffffff; box-shadow: 0 1px 2px rgba(0,0,0,0.25);',
        '  transition: transform 150ms cubic-bezier(0.16, 1, 0.3, 1);',
        '}',
        '.track.checked .thumb { transform: translateX(14px); }',
        '.text { display: flex; flex-direction: column; gap: 2px; }',
        '.label { font-size: 12px; color: var(--wb-text, #f4f4f5); }',
        '.desc { font-size: 11px; color: var(--wb-text-muted, #71717a); display: none; }',
        '.desc.show { display: block; }'
      ].join('\\n');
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
      this._slot = document.createElement('slot');
      this._labelEl.appendChild(this._slot);
      this._descEl = document.createElement('span');
      this._descEl.className = 'desc';
      textWrap.appendChild(this._labelEl);
      textWrap.appendChild(this._descEl);

      this._row.appendChild(this._btn);
      this._row.appendChild(textWrap);
      this.shadowRoot.appendChild(style);
      this.shadowRoot.appendChild(this._row);

      this._row.addEventListener('click', () => {
        if (this.hasAttribute('disabled')) return;
        this.checked = !this.checked;
        this.dispatchEvent(new CustomEvent('change', {
          detail: { checked: this.checked },
          bubbles: true,
          composed: true
        }));
      });
    }
    get checked() {
      return this.hasAttribute('checked');
    }
    set checked(val) {
      if (val) this.setAttribute('checked', '');
      else this.removeAttribute('checked');
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var checked = this.hasAttribute('checked');
      var disabled = this.hasAttribute('disabled');
      this._row.className = disabled ? 'row disabled' : 'row';
      this._btn.className = checked ? 'track checked' : 'track';
      this._btn.disabled = disabled;
      this._btn.setAttribute('aria-checked', checked ? 'true' : 'false');
      var label = this.getAttribute('label');
      if (label !== null) {
        this._labelEl.textContent = label;
      }
      var desc = this.getAttribute('description');
      this._descEl.textContent = desc || '';
      this._descEl.className = desc ? 'desc show' : 'desc';
    }
  }
  define('obox-switch', OboxSwitchElement);

  /* ------------------------------------------------------------------------ */
  /*  <obox-card title subtitle padding="none|sm|md">                         */
  /* ------------------------------------------------------------------------ */
  class OboxCardElement extends HTMLElement {
    static get observedAttributes() {
      return ['title', 'subtitle', 'padding'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      var style = document.createElement('style');
      style.textContent = SHARED_RESET + '\\n' + [
        ':host { display: block; }',
        '.card {',
        '  border-radius: 8px; overflow: hidden;',
        '  border: 1px solid var(--wb-border, rgba(255,255,255,0.1));',
        '  background: var(--wb-surface, rgba(255,255,255,0.04));',
        '  color: var(--wb-text, #f4f4f5);',
        '}',
        '.header {',
        '  display: none; align-items: center; justify-content: space-between; gap: 12px;',
        '  padding: 10px 14px; border-bottom: 1px solid var(--wb-border, rgba(255,255,255,0.08));',
        '}',
        '.header.show { display: flex; }',
        '.titles { min-width: 0; display: flex; flex-direction: column; gap: 2px; }',
        '.title { font-size: 13px; font-weight: 600; color: var(--wb-text, #f4f4f5); }',
        '.subtitle { font-size: 11px; color: var(--wb-text-muted, #71717a); }',
        '.actions { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }',
        '.body.pad-none { padding: 0; }',
        '.body.pad-sm { padding: 10px 12px; }',
        '.body.pad-md { padding: 14px; }'
      ].join('\\n');
      var card = document.createElement('section');
      card.className = 'card';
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
      var actionSlot = document.createElement('slot');
      actionSlot.name = 'actions';
      actions.appendChild(actionSlot);
      this._header.appendChild(titles);
      this._header.appendChild(actions);

      this._body = document.createElement('div');
      this._body.className = 'body pad-md';
      this._body.appendChild(document.createElement('slot'));

      card.appendChild(this._header);
      card.appendChild(this._body);
      this.shadowRoot.appendChild(style);
      this.shadowRoot.appendChild(card);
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
      var hasActions = Boolean(this.querySelector('[slot="actions"]'));
      this._header.className = title || sub || hasActions ? 'header show' : 'header';
      var pad = this.getAttribute('padding') || 'md';
      if (pad !== 'none' && pad !== 'sm' && pad !== 'md') pad = 'md';
      this._body.className = 'body pad-' + pad;
    }
  }
  define('obox-card', OboxCardElement);

  /* ------------------------------------------------------------------------ */
  /*  <obox-badge tone="neutral|accent|success|warning|danger">               */
  /* ------------------------------------------------------------------------ */
  class OboxBadgeElement extends HTMLElement {
    static get observedAttributes() {
      return ['tone'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      var style = document.createElement('style');
      style.textContent = SHARED_RESET + '\\n' + [
        ':host { display: inline-flex; vertical-align: middle; }',
        '.badge {',
        '  display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px;',
        '  border-radius: 5px; font-size: 11px; font-weight: 500; line-height: 1.35;',
        '  border: 1px solid transparent; white-space: nowrap;',
        '}',
        '.tone-neutral { background: var(--wb-surface, rgba(255,255,255,0.06)); border-color: var(--wb-border-strong, rgba(255,255,255,0.14)); color: var(--wb-text-secondary, #a1a1aa); }',
        '.tone-accent { background: var(--wb-accent-soft, rgba(59,130,246,0.15)); border-color: var(--wb-accent, #3b82f6); color: var(--wb-accent, #3b82f6); }',
        '.tone-success { background: rgba(16,185,129,0.12); border-color: rgba(16,185,129,0.35); color: #34d399; }',
        '.tone-warning { background: rgba(245,158,11,0.12); border-color: rgba(245,158,11,0.35); color: #fbbf24; }',
        '.tone-danger { background: rgba(239,68,68,0.12); border-color: rgba(239,68,68,0.35); color: #f87171; }'
      ].join('\\n');
      this._el = document.createElement('span');
      this._el.className = 'badge tone-neutral';
      this._el.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(style);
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
      this._el.className = 'badge tone-' + tone;
    }
  }
  define('obox-badge', OboxBadgeElement);

  /* ------------------------------------------------------------------------ */
  /*  <obox-alert tone="info|success|warning|error" title>                    */
  /*  Calm elevated banner bound to --wb-* tokens (slot="actions" supported)  */
  /* ------------------------------------------------------------------------ */
  class OboxAlertElement extends HTMLElement {
    static get observedAttributes() {
      return ['tone', 'title'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      var style = document.createElement('style');
      style.textContent = SHARED_RESET + '\\n' + [
        ':host { display: block; }',
        '.alert {',
        '  display: flex; align-items: center; justify-content: space-between; gap: 12px;',
        '  padding: 10px 14px; border-radius: 8px; font-size: 12px; line-height: 1.5;',
        '  border: 1px solid var(--wb-border-strong, rgba(255,255,255,0.16));',
        '  background: var(--wb-surface-elevated, rgba(255,255,255,0.06));',
        '  color: var(--wb-text, #f4f4f5);',
        '}',
        '.alert.tone-success { border-color: rgba(16,185,129,0.35); background: rgba(16,185,129,0.08); }',
        '.alert.tone-error { border-color: rgba(239,68,68,0.35); background: rgba(239,68,68,0.08); }',
        '.left { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }',
        '.dot {',
        '  width: 8px; height: 8px; border-radius: 999px; flex-shrink: 0;',
        '  background: var(--wb-accent, #3b82f6);',
        '}',
        '.alert.tone-success .dot { background: #10b981; }',
        '.alert.tone-warning .dot { background: var(--wb-accent, #3b82f6); }',
        '.alert.tone-error .dot { background: #ef4444; }',
        '.content { min-width: 0; display: flex; flex-direction: column; gap: 2px; }',
        '.title { font-weight: 600; color: var(--wb-text, #f4f4f5); display: none; }',
        '.title.show { display: block; }',
        '.body { color: var(--wb-text-secondary, #d4d4d8); }',
        '.actions { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; }'
      ].join('\\n');
      this._box = document.createElement('div');
      this._box.className = 'alert tone-info';
      var left = document.createElement('div');
      left.className = 'left';
      var dot = document.createElement('span');
      dot.className = 'dot';
      var content = document.createElement('div');
      content.className = 'content';
      this._titleEl = document.createElement('div');
      this._titleEl.className = 'title';
      var body = document.createElement('div');
      body.className = 'body';
      body.appendChild(document.createElement('slot'));
      content.appendChild(this._titleEl);
      content.appendChild(body);
      left.appendChild(dot);
      left.appendChild(content);

      var actions = document.createElement('div');
      actions.className = 'actions';
      var actionSlot = document.createElement('slot');
      actionSlot.name = 'actions';
      actions.appendChild(actionSlot);

      this._box.appendChild(left);
      this._box.appendChild(actions);
      this.shadowRoot.appendChild(style);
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
      var title = this.getAttribute('title') || '';
      this._titleEl.textContent = title;
      this._titleEl.className = title ? 'title show' : 'title';
    }
  }
  define('obox-alert', OboxAlertElement);

  /* ------------------------------------------------------------------------ */
  /*  <obox-tabs value="..."> + <obox-tab value="...">Label</obox-tab>        */
  /* ------------------------------------------------------------------------ */
  class OboxTabElement extends HTMLElement {
    static get observedAttributes() {
      return ['active', 'disabled'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      var style = document.createElement('style');
      style.textContent = SHARED_RESET + '\\n' + [
        ':host { display: inline-flex; }',
        'button {',
        '  appearance: none; border: none; border-radius: 5px; padding: 5px 12px;',
        '  font-family: inherit; font-size: 12px; font-weight: 500; line-height: 1.3;',
        '  background: transparent; color: var(--wb-text-secondary, #a1a1aa);',
        '  cursor: pointer; white-space: nowrap; transition: background-color 140ms ease, color 140ms ease;',
        '}',
        'button:hover:not(:disabled) { color: var(--wb-text, #f4f4f5); }',
        'button.active { background: var(--wb-accent, #3b82f6); color: var(--wb-accent-fg, #ffffff); }',
        'button:disabled { opacity: 0.45; cursor: not-allowed; }'
      ].join('\\n');
      this._btn = document.createElement('button');
      this._btn.type = 'button';
      this._btn.setAttribute('role', 'tab');
      this._btn.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(style);
      this.shadowRoot.appendChild(this._btn);
      this._btn.addEventListener('click', () => {
        if (this.hasAttribute('disabled')) return;
        this.dispatchEvent(new CustomEvent('obox-tab-select', {
          detail: { value: this.getAttribute('value') || '' },
          bubbles: true,
          composed: true
        }));
      });
    }
    connectedCallback() {
      this._sync();
    }
    attributeChangedCallback() {
      this._sync();
    }
    _sync() {
      var active = this.hasAttribute('active');
      this._btn.className = active ? 'active' : '';
      this._btn.setAttribute('aria-selected', active ? 'true' : 'false');
      this._btn.disabled = this.hasAttribute('disabled');
    }
  }
  define('obox-tab', OboxTabElement);

  class OboxTabsElement extends HTMLElement {
    static get observedAttributes() {
      return ['value'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      var style = document.createElement('style');
      style.textContent = SHARED_RESET + '\\n' + [
        ':host { display: inline-flex; }',
        '.bar {',
        '  display: inline-flex; align-items: center; gap: 3px; padding: 3px; border-radius: 7px;',
        '  background: var(--wb-bg, rgba(0,0,0,0.2));',
        '  border: 1px solid var(--wb-border, rgba(255,255,255,0.1));',
        '}'
      ].join('\\n');
      var bar = document.createElement('div');
      bar.className = 'bar';
      bar.setAttribute('role', 'tablist');
      bar.appendChild(document.createElement('slot'));
      this.shadowRoot.appendChild(style);
      this.shadowRoot.appendChild(bar);
      this._onTabSelect = (e) => {
        e.stopPropagation();
        var next = e.detail && typeof e.detail.value === 'string' ? e.detail.value : '';
        if (next === this.value) return;
        this.value = next;
        this.dispatchEvent(new CustomEvent('change', {
          detail: { value: next },
          bubbles: true,
          composed: true
        }));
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
      this._syncTabs();
    }
    disconnectedCallback() {
      this.removeEventListener('obox-tab-select', this._onTabSelect);
    }
    attributeChangedCallback() {
      this._syncTabs();
    }
    _syncTabs() {
      var cur = this.value;
      var tabs = this.querySelectorAll('obox-tab');
      for (var i = 0; i < tabs.length; i++) {
        var val = tabs[i].getAttribute('value') || '';
        if (cur ? val === cur : i === 0) tabs[i].setAttribute('active', '');
        else tabs[i].removeAttribute('active');
      }
    }
  }
  define('obox-tabs', OboxTabsElement);

  /* ------------------------------------------------------------------------ */
  /*  <obox-divider label="..." orientation="horizontal|vertical">            */
  /* ------------------------------------------------------------------------ */
  class OboxDividerElement extends HTMLElement {
    static get observedAttributes() {
      return ['label', 'orientation'];
    }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      var style = document.createElement('style');
      style.textContent = SHARED_RESET + '\\n' + [
        ':host { display: block; width: 100%; }',
        ':host([orientation="vertical"]) { display: inline-block; width: 1px; height: 100%; min-height: 16px; }',
        '.h { display: flex; align-items: center; gap: 10px; width: 100%; }',
        '.line { flex: 1; height: 1px; background: var(--wb-border, rgba(255,255,255,0.1)); }',
        '.lbl { font-size: 11px; color: var(--wb-text-muted, #71717a); white-space: nowrap; display: none; }',
        '.lbl.show { display: inline; }',
        '.v { width: 1px; height: 100%; background: var(--wb-border, rgba(255,255,255,0.1)); }'
      ].join('\\n');
      this._h = document.createElement('div');
      this._h.className = 'h';
      var l1 = document.createElement('span');
      l1.className = 'line';
      this._lbl = document.createElement('span');
      this._lbl.className = 'lbl';
      this._l2 = document.createElement('span');
      this._l2.className = 'line';
      this._h.appendChild(l1);
      this._h.appendChild(this._lbl);
      this._h.appendChild(this._l2);

      this._v = document.createElement('div');
      this._v.className = 'v';
      this._v.style.display = 'none';

      this.shadowRoot.appendChild(style);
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
      this._h.style.display = vertical ? 'none' : 'flex';
      this._v.style.display = vertical ? 'block' : 'none';
      var label = this.getAttribute('label') || '';
      this._lbl.textContent = label;
      this._lbl.className = label ? 'lbl show' : 'lbl';
      this._l2.style.display = label ? 'block' : 'none';
    }
  }
  define('obox-divider', OboxDividerElement);

  window.oboxUI = {
    version: '1.0.0',
    tags: ${JSON.stringify(OBOX_WEB_COMPONENT_TAGS)}
  };
})();
</script>`;

export const OBOX_WEB_COMPONENTS_BUNDLE = `${SANDBOX_OBOX_BASE_STYLE}${OBOX_WEB_COMPONENTS_SCRIPT}`;
