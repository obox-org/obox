import {
  ArrowLeft,
  ArrowRight,
  Download,
  Grid3x3,
  Hand,
  Home,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  ZoomIn,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MplSubplotParams, MplToolbarMode } from '@obox/api';

interface MatplotlibToolbarProps {
  mode: MplToolbarMode;
  canBack: boolean;
  canForward: boolean;
  gridEnabled: boolean;
  classicTheme: boolean;
  subplots: MplSubplotParams;
  coordinates: string;
  busy: boolean;
  hasFigure: boolean;
  isZh: boolean;
  onAction: (action: 'home' | 'back' | 'forward' | 'pan' | 'zoom') => void;
  onSubplotsChange: (next: MplSubplotParams) => void;
  onToggleGrid: () => void;
  onToggleTheme: () => void;
  onSavePng: () => void;
}

const DEFAULT_SUBPLOTS: MplSubplotParams = {
  left: 0.125,
  right: 0.9,
  bottom: 0.11,
  top: 0.88,
  wspace: 0.2,
  hspace: 0.2,
};

/**
 * Custom-drawn Matplotlib Navigation Toolbar styled for obox.
 * Preserves 100% of Matplotlib's desktop & html5_canvas_backend tools:
 * Home, Back, Forward, Pan, Zoom-to-Rect, Configure Subplots, Grid, Theme, Save PNG, and Live Coordinates.
 */
