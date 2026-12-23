/**
 * obox — Single-Turn AI Service (OpenAI & Anthropic, Multimodal Vision, Auto-Proxied)
 *
 * Strictly single-turn only (no multi-turn conversation history). Keeps API keys strictly
 * in the main process — extensions call `obox.ai.chat(...)` without ever seeing `apiKey`.
 * All outbound requests route through `proxiedFetch(...)` so user proxy settings apply automatically.
 */

import { proxiedFetch } from './netProxy';

export type AiProvider = 'openai' | 'anthropic';

export interface AiConfig {
  provider: AiProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  contextLength: number;
  maxTokens: number;
  temperature: number;
  systemPrompt: string;
}

export interface AiPublicConfig {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  contextLength: number;
  maxTokens: number;
  temperature: number;
  systemPrompt: string;
  configured: boolean;
}

export interface AiImageInputObject {
  dataUrl?: string;
  base64?: string;
  mediaType?: string;
  url?: string;
}

export type AiImageInput = string | AiImageInputObject;

export interface AiChatRequest {
  prompt: string;
  systemPrompt?: string;
  images?: AiImageInput[];
  model?: string;
  maxTokens?: number;
  temperature?: number;
  contextLength?: number;
}

export interface AiChatResponse {
  ok: boolean;
  content: string;
  provider: AiProvider;
  model: string;
  finishReason?: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  durationMs: number;
  error?: string;
}

export interface AiModelInfo {
  id: string;
  name?: string;
}

export interface AiListModelsResponse {
  ok: boolean;
  unsupported?: boolean;
  provider: AiProvider;
  models: AiModelInfo[];
  error?: string;
}

export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com';

const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'openai',
  baseUrl: DEFAULT_OPENAI_BASE_URL,
  apiKey: '',
  model: 'gpt-4o-mini',
  contextLength: 128000,
  maxTokens: 4096,
  temperature: 0.7,
  systemPrompt: '',
};

let activeAiConfig: AiConfig = { ...DEFAULT_AI_CONFIG };

function clampNumber(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeAiConfig(input?: Partial<AiConfig> | null): AiConfig {
  const raw = input ?? {};
  const provider: AiProvider = raw.provider === 'anthropic' ? 'anthropic' : 'openai';
  const defaultBase =
    provider === 'anthropic' ? DEFAULT_ANTHROPIC_BASE_URL : DEFAULT_OPENAI_BASE_URL;
  const baseUrl =
    typeof raw.baseUrl === 'string' && raw.baseUrl.trim() ? raw.baseUrl.trim() : defaultBase;
  return {
    provider,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
    model:
      typeof raw.model === 'string' && raw.model.trim()
        ? raw.model.trim()
        : provider === 'anthropic'
          ? 'claude-sonnet-4-20250514'
          : 'gpt-4o-mini',
    contextLength: Math.round(clampNumber(raw.contextLength, 128000, 1024, 2_000_000)),
    maxTokens: Math.round(clampNumber(raw.maxTokens, 4096, 64, 200_000)),
    temperature: clampNumber(raw.temperature, 0.7, 0, 2),
    systemPrompt: typeof raw.systemPrompt === 'string' ? raw.systemPrompt : '',
  };
}

export function setAiConfig(patch: Partial<AiConfig>): AiPublicConfig {
  activeAiConfig = normalizeAiConfig({ ...activeAiConfig, ...patch });
  return getAiPublicConfig();
}

export function getAiPublicConfig(): AiPublicConfig {
  return {
    provider: activeAiConfig.provider,
    baseUrl: activeAiConfig.baseUrl,
    model: activeAiConfig.model,
    contextLength: activeAiConfig.contextLength,
    maxTokens: activeAiConfig.maxTokens,
    temperature: activeAiConfig.temperature,
    systemPrompt: activeAiConfig.systemPrompt,
    configured: Boolean(activeAiConfig.apiKey),
  };
}

interface NormalizedImage {
  kind: 'base64' | 'url';
  mediaType: string;
  base64?: string;
  url?: string;
  dataUrl?: string;
}

function normalizeImageInput(raw: AiImageInput): NormalizedImage | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const dataMatch = /^data:([^;]+);base64,(.+)$/s.exec(trimmed);
    if (dataMatch) {
      const mediaType = dataMatch[1].trim() || 'image/png';
      const base64 = dataMatch[2].replace(/\s+/g, '');
      return {
        kind: 'base64',
        mediaType,
        base64,
        dataUrl: `data:${mediaType};base64,${base64}`,
      };
    }
    if (/^https?:\/\//i.test(trimmed)) {
      return { kind: 'url', mediaType: 'image/png', url: trimmed };
    }
    // Treat raw base64 string as PNG
    const cleanB64 = trimmed.replace(/\s+/g, '');
    return {
      kind: 'base64',
      mediaType: 'image/png',
      base64: cleanB64,
      dataUrl: `data:image/png;base64,${cleanB64}`,
    };
  }

  if (raw && typeof raw === 'object') {
    if (typeof raw.dataUrl === 'string' && raw.dataUrl.trim()) {
      return normalizeImageInput(raw.dataUrl);
    }
    if (typeof raw.base64 === 'string' && raw.base64.trim()) {
      const mediaType = (raw.mediaType || 'image/png').trim();
      const base64 = raw.base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      return {
        kind: 'base64',
        mediaType,
        base64,
        dataUrl: `data:${mediaType};base64,${base64}`,
      };
    }
    if (typeof raw.url === 'string' && /^https?:\/\//i.test(raw.url.trim())) {
      return {
        kind: 'url',
        mediaType: (raw.mediaType || 'image/png').trim(),
        url: raw.url.trim(),
      };
    }
  }
  return null;
}

