import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  MarkdownView,
  useWorkbench,
  type AppUpdateAsset,
  type AppUpdateCheckResult,
  type AppUpdateDownloadResult,
  type AppUpdateRuntimeInfo,
  type NetDownloadProgress,
} from '@obox/api';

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

export function UpdateSettingsPanel() {
  const {
    settings,
    updateSetting,
    registeredUpdateProviders,
    extensionSettingSchemas,
    openUpdatePrompt,
    oboxApi,
    setActiveView,
    notify,
    t,
    rt,
  } = useWorkbench();

  const [appInfo, setAppInfo] = useState<AppUpdateRuntimeInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<AppUpdateCheckResult | null>(null);
  const [selectedAssetName, setSelectedAssetName] = useState<string>('');
  const [downloading, setDownloading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<NetDownloadProgress | null>(null);
  const [downloadedResult, setDownloadedResult] = useState<AppUpdateDownloadResult | null>(null);
  const [actionError, setActionError] = useState<string>('');

  const configuredProviderId = String(settings['updater.providerId'] ?? '').trim();

  // Auto-bind if user has a single registered update provider and hasn't picked one yet
  const effectiveProviderId = useMemo(() => {
    if (
      configuredProviderId &&
      registeredUpdateProviders.some(
        (p) => p.id === configuredProviderId || p.extensionId === configuredProviderId,
      )
    ) {
      return configuredProviderId;
    }
    if (!configuredProviderId && registeredUpdateProviders.length === 1) {
      return registeredUpdateProviders[0].id;
    }
    return '';
  }, [configuredProviderId, registeredUpdateProviders]);

  const activeProvider = useMemo(
    () =>
      registeredUpdateProviders.find(
        (p) => p.id === effectiveProviderId || p.extensionId === effectiveProviderId,
      ),
    [effectiveProviderId, registeredUpdateProviders],
  );

  const providerSettingSchemas = useMemo(() => {
    if (!activeProvider?.extensionId) return [];
    return extensionSettingSchemas.filter((s) => s.extensionId === activeProvider.extensionId);
  }, [activeProvider?.extensionId, extensionSettingSchemas]);

  useEffect(() => {
    let mounted = true;
    void oboxApi.updater
      .getAppInfo()
      .then((info) => {
        if (mounted) setAppInfo(info);
      })
      .catch(() => {});
    const disp = oboxApi.updater.onDownloadProgress((progress) => {
      if (mounted) setDownloadProgress(progress);
    });
    return () => {
      mounted = false;
      disp.dispose();
    };
  }, [oboxApi]);

  const availableAssets: AppUpdateAsset[] = useMemo(() => {
    if (!checkResult) return [];
    if (Array.isArray(checkResult.assets) && checkResult.assets.length > 0) {
      return checkResult.assets;
    }
    return checkResult.recommendedAsset ? [checkResult.recommendedAsset] : [];
  }, [checkResult]);

  const selectedAsset: AppUpdateAsset | undefined = useMemo(() => {
    if (selectedAssetName) {
      const found = availableAssets.find((a) => a.name === selectedAssetName);
      if (found) return found;
    }
    return checkResult?.recommendedAsset ?? availableAssets[0];
  }, [availableAssets, checkResult?.recommendedAsset, selectedAssetName]);

  const handleCheckUpdates = async () => {
    if (checking) return;
    if (!effectiveProviderId) {
      setActionError(t('settings.updates.noProvidersDesc'));
      return;
    }
    setChecking(true);
    setActionError('');
    setDownloadedResult(null);
    setDownloadProgress(null);
    try {
      const res = await oboxApi.updater.checkForUpdates(effectiveProviderId);
      setCheckResult(res);
      setSelectedAssetName(res.recommendedAsset?.name ?? res.assets?.[0]?.name ?? '');
      if (!res.ok) {
        setActionError(res.error || 'Check for updates failed');
      } else if (res.hasUpdate && res.recommendedAsset) {
        openUpdatePrompt(res, effectiveProviderId, res.recommendedAsset);
      } else if (res.noCompatibleAsset) {
        notify(
          t('settings.updates.noMatchingArch', {
            latest: res.latestVersion,
            platform: res.platform || appInfo?.platform || '',
            arch: res.arch || appInfo?.arch || '',
          }),
          'warning',
        );
      } else {
        notify(t('settings.updates.upToDate', { version: res.currentVersion }), 'success');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };

  const handleDownloadAndMaybeInstall = async (autoInstall: boolean) => {
    if (downloading || installing || !effectiveProviderId || !selectedAsset) return;
    setDownloading(true);
    setActionError('');
    setDownloadProgress(null);
    try {
      const dl = await oboxApi.updater.downloadUpdate({
        providerId: effectiveProviderId,
        asset: selectedAsset,
        version: checkResult?.latestVersion,
      });
      if (!dl.ok || !dl.filePath) {
        setActionError(dl.error || 'Failed to download update artifact');
        return;
      }
      setDownloadedResult(dl);

      if (autoInstall) {
        setDownloading(false);
        setInstalling(true);
        const installRes = await oboxApi.updater.installDownloadedUpdate({
          filePath: dl.filePath,
          expectedSha256: selectedAsset.sha256 || dl.sha256,
          quitAfterLaunch: true,
        });
        if (!installRes.ok) {
          setActionError(installRes.error || 'Failed to launch installer');
        } else {
          notify(
            t('settings.updates.installStarted', {
              file: dl.fileName || selectedAsset.name,
            }),
            'success',
          );
        }
      } else {
        notify(
          `${dl.fileName || selectedAsset.name} (${formatBytes(dl.size)})`,
          'success',
        );
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloading(false);
      setInstalling(false);
    }
  };

  const handleInstallDownloaded = async () => {
    if (!downloadedResult?.filePath || installing) return;
    setInstalling(true);
    setActionError('');
    try {
      const installRes = await oboxApi.updater.installDownloadedUpdate({
        filePath: downloadedResult.filePath,
        expectedSha256: selectedAsset?.sha256 || downloadedResult.sha256,
        quitAfterLaunch: true,
      });
      if (!installRes.ok) {
        setActionError(installRes.error || 'Failed to launch installer');
      } else {
        notify(
          t('settings.updates.installStarted', {
            file: downloadedResult.fileName || selectedAsset?.name || 'installer',
          }),
          'success',
        );
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstalling(false);
    }
  };

  const providerOptions = useMemo(() => {
    const base = [{ value: '', label: t('settings.updates.providerNone') }];
    for (const p of registeredUpdateProviders) {
      base.push({
        value: p.id,
        label: p.extensionId ? `${rt(p.name)} (${p.extensionId})` : rt(p.name),
      });
    }
    return base;
  }, [registeredUpdateProviders, rt, t]);

  return (
    <div className="py-5 first:pt-1 flex flex-col gap-5">
      <div>
        <h2 className="text-sm font-semibold text-[var(--wb-text)] m-0">
          {t('settings.updates.title')}
        </h2>
        <p className="text-xs text-[var(--wb-text-secondary)] mt-1 leading-relaxed m-0">
          {t('settings.updates.desc')}
        </p>
      </div>

      {/* Runtime Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <obox-card padding="sm">
          <div className="text-[11px] text-[var(--wb-text-muted)]">
            {t('settings.updates.currentVersion')}
          </div>
          <div className="font-mono text-sm font-semibold text-[var(--wb-text)] mt-1">
            v{appInfo?.appVersion ?? '1.0.0'}
          </div>
        </obox-card>
        <obox-card padding="sm">
          <div className="text-[11px] text-[var(--wb-text-muted)]">
            {t('settings.updates.platformArch')}
          </div>
          <div className="font-mono text-sm font-semibold text-[var(--wb-text)] mt-1">
            {appInfo ? `${appInfo.platform} · ${appInfo.arch}` : '—'}
          </div>
        </obox-card>
        <obox-card padding="sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--wb-text-muted)]">
              {t('settings.updates.stagingDir')}
            </span>
            {appInfo?.updatesDir && (
              <obox-button
                variant="text"
                size="xs"
                onClick={() => void oboxApi.env.openPath(appInfo.updatesDir)}
                title={t('settings.updates.openStaging')}
              >
                <FolderOpen className="w-3.5 h-3.5" />
              </obox-button>
            )}
          </div>
          <div
            className="font-mono text-[11px] text-[var(--wb-text-secondary)] mt-1.5 truncate"
            title={appInfo?.updatesDir || ''}
          >
            {appInfo?.updatesDir || '~/.obox/updates'}
          </div>
        </obox-card>
      </div>

      {/* Provider Selection */}
      <obox-card padding="md">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="text-xs font-semibold text-[var(--wb-text)]">
              {t('settings.updates.providerLabel')}
            </div>
            <p className="text-xs text-[var(--wb-text-secondary)] m-0">
              {t('settings.updates.providerDesc')}
            </p>
            <div className="flex items-center gap-2.5 flex-wrap pt-1">
              <div className="w-full sm:w-80">
                <obox-select
                  size="sm"
                  value={effectiveProviderId}
                  options={providerOptions}
                  onobox-change={(e) => {
                    const next = String(e.detail?.value ?? '');
                    updateSetting('updater.providerId', next);
                    setCheckResult(null);
                    setDownloadedResult(null);
                    setActionError('');
                  }}
                />
              </div>

              <obox-button
                variant="primary"
                size="sm"
                loading={checking}
                disabled={checking || downloading || installing || !effectiveProviderId}
                onClick={() => void handleCheckUpdates()}
              >
                {!checking && <RefreshCw className="w-3.5 h-3.5" />}
                {checking ? t('settings.updates.checking') : t('settings.updates.checkBtn')}
              </obox-button>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--wb-border)] flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--wb-text)]">
                {t('settings.updates.autoCheckTitle')}
              </div>
              <div className="text-[11px] text-[var(--wb-text-muted)] mt-0.5">
                {t('settings.updates.autoCheckDesc')}
              </div>
            </div>
            <obox-switch
              checked={Boolean(settings['updater.autoCheck'])}
              onobox-change={(e) => updateSetting('updater.autoCheck', Boolean(e.detail?.checked))}
            />
          </div>

          {providerSettingSchemas.length > 0 && (
            <div className="pt-3 border-t border-[var(--wb-border)] flex flex-col gap-3">
              {providerSettingSchemas.map((schema) => {
                const rawVal = settings[schema.key];
                const currentVal = rawVal !== undefined ? rawVal : schema.defaultValue;
                if (schema.type === 'boolean') {
                  return (
                    <div key={schema.key} className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--wb-text)]">
                          {rt(schema.title)}
                        </div>
                        {schema.description && (
                          <div className="text-[11px] text-[var(--wb-text-muted)] mt-0.5">
                            {rt(schema.description)}
                          </div>
                        )}
                      </div>
                      <obox-switch
                        checked={Boolean(currentVal)}
                        onobox-change={(e) =>
                          updateSetting(schema.key, Boolean(e.detail?.checked))
                        }
                      />
                    </div>
                  );
                }
                if (schema.type === 'select' && schema.options) {
                  return (
                    <div key={schema.key} className="flex flex-col gap-1">
                      <div className="text-xs font-medium text-[var(--wb-text)]">
                        {rt(schema.title)}
                      </div>
                      {schema.description && (
                        <div className="text-[11px] text-[var(--wb-text-muted)]">
                          {rt(schema.description)}
                        </div>
                      )}
                      <div className="w-full sm:w-80">
                        <obox-select
                          size="sm"
                          value={String(currentVal ?? '')}
                          options={schema.options.map((opt) => ({
                            value: opt.value,
                            label: rt(opt.label),
                          }))}
                          onobox-change={(e) =>
                            updateSetting(schema.key, String(e.detail?.value ?? ''))
                          }
                        />
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={schema.key} className="flex flex-col gap-1">
                    <div className="text-xs font-medium text-[var(--wb-text)]">
                      {rt(schema.title)}
                    </div>
                    {schema.description && (
                      <div className="text-[11px] text-[var(--wb-text-muted)]">
                        {rt(schema.description)}
                      </div>
                    )}
                    <div className="w-full sm:w-96">
                      <obox-input
                        size="sm"
                        value={String(currentVal ?? '')}
                        placeholder={schema.placeholder ? rt(schema.placeholder) : undefined}
                        onobox-input={(e) =>
                          updateSetting(schema.key, String(e.detail?.value ?? ''))
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </obox-card>

      {registeredUpdateProviders.length === 0 && (
        <obox-card padding="lg">
          <obox-empty
            title={t('settings.updates.noProvidersTitle')}
            description={t('settings.updates.noProvidersDesc')}
          >
            <obox-button
              variant="secondary"
              size="sm"
              onClick={() => setActiveView('extensions')}
            >
              {t('apps.goExtensions')}
            </obox-button>
          </obox-empty>
        </obox-card>
      )}

      {actionError && <obox-alert tone="error">{actionError}</obox-alert>}

      {/* Check Result */}
      {checkResult && checkResult.ok && (
        <obox-card padding="md">
          <div className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5 flex-wrap">
                {checkResult.hasUpdate ? (
                  <obox-tag tone="accent">
                    {t('settings.updates.newVersion', {
                      latest: checkResult.latestVersion,
                      current: checkResult.currentVersion,
                    })}
                  </obox-tag>
                ) : (
                  <obox-tag tone="success">
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1 inline" />
                    {t('settings.updates.upToDate', { version: checkResult.currentVersion })}
                  </obox-tag>
                )}
                {checkResult.releaseName && (
                  <span className="text-xs font-semibold text-[var(--wb-text)]">
                    {checkResult.releaseName}
                  </span>
                )}
              </div>

              {checkResult.releaseUrl && /^https?:\/\//i.test(checkResult.releaseUrl) && (
                <obox-button
                  variant="text"
                  size="xs"
                  onClick={() => void oboxApi.env.openExternal(checkResult.releaseUrl!)}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {t('settings.updates.viewRelease')}
                </obox-button>
              )}
            </div>

            {checkResult.noCompatibleAsset && (
              <obox-alert tone="warning">
                {t('settings.updates.noMatchingArch', {
                  latest: checkResult.latestVersion,
                  platform: checkResult.platform || appInfo?.platform || '',
                  arch: checkResult.arch || appInfo?.arch || '',
                })}
              </obox-alert>
            )}

            {checkResult.hasUpdate && availableAssets.length > 0 && (
              <div className="flex flex-col gap-2 pt-2 border-t border-[var(--wb-border)]">
                <div className="text-xs font-medium text-[var(--wb-text)]">
                  {t('settings.updates.assetLabel')}
                </div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <div className="w-full sm:w-96">
                    <obox-select
                      size="sm"
                      value={selectedAsset?.name ?? ''}
                      options={availableAssets.map((a) => ({
                        value: a.name,
                        label: `${a.name}${a.size ? ` (${formatBytes(a.size)})` : ''}`,
                      }))}
                      onobox-change={(e) => {
                        setSelectedAssetName(String(e.detail?.value ?? ''));
                        setDownloadedResult(null);
                      }}
                    />
                  </div>
                  {selectedAsset?.sha256 && (
                    <obox-tag tone="success">
                      <ShieldCheck className="w-3 h-3 mr-1 inline" />
                      SHA-256
                    </obox-tag>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap pt-1">
                  <obox-button
                    variant="primary"
                    size="sm"
                    loading={downloading || installing}
                    disabled={downloading || installing || !selectedAsset}
                    onClick={() => {
                      if (checkResult && selectedAsset) {
                        openUpdatePrompt(checkResult, effectiveProviderId, selectedAsset);
                      }
                    }}
                  >
                    {!(downloading || installing) && <Download className="w-3.5 h-3.5" />}
                    {installing
                      ? t('settings.updates.installing')
                      : downloading
                        ? t('settings.updates.downloading')
                        : t('settings.updates.downloadInstallBtn')}
                  </obox-button>

                  <obox-button
                    variant="secondary"
                    size="sm"
                    disabled={downloading || installing || !selectedAsset}
                    onClick={() => void handleDownloadAndMaybeInstall(false)}
                  >
                    {t('settings.updates.downloadOnlyBtn')}
                  </obox-button>

                  {downloadedResult?.ok && downloadedResult.filePath && (
                    <obox-button
                      variant="secondary"
                      size="sm"
                      disabled={installing}
                      onClick={() => void handleInstallDownloaded()}
                    >
                      {t('settings.updates.downloadInstallBtn')} ({downloadedResult.fileName})
                    </obox-button>
                  )}
                </div>
              </div>
            )}

            {downloading && downloadProgress && (
              <div className="flex flex-col gap-1.5 pt-2">
                <div className="flex items-center justify-between text-[11px] font-mono text-[var(--wb-text-secondary)]">
                  <span>{t('settings.updates.downloading')}</span>
                  <span>
                    {formatBytes(downloadProgress.bytesReceived)}
                    {downloadProgress.totalBytes > 0
                      ? ` / ${formatBytes(downloadProgress.totalBytes)} (${downloadProgress.percent}%)`
                      : ''}
                  </span>
                </div>
                <obox-progress percent={downloadProgress.percent} />
              </div>
            )}

            {downloadedResult?.ok && downloadedResult.verified && (
              <obox-alert tone="success">
                <span>
                  {t('settings.updates.shaVerified')} · {downloadedResult.fileName} (
                  {formatBytes(downloadedResult.size)})
                </span>
              </obox-alert>
            )}

            {checkResult.releaseNotes && checkResult.releaseNotes.trim() && (
              <div className="pt-3 border-t border-[var(--wb-border)] flex flex-col gap-2">
                <div className="text-xs font-semibold text-[var(--wb-text)]">
                  {t('settings.updates.releaseNotes')}
                </div>
                <div className="p-3.5 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-bg)] max-h-80 overflow-auto">
                  <MarkdownView
                    content={checkResult.releaseNotes}
                    onOpenLink={(url) => void oboxApi.env.openExternal(url)}
                  />
                </div>
              </div>
            )}
          </div>
        </obox-card>
      )}
    </div>
  );
}
