import { CheckCircle2, Globe, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useWorkbench } from '@obox/api';

export function ProxySettingsPanel() {
  const { settings, updateSetting, electronBridge, t } = useWorkbench();

  const enabled = Boolean(settings['proxy.enabled']);
  const url = String(settings['proxy.url'] ?? '');
  const strictSSL = settings['proxy.strictSSL'] !== false;
  const bypassList = String(settings['proxy.bypassList'] ?? '');

  const [testUrl, setTestUrl] = useState('https://www.google.com/generate_204');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await electronBridge.testProxyConnection(
        { enabled, url: url.trim(), strictSSL, bypassList },
        testUrl.trim() || 'https://www.google.com/generate_204',
      );
      if (res.ok) {
        setTestResult({
          ok: true,
          message: t('settings.proxy.testOk', {
            ms: res.latencyMs,
            mode: res.proxied ? t('settings.proxy.modeProxied') : t('settings.proxy.modeDirect'),
          }),
        });
      } else {
        setTestResult({
          ok: false,
          message: t('settings.proxy.testFail', { error: res.error || res.message }),
        });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: t('settings.proxy.testFail', {
          error: err instanceof Error ? err.message : String(err),
        }),
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="py-5 first:pt-1 flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
          <h2 className="text-sm font-semibold text-[var(--wb-text)] tracking-tight">
            {t('settings.proxy.title')}
          </h2>
        </div>
        <p className="text-xs text-[var(--wb-text-secondary)] leading-relaxed">
          {t('settings.proxy.desc')}
        </p>
      </div>

      <div className="p-4 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col gap-4">
        <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[var(--wb-text)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => updateSetting('proxy.enabled', e.target.checked)}
            className="w-4 h-4 rounded accent-[var(--wb-accent)] cursor-pointer"
          />
          <span>{t('settings.proxy.enabled')}</span>
        </label>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-[var(--wb-text)]">
            {t('settings.proxy.url')}
          </label>
          <input
            type="text"
            value={url}
            onChange={(e) => updateSetting('proxy.url', e.target.value)}
            placeholder={t('settings.proxy.urlPlaceholder')}
            spellCheck={false}
            className="w-full px-3 py-2 text-xs font-mono rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none focus:border-[var(--wb-accent)]"
          />
          <span className="text-[11px] text-[var(--wb-text-muted)]">
            {t('settings.proxy.urlHint')}
          </span>
        </div>

        <div className="flex flex-col gap-1.5 pt-1 border-t border-[var(--wb-border)]">
          <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[var(--wb-text)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={strictSSL}
              onChange={(e) => updateSetting('proxy.strictSSL', e.target.checked)}
              className="w-4 h-4 rounded accent-[var(--wb-accent)] cursor-pointer"
            />
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--wb-text-secondary)] shrink-0" />
            <span>{t('settings.proxy.strictSSL')}</span>
          </label>
          <span className="text-[11px] text-[var(--wb-text-muted)] pl-6">
            {t('settings.proxy.strictSSLDesc')}
          </span>
        </div>

        <div className="flex flex-col gap-1.5 pt-1 border-t border-[var(--wb-border)]">
          <label className="text-xs font-medium text-[var(--wb-text)]">
            {t('settings.proxy.bypassList')}
          </label>
          <textarea
            rows={3}
            value={bypassList}
            onChange={(e) => updateSetting('proxy.bypassList', e.target.value)}
            placeholder={t('settings.proxy.bypassPlaceholder')}
            spellCheck={false}
            className="w-full px-3 py-2 text-xs font-mono rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none focus:border-[var(--wb-accent)] resize-y"
          />
          <span className="text-[11px] text-[var(--wb-text-muted)]">
            {t('settings.proxy.bypassDesc')}
          </span>
        </div>

        <div className="flex flex-col gap-2 pt-3 border-t border-[var(--wb-border)]">
          <label className="text-xs font-medium text-[var(--wb-text)]">
            {t('settings.proxy.testUrl')}
          </label>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="text"
              value={testUrl}
              onChange={(e) => setTestUrl(e.target.value)}
              spellCheck={false}
              className="flex-1 min-w-[220px] px-3 py-1.5 text-xs font-mono rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
            />
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTest()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md border border-[var(--wb-accent)] bg-[var(--wb-accent-soft)] hover:bg-[var(--wb-accent)] hover:text-[var(--wb-accent-fg)] text-[var(--wb-accent)] disabled:opacity-60 transition-colors cursor-pointer shrink-0"
            >
              {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{testing ? t('settings.proxy.testing') : t('settings.proxy.testBtn')}</span>
            </button>
          </div>

          {testResult && (
            <div
              className={`px-3 py-2 rounded-md border text-xs flex items-center gap-2 ${
                testResult.ok
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-red-500/40 bg-red-500/10 text-red-400'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <XCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="font-mono break-all">{testResult.message}</span>
            </div>
          )}
        </div>
      </div>

      <div className="text-[11px] font-mono text-[var(--wb-text-muted)]">
        proxy.enabled · proxy.url · proxy.strictSSL · proxy.bypassList
      </div>
    </div>
  );
}
