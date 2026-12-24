import type { PyWebAggMessage, PyWebAggResponse } from '../../../preload/index.d';
import { getElectronBridge } from './electronBridge';

export type MplToolbarMode = 'none' | 'pan' | 'zoom';

export interface MplSubplotParams {
  left: number;
  right: number;
  bottom: number;
  top: number;
  wspace: number;
  hspace: number;
}

export interface MplToolbarState {
  mode: MplToolbarMode;
  canBack: boolean;
  canForward: boolean;
  subplots: MplSubplotParams;
}

export interface MplThemeStyle {
  dark: boolean;
  bg: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
  accent: string;
}

export interface MplRenderResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  durationMs: number;
  figureCount: number;
  subplots: MplSubplotParams;
  error?: string;
}

export interface MplRenderPngOptions {
  code: string;
  theme?: MplThemeStyle | { classic: true };
  dpi?: number;
  width?: number;
  height?: number;
  widthInches?: number;
  heightInches?: number;
  globals?: Record<string, unknown>;
}

export interface MplRenderPngResult {
  ok: boolean;
  pngBase64: string;
  dataUrl: string;
  width: number;
  height: number;
  dpi: number;
  durationMs: number;
  figureCount: number;
  stdout: string;
  stderr: string;
  backend: string;
  error?: string;
}

export interface MplLoadProgress {
  stage: 'idle' | 'loading-runtime' | 'loading-packages' | 'ready' | 'error';
  message: string;
}

const DEFAULT_SUBPLOTS: MplSubplotParams = {
  left: 0.125,
  right: 0.9,
  bottom: 0.11,
  top: 0.88,
  wspace: 0.2,
  hspace: 0.2,
};

const DEFAULT_TOOLBAR_STATE: MplToolbarState = {
  mode: 'none',
  canBack: false,
  canForward: false,
  subplots: { ...DEFAULT_SUBPLOTS },
};

const progressListeners = new Set<(p: MplLoadProgress) => void>();
let currentProgress: MplLoadProgress = { stage: 'idle', message: '' };

function emitProgress(next: MplLoadProgress): void {
  currentProgress = next;
  progressListeners.forEach((fn) => fn(next));
}

export function subscribeMplProgress(listener: (p: MplLoadProgress) => void): () => void {
  progressListeners.add(listener);
  listener(currentProgress);
  return () => {
    progressListeners.delete(listener);
  };
}

interface ActiveWebAggSurface {
  wrapper: HTMLDivElement;
  canvas: HTMLCanvasElement;
  rubberband: HTMLCanvasElement;
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  imageMode: 'full' | 'diff';
  hasFrame: boolean;
  onCoordinatesChange?: (coords: string) => void;
  onToolbarStateChange?: (state: MplToolbarState) => void;
  dispose: () => void;
}

let activeSurface: ActiveWebAggSurface | null = null;

function mapWebAggCursor(cursorCode: unknown): string {
  if (typeof cursorCode === 'string') {
    const trimmed = cursorCode.trim().toLowerCase();
    if (
      trimmed === 'pointer' ||
      trimmed === 'default' ||
      trimmed === 'crosshair' ||
      trimmed === 'move' ||
      trimmed === 'wait' ||
      trimmed === 'ew-resize' ||
      trimmed === 'ns-resize' ||
      trimmed === 'grab' ||
      trimmed === 'grabbing'
    ) {
      return trimmed;
    }
  }
  switch (Number(cursorCode)) {
    case 0:
      return 'pointer';
    case 1:
      return 'default';
    case 2:
      return 'crosshair';
    case 3:
      return 'move';
    case 4:
      return 'wait';
    case 5:
      return 'ew-resize';
    case 6:
      return 'ns-resize';
    default:
      return 'default';
  }
}

function getEventModifiers(ev: MouseEvent | WheelEvent | KeyboardEvent): string[] {
  const mods: string[] = [];
  if (ev.ctrlKey) mods.push('ctrl');
  if (ev.altKey) mods.push('alt');
  if (ev.shiftKey) mods.push('shift');
  if (ev.metaKey) mods.push('meta');
  return mods;
}

