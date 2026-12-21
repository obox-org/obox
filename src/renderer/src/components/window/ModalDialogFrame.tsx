import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { WorkbenchIcon } from '../../core/iconRegistry';

interface ModalDialogFrameProps {
  title: string;
  icon: string;
  width: number;
  height: number;
  zIndex: number;
  backdropBlur: boolean;
  closeTitle: string;
  headerSize?: 'compact' | 'regular';
  extraActions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

export function ModalDialogFrame({
  title,
  icon,
  width,
  height,
  zIndex,
  backdropBlur,
  closeTitle,
  headerSize = 'regular',
  extraActions,
  onClose,
  children,
}: ModalDialogFrameProps) {
  const isCompact = headerSize === 'compact';

  return (
    <div
      style={{ zIndex }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 flex items-center justify-center p-6 bg-black/55 ${
        backdropBlur ? 'backdrop-blur-xs' : ''
      }`}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{
          width: `min(${width}px, 92vw)`,
          height: `min(${height}px, 84vh)`,
        }}
        className="flex flex-col overflow-hidden rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-bg)] shadow-2xl"
      >
        <div
          className={`${
            isCompact ? 'h-10 px-3.5' : 'h-11 px-4'
          } shrink-0 flex items-center justify-between gap-3 bg-[var(--wb-titlebar)] border-b border-[var(--wb-border)]`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <WorkbenchIcon name={icon} className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
            <span
              className={`${
                isCompact ? 'text-xs' : 'text-sm'
              } font-semibold text-[var(--wb-text)] truncate`}
            >
              {title}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {extraActions}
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
    </div>
  );
}
