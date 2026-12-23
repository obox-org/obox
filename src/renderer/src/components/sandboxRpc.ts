import type {
  AiChatRequest,
  InputBoxOptions,
  MplRenderPngOptions,
  MplSubplotParams,
  MstscLaunchOptions,
  NetFetchOptions,
  OboxAPI,
  OpenNewWindowOptions,
  PyExecOptions,
  QuickPickItem,
  QuickPickOptions,
} from '../api/types';
import type { AppContribution, LocaleCode, ThemeContribution } from '../core/types';

/**
 * Lightweight RPC bridge injected into sandboxed HTML micro-frontends so HTML extensions
 * can call `window.obox.commands`, `window.obox.window`, `window.obox.python.matplotlib`, etc.
 */
const SANDBOX_OBOX_SHIM = `<script>
(function(){
  if (window.obox) return;
  var pending = new Map();
  var seq = 0;
  var MAX_PENDING = 64;
  var RPC_TIMEOUT_MS = 60000;
  var activeMplSurface = null;
  function settle(id, fn, val) {
    var entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    fn(val);
  }
  function call(method, args) {
    return new Promise(function(resolve, reject) {
      if (pending.size >= MAX_PENDING) {
        var oldestKey = pending.keys().next().value;
        if (oldestKey !== undefined) {
          var oldest = pending.get(oldestKey);
          pending.delete(oldestKey);
          if (oldest) {
            clearTimeout(oldest.timer);
            oldest.reject(new Error('obox RPC queue overflow'));
          }
        }
      }
      var id = 'rpc_' + (++seq) + '_' + Date.now();
      var timer = setTimeout(function() {
        var entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        entry.reject(new Error('obox RPC timeout: ' + method));
      }, RPC_TIMEOUT_MS);
      pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      window.parent.postMessage({ type: 'obox:rpc', requestId: id, method: method, args: args || [] }, '*');
    });
  }
  function onMessage(e) {
    if (!e.data || e.data.type !== 'obox:rpc:result') return;
    var p = pending.get(e.data.requestId);
    if (!p) return;
    if (e.data.error) settle(e.data.requestId, p.reject, new Error(e.data.error));
    else settle(e.data.requestId, p.resolve, e.data.result);
  }
  function mapMplCursor(code) {
    switch (Number(code)) {
      case 0: return 'pointer';
      case 2: return 'crosshair';
      case 3: return 'move';
      case 4: return 'wait';
      case 5: return 'ew-resize';
      case 6: return 'ns-resize';
      default: return 'default';
    }
  }
  function getMods(ev) {
    var m = [];
    if (ev.ctrlKey) m.push('ctrl');
    if (ev.altKey) m.push('alt');
    if (ev.shiftKey) m.push('shift');
    if (ev.metaKey) m.push('super');
    return m;
  }
  function resizeMplSurface(s, cssW, cssH, dpr) {
    var sw = Math.max(1, Math.round(cssW));
    var sh = Math.max(1, Math.round(cssH));
    var sd = Math.max(1, Math.min(3, dpr || 1));
    var pw = Math.max(1, Math.round(sw * sd));
    var ph = Math.max(1, Math.round(sh * sd));
    s.cssWidth = sw; s.cssHeight = sh; s.dpr = sd;
    s.wrapper.style.width = sw + 'px';
    s.wrapper.style.height = sh + 'px';
    if (s.canvas.width !== pw || s.canvas.height !== ph) { s.canvas.width = pw; s.canvas.height = ph; }
    s.canvas.style.width = sw + 'px'; s.canvas.style.height = sh + 'px';
    if (s.rubberband.width !== pw || s.rubberband.height !== ph) { s.rubberband.width = pw; s.rubberband.height = ph; }
    s.rubberband.style.width = sw + 'px'; s.rubberband.style.height = sh + 'px';
  }
  function drawMplPng(s, b64, mode) {
    return new Promise(function(resolve) {
      var img = new Image();
      function done() { img.onload = null; img.onerror = null; img.src = ''; resolve(); }
      img.onload = function() {
        var ctx = s.canvas.getContext('2d');
        if (ctx) {
          if (img.naturalWidth > 0 && img.naturalHeight > 0 && (s.canvas.width !== img.naturalWidth || s.canvas.height !== img.naturalHeight)) {
            s.canvas.width = img.naturalWidth; s.canvas.height = img.naturalHeight;
            s.rubberband.width = img.naturalWidth; s.rubberband.height = img.naturalHeight;
          }
          if (mode === 'full') ctx.clearRect(0, 0, s.canvas.width, s.canvas.height);
          ctx.drawImage(img, 0, 0);
        }
        done();
      };
      img.onerror = done;
      img.src = 'data:image/png;base64,' + b64;
    });
  }
  function drawMplRubberband(s, x0, y0, x1, y1) {
    var ctx = s.rubberband.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, s.rubberband.width, s.rubberband.height);
    if (x0 < 0 || y0 < 0 || x1 < 0 || y1 < 0) return;
    var h = s.rubberband.height;
    var rx = Math.min(x0, x1), ry = Math.min(h - y0, h - y1);
    var rw = Math.abs(x1 - x0), rh = Math.abs(y1 - y0);
    if (rw < 1 && rh < 1) return;
    ctx.save();
    ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.92)';
    ctx.lineWidth = Math.max(1, s.dpr);
    ctx.setLineDash([4 * s.dpr, 3 * s.dpr]);
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  }
  function applyMplResponse(s, res) {
    var chain = Promise.resolve();
    if (s && res) {
      if (res.width && res.height) resizeMplSurface(s, res.width, res.height, res.dpr || s.dpr);
      var msgs = Array.isArray(res.messages) ? res.messages : [];
      msgs.forEach(function(msg) {
        chain = chain.then(function() {
          if (msg.kind === 'json' && msg.data) {
            var d = msg.data;
            if (d.type === 'image_mode') s.imageMode = d.mode === 'diff' ? 'diff' : 'full';
            else if (d.type === 'message' && s.onCoordinatesChange) s.onCoordinatesChange(String(d.message || ''));
            else if (d.type === 'cursor') s.rubberband.style.cursor = mapMplCursor(d.cursor);
            else if (d.type === 'rubberband') drawMplRubberband(s, Number(d.x0 != null ? d.x0 : -1), Number(d.y0 != null ? d.y0 : -1), Number(d.x1 != null ? d.x1 : -1), Number(d.y1 != null ? d.y1 : -1));
            else if (d.type === 'resize' && Array.isArray(d.size) && d.size.length >= 2) resizeMplSurface(s, Number(d.size[0]), Number(d.size[1]), s.dpr);
          } else if (msg.kind === 'binary' && msg.data) {
            return drawMplPng(s, msg.data, s.imageMode);
          }
        });
      });
    }
    return chain.then(function() {
      var st = (res && res.toolbarState) || { mode: 'none', canBack: false, canForward: false, subplots: { left: 0.125, right: 0.9, bottom: 0.11, top: 0.88, wspace: 0.2, hspace: 0.2 } };
      if (s && s.onToolbarStateChange) s.onToolbarStateChange(st);
      return st;
    });
  }
  function mountMplSurface(container, dpr, opts) {
    if (activeMplSurface) { activeMplSurface.dispose(); activeMplSurface = null; }
    container.innerHTML = '';
    var wrapper = document.createElement('div');
    wrapper.style.position = 'relative';
    wrapper.style.display = 'inline-block';
    wrapper.style.userSelect = 'none';
    wrapper.style.outline = 'none';
    wrapper.tabIndex = 0;
    var canvas = document.createElement('canvas');
    canvas.style.display = 'block';
    canvas.style.borderRadius = '6px';
    var rubberband = document.createElement('canvas');
    rubberband.style.position = 'absolute';
    rubberband.style.left = '0';
    rubberband.style.top = '0';
    rubberband.style.display = 'block';
    rubberband.style.borderRadius = '6px';
    wrapper.appendChild(canvas);
    wrapper.appendChild(rubberband);
    container.appendChild(wrapper);
    var disposed = false, inFlight = false, pendingMotion = null, queue = [], pointerActive = false;
    var s = {
      wrapper: wrapper, canvas: canvas, rubberband: rubberband,
      cssWidth: 640, cssHeight: 420, dpr: dpr, imageMode: 'full',
      onCoordinatesChange: opts.onCoordinatesChange,
      onToolbarStateChange: opts.onToolbarStateChange,
      dispose: function() {
        disposed = true;
        rubberband.removeEventListener('mousedown', onDown);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        rubberband.removeEventListener('wheel', onWheel);
        rubberband.removeEventListener('contextmenu', onCtx);
        wrapper.removeEventListener('keydown', onKeyDown);
        wrapper.removeEventListener('keyup', onKeyUp);
        queue.length = 0; pendingMotion = null;
        canvas.width = 0; canvas.height = 0;
        rubberband.width = 0; rubberband.height = 0;
        wrapper.remove();
      }
    };
    function pump() {
      if (inFlight || disposed) return;
      inFlight = true;
      (function next() {
        if (disposed) { inFlight = false; return; }
        var ev = queue.shift();
        if (!ev && pendingMotion) { ev = pendingMotion; pendingMotion = null; }
        if (!ev) { inFlight = false; return; }
        call('python.matplotlib.webaggCommand', [{ op: 'event', event: ev }])
          .then(function(res) { return (!disposed && res && res.ok) ? applyMplResponse(s, res) : null; })
          .catch(function() {})
          .then(function() { next(); });
      })();
    }
    function enqueue(ev, coalesce) {
      if (disposed) return;
      if (coalesce) pendingMotion = ev; else queue.push(ev);
      pump();
    }
    function mousePayload(type, ev) {
      var r = rubberband.getBoundingClientRect();
      return { type: type, x: (ev.clientX - r.left) * s.dpr, y: (ev.clientY - r.top) * s.dpr, button: ev.button, buttons: ev.buttons, modifiers: getMods(ev), guiEvent: null };
    }
    function onDown(ev) { pointerActive = true; wrapper.focus({ preventScroll: true }); enqueue(mousePayload('button_press', ev), false); }
    function onMove(ev) {
      var r = rubberband.getBoundingClientRect();
      var inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      if (!inside && !pointerActive) return;
      enqueue(mousePayload('motion_notify', ev), true);
    }
    function onUp(ev) { if (!pointerActive) return; pointerActive = false; enqueue(mousePayload('button_release', ev), false); }
    function onWheel(ev) {
      ev.preventDefault();
      var r = rubberband.getBoundingClientRect();
      enqueue({ type: 'scroll', x: (ev.clientX - r.left) * s.dpr, y: (ev.clientY - r.top) * s.dpr, step: ev.deltaY < 0 ? 1 : -1, button: ev.deltaY < 0 ? 'up' : 'down', buttons: ev.buttons, modifiers: getMods(ev), guiEvent: null }, false);
    }
    function onCtx(ev) { ev.preventDefault(); }
    function onKeyDown(ev) { enqueue({ type: 'key_press', key: ev.key, modifiers: getMods(ev), guiEvent: null }, false); }
    function onKeyUp(ev) { enqueue({ type: 'key_release', key: ev.key, modifiers: getMods(ev), guiEvent: null }, false); }
    rubberband.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    rubberband.addEventListener('wheel', onWheel, { passive: false });
    rubberband.addEventListener('contextmenu', onCtx);
    wrapper.addEventListener('keydown', onKeyDown);
    wrapper.addEventListener('keyup', onKeyUp);
    activeMplSurface = s;
    return s;
  }
  function cleanup() {
    if (activeMplSurface) { activeMplSurface.dispose(); activeMplSurface = null; }
    window.removeEventListener('message', onMessage);
    pending.forEach(function(entry) { clearTimeout(entry.timer); });
    pending.clear();
  }
  window.addEventListener('message', onMessage);
  window.addEventListener('pagehide', cleanup);
  window.addEventListener('unload', cleanup);
  window.obox = {
    commands: {
      executeCommand: function(cmd) { return call('commands.executeCommand', Array.prototype.slice.call(arguments)); }
    },
    window: {
      openWindow: function(opts) { return call('window.openWindow', [opts]); },
      showInformationMessage: function(msg) { return call('window.showInformationMessage', Array.prototype.slice.call(arguments)); },
      showWarningMessage: function(msg) { return call('window.showWarningMessage', Array.prototype.slice.call(arguments)); },
      showErrorMessage: function(msg) { return call('window.showErrorMessage', Array.prototype.slice.call(arguments)); },
      showInputBox: function(opts) { return call('window.showInputBox', [opts]); },
      showQuickPick: function(items, opts) { return call('window.showQuickPick', [items, opts]); }
    },
    env: {
      clipboard: {
        writeText: function(text) { return call('env.clipboard.writeText', [text]); },
        readText: function() { return call('env.clipboard.readText', []); }
      },
      openExternal: function(url) { return call('env.openExternal', [url]); },
      openPath: function(targetPath) { return call('env.openPath', [targetPath]); },
      showItemInFolder: function(targetPath) { return call('env.showItemInFolder', [targetPath]); },
      launchMstsc: function(options) { return call('env.launchMstsc', [options]); },
      getRuntimeInfo: function() { return call('env.getRuntimeInfo', []); }
    },
    db: {
      open: function(dbName) {
        var name = dbName || 'data.db';
        return call('db.open', [name]).then(function(info) {
          return {
            dbName: name,
            dbPath: info.dbPath,
            engine: info.engine,
            exec: function(sql) { return call('db.exec', [sql, name]); },
            run: function(sql, params) { return call('db.run', [sql, params || [], name]); },
            query: function(sql, params) { return call('db.query', [sql, params || [], name]); },
            get: function(sql, params) { return call('db.get', [sql, params || [], name]); },
            close: function() { return call('db.close', [name]); }
          };
        });
      },
      exec: function(sql, dbName) { return call('db.exec', [sql, dbName || 'data.db']); },
      run: function(sql, params, dbName) { return call('db.run', [sql, params || [], dbName || 'data.db']); },
      query: function(sql, params, dbName) { return call('db.query', [sql, params || [], dbName || 'data.db']); },
      get: function(sql, params, dbName) { return call('db.get', [sql, params || [], dbName || 'data.db']); },
      close: function(dbName) { return call('db.close', [dbName || 'data.db']); }
    },
    python: {
      usesMatplotlib: function(code) {
        var low = String(code || '').toLowerCase();
        return low.indexOf('matplotlib') !== -1 || low.indexOf('pyplot') !== -1 || low.indexOf('plt.') !== -1 || low.indexOf('mpl_toolkits') !== -1;
      },
      getRuntimeInfo: function() { return call('python.getRuntimeInfo', []); },
      exec: function(code, options) { return call('python.exec', [code, options]); },
      listPackages: function() { return call('python.listPackages', []); },
      installPackage: function(pkgSpec) { return call('python.installPackage', [pkgSpec]); },
      uninstallPackage: function(pkgName) { return call('python.uninstallPackage', [pkgName]); },
      matplotlib: {
        webaggCommand: function(command) { return call('python.matplotlib.webaggCommand', [command]); },
        renderPng: function(options) { return call('python.matplotlib.renderPng', [options]); },
        renderToCanvas: function(options) {
          var opts = options || {};
          var dpr = Math.min(window.devicePixelRatio || 1, 2);
          var surface = mountMplSurface(opts.container, dpr, opts);
          return call('python.matplotlib.webaggCommand', [{
            op: 'render',
            code: String(opts.code || ''),
            theme: opts.theme || { classic: true },
            dpr: dpr
          }]).then(function(res) {
            if (!res || !res.ok) {
              return {
                ok: false,
                stdout: (res && res.stdout) || '',
                stderr: (res && res.stderr) || (res && res.error) || 'Matplotlib WebAgg render failed',
                durationMs: (res && res.durationMs) || 0,
                figureCount: (res && res.figureCount) || 0,
                error: (res && res.error) || 'Matplotlib WebAgg render failed'
              };
            }
            return applyMplResponse(surface, res).then(function(toolbarState) {
              return {
                ok: true,
                stdout: res.stdout || '',
                stderr: res.stderr || '',
                durationMs: res.durationMs || 0,
                figureCount: res.figureCount || 0,
                subplots: res.subplots || toolbarState.subplots
              };
            });
          });
        },
        toolbarAction: function(action) {
          return call('python.matplotlib.webaggCommand', [{ op: 'toolbar', action: action }])
            .then(function(res) { return applyMplResponse(activeMplSurface, res); });
        },
        getToolbarState: function() {
          return call('python.matplotlib.webaggCommand', [{ op: 'get_state' }])
            .then(function(res) { return applyMplResponse(activeMplSurface, res); });
        },
        adjustSubplots: function(params) {
          return call('python.matplotlib.webaggCommand', [{ op: 'subplots', params: params }])
            .then(function(res) { return applyMplResponse(activeMplSurface, res); });
        },
        toggleGrid: function(enabled) {
          return call('python.matplotlib.webaggCommand', [{ op: 'grid', enabled: Boolean(enabled) }])
            .then(function(res) { return applyMplResponse(activeMplSurface, res); });
        },
        exportPngBase64: function(dpi) { return call('python.matplotlib.exportPngBase64', [dpi || 200]); },
        dispose: function() {
          if (activeMplSurface) { activeMplSurface.dispose(); activeMplSurface = null; }
          return call('python.matplotlib.dispose', []);
        }
      }
    },
    net: {
      fetch: function(url, options) { return call('net.fetch', [url, options]); },
      getProxyConfig: function() { return call('net.getProxyConfig', []); }
    },
    ai: {
      chat: function(request) { return call('ai.chat', [request]); },
      getConfig: function() { return call('ai.getConfig', []); },
      listModels: function() { return call('ai.listModels', []); }
    },
    workspace: {
      getConfiguration: function(section) {
        return {
          get: function(key) { return call('workspace.getConfig', [section, key]); },
          update: function(key, value) { return call('workspace.updateConfig', [section, key, value]); }
        };
      }
    }
  };
})();
</script>`;