function resizeCanvasElements(
  surface: ActiveWebAggSurface,
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): void {
  const safeW = Math.max(1, Math.round(cssWidth));
  const safeH = Math.max(1, Math.round(cssHeight));
  const safeDpr = Math.max(1, Math.min(3, dpr || 1));
  const pxW = Math.max(1, Math.round(safeW * safeDpr));
  const pxH = Math.max(1, Math.round(safeH * safeDpr));

  surface.cssWidth = safeW;
  surface.cssHeight = safeH;
  surface.dpr = safeDpr;

  surface.wrapper.style.width = `${safeW}px`;
  surface.wrapper.style.height = `${safeH}px`;
  surface.canvas.style.width = `${safeW}px`;
  surface.canvas.style.height = `${safeH}px`;
  surface.rubberband.style.width = `${safeW}px`;
  surface.rubberband.style.height = `${safeH}px`;

  if (!surface.hasFrame) {
    if (surface.canvas.width !== pxW || surface.canvas.height !== pxH) {
      surface.canvas.width = pxW;
      surface.canvas.height = pxH;
    }
    if (surface.rubberband.width !== pxW || surface.rubberband.height !== pxH) {
      surface.rubberband.width = pxW;
      surface.rubberband.height = pxH;
    }
  }
}

function drawPngToCanvas(
  surface: ActiveWebAggSurface,
  base64Png: string,
  mode: 'full' | 'diff',
): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
      img.src = '';
    };
    img.onload = () => {
      let ctx = surface.canvas.getContext('2d');
      if (ctx && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const dimsChanged =
          surface.canvas.width !== img.naturalWidth ||
          surface.canvas.height !== img.naturalHeight;
        if (dimsChanged) {
          if (
            mode === 'diff' &&
            surface.hasFrame &&
            surface.canvas.width > 0 &&
            surface.canvas.height > 0
          ) {
            const tmp = document.createElement('canvas');
            tmp.width = surface.canvas.width;
            tmp.height = surface.canvas.height;
            const tmpCtx = tmp.getContext('2d');
            if (tmpCtx) tmpCtx.drawImage(surface.canvas, 0, 0);
            surface.canvas.width = img.naturalWidth;
            surface.canvas.height = img.naturalHeight;
            surface.rubberband.width = img.naturalWidth;
            surface.rubberband.height = img.naturalHeight;
            ctx = surface.canvas.getContext('2d');
            if (ctx) ctx.drawImage(tmp, 0, 0);
          } else {
            surface.canvas.width = img.naturalWidth;
            surface.canvas.height = img.naturalHeight;
            surface.rubberband.width = img.naturalWidth;
            surface.rubberband.height = img.naturalHeight;
            ctx = surface.canvas.getContext('2d');
          }
        }
        if (ctx) {
          if (mode === 'full' || !surface.hasFrame) {
            ctx.clearRect(0, 0, surface.canvas.width, surface.canvas.height);
          }
          ctx.drawImage(img, 0, 0);
          surface.hasFrame = true;
        }
      }
      cleanup();
      resolve();
    };
    img.onerror = () => {
      cleanup();
      resolve();
    };
    img.src = `data:image/png;base64,${base64Png}`;
  });
}

function drawRubberband(
  surface: ActiveWebAggSurface,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  const ctx = surface.rubberband.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, surface.rubberband.width, surface.rubberband.height);

  if (x0 < 0 || y0 < 0 || x1 < 0 || y1 < 0) return;
  const h = surface.rubberband.height;
  const rx = Math.min(x0, x1);
  const ry = Math.min(h - y0, h - y1);
  const rw = Math.abs(x1 - x0);
  const rh = Math.abs(y1 - y0);
  if (rw < 1 && rh < 1) return;

  ctx.save();
  ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
  ctx.strokeStyle = 'rgba(59, 130, 246, 0.92)';
  ctx.lineWidth = Math.max(1, surface.dpr);
  ctx.setLineDash([4 * surface.dpr, 3 * surface.dpr]);
  ctx.fillRect(rx, ry, rw, rh);
  ctx.strokeRect(rx, ry, rw, rh);
  ctx.restore();
}

