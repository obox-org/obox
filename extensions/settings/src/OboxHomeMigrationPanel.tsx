import { AlertTriangle, CheckCircle2, FolderInput, FolderOpen, Loader2, RotateCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useWorkbench } from '@obox/api';

interface HomeInfo {
  homeDir: string;
  userExtensionsDir: string;
  defaultHomeDir: string;
  isValidOboxDir: boolean;
  validationError?: string;
}

interface PendingConfirm {
  sourceDir: string;
  targetDir: string;
}

export function OboxHomeMigrationPanel() {
  const {
    electronBridge,
    deactivateAllExtensions,
    rescanLocalExtensions,
    restartApp,
    notify,
    t,
  } = useWorkbench();

  const [homeInfo, setHomeInfo] = useState<HomeInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [migrating, setMigrating] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'success' | 'error' | 'warn';
    text: string;
    requiresRestart?: boolean;
  } | null>(null);

  const loadHomeInfo = useCallback(async () => {
    setLoading(true);
    try {
      const info = await electronBridge.getOboxHomeDirectory();
      setHomeInfo(info);
    } catch {
      setHomeInfo(null);
    } finally {
      setLoading(false);
    }
  }, [electronBridge]);

  useEffect(() => {
    void loadHomeInfo();
  }, [loadHomeInfo]);

  const handlePickTarget = async () => {
    setStatusMsg(null);
    if (!electronBridge.isElectron) {
      setStatusMsg({ tone: 'error', text: '迁移目录需要在桌面版 obox 中执行。' });
      return;
    }
    if (homeInfo && !homeInfo.isValidOboxDir) {
      setStatusMsg({
        tone: 'error',
        text: `${t('setting.oboxHome.invalidSource')}${homeInfo.validationError || ''}`,
      });
      return;
    }
    try {
      const picked = await electronBridge.pickOboxHomeMigrationTarget();
      if (picked.canceled) return;
      if (!picked.valid || !picked.resolvedTargetDir) {
        setStatusMsg({
          tone: 'error',
          text: picked.error || '目标目录校验未通过。',
        });
        return;
      }
      setPendingConfirm({
        sourceDir: homeInfo?.homeDir || '~/obox',
        targetDir: picked.resolvedTargetDir,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleConfirmMigrate = async () => {
    if (!pendingConfirm) return;
    const targetDir = pendingConfirm.targetDir;
    setPendingConfirm(null);
    setMigrating(true);
    setStatusMsg(null);
    try {
      // Step 1: Deactivate all active renderer & native extensions first
      await deactivateAllExtensions();

      // Step 2: Execute verified main-process directory migration
      const res = await electronBridge.migrateOboxHomeDirectory(targetDir);
      if (!res.ok) {
        setStatusMsg({
          tone: 'error',
          text: res.error || '迁移目录失败。',
        });
        await rescanLocalExtensions(true);
        return;
      }

      await loadHomeInfo();
      await rescanLocalExtensions(true);

      if (res.requiresRestart) {
        setStatusMsg({
          tone: 'warn',
          text: t('setting.oboxHome.restartNeeded'),
          requiresRestart: true,
        });
        notify(t('setting.oboxHome.restartNeeded'), 'warning');
      } else {
        setStatusMsg({
          tone: 'success',
          text: t('setting.oboxHome.success'),
        });
        notify(t('setting.oboxHome.success'), 'success');
      }
    } catch (err) {
      setStatusMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setMigrating(false);
    }
  };

  return (
    <div className="py-5 first:pt-1 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[var(--wb-text)]">
            {t('setting.oboxHome.title')}
          </div>
          <p className="text-xs text-[var(--wb-text-secondary)] mt-1 leading-relaxed">
            {t('setting.oboxHome.desc')}
          </p>
        </div>
      </div>

      <div className="p-3.5 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-[var(--wb-text-muted)]">
              {t('setting.oboxHome.currentPath')}
            </div>
            <div className="text-xs font-mono text-[var(--wb-text)] mt-0.5 break-all">
              {loading ? '...' : homeInfo?.homeDir || '~/obox'}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {electronBridge.isElectron && homeInfo?.homeDir && (
              <button
                type="button"
                disabled={migrating}
                onClick={() => void electronBridge.openPath(homeInfo.homeDir)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[var(--wb-text-secondary)]" />
                {t('setting.oboxHome.openFolder')}
              </button>
            )}

            <button
              type="button"
              disabled={migrating || loading || !electronBridge.isElectron || homeInfo?.isValidOboxDir === false}
              onClick={() => void handlePickTarget()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--wb-accent)] hover:bg-[var(--wb-accent-hover)] text-[var(--wb-accent-fg)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {migrating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FolderInput className="w-3.5 h-3.5" />
              )}
              {migrating ? t('setting.oboxHome.migrating') : t('setting.oboxHome.migrateBtn')}
            </button>
          </div>
        </div>

        {homeInfo && !homeInfo.isValidOboxDir && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-md border border-red-500/35 bg-red-500/10 text-xs text-red-400">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {t('setting.oboxHome.invalidSource')}
              {homeInfo.validationError}
            </span>
          </div>
        )}

        {statusMsg && (
          <div
            className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-xs ${
              statusMsg.tone === 'error'
                ? 'border-red-500/35 bg-red-500/10 text-red-400'
                : statusMsg.tone === 'warn'
                  ? 'border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] text-[var(--wb-text)]'
                  : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {statusMsg.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : statusMsg.tone === 'warn' ? (
                <span className="w-7 h-7 rounded-md bg-[var(--wb-accent-soft)] text-[var(--wb-accent)] flex items-center justify-center shrink-0">
                  <RotateCw className="w-3.5 h-3.5" />
                </span>
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span className="leading-relaxed">{statusMsg.text}</span>
            </div>
            {statusMsg.requiresRestart && (
              <button
                type="button"
                onClick={() => void restartApp()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--wb-accent)] hover:bg-[var(--wb-accent-hover)] text-[var(--wb-accent-fg)] font-medium text-xs transition-colors shrink-0 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                {t('setting.hardwareAcceleration.restartBtn')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Confirmation dialog before deactivating extensions and moving ~/obox */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          onClick={() => setPendingConfirm(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] shadow-2xl p-5 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[var(--wb-text)]">
                  {t('setting.oboxHome.confirmTitle')}
                </h3>
                <p className="text-xs text-[var(--wb-text-secondary)] mt-1 leading-relaxed">
                  {t('setting.oboxHome.confirmDesc')}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-bg)] p-3 flex flex-col gap-2 text-xs">
              <div>
                <div className="text-[11px] text-[var(--wb-text-muted)]">
                  {t('setting.oboxHome.sourceLabel')}
                </div>
                <div className="font-mono text-[var(--wb-text)] break-all mt-0.5">
                  {pendingConfirm.sourceDir}
                </div>
              </div>
              <div className="border-t border-[var(--wb-border)] pt-2">
                <div className="text-[11px] text-[var(--wb-text-muted)]">
                  {t('setting.oboxHome.targetLabel')}
                </div>
                <div className="font-mono text-[var(--wb-accent)] break-all mt-0.5">
                  {pendingConfirm.targetDir}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="px-3 py-1.5 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] cursor-pointer"
              >
                {t('setting.oboxHome.cancelBtn')}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmMigrate()}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-md bg-[var(--wb-accent)] hover:bg-[var(--wb-accent-hover)] text-[var(--wb-accent-fg)] cursor-pointer"
              >
                {t('setting.oboxHome.confirmBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