export function injectOboxShim(html: string): string {
  if (html.includes('</head>')) {
    return html.replace('</head>', `${SANDBOX_OBOX_SHIM}</head>`);
  }
  return `${SANDBOX_OBOX_SHIM}${html}`;
}

export function postSandboxHostContext(
  targetWindow: Window | null | undefined,
  app: AppContribution,
  theme: ThemeContribution,
  locale: LocaleCode,
): void {
  if (!targetWindow) return;

  targetWindow.postMessage(
    {
      type: 'obox:theme',
      themeId: theme.id,
      themeType: theme.type,
      glass: Boolean(theme.glass),
      tokens: theme.tokens,
      locale,
    },
    '*',
  );

  const fallbackMessages = app.i18nBundles?.['en-US'] ?? {};
  const activeMessages = app.i18nBundles?.[locale] ?? {};
  targetWindow.postMessage(
    {
      type: 'obox:i18n',
      locale,
      fallbackLocale: 'en-US',
      messages: { ...fallbackMessages, ...activeMessages },
    },
    '*',
  );
}

async function handleWindowRpc(obox: OboxAPI, method: string, args: unknown[]): Promise<unknown> {
  switch (method) {
    case 'window.openWindow': {
      const handle = await obox.window.openWindow(args[0] as OpenNewWindowOptions);
      return { id: handle.id, title: handle.title, target: handle.target };
    }
    case 'window.showInformationMessage':
      return obox.window.showInformationMessage(String(args[0] ?? ''), ...args.slice(1).map(String));
    case 'window.showWarningMessage':
      return obox.window.showWarningMessage(String(args[0] ?? ''), ...args.slice(1).map(String));
    case 'window.showErrorMessage':
      return obox.window.showErrorMessage(String(args[0] ?? ''), ...args.slice(1).map(String));
    case 'window.showInputBox':
      return obox.window.showInputBox(args[0] as InputBoxOptions | undefined);
    case 'window.showQuickPick':
      return obox.window.showQuickPick(
        (Array.isArray(args[0]) ? args[0] : []) as Array<QuickPickItem | string>,
        args[1] as QuickPickOptions | undefined,
      );
    default:
      throw new Error(`Unknown obox RPC method: ${method}`);
  }
}