async function applyWebAggResponse(
  surface: ActiveWebAggSurface | null,
  res: PyWebAggResponse,
): Promise<MplToolbarState> {
  let cursorUpdated = false;
  if (surface) {
    if (res.width && res.height) {
      resizeCanvasElements(surface, res.width, res.height, res.dpr ?? surface.dpr);
    }
    const messages: PyWebAggMessage[] = Array.isArray(res.messages) ? res.messages : [];
    for (const msg of messages) {
      if (msg.kind === 'json') {
        const data = msg.data;
        const type = data.type;
        if (type === 'image_mode') {
          surface.imageMode = data.mode === 'diff' ? 'diff' : 'full';
        } else if (type === 'message') {
          surface.onCoordinatesChange?.(String(data.message ?? ''));
        } else if (type === 'cursor') {
          cursorUpdated = true;
          surface.rubberband.style.cursor = mapWebAggCursor(data.cursor);
        } else if (type === 'rubberband') {
          drawRubberband(
            surface,
            Number(data.x0 ?? -1),
            Number(data.y0 ?? -1),
            Number(data.x1 ?? -1),
            Number(data.y1 ?? -1),
          );
        } else if (type === 'resize') {
          const size = Array.isArray(data.size) ? data.size : null;
          if (size && size.length >= 2) {
            resizeCanvasElements(surface, Number(size[0]), Number(size[1]), surface.dpr);
          }
        }
      } else if (msg.kind === 'binary' && msg.data) {
        await drawPngToCanvas(surface, msg.data, surface.imageMode);
      }
    }
  }

  const nextState: MplToolbarState = res.toolbarState
    ? {
        mode: res.toolbarState.mode,
        canBack: Boolean(res.toolbarState.canBack),
        canForward: Boolean(res.toolbarState.canForward),
        subplots: { ...DEFAULT_SUBPLOTS, ...(res.toolbarState.subplots ?? {}) },
      }
    : { ...DEFAULT_TOOLBAR_STATE };

  if (surface && !cursorUpdated) {
    surface.rubberband.style.cursor =
      nextState.mode === 'pan' ? 'move' : nextState.mode === 'zoom' ? 'crosshair' : 'default';
  }
  surface?.onToolbarStateChange?.(nextState);
  return nextState;
}

