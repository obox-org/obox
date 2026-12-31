import { Eye, EyeOff, RefreshCw, Send, Sparkles } from 'lucide-react';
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
          <obox-tag tone="neutral">{t('settings.ai.singleTurnBadge')}</obox-tag>
        </div>
        <p className="text-xs text-[var(--wb-text-secondary)] leading-relaxed">
          {t('settings.ai.desc')}
        </p>
      </div>

      <obox-card padding="md">
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <obox-select
              label={t('settings.ai.provider')}
              value={provider}
              options={[
                { value: 'openai', label: t('settings.ai.providerOpenai') },
                { value: 'anthropic', label: t('settings.ai.providerAnthropic') },
              ]}
              onobox-change={(e) => {
                const val = String(e.detail?.value ?? 'openai');
                handleProviderChange(val === 'anthropic' ? 'anthropic' : 'openai');
              }}
            />

            <obox-input
              mono
              label={t('settings.ai.baseUrl')}
              value={baseUrl}
              placeholder={DEFAULT_BASE_URLS[provider]}
              onobox-input={(e) => updateSetting('ai.baseUrl', String(e.detail?.value ?? ''))}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--wb-text)]">
              {t('settings.ai.apiKey')}
            </label>
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <obox-input
                  mono
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKey}
                  placeholder={t('settings.ai.apiKeyPlaceholder')}
                  autocomplete="off"
                  onobox-input={(e) => updateSetting('ai.apiKey', String(e.detail?.value ?? ''))}
                />
              </div>
              <obox-button
                variant="secondary"
                size="sm"
                onClick={() => setShowApiKey((prev) => !prev)}
              >
                {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showApiKey ? t('settings.ai.hideKey') : t('settings.ai.showKey')}</span>
              </obox-button>
            </div>
          </div>

          <obox-divider />

          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-[var(--wb-text)]">
              {t('settings.ai.model')}
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex-1 min-w-[220px]">
                <obox-input
                  mono
                  value={model}
                  placeholder={t('settings.ai.modelPlaceholder')}
                  onobox-input={(e) => updateSetting('ai.model', String(e.detail?.value ?? ''))}
                />
              </div>
              <obox-button
                variant="secondary"
                size="sm"
                loading={fetchingModels}
                disabled={fetchingModels}
                onClick={() => void handleFetchModels()}
              >
                {!fetchingModels && <RefreshCw className="w-3.5 h-3.5" />}
                <span>
                  {fetchingModels ? t('settings.ai.fetchingModels') : t('settings.ai.fetchModels')}
                </span>
              </obox-button>
            </div>

            {modelNotice && (
              <obox-alert tone={modelNotice.tone}>{modelNotice.text}</obox-alert>
            )}

            {fetchedModels.length > 0 && (
              <obox-select
                searchable
                value={fetchedModels.some((m) => m.id === model) ? model : ''}
                placeholder={`-- ${fetchedModels.length} models --`}
                options={fetchedModels.map((item) => ({
                  value: item.id,
                  label: item.name && item.name !== item.id ? `${item.id} (${item.name})` : item.id,
                }))}
                onobox-change={(e) => {
                  const val = String(e.detail?.value ?? '');
                  if (val) updateSetting('ai.model', val);
                }}
              />
            )}
          </div>

          <obox-divider />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <obox-input-number
              label={t('settings.ai.contextLength')}
              hint={t('settings.ai.contextLengthHint')}
              min={512}
              max={2000000}
              step={1024}
              value={contextLength}
              onobox-change={(e) =>
                updateSetting(
                  'ai.contextLength',
                  Math.max(512, Math.min(2000000, Number(e.detail?.value) || 512)),
                )
              }
            />

            <obox-input-number
              label={t('settings.ai.maxTokens')}
              min={16}
              max={200000}
              step={256}
              value={maxTokens}
              onobox-change={(e) =>
                updateSetting(
                  'ai.maxTokens',
                  Math.max(16, Math.min(200000, Number(e.detail?.value) || 16)),
                )
              }
            />

            <obox-input-number
              label={t('settings.ai.temperature')}
              min={0}
              max={2}
              step={0.1}
              value={temperature}
              onobox-change={(e) =>
                updateSetting(
                  'ai.temperature',
                  Math.max(0, Math.min(2, Number(e.detail?.value))),
                )
              }
            />
          </div>

          <obox-divider />

          <obox-textarea
            rows={3}
            label={t('settings.ai.systemPrompt')}
            value={systemPrompt}
            placeholder={t('settings.ai.systemPromptPlaceholder')}
            onobox-input={(e) => updateSetting('ai.systemPrompt', String(e.detail?.value ?? ''))}
          />

          <obox-divider />

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-end gap-3 flex-wrap">
              <obox-button
                variant="primary"
                size="sm"
                loading={testingChat}
                disabled={testingChat}
                onClick={() => void handleTestChat()}
              >
                {!testingChat && <Send className="w-3.5 h-3.5" />}
                <span>{testingChat ? t('settings.ai.testing') : t('settings.ai.testBtn')}</span>
              </obox-button>
            </div>

            {chatTestResult && (
              <obox-alert tone={chatTestResult.ok ? 'success' : 'error'}>
                <span className="break-words">{chatTestResult.message}</span>
              </obox-alert>
            )}
          </div>
        </div>
      </obox-card>
    </div>
  );
}
