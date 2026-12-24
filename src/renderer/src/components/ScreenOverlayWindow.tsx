import {
  Camera,
  Check,
  Copy,
  Download,
  Languages,
  Maximize2,
  Monitor,
  Pin,
  ScrollText,
  Video,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWorkbench } from '../core/ExtensionHost';

interface OverlayRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type DragHandle = 'create' | 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

function parseOverlayParams() {
  if (typeof window === 'undefined') {
    return {
      sessionId: '',
      displayId: '0',
      idx: 1,
      total: 1,
      dx: 0,
      dy: 0,
      dw: 1920,
      dh: 1080,
      sf: 1,
      mode: 'capture' as 'capture' | 'record' | 'scroll' | 'ocr',
      locale: 'zh-CN',
    };
  }
  const hash = window.location.hash || '';
  const qIdx = hash.indexOf('?');
  const params = new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : '');
  const rawMode = params.get('mode');
  const mode =
    rawMode === 'record' || rawMode === 'scroll' || rawMode === 'ocr' ? rawMode : 'capture';
  return {
    sessionId: params.get('sessionId') || '',
    displayId: params.get('displayId') || '0',
    idx: Math.max(1, Number(params.get('idx') || '1')),
    total: Math.max(1, Number(params.get('total') || '1')),
    dx: Number(params.get('dx') || '0'),
    dy: Number(params.get('dy') || '0'),
    dw: Math.max(1, Number(params.get('dw') || String(window.innerWidth || 1920))),
    dh: Math.max(1, Number(params.get('dh') || String(window.innerHeight || 1080))),
    sf: Math.max(0.5, Number(params.get('sf') || String(window.devicePixelRatio || 1))),
    mode,
    locale: params.get('locale') || 'zh-CN',
  };
}

