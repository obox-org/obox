import { Download, Package, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useWorkbench, type PyPackageEntry } from '@obox/api';

export function PythonPackagesPanel() {
  const { settings, electronBridge, notify, t } = useWorkbench();

  const [loading, setLoading] = useState(false);
  const [pythonVersion, setPythonVersion] = useState<string>('');
  const [pipVersion, setPipVersion] = useState<string>('');
  const [packages, setPackages] = useState<PyPackageEntry[]>([]);
  const [loadError, setLoadError] = useState<string>('');

  const [installSpec, setInstallSpec] = useState('');
  const [installing, setInstalling] = useState(false);
  const [uninstallingPkg, setUninstallingPkg] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [lastLog, setLastLog] = useState<{
    ok: boolean;
    title: string;
    output: string;
  } | null>(null);

  const proxyEnabled = Boolean(settings['proxy.enabled']);
  const proxyUrl = String(settings['proxy.url'] ?? '').trim();

  const loadPackages = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await electronBridge.pyListPackages();
      if (res.ok) {
        setPythonVersion(res.pythonVersion ?? '');
        setPipVersion(res.pipVersion ?? '');
        setPackages(Array.isArray(res.packages) ? res.packages : []);
      } else {
        setPackages([]);
        setLoadError(res.error || t('settings.python.unavailable'));
      }
    } catch (err) {
      setPackages([]);
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [electronBridge, t]);

  useEffect(() => {
    void loadPackages();
  }, [loadPackages]);

  const handleInstall = async () => {
    const spec = installSpec.trim();
    if (!spec || installing) return;
    setInstalling(true);
    setLastLog(null);
    try {
      const res = await electronBridge.pyInstallPackage(spec);
      const output = [res.stdout, res.stderr].filter(Boolean).join('\n').trim();
      if (res.ok) {
        setInstallSpec('');
        setLastLog({
          ok: true,
          title: t('settings.python.installedOk', { pkg: spec }),
          output,
        });
        notify(t('settings.python.installedOk', { pkg: spec }), 'success');
        await loadPackages();
      } else {
        const errText = res.error || res.stderr || 'pip install failed';
        setLastLog({
          ok: false,
          title: t('settings.python.installedFail', { pkg: spec, error: errText }),
          output,
        });
        notify(t('settings.python.installedFail', { pkg: spec, error: errText }), 'error');
      }
    } catch (err) {
      const errText = err instanceof Error ? err.message : String(err);
      setLastLog({
        ok: false,
        title: t('settings.python.installedFail', { pkg: spec, error: errText }),
        output: errText,
      });
    } finally {
      setInstalling(false);
    }
  };

  const handleUninstall = async (pkgName: string) => {
    if (uninstallingPkg || pkgName.toLowerCase() === 'pip') return;
    setUninstallingPkg(pkgName);
    setLastLog(null);
    try {
      const res = await electronBridge.pyUninstallPackage(pkgName);
      const output = [res.stdout, res.stderr].filter(Boolean).join('\n').trim();
      if (res.ok) {
        setLastLog({
          ok: true,
          title: t('settings.python.uninstalledOk', { pkg: pkgName }),
          output,
        });
        notify(t('settings.python.uninstalledOk', { pkg: pkgName }), 'success');
        await loadPackages();
      } else {
        const errText = res.error || res.stderr || 'pip uninstall failed';
        setLastLog({
          ok: false,
          title: t('settings.python.uninstalledFail', { pkg: pkgName, error: errText }),
          output,
        });
        notify(t('settings.python.uninstalledFail', { pkg: pkgName, error: errText }), 'error');
      }
    } catch (err) {
      const errText = err instanceof Error ? err.message : String(err);
      setLastLog({
        ok: false,
        title: t('settings.python.uninstalledFail', { pkg: pkgName, error: errText }),
        output: errText,
      });
    } finally {
      setUninstallingPkg(null);
    }
  };

  const filteredPackages = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return packages;
    return packages.filter(
      (p) => p.name.toLowerCase().includes(q) || p.version.toLowerCase().includes(q),
    );
  }, [filter, packages]);

  return (
    <div className="py-5 first:pt-1 flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
            <h2 className="text-sm font-semibold text-[var(--wb-text)] tracking-tight">
              {t('settings.python.title')}
            </h2>
          </div>
          <p className="text-xs text-[var(--wb-text-secondary)] leading-relaxed">
            {t('settings.python.desc')}
          </p>
        </div>

        <obox-button
          variant="secondary"
          size="sm"
          loading={loading}
          disabled={loading}
          onClick={() => void loadPackages()}
        >
          {!loading && <RefreshCw className="w-3.5 h-3.5" />}
          <span>{t('settings.python.refresh')}</span>
        </obox-button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <obox-statistic
          title={t('settings.python.runtimeLabel')}
          value={pythonVersion ? `Python ${pythonVersion}` : '—'}
        />
        <obox-statistic
          title={t('settings.python.pipLabel')}
          value={pipVersion ? `v${pipVersion}` : '—'}
        />
        <obox-statistic
          title={t('settings.python.pkgCountLabel')}
          value={packages.length}
          tone="accent"
        />
      </div>

      <obox-card padding="md">
        <div className="flex flex-col gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleInstall();
            }}
            className="flex items-center gap-2 flex-wrap"
          >
            <div className="flex-1 min-w-[220px]">
              <obox-input
                mono
                value={installSpec}
                placeholder={t('settings.python.installPlaceholder')}
                onobox-input={(e) => setInstallSpec(String(e.detail?.value ?? ''))}
              />
            </div>
            <obox-button
              type="submit"
              variant="primary"
              size="sm"
              loading={installing}
              disabled={installing || !installSpec.trim()}
            >
              {!installing && <Download className="w-3.5 h-3.5" />}
              <span>
                {installing ? t('settings.python.installing') : t('settings.python.installBtn')}
              </span>
            </obox-button>
          </form>

          {proxyEnabled && proxyUrl && (
            <div className="text-[11px] font-mono text-[var(--wb-text-muted)]">
              {t('settings.python.proxyAutoHint', { url: proxyUrl })}
            </div>
          )}

          {lastLog && (
            <obox-alert tone={lastLog.ok ? 'success' : 'error'} title={lastLog.title}>
              {lastLog.output && (
                <pre className="text-[11px] font-mono whitespace-pre-wrap break-all max-h-36 overflow-auto opacity-90 select-text m-0 mt-1">
                  {lastLog.output}
                </pre>
              )}
            </obox-alert>
          )}

          {loadError && <obox-alert tone="warning">{loadError}</obox-alert>}

          <div className="pt-1">
            <obox-input
              allow-clear
              size="sm"
              value={filter}
              placeholder={t('settings.python.filterPlaceholder')}
              onobox-input={(e) => setFilter(String(e.detail?.value ?? ''))}
              onobox-clear={() => setFilter('')}
            >
              <Search slot="prefix" className="w-3.5 h-3.5" />
            </obox-input>
          </div>

          <div className="rounded-md border border-[var(--wb-border)] bg-[var(--wb-bg)] overflow-hidden">
            <div className="grid grid-cols-[1fr_130px_104px] gap-2 px-3 py-2 border-b border-[var(--wb-border)] text-[11px] font-medium text-[var(--wb-text-muted)]">
              <span>{t('settings.python.colName')}</span>
              <span>{t('settings.python.colVersion')}</span>
              <span className="text-right">{t('settings.python.colAction')}</span>
            </div>

            {loading && packages.length === 0 ? (
              <div className="py-8 flex items-center justify-center">
                <obox-spin size="sm" tip="Loading..." />
              </div>
            ) : filteredPackages.length === 0 ? (
              <div className="py-6">
                <obox-empty title={t('settings.python.empty')} />
              </div>
            ) : (
              <div className="max-h-80 overflow-auto divide-y divide-[var(--wb-border)]">
                {filteredPackages.map((pkg) => {
                  const isProtected = pkg.name.toLowerCase() === 'pip';
                  const isRemoving = uninstallingPkg === pkg.name;
                  return (
                    <div
                      key={pkg.name}
                      className="grid grid-cols-[1fr_130px_104px] gap-2 items-center px-3 py-2 text-xs hover:bg-[var(--wb-surface-hover)]/50 transition-colors"
                    >
                      <span className="font-mono text-[var(--wb-text)] truncate">{pkg.name}</span>
                      <span className="font-mono text-[11px] text-[var(--wb-text-secondary)] tabular-nums truncate">
                        {pkg.version}
                      </span>
                      <div className="flex justify-end">
                        <obox-button
                          size="xs"
                          variant="danger"
                          loading={isRemoving}
                          disabled={isProtected || Boolean(uninstallingPkg)}
                          onClick={() => void handleUninstall(pkg.name)}
                        >
                          {!isRemoving && <Trash2 className="w-3 h-3" />}
                          <span>
                            {isRemoving
                              ? t('settings.python.uninstalling')
                              : t('settings.python.uninstall')}
                          </span>
                        </obox-button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </obox-card>
    </div>
  );
}
