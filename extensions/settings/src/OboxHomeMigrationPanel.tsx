import { FolderInput, FolderOpen, RotateCw } from 'lucide-react';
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

      <obox-card padding="sm">
        <div className="flex flex-col gap-3">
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
                <obox-button
                  variant="secondary"
                  size="sm"
                  disabled={migrating}
                  onClick={() => void electronBridge.openPath(homeInfo.homeDir)}
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[var(--wb-text-secondary)]" />
                  {t('setting.oboxHome.openFolder')}
                </obox-button>
              )}

              <obox-button
                variant="primary"
                size="sm"
                loading={migrating}
                disabled={
                  migrating ||
                  loading ||
                  !electronBridge.isElectron ||
                  homeInfo?.isValidOboxDir === false
                }
                onClick={() => void handlePickTarget()}
              >
                {!migrating && <FolderInput className="w-3.5 h-3.5" />}
                {migrating ? t('setting.oboxHome.migrating') : t('setting.oboxHome.migrateBtn')}
              </obox-button>
            </div>
          </div>

          {homeInfo && !homeInfo.isValidOboxDir && (
            <obox-alert tone="error">
              {t('setting.oboxHome.invalidSource')}
              {homeInfo.validationError}
            </obox-alert>
          )}

          {statusMsg && (
            <obox-alert
              tone={
                statusMsg.tone === 'error'
                  ? 'error'
                  : statusMsg.tone === 'warn'
                    ? 'warning'
                    : 'success'
              }
            >
              <span className="leading-relaxed">{statusMsg.text}</span>
              {statusMsg.requiresRestart && (
                <obox-button
                  slot="actions"
                  variant="primary"
                  size="sm"
                  onClick={() => void restartApp()}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  {t('setting.hardwareAcceleration.restartBtn')}
                </obox-button>
              )}
            </obox-alert>
          )}
        </div>
      </obox-card>

      <obox-modal
        open={Boolean(pendingConfirm)}
        title={t('setting.oboxHome.confirmTitle')}
        width={460}
        ok-text={t('setting.oboxHome.confirmBtn')}
        cancel-text={t('setting.oboxHome.cancelBtn')}
        onobox-cancel={() => setPendingConfirm(null)}
        onobox-ok={() => void handleConfirmMigrate()}
      >
        {pendingConfirm && (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-[var(--wb-text-secondary)] leading-relaxed m-0">
              {t('setting.oboxHome.confirmDesc')}
            </p>
            <obox-descriptions columns={1} bordered size="sm">
              <obox-descriptions-item label={t('setting.oboxHome.sourceLabel')} mono>
                {pendingConfirm.sourceDir}
              </obox-descriptions-item>
              <obox-descriptions-item label={t('setting.oboxHome.targetLabel')} mono>
                {pendingConfirm.targetDir}
              </obox-descriptions-item>
            </obox-descriptions>
          </div>
        )}
      </obox-modal>
    </div>
  );
}
