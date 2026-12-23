import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { useWorkbench, type AiModelInfo, type AiProvider } from '@obox/api';

const DEFAULT_BASE_URLS: Record<AiProvider, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
};

const DEFAULT_MODELS: Record<AiProvider, string> = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-sonnet-4-20250514',
};

export function AiSettingsPanel() {
  const { settings, updateSetting, electronBridge, t } = useWorkbench();

  const provider: AiProvider = settings['ai.provider'] === 'anthropic' ? 'anthropic' : 'openai';
  const baseUrl = String(settings['ai.baseUrl'] ?? DEFAULT_BASE_URLS[provider]);
  const apiKey = String(settings['ai.apiKey'] ?? '');
  const model = String(settings['ai.model'] ?? DEFAULT_MODELS[provider]);
  const contextLength = Number(settings['ai.contextLength'] ?? 128000);
  const maxTokens = Number(settings['ai.maxTokens'] ?? 4096);
  const temperature = Number(settings['ai.temperature'] ?? 0.7);
  const systemPrompt = String(settings['ai.systemPrompt'] ?? '');

  const [showApiKey, setShowApiKey] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<AiModelInfo[]>([]);
  const [modelNotice, setModelNotice] = useState<{
    tone: 'info' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const [testingChat, setTestingChat] = useState(false);
  const [chatTestResult, setChatTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const handleProviderChange = (nextProvider: AiProvider) => {
    const prevProvider = provider;
    updateSetting('ai.provider', nextProvider);
    setFetchedModels([]);
    setModelNotice(null);
    setChatTestResult(null);

    const trimmedUrl = baseUrl.trim();
    if (!trimmedUrl || trimmedUrl === DEFAULT_BASE_URLS[prevProvider]) {
      updateSetting('ai.baseUrl', DEFAULT_BASE_URLS[nextProvider]);
    }
    const trimmedModel = model.trim();
    if (!trimmedModel || trimmedModel === DEFAULT_MODELS[prevProvider]) {
      updateSetting('ai.model', DEFAULT_MODELS[nextProvider]);
    }
  };

  const currentOverride = {
    provider,
    baseUrl: baseUrl.trim(),
    apiKey: apiKey.trim(),
    model: model.trim(),
    contextLength,
    maxTokens,
    temperature,
    systemPrompt,
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setModelNotice(null);
    try {
      const res = await electronBridge.aiListModels(currentOverride);
      if (res.ok) {
        setFetchedModels(res.models);
        setModelNotice({
          tone: 'info',
          text: t('settings.ai.fetchedModelsCount', { count: res.models.length }),
        });
      } else if (res.unsupported) {
        setFetchedModels([]);
        setModelNotice({
          tone: 'warning',
          text: t('settings.ai.modelsUnsupported'),
        });
      } else {
        setFetchedModels([]);
        setModelNotice({
          tone: 'error',
          text: t('settings.ai.modelsFetchFailed', { error: res.error || 'Unknown error' }),
        });
      }
    } catch (err) {
      setFetchedModels([]);
      setModelNotice({
        tone: 'error',
        text: t('settings.ai.modelsFetchFailed', {
          error: err instanceof Error ? err.message : String(err),
        }),
      });
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTestChat = async () => {
    setTestingChat(true);
    setChatTestResult(null);
    try {
      const res = await electronBridge.aiChat(
        {
          prompt: 'Reply with "OK" in one short sentence.',
          maxTokens: Math.min(maxTokens, 128),
        },
        currentOverride,
      );
      if (res.ok) {
        const preview = res.content.replace(/\s+/g, ' ').trim().slice(0, 140);
        setChatTestResult({
          ok: true,
          message: t('settings.ai.testOk', { ms: res.durationMs, reply: preview || 'OK' }),
        });
      } else {
        setChatTestResult({
          ok: false,
          message: t('settings.ai.testFail', { error: res.error || 'Unknown error' }),
        });
      }
    } catch (err) {
      setChatTestResult({
        ok: false,
        message: t('settings.ai.testFail', {
          error: err instanceof Error ? err.message : String(err),
        }),
      });
    } finally {
      setTestingChat(false);
    }
  };

  return (
    <div className="py-5 first:pt-1 flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2 flex-wrap">
          <Sparkles className="w-4 h-4 text-[var(--wb-accent)] shrink-0" />
          <h2 className="text-sm font-semibold text-[var(--wb-text)] tracking-tight">
            {t('settings.ai.title')}
          </h2>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] text-[var(--wb-text-secondary)]">
            {t('settings.ai.singleTurnBadge')}
          </span>
        </div>
        <p className="text-xs text-[var(--wb-text-secondary)] leading-relaxed">
          {t('settings.ai.desc')}
        </p>
      </div>

      <div className="p-4 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--wb-text)]">
              {t('settings.ai.provider')}
            </label>
            <select
              value={provider}
              onChange={(e) =>
                handleProviderChange(e.target.value === 'anthropic' ? 'anthropic' : 'openai')
              }
              className="w-full px-3 py-2 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
            >
              <option value="openai">{t('settings.ai.providerOpenai')}</option>
              <option value="anthropic">{t('settings.ai.providerAnthropic')}</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--wb-text)]">
              {t('settings.ai.baseUrl')}
            </label>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => updateSetting('ai.baseUrl', e.target.value)}
              placeholder={DEFAULT_BASE_URLS[provider]}
              spellCheck={false}
              className="w-full px-3 py-2 text-xs font-mono rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none focus:border-[var(--wb-accent)]"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-[var(--wb-text)]">
            {t('settings.ai.apiKey')}
          </label>
          <div className="flex items-center gap-2">
            <input
              type={showApiKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => updateSetting('ai.apiKey', e.target.value)}
              placeholder={t('settings.ai.apiKeyPlaceholder')}
              autoComplete="off"
              spellCheck={false}
              className="flex-1 px-3 py-2 text-xs font-mono rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none focus:border-[var(--wb-accent)]"
            />
            <button
              type="button"
              onClick={() => setShowApiKey((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] transition-colors cursor-pointer shrink-0"
            >
              {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showApiKey ? t('settings.ai.hideKey') : t('settings.ai.showKey')}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-1 border-t border-[var(--wb-border)]">
          <label className="text-xs font-medium text-[var(--wb-text)]">
            {t('settings.ai.model')}
          </label>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="text"
              value={model}
              onChange={(e) => updateSetting('ai.model', e.target.value)}
              placeholder={t('settings.ai.modelPlaceholder')}
              spellCheck={false}
              className="flex-1 min-w-[220px] px-3 py-2 text-xs font-mono rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none focus:border-[var(--wb-accent)]"
            />
            <button
              type="button"
              disabled={fetchingModels}
              onClick={() => void handleFetchModels()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] disabled:opacity-60 transition-colors cursor-pointer shrink-0"
            >
              {fetchingModels ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>
                {fetchingModels ? t('settings.ai.fetchingModels') : t('settings.ai.fetchModels')}
              </span>
            </button>
          </div>

          {modelNotice && (
            <div
              className={`px-3 py-1.5 rounded-md border text-[11px] ${
                modelNotice.tone === 'info'
                  ? 'border-[var(--wb-border-strong)] bg-[var(--wb-bg)] text-[var(--wb-text-secondary)]'
                  : modelNotice.tone === 'warning'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-400'
                    : 'border-red-500/40 bg-red-500/10 text-red-400'
              }`}
            >
              {modelNotice.text}
            </div>
          )}

          {fetchedModels.length > 0 && (
            <select
              value={fetchedModels.some((m) => m.id === model) ? model : ''}
              onChange={(e) => {
                if (e.target.value) updateSetting('ai.model', e.target.value);
              }}
              className="w-full px-3 py-1.5 text-xs font-mono rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
            >
              <option value="">-- {fetchedModels.length} models --</option>
              {fetchedModels.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name && item.name !== item.id ? `${item.id} (${item.name})` : item.id}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1 border-t border-[var(--wb-border)]">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--wb-text)]">
              {t('settings.ai.contextLength')}
            </label>
            <input
              type="number"
              min={512}
              max={2000000}
              step={1024}
              value={contextLength}
              onChange={(e) =>
                updateSetting(
                  'ai.contextLength',
                  Math.max(512, Math.min(2000000, Number(e.target.value) || 512)),
                )
              }
              className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
            />
            <span className="text-[11px] text-[var(--wb-text-muted)]">
              {t('settings.ai.contextLengthHint')}
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--wb-text)]">
              {t('settings.ai.maxTokens')}
            </label>
            <input
              type="number"
              min={16}
              max={200000}
              step={256}
              value={maxTokens}
              onChange={(e) =>
                updateSetting(
                  'ai.maxTokens',
                  Math.max(16, Math.min(200000, Number(e.target.value) || 16)),
                )
              }
              className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--wb-text)]">
              {t('settings.ai.temperature')}
            </label>
            <input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={temperature}
              onChange={(e) =>
                updateSetting(
                  'ai.temperature',
                  Math.max(0, Math.min(2, Number(e.target.value))),
                )
              }
              className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5 pt-1 border-t border-[var(--wb-border)]">
          <label className="text-xs font-medium text-[var(--wb-text)]">
            {t('settings.ai.systemPrompt')}
          </label>
          <textarea
            rows={3}
            value={systemPrompt}
            onChange={(e) => updateSetting('ai.systemPrompt', e.target.value)}
            placeholder={t('settings.ai.systemPromptPlaceholder')}
            className="w-full px-3 py-2 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none focus:border-[var(--wb-accent)] resize-y"
          />
        </div>

        <div className="flex flex-col gap-2 pt-3 border-t border-[var(--wb-border)]">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-[11px] font-mono text-[var(--wb-text-muted)]">
              obox.ai.chat({'{ prompt, images?, systemPrompt?, model?, contextLength? }'})
            </span>
            <button
              type="button"
              disabled={testingChat}
              onClick={() => void handleTestChat()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md border border-[var(--wb-accent)] bg-[var(--wb-accent-soft)] hover:bg-[var(--wb-accent)] hover:text-[var(--wb-accent-fg)] text-[var(--wb-accent)] disabled:opacity-60 transition-colors cursor-pointer shrink-0"
            >
              {testingChat ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>{testingChat ? t('settings.ai.testing') : t('settings.ai.testBtn')}</span>
            </button>
          </div>

          {chatTestResult && (
            <div
              className={`px-3 py-2 rounded-md border text-xs flex items-start gap-2 ${
                chatTestResult.ok
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-red-500/40 bg-red-500/10 text-red-400'
              }`}
            >
              {chatTestResult.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              )}
              <span className="break-words">{chatTestResult.message}</span>
            </div>
          )}
        </div>
      </div>

      <div className="text-[11px] font-mono text-[var(--wb-text-muted)]">
        ai.provider · ai.baseUrl · ai.model · ai.contextLength · ai.maxTokens · ai.temperature
      </div>
    </div>
  );
}
