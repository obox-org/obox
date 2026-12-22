import { Copy, Maximize2, Minus, X } from 'lucide-react';
import {
  useEffect,
  useRef,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { WorkbenchIcon } from '../../core/iconRegistry';

interface DraggableWindowFrameProps {
  title: string;
  icon: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  maximized: boolean;
  alwaysOnTop?: boolean;
  minimizeTitle: string;
  maximizeTitle: string;
  restoreTitle: string;
  closeTitle: string;
  extraActions?: ReactNode;
  onFocus: () => void;
  onMove: (x: number, y: number) => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function DraggableWindowFrame({
  title,
  icon,
  x,
  y,
  width,
  height,
  zIndex,
  maximized,
  alwaysOnTop,
  minimizeTitle,
  maximizeTitle,
  restoreTitle,
  closeTitle,
  extraActions,
  onFocus,
  onMove,
  onMinimize,
  onToggleMaximize,
  onClose,
  children,
}: DraggableWindowFrameProps) {
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const startDrag = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (maximized) return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragCleanupRef.current?.();
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: x, origY: y };

    const onMouseMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      const nextX = Math.max(48, dragRef.current.origX + (ev.clientX - dragRef.current.startX));
      const nextY = Math.max(40, dragRef.current.origY + (ev.clientY - dragRef.current.startY));
      onMoveRef.current(nextX, nextY);
    };
    const cleanup = () => {
      dragRef.current = null;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', cleanup);
      window.removeEventListener('blur', cleanup);
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null;
      }
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', cleanup);
    window.addEventListener('blur', cleanup);
  };

  const effectiveZIndex = alwaysOnTop ? 60 : zIndex;
  const frameStyle: CSSProperties = maximized
    ? { left: 48, top: 40, right: 0, bottom: 28, zIndex: effectiveZIndex }
    : {
        left: x,
        top: y,
        width: `min(${width}px, calc(100vw - 72px))`,
        height: `min(${height}px, calc(100vh - 96px))`,
        zIndex: effectiveZIndex,
      };

  return (
    <div
      style={frameStyle}
      onMouseDown={onFocus}
      className={`fixed flex flex-col overflow-hidden bg-[var(--wb-bg)] border border-[var(--wb-border-strong)] shadow-2xl ${
        maximized ? 'rounded-none' : 'rounded-xl'
      }`}
    >
      <div
        onMouseDown={startDrag}
        onDoubleClick={onToggleMaximize}
        className="h-10 shrink-0 px-3 flex items-center justify-between gap-3 bg-[var(--wb-titlebar)] border-b border-[var(--wb-border)] select-none cursor-move"
      >
        <div className="flex items-center gap-2 min-w-0">
          <WorkbenchIcon name={icon} className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
          <span className="text-xs font-semibold text-[var(--wb-text)] truncate">{title}</span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {extraActions}
          <button
            type="button"
            onClick={onMinimize}
            title={minimizeTitle}
            className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleMaximize}
            title={maximized ? restoreTitle : maximizeTitle}
            className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
          >
            {maximized ? <Copy className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            title={closeTitle}
            className="p-1.5 rounded text-[var(--wb-text-secondary)] hover:text-white hover:bg-red-600 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
