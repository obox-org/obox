import { Download, ExternalLink, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { MarkdownView } from './MarkdownView';
import { useWorkbench } from '../core/ExtensionHost';
import type { NetDownloadProgress } from '../../../preload/index.d';

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function UpdateConfirmModal() {
  const { pendingUpdatePrompt, dismissUpdatePrompt, oboxApi, notify, t } = useWorkbench();
  const [downloading, setDownloading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<NetDownloadProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!pendingUpdatePrompt) {
      setDownloading(false);
      setInstalling(false);
      setProgress(null);
      setErrorMsg('');
      return;
    }
    let mounted = true;
    const disp = oboxApi.updater.onDownloadProgress((p) => {
      if (mounted) setProgress(p);
    });
    return () => {
      mounted = false;
      disp.dispose();
    };
  }, [oboxApi, pendingUpdatePrompt]);

  if (!pendingUpdatePrompt) return null;

  const { checkResult, providerId, asset } = pendingUpdatePrompt;
  const targetAsset = asset ?? checkResult.recommendedAsset ?? checkResult.assets?.[0];
  const busy = downloading || installing;

  const handleConfirm = async () => {
    if (busy || !targetAsset) return;
    setDownloading(true);
    setErrorMsg('');
    setProgress(null);
    try {
      const dl = await oboxApi.updater.downloadUpdate({
        providerId,
        asset: targetAsset,
        version: checkResult.latestVersion,
      });
      if (!dl.ok || !dl.filePath) {
        setErrorMsg(dl.error || 'Failed to download update package.');
        return;
      }
      setDownloading(false);
      setInstalling(true);
      const installRes = await oboxApi.updater.installDownloadedUpdate({
        filePath: dl.filePath,
        expectedSha256: targetAsset.sha256 || dl.sha256,
        quitAfterLaunch: true,
      });
      if (!installRes.ok) {
        setErrorMsg(installRes.error || 'Failed to launch installer.');
        return;
      }
      notify(
        t('settings.updates.installStarted', {
          file: dl.fileName || targetAsset.name,
        }),
        'success',
      );
      dismissUpdatePrompt();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloading(false);
      setInstalling(false);
    }
  };

  return (
    <obox-modal
      open
      title={t('settings.updates.confirmTitle', { latest: checkResult.latestVersion })}
      width={520}
      hide-footer
      onobox-cancel={() => {
        if (!busy) dismissUpdatePrompt();
      }}
    >
      <div className="flex flex-col gap-3.5">
        <p className="text-xs text-[var(--wb-text-secondary)] m-0 leading-relaxed">
          {t('settings.updates.confirmDesc', {
            current: checkResult.currentVersion,
            latest: checkResult.latestVersion,
          })}
        </p>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface-subtle)] px-3 py-2">
            <div className="text-[11px] text-[var(--wb-text-muted)]">
              {t('settings.updates.versionChange')}
            </div>
            <div className="font-mono text-xs font-semibold text-[var(--wb-text)] mt-0.5">
              v{checkResult.currentVersion} → v{checkResult.latestVersion}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface-subtle)] px-3 py-2">
            <div className="text-[11px] text-[var(--wb-text-muted)]">
              {t('settings.updates.matchedArch')}
            </div>
            <div className="font-mono text-xs font-semibold text-[var(--wb-text)] mt-0.5">
              {checkResult.platform || targetAsset?.platform || '—'} /{' '}
              {checkResult.arch || targetAsset?.arch || '—'}
            </div>
          </div>
        </div>

        {targetAsset && (
          <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface-subtle)] px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <div className="text-[11px] text-[var(--wb-text-muted)]">
                {t('settings.updates.assetLabel')}
              </div>
              <div className="font-mono text-xs text-[var(--wb-text)] truncate mt-0.5">
                {targetAsset.name}
                {targetAsset.size ? ` (${formatBytes(targetAsset.size)})` : ''}
              </div>
            </div>
            {targetAsset.sha256 && (
              <obox-tag tone="success">
                <ShieldCheck className="w-3 h-3 mr-1 inline" />
                SHA-256
              </obox-tag>
            )}
          </div>
        )}

        {checkResult.releaseNotes && checkResult.releaseNotes.trim() && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--wb-text)]">
                {t('settings.updates.releaseNotes')}
              </span>
              {checkResult.releaseUrl && /^https?:\/\//i.test(checkResult.releaseUrl) && (
                <obox-button
                  variant="text"
                  size="xs"
                  onClick={() => void oboxApi.env.openExternal(checkResult.releaseUrl!)}
                >
                  <ExternalLink className="w-3 h-3" />
                  {t('settings.updates.viewRelease')}
                </obox-button>
              )}
            </div>
            <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-bg)] p-3 max-h-48 overflow-y-auto">
              <MarkdownView
                content={checkResult.releaseNotes}
                onOpenLink={(url) => void oboxApi.env.openExternal(url)}
              />
            </div>
          </div>
        )}

        {downloading && progress && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-[var(--wb-text-secondary)]">
              <span>{t('settings.updates.downloading')}</span>
              <span>
                {formatBytes(progress.bytesReceived)}
                {progress.totalBytes > 0
                  ? ` / ${formatBytes(progress.totalBytes)} (${progress.percent}%)`
                  : ''}
              </span>
            </div>
            <obox-progress percent={progress.percent} />
          </div>
        )}

        {errorMsg && <obox-alert tone="error">{errorMsg}</obox-alert>}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--wb-border)]">
          <obox-button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => dismissUpdatePrompt()}
          >
            {t('settings.updates.confirmLaterBtn')}
          </obox-button>
          <obox-button
            variant="primary"
            size="sm"
            loading={busy}
            disabled={busy || !targetAsset}
            onClick={() => void handleConfirm()}
          >
            {!busy && <Download className="w-3.5 h-3.5" />}
            {installing
              ? t('settings.updates.installing')
              : downloading
                ? t('settings.updates.downloading')
                : t('settings.updates.confirmUpdateBtn')}
          </obox-button>
        </div>
      </div>
    </obox-modal>
  );
}