async function handlePythonRpc(obox: OboxAPI, method: string, args: unknown[]): Promise<unknown> {
  switch (method) {
    case 'python.getRuntimeInfo':
      return obox.python.getRuntimeInfo();
    case 'python.exec':
      return obox.python.exec(String(args[0] ?? ''), args[1] as PyExecOptions | undefined);
    case 'python.listPackages':
      return obox.python.listPackages();
    case 'python.installPackage':
      return obox.python.installPackage(String(args[0] ?? ''));
    case 'python.uninstallPackage':
      return obox.python.uninstallPackage(String(args[0] ?? ''));
    case 'python.matplotlib.webaggCommand':
      return obox.python.matplotlib.webaggCommand((args[0] ?? {}) as Record<string, unknown>);
    case 'python.matplotlib.renderPng':
      return obox.python.matplotlib.renderPng((args[0] ?? {}) as MplRenderPngOptions);
    case 'python.matplotlib.toolbarAction':
      return obox.python.matplotlib.toolbarAction(
        String(args[0] ?? 'home') as 'home' | 'back' | 'forward' | 'pan' | 'zoom',
      );
    case 'python.matplotlib.getToolbarState':
      return obox.python.matplotlib.getToolbarState();
    case 'python.matplotlib.adjustSubplots':
      return obox.python.matplotlib.adjustSubplots((args[0] ?? {}) as MplSubplotParams);
    case 'python.matplotlib.toggleGrid':
      await obox.python.matplotlib.toggleGrid(Boolean(args[0]));
      return true;
    case 'python.matplotlib.exportPngBase64':
      return obox.python.matplotlib.exportPngBase64(
        typeof args[0] === 'number' ? args[0] : undefined,
      );
    case 'python.matplotlib.dispose':
      await obox.python.matplotlib.dispose();
      return true;
    default:
      throw new Error(`Unknown obox Python RPC method: ${method}`);
  }
}

