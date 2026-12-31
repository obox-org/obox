import { useEffect, useState } from 'react';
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
    clickToStart: '点击图标启动',
    clickToStop: '再次点击图标关闭',
    addressLabel: '监听地址',
    configLabel: '配置地址',
    cmdApiLabel: '命令接口',
    cmdApiDisabled: '已关闭',
    tokenLabel: '访问令牌',
    copyToken: '复制令牌',
    copyCurl: '复制 curl',
    rotateToken: '重置令牌',
    startedToast: 'Web 服务已启动：',
    stoppedToast: 'Web 服务已关闭',
    tokenCopied: '已复制命令 API Bearer Token',
    curlCopied: '已复制 HTTP POST 命令调用示例',
    tokenRotated: '已重置命令 API 令牌并复制到剪贴板',
  },
  'en-US': {
    name: 'Web Server',
    stopped: 'Stopped',
    starting: 'Starting...',
    running: 'Running',
    stopping: 'Stopping...',
    error: 'Error',
    clickToStart: 'Click icon to start',
    clickToStop: 'Click icon again to stop',
    addressLabel: 'Listening',
    configLabel: 'Configured',
    cmdApiLabel: 'Command API',
    cmdApiDisabled: 'Disabled',
    tokenLabel: 'Bearer Token',
    copyToken: 'Copy Token',
    copyCurl: 'Copy curl',
    rotateToken: 'Rotate',
    startedToast: 'Web server started: ',
    stoppedToast: 'Web server stopped',
    tokenCopied: 'Copied Command API Bearer Token',
    curlCopied: 'Copied HTTP POST curl snippet',
    tokenRotated: 'Rotated Command API token and copied to clipboard',
  },
  'ja-JP': {
    name: 'Web サービス',
    stopped: '停止中',
    starting: '起動中...',
    running: '稼働中',
    stopping: '停止処理中...',
    error: 'エラー',
    clickToStart: 'アイコンをクリックして起動',
    clickToStop: '再クリックで停止',
    addressLabel: '待受アドレス',
    configLabel: '設定アドレス',
    cmdApiLabel: 'コマンド API',
    cmdApiDisabled: '無効',
    tokenLabel: 'トークン',
    copyToken: 'コピー',
    copyCurl: 'curl コピー',
    rotateToken: '再生成',
    startedToast: 'Web サービスを起動しました: ',
    stoppedToast: 'Web サービスを停止しました',
    tokenCopied: 'コマンド API トークンをコピーしました',
    curlCopied: 'HTTP POST curl 例をコピーしました',
    tokenRotated: 'トークンを再生成してコピーしました',
  },
} as const;

function maskToken(token: string | null): string {
  if (!token) return '—';
  if (token.length <= 12) return '••••••••';
  return `${token.slice(0, 6)}••••${token.slice(-4)}`;
}

function normalizeReachableUrl(url: string): string {
  return url
    .replace(/^http:\/\/0\.0\.0\.0:/i, 'http://127.0.0.1:')
    .replace(/^http:\/\/\[::\]:/i, 'http://[::1]:');
}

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
    locale,
    electronBridge,
    notify,
  } = useWorkbench();

  const configuredHost =
    typeof settings['web.host'] === 'string' && settings['web.host'].trim()
      ? settings['web.host'].trim()
      : DEFAULT_HOST;
  const configuredPort = Number(settings['web.port']) || DEFAULT_PORT;
  const configuredCommandApiEnabled = settings['web.commandApiEnabled'] !== false;

  const [status, setStatus] = useState<WebServerStatus>({
    state: 'stopped',
    running: false,
    host: configuredHost,
    port: configuredPort,
    url: null,
    startedAt: null,
    commandApiEnabled: configuredCommandApiEnabled,
    apiToken: null,
    commandEndpoint: null,
  });
  const [hovered, setHovered] = useState(false);

  const text = COPY[locale] ?? COPY['en-US'];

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

    return () => {
      active = false;
      unsubStatus();
    };
  }, [electronBridge]);

  const handleToggle = async () => {
    if (status.state === 'starting' || status.state === 'stopping') return;
    const next = await electronBridge.webServerToggle({
      host: configuredHost,
      port: configuredPort,
      commandApiEnabled: configuredCommandApiEnabled,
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

  const handleCopyToken = async () => {
    if (!status.apiToken) return;
    await electronBridge.writeClipboardText(status.apiToken);
    notify(text.tokenCopied, 'success');
  };

  const handleCopyCurl = async () => {
    if (!status.url || !status.apiToken) return;
    const endpoint = `${normalizeReachableUrl(status.url)}/api/commands/execute`;
    const snippet = `curl -X POST "${endpoint}" -H "Authorization: Bearer ${status.apiToken}" -H "Content-Type: application/json" -d '{"command":"obox.openSettings","args":[]}'`;
    await electronBridge.writeClipboardText(snippet);
    notify(text.curlCopied, 'success');
  };

  const handleRotateToken = async () => {
    const next = await electronBridge.webServerRotateToken();
    setStatus(next);
    if (next.apiToken) {
      await electronBridge.writeClipboardText(next.apiToken);
      notify(text.tokenRotated, 'success');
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
  const commandApiActive = status.running && status.commandApiEnabled && Boolean(status.apiToken);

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
          role="dialog"
          aria-label={text.name}
          className="absolute bottom-full right-0 pb-1.5 z-50"
        >
          <div className="w-72 rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] text-[var(--wb-text)] shadow-lg px-2.5 py-2 flex flex-col gap-1.5">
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

            {status.running && (
              <div className="flex flex-col gap-1 pt-1 border-t border-[var(--wb-border)]">
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--wb-text-secondary)]">
                  <span className="text-[var(--wb-text-muted)] shrink-0">{text.cmdApiLabel}</span>
                  <span className="font-mono text-[10px] truncate">
                    {commandApiActive ? 'POST /api/commands/execute' : text.cmdApiDisabled}
                  </span>
                </div>
                {commandApiActive && (
                  <>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--wb-text-secondary)]">
                      <span className="text-[var(--wb-text-muted)] shrink-0">{text.tokenLabel}</span>
                      <span className="font-mono text-[10px] tabular-nums">
                        {maskToken(status.apiToken)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyToken()}
                        className="flex-1 px-1.5 py-1 rounded text-[10px] font-medium border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] transition-colors cursor-pointer"
                      >
                        {text.copyToken}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyCurl()}
                        className="flex-1 px-1.5 py-1 rounded text-[10px] font-medium border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] transition-colors cursor-pointer"
                      >
                        {text.copyCurl}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRotateToken()}
                        className="px-1.5 py-1 rounded text-[10px] font-medium border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] transition-colors cursor-pointer"
                      >
                        {text.rotateToken}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {status.state === 'error' && status.error && (
              <div className="text-[11px] text-red-400 break-words leading-snug pt-1 border-t border-[var(--wb-border)]">
                {status.error}
              </div>
            )}

            <div className="text-[10px] text-[var(--wb-text-muted)] pt-1 border-t border-[var(--wb-border)]">
              {actionHint}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default StatusBarWidget;