function buildAnthropicEndpoint(baseUrl: string, suffixPath: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  if (cleanBase.endsWith('/v1')) {
    return `${cleanBase}${suffixPath}`;
  }
  return `${cleanBase}/v1${suffixPath}`;
}

function buildOpenAiEndpoint(baseUrl: string, suffixPath: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  if (cleanBase.endsWith('/chat/completions') && suffixPath === '/chat/completions') {
    return cleanBase;
  }
  return `${cleanBase}${suffixPath}`;
}

function extractApiErrorMessage(status: number, body: string, fallback: string): string {
  try {
    const parsed = JSON.parse(body) as {
      error?: string | { message?: string; type?: string };
      message?: string;
    };
    if (typeof parsed.error === 'string' && parsed.error) return `HTTP ${status}: ${parsed.error}`;
    if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
      return `HTTP ${status}: ${parsed.error.message}`;
    }
    if (typeof parsed.message === 'string' && parsed.message) {
      return `HTTP ${status}: ${parsed.message}`;
    }
  } catch {
    // Non-JSON response
  }
  const snippet = body.trim().slice(0, 220);
  return snippet ? `HTTP ${status}: ${snippet}` : fallback;
}

export async function listAiModels(override?: Partial<AiConfig>): Promise<AiListModelsResponse> {
  const cfg = override ? normalizeAiConfig({ ...activeAiConfig, ...override }) : { ...activeAiConfig };
  if (!cfg.baseUrl) {
    return { ok: false, provider: cfg.provider, models: [], error: 'Base URL is not configured.' };
  }

  const endpoint =
    cfg.provider === 'anthropic'
      ? buildAnthropicEndpoint(cfg.baseUrl, '/models')
      : buildOpenAiEndpoint(cfg.baseUrl, '/models');

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (cfg.provider === 'anthropic') {
    if (cfg.apiKey) headers['x-api-key'] = cfg.apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  }

  const res = await proxiedFetch(endpoint, {
    method: 'GET',
    headers,
    timeoutMs: 15_000,
  });

  if (!res.ok) {
    const unsupported = res.status === 404 || res.status === 405 || res.status === 501;
    return {
      ok: false,
      unsupported,
      provider: cfg.provider,
      models: [],
      error:
        res.error ||
        extractApiErrorMessage(res.status, res.body, `Failed to list models (HTTP ${res.status})`),
    };
  }

  try {
    const parsed = JSON.parse(res.body) as {
      data?: Array<{ id?: string; display_name?: string; name?: string }>;
      models?: Array<string | { id?: string; name?: string }>;
    };

    const models: AiModelInfo[] = [];
    if (Array.isArray(parsed.data)) {
      for (const item of parsed.data) {
        if (item && typeof item.id === 'string' && item.id.trim()) {
          models.push({
            id: item.id.trim(),
            name: typeof item.display_name === 'string' ? item.display_name : item.name,
          });
        }
      }
    } else if (Array.isArray(parsed.models)) {
      for (const item of parsed.models) {
        if (typeof item === 'string' && item.trim()) {
          models.push({ id: item.trim() });
        } else if (item && typeof item === 'object' && typeof item.id === 'string') {
          models.push({ id: item.id.trim(), name: item.name });
        }
      }
    }

    if (models.length === 0) {
      return {
        ok: false,
        unsupported: true,
        provider: cfg.provider,
        models: [],
        error: 'Endpoint returned no models; please enter a model name manually.',
      };
    }

    models.sort((a, b) => a.id.localeCompare(b.id));
    return { ok: true, provider: cfg.provider, models };
  } catch {
    return {
      ok: false,
      unsupported: true,
      provider: cfg.provider,
      models: [],
      error: 'Endpoint does not return a standard models list; enter model manually.',
    };
  }
}

