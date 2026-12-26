import path from 'node:path';
import type { ElectronBrowserWindow, ElectronDisplayInfo, ElectronModule } from '../types';

export interface ScreenRegionRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ScreenOverlayDisplaySummary {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface ScreenOverlayEffectRegion {
  kind: 'blur' | 'mosaic' | 'cover';
  x: number;
  y: number;
  width: number;
  height: number;
  strength?: number;
  color?: string;
}

export interface ScreenRegionSelectionOptions {
  mode?: 'capture' | 'record' | 'scroll' | 'ocr' | 'mask' | 'rec-annotate';
  locale?: string;
  maskKind?: 'blur' | 'cover' | 'mosaic';
  defaultColor?: string;
  defaultStrokeWidth?: number;
  defaultAction?: string;
  maskOpacity?: number;
  blurStrength?: number;
  mosaicBlockSize?: number;
  coverColor?: string;
  initialBounds?: ScreenRegionRect;
}

export interface ScreenRegionSelectionResult {
  ok: boolean;
  canceled: boolean;
  action?: string;
  displayId?: string;
  scaleFactor?: number;
  bounds?: ScreenRegionRect;
  displayBounds?: ScreenRegionRect;
  localBounds?: ScreenRegionRect;
  physicalBounds?: ScreenRegionRect;
  allDisplays?: ScreenOverlayDisplaySummary[];
  overlayDataUrl?: string;
  effectRegions?: ScreenOverlayEffectRegion[];
  error?: string;
}

export interface RecordingMaskOverlayItem {
  id: string;
  kind: 'blur' | 'cover' | 'mosaic';
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  strength?: number;
  label?: string;
}

export interface RecordingAnnotationOverlayItem {
  id: string;
  dataUrl: string;
}

export interface RecordingIndicatorOptions {
  active: boolean;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  label?: string;
  paused?: boolean;
  status?: 'countdown' | 'recording' | 'paused' | 'scroll-countdown' | 'scrolling';
  countdown?: number | null;
  escHint?: string;
  borderColor?: string;
  masks?: RecordingMaskOverlayItem[];
  annotations?: RecordingAnnotationOverlayItem[];
}

function getDisplayBounds(d: ElectronDisplayInfo): ScreenRegionRect {
  const b = d.bounds ?? d.workArea;
  return {
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.max(1, Math.round(b.width)),
    height: Math.max(1, Math.round(b.height)),
  };
}

/**
 * Manages:
 * 1. Multi-monitor fullscreen transparent selection overlays (`#screen-overlay`) so users
 *    select screenshot/recording regions directly over the live desktop across any display.
 * 2. Click-through transparent recording/scroll border indicator (`#record-frame`) outlining the
 *    live region, with outer-edge status badge, cinema 3s countdown, and live masks/annotations.
 */
export function createScreenOverlayManager(deps: {
  app: ElectronModule['app'];
  BrowserWindow: ElectronModule['BrowserWindow'];
  screen: ElectronModule['screen'];
  globalShortcut?: ElectronModule['globalShortcut'];
  preloadPath: string;
  rendererHtmlPath: string;
  onMemoryReclaimHint?: () => void;
}) {
  let activeSessionId: string | null = null;
  let overlayWindows: ElectronBrowserWindow[] = [];
  let activeResolver: ((result: ScreenRegionSelectionResult) => void) | null = null;
  let currentDisplays: ScreenOverlayDisplaySummary[] = [];
  let indicatorWindow: ElectronBrowserWindow | null = null;
  let countdownFinishTimer: ReturnType<typeof setTimeout> | null = null;
  const registeredRecordingHotkeys = new Set<string>();
  let lastIndicatorState: {
    label?: string;
    paused?: boolean;
    status?: 'countdown' | 'recording' | 'paused' | 'scroll-countdown' | 'scrolling';
    countdown?: number | null;
    countdownEndMs?: number | null;
    countdownTotalSec?: number | null;
    escHint?: string;
    borderColor?: string;
    edgePos?: 'top' | 'bottom';
    stripH?: number;
    masks?: RecordingMaskOverlayItem[];
    annotations?: RecordingAnnotationOverlayItem[];
  } = {};

  const clearCountdownTimer = () => {
    if (countdownFinishTimer) {
      clearTimeout(countdownFinishTimer);
      countdownFinishTimer = null;
    }
  };

  const unregisterRecordingHotkeys = () => {
    if (!deps.globalShortcut || registeredRecordingHotkeys.size === 0) return;
    for (const acc of Array.from(registeredRecordingHotkeys)) {
      try {
        deps.globalShortcut.unregister(acc);
      } catch {
        // Ignore shortcut unregister failure
      }
    }
    registeredRecordingHotkeys.clear();
  };

  const syncRecordingHotkeys = (isRecordingMode: boolean) => {
    if (!deps.globalShortcut) return;
    if (!isRecordingMode) {
      unregisterRecordingHotkeys();
      return;
    }
    const bindTemp = (accelerator: string, action: 'escape' | 'toggle-pause') => {
      if (registeredRecordingHotkeys.has(accelerator)) return;
      try {
        // Never hijack a shortcut already owned by another user binding
        if (deps.globalShortcut?.isRegistered(accelerator)) return;
        const ok = deps.globalShortcut?.register(accelerator, () => {
          if (indicatorWindow && !indicatorWindow.isDestroyed()) {
            indicatorWindow.webContents.send('obox:record-frame-hotkey', { action });
          }
        });
        if (ok) {
          registeredRecordingHotkeys.add(accelerator);
        }
      } catch {
        // Ignore transient OS hotkey registration failure
      }
    };
    bindTemp('Escape', 'escape');
    bindTemp('CommandOrControl+1', 'toggle-pause');
  };

  const destroyOverlayWindows = () => {
    const wins = overlayWindows;
    overlayWindows = [];
    for (const win of wins) {
      if (!win.isDestroyed()) {
        try {
          win.hide();
          win.destroy();
        } catch {
          // Ignore already destroyed window
        }
      }
    }
    deps.onMemoryReclaimHint?.();
  };

  const finishSession = (result: ScreenRegionSelectionResult, waitForCompositorMs = 0) => {
    const resolver = activeResolver;
    activeResolver = null;
    activeSessionId = null;
    destroyOverlayWindows();
    if (!resolver) return;
    if (waitForCompositorMs > 0) {
      setTimeout(() => resolver(result), waitForCompositorMs);
    } else {
      resolver(result);
    }
  };

  const selectRegion = async (
    opts?: ScreenRegionSelectionOptions,
  ): Promise<ScreenRegionSelectionResult> => {
    // Cancel any existing overlay session first
    if (activeResolver) {
      finishSession({ ok: false, canceled: true });
    }

    const primary = deps.screen.getPrimaryDisplay();
    const rawDisplays = deps.screen.getAllDisplays?.() ?? [primary];
    const primaryId = String(primary.id ?? '');
    currentDisplays = rawDisplays.map((d, idx) => {
      const b = getDisplayBounds(d);
      const id = String(d.id ?? idx);
      return {
        id,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        scaleFactor: Math.max(0.5, Number(d.scaleFactor ?? 1)),
        isPrimary: id === primaryId || (idx === 0 && !primaryId),
      };
    });

    if (currentDisplays.length === 0) {
      return { ok: false, canceled: true, error: 'No display detected.' };
    }

    const sessionId = `ov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    activeSessionId = sessionId;
    const mode = opts?.mode || 'capture';
    const locale = opts?.locale || 'zh-CN';

    const cursorPoint = deps.screen.getCursorScreenPoint?.();

    return new Promise<ScreenRegionSelectionResult>((resolve) => {
      activeResolver = resolve;

      let primaryFocusWin: ElectronBrowserWindow | null = null;

      for (let idx = 0; idx < currentDisplays.length; idx++) {
        const disp = currentDisplays[idx];
        const win = new deps.BrowserWindow({
          title: 'obox Screen Selector',
          x: disp.x,
          y: disp.y,
          width: disp.width,
          height: disp.height,
          frame: false,
          transparent: true,
          hasShadow: false,
          thickFrame: false,
          roundedCorners: false,
          backgroundColor: '#00000000',
          backgroundMaterial: 'none',
          resizable: false,
          movable: false,
          minimizable: false,
          maximizable: false,
          fullscreenable: false,
          enableLargerThanScreen: true,
          skipTaskbar: true,
          alwaysOnTop: true,
          show: false,
          webPreferences: {
            preload: deps.preloadPath,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            spellcheck: false,
            backgroundThrottling: false,
            enableWebSQL: false,
          },
        });
        win.setBackgroundColor?.('#00000000');
        win.setAlwaysOnTop(true, 'screen-saver');

        const isCursorDisplay =
          cursorPoint &&
          cursorPoint.x >= disp.x &&
          cursorPoint.x < disp.x + disp.width &&
          cursorPoint.y >= disp.y &&
          cursorPoint.y < disp.y + disp.height;
        if (isCursorDisplay || (!primaryFocusWin && disp.isPrimary)) {
          primaryFocusWin = win;
        }

        win.on('closed', () => {
          overlayWindows = overlayWindows.filter((w) => w !== win);
        });

        overlayWindows.push(win);

        const qs = new URLSearchParams({
          sessionId,
          displayId: disp.id,
          idx: String(idx + 1),
          total: String(currentDisplays.length),
          dx: String(disp.x),
          dy: String(disp.y),
          dw: String(disp.width),
          dh: String(disp.height),
          sf: String(disp.scaleFactor),
          mode,
          locale,
        });
        if (opts?.maskKind) qs.set('maskKind', opts.maskKind);
        if (opts?.defaultColor) qs.set('defaultColor', opts.defaultColor);
        if (typeof opts?.defaultStrokeWidth === 'number') {
          qs.set('defaultStrokeWidth', String(opts.defaultStrokeWidth));
        }
        if (opts?.defaultAction) qs.set('defaultAction', opts.defaultAction);
        if (opts?.initialBounds) {
          const ib = opts.initialBounds;
          const ibCx = ib.x + ib.width / 2;
          const ibCy = ib.y + ib.height / 2;
          if (
            ibCx >= disp.x &&
            ibCx < disp.x + disp.width &&
            ibCy >= disp.y &&
            ibCy < disp.y + disp.height
          ) {
            qs.set('initX', String(Math.max(0, Math.round(ib.x - disp.x))));
            qs.set('initY', String(Math.max(0, Math.round(ib.y - disp.y))));
            qs.set('initW', String(Math.max(16, Math.round(ib.width))));
            qs.set('initH', String(Math.max(16, Math.round(ib.height))));
          }
        }
        if (typeof opts?.maskOpacity === 'number') {
          qs.set('maskOpacity', String(opts.maskOpacity));
        }
        if (typeof opts?.blurStrength === 'number') {
          qs.set('blurStrength', String(opts.blurStrength));
        }
        if (typeof opts?.mosaicBlockSize === 'number') {
          qs.set('mosaicBlockSize', String(opts.mosaicBlockSize));
        }
        if (opts?.coverColor) qs.set('coverColor', opts.coverColor);
        const hash = `screen-overlay?${qs.toString()}`;
        const loadPromise =
          !deps.app.isPackaged && process.env['ELECTRON_RENDERER_URL']
            ? win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`)
            : win.loadFile(path.resolve(deps.rendererHtmlPath), { hash });

        void loadPromise
          .then(() => {
            if (activeSessionId !== sessionId || win.isDestroyed()) return;
            // Re-assert exact display bounds after load for multi-DPI Windows monitors
            win.setBounds?.(
              { x: disp.x, y: disp.y, width: disp.width, height: disp.height },
              false,
            );
            win.setAlwaysOnTop(true, 'screen-saver');
            if (win === primaryFocusWin) {
              win.show();
              win.focus();
            } else if (typeof win.showInactive === 'function') {
              win.showInactive();
            } else {
              win.show();
            }
          })
          .catch(() => {
            if (activeSessionId === sessionId) {
              finishSession({ ok: false, canceled: true, error: 'Failed to load screen overlay.' });
            }
          });
      }
    });
  };

  const completeSelection = (payload: {
    sessionId?: string;
    action?: string;
    displayId?: string;
    localBounds?: ScreenRegionRect;
    allMonitors?: boolean;
    overlayDataUrl?: string;
    effectRegions?: ScreenOverlayEffectRegion[];
  }): boolean => {
    if (!activeSessionId || (payload.sessionId && payload.sessionId !== activeSessionId)) {
      return false;
    }

    const displays = currentDisplays;
    if (payload.allMonitors && displays.length > 0) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const d of displays) {
        minX = Math.min(minX, d.x);
        minY = Math.min(minY, d.y);
        maxX = Math.max(maxX, d.x + d.width);
        maxY = Math.max(maxY, d.y + d.height);
      }
      const union: ScreenRegionRect = {
        x: Math.round(minX),
        y: Math.round(minY),
        width: Math.max(1, Math.round(maxX - minX)),
        height: Math.max(1, Math.round(maxY - minY)),
      };
      const primaryDisp = displays.find((d) => d.isPrimary) ?? displays[0];
      finishSession(
        {
          ok: true,
          canceled: false,
          action: payload.action || 'annotate',
          displayId: 'all',
          scaleFactor: primaryDisp.scaleFactor,
          bounds: union,
          displayBounds: union,
          localBounds: { x: 0, y: 0, width: union.width, height: union.height },
          physicalBounds: {
            x: Math.round(union.x * primaryDisp.scaleFactor),
            y: Math.round(union.y * primaryDisp.scaleFactor),
            width: Math.round(union.width * primaryDisp.scaleFactor),
            height: Math.round(union.height * primaryDisp.scaleFactor),
          },
          allDisplays: displays,
          overlayDataUrl:
            typeof payload.overlayDataUrl === 'string' && payload.overlayDataUrl.startsWith('data:image/png;base64,')
              ? payload.overlayDataUrl
              : undefined,
          effectRegions: Array.isArray(payload.effectRegions) ? payload.effectRegions : undefined,
        },
        75,
      );
      return true;
    }

    const disp =
      displays.find((d) => d.id === String(payload.displayId ?? '')) ??
      displays.find((d) => d.isPrimary) ??
      displays[0];
    if (!disp) {
      finishSession({ ok: false, canceled: true });
      return false;
    }

    const rawLocal = payload.localBounds ?? { x: 0, y: 0, width: disp.width, height: disp.height };
    const lx = Math.max(0, Math.min(disp.width - 1, Math.round(rawLocal.x)));
    const ly = Math.max(0, Math.min(disp.height - 1, Math.round(rawLocal.y)));
    const lw = Math.max(2, Math.min(disp.width - lx, Math.round(rawLocal.width)));
    const lh = Math.max(2, Math.min(disp.height - ly, Math.round(rawLocal.height)));
    const sf = disp.scaleFactor;

    const bounds: ScreenRegionRect = {
      x: disp.x + lx,
      y: disp.y + ly,
      width: lw,
      height: lh,
    };
    const physicalBounds: ScreenRegionRect = {
      x: Math.round((disp.x + lx) * sf),
      y: Math.round((disp.y + ly) * sf),
      width: Math.max(2, Math.round(lw * sf)),
      height: Math.max(2, Math.round(lh * sf)),
    };

    // Wait 75ms after destroying overlays so DWM/Quartz/X11 finishes compositing before capture
    finishSession(
      {
        ok: true,
        canceled: false,
        action: payload.action || 'annotate',
        displayId: disp.id,
        scaleFactor: sf,
        bounds,
        displayBounds: { x: disp.x, y: disp.y, width: disp.width, height: disp.height },
        localBounds: { x: lx, y: ly, width: lw, height: lh },
        physicalBounds,
        allDisplays: displays,
        overlayDataUrl:
          typeof payload.overlayDataUrl === 'string' && payload.overlayDataUrl.startsWith('data:image/png;base64,')
            ? payload.overlayDataUrl
            : undefined,
        effectRegions: Array.isArray(payload.effectRegions) ? payload.effectRegions : undefined,
      },
      75,
    );
    return true;
  };

  const cancelSelection = (sessionId?: string): boolean => {
    if (!activeSessionId || (sessionId && sessionId !== activeSessionId)) return false;
    finishSession({ ok: false, canceled: true });
    return true;
  };

  const destroyIndicator = () => {
    clearCountdownTimer();
    unregisterRecordingHotkeys();
    if (indicatorWindow && !indicatorWindow.isDestroyed()) {
      try {
        indicatorWindow.destroy();
      } catch {
        // Ignore
      }
    }
    indicatorWindow = null;
  };

  const scheduleCountdownFinish = (countdownSec: number) => {
    clearCountdownTimer();
    const finishDelayMs = Math.max(100, countdownSec * 1000 + 20);
    countdownFinishTimer = setTimeout(() => {
      countdownFinishTimer = null;
      lastIndicatorState = {
        ...lastIndicatorState,
        countdown: null,
        countdownEndMs: null,
        countdownTotalSec: null,
        status:
          lastIndicatorState.status === 'scroll-countdown'
            ? 'scrolling'
            : lastIndicatorState.status === 'countdown'
              ? 'recording'
              : lastIndicatorState.status,
      };
      if (indicatorWindow && !indicatorWindow.isDestroyed()) {
        indicatorWindow.webContents.send('obox:record-frame-update', lastIndicatorState);
      }
    }, finishDelayMs);
  };

  const setRecordingIndicator = async (opts: RecordingIndicatorOptions): Promise<boolean> => {
    if (!opts.active) {
      clearCountdownTimer();
      lastIndicatorState = {};
      destroyIndicator();
      return true;
    }

    const hasBounds =
      typeof opts.width === 'number' &&
      opts.width >= 16 &&
      typeof opts.height === 'number' &&
      opts.height >= 16;

    const stripH = 28;
    let edgePos: 'top' | 'bottom' = lastIndicatorState.edgePos ?? 'top';
    let frameBounds: ScreenRegionRect | null = null;

    if (hasBounds) {
      const x = Math.round(Number(opts.x ?? 0));
      const y = Math.round(Number(opts.y ?? 0));
      const width = Math.max(16, Math.round(Number(opts.width ?? 0)));
      const height = Math.max(16, Math.round(Number(opts.height ?? 0)));
      const pad = 4;
      const disp =
        deps.screen.getDisplayNearestPoint?.({
          x: Math.round(x + width / 2),
          y: Math.round(y + height / 2),
        }) ?? deps.screen.getPrimaryDisplay();
      const dispBounds = getDisplayBounds(disp);
      edgePos = y - dispBounds.y >= stripH + pad ? 'top' : 'bottom';
      frameBounds = {
        x: x - pad,
        y: edgePos === 'top' ? y - pad - stripH : y - pad,
        width: width + pad * 2,
        height: height + pad * 2 + stripH,
      };
    }

    const requestedCountdown =
      typeof opts.countdown === 'number' && opts.countdown > 0
        ? Math.min(10, Math.round(opts.countdown))
        : opts.countdown === null || opts.countdown === 0
          ? 0
          : undefined;

    if (requestedCountdown === 0) {
      clearCountdownTimer();
    }

    lastIndicatorState = {
      label: typeof opts.label === 'string' ? opts.label : lastIndicatorState.label,
      paused: typeof opts.paused === 'boolean' ? opts.paused : Boolean(lastIndicatorState.paused),
      status: opts.status !== undefined ? opts.status : lastIndicatorState.status,
      countdown:
        requestedCountdown === 0
          ? null
          : requestedCountdown !== undefined
            ? requestedCountdown
            : lastIndicatorState.countdown,
      countdownEndMs: requestedCountdown === 0 ? null : lastIndicatorState.countdownEndMs,
      countdownTotalSec:
        requestedCountdown === 0
          ? null
          : requestedCountdown !== undefined
            ? requestedCountdown
            : lastIndicatorState.countdownTotalSec,
      escHint: typeof opts.escHint === 'string' ? opts.escHint : lastIndicatorState.escHint,
      borderColor:
        typeof opts.borderColor === 'string' ? opts.borderColor : lastIndicatorState.borderColor,
      edgePos,
      stripH,
      masks: Array.isArray(opts.masks) ? opts.masks : lastIndicatorState.masks ?? [],
      annotations: Array.isArray(opts.annotations)
        ? opts.annotations
        : lastIndicatorState.annotations ?? [],
    };

    const isRecordingSession =
      lastIndicatorState.status !== 'scroll-countdown' && lastIndicatorState.status !== 'scrolling';
    syncRecordingHotkeys(isRecordingSession);

    // If indicator is already open and caller only wants to update countdown/pause/masks/annotations
    if (!hasBounds && indicatorWindow && !indicatorWindow.isDestroyed()) {
      if (requestedCountdown && requestedCountdown > 0) {
        lastIndicatorState.countdownEndMs = Date.now() + requestedCountdown * 1000;
        lastIndicatorState.countdownTotalSec = requestedCountdown;
        scheduleCountdownFinish(requestedCountdown);
      }
      indicatorWindow.webContents.send('obox:record-frame-update', lastIndicatorState);
      return true;
    }

    const resolvedBounds = frameBounds ?? { x: 0, y: 0, width: 320, height: 240 };

    if (!indicatorWindow || indicatorWindow.isDestroyed()) {
      indicatorWindow = new deps.BrowserWindow({
        title: 'obox Recording Border',
        ...resolvedBounds,
        frame: false,
        transparent: true,
        hasShadow: false,
        thickFrame: false,
        roundedCorners: false,
        backgroundColor: '#00000000',
        backgroundMaterial: 'none',
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        focusable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        show: false,
        webPreferences: {
          preload: deps.preloadPath,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          spellcheck: false,
          enableWebSQL: false,
        },
      });
      indicatorWindow.setBackgroundColor?.('#00000000');
      indicatorWindow.setAlwaysOnTop(true, 'screen-saver');
      indicatorWindow.setIgnoreMouseEvents?.(true, { forward: true });
      indicatorWindow.on('closed', () => {
        clearCountdownTimer();
        unregisterRecordingHotkeys();
        indicatorWindow = null;
      });
      indicatorWindow.webContents.on?.('did-finish-load', () => {
        if (indicatorWindow && !indicatorWindow.isDestroyed()) {
          indicatorWindow.webContents.send('obox:record-frame-update', lastIndicatorState);
        }
      });

      const qs = new URLSearchParams();
      if (lastIndicatorState.label) qs.set('label', lastIndicatorState.label);
      if (lastIndicatorState.paused) qs.set('paused', '1');
      if (lastIndicatorState.status) qs.set('status', lastIndicatorState.status);
      if (typeof lastIndicatorState.countdown === 'number' && lastIndicatorState.countdown > 0) {
        qs.set('countdown', String(lastIndicatorState.countdown));
      }
      if (lastIndicatorState.escHint) qs.set('escHint', lastIndicatorState.escHint);
      if (lastIndicatorState.borderColor) qs.set('borderColor', lastIndicatorState.borderColor);
      qs.set('edgePos', edgePos);
      qs.set('stripH', String(stripH));
      const hash = qs.toString() ? `record-frame?${qs.toString()}` : 'record-frame';
      if (!deps.app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
        await indicatorWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`);
      } else {
        await indicatorWindow.loadFile(path.resolve(deps.rendererHtmlPath), { hash });
      }
    }

    if (indicatorWindow && !indicatorWindow.isDestroyed()) {
      if (frameBounds) {
        indicatorWindow.setBounds?.(frameBounds, false);
      }
      if (requestedCountdown && requestedCountdown > 0) {
        lastIndicatorState.countdown = requestedCountdown;
        lastIndicatorState.countdownTotalSec = requestedCountdown;
        lastIndicatorState.countdownEndMs = Date.now() + requestedCountdown * 1000;
        scheduleCountdownFinish(requestedCountdown);
      }
      indicatorWindow.setIgnoreMouseEvents?.(true, { forward: true });
      indicatorWindow.setAlwaysOnTop(true, 'screen-saver');
      indicatorWindow.webContents.send('obox:record-frame-update', lastIndicatorState);
      if (typeof indicatorWindow.showInactive === 'function') {
        indicatorWindow.showInactive();
      } else {
        indicatorWindow.show();
      }
      // Idempotent sync resend so if React mounts slightly after loadFile resolves,
      // it immediately locks onto the exact same authoritative wall-clock countdownEndMs.
      if (requestedCountdown && requestedCountdown > 0) {
        const snapshot = { ...lastIndicatorState };
        const winRef = indicatorWindow;
        setTimeout(() => {
          if (winRef && !winRef.isDestroyed() && lastIndicatorState.countdownEndMs === snapshot.countdownEndMs) {
            winRef.webContents.send('obox:record-frame-update', lastIndicatorState);
          }
        }, 120);
      }
    }
    return true;
  };

  return {
    selectRegion,
    completeSelection,
    cancelSelection,
    setRecordingIndicator,
    destroy(): void {
      if (activeResolver) {
        finishSession({ ok: false, canceled: true });
      } else {
        destroyOverlayWindows();
      }
      destroyIndicator();
    },
  };
}

export type ScreenOverlayManager = ReturnType<typeof createScreenOverlayManager>;
