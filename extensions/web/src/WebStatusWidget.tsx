import { useCallback, useEffect, useState } from 'react';
import { useWorkbench } from '@obox/api';
import type { WebServerStatus } from '../../../src/preload/index.d';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 18080;

const COPY = {
  'zh-CN': {
    name: 'Web 服务',
    stopped: '已停止',
    starting: '启动中...',
    running: '运行中',
    stopping: '关闭中...',
    error: '启动异常',
    clickToStart: '点击启动',
    clickToStop: '再次点击关闭',
    addressLabel: '监听地址',
    configLabel: '配置地址',
    startedToast: 'Web 服务已启动：',
    stoppedToast: 'Web 服务已关闭',
  },
  'en-US': {
    name: 'Web Server',
    stopped: 'Stopped',
    starting: 'Starting...',
    running: 'Running',
    stopping: 'Stopping...',
    error: 'Error',
    clickToStart: 'Click to start',
    clickToStop: 'Click again to stop',
    addressLabel: 'Listening',
    configLabel: 'Configured',
    startedToast: 'Web server started: ',
    stoppedToast: 'Web server stopped',
  },
  'ja-JP': {
    name: 'Web サービス',
    stopped: '停止中',
    starting: '起動中...',
    running: '稼働中',
    stopping: '停止処理中...',
    error: 'エラー',
    clickToStart: 'クリックして起動',
    clickToStop: '再クリックで停止',
    addressLabel: '待受アドレス',
    configLabel: '設定アドレス',
    startedToast: 'Web サービスを起動しました: ',
    stoppedToast: 'Web サービスを停止しました',
  },
} as const;

function getStateColors(state: WebServerStatus['state']): {
  stroke: string;
  dot: string;
  labelClass: string;
} {
  switch (state) {
    case 'running':
      return {
        stroke: '#22c55e',
        dot: '#22c55e',
        labelClass: 'text-emerald-400',
      };
    case 'starting':
    case 'stopping':
      return {
        stroke: '#f59e0b',
        dot: '#f59e0b',
        labelClass: 'text-amber-400',
      };
    case 'error':
      return {
        stroke: '#ef4444',
        dot: '#ef4444',
        labelClass: 'text-red-400',
      };
    default:
      return {
        stroke: 'currentColor',
        dot: '#71717a',
        labelClass: 'text-[var(--wb-text-muted)]',
      };
  }
}

