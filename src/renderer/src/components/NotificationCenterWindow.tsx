import { AlertCircle, AlertTriangle, Bell, CheckCircle2, Info, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWorkbench } from '../core/ExtensionHost';
import type { DesktopNotificationOptions, NotificationActionItem, NotificationTone } from '../api/types';
import { WorkbenchIcon } from '../core/iconRegistry';

type DesktopNotificationItem = DesktopNotificationOptions & { id: string; createdAt: number };

function buildCustomNotificationHtml(item: DesktopNotificationItem, themeVarsCss: string): string {
  const safeId = JSON.stringify(item.id);
  const safeSource = JSON.stringify(item.source ?? '');
  const bridgeScript = `<style>
:root { ${themeVarsCss} }
html, body { margin: 0; padding: 0; background: transparent; color: var(--wb-text, #eef1f6); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; overflow: hidden; }
</style>
<script>
(function(){
  if (window.oboxNotification) return;
  var notifId = ${safeId};
  var notifSource = ${safeSource};
  window.oboxNotification = {
    id: notifId,
    source: notifSource,
    close: function() {
      try { window.parent.postMessage({ __oboxNotif: true, type: 'close', id: notifId }, '*'); } catch(e) {}
    },
    emitAction: function(actionId, payload) {
      try { window.parent.postMessage({ __oboxNotif: true, type: 'action', id: notifId, actionId: String(actionId || ''), payload: payload, source: notifSource }, '*'); } catch(e) {}
    }
  };
})();
</script>`;
  const raw = item.customHtml || '';
  if (/<head[^>]*>/i.test(raw)) {
    return raw.replace(/<head([^>]*)>/i, `<head$1>${bridgeScript}`);
  }
  if (/<html[^>]*>/i.test(raw)) {
    return raw.replace(/<html([^>]*)>/i, `<html$1><head>${bridgeScript}</head>`);
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8" />${bridgeScript}</head><body>${raw}</body></html>`;
}

function getToneAccent(tone: NotificationTone | undefined): {
  bar: string;
  iconColor: string;
  Icon: typeof Info;
} {
  switch (tone) {
    case 'success':
      return { bar: 'bg-emerald-500', iconColor: 'text-emerald-400', Icon: CheckCircle2 };
    case 'warning':
      return { bar: 'bg-amber-500', iconColor: 'text-amber-400', Icon: AlertTriangle };
    case 'error':
      return { bar: 'bg-rose-500', iconColor: 'text-rose-400', Icon: AlertCircle };
    default:
      return { bar: 'bg-[var(--wb-accent)]', iconColor: 'text-[var(--wb-accent)]', Icon: Info };
  }
}

interface CustomNotificationCardProps {
  item: DesktopNotificationItem;
  themeVarsCss: string;
  isStandaloneWindow: boolean;
  onClose: (id: string) => void;
}

function CustomNotificationCard({
  item,
  themeVarsCss,
  isStandaloneWindow,
  onClose,
}: CustomNotificationCardProps) {
  const srcDoc = useMemo(
    () => buildCustomNotificationHtml(item, themeVarsCss),
    [item, themeVarsCss],
  );
  const cardWidth = Math.max(220, Math.min(520, Math.round(item.width ?? 360)));
  const cardHeight = Math.max(64, Math.min(480, Math.round(item.height ?? 148)));

  return (
    <div
      style={{ width: cardWidth, height: cardHeight }}
      className={`relative rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] overflow-hidden pointer-events-auto ${
        isStandaloneWindow ? '' : 'shadow-2xl'
      }`}
    >
      <iframe
        title={item.title || item.id}
        srcDoc={srcDoc}
        sandbox="allow-scripts allow-forms"
        className="w-full h-full border-0 block bg-transparent"
      />
      <button
        type="button"
        onClick={() => onClose(item.id)}
        aria-label="Close notification"
        className="absolute top-2 right-2 w-6 h-6 rounded-md flex items-center justify-center bg-[var(--wb-surface)]/80 text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

interface NotificationCenterWindowProps {
  mode: 'window' | 'overlay';
}

export function NotificationCenterWindow({ mode }: NotificationCenterWindowProps) {
  const { electronBridge, activeTheme } = useWorkbench();
  const [items, setItems] = useState<DesktopNotificationItem[]>([]);
  const stackRef = useRef<HTMLDivElement | null>(null);
  const lastSentSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const isStandaloneWindow = mode === 'window';

  const themeVarsCss = useMemo(() => {
    const t = activeTheme.tokens;
    const entries: Array<[string, string | undefined]> = [
      ['--wb-bg', t.bg],
      ['--wb-surface', t.surface],
      ['--wb-surface-elevated', t.surfaceElevated],
      ['--wb-surface-hover', t.surfaceHover],
      ['--wb-border', t.border],
      ['--wb-border-strong', t.borderStrong],
      ['--wb-text', t.text],
      ['--wb-text-secondary', t.textSecondary],
      ['--wb-text-muted', t.textMuted],
      ['--wb-accent', t.accent],
      ['--wb-accent-hover', t.accentHover],
      ['--wb-accent-fg', t.accentFg],
      ['--wb-accent-soft', t.accentSoft],
      ['--wb-input-bg', t.inputBg],
    ];
    return entries
      .filter(([, val]) => typeof val === 'string' && val.length > 0)
      .map(([k, v]) => `${k}: ${v};`)
      .join(' ');
  }, [activeTheme]);

  // Ensure html, body, and #root remain 100% transparent and content-sized in standalone Electron `#notification` window
  useEffect(() => {
    if (!isStandaloneWindow) return;
    const html = document.documentElement;
    const body = document.body;
    const rootEl = document.getElementById('root');
    html.classList.add('notification-window');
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
      html.classList.remove('notification-window');
      html.style.background = '';
      html.style.backgroundColor = '';
      body.style.background = '';
      body.style.backgroundColor = '';
      if (rootEl) {
        rootEl.style.background = '';
        rootEl.style.backgroundColor = '';
      }
    };
  }, [isStandaloneWindow]);

  useEffect(() => {
    return electronBridge.onNotificationUpdate((next) => {
      const normalized = Array.isArray(next) ? next : [];
      if (normalized.length === 0) {
        lastSentSizeRef.current = { width: 0, height: 0 };
      }
      setItems(normalized);
    });
  }, [electronBridge]);

  // Listen to customHtml iframe messages (`window.oboxNotification.close()` / `.emitAction(...)`)
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data as
        | {
            __oboxNotif?: boolean;
            type?: string;
            id?: string;
            actionId?: string;
            payload?: unknown;
            source?: string;
          }
        | undefined;
      if (!data || !data.__oboxNotif || !data.id) return;
      if (data.type === 'close') {
        void electronBridge.closeNotification(data.id);
      } else if (data.type === 'action' && data.actionId) {
        void electronBridge.dispatchNotificationAction({
          id: data.id,
          actionId: data.actionId,
          payload: data.payload,
          source: data.source,
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [electronBridge]);

  const syncWindowSize = useCallback(
    (force = false) => {
      if (!isStandaloneWindow) return;
      const node = stackRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const exactW = Math.ceil(rect.width);
      const exactH = Math.ceil(rect.height);
      if (exactW <= 0 || exactH <= 0) return;
      if (
        force ||
        exactW !== lastSentSizeRef.current.width ||
        exactH !== lastSentSizeRef.current.height
      ) {
        lastSentSizeRef.current = { width: exactW, height: exactH };
        void electronBridge.resizeNotificationWindow(exactW, exactH);
      }
    },
    [electronBridge, isStandaloneWindow],
  );

  // Strictly observe the visible notification stack and size the native BrowserWindow pixel-for-pixel
  useLayoutEffect(() => {
    if (!isStandaloneWindow || items.length === 0) return;
    const node = stackRef.current;
    if (!node) return;

    syncWindowSize(true);
    const rafId = requestAnimationFrame(() => syncWindowSize(false));

    if (typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(rafId);
    }
    const ro = new ResizeObserver(() => {
      syncWindowSize(false);
    });
    ro.observe(node);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [isStandaloneWindow, items, syncWindowSize]);

  const handleClose = (id: string) => {
    void electronBridge.closeNotification(id);
  };

  const handleAction = (item: DesktopNotificationItem, actionId: string) => {
    void electronBridge.dispatchNotificationAction({
      id: item.id,
      actionId,
      source: item.source,
    });
    void electronBridge.closeNotification(item.id);
  };

  if (items.length === 0) {
    return null;
  }

  const stack = (
    <div
      ref={stackRef}
      className={
        isStandaloneWindow
          ? 'flex w-fit flex-col items-end gap-2.5 m-0 p-0 select-none bg-transparent'
          : 'flex flex-col items-end gap-2.5 p-2 select-none'
      }
    >
      {items.map((item) => {
        if (item.customHtml && item.customHtml.trim().length > 0) {
          return (
            <CustomNotificationCard
              key={item.id}
              item={item}
              themeVarsCss={themeVarsCss}
              isStandaloneWindow={isStandaloneWindow}
              onClose={handleClose}
            />
          );
        }

        const { bar, iconColor, Icon } = getToneAccent(item.tone);
        const cardWidth = Math.max(220, Math.min(520, Math.round(item.width ?? 360)));
        return (
          <div
            key={item.id}
            style={{ width: cardWidth }}
            className={`relative flex overflow-hidden rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] text-[var(--wb-text)] pointer-events-auto ${
              isStandaloneWindow ? '' : 'shadow-2xl'
            }`}
          >
            <div className={`w-1 shrink-0 ${bar}`} />
            <div className="flex-1 min-w-0 p-3.5 flex flex-col gap-2">
              <div className="flex items-start gap-2.5">
                <div className={`mt-0.5 shrink-0 ${iconColor}`}>
                  {item.icon ? (
                    <WorkbenchIcon name={item.icon} className="w-4 h-4" />
                  ) : item.source ? (
                    <Bell className="w-4 h-4" />
                  ) : (
                    <Icon className="w-4 h-4" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-[13px] font-semibold text-[var(--wb-text)] truncate">
                      {item.title || 'obox Reminder'}
                    </h4>
                    <button
                      type="button"
                      onClick={() => handleClose(item.id)}
                      aria-label="Close"
                      className="p-0.5 rounded text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {item.subtitle && (
                    <div className="text-[11px] text-[var(--wb-text-muted)] truncate mt-0.5">
                      {item.subtitle}
                    </div>
                  )}
                </div>
              </div>

              {item.body && (
                <p className="text-xs leading-relaxed text-[var(--wb-text-secondary)] whitespace-pre-wrap break-words pl-6">
                  {item.body}
                </p>
              )}

              {item.actions && item.actions.length > 0 && (
                <div className="flex items-center justify-end gap-1.5 pt-1 pl-6">
                  {item.actions.map((action: NotificationActionItem) => (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => handleAction(item, action.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        action.primary
                          ? 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)]'
                          : 'border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
                      }`}
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  if (isStandaloneWindow) {
    return stack;
  }

  return (
    <div className="fixed bottom-9 right-3 z-[9999] pointer-events-none">
      {stack}
    </div>
  );
}
