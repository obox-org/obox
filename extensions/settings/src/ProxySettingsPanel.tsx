import { Globe } from 'lucide-react';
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
      const trimmedUrl = url.trim();
      const res = await electronBridge.testProxyConnection(
        { enabled: trimmedUrl ? true : enabled, url: trimmedUrl, strictSSL, bypassList },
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

      <obox-card padding="md">
        <div className="flex flex-col gap-4">
          <obox-switch
            checked={enabled}
            label={t('settings.proxy.enabled')}
            onobox-change={(e) => updateSetting('proxy.enabled', Boolean(e.detail?.checked))}
          />

          <obox-input
            mono
            label={t('settings.proxy.url')}
            value={url}
            placeholder={t('settings.proxy.urlPlaceholder')}
            hint={t('settings.proxy.urlHint')}
            onobox-input={(e) => updateSetting('proxy.url', String(e.detail?.value ?? ''))}
          />

          <obox-divider />

          <obox-switch
            checked={strictSSL}
            label={t('settings.proxy.strictSSL')}
            description={t('settings.proxy.strictSSLDesc')}
            onobox-change={(e) => updateSetting('proxy.strictSSL', Boolean(e.detail?.checked))}
          />

          <obox-divider />

          <obox-textarea
            mono
            rows={3}
            label={t('settings.proxy.bypassList')}
            value={bypassList}
            placeholder={t('settings.proxy.bypassPlaceholder')}
            hint={t('settings.proxy.bypassDesc')}
            onobox-input={(e) => updateSetting('proxy.bypassList', String(e.detail?.value ?? ''))}
          />

          <obox-divider />

          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-[var(--wb-text)]">
              {t('settings.proxy.testUrl')}
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex-1 min-w-[220px]">
                <obox-input
                  mono
                  value={testUrl}
                  onobox-input={(e) => setTestUrl(String(e.detail?.value ?? ''))}
                />
              </div>
              <obox-button
                variant="primary"
                size="sm"
                loading={testing}
                disabled={testing}
                onClick={() => void handleTest()}
              >
                {testing ? t('settings.proxy.testing') : t('settings.proxy.testBtn')}
              </obox-button>
            </div>

            {testResult && (
              <obox-alert tone={testResult.ok ? 'success' : 'error'}>
                <span className="font-mono break-all">{testResult.message}</span>
              </obox-alert>
            )}
          </div>
        </div>
      </obox-card>
    </div>
  );
}