export async function runSingleTurnAiChat(
  request: AiChatRequest,
  override?: Partial<AiConfig>,
): Promise<AiChatResponse> {
  const started = Date.now();
  const cfg = override ? normalizeAiConfig({ ...activeAiConfig, ...override }) : { ...activeAiConfig };

  const prompt = typeof request.prompt === 'string' ? request.prompt.trim() : '';
  const images = Array.isArray(request.images)
    ? request.images.map(normalizeImageInput).filter((x): x is NormalizedImage => x !== null)
    : [];

  if (!prompt && images.length === 0) {
    return {
      ok: false,
      content: '',
      provider: cfg.provider,
      model: request.model || cfg.model,
      durationMs: Date.now() - started,
      error: 'Prompt or at least one image is required for single-turn ai.chat.',
    };
  }

  if (!cfg.apiKey) {
    return {
      ok: false,
      content: '',
      provider: cfg.provider,
      model: request.model || cfg.model,
      durationMs: Date.now() - started,
      error: 'AI API Key is not configured. Open obox Settings -> AI to configure your provider.',
    };
  }

  const model = (request.model && request.model.trim()) || cfg.model;
  const systemPrompt =
    typeof request.systemPrompt === 'string' ? request.systemPrompt.trim() : cfg.systemPrompt.trim();
  const contextLength = Math.round(
    clampNumber(request.contextLength, cfg.contextLength, 1024, 2_000_000),
  );
  const maxTokens = Math.min(
    Math.round(clampNumber(request.maxTokens, cfg.maxTokens, 64, 200_000)),
    Math.max(64, Math.floor(contextLength / 2)),
  );
  const temperature = clampNumber(request.temperature, cfg.temperature, 0, 2);

  // Guard text length conservatively against configured context window (rough ~4 chars/token)
  const approxInputTokens = Math.ceil((prompt.length + systemPrompt.length) / 3);
  if (approxInputTokens > contextLength) {
    return {
      ok: false,
      content: '',
      provider: cfg.provider,
      model,
      durationMs: Date.now() - started,
      error: `Input exceeds configured context length (${contextLength} tokens).`,
    };
  }

  if (cfg.provider === 'anthropic') {
    const contentBlocks: Array<Record<string, unknown>> = [];
    for (const img of images) {
      if (img.kind === 'base64' && img.base64) {
        contentBlocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: img.mediaType,
            data: img.base64,
          },
        });
      } else if (img.kind === 'url' && img.url) {
        contentBlocks.push({
          type: 'image',
          source: {
            type: 'url',
            url: img.url,
          },
        });
      }
    }
    if (prompt) {
      contentBlocks.push({ type: 'text', text: prompt });
    }

    const payload: Record<string, unknown> = {
      model,
      max_tokens: maxTokens,
      temperature: Math.min(temperature, 1),
      messages: [{ role: 'user', content: contentBlocks }],
    };
    if (systemPrompt) payload.system = systemPrompt;

    const endpoint = buildAnthropicEndpoint(cfg.baseUrl, '/messages');
    const res = await proxiedFetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(payload),
      timeoutMs: 120_000,
    });

    if (!res.ok) {
      return {
        ok: false,
        content: '',
        provider: 'anthropic',
        model,
        durationMs: Date.now() - started,
        error:
          res.error ||
          extractApiErrorMessage(res.status, res.body, `Anthropic API error (HTTP ${res.status})`),
      };
    }

    try {
      const data = JSON.parse(res.body) as {
        content?: Array<{ type?: string; text?: string }>;
        model?: string;
        stop_reason?: string;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text = Array.isArray(data.content)
        ? data.content
            .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
            .map((b) => b.text)
            .join('\n')
        : '';
      const inTok = Number(data.usage?.input_tokens ?? 0);
      const outTok = Number(data.usage?.output_tokens ?? 0);
      return {
        ok: true,
        content: text,
        provider: 'anthropic',
        model: data.model || model,
        finishReason: data.stop_reason,
        usage: { inputTokens: inTok, outputTokens: outTok, totalTokens: inTok + outTok },
        durationMs: Date.now() - started,
      };
    } catch {
      return {
        ok: false,
        content: '',
        provider: 'anthropic',
        model,
        durationMs: Date.now() - started,
        error: 'Failed to parse Anthropic API response JSON.',
      };
    }
  }

  // OpenAI / OpenAI-compatible Chat Completions (strictly single-turn)
  const messages: Array<Record<string, unknown>> = [];
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  if (images.length > 0) {
    const parts: Array<Record<string, unknown>> = [];
    if (prompt) parts.push({ type: 'text', text: prompt });
    for (const img of images) {
      const imageUrl = img.kind === 'base64' ? img.dataUrl : img.url;
      if (imageUrl) {
        parts.push({ type: 'image_url', image_url: { url: imageUrl } });
      }
    }
    messages.push({ role: 'user', content: parts });
  } else {
    messages.push({ role: 'user', content: prompt });
  }

  const endpoint = buildOpenAiEndpoint(cfg.baseUrl, '/chat/completions');
  const res = await proxiedFetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: maxTokens,
      temperature,
      stream: false,
    }),
    timeoutMs: 120_000,
  });

  if (!res.ok) {
    return {
      ok: false,
      content: '',
      provider: 'openai',
      model,
      durationMs: Date.now() - started,
      error:
        res.error ||
        extractApiErrorMessage(res.status, res.body, `OpenAI API error (HTTP ${res.status})`),
    };
  }

  try {
    const data = JSON.parse(res.body) as {
      model?: string;
      choices?: Array<{
        message?: { content?: string | Array<{ type?: string; text?: string }> };
        finish_reason?: string;
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const choice = data.choices?.[0];
    const rawContent = choice?.message?.content;
    const text =
      typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent
              .filter((p) => p && typeof p.text === 'string')
              .map((p) => p.text)
              .join('\n')
          : '';
    const inTok = Number(data.usage?.prompt_tokens ?? 0);
    const outTok = Number(data.usage?.completion_tokens ?? 0);
    const totalTok = Number(data.usage?.total_tokens ?? inTok + outTok);
    return {
      ok: true,
      content: text,
      provider: 'openai',
      model: data.model || model,
      finishReason: choice?.finish_reason,
      usage: { inputTokens: inTok, outputTokens: outTok, totalTokens: totalTok },
      durationMs: Date.now() - started,
    };
  } catch {
    return {
      ok: false,
      content: '',
      provider: 'openai',
      model,
      durationMs: Date.now() - started,
      error: 'Failed to parse OpenAI API response JSON.',
    };
  }
}