export function StatusBarWidget() {
  const {
    settings,
    updateSetting,
    locale,
    activeTheme,
    extensions,
    electronBridge,
    notify,
  } = useWorkbench();

  const configuredHost =
    typeof settings['web.host'] === 'string' && settings['web.host'].trim()
      ? settings['web.host'].trim()
      : DEFAULT_HOST;
  const configuredPort = Number(settings['web.port']) || DEFAULT_PORT;

  const [status, setStatus] = useState<WebServerStatus>({
    state: 'stopped',
    running: false,
    host: configuredHost,
    port: configuredPort,
    url: null,
    startedAt: null,
  });
  const [hovered, setHovered] = useState(false);

  const text = COPY[locale] ?? COPY['en-US'];

  const buildSyncedPayload = useCallback(() => {
    const safeSettings: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(settings)) {
      if (k === 'ai.apiKey' || k.toLowerCase().includes('apikey')) continue;
      safeSettings[k] = v;
    }
    const tokens: Record<string, string> = {};
    for (const [k, v] of Object.entries(activeTheme.tokens)) {
      if (typeof v === 'string') tokens[k] = v;
    }
    return {
      locale,
      theme: {
        themeId: activeTheme.id,
        themeType: activeTheme.type,
        glass: Boolean(activeTheme.glass),
        tokens,
      },
      disabledExtensionIds: extensions
        .filter((ext) => !ext.enabled)
        .map((ext) => ext.manifest.id),
      settings: safeSettings,
    };
  }, [activeTheme, extensions, locale, settings]);

  // Event-driven subscription only (zero timers / zero polling)
  useEffect(() => {
    let active = true;
    void electronBridge
      .webServerGetStatus()
      .then((initial) => {
        if (active && initial) setStatus(initial);
      })
      .catch(() => {});

    const unsubStatus = electronBridge.onWebServerStatusChange((next) => {
      if (active && next) setStatus(next);
    });
    const unsubSetting = electronBridge.onWebServerSettingUpdated(({ key, value }) => {
      if (active && key && key !== 'ai.apiKey') {
        updateSetting(key as keyof typeof settings, value as never);
      }
    });

    return () => {
      active = false;
      unsubStatus();
      unsubSetting();
    };
  }, [electronBridge, updateSetting]);

  // Only sync lightweight portal state to main process while the server is running
  useEffect(() => {
    if (!status.running) return;
    void electronBridge.webServerSyncState(buildSyncedPayload()).catch(() => {});
  }, [buildSyncedPayload, electronBridge, status.running]);

  const handleToggle = async () => {
    if (status.state === 'starting' || status.state === 'stopping') return;
    if (!status.running) {
      await electronBridge.webServerSyncState(buildSyncedPayload()).catch(() => {});
    }
    const next = await electronBridge.webServerToggle({
      host: configuredHost,
      port: configuredPort,
    });
    setStatus(next);
    if (next.running && next.url) {
      notify(`${text.startedToast}${next.url}`, 'success');
    } else if (next.state === 'stopped') {
      notify(text.stoppedToast, 'info');
    } else if (next.state === 'error' && next.error) {
      notify(next.error, 'error');
    }
  };

  const colors = getStateColors(status.state);
  const stateLabel =
    status.state === 'running'
      ? text.running
      : status.state === 'starting'
        ? text.starting
        : status.state === 'stopping'
          ? text.stopping
          : status.state === 'error'
            ? text.error
            : text.stopped;

  const actionHint = status.running ? text.clickToStop : text.clickToStart;
  const formattedConfiguredHost =
    configuredHost.includes(':') && !configuredHost.startsWith('[')
      ? `[${configuredHost}]`
      : configuredHost;
  const displayEndpoint =
    status.running && status.url
      ? status.url
      : `http://${formattedConfiguredHost}:${configuredPort}`;

  return (
    <div
      className="relative h-full flex items-center"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        onClick={() => void handleToggle()}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        aria-label={`${text.name}: ${stateLabel}`}
        className="inline-flex items-center justify-center px-2 h-full hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer shrink-0"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="transition-colors duration-150"
          style={{ color: colors.stroke }}
        >
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.8" />
          <path d="M3.8 12h16.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path
            d="M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5S9.6 5.9 12 3.5Z"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <circle cx="18.5" cy="18.5" r="3.4" fill={colors.dot} stroke="var(--wb-statusbar)" strokeWidth="1.3" />
        </svg>
      </button>

      {hovered && (
        <div
          role="tooltip"
          className="pointer-events-none absolute bottom-full right-0 mb-1.5 w-60 rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] text-[var(--wb-text)] shadow-lg px-2.5 py-2 z-50 flex flex-col gap-1"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-tight">{text.name}</span>
            <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${colors.labelClass}`}>
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: colors.dot }}
              />
              {stateLabel}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--wb-text-secondary)]">
            <span className="text-[var(--wb-text-muted)] shrink-0">
              {status.running ? text.addressLabel : text.configLabel}
            </span>
            <span className="font-mono tabular-nums truncate">{displayEndpoint}</span>
          </div>

          {status.state === 'error' && status.error && (
            <div className="text-[11px] text-red-400 break-words leading-snug pt-0.5 border-t border-[var(--wb-border)]">
              {status.error}
            </div>
          )}

          <div className="text-[10px] text-[var(--wb-text-muted)] pt-0.5 border-t border-[var(--wb-border)]">
            {actionHint}
          </div>
        </div>
      )}
    </div>
  );
}

export default StatusBarWidget;
