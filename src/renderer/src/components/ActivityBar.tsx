import { useEffect, useRef, useState } from 'react';
import { useWorkbench } from '../core/ExtensionHost';
import { WorkbenchIcon } from '../core/iconRegistry';
import type { ActivityBarContribution } from '../core/types';

function ActivityBarIconButton({
  item,
  isActive,
  tooltipDelay,
  label,
  onClick,
}: {
  item: ActivityBarContribution;
  isActive: boolean;
  tooltipDelay: number;
  label: string;
  onClick: () => void;
}) {
  const [showTooltip, setShowTooltip] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const handleEnter = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setShowTooltip(true), tooltipDelay);
  };

  const handleLeave = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setShowTooltip(false);
  };

  return (
    <div className="relative flex items-center justify-center w-full">
      {isActive && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r bg-[var(--wb-accent)]"
        />
      )}
      <button
        type="button"
        onClick={onClick}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
        onFocus={() => setShowTooltip(true)}
        onBlur={() => setShowTooltip(false)}
        aria-label={label}
        aria-current={isActive ? 'page' : undefined}
        className={`w-10 h-10 rounded-md flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[var(--wb-accent)] cursor-pointer ${
          isActive
            ? 'text-[var(--wb-text)] bg-[var(--wb-surface-elevated)]'
            : 'text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
        }`}
      >
        <WorkbenchIcon name={item.icon} className="w-[19px] h-[19px]" strokeWidth={1.75} />
      </button>

      {showTooltip && (
        <div
          role="tooltip"
          className="pointer-events-none absolute left-[calc(100%+8px)] z-50 px-2.5 py-1.5 rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] text-[var(--wb-text)] text-xs font-medium whitespace-nowrap shadow-lg"
        >
          {label}
        </div>
      )}
    </div>
  );
}

export function ActivityBar() {
  const {
    activityBarItems,
    activeView,
    setActiveView,
    embeddedAppId,
    setEmbeddedAppId,
    openApp,
    openWindows,
    settings,
    rt,
  } = useWorkbench();

  const topItems = activityBarItems.filter((item) => item.position !== 'bottom');
  const bottomItems = activityBarItems.filter((item) => item.position === 'bottom');
  const tooltipDelay = settings['workbench.activityBar.tooltipDelay'];

  const handleSelect = (item: ActivityBarContribution) => {
    if (item.actionType === 'view') {
      setActiveView(item.targetId);
      if (item.targetId === 'apps' && embeddedAppId) {
        setEmbeddedAppId(null);
      }
    } else {
      // Left Activity Bar strictly renders directly in the right content area (no popup window)
      openApp(item.targetId, 'embedded');
    }
  };

  const isItemActive = (item: ActivityBarContribution) => {
    if (item.actionType === 'view') {
      if (item.targetId === 'apps' && embeddedAppId) return false;
      return activeView === item.targetId;
    }
    return activeView === 'apps' && embeddedAppId === item.targetId;
  };

  return (
    <aside
      aria-label="Primary Navigation"
      className="w-12 shrink-0 flex flex-col justify-between py-2 bg-[var(--wb-activitybar)] border-r border-[var(--wb-border)] select-none z-20"
    >
      <nav className="flex flex-col items-center gap-1">
        {topItems.map((item) => (
          <ActivityBarIconButton
            key={item.id}
            item={item}
            isActive={isItemActive(item)}
            tooltipDelay={tooltipDelay}
            label={rt(item.title)}
            onClick={() => handleSelect(item)}
          />
        ))}
      </nav>

      <div className="flex flex-col items-center gap-1 pt-2 border-t border-[var(--wb-border)]">
        {bottomItems.map((item) => (
          <ActivityBarIconButton
            key={item.id}
            item={item}
            isActive={isItemActive(item)}
            tooltipDelay={tooltipDelay}
            label={rt(item.title)}
            onClick={() => handleSelect(item)}
          />
        ))}
      </div>
    </aside>
  );
}