export function MatplotlibToolbar({
  mode,
  canBack,
  canForward,
  gridEnabled,
  classicTheme,
  subplots,
  coordinates,
  busy,
  hasFigure,
  isZh,
  onAction,
  onSubplotsChange,
  onToggleGrid,
  onToggleTheme,
  onSavePng,
}: MatplotlibToolbarProps) {
  const [subplotsOpen, setSubplotsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const controlsDisabled = busy || !hasFigure;

  useEffect(() => {
    if (!subplotsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !popoverRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        setSubplotsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSubplotsOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [subplotsOpen]);

  const btnBase =
    'p-1.5 rounded-md transition-colors inline-flex items-center justify-center disabled:opacity-35 disabled:pointer-events-none cursor-pointer';
  const btnIdle =
    'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]';
  const btnActive =
    'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] shadow-sm';

  const sliderItems: Array<{
    key: keyof MplSubplotParams;
    label: string;
    min: number;
    max: number;
  }> = [
    { key: 'left', label: 'Left', min: 0.02, max: 0.45 },
    { key: 'right', label: 'Right', min: 0.55, max: 0.99 },
    { key: 'bottom', label: 'Bottom', min: 0.02, max: 0.45 },
    { key: 'top', label: 'Top', min: 0.55, max: 0.99 },
    { key: 'wspace', label: 'W-Space', min: 0.0, max: 0.8 },
    { key: 'hspace', label: 'H-Space', min: 0.0, max: 0.8 },
  ];

  return (
    <div className="relative h-10 shrink-0 px-3 border-b border-[var(--wb-border)] bg-[var(--wb-surface)] flex items-center justify-between gap-2 select-none">
      {/* Left: Core Matplotlib Navigation Controls */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          disabled={controlsDisabled}
          onClick={() => onAction('home')}
          title={isZh ? '重置原始视图 (Home)' : 'Reset original view (Home)'}
          className={`${btnBase} ${btnIdle}`}
        >
          <Home className="w-4 h-4" />
        </button>

        <button
          type="button"
          disabled={controlsDisabled || !canBack}
          onClick={() => onAction('back')}
          title={isZh ? '返回上一视图 (Back)' : 'Back to previous view'}
          className={`${btnBase} ${btnIdle}`}
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <button
          type="button"
          disabled={controlsDisabled || !canForward}
          onClick={() => onAction('forward')}
          title={isZh ? '前进至下一视图 (Forward)' : 'Forward to next view'}
          className={`${btnBase} ${btnIdle}`}
        >
          <ArrowRight className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-[var(--wb-border)] mx-1.5" />

        <button
          type="button"
          disabled={controlsDisabled}
          onClick={() => onAction('pan')}
          title={
            isZh
              ? '平移/缩放 (左键拖拽平移，右键拖拽缩放，滚轮缩放)'
              : 'Pan axes with left mouse, zoom with right or scroll wheel'
          }
          className={`${btnBase} ${mode === 'pan' ? btnActive : btnIdle}`}
        >
          <Hand className="w-4 h-4" />
        </button>

        <button
          type="button"
          disabled={controlsDisabled}
          onClick={() => onAction('zoom')}
          title={isZh ? '框选放大 (左键框选放大，右键框选缩小)' : 'Zoom to rectangle (left in, right out)'}
          className={`${btnBase} ${mode === 'zoom' ? btnActive : btnIdle}`}
        >
          <ZoomIn className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-[var(--wb-border)] mx-1.5" />

        <button
          ref={triggerRef}
          type="button"
          disabled={controlsDisabled}
          onClick={() => setSubplotsOpen((open) => !open)}
          title={isZh ? '子图边距配置 (Configure Subplots)' : 'Configure subplots'}
          className={`${btnBase} ${subplotsOpen ? btnActive : btnIdle}`}
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        <button
          type="button"
          disabled={controlsDisabled}
          onClick={onToggleGrid}
          title={isZh ? '切换网格线 (Toggle Grid)' : 'Toggle gridlines'}
          className={`${btnBase} ${gridEnabled ? 'text-[var(--wb-accent)] bg-[var(--wb-accent-soft)]' : btnIdle}`}
        >
          <Grid3x3 className="w-4 h-4" />
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={onToggleTheme}
          title={
            isZh
              ? classicTheme
                ? '当前：经典白底样式（点击跟随 obox 主题）'
                : '当前：跟随 obox 主题（点击切换经典白底）'
              : classicTheme
                ? 'Classic Matplotlib style (click to sync obox theme)'
                : 'Synced with obox theme (click for Classic style)'
          }
          className={`${btnBase} ${classicTheme ? 'text-amber-400 bg-amber-500/10' : btnIdle}`}
        >
          <Palette className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-[var(--wb-border)] mx-1.5" />

        <button
          type="button"
          disabled={controlsDisabled}
          onClick={onSavePng}
          title={isZh ? '保存高清图表为 PNG (Save Figure)' : 'Save high-DPI PNG figure'}
          className={`${btnBase} ${btnIdle}`}
        >
          <Download className="w-4 h-4" />
        </button>
      </div>

      {/* Right: Active Tool Indicator & Live Matplotlib Cursor Coordinates */}
      <div className="flex items-center gap-3 min-w-0 text-[11px] font-mono text-[var(--wb-text-muted)]">
        {mode !== 'none' && (
          <span className="text-[var(--wb-accent)] font-medium shrink-0">
            {mode === 'pan'
              ? isZh
                ? '平移模式'
                : 'PAN'
              : isZh
                ? '框选缩放'
                : 'ZOOM'}
          </span>
        )}
        <span className="truncate tabular-nums">
          {coordinates || (isZh ? '悬停画布查看坐标' : 'Hover canvas for coordinates')}
        </span>
      </div>

      {/* Custom-drawn Subplots Configurator Popover */}
      {subplotsOpen && (
        <div
          ref={popoverRef}
          className="absolute left-3 top-11 z-30 w-72 rounded-lg border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] shadow-2xl p-3.5 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--wb-text)]">
              {isZh ? '子图边距与间距 (Subplots)' : 'Configure Subplots'}
            </span>
            <button
              type="button"
              onClick={() => onSubplotsChange(DEFAULT_SUBPLOTS)}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              {isZh ? '重置' : 'Reset'}
            </button>
          </div>

          <div className="flex flex-col gap-2">
            {sliderItems.map((item) => (
              <label key={item.key} className="grid grid-cols-[60px_1fr_38px] items-center gap-2 text-[11px]">
                <span className="text-[var(--wb-text-secondary)]">{item.label}</span>
                <input
                  type="range"
                  min={item.min}
                  max={item.max}
                  step={0.01}
                  value={subplots[item.key]}
                  onChange={(e) =>
                    onSubplotsChange({
                      ...subplots,
                      [item.key]: parseFloat(e.target.value),
                    })
                  }
                  className="accent-[var(--wb-accent)] cursor-pointer"
                />
                <span className="font-mono tabular-nums text-right text-[var(--wb-text-muted)]">
                  {subplots[item.key].toFixed(2)}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