export interface SandboxRpcContext {
  extensionId: string;
}

async function handleDbRpc(
  obox: OboxAPI,
  method: string,
  args: unknown[],
  extensionId: string,
): Promise<unknown> {
  switch (method) {
    case 'db.open': {
      const dbName = typeof args[0] === 'string' && args[0].trim() ? args[0].trim() : 'data.db';
      const handle = await obox.db.open(extensionId, dbName);
      return {
        ok: true,
        extensionId: handle.extensionId,
        dbName: handle.dbName,
        dbPath: handle.dbPath,
        engine: handle.engine,
      };
    }
    case 'db.exec':
      return obox.db.exec(
        extensionId,
        String(args[0] ?? ''),
        typeof args[1] === 'string' ? args[1] : undefined,
      );
    case 'db.run':
      return obox.db.run(
        extensionId,
        String(args[0] ?? ''),
        Array.isArray(args[1]) ? args[1] : [],
        typeof args[2] === 'string' ? args[2] : undefined,
      );
    case 'db.query':
      return obox.db.query(
        extensionId,
        String(args[0] ?? ''),
        Array.isArray(args[1]) ? args[1] : [],
        typeof args[2] === 'string' ? args[2] : undefined,
      );
    case 'db.get':
      return obox.db.get(
        extensionId,
        String(args[0] ?? ''),
        Array.isArray(args[1]) ? args[1] : [],
        typeof args[2] === 'string' ? args[2] : undefined,
      );
    case 'db.close':
      return obox.db.close(extensionId, typeof args[0] === 'string' ? args[0] : undefined);
    default:
      throw new Error(`Unknown obox DB RPC method: ${method}`);
  }
}