function normalizeRect(x0: number, y0: number, x1: number, y1: number): OverlayRect {
  const x = Math.min(x0, x1);
  const y = Math.min(y0, y1);
  return { x, y, w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
}

function hitTestHandle(px: number, py: number, r: OverlayRect): DragHandle | null {
  const tol = 9;
  const nearL = Math.abs(px - r.x) <= tol;
  const nearR = Math.abs(px - (r.x + r.w)) <= tol;
  const nearT = Math.abs(py - r.y) <= tol;
  const nearB = Math.abs(py - (r.y + r.h)) <= tol;
  const inX = px >= r.x - tol && px <= r.x + r.w + tol;
  const inY = py >= r.y - tol && py <= r.y + r.h + tol;

  if (nearL && nearT) return 'nw';
  if (nearR && nearT) return 'ne';
  if (nearR && nearB) return 'se';
  if (nearL && nearB) return 'sw';
  if (nearT && inX) return 'n';
  if (nearB && inX) return 's';
  if (nearL && inY) return 'w';
  if (nearR && inY) return 'e';
  if (px > r.x && px < r.x + r.w && py > r.y && py < r.y + r.h) return 'move';
  return null;
}

function cursorForHandle(handle: DragHandle | null): string {
  switch (handle) {
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
    case 'move':
      return 'move';
    default:
      return 'crosshair';
  }
}

/**
 * Full-screen transparent mask overlay rendered on EVERY connected monitor (`#screen-overlay`).
 * Lets the user drag, move, resize, and confirm screenshot/recording regions directly over the
 * live desktop without freezing the screen into a static image first.
 */
export function ScreenOverlayWindow() {
  const { electronBridge } = useWorkbench();
  const cfg = useMemo(() => parseOverlayParams(), []);
  const isZh = cfg.locale === 'zh-CN';

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selection, setSelection] = useState<OverlayRect | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string>('crosshair');
  const [dragging, setDragging] = useState(false);

  const dragRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    originRect: OverlayRect | null;
  } | null>(null);

  // Enforce 100% transparent document background for frameless overlay window
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const rootEl = document.getElementById('root');
    html.classList.add('screen-overlay-window');
    html.style.background = 'transparent';
    html.style.backgroundColor = 'rgba(0,0,0,0)';
    body.style.background = 'transparent';
    body.style.backgroundColor = 'rgba(0,0,0,0)';
    if (rootEl) {
      rootEl.style.background = 'transparent';
      rootEl.style.backgroundColor = 'rgba(0,0,0,0)';
    }
    return () => {
      html.classList.remove('screen-overlay-window');
      html.style.background = '';
      html.style.backgroundColor = '';
      body.style.background = '';
      body.style.backgroundColor = '';
      if (rootEl) {
        rootEl.style.background = '';
        rootEl.style.backgroundColor = '';
      }
    };
  }, []);

  const handleCancel = useCallback(() => {
    void electronBridge.cancelScreenRegionSelection(cfg.sessionId);
  }, [cfg.sessionId, electronBridge]);

  const handleConfirm = useCallback(
    (action: string, options?: { fullScreen?: boolean; allMonitors?: boolean }) => {
      const vw = window.innerWidth || cfg.dw;
      const vh = window.innerHeight || cfg.dh;
      const localBounds = options?.fullScreen
        ? { x: 0, y: 0, width: vw, height: vh }
        : selection && selection.w >= 4 && selection.h >= 4
          ? {
              x: Math.round(selection.x),
              y: Math.round(selection.y),
              width: Math.round(selection.w),
              height: Math.round(selection.h),
            }
          : { x: 0, y: 0, width: vw, height: vh };

      void electronBridge.completeScreenRegionSelection({
        sessionId: cfg.sessionId,
        action,
        displayId: cfg.displayId,
        localBounds,
        allMonitors: Boolean(options?.allMonitors),
      });
    },
    [cfg.dh, cfg.displayId, cfg.dw, cfg.sessionId, electronBridge, selection],
  );

  // Keyboard shortcuts: Esc to cancel, Enter to confirm primary action, Ctrl+C to copy
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCancel();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const defaultAction =
          cfg.mode === 'record'
            ? 'record'
            : cfg.mode === 'scroll'
              ? 'scroll'
              : cfg.mode === 'ocr'
                ? 'ocr'
                : 'annotate';
        handleConfirm(defaultAction);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && cfg.mode === 'capture') {
        e.preventDefault();
        handleConfirm('copy');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cfg.mode, handleCancel, handleConfirm]);

  // Repaint dimmed mask, clear selection hole, crosshairs, and resize handles
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const vw = window.innerWidth || cfg.dw;
    const vh = window.innerHeight || cfg.dh;
    if (canvas.width !== Math.round(vw * dpr) || canvas.height !== Math.round(vh * dpr)) {
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, vw, vh);

    // Dim live desktop slightly
    ctx.fillStyle = 'rgba(9, 11, 16, 0.40)';
    ctx.fillRect(0, 0, vw, vh);

    const accent = cfg.mode === 'record' ? '#ef4444' : '#38bdf8';

    if (selection && selection.w >= 2 && selection.h >= 2) {
      const rx = Math.round(selection.x);
      const ry = Math.round(selection.y);
      const rw = Math.round(selection.w);
      const rh = Math.round(selection.h);

      // Cut a crisp transparent hole revealing the live desktop underneath
      ctx.clearRect(rx, ry, rw, rh);

      // Crisp selection border
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      if (cfg.mode === 'record') {
        ctx.setLineDash([6, 4]);
      }
      ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
      ctx.setLineDash([]);

      // 8 resize handles
      const handles = [
        [rx, ry],
        [rx + rw / 2, ry],
        [rx + rw, ry],
        [rx + rw, ry + rh / 2],
        [rx + rw, ry + rh],
        [rx + rw / 2, ry + rh],
        [rx, ry + rh],
        [rx, ry + rh / 2],
      ];
      for (const [hx, hy] of handles) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.5;
        ctx.fillRect(Math.round(hx) - 3.5, Math.round(hy) - 3.5, 7, 7);
        ctx.strokeRect(Math.round(hx) - 3.5, Math.round(hy) - 3.5, 7, 7);
      }
    } else if (cursor) {
      // Precision full-screen crosshair guides before drag
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, Math.round(cursor.y) + 0.5);
      ctx.lineTo(vw, Math.round(cursor.y) + 0.5);
      ctx.moveTo(Math.round(cursor.x) + 0.5, 0);
      ctx.lineTo(Math.round(cursor.x) + 0.5, vh);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }, [cfg.dh, cfg.dw, cfg.mode, cursor, selection]);

  const onMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button === 2) {
      e.preventDefault();
      if (selection) {
        setSelection(null);
      } else {
        handleCancel();
      }
      return;
    }
    if (e.button !== 0) return;

    const px = e.clientX;
    const py = e.clientY;
    const hit = selection ? hitTestHandle(px, py, selection) : null;

    if (hit && selection) {
      dragRef.current = {
        handle: hit,
        startX: px,
        startY: py,
        originRect: { ...selection },
      };
    } else {
      dragRef.current = {
        handle: 'create',
        startX: px,
        startY: py,
        originRect: null,
      };
      setSelection({ x: px, y: py, w: 0, h: 0 });
    }
    setDragging(true);
  };

  const onMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const px = e.clientX;
    const py = e.clientY;
    setCursor({ x: px, y: py });

    const d = dragRef.current;
    if (!d) {
      setHoverCursor(selection ? cursorForHandle(hitTestHandle(px, py, selection)) : 'crosshair');
      return;
    }

    const vw = window.innerWidth || cfg.dw;
    const vh = window.innerHeight || cfg.dh;

    if (d.handle === 'create') {
      setSelection(normalizeRect(d.startX, d.startY, px, py));
      return;
    }

    const orig = d.originRect;
    if (!orig) return;
    const dx = px - d.startX;
    const dy = py - d.startY;

    if (d.handle === 'move') {
      const nx = Math.max(0, Math.min(vw - orig.w, orig.x + dx));
      const ny = Math.max(0, Math.min(vh - orig.h, orig.y + dy));
      setSelection({ x: nx, y: ny, w: orig.w, h: orig.h });
      return;
    }

    let left = orig.x;
    let top = orig.y;
    let right = orig.x + orig.w;
    let bottom = orig.y + orig.h;

    if (d.handle.includes('w')) left = Math.max(0, Math.min(right - 12, orig.x + dx));
    if (d.handle.includes('e')) right = Math.min(vw, Math.max(left + 12, orig.x + orig.w + dx));
    if (d.handle.includes('n')) top = Math.max(0, Math.min(bottom - 12, orig.y + dy));
    if (d.handle.includes('s')) bottom = Math.min(vh, Math.max(top + 12, orig.y + orig.h + dy));

    setSelection({ x: left, y: top, w: right - left, h: bottom - top });
  };

  const onMouseUp = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    setSelection((prev) => (prev && prev.w >= 6 && prev.h >= 6 ? prev : null));
  };

  const vw = typeof window !== 'undefined' ? window.innerWidth || cfg.dw : cfg.dw;
  const vh = typeof window !== 'undefined' ? window.innerHeight || cfg.dh : cfg.dh;

  // Compute toolbar anchor cleanly inside viewport bounds
  const showToolbar = Boolean(selection && selection.w >= 8 && selection.h >= 8 && !dragging);
  const toolbarWidth = cfg.mode === 'capture' ? 468 : cfg.mode === 'record' ? 344 : 240;
  const toolbarLeft = selection
    ? Math.max(12, Math.min(vw - toolbarWidth - 12, Math.round(selection.x + selection.w - toolbarWidth)))
    : 12;
  const toolbarTop = selection
    ? selection.y + selection.h + 48 < vh
      ? Math.round(selection.y + selection.h + 10)
      : selection.y > 54
        ? Math.round(selection.y - 46)
        : Math.max(12, Math.round(selection.y + selection.h - 46))
    : 12;

  const badgeTop = selection
    ? selection.y > 32
      ? Math.round(selection.y - 28)
      : Math.round(selection.y + 8)
    : 12;
  const badgeLeft = selection ? Math.max(10, Math.min(vw - 200, Math.round(selection.x))) : 10;

  const physW = selection ? Math.round(selection.w * cfg.sf) : Math.round(vw * cfg.sf);
  const physH = selection ? Math.round(selection.h * cfg.sf) : Math.round(vh * cfg.sf);

  return (
    <div
      className="fixed inset-0 w-screen h-screen overflow-hidden select-none bg-transparent"
      onContextMenu={(e) => {
        e.preventDefault();
        if (selection) setSelection(null);
        else handleCancel();
      }}
    >
      <canvas
        ref={canvasRef}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onDoubleClick={() => {
          if (selection && selection.w >= 8 && selection.h >= 8) {
            handleConfirm(
              cfg.mode === 'record'
                ? 'record'
                : cfg.mode === 'scroll'
                  ? 'scroll'
                  : cfg.mode === 'ocr'
                    ? 'ocr'
                    : 'annotate',
            );
          }
        }}
        style={{ cursor: hoverCursor }}
        className="block w-full h-full"
      />

      {/* Top-center compact display & instruction HUD */}
      {!dragging && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3.5 py-1.5 rounded-lg border border-white/15 bg-[#12151c]/90 text-white text-xs shadow-2xl backdrop-blur-md">
          <Monitor className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="font-medium">
            {isZh ? `显示器 ${cfg.idx}/${cfg.total}` : `Display ${cfg.idx}/${cfg.total}`}
          </span>
          <span className="font-mono text-[11px] text-slate-300">
            {Math.round(cfg.dw * cfg.sf)}×{Math.round(cfg.dh * cfg.sf)}
          </span>
          <span className="text-slate-500">·</span>
          <span className="text-slate-200">
            {cfg.mode === 'record'
              ? isZh
                ? '拖拽框选录制区域'
                : 'Drag to select recording region'
              : cfg.mode === 'scroll'
                ? isZh
                  ? '拖拽框选滚动长图区域'
                  : 'Drag to select scroll region'
                : isZh
                  ? '拖拽框选区域 · 右键重选 · Esc 取消'
                  : 'Drag region · Right-click reset · Esc cancel'}
          </span>
          <button
            type="button"
            onClick={() =>
              handleConfirm(cfg.mode === 'record' ? 'record' : cfg.mode === 'ocr' ? 'ocr' : 'annotate', {
                fullScreen: true,
              })
            }
            className="ml-1 px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 text-sky-300 border border-sky-400/30 text-[11px] font-medium cursor-pointer transition-colors"
          >
            {isZh ? '此整屏' : 'This Screen'}
          </button>
          {cfg.total > 1 && (
            <button
              type="button"
              onClick={() =>
                handleConfirm(cfg.mode === 'record' ? 'record' : cfg.mode === 'ocr' ? 'ocr' : 'annotate', {
                  allMonitors: true,
                })
              }
              className="px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300 border border-indigo-400/30 text-[11px] font-medium cursor-pointer transition-colors"
            >
              {isZh ? '全部屏幕' : 'All Screens'}
            </button>
          )}
          <button
            type="button"
            onClick={handleCancel}
            className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            title={isZh ? '取消 (Esc)' : 'Cancel (Esc)'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Selection pixel dimensions badge */}
      {selection && selection.w >= 4 && selection.h >= 4 && (
        <div
          style={{ left: `${badgeLeft}px`, top: `${badgeTop}px` }}
          className="fixed z-20 pointer-events-none px-2 py-0.5 rounded bg-[#0f131a]/92 border border-white/15 text-[11px] font-mono text-white shadow-lg flex items-center gap-1.5"
        >
          <span>
            {physW} × {physH}
          </span>
          {cfg.sf !== 1 && (
            <span className="text-slate-400">@{Math.round(cfg.sf * 100)}%</span>
          )}
        </div>
      )}

      {/* Floating PixPin action toolbar right next to the selected region */}
      {showToolbar && (
        <div
          style={{ left: `${toolbarLeft}px`, top: `${toolbarTop}px` }}
          className="fixed z-30 flex items-center gap-1 px-1.5 py-1 rounded-lg border border-white/15 bg-[#151922]/95 text-white shadow-2xl backdrop-blur-md"
        >
          {cfg.mode === 'capture' && (
            <>
              <button
                type="button"
                onClick={() => handleConfirm('annotate')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer transition-colors"
                title={isZh ? '截图标注 (Enter)' : 'Annotate (Enter)'}
              >
                <Check className="w-3.5 h-3.5" />
                {isZh ? '标注' : 'Annotate'}
              </button>
              <button
                type="button"
                onClick={() => handleConfirm('pin')}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
                title={isZh ? '置顶贴图' : 'Pin to Screen'}
              >
                <Pin className="w-3.5 h-3.5 text-amber-400" />
                {isZh ? '贴图' : 'Pin'}
              </button>
              <button
                type="button"
                onClick={() => handleConfirm('ocr')}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
                title={isZh ? 'AI OCR 翻译' : 'AI OCR Translate'}
              >
                <Languages className="w-3.5 h-3.5 text-violet-400" />
                {isZh ? 'OCR' : 'OCR'}
              </button>
              <button
                type="button"
                onClick={() => handleConfirm('copy')}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
                title={isZh ? '复制到剪贴板 (Ctrl+C)' : 'Copy (Ctrl+C)'}
              >
                <Copy className="w-3.5 h-3.5 text-emerald-400" />
                {isZh ? '复制' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => handleConfirm('save')}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
                title={isZh ? '另存为 PNG' : 'Save PNG'}
              >
                <Download className="w-3.5 h-3.5 text-sky-300" />
                {isZh ? '保存' : 'Save'}
              </button>
            </>
          )}

          {cfg.mode === 'record' && (
            <>
              <button
                type="button"
                onClick={() => handleConfirm('record')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-500 hover:bg-red-400 text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                <Video className="w-3.5 h-3.5" />
                {isZh ? '开始录制此区域' : 'Record Region'}
              </button>
              <button
                type="button"
                onClick={() => handleConfirm('record', { fullScreen: true })}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5 text-sky-300" />
                {isZh ? '录制整屏' : 'Full Screen'}
              </button>
            </>
          )}

          {cfg.mode === 'scroll' && (
            <button
              type="button"
              onClick={() => handleConfirm('scroll')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer transition-colors"
            >
              <ScrollText className="w-3.5 h-3.5" />
              {isZh ? '确认滚动截图区域' : 'Confirm Scroll Region'}
            </button>
          )}

          {cfg.mode === 'ocr' && (
            <>
              <button
                type="button"
                onClick={() => handleConfirm('ocr')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-violet-500 hover:bg-violet-400 text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                <Languages className="w-3.5 h-3.5" />
                {isZh ? '立即 OCR 翻译' : 'OCR & Translate'}
              </button>
              <button
                type="button"
                onClick={() => handleConfirm('copy')}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
              >
                <Camera className="w-3.5 h-3.5 text-emerald-400" />
                {isZh ? '仅复制' : 'Copy'}
              </button>
            </>
          )}

          <div className="w-px h-4 bg-white/15 mx-0.5" />
          <button
            type="button"
            onClick={handleCancel}
            className="p-1.5 rounded-md hover:bg-red-500/20 text-slate-300 hover:text-red-300 cursor-pointer transition-colors"
            title={isZh ? '取消 (Esc)' : 'Cancel (Esc)'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Click-through transparent red dashed recording border (`#record-frame`) outlining
 * the live desktop region currently being recorded.
 */
export function RecordingFrameWindow() {
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const rootEl = document.getElementById('root');
    html.classList.add('screen-overlay-window');
    html.style.background = 'transparent';
    html.style.backgroundColor = 'rgba(0,0,0,0)';
    body.style.background = 'transparent';
    body.style.backgroundColor = 'rgba(0,0,0,0)';
    if (rootEl) {
      rootEl.style.background = 'transparent';
      rootEl.style.backgroundColor = 'rgba(0,0,0,0)';
    }
    return () => {
      html.classList.remove('screen-overlay-window');
    };
  }, []);

  return (
    <div className="fixed inset-0 w-screen h-screen pointer-events-none bg-transparent p-[2px]">
      <div className="w-full h-full border-2 border-dashed border-red-500 rounded-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.5)]" />
    </div>
  );
}
