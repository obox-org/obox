import { OBOX_WEB_COMPONENTS_BUNDLE } from './oboxWebComponents';

/**
 * Shared sandbox bridge script injected into HTML and Vite-compiled extension micro-frontends.
 * Used by both:
 *   - Electron main-process loopback extension static server (`src/main/system/internalBridge.ts`)
 *   - Renderer `srcDoc` fallback (`src/renderer/src/components/sandboxRpc.ts`)
 */
export const SANDBOX_OBOX_SHIM = `<script>
(function(){
  if (window.obox) return;
  var pending = new Map();
  var notifActionListeners = new Set();
  var themeListeners = new Set();
  var i18nListeners = new Set();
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
  function call(method, args, timeoutMs) {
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
      var waitMs = (typeof timeoutMs === 'number' && timeoutMs > 0) ? timeoutMs : RPC_TIMEOUT_MS;
      var timer = setTimeout(function() {
        var entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        entry.reject(new Error('obox RPC timeout: ' + method));
      }, waitMs);
      pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      window.parent.postMessage({ type: 'obox:rpc', requestId: id, method: method, args: args || [] }, '*');
    });
  }
  function applyThemeTokens(msg) {
    if (!msg || !msg.tokens || typeof document === 'undefined') return;
    var root = document.documentElement;
    if (!root) return;
    var map = {
      bg: '--wb-bg',
      surface: '--wb-surface',
      surfaceElevated: '--wb-surface-elevated',
      surfaceHover: '--wb-surface-hover',
      titlebar: '--wb-titlebar',
      activitybar: '--wb-activitybar',
      sidebar: '--wb-sidebar',
      statusbar: '--wb-statusbar',
      statusbarText: '--wb-statusbar-text',
      border: '--wb-border',
      borderStrong: '--wb-border-strong',
      text: '--wb-text',
      textSecondary: '--wb-text-secondary',
      textMuted: '--wb-text-muted',
      accent: '--wb-accent',
      accentHover: '--wb-accent-hover',
      accentFg: '--wb-accent-fg',
      accentSoft: '--wb-accent-soft',
      inputBg: '--wb-input-bg'
    };
    Object.keys(map).forEach(function(k) {
      if (typeof msg.tokens[k] === 'string') {
        root.style.setProperty(map[k], msg.tokens[k]);
      }
    });
    if (msg.themeType === 'light' || msg.themeType === 'dark') {
      root.setAttribute('data-theme', msg.themeType);
      if (msg.transparent || root.classList.contains('obox-transparent')) {
        root.style.colorScheme = 'normal';
      } else {
        root.style.colorScheme = msg.themeType;
      }
    }
    if (typeof msg.fontFamilyCss === 'string' && msg.fontFamilyCss) {
      root.style.setProperty('--wb-font-family', msg.fontFamilyCss);
    }
    if (typeof msg.fontSize === 'number' && isFinite(msg.fontSize)) {
      root.style.setProperty('--wb-font-size', msg.fontSize + 'px');
    }
    if (msg.themeId) root.setAttribute('data-theme-id', String(msg.themeId));
    if (msg.glass) root.setAttribute('data-glass', 'true');
    else root.removeAttribute('data-glass');
  }
  function onMessage(e) {
    if (!e.data || typeof e.data !== 'object') return;
    if (e.data.type === 'obox:rpc:result') {
      var p = pending.get(e.data.requestId);
      if (!p) return;
      if (e.data.error) settle(e.data.requestId, p.reject, new Error(e.data.error));
      else settle(e.data.requestId, p.resolve, e.data.result);
      return;
    }
    if (e.data.type === 'obox:theme') {
      applyThemeTokens(e.data);
      window.__oboxTheme = e.data;
      themeListeners.forEach(function(cb) { try { cb(e.data); } catch (_) {} });
      return;
    }
    if (e.data.type === 'obox:i18n') {
      window.__oboxI18n = e.data;
      i18nListeners.forEach(function(cb) { try { cb(e.data); } catch (_) {} });
      return;
    }
    if (e.data.type === 'obox:notification:action' && e.data.event) {
      notifActionListeners.forEach(function(cb) { try { cb(e.data.event); } catch (_) {} });
    }
  }
  function mapMplCursor(code) {
    if (typeof code === 'string') {
      var trimmed = code.trim().toLowerCase();
      if (trimmed === 'pointer' || trimmed === 'default' || trimmed === 'crosshair' || trimmed === 'move' || trimmed === 'wait' || trimmed === 'ew-resize' || trimmed === 'ns-resize' || trimmed === 'grab' || trimmed === 'grabbing') {
        return trimmed;
      }
    }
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
    if (ev.metaKey) m.push('meta');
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
    s.canvas.style.width = sw + 'px'; s.canvas.style.height = sh + 'px';
    s.rubberband.style.width = sw + 'px'; s.rubberband.style.height = sh + 'px';
    if (!s.hasFrame) {
      if (s.canvas.width !== pw || s.canvas.height !== ph) { s.canvas.width = pw; s.canvas.height = ph; }
      if (s.rubberband.width !== pw || s.rubberband.height !== ph) { s.rubberband.width = pw; s.rubberband.height = ph; }
    }
  }
  function drawMplPng(s, b64, mode) {
    return new Promise(function(resolve) {
      var img = new Image();
      function done() { img.onload = null; img.onerror = null; img.src = ''; resolve(); }
      img.onload = function() {
        var ctx = s.canvas.getContext('2d');
        if (ctx && img.naturalWidth > 0 && img.naturalHeight > 0) {
          var dimsChanged = s.canvas.width !== img.naturalWidth || s.canvas.height !== img.naturalHeight;
          if (dimsChanged) {
            if (mode === 'diff' && s.hasFrame && s.canvas.width > 0 && s.canvas.height > 0) {
              var tmp = document.createElement('canvas');
              tmp.width = s.canvas.width; tmp.height = s.canvas.height;
              var tctx = tmp.getContext('2d');
              if (tctx) tctx.drawImage(s.canvas, 0, 0);
              s.canvas.width = img.naturalWidth; s.canvas.height = img.naturalHeight;
              s.rubberband.width = img.naturalWidth; s.rubberband.height = img.naturalHeight;
              ctx = s.canvas.getContext('2d');
              if (ctx) ctx.drawImage(tmp, 0, 0);
            } else {
              s.canvas.width = img.naturalWidth; s.canvas.height = img.naturalHeight;
              s.rubberband.width = img.naturalWidth; s.rubberband.height = img.naturalHeight;
              ctx = s.canvas.getContext('2d');
            }
          }
          if (ctx) {
            if (mode === 'full' || !s.hasFrame) ctx.clearRect(0, 0, s.canvas.width, s.canvas.height);
            ctx.drawImage(img, 0, 0);
            s.hasFrame = true;
            if (s.resetPreview) s.resetPreview();
          }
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
  function drawMplRubberbandLocal(s, x0, y0, x1, y1) {
    var ctx = s.rubberband.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, s.rubberband.width, s.rubberband.height);
    var rx = Math.min(x0, x1), ry = Math.min(y0, y1);
    var rw = Math.abs(x1 - x0), rh = Math.abs(y1 - y0);
    if (rw < 2 && rh < 2) return;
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
    var cursorUpdated = false;
    if (s && res) {
      if (res.width && res.height) resizeMplSurface(s, res.width, res.height, res.dpr || s.dpr);
      var msgs = Array.isArray(res.messages) ? res.messages : [];
      msgs.forEach(function(msg) {
        chain = chain.then(function() {
          if (msg.kind === 'json' && msg.data) {
            var d = msg.data;
            if (d.type === 'image_mode') s.imageMode = d.mode === 'diff' ? 'diff' : 'full';
            else if (d.type === 'message' && s.onCoordinatesChange) s.onCoordinatesChange(String(d.message || ''));
            else if (d.type === 'cursor') { cursorUpdated = true; s.rubberband.style.cursor = mapMplCursor(d.cursor); }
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
      if (s) {
        s.toolbarMode = st.mode || 'none';
        if (!cursorUpdated) {
          s.rubberband.style.cursor = st.mode === 'pan' ? 'move' : st.mode === 'zoom' ? 'crosshair' : 'default';
        }
      }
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
    wrapper.style.overflow = 'hidden';
    wrapper.style.borderRadius = '6px';
    wrapper.style.userSelect = 'none';
    wrapper.style.outline = 'none';
    wrapper.tabIndex = 0;
    var canvas = document.createElement('canvas');
    canvas.style.display = 'block';
    canvas.style.borderRadius = '6px';
    canvas.style.willChange = 'transform';
    var rubberband = document.createElement('canvas');
    rubberband.style.position = 'absolute';
    rubberband.style.left = '0';
    rubberband.style.top = '0';
    rubberband.style.display = 'block';
    rubberband.style.borderRadius = '6px';
    wrapper.appendChild(canvas);
    wrapper.appendChild(rubberband);
    container.appendChild(wrapper);
    var disposed = false, inFlight = false, pendingMotion = null, pendingWheel = null, queue = [], pointerActive = false;
    var lastMotionAt = 0, lastMotionX = -1, lastMotionY = -1;
    var dragButton = 0, panStartX = 0, panStartY = 0, curClientX = 0, curClientY = 0;
    var zoomStartX = 0, zoomStartY = 0, localZoomDrag = false, wheelPreviewScale = 1;
    var s = {
      wrapper: wrapper, canvas: canvas, rubberband: rubberband,
      cssWidth: 640, cssHeight: 420, dpr: dpr, imageMode: 'full', hasFrame: false,
      toolbarMode: 'none',
      onCoordinatesChange: opts.onCoordinatesChange,
      onToolbarStateChange: opts.onToolbarStateChange,
      resetPreview: function() {
        wheelPreviewScale = 1;
        canvas.style.transform = '';
        canvas.style.transformOrigin = '';
        if (pointerActive && s.toolbarMode === 'pan' && dragButton === 0) {
          panStartX = curClientX;
          panStartY = curClientY;
        }
      },
      dispose: function() {
        disposed = true;
        s.hasFrame = false;
        rubberband.removeEventListener('mousedown', onDown);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        rubberband.removeEventListener('wheel', onWheel);
        rubberband.removeEventListener('contextmenu', onCtx);
        wrapper.removeEventListener('keydown', onKeyDown);
        wrapper.removeEventListener('keyup', onKeyUp);
        queue.length = 0; pendingMotion = null; pendingWheel = null;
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
        if (!ev && pendingWheel) { ev = pendingWheel; pendingWheel = null; }
        if (!ev && pendingMotion) { ev = pendingMotion; pendingMotion = null; }
        if (!ev) { inFlight = false; return; }
        call('python.matplotlib.webaggCommand', [{ op: 'event', event: ev }], 90000)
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
    function scaledCoords(ev) {
      var r = rubberband.getBoundingClientRect();
      var sx = r.width > 0 && s.canvas.width > 0 ? (s.canvas.width / r.width) : s.dpr;
      var sy = r.height > 0 && s.canvas.height > 0 ? (s.canvas.height / r.height) : s.dpr;
      return { x: (ev.clientX - r.left) * sx, y: (ev.clientY - r.top) * sy, rect: r };
    }
    function mousePayload(type, ev) {
      var c = scaledCoords(ev);
      return { type: type, x: c.x, y: c.y, button: ev.button, buttons: ev.buttons, modifiers: getMods(ev), guiEvent: null };
    }
    function onDown(ev) {
      ev.preventDefault();
      pointerActive = true;
      dragButton = ev.button;
      panStartX = ev.clientX; panStartY = ev.clientY;
      curClientX = ev.clientX; curClientY = ev.clientY;
      wrapper.focus({ preventScroll: true });
      if (s.toolbarMode === 'zoom' && ev.button === 0) {
        var c = scaledCoords(ev);
        zoomStartX = c.x; zoomStartY = c.y;
        localZoomDrag = true;
      } else {
        localZoomDrag = false;
      }
      enqueue(mousePayload('button_press', ev), false);
    }
    function onMove(ev) {
      if (!s.hasFrame) return;
      curClientX = ev.clientX; curClientY = ev.clientY;
      var r = rubberband.getBoundingClientRect();
      var inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      if (!inside && !pointerActive) return;
      // 60fps client-side local rubberband during zoom box drag (no mid-drag Python round-trips!)
      if (pointerActive && localZoomDrag) {
        var zc = scaledCoords(ev);
        drawMplRubberbandLocal(s, zoomStartX, zoomStartY, zc.x, zc.y);
        return;
      }
      // 60fps GPU-accelerated CSS pan preview while Python frame renders
      if (pointerActive && s.toolbarMode === 'pan' && dragButton === 0) {
        var dx = ev.clientX - panStartX;
        var dy = ev.clientY - panStartY;
        canvas.style.transform = 'translate3d(' + Math.round(dx) + 'px,' + Math.round(dy) + 'px,0)';
      }
      var now = Date.now();
      var minInterval = pointerActive ? 36 : 95;
      var mx = Math.round(ev.clientX - r.left), my = Math.round(ev.clientY - r.top);
      if (mx === lastMotionX && my === lastMotionY) return;
      if (now - lastMotionAt < minInterval) return;
      lastMotionAt = now; lastMotionX = mx; lastMotionY = my;
      enqueue(mousePayload('motion_notify', ev), true);
    }
    function onUp(ev) {
      if (!pointerActive) return;
      pointerActive = false;
      if (localZoomDrag) {
        localZoomDrag = false;
        drawMplRubberband(s, -1, -1, -1, -1);
        enqueue(mousePayload('motion_notify', ev), false);
      }
      enqueue(mousePayload('button_release', ev), false);
    }
    function onWheel(ev) {
      ev.preventDefault();
      if (!s.hasFrame) return;
      var step = ev.deltaY < 0 ? 1 : -1;
      var c = scaledCoords(ev);
      var ox = Math.max(0, Math.min(c.rect.width, ev.clientX - c.rect.left));
      var oy = Math.max(0, Math.min(c.rect.height, ev.clientY - c.rect.top));
      wheelPreviewScale = Math.max(0.5, Math.min(2.4, wheelPreviewScale * (step > 0 ? 1.12 : 0.89)));
      canvas.style.transformOrigin = Math.round(ox) + 'px ' + Math.round(oy) + 'px';
      canvas.style.transform = 'scale(' + wheelPreviewScale.toFixed(3) + ')';
      if (pendingWheel) {
        pendingWheel.step = Math.max(-12, Math.min(12, pendingWheel.step + step));
        pendingWheel.x = c.x; pendingWheel.y = c.y;
      } else {
        pendingWheel = { type: 'scroll', x: c.x, y: c.y, step: step, button: 0, buttons: ev.buttons, modifiers: getMods(ev), guiEvent: null };
      }
      pump();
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
    notifActionListeners.clear();
    themeListeners.clear();
    i18nListeners.clear();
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
      closeWindow: function(id) { return call('window.closeWindow', [id]); },
      getBounds: function() { return call('window.getBounds', []); },
      setBounds: function(bounds) { return call('window.setBounds', [bounds]); },
      showInformationMessage: function(msg) { return call('window.showInformationMessage', Array.prototype.slice.call(arguments)); },
      showWarningMessage: function(msg) { return call('window.showWarningMessage', Array.prototype.slice.call(arguments)); },
      showErrorMessage: function(msg) { return call('window.showErrorMessage', Array.prototype.slice.call(arguments)); },
      showInputBox: function(opts) { return call('window.showInputBox', [opts]); },
      showQuickPick: function(items, opts) { return call('window.showQuickPick', [items, opts]); },
      showNotification: function(opts) { return call('window.showNotification', [opts]); },
      closeNotification: function(id) { return call('window.closeNotification', [id]); },
      showOpenDialog: function(opts) { return call('window.showOpenDialog', [opts], 300000); },
      showSaveDialog: function(opts) { return call('window.showSaveDialog', [opts], 300000); },
      showRemoteOpenDialog: function(opts) { return call('window.showRemoteOpenDialog', [opts], 600000); },
      showRemoteDirectoryDialog: function(opts) { return call('window.showRemoteDirectoryDialog', [opts], 600000); },
      customizeCurrentWindow: function(patch) { return call('window.customizeCurrentWindow', [patch]); },
      onDidNotificationAction: function(cb) {
        if (typeof cb === 'function') notifActionListeners.add(cb);
        return { dispose: function() { notifActionListeners.delete(cb); } };
      },
      onDidChangeTheme: function(cb) {
        if (typeof cb === 'function') {
          themeListeners.add(cb);
          if (window.__oboxTheme) { try { cb(window.__oboxTheme); } catch (_) {} }
        }
        return { dispose: function() { themeListeners.delete(cb); } };
      }
    },
    l10n: {
      onDidChange: function(cb) {
        if (typeof cb === 'function') {
          i18nListeners.add(cb);
          if (window.__oboxI18n) { try { cb(window.__oboxI18n); } catch (_) {} }
        }
        return { dispose: function() { i18nListeners.delete(cb); } };
      }
    },
    env: {
      clipboard: {
        writeText: function(text) { return call('env.clipboard.writeText', [text]); },
        readText: function() { return call('env.clipboard.readText', []); },
        writeImage: function(dataUrl) { return call('env.clipboard.writeImage', [dataUrl]); }
      },
      listCaptureSources: function(opts) { return call('env.listCaptureSources', [opts]); },
      captureScreen: function(opts) { return call('env.captureScreen', [opts]); },
      selectScreenRegion: function(opts) { return call('env.selectScreenRegion', [opts], 300000); },
      setRecordingIndicator: function(opts) { return call('env.setRecordingIndicator', [opts]); },
      saveBase64File: function(filePath, base64Data) { return call('env.saveBase64File', [filePath, base64Data]); },
      openExternal: function(url) { return call('env.openExternal', [url]); },
      openPath: function(targetPath) { return call('env.openPath', [targetPath]); },
      showItemInFolder: function(targetPath) { return call('env.showItemInFolder', [targetPath]); },
      launchMstsc: function(options) { return call('env.launchMstsc', [options]); },
      getRuntimeInfo: function() { return call('env.getRuntimeInfo', []); }
    },
    keybindings: {
      list: function() { return call('keybindings.list', []); },
      getConflicts: function() { return call('keybindings.getConflicts', []); },
      register: function(binding) { return call('keybindings.register', [binding]); },
      unregister: function(id) { return call('keybindings.unregister', [id]); }
    },
    tray: {
      listMenuItems: function() { return call('tray.listMenuItems', []); },
      registerMenuItem: function(item) { return call('tray.registerMenuItem', [item]); },
      unregisterMenuItem: function(id) { return call('tray.unregisterMenuItem', [id]); }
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
      exec: function(code, options) {
        var t = options && typeof options.timeoutMs === 'number' ? options.timeoutMs + 5000 : undefined;
        return call('python.exec', [code, options], t);
      },
      callFile: function(options) {
        var t = options && typeof options.timeoutMs === 'number' ? options.timeoutMs + 5000 : undefined;
        return call('python.callFile', [options], t);
      },
      runFile: function(filePath, options) {
        var t = options && typeof options.timeoutMs === 'number' ? options.timeoutMs + 5000 : undefined;
        return call('python.runFile', [filePath, options], t);
      },
      compileToPyd: function(options) {
        var t = options && typeof options.timeoutMs === 'number' ? options.timeoutMs + 15000 : 315000;
        return call('python.compileToPyd', [options], t);
      },
      analyzeOix: function(oixPath) { return call('python.analyzeOix', [oixPath], 60000); },
      compileOix: function(options) {
        var t = options && typeof options.timeoutMs === 'number' ? options.timeoutMs * 4 + 30000 : 900000;
        return call('python.compileOix', [options], t);
      },
      listPackages: function() { return call('python.listPackages', []); },
      installPackage: function(pkgSpec) { return call('python.installPackage', [pkgSpec]); },
      uninstallPackage: function(pkgName) { return call('python.uninstallPackage', [pkgName]); },
      matplotlib: {
        webaggCommand: function(command) { return call('python.matplotlib.webaggCommand', [command], 90000); },
        renderPng: function(options) { return call('python.matplotlib.renderPng', [options], 90000); },
        renderToCanvas: function(options) {
          var opts = options || {};
          var dpr = Math.min(window.devicePixelRatio || 1, 2);
          var surface = mountMplSurface(opts.container, dpr, opts);
          return call('python.matplotlib.webaggCommand', [{
            op: 'render',
            code: String(opts.code || ''),
            theme: opts.theme || { classic: true },
            dpr: dpr
          }], 90000).then(function(res) {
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
          return call('python.matplotlib.webaggCommand', [{ op: 'toolbar', action: action }], 90000)
            .then(function(res) { return applyMplResponse(activeMplSurface, res); });
        },
        getToolbarState: function() {
          return call('python.matplotlib.webaggCommand', [{ op: 'get_state' }], 90000)
            .then(function(res) { return applyMplResponse(activeMplSurface, res); });
        },
        adjustSubplots: function(params) {
          return call('python.matplotlib.webaggCommand', [{ op: 'subplots', params: params }], 90000)
            .then(function(res) { return applyMplResponse(activeMplSurface, res); });
        },
        toggleGrid: function(enabled) {
          return call('python.matplotlib.webaggCommand', [{ op: 'grid', enabled: Boolean(enabled) }], 90000)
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
      downloadFile: function(url, destPath, options) { return call('net.downloadFile', [url, destPath, options], 300000); },
      getProxyConfig: function() { return call('net.getProxyConfig', []); }
    },
    extensions: {
      readReadme: function(target) { return call('extensions.readReadme', [target]); }
    },
    marketplace: {
      getProviders: function() { return call('marketplace.getProviders', []); },
      registerProvider: function(provider) { return call('marketplace.registerProvider', [provider]); },
      listExtensions: function(providerId, query) { return call('marketplace.listExtensions', [providerId, query], 60000); },
      getDetail: function(item, providerId) { return call('marketplace.getDetail', [item, providerId], 45000); },
      getReadme: function(item, providerId) { return call('marketplace.getReadme', [item, providerId], 30000); },
      installExtension: function(item, providerId) { return call('marketplace.installExtension', [item, providerId], 240000); },
      checkUpdates: function(providerId, options) { return call('marketplace.checkUpdates', [providerId, options], 60000); },
      updateExtension: function(target, providerId) { return call('marketplace.updateExtension', [target, providerId], 240000); },
      updateAllExtensions: function(providerId, options) { return call('marketplace.updateAllExtensions', [providerId, options], 600000); }
    },
    updater: {
      getProviders: function() { return call('updater.getProviders', []); },
      registerProvider: function(provider) { return call('updater.registerProvider', [provider]); },
      getAppInfo: function() { return call('updater.getAppInfo', []); },
      getConfiguredProviderId: function() { return call('updater.getConfiguredProviderId', []); },
      setConfiguredProviderId: function(providerId) { return call('updater.setConfiguredProviderId', [providerId]); },
      checkForUpdates: function(providerId) { return call('updater.checkForUpdates', [providerId], 60000); },
      downloadToStaging: function(options) { return call('updater.downloadToStaging', [options], 300000); },
      downloadUpdate: function(options) { return call('updater.downloadUpdate', [options], 300000); },
      installDownloadedUpdate: function(options) { return call('updater.installDownloadedUpdate', [options], 60000); }
    },
    ai: {
      chat: function(request) { return call('ai.chat', [request]); },
      getConfig: function() { return call('ai.getConfig', []); },
      listModels: function() { return call('ai.listModels', []); }
    },
    permissions: {
      PERMISSIONS: {
        FS_READ: 'obox.permission.FS_READ',
        FS_WRITE: 'obox.permission.FS_WRITE',
        NET_ACCESS: 'obox.permission.NET_ACCESS',
        NET_LOCAL: 'obox.permission.NET_LOCAL',
        SSH_SFTP: 'obox.permission.SSH_SFTP',
        AI_CHAT: 'obox.permission.AI_CHAT',
        PYTHON_EXEC: 'obox.permission.PYTHON_EXEC',
        PYTHON_PIP: 'obox.permission.PYTHON_PIP',
        NATIVE_EXEC: 'obox.permission.NATIVE_EXEC',
        CLIPBOARD_READ: 'obox.permission.CLIPBOARD_READ',
        CLIPBOARD_WRITE: 'obox.permission.CLIPBOARD_WRITE',
        SCREEN_CAPTURE: 'obox.permission.SCREEN_CAPTURE',
        SHELL_OPEN: 'obox.permission.SHELL_OPEN',
        WINDOW_CUSTOMIZE: 'obox.permission.WINDOW_CUSTOMIZE',
        NOTIFICATIONS: 'obox.permission.NOTIFICATIONS'
      },
      registerPermission: function(definition) { return call('permissions.registerPermission', [definition]); },
      checkPermission: function(permission) { return call('permissions.checkPermission', [permission]); },
      requestPermission: function(permission, options) { return call('permissions.requestPermission', [permission, options], 300000); },
      requestPermissions: function(permissions, options) { return call('permissions.requestPermissions', [permissions, options], 300000); },
      shouldShowRequestPermissionRationale: function(permission) { return call('permissions.shouldShowRequestPermissionRationale', [permission]); },
      getGrantedPermissions: function() { return call('permissions.getGrantedPermissions', []); },
      getExtensionPermissions: function() { return call('permissions.getExtensionPermissions', []); },
      listDefinitions: function() { return call('permissions.listDefinitions', []); }
    },
    workspace: {
      getConfiguration: function(section) {
        return {
          get: function(key) { return call('workspace.getConfig', [section, key]); },
          update: function(key, value) { return call('workspace.updateConfig', [section, key, value]); }
        };
      },
      fs: {
        readFile: function(filePath) { return call('workspace.fs.readFile', [filePath], 300000); },
        writeFile: function(filePath, content) { return call('workspace.fs.writeFile', [filePath, content], 300000); },
        stat: function(filePath) { return call('workspace.fs.stat', [filePath], 300000); },
        readDirectory: function(dirPath) { return call('workspace.fs.readDirectory', [dirPath], 300000); },
        createDirectory: function(dirPath) { return call('workspace.fs.createDirectory', [dirPath], 300000); },
        delete: function(targetPath, options) { return call('workspace.fs.delete', [targetPath, options], 300000); },
        copy: function(srcPath, dstPath) { return call('workspace.fs.copy', [srcPath, dstPath], 300000); },
        move: function(srcPath, dstPath) { return call('workspace.fs.move', [srcPath, dstPath], 300000); }
      }
    }
  };
})();
</script>`;

export function injectOboxShim(html: string): string {
  const injected = `${SANDBOX_OBOX_SHIM}${OBOX_WEB_COMPONENTS_BUNDLE}`;
  if (html.includes('</head>')) {
    return html.replace('</head>', `${injected}</head>`);
  }
  return `${injected}${html}`;
}