function mountWebAggSurface(
  container: HTMLElement,
  dpr: number,
  callbacks: {
    onCoordinatesChange?: (coords: string) => void;
    onToolbarStateChange?: (state: MplToolbarState) => void;
  },
): ActiveWebAggSurface {
  if (activeSurface) {
    activeSurface.dispose();
    activeSurface = null;
  }

  container.innerHTML = '';

  const wrapper = document.createElement('div');
  wrapper.className = 'relative inline-block select-none outline-none';
  wrapper.tabIndex = 0;

  const canvas = document.createElement('canvas');
  canvas.className = 'block rounded-md shadow-sm';

  const rubberband = document.createElement('canvas');
  rubberband.className = 'absolute inset-0 block rounded-md';

  wrapper.appendChild(canvas);
  wrapper.appendChild(rubberband);
  container.appendChild(wrapper);

  let disposed = false;
  let inFlight = false;
  let pendingMotionEvent: Record<string, unknown> | null = null;
  const eventQueue: Record<string, unknown>[] = [];
  let inViewport = true;
  let bufferReleased = false;
  let offscreenReleaseTimer: ReturnType<typeof setTimeout> | null = null;
  let io: IntersectionObserver | null = null;

  const clearOffscreenTimer = () => {
    if (offscreenReleaseTimer) {
      clearTimeout(offscreenReleaseTimer);
      offscreenReleaseTimer = null;
    }
  };

  const releaseBackingStore = () => {
    if (disposed || bufferReleased) return;
    bufferReleased = true;
    surface.hasFrame = false;
    canvas.width = 1;
    canvas.height = 1;
    rubberband.width = 1;
    rubberband.height = 1;
  };

  const syncVisibilityState = () => {
    if (disposed) return;
    const visible = inViewport && (typeof document === 'undefined' || !document.hidden);
    if (visible) {
      clearOffscreenTimer();
      if (bufferReleased) {
        bufferReleased = false;
        void getElectronBridge()
          .pyWebAggCommand({ op: 'event', event: { type: 'refresh' } })
          .then((res) => {
            if (!disposed && res.ok) {
              return applyWebAggResponse(surface, res);
            }
            return undefined;
          })
          .catch(() => {});
      }
    } else if (!offscreenReleaseTimer && !bufferReleased) {
      offscreenReleaseTimer = setTimeout(() => {
        offscreenReleaseTimer = null;
        releaseBackingStore();
      }, 5000);
    }
  };

  const onVisibilityChange = () => syncVisibilityState();
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if (typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver(
      (entries) => {
        inViewport = entries.some((entry) => entry.isIntersecting);
        syncVisibilityState();
      },
      { rootMargin: '120px' },
    );
    io.observe(wrapper);
  }

  const surface: ActiveWebAggSurface = {
    wrapper,
    canvas,
    rubberband,
    cssWidth: 640,
    cssHeight: 420,
    dpr,
    imageMode: 'full',
    hasFrame: false,
    onCoordinatesChange: callbacks.onCoordinatesChange,
    onToolbarStateChange: callbacks.onToolbarStateChange,
    dispose: () => {
      disposed = true;
      surface.hasFrame = false;
      clearOffscreenTimer();
      if (io) {
        io.disconnect();
        io = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      rubberband.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      rubberband.removeEventListener('wheel', onWheel);
      rubberband.removeEventListener('contextmenu', onContextMenu);
      wrapper.removeEventListener('keydown', onKeyDown);
      wrapper.removeEventListener('keyup', onKeyUp);
      eventQueue.length = 0;
      pendingMotionEvent = null;
      canvas.width = 0;
      canvas.height = 0;
      rubberband.width = 0;
      rubberband.height = 0;
      wrapper.remove();
    },
  };

  const pumpQueue = async () => {
    if (inFlight || disposed) return;
    inFlight = true;
    try {
      while (!disposed) {
        let nextEv = eventQueue.shift();
        if (!nextEv && pendingMotionEvent) {
          nextEv = pendingMotionEvent;
          pendingMotionEvent = null;
        }
        if (!nextEv) break;
        const res = await getElectronBridge().pyWebAggCommand({ op: 'event', event: nextEv });
        if (!disposed && res.ok) {
          await applyWebAggResponse(surface, res);
        }
      }
    } finally {
      inFlight = false;
      if (!disposed && (eventQueue.length > 0 || pendingMotionEvent)) {
        void pumpQueue();
      }
    }
  };

  const enqueueEvent = (ev: Record<string, unknown>, coalesceMotion = false) => {
    if (disposed) return;
    if (coalesceMotion) {
      pendingMotionEvent = ev;
    } else {
      eventQueue.push(ev);
    }
    void pumpQueue();
  };

  const getScaledCoords = (ev: MouseEvent | WheelEvent) => {
    const rect = rubberband.getBoundingClientRect();
    const sx = rect.width > 0 && surface.canvas.width > 0 ? surface.canvas.width / rect.width : surface.dpr;
    const sy = rect.height > 0 && surface.canvas.height > 0 ? surface.canvas.height / rect.height : surface.dpr;
    return {
      x: (ev.clientX - rect.left) * sx,
      y: (ev.clientY - rect.top) * sy,
    };
  };

  const getMousePayload = (type: string, ev: MouseEvent) => {
    const coords = getScaledCoords(ev);
    return {
      type,
      x: coords.x,
      y: coords.y,
      button: ev.button,
      buttons: ev.buttons,
      modifiers: getEventModifiers(ev),
      guiEvent: null,
    };
  };

  let pointerActive = false;
  let lastMotionAt = 0;
  let lastMotionX = -1;
  let lastMotionY = -1;

  const onMouseDown = (ev: MouseEvent) => {
    ev.preventDefault();
    pointerActive = true;
    wrapper.focus({ preventScroll: true });
    enqueueEvent(getMousePayload('button_press', ev));
  };

  const onMouseMove = (ev: MouseEvent) => {
    if (!surface.hasFrame) return;
    const rect = rubberband.getBoundingClientRect();
    const inside =
      ev.clientX >= rect.left &&
      ev.clientX <= rect.right &&
      ev.clientY >= rect.top &&
      ev.clientY <= rect.bottom;
    if (!inside && !pointerActive) return;
    const now = Date.now();
    const minInterval = pointerActive ? 28 : 70;
    const mx = Math.round(ev.clientX - rect.left);
    const my = Math.round(ev.clientY - rect.top);
    if (mx === lastMotionX && my === lastMotionY) return;
    if (now - lastMotionAt < minInterval) return;
    lastMotionAt = now;
    lastMotionX = mx;
    lastMotionY = my;
    enqueueEvent(getMousePayload('motion_notify', ev), true);
  };

  const onMouseUp = (ev: MouseEvent) => {
    if (!pointerActive) return;
    pointerActive = false;
    enqueueEvent(getMousePayload('button_release', ev));
  };

  const onWheel = (ev: WheelEvent) => {
    ev.preventDefault();
    const coords = getScaledCoords(ev);
    enqueueEvent({
      type: 'scroll',
      x: coords.x,
      y: coords.y,
      step: ev.deltaY < 0 ? 1 : -1,
      button: 0,
      buttons: ev.buttons,
      modifiers: getEventModifiers(ev),
      guiEvent: null,
    });
  };

  const onContextMenu = (ev: MouseEvent) => {
    ev.preventDefault();
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    enqueueEvent({
      type: 'key_press',
      key: ev.key,
      modifiers: getEventModifiers(ev),
      guiEvent: null,
    });
  };

  const onKeyUp = (ev: KeyboardEvent) => {
    enqueueEvent({
      type: 'key_release',
      key: ev.key,
      modifiers: getEventModifiers(ev),
      guiEvent: null,
    });
  };

  rubberband.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  rubberband.addEventListener('wheel', onWheel, { passive: false });
  rubberband.addEventListener('contextmenu', onContextMenu);
  wrapper.addEventListener('keydown', onKeyDown);
  wrapper.addEventListener('keyup', onKeyUp);

  activeSurface = surface;
  return surface;
}

export async function renderMatplotlibToCanvas(options: {
  code: string;
  container: HTMLElement;
  theme?: MplThemeStyle | { classic: true };
  onCoordinatesChange?: (coords: string) => void;
  onToolbarStateChange?: (state: MplToolbarState) => void;
}): Promise<MplRenderResult> {
  const started = performance.now();
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  emitProgress({
    stage: 'loading-runtime',
    message: 'Connecting to Rust PyO3 (.pyd) + Matplotlib WebAgg...',
  });

  const surface = mountWebAggSurface(options.container, dpr, {
    onCoordinatesChange: options.onCoordinatesChange,
    onToolbarStateChange: options.onToolbarStateChange,
  });

  try {
    const res = await getElectronBridge().pyWebAggCommand({
      op: 'render',
      code: options.code,
      theme: options.theme ?? { classic: true },
      dpr,
    });

    if (!res.ok) {
      const errMsg = res.error || res.stderr || 'Matplotlib WebAgg render failed';
      emitProgress({ stage: 'error', message: errMsg });
      return {
        ok: false,
        stdout: res.stdout ?? '',
        stderr: res.stderr ?? errMsg,
        durationMs: Math.round(res.durationMs ?? performance.now() - started),
        figureCount: res.figureCount ?? 0,
        subplots: { ...DEFAULT_SUBPLOTS },
        error: errMsg,
      };
    }

    const toolbarState = await applyWebAggResponse(surface, res);
    emitProgress({ stage: 'ready', message: 'Matplotlib WebAgg ready' });

    return {
      ok: true,
      stdout: res.stdout ?? '',
      stderr: res.stderr ?? '',
      durationMs: Math.round(res.durationMs ?? performance.now() - started),
      figureCount: res.figureCount ?? 0,
      subplots: res.subplots ? { ...DEFAULT_SUBPLOTS, ...res.subplots } : toolbarState.subplots,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    emitProgress({ stage: 'error', message: errMsg });
    return {
      ok: false,
      stdout: '',
      stderr: errMsg,
      durationMs: Math.round(performance.now() - started),
      figureCount: 0,
      subplots: { ...DEFAULT_SUBPLOTS },
      error: errMsg,
    };
  }
}

export async function invokeMplToolbarAction(
  action: 'home' | 'back' | 'forward' | 'pan' | 'zoom',
): Promise<MplToolbarState> {
  const res = await getElectronBridge().pyWebAggCommand({ op: 'toolbar', action });
  return applyWebAggResponse(activeSurface, res);
}

export async function getMplToolbarState(): Promise<MplToolbarState> {
  const res = await getElectronBridge().pyWebAggCommand({ op: 'get_state' });
  return applyWebAggResponse(activeSurface, res);
}

export async function adjustMplSubplots(params: MplSubplotParams): Promise<MplToolbarState> {
  const res = await getElectronBridge().pyWebAggCommand({ op: 'subplots', params });
  return applyWebAggResponse(activeSurface, res);
}

export async function toggleMplGrid(enabled: boolean): Promise<void> {
  const res = await getElectronBridge().pyWebAggCommand({ op: 'grid', enabled });
  await applyWebAggResponse(activeSurface, res);
}

export async function exportMplFigurePngBase64(dpi = 200): Promise<string> {
  const res = await getElectronBridge().pyWebAggCommand({ op: 'export_png', dpi });
  if (!res.ok) {
    throw new Error(res.error || 'Failed to export PNG from Matplotlib WebAgg');
  }
  return res.pngBase64 ?? res.base64 ?? '';
}

export async function renderMatplotlibPng(
  options: MplRenderPngOptions,
): Promise<MplRenderPngResult> {
  const started = performance.now();
  const dpi = options.dpi ?? 150;
  try {
    const res = await getElectronBridge().pyWebAggCommand({
      op: 'render_png',
      code: options.code,
      theme: options.theme ?? { classic: true },
      dpi,
      ...(options.width ? { width: options.width } : {}),
      ...(options.height ? { height: options.height } : {}),
      ...(options.widthInches ? { widthInches: options.widthInches } : {}),
      ...(options.heightInches ? { heightInches: options.heightInches } : {}),
      ...(options.globals ? { globals: options.globals } : {}),
    });
    const pngBase64 = res.pngBase64 ?? res.base64 ?? '';
    return {
      ok: Boolean(res.ok && pngBase64),
      pngBase64,
      dataUrl: res.dataUrl ?? (pngBase64 ? `data:image/png;base64,${pngBase64}` : ''),
      width: res.width ?? 0,
      height: res.height ?? 0,
      dpi: res.dpi ?? dpi,
      durationMs: Math.round(res.durationMs ?? performance.now() - started),
      figureCount: res.figureCount ?? (pngBase64 ? 1 : 0),
      stdout: res.stdout ?? '',
      stderr: res.stderr ?? '',
      backend: res.backend ?? 'matplotlib-webagg-pyd',
      error: res.error ?? undefined,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      pngBase64: '',
      dataUrl: '',
      width: 0,
      height: 0,
      dpi,
      durationMs: Math.round(performance.now() - started),
      figureCount: 0,
      stdout: '',
      stderr: errMsg,
      backend: 'matplotlib-webagg-pyd',
      error: errMsg,
    };
  }
}

export async function sendMplWebAggCommand(
  command: Record<string, unknown>,
): Promise<PyWebAggResponse> {
  return getElectronBridge().pyWebAggCommand(command);
}

export async function disposeMplFigure(): Promise<void> {
  if (activeSurface) {
    activeSurface.dispose();
    activeSurface = null;
  }
  await getElectronBridge()
    .pyWebAggCommand({ op: 'dispose' })
    .catch(() => {});
}