export async function dispatchSandboxRpc(
  obox: OboxAPI,
  method: string,
  args: unknown[],
  context?: SandboxRpcContext,
): Promise<unknown> {
  if (method.startsWith('window.')) {
    return handleWindowRpc(obox, method, args);
  }
  if (method.startsWith('python.')) {
    return handlePythonRpc(obox, method, args);
  }
  if (method.startsWith('db.')) {
    const extId = context?.extensionId?.trim();
    if (!extId) {
      throw new Error('Extension identity is required to access local SQLite3 database.');
    }
    return handleDbRpc(obox, method, args, extId);
  }
  switch (method) {
    case 'commands.executeCommand':
      return obox.commands.executeCommand(String(args[0] ?? ''), ...args.slice(1));
    case 'env.clipboard.writeText':
      await obox.env.clipboard.writeText(String(args[0] ?? ''));
      return true;
    case 'env.clipboard.readText':
      return obox.env.clipboard.readText();
    case 'env.openExternal':
      return obox.env.openExternal(String(args[0] ?? ''));
    case 'env.openPath':
      return obox.env.openPath(String(args[0] ?? ''));
    case 'env.showItemInFolder':
      return obox.env.showItemInFolder(String(args[0] ?? ''));
    case 'env.launchMstsc':
      return obox.env.launchMstsc((args[0] ?? {}) as MstscLaunchOptions);
    case 'env.getRuntimeInfo':
      return {
        platform: obox.env.platform,
        isElectron: obox.env.isElectron,
        language: obox.env.language,
      };
    case 'net.fetch':
      return obox.net.fetch(String(args[0] ?? ''), args[1] as NetFetchOptions | undefined);
    case 'net.getProxyConfig':
      return obox.net.getProxyConfig();
    case 'ai.chat':
      return obox.ai.chat((args[0] ?? {}) as AiChatRequest);
    case 'ai.getConfig':
      return obox.ai.getConfig();
    case 'ai.listModels':
      return obox.ai.listModels();
    case 'workspace.getConfig': {
      const cfg = obox.workspace.getConfiguration(typeof args[0] === 'string' ? args[0] : undefined);
      return cfg.get(String(args[1] ?? ''));
    }
    case 'workspace.updateConfig': {
      const cfg = obox.workspace.getConfiguration(typeof args[0] === 'string' ? args[0] : undefined);
      await cfg.update(String(args[1] ?? ''), args[2]);
      return true;
    }
    default:
      throw new Error(`Unknown obox RPC method: ${method}`);
  }
}
