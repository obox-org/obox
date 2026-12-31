import { AppWindow, Power, Terminal } from 'lucide-react';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { TrayMenuItemIpcPayload, TrayMenuStateIpcPayload } from '../../../preload/index.d';
import { useWorkbench } from '../core/ExtensionHost';
import { WorkbenchIcon } from '../core/iconRegistry';
import { formatKeybindingParts } from '../core/keybindingUtils';
import { applyResolvedThemeToDocument, applyThemeToDocument } from '../core/themes';
import type { FontFamilyPreset } from '../core/types';

const BLOCKED_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'form',
  'meta',
  'link',
  'base',
  'style',
]);

/**
 * Strictly sanitizes extension-supplied `customHtml` for self-drawn tray menu rows.
 * Allows clean semantic markup and inline SVGs while stripping scripts, event handlers,
 * and dangerous URI schemes (`javascript:`, `vbscript:`, `data:text/html`).
 */
function sanitizeCustomRowHtml(raw: string): string {
  if (typeof DOMParser === 'undefined') return '';
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${raw}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return '';

    const walk = (node: Element) => {
      const children = Array.from(node.children);
      for (const child of children) {
        const tag = child.tagName.toLowerCase();
        if (BLOCKED_TAGS.has(tag)) {
          child.remove();
          continue;
        }
        for (const attr of Array.from(child.attributes)) {
          const name = attr.name.toLowerCase();
          const val = attr.value.trim();
          if (name.startsWith('on') || name === 'srcdoc') {
            child.removeAttribute(attr.name);
            continue;
          }
          if (
            (name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action') &&
            /^(javascript|vbscript|data:\s*text\/html)/i.test(val)
          ) {
            child.removeAttribute(attr.name);
            continue;
          }
          if (name === 'style' && /(expression\s*\(|javascript:|@import|url\s*\(\s*['"]?\s*javascript:)/i.test(val)) {
            child.removeAttribute(attr.name);
          }
        }
        walk(child);
      }
    };

    walk(root);
    return root.innerHTML;
  } catch {
    return '';
  }
}

function TrayItemIcon({ item, active }: { item: TrayMenuItemIpcPayload; active: boolean }) {
  if (item.builtInAction === 'open-main') {
    return (
      <AppWindow
        className={`w-3.5 h-3.5 shrink-0 transition-colors ${
          active ? 'text-[var(--wb-accent)]' : 'text-[var(--wb-accent)]'
        }`}
      />
    );
  }
  if (item.builtInAction === 'show-launcher') {
    return (
      <Terminal
        className={`w-3.5 h-3.5 shrink-0 transition-colors ${
          active ? 'text-[var(--wb-accent)]' : 'text-[var(--wb-text-secondary)]'
        }`}
      />
    );
  }
  if (item.builtInAction === 'quit' || item.danger) {
    return <Power className="w-3.5 h-3.5 shrink-0 text-red-500 dark:text-red-400" />;
  }
  if (item.icon) {
    return (
      <WorkbenchIcon
        name={item.icon}
        className={`w-3.5 h-3.5 shrink-0 transition-colors ${
          active ? 'text-[var(--wb-accent)]' : 'text-[var(--wb-text-secondary)]'
        }`}
      />
    );
  }
  return (
    <span
      className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${
        active ? 'bg-[var(--wb-accent)]' : 'bg-[var(--wb-text-muted)]'
      }`}
    />
  );
}

export interface TrayMenuCardProps {
  items: TrayMenuItemIpcPayload[];
  platform?: string;
  standalone?: boolean;
  onSelect: (item: TrayMenuItemIpcPayload) => void;
  onDismiss: () => void;
}

/**
 * Shared custom-drawn system tray menu card (used both in Electron's native `#tray-menu`
 * frameless transparent popup window and in the web preview `SystemTrayDock`).
 * Renders strictly one item per row, with optional self-drawn `customHtml`, crisp icon slots,
 * right-aligned keycap shortcut hints, hairline separators, and keyboard navigation.
 */
export function TrayMenuCard({
  items,
  platform,
  standalone = false,
  onSelect,
  onDismiss,
}: TrayMenuCardProps) {
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [hoveredActions, setHoveredActions] = useState<Record<string, string | null>>({});

  const sanitizedHtmlMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      if (item.customHtml && item.customHtml.trim().length > 0) {
        const clean = sanitizeCustomRowHtml(item.customHtml);
        if (clean) map.set(item.id, clean);
      }
    }
    return map;
  }, [items]);

  useEffect(() => {
    setActiveIndex(-1);
    setHoveredActions({});
  }, [items]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (items.length === 0) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismiss();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % items.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (prev <= 0 ? items.length - 1 : prev - 1));
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        setActiveIndex(0);
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        setActiveIndex(items.length - 1);
        return;
      }
      if (e.key === 'Enter' && activeIndex >= 0 && activeIndex < items.length) {
        e.preventDefault();
        const target = items[activeIndex];
        if (target.actions && target.actions.length > 0) {
          const hoveredId = hoveredActions[target.id];
          const chosen =
            target.actions.find((a) => a.id === hoveredId) ?? target.actions[0];
          if (chosen) {
            onSelect({
              id: chosen.id,
              extensionId: target.extensionId,
              label: chosen.label,
              icon: chosen.icon,
              shortcut: chosen.shortcut,
              command: chosen.command,
              args: chosen.args,
              danger: chosen.danger,
            });
          }
          return;
        }
        onSelect(target);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, hoveredActions, items, onDismiss, onSelect]);

  return (
    <div
      role="menu"
      aria-label="obox Tray Menu"
      className={`w-[264px] rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] text-[var(--wb-text)] p-1.5 select-none overflow-hidden ${
        standalone
          ? 'ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.06]'
          : 'shadow-2xl ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.06]'
      }`}
    >
      <div className="flex flex-col gap-0.5">
        {items.map((item, idx) => {
          const prev = idx > 0 ? items[idx - 1] : null;
          const showTopSep = idx > 0 && Boolean(item.separatorBefore && !prev?.separatorAfter);
          const showBottomSep = idx < items.length - 1 && Boolean(item.separatorAfter);
          const isActive = activeIndex === idx;
          const isDanger = Boolean(item.danger || item.builtInAction === 'quit');
          const customHtml = sanitizedHtmlMap.get(item.id);
          const shortcutParts = item.shortcut ? formatKeybindingParts(item.shortcut, platform) : [];
          const rowHeight =
            typeof item.height === 'number' && Number.isFinite(item.height)
              ? Math.max(24, Math.min(96, Math.round(item.height)))
              : undefined;

          if (Array.isArray(item.actions) && item.actions.length > 0) {
            const hoveredActionId = hoveredActions[item.id] ?? null;
            const hoveredAction =
              item.actions.find((a) => a.id === hoveredActionId) ?? null;
            const hoveredShortcutParts = hoveredAction?.shortcut
              ? formatKeybindingParts(hoveredAction.shortcut, platform)
              : [];

            return (
              <Fragment key={item.id}>
                {showTopSep && (
                  <div role="separator" className="my-1 mx-1.5 h-px bg-[var(--wb-border)]" />
                )}
                <div
                  role="group"
                  aria-label={item.label}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseLeave={() => {
                    setActiveIndex(-1);
                    setHoveredActions((prevMap) => ({ ...prevMap, [item.id]: null }));
                  }}
                  className="w-full px-1.5 pt-1 pb-0.5 rounded-lg flex flex-col gap-1"
                >
                  <div className="w-full flex items-center justify-between gap-1">
                    {item.actions.map((action) => {
                      const isBtnHovered = hoveredActionId === action.id;
                      const btnTooltip = action.shortcut
                        ? `${action.label} (${action.shortcut})`
                        : action.label;
                      return (
                        <button
                          key={action.id}
                          type="button"
                          role="menuitem"
                          title={btnTooltip}
                          aria-label={btnTooltip}
                          onMouseEnter={() =>
                            setHoveredActions((prevMap) => ({ ...prevMap, [item.id]: action.id }))
                          }
                          onFocus={() =>
                            setHoveredActions((prevMap) => ({ ...prevMap, [item.id]: action.id }))
                          }
                          onClick={() =>
                            onSelect({
                              id: action.id,
                              extensionId: item.extensionId,
                              label: action.label,
                              icon: action.icon,
                              shortcut: action.shortcut,
                              command: action.command,
                              args: action.args,
                              danger: action.danger,
                            })
                          }
                          className={`flex-1 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer outline-none border ${
                            action.danger
                              ? isBtnHovered
                                ? 'bg-red-500/15 border-red-500/35 text-red-500 dark:text-red-400'
                                : 'bg-[var(--wb-surface)]/75 border-transparent text-red-500 dark:text-red-400 hover:bg-red-500/15'
                              : isBtnHovered
                                ? 'bg-[var(--wb-accent-soft)] border-[var(--wb-accent)]/40 text-[var(--wb-accent)]'
                                : 'bg-[var(--wb-surface)]/75 border-transparent text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)]'
                          }`}
                        >
                          <WorkbenchIcon name={action.icon} className="w-4 h-4 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                  <div className="h-[20px] px-1 flex items-center justify-between gap-1.5 text-[11px] leading-none">
                    <span
                      className={`truncate transition-colors ${
                        hoveredAction
                          ? 'text-[var(--wb-text)] font-medium'
                          : 'text-[var(--wb-text-muted)]'
                      }`}
                    >
                      {hoveredAction ? hoveredAction.label : item.label}
                    </span>
                    {hoveredShortcutParts.length > 0 && (
                      <span className="shrink-0 inline-flex items-center gap-0.5 text-[10px] font-mono text-[var(--wb-text-muted)]">
                        {hoveredShortcutParts.map((part, pIdx) => (
                          <kbd
                            key={`${hoveredAction?.id}-k-${pIdx}`}
                            className="px-1 py-[1px] rounded border border-[var(--wb-border)] bg-[var(--wb-surface)] text-[var(--wb-text-secondary)] leading-none"
                          >
                            {part}
                          </kbd>
                        ))}
                      </span>
                    )}
                  </div>
                </div>
                {showBottomSep && (
                  <div role="separator" className="my-1 mx-1.5 h-px bg-[var(--wb-border)]" />
                )}
              </Fragment>
            );
          }

          return (
            <Fragment key={item.id}>
              {showTopSep && (
                <div role="separator" className="my-1 mx-1.5 h-px bg-[var(--wb-border)]" />
              )}
              <button
                type="button"
                role="menuitem"
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseLeave={() => setActiveIndex(-1)}
                onClick={() => onSelect(item)}
                style={rowHeight ? { minHeight: `${rowHeight}px` } : undefined}
                className={`group w-full min-h-[34px] px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer outline-none ${
                  isDanger
                    ? isActive
                      ? 'bg-red-500/15 text-red-500 dark:text-red-400'
                      : 'text-red-500 dark:text-red-400 hover:bg-red-500/15'
                    : isActive
                      ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                      : 'text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
                }`}
              >
                {customHtml ? (
                  <div
                    className="w-full min-w-0 flex items-center gap-2 overflow-hidden text-xs"
                    // Sanitized via strict DOMParser allowlist above
                    dangerouslySetInnerHTML={{ __html: customHtml }}
                  />
                ) : (
                  <>
                    <span className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                          isDanger
                            ? 'bg-red-500/10'
                            : isActive
                              ? 'bg-[var(--wb-accent)]/15'
                              : 'bg-[var(--wb-surface)]/75'
                        }`}
                      >
                        <TrayItemIcon item={item} active={isActive} />
                      </span>
                      <span className="text-[12.5px] font-medium leading-tight truncate">
                        {item.label}
                      </span>
                    </span>
                    {shortcutParts.length > 0 && (
                      <span className="shrink-0 inline-flex items-center gap-0.5 text-[10px] font-mono text-[var(--wb-text-muted)]">
                        {shortcutParts.map((part, pIdx) => (
                          <kbd
                            key={`${item.id}-k-${pIdx}`}
                            className="px-1 py-[1px] rounded border border-[var(--wb-border)] bg-[var(--wb-surface)] text-[var(--wb-text-secondary)] leading-none"
                          >
                            {part}
                          </kbd>
                        ))}
                      </span>
                    )}
                  </>
                )}
              </button>
              {showBottomSep && (
                <div role="separator" className="my-1 mx-1.5 h-px bg-[var(--wb-border)]" />
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Standalone Electron `#tray-menu` transparent popup window renderer.
 */
export function TrayContextMenuWindow() {
  const { electronBridge, registeredThemes, settings } = useWorkbench();
  const [menuState, setMenuState] = useState<TrayMenuStateIpcPayload>({
    items: [],
    locale: 'zh-CN',
    themeId: 'obsidian-slate',
  });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });

  // Keep html, body, and #root 100% transparent for crisp rounded corners
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const rootEl = document.getElementById('root');
    html.classList.add('tray-menu-window');
    html.style.colorScheme = 'normal';
    html.style.background = 'transparent';
    html.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    body.style.background = 'transparent';
    body.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    if (rootEl) {
      rootEl.style.background = 'transparent';
      rootEl.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    }
    return () => {
      html.classList.remove('tray-menu-window');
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

  // Load initial state and subscribe to updates from main process
  useEffect(() => {
    let disposed = false;
    void electronBridge
      .getTrayMenuState()
      .then((state) => {
        if (!disposed && state && Array.isArray(state.items)) {
          setMenuState(state);
        }
      })
      .catch(() => {});

    const unsub = electronBridge.onTrayMenuUpdate((next) => {
      if (next && Array.isArray(next.items)) {
        setMenuState(next);
      }
    });
    return () => {
      disposed = true;
      unsub();
    };
  }, [electronBridge]);

  // Apply the active theme synced from the main workbench immediately before paint.
  // Prefer the authoritative pre-resolved theme payload so light, dark, Liquid Glass,
  // and third-party .oix themes always match the main window without extra lookup latency.
  useLayoutEffect(() => {
    const resolvedFontSize =
      typeof menuState.fontSize === 'number' && Number.isFinite(menuState.fontSize)
        ? menuState.fontSize
        : Number(settings['workbench.fontSize']) || 14;
    const resolvedFontFamily =
      (menuState.fontFamily as FontFamilyPreset | undefined) ?? settings['workbench.fontFamily'];

    if (menuState.resolvedTheme && menuState.resolvedTheme.tokens) {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.trayThemeSynced = 'true';
      }
      applyResolvedThemeToDocument(menuState.resolvedTheme, resolvedFontSize, resolvedFontFamily);
      return;
    }
    if (!menuState.themeId) return;
    const match = registeredThemes.find((t) => t.id === menuState.themeId);
    if (match) {
      const prefersDark =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(prefers-color-scheme: dark)').matches
          : true;
      applyThemeToDocument(match, resolvedFontSize, {
        glassTint: settings['workbench.glassTint'],
        prefersDark,
        fontFamily: resolvedFontFamily,
      });
    }
  }, [
    menuState.fontFamily,
    menuState.fontSize,
    menuState.resolvedTheme,
    menuState.themeId,
    registeredThemes,
    settings,
  ]);

  const syncSize = useCallback(
    (force = false) => {
      const node = containerRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const w = Math.ceil(rect.width);
      const h = Math.ceil(rect.height);
      if (w <= 0 || h <= 0) return;
      if (force || w !== lastSizeRef.current.width || h !== lastSizeRef.current.height) {
        lastSizeRef.current = { width: w, height: h };
        void electronBridge.resizeTrayMenu(w, h);
      }
    },
    [electronBridge],
  );

  useLayoutEffect(() => {
    const node = containerRef.current;
    if (!node || menuState.items.length === 0) return;

    syncSize(true);
    const rafId = requestAnimationFrame(() => syncSize(false));
    if (typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(rafId);
    }
    const ro = new ResizeObserver(() => syncSize(false));
    ro.observe(node);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [menuState.items, syncSize]);

  const handleSelect = useCallback(
    (item: TrayMenuItemIpcPayload) => {
      void electronBridge.triggerTrayMenuItem(item.id);
    },
    [electronBridge],
  );

  const handleDismiss = useCallback(() => {
    void electronBridge.hideTrayMenu();
  }, [electronBridge]);

  return (
    <div ref={containerRef} className="w-fit h-fit m-0 p-0 bg-transparent">
      <TrayMenuCard
        items={menuState.items}
        platform={electronBridge.platform}
        standalone
        onSelect={handleSelect}
        onDismiss={handleDismiss}
      />
    </div>
  );
}
