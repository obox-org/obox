/**
 * obox — Ultra-Low-Memory Electron Main-Process Web Service (`web.obox`)
 *
 * Architecture & Memory Invariants:
 *  - Pure Node.js `node:http` (zero Express/framework overhead, zero background timers).
 *  - Zero memory footprint when stopped (`server === null`, `sockets.size === 0`, no caches).
 *  - Streams static extension assets directly from disk (`fs.createReadStream`) with strict
 *    `realpath` path confinement and explicit denial of `<extensionDir>/data/`.
 *  - All micro-frontend business logic (`db.*`, `python.*`, `net.*`, `ai.*`, `commands.*`,
 *    `window.showNotification`, `env.*`, `workspace.*`) executes directly in Electron's main
 *    background process via `POST /api/rpc`.
 *  - Protects `/api/*` with a per-session 192-bit CSRF token (`X-Obox-Web-Token`) + same-origin
 *    verification, and never exposes `ai.apiKey` or proxy secrets.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type net from 'node:net';
import path from 'node:path';
import { injectOboxShim } from '../../shared/sandboxShim';
import type { ExtensionSqliteManager } from '../db/sqliteManager';
import type { createNativeExtensionManager } from '../extensions/nativeExtManager';
import { scanExtensionsDirectoryOnDiskAsync } from '../extensions/scanner';
import {
  callPythonFileFunction,
  compilePythonToPyd,
  execPythonNative,
  getPythonRuntimeInfo,
  installPythonPackage,
  invokeMatplotlibWebAgg,
  listPythonPackages,
  runPythonFile,
  uninstallPythonPackage,
  type MainPyCallFileOptions,
  type MainPyCompilePydOptions,
  type MainPyRunFileOptions,
} from '../python/pyRuntime';
import type { ElectronModule, RawScannedExtensionEntry } from '../types';
import { isSafeExternalUrl } from '../windows/childWindowManager';
import {
  getAiPublicConfig,
  listAiModels,
  runSingleTurnAiChat,
  type AiChatRequest,
} from './aiService';
import { launchWindowsMstsc, type MstscLaunchOptions } from './mstscLauncher';
import { getProxyConfig, proxiedFetch, type NetFetchOptions } from './netProxy';
import type { NodeExtensionSandbox } from '../sandbox/nodeExtensionSandbox';
import { renderWebPortalHtml } from './webPortalHtml';

export type WebServerState = 'stopped' | 'starting' | 'running' | 'stopping' | 'error';

export interface WebServerStatus {
  state: WebServerState;
  running: boolean;
  host: string;
  port: number;
  url: string | null;
  startedAt: number | null;
  commandApiEnabled: boolean;
  apiToken: string | null;
  commandEndpoint: string | null;
  error?: string;
}

export interface WebServerStartOptions {
  host?: string;
  port?: number;
  commandApiEnabled?: boolean;
}

export interface WebServerCommandItem {
  command: string;
  title?: string;
  category?: string;
  extensionId?: string;
  source: 'builtin' | 'extension';
}

export interface WebServerCommandDispatchResult {
  ok: boolean;
  found: boolean;
  result?: unknown;
  error?: string;
}

export interface WebServerThemePresetItem {
  id: string;
  label: string;
  description?: string;
  type: 'dark' | 'light';
  glass?: boolean;
  glassDynamic?: boolean;
  glassAdaptive?: boolean;
  tokens: Record<string, string>;
}

export interface WebServerGlassTintPresetItem {
  id: string;
  label: string;
  swatch: string;
}

export interface WebServerExtensionSettingSchema {
  key: string;
  section: string;
  title: string;
  description: string;
  type: 'boolean' | 'string' | 'number' | 'select' | 'color' | 'directory' | 'timeList';
  defaultValue: boolean | string | number;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  readOnly?: boolean;
  extensionId?: string;
  extensionName?: string;
}

export interface WebServerExtensionSummary {
  id: string;
  name: string;
  version: string;
  author: string;
  system?: boolean;
  enabled: boolean;
}

export interface WebServerSettingUpdateEvent {
  action?: 'set' | 'reset' | 'resetAll' | 'replace';
  key?: string;
  value?: unknown;
  settings?: Record<string, unknown>;
}

export interface WebServerSyncedState {
  locale?: string;
  fontSize?: number;
  glassTint?: string;
  hardwareAccelerationActive?: boolean;
  theme?: {
    themeId: string;
    themeType: 'dark' | 'light';
    glass?: boolean;
    glassDynamic?: boolean;
    glassAdaptive?: boolean;
    glassTint?: string;
    tokens: Record<string, string>;
  };
  themes?: WebServerThemePresetItem[];
  glassTintPresets?: WebServerGlassTintPresetItem[];
  i18n?: Record<string, string>;
  extensionSettingSchemas?: WebServerExtensionSettingSchema[];
  extensions?: WebServerExtensionSummary[];
  commands?: WebServerCommandItem[];
  disabledExtensionIds?: string[];
  settings?: Record<string, unknown>;
}

export interface WebServerManagerDeps {
  app?: ElectronModule['app'];
  shell: ElectronModule['shell'];
  clipboard: ElectronModule['clipboard'];
  systemExtensionsDir: string;
  getUserExtensionsDir: () => string;
  nativeExtManager: ReturnType<typeof createNativeExtensionManager>;
  nodeSandbox?: NodeExtensionSandbox;
  sqliteManager: ExtensionSqliteManager;
  onExecuteCommand?: (
    command: string,
    args: unknown[],
    timeoutMs: number,
  ) => Promise<WebServerCommandDispatchResult>;
  onShowNotification: (options: Record<string, unknown>) => Promise<{ ok: boolean; id: string }>;
  onCloseNotification: (id: string) => boolean;
  onStatusChanged: (status: WebServerStatus) => void;
  onSettingUpdated?: (event: WebServerSettingUpdateEvent) => void;
  onMemoryReclaimHint?: () => void;
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 18080;
const MAX_RPC_BODY_BYTES = 16 * 1024 * 1024;
const MAX_COMMAND_ARGS = 16;
const MIN_COMMAND_TIMEOUT_MS = 1_000;
const MAX_COMMAND_TIMEOUT_MS = 60_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 30_000;
const VALID_COMMAND_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$/;
const BLOCKED_SETTING_KEYS = new Set(['ai.apiKey', 'ai.apikey', 'web.apiToken', 'web.apitoken']);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

function validateHost(raw?: string): string {
  const host = String(raw ?? DEFAULT_HOST).trim();
  if (!host) return DEFAULT_HOST;
  if (host.length > 253 || /[\s/\\?#"'<>]/.test(host)) {
    throw new Error(`Invalid host address: ${host}`);
  }
  const ipv4Ok = /^(\d{1,3}\.){3}\d{1,3}$/.test(host) && host.split('.').every((n) => Number(n) <= 255);
  const ipv6Ok = /^\[?[0-9a-fA-F:]+\]?$/.test(host) && host.includes(':');
  const hostnameOk = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(host);
  if (!ipv4Ok && !ipv6Ok && !hostnameOk) {
    throw new Error(`Unsupported host format: ${host}`);
  }
  return host.replace(/^\[|\]$/g, '');
}

function validatePort(raw?: number): number {
  const port = raw === undefined || raw === null || Number.isNaN(Number(raw))
    ? DEFAULT_PORT
    : Math.trunc(Number(raw));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Port must be an integer between 1 and 65535 (received ${String(raw)})`);
  }
  return port;
}

function formatServerUrl(host: string, port: number): string {
  const displayHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return `http://${displayHost}:${port}`;
}

function safeTimingEqual(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, 'utf-8');
  const b = Buffer.from(bStr, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function rewriteViteHtmlAssets(html: string): string {
  return html.replace(
    /\b(src|href)=(["'])\/(?!\/|app\/|api\/)([^"']*)\2/gi,
    (_match, attr: string, quote: string, target: string) => `${attr}=${quote}./${target}${quote}`,
  );
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = Buffer.from(JSON.stringify(payload), 'utf-8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.byteLength),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function sendText(res: http.ServerResponse, status: number, text: string): void {
  const body = Buffer.from(text, 'utf-8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': String(body.byteLength),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_RPC_BODY_BYTES) {
        req.destroy(new Error('Request payload exceeds limit'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as unknown;
        resolve(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function parseI18nBundles(raw: Record<string, string>): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const [locale, text] of Object.entries(raw || {})) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object') {
        out[locale] = parsed as Record<string, string>;
      }
    } catch {
      // Ignore malformed locale bundle
    }
  }
  return out;
}

function resolveLocalized(
  raw: unknown,
  bundles: Record<string, Record<string, string>>,
  locale: string,
  fallback: string,
): string {
  if (typeof raw === 'string') {
    if (raw.startsWith('%') && raw.endsWith('%') && raw.length > 2) {
      const key = raw.slice(1, -1);
      return bundles[locale]?.[key] ?? bundles['zh-CN']?.[key] ?? bundles['en-US']?.[key] ?? fallback;
    }
    return raw || fallback;
  }
  if (raw && typeof raw === 'object') {
    const map = raw as Record<string, unknown>;
    const pick = map[locale] ?? map['zh-CN'] ?? map['en-US'] ?? Object.values(map)[0];
    if (typeof pick === 'string' && pick) return pick;
  }
  return fallback;
}

function sanitizeSettingsMap(raw: Record<string, unknown> | undefined): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  if (!raw) return clean;
  for (const [key, val] of Object.entries(raw)) {
    const lower = key.toLowerCase();
    if (
      BLOCKED_SETTING_KEYS.has(key) ||
      lower.includes('apikey') ||
      lower.includes('secret') ||
      lower.includes('apitoken')
    ) {
      continue;
    }
    clean[key] = val;
  }
  return clean;
}

interface CatalogAppItem {
  id: string;
  name: string;
  shortDescription: string;
  icon: string;
  category: string;
  extensionId: string;
  defaultSize?: { width: number; height: number };
  appUrl?: string;
  remoteUrl?: string;
  inlineHtml?: string;
  i18nBundles?: Record<string, Record<string, string>>;
}

interface CatalogActivityBarItem {
  id: string;
  title: string;
  icon: string;
  order: number;
  position: 'top' | 'bottom';
  actionType: 'view' | 'app';
  targetId: string;
  extensionId: string;
}

interface CatalogExtensionItem {
  id: string;
  name: string;
  description: string;
  version: string;
  author: string;
  icon: string;
  category: string;
  runtime: string;
  system: boolean;
  enabled: boolean;
  appCount: number;
}

interface WebCatalogPayload {
  apps: CatalogAppItem[];
  activityBar: CatalogActivityBarItem[];
  extensions: CatalogExtensionItem[];
}

export function createWebServerManager(deps: WebServerManagerDeps) {
  let server: http.Server | null = null;
  let csrfToken: string | null = null;
  let commandApiToken: string | null = null;
  let commandApiEnabled = true;
  const activeSockets = new Set<net.Socket>();
  const sseClients = new Set<http.ServerResponse>();

  let status: WebServerStatus = {
    state: 'stopped',
    running: false,
    host: DEFAULT_HOST,
    port: DEFAULT_PORT,
    url: null,
    startedAt: null,
    commandApiEnabled: true,
    apiToken: null,
    commandEndpoint: null,
  };

  let syncedState: WebServerSyncedState = {
    locale: 'zh-CN',
    fontSize: 13,
    glassTint: 'auto',
    hardwareAccelerationActive: false,
    theme: {
      themeId: 'obsidian-slate',
      themeType: 'dark',
      glass: false,
      glassDynamic: true,
      glassAdaptive: false,
      glassTint: 'auto',
      tokens: {},
    },
    themes: [],
    glassTintPresets: [],
    i18n: {},
    extensionSettingSchemas: [],
    extensions: [],
    commands: [],
    disabledExtensionIds: [],
    settings: {},
  };

  const resolveInitialCommandApiToken = (): string => {
    const envToken = typeof process.env.OBOX_WEB_API_TOKEN === 'string'
      ? process.env.OBOX_WEB_API_TOKEN.trim()
      : '';
    if (envToken.length >= 16) return envToken;
    return crypto.randomBytes(24).toString('hex');
  };

  const emitStatus = (next: WebServerStatus) => {
    status = next;
    deps.onStatusChanged({ ...status });
  };

  const getStatus = (): WebServerStatus => ({ ...status });

  const buildPublicStatePayload = () => ({
    locale: syncedState.locale || 'zh-CN',
    fontSize: typeof syncedState.fontSize === 'number' ? syncedState.fontSize : 13,
    glassTint: syncedState.glassTint || 'auto',
    hardwareAccelerationActive: Boolean(syncedState.hardwareAccelerationActive),
    theme: syncedState.theme,
    themes: syncedState.themes ?? [],
    glassTintPresets: syncedState.glassTintPresets ?? [],
    i18n: syncedState.i18n ?? {},
    extensionSettingSchemas: syncedState.extensionSettingSchemas ?? [],
    extSummaries: syncedState.extensions ?? [],
    settings: syncedState.settings ?? {},
    serverAddress: status.url || `${status.host}:${status.port}`,
  });

  const broadcastStateToSse = (): void => {
    if (sseClients.size === 0) return;
    const frame = `event: state\ndata: ${JSON.stringify(buildPublicStatePayload())}\n\n`;
    for (const client of Array.from(sseClients)) {
      try {
        if (client.writableEnded || client.destroyed) {
          sseClients.delete(client);
          continue;
        }
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const updateSyncedState = (patch: WebServerSyncedState): void => {
    syncedState = {
      locale: patch.locale ?? syncedState.locale,
      fontSize: typeof patch.fontSize === 'number' ? patch.fontSize : syncedState.fontSize,
      glassTint: typeof patch.glassTint === 'string' ? patch.glassTint : syncedState.glassTint,
      hardwareAccelerationActive:
        typeof patch.hardwareAccelerationActive === 'boolean'
          ? patch.hardwareAccelerationActive
          : syncedState.hardwareAccelerationActive,
      theme: patch.theme ?? syncedState.theme,
      themes: Array.isArray(patch.themes) ? patch.themes : syncedState.themes,
      glassTintPresets: Array.isArray(patch.glassTintPresets)
        ? patch.glassTintPresets
        : syncedState.glassTintPresets,
      i18n: patch.i18n && typeof patch.i18n === 'object' ? patch.i18n : syncedState.i18n,
      extensionSettingSchemas: Array.isArray(patch.extensionSettingSchemas)
        ? patch.extensionSettingSchemas
        : syncedState.extensionSettingSchemas,
      extensions: Array.isArray(patch.extensions) ? patch.extensions : syncedState.extensions,
      commands: Array.isArray(patch.commands) ? patch.commands : syncedState.commands,
      disabledExtensionIds: Array.isArray(patch.disabledExtensionIds)
        ? patch.disabledExtensionIds.map(String)
        : syncedState.disabledExtensionIds,
      settings: patch.settings ? sanitizeSettingsMap(patch.settings) : syncedState.settings,
    };
    if (typeof syncedState.settings?.['web.commandApiEnabled'] === 'boolean') {
      const nextEnabled = syncedState.settings['web.commandApiEnabled'];
      if (nextEnabled !== commandApiEnabled) {
        commandApiEnabled = nextEnabled;
        if (status.running) {
          commandApiToken = commandApiEnabled
            ? commandApiToken || resolveInitialCommandApiToken()
            : null;
          emitStatus({
            ...status,
            commandApiEnabled,
            apiToken: commandApiEnabled ? commandApiToken : null,
            commandEndpoint:
              commandApiEnabled && status.url ? `${status.url}/api/commands/execute` : null,
          });
        } else {
          status = { ...status, commandApiEnabled, apiToken: null, commandEndpoint: null };
        }
      }
    }
    broadcastStateToSse();
  };

  const scanEntriesOnDemand = async (): Promise<RawScannedExtensionEntry[]> => {
    const systemDir = deps.systemExtensionsDir;
    const userDir = deps.getUserExtensionsDir();
    const sameDir = path.resolve(userDir) === path.resolve(systemDir);
    const [rawSystem, rawUser] = await Promise.all([
      scanExtensionsDirectoryOnDiskAsync(systemDir, 'system'),
      sameDir ? Promise.resolve([]) : scanExtensionsDirectoryOnDiskAsync(userDir, 'user'),
    ]);
    return [...rawSystem.filter((e) => e.origin === 'system'), ...rawUser];
  };

  const buildCatalog = async (): Promise<WebCatalogPayload> => {
    const locale = syncedState.locale || 'zh-CN';
    const disabled = new Set(syncedState.disabledExtensionIds ?? []);
    const entries = await scanEntriesOnDemand();
    const apps: CatalogAppItem[] = [];
    const activityBar: CatalogActivityBarItem[] = [];
    const extensions: CatalogExtensionItem[] = [];

    for (const entry of entries) {
      if (!entry.manifestRaw) continue;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(entry.manifestRaw) as Record<string, unknown>;
      } catch {
        continue;
      }
      const extId = typeof parsed.id === 'string' ? parsed.id.trim() : '';
      if (!extId) continue;

      const isEnabled = !disabled.has(extId);
      const bundles = parseI18nBundles(entry.i18nFiles);
      const extName = resolveLocalized(parsed.name, bundles, locale, extId);
      const extDesc = resolveLocalized(parsed.description, bundles, locale, '');
      const extCategory = typeof parsed.category === 'string' ? parsed.category : 'utilities';
      const extIcon = typeof parsed.icon === 'string' ? parsed.icon : 'Blocks';
      const extVersion = typeof parsed.version === 'string' ? parsed.version : '1.0.0';
      const extAuthor =
        typeof parsed.author === 'string'
          ? parsed.author
          : typeof parsed.publisher === 'string'
            ? parsed.publisher
            : 'unknown';
      const extRuntime = typeof parsed.runtime === 'string' ? parsed.runtime : 'js';
      const isSystem = Boolean(parsed.system) || entry.origin === 'system';

      const contributes = parsed.contributes as
        | { apps?: unknown[]; activityBar?: unknown[] }
        | undefined;
      const rawApps = Array.isArray(contributes?.apps) ? contributes.apps : [];

      extensions.push({
        id: extId,
        name: extName,
        description: extDesc,
        version: extVersion,
        author: extAuthor,
        icon: extIcon,
        category: extCategory,
        runtime: extRuntime,
        system: isSystem,
        enabled: isEnabled,
        appCount: rawApps.length,
      });

      if (!isEnabled) continue;

      if (Array.isArray(contributes?.activityBar)) {
        contributes.activityBar.forEach((rawNav, idx) => {
          if (!rawNav || typeof rawNav !== 'object') return;
          const nav = rawNav as Record<string, unknown>;
          const targetId = typeof nav.targetId === 'string' ? nav.targetId.trim() : '';
          if (!targetId) return;
          const actionType = nav.actionType === 'app' ? 'app' : 'view';
          const position = nav.position === 'bottom' ? 'bottom' : 'top';
          const order = typeof nav.order === 'number' && Number.isFinite(nav.order) ? nav.order : 50 + idx;
          activityBar.push({
            id: typeof nav.id === 'string' && nav.id.trim() ? nav.id.trim() : `${extId}.nav.${idx}`,
            title: resolveLocalized(nav.title, bundles, locale, extName),
            icon: typeof nav.icon === 'string' && nav.icon.trim() ? nav.icon.trim() : extIcon,
            order,
            position,
            actionType,
            targetId,
            extensionId: extId,
          });
        });
      }

      if (rawApps.length === 0) continue;

      rawApps.forEach((rawApp, idx) => {
        if (!rawApp || typeof rawApp !== 'object') return;
        const item = rawApp as Record<string, unknown>;
        const rawEntry = typeof item.entry === 'string' ? item.entry.trim().replace(/^\.\//, '').replace(/\/+$/, '') : '';
        if (rawEntry.endsWith('.tsx')) {
          // Built-in React TSX component apps belong to desktop renderer; web portal serves HTML/Vite/remote micro-frontends
          return;
        }
        const remoteUrl = typeof item.remoteUrl === 'string' && isSafeExternalUrl(item.remoteUrl)
          ? item.remoteUrl
          : undefined;

        const normalizedHtmlEntry = rawEntry
          ? /\.(html?|xhtml)$/i.test(rawEntry)
            ? rawEntry
            : `${rawEntry}/index.html`
          : undefined;

        let appUrl: string | undefined;
        let inlineHtml: string | undefined;

        if (!remoteUrl) {
          const candidateEntry =
            (normalizedHtmlEntry && entry.entryFiles[normalizedHtmlEntry] && normalizedHtmlEntry) ||
            (normalizedHtmlEntry && rawEntry && normalizedHtmlEntry) ||
            (entry.entryFiles['dist/index.html'] && 'dist/index.html') ||
            (entry.entryFiles['index.html'] && 'index.html') ||
            undefined;

          if (candidateEntry) {
            const encodedRel = candidateEntry.split('/').map((s) => encodeURIComponent(s)).join('/');
            appUrl = `/app/${entry.origin}/${encodeURIComponent(entry.folderName)}/${encodedRel}`;
          } else if (typeof item.inlineHtml === 'string' && item.inlineHtml.trim()) {
            inlineHtml = injectOboxShim(item.inlineHtml);
          } else {
            return;
          }
        }

        const defaultSize =
          item.defaultSize &&
          typeof item.defaultSize === 'object' &&
          typeof (item.defaultSize as { width?: unknown }).width === 'number' &&
          typeof (item.defaultSize as { height?: unknown }).height === 'number'
            ? {
                width: Number((item.defaultSize as { width: number }).width),
                height: Number((item.defaultSize as { height: number }).height),
              }
            : { width: 880, height: 600 };

        apps.push({
          id: typeof item.id === 'string' ? item.id : `${extId}.app.${idx}`,
          name: resolveLocalized(item.name, bundles, locale, extName),
          shortDescription: resolveLocalized(item.shortDescription, bundles, locale, extDesc),
          icon: typeof item.icon === 'string' ? item.icon : 'AppWindow',
          category: extCategory,
          extensionId: extId,
          defaultSize,
          appUrl,
          remoteUrl,
          inlineHtml,
          i18nBundles: Object.keys(bundles).length > 0 ? bundles : undefined,
        });
      });
    }

    // Drop activityBar app shortcuts whose target micro-app isn't servable in Web mode
    const servableAppIds = new Set(apps.map((a) => a.id));
    const filteredActivityBar = activityBar.filter(
      (item) => item.actionType === 'view' || servableAppIds.has(item.targetId),
    );
    filteredActivityBar.sort((a, b) => a.order - b.order);

    return {
      apps,
      activityBar: filteredActivityBar,
      extensions,
    };
  };

  const ensureNativeCommandReady = async (
    commandId: string,
    args: unknown[],
    callerExtensionId: string,
  ): Promise<unknown> => {
    const argsJson = JSON.stringify(args);
    const direct = await deps.nativeExtManager.invokeCommandById(commandId, argsJson);
    if (direct) {
      if (!direct.ok) throw new Error(direct.error || `Command "${commandId}" failed`);
      return direct.resultJson ? (JSON.parse(direct.resultJson) as unknown) : undefined;
    }

    // Lazily activate a native Rust/Python extension declaring this command in its manifest
    const entries = await scanEntriesOnDemand();
    const disabled = new Set(syncedState.disabledExtensionIds ?? []);
    for (const entry of entries) {
      if (!entry.manifestRaw) continue;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(entry.manifestRaw) as Record<string, unknown>;
      } catch {
        continue;
      }
      const extId = typeof parsed.id === 'string' ? parsed.id.trim() : '';
      const runtime = typeof parsed.runtime === 'string' ? parsed.runtime.trim().toLowerCase() : '';
      if (!extId || disabled.has(extId) || (runtime !== 'rust' && runtime !== 'python')) continue;

      const contributes = parsed.contributes as { commands?: Array<{ command?: string }> } | undefined;
      const declaresCmd =
        (Array.isArray(contributes?.commands) &&
          contributes.commands.some((c) => c?.command === commandId)) ||
        (callerExtensionId && extId === callerExtensionId);
      if (!declaresCmd) continue;

      const contextJson = JSON.stringify({
        extensionId: extId,
        extensionPath: entry.extensionDir,
        dataDir: path.join(entry.extensionDir, 'data'),
        locale: syncedState.locale || 'zh-CN',
        settings: syncedState.settings ?? {},
      });
      const act = await deps.nativeExtManager.activate(
        {
          extensionId: extId,
          folderName: entry.folderName,
          extensionDir: entry.extensionDir,
          runtime,
          entryRel: typeof parsed.main === 'string' ? parsed.main : undefined,
          contextJson,
        },
        -1, // Background web server owner token
      );
      if (!act.ok) continue;

      const invoked = await deps.nativeExtManager.invokeCommand({
        extensionId: extId,
        runtime,
        commandId,
        argsJson,
        contextJson,
      });
      if (!invoked.ok) throw new Error(invoked.error || `Command "${commandId}" failed`);
      return invoked.resultJson ? (JSON.parse(invoked.resultJson) as unknown) : undefined;
    }

    throw new Error(`Command "${commandId}" is not registered in the Electron background host.`);
  };

  const dispatchMainProcessRpc = async (
    extensionId: string,
    method: string,
    args: unknown[],
  ): Promise<unknown> => {
    // 1. SQLite3 database API (strictly confined to extensionId's data/ dir)
    if (method.startsWith('db.')) {
      const safeExtId = extensionId.trim();
      if (!safeExtId) {
        throw new Error('Extension identity is required for SQLite3 database access.');
      }
      switch (method) {
        case 'db.open': {
          const dbName = typeof args[0] === 'string' && args[0].trim() ? args[0].trim() : 'data.db';
          const info = deps.sqliteManager.open(safeExtId, dbName);
          return { ok: true, extensionId: safeExtId, dbName, dbPath: info.dbPath, engine: info.engine };
        }
        case 'db.exec':
          return deps.sqliteManager.exec(
            safeExtId,
            String(args[0] ?? ''),
            typeof args[1] === 'string' ? args[1] : undefined,
          );
        case 'db.run':
          return deps.sqliteManager.run(
            safeExtId,
            String(args[0] ?? ''),
            Array.isArray(args[1]) ? args[1] : [],
            typeof args[2] === 'string' ? args[2] : undefined,
          );
        case 'db.query':
          return deps.sqliteManager.query(
            safeExtId,
            String(args[0] ?? ''),
            Array.isArray(args[1]) ? args[1] : [],
            typeof args[2] === 'string' ? args[2] : undefined,
          );
        case 'db.get':
          return deps.sqliteManager.get(
            safeExtId,
            String(args[0] ?? ''),
            Array.isArray(args[1]) ? args[1] : [],
            typeof args[2] === 'string' ? args[2] : undefined,
          );
        case 'db.close':
          return deps.sqliteManager.close(
            safeExtId,
            typeof args[0] === 'string' ? args[0] : undefined,
          );
        default:
          throw new Error(`Unknown DB RPC method: ${method}`);
      }
    }

    // 2. Embedded Python 3.14t + PyO3 + Nuitka + Matplotlib WebAgg
    if (method.startsWith('python.')) {
      switch (method) {
        case 'python.getRuntimeInfo':
          return getPythonRuntimeInfo(deps.app);
        case 'python.exec': {
          const opts = (args[1] && typeof args[1] === 'object' ? args[1] : {}) as Record<string, unknown>;
          return execPythonNative(
            String(args[0] ?? ''),
            {
              globals: opts.globals as Record<string, unknown> | undefined,
              timeoutMs: typeof opts.timeoutMs === 'number' ? opts.timeoutMs : undefined,
              forceNative: typeof opts.forceNative === 'boolean' ? opts.forceNative : undefined,
            },
            deps.app,
          );
        }
        case 'python.callFile':
          return callPythonFileFunction((args[0] ?? {}) as MainPyCallFileOptions, deps.app);
        case 'python.runFile':
          return runPythonFile(
            String(args[0] ?? ''),
            (args[1] ?? {}) as MainPyRunFileOptions,
            deps.app,
          );
        case 'python.compileToPyd':
          return compilePythonToPyd((args[0] ?? {}) as MainPyCompilePydOptions, deps.app);
        case 'python.listPackages':
          return listPythonPackages(deps.app);
        case 'python.installPackage':
          return installPythonPackage(String(args[0] ?? ''), deps.app);
        case 'python.uninstallPackage':
          return uninstallPythonPackage(String(args[0] ?? ''), deps.app);
        case 'python.matplotlib.webaggCommand':
          return invokeMatplotlibWebAgg((args[0] ?? {}) as Record<string, unknown>, deps.app);
        case 'python.matplotlib.renderPng':
          return invokeMatplotlibWebAgg({ op: 'render_png', ...((args[0] as Record<string, unknown>) ?? {}) }, deps.app);
        case 'python.matplotlib.toolbarAction':
          return invokeMatplotlibWebAgg({ op: 'toolbar', action: String(args[0] ?? 'home') }, deps.app);
        case 'python.matplotlib.getToolbarState':
          return invokeMatplotlibWebAgg({ op: 'get_state' }, deps.app);
        case 'python.matplotlib.adjustSubplots':
          return invokeMatplotlibWebAgg({ op: 'subplots', params: args[0] ?? {} }, deps.app);
        case 'python.matplotlib.toggleGrid':
          return invokeMatplotlibWebAgg({ op: 'grid', enabled: Boolean(args[0]) }, deps.app);
        case 'python.matplotlib.exportPngBase64':
          return invokeMatplotlibWebAgg({ op: 'export_png', dpi: typeof args[0] === 'number' ? args[0] : 200 }, deps.app);
        case 'python.matplotlib.dispose':
          return invokeMatplotlibWebAgg({ op: 'dispose' }, deps.app);
        default:
          throw new Error(`Unknown Python RPC method: ${method}`);
      }
    }

    // 3. Proxy-aware Network, Single-Turn AI, Commands, Notifications, Environment & Config
    switch (method) {
      case 'commands.executeCommand': {
        const cmdId = String(args[0] ?? '').trim();
        const cmdArgs = args.slice(1);
        const execOutcome = await executeRegisteredCommand(cmdId, cmdArgs, DEFAULT_COMMAND_TIMEOUT_MS, extensionId);
        if (!execOutcome.ok) {
          throw new Error(execOutcome.error || `Command "${cmdId}" failed`);
        }
        return execOutcome.result;
      }
      case 'net.fetch':
        return proxiedFetch(String(args[0] ?? ''), (args[1] ?? {}) as NetFetchOptions);
      case 'net.getProxyConfig':
        return getProxyConfig();
      case 'ai.chat': {
        const req = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as AiChatRequest;
        return runSingleTurnAiChat({
          prompt: String(req.prompt ?? ''),
          systemPrompt: typeof req.systemPrompt === 'string' ? req.systemPrompt : undefined,
          images: Array.isArray(req.images) ? req.images : undefined,
          model: typeof req.model === 'string' ? req.model : undefined,
          maxTokens: typeof req.maxTokens === 'number' ? req.maxTokens : undefined,
          temperature: typeof req.temperature === 'number' ? req.temperature : undefined,
          contextLength: typeof req.contextLength === 'number' ? req.contextLength : undefined,
        });
      }
      case 'ai.getConfig':
        return getAiPublicConfig();
      case 'ai.listModels':
        return listAiModels();
      case 'window.showNotification': {
        const opts = (args[0] && typeof args[0] === 'object'
          ? args[0]
          : { body: String(args[0] ?? '') }) as Record<string, unknown>;
        return deps.onShowNotification({ ...opts, source: opts.source || extensionId });
      }
      case 'window.closeNotification':
        return deps.onCloseNotification(String(args[0] ?? ''));
      case 'env.getRuntimeInfo':
        return {
          platform: process.platform,
          isElectron: true,
          language: syncedState.locale || 'zh-CN',
        };
      case 'env.clipboard.readText':
        return deps.clipboard.readText();
      case 'env.clipboard.writeText':
        deps.clipboard.writeText(String(args[0] ?? ''));
        return true;
      case 'env.openExternal': {
        const target = String(args[0] ?? '');
        if (!isSafeExternalUrl(target)) return false;
        await deps.shell.openExternal(target);
        return true;
      }
      case 'env.openPath': {
        const targetPath = String(args[0] ?? '').trim();
        if (!targetPath || !fs.existsSync(targetPath)) return { ok: false, error: 'Path does not exist' };
        const errMsg = await deps.shell.openPath(targetPath);
        return errMsg ? { ok: false, error: errMsg } : { ok: true };
      }
      case 'env.showItemInFolder': {
        const targetPath = String(args[0] ?? '').trim();
        if (!targetPath || !fs.existsSync(targetPath)) return false;
        deps.shell.showItemInFolder(targetPath);
        return true;
      }
      case 'env.launchMstsc':
        return launchWindowsMstsc((args[0] ?? {}) as MstscLaunchOptions);
      case 'workspace.getConfig': {
        const section = typeof args[0] === 'string' && args[0] ? args[0] : '';
        const key = String(args[1] ?? '');
        const fullKey = section ? `${section}.${key}` : key;
        if (BLOCKED_SETTING_KEYS.has(fullKey) || fullKey.toLowerCase().includes('apikey')) {
          return undefined;
        }
        return syncedState.settings?.[fullKey];
      }
      case 'workspace.updateConfig': {
        const section = typeof args[0] === 'string' && args[0] ? args[0] : '';
        const key = String(args[1] ?? '');
        const fullKey = section ? `${section}.${key}` : key;
        if (
          !fullKey ||
          BLOCKED_SETTING_KEYS.has(fullKey) ||
          fullKey.toLowerCase().includes('apikey') ||
          fullKey.startsWith('proxy.')
        ) {
          throw new Error(`Updating protected setting "${fullKey}" is not permitted over Web RPC.`);
        }
        syncedState.settings = { ...(syncedState.settings ?? {}), [fullKey]: args[2] };
        deps.onSettingUpdated?.({ action: 'set', key: fullKey, value: args[2] });
        broadcastStateToSse();
        return true;
      }
      default:
        throw new Error(`Unsupported Web RPC method: ${method}`);
    }
  };

  const extractProvidedAuthToken = (req: http.IncomingMessage): string => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.trim()) {
      const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      if (match && match[1]) return match[1].trim();
    }
    const headerToken = req.headers['x-obox-web-token'];
    return typeof headerToken === 'string' ? headerToken.trim() : '';
  };

  const hasValidOriginHeader = (req: http.IncomingMessage): boolean => {
    // Verify Origin matches Host when present (prevents cross-site browser CSRF)
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (typeof origin === 'string' && origin && typeof host === 'string' && host) {
      try {
        const parsedOrigin = new URL(origin);
        if (parsedOrigin.host !== host) return false;
      } catch {
        return false;
      }
    }
    return true;
  };

  const isAuthorizedApiRequest = (req: http.IncomingMessage): boolean => {
    if (!csrfToken) return false;
    const headerToken = req.headers['x-obox-web-token'];
    const provided = typeof headerToken === 'string' ? headerToken.trim() : '';
    if (!provided || !safeTimingEqual(provided, csrfToken)) return false;
    return hasValidOriginHeader(req);
  };

  const isAuthorizedCommandApiRequest = (req: http.IncomingMessage): boolean => {
    const provided = extractProvidedAuthToken(req);
    if (!provided) return false;
    const matchesApiToken = Boolean(commandApiToken && safeTimingEqual(provided, commandApiToken));
    const matchesCsrfToken = Boolean(csrfToken && safeTimingEqual(provided, csrfToken));
    if (!matchesApiToken && !matchesCsrfToken) return false;
    return hasValidOriginHeader(req);
  };

  const listAvailableCommands = async (): Promise<WebServerCommandItem[]> => {
    const merged = new Map<string, WebServerCommandItem>();
    for (const item of syncedState.commands ?? []) {
      if (item && typeof item.command === 'string' && item.command.trim()) {
        merged.set(item.command.trim(), item);
      }
    }

    // Include commands registered in active Node.js sandboxed extensions
    if (deps.nodeSandbox) {
      for (const active of deps.nodeSandbox.listActive()) {
        for (const cmd of active.registeredCommands) {
          if (!merged.has(cmd)) {
            merged.set(cmd, {
              command: cmd,
              extensionId: active.extensionId,
              source: 'extension',
            });
          }
        }
      }
    }

    // Include manifest-declared commands from enabled extensions (for lazy-activated native/JS extensions)
    const disabled = new Set(syncedState.disabledExtensionIds ?? []);
    const locale = syncedState.locale || 'zh-CN';
    try {
      const entries = await scanEntriesOnDemand();
      for (const entry of entries) {
        if (!entry.manifestRaw) continue;
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(entry.manifestRaw) as Record<string, unknown>;
        } catch {
          continue;
        }
        const extId = typeof parsed.id === 'string' ? parsed.id.trim() : '';
        if (!extId || disabled.has(extId)) continue;
        const bundles = parseI18nBundles(entry.i18nFiles);
        const extName = resolveLocalized(parsed.name, bundles, locale, extId);
        const contributes = parsed.contributes as
          | { commands?: Array<{ command?: string; title?: unknown; category?: unknown }> }
          | undefined;
        if (!Array.isArray(contributes?.commands)) continue;
        for (const c of contributes.commands) {
          const cmdId = typeof c?.command === 'string' ? c.command.trim() : '';
          if (!cmdId || merged.has(cmdId)) continue;
          merged.set(cmdId, {
            command: cmdId,
            title: resolveLocalized(c.title, bundles, locale, cmdId),
            category: resolveLocalized(c.category, bundles, locale, extName),
            extensionId: extId,
            source: 'extension',
          });
        }
      }
    } catch {
      // Fall back to synced command list if disk scan fails
    }

    return Array.from(merged.values()).sort((a, b) => a.command.localeCompare(b.command));
  };

  const executeRegisteredCommand = async (
    command: string,
    args: unknown[],
    timeoutMs: number,
    callerExtensionId = '',
  ): Promise<{ ok: boolean; status: number; result?: unknown; error?: string }> => {
    const cleanCmd = command.trim();
    if (!cleanCmd || !VALID_COMMAND_ID_RE.test(cleanCmd)) {
      return { ok: false, status: 400, error: `Invalid command identifier: "${command}"` };
    }

    // Special handling for web.stop so the HTTP caller receives a clean 200 JSON response before sockets close
    if (cleanCmd === 'web.stop') {
      setImmediate(() => {
        void stop().catch(() => {});
      });
      return { ok: true, status: 200, result: { stopping: true } };
    }

    // 1. Primary dispatch to Electron main workbench (`obox.commands.executeCommand`),
    //    which covers all built-in obox commands, system extension commands, and activated JS/Rust/Python commands.
    if (deps.onExecuteCommand) {
      try {
        const hostOutcome = await deps.onExecuteCommand(cleanCmd, args, timeoutMs);
        if (hostOutcome.found) {
          if (hostOutcome.ok) {
            return { ok: true, status: 200, result: hostOutcome.result };
          }
          const errMsg = hostOutcome.error || `Command "${cleanCmd}" failed`;
          const isTimeout = /timed?\s*out/i.test(errMsg);
          return { ok: false, status: isTimeout ? 504 : 500, error: errMsg };
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const isTimeout = /timed?\s*out/i.test(errMsg);
        return { ok: false, status: isTimeout ? 504 : 500, error: errMsg };
      }
    }

    // 2. Fallback to active main-process Node.js sandboxed extensions (works even if main window is hidden/closed)
    if (deps.nodeSandbox) {
      const owner = deps.nodeSandbox
        .listActive()
        .find((item) => item.registeredCommands.includes(cleanCmd));
      if (owner) {
        const sandboxOutcome = await deps.nodeSandbox.invokeCommand(owner.extensionId, cleanCmd, args);
        if (sandboxOutcome.ok) {
          return { ok: true, status: 200, result: sandboxOutcome.result };
        }
        const errMsg = sandboxOutcome.error || `Command "${cleanCmd}" failed`;
        const isTimeout = /timed?\s*out/i.test(errMsg);
        return { ok: false, status: isTimeout ? 504 : 500, error: errMsg };
      }
    }

    // 3. Fallback to native Rust / Python extensions (with lazy activation by manifest command declaration)
    try {
      const nativeResult = await ensureNativeCommandReady(cleanCmd, args, callerExtensionId);
      return { ok: true, status: 200, result: nativeResult };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const notFound = /is not registered/i.test(msg);
      return {
        ok: false,
        status: notFound ? 404 : 500,
        error: msg,
      };
    }
  };

  const handleStaticAppAsset = (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    pathname: string,
  ): void => {
    const method = (req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed');
      return;
    }

    // Expected: /app/<origin>/<folderName>/<relPath...>
    const rawSegments = pathname.slice('/app/'.length).split('/');
    if (rawSegments.length < 2) {
      sendText(res, 404, 'Not Found');
      return;
    }

    const [origin, encodedFolder, ...encodedRel] = rawSegments;
    let folderName = '';
    let relSegments: string[] = [];
    try {
      folderName = decodeURIComponent(encodedFolder);
      relSegments = encodedRel.map((seg) => decodeURIComponent(seg)).filter((seg) => seg.length > 0);
    } catch {
      sendText(res, 400, 'Bad Request');
      return;
    }

    if (!folderName || folderName.includes('..') || folderName.includes('/') || folderName.includes('\\')) {
      sendText(res, 403, 'Forbidden');
      return;
    }

    if (relSegments.length === 0) relSegments = ['index.html'];

    // Strictly block `<extensionDir>/data/` and `<extensionDir>/storage/` (DBs, caches, private runtime files)
    const firstSeg = relSegments[0].toLowerCase();
    if (
      firstSeg === 'data' ||
      firstSeg === 'storage' ||
      relSegments.some((seg) => seg === '..' || seg === '.' || seg.includes('\0'))
    ) {
      sendText(res, 403, 'Forbidden');
      return;
    }

    const baseRoot =
      origin === 'system'
        ? deps.systemExtensionsDir
        : origin === 'user'
          ? deps.getUserExtensionsDir()
          : undefined;
    if (!baseRoot) {
      sendText(res, 404, 'Not Found');
      return;
    }

    const resolvedBase = path.resolve(baseRoot);
    const extDir = path.resolve(resolvedBase, folderName);
    if (extDir === resolvedBase || !extDir.startsWith(`${resolvedBase}${path.sep}`)) {
      sendText(res, 403, 'Forbidden');
      return;
    }

    let filePath = path.resolve(extDir, ...relSegments);
    if (filePath !== extDir && !filePath.startsWith(`${extDir}${path.sep}`)) {
      sendText(res, 403, 'Forbidden');
      return;
    }

    try {
      if (!fs.existsSync(filePath)) {
        sendText(res, 404, 'Not Found');
        return;
      }
      let st = fs.statSync(filePath);
      if (st.isDirectory()) {
        const dirIndex = path.join(filePath, 'index.html');
        if (!fs.existsSync(dirIndex) || !fs.statSync(dirIndex).isFile()) {
          sendText(res, 404, 'Not Found');
          return;
        }
        filePath = dirIndex;
        st = fs.statSync(filePath);
      }
      if (!st.isFile()) {
        sendText(res, 404, 'Not Found');
        return;
      }

      const realExtDir = fs.realpathSync(extDir);
      const realFilePath = fs.realpathSync(filePath);
      if (!realFilePath.startsWith(`${realExtDir}${path.sep}`)) {
        sendText(res, 403, 'Forbidden');
        return;
      }

      const ext = path.extname(realFilePath).toLowerCase();
      const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';

      if (ext === '.html' || ext === '.htm') {
        const rawHtml = fs.readFileSync(realFilePath, 'utf-8');
        const finalHtml = injectOboxShim(rewriteViteHtmlAssets(rawHtml));
        const body = Buffer.from(finalHtml, 'utf-8');
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': String(body.byteLength),
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        if (method === 'HEAD') res.end();
        else res.end(body);
        return;
      }

      // Stream static files directly from disk for minimal RAM usage
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': String(st.size),
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      if (method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(realFilePath);
      stream.on('error', () => {
        if (!res.headersSent) sendText(res, 500, 'Read Error');
        else res.destroy();
      });
      stream.pipe(res);
    } catch {
      sendText(res, 500, 'Internal Error');
    }
  };

  const handleRequest = (req: http.IncomingMessage, res: http.ServerResponse): void => {
    void (async () => {
      const rawUrl = req.url || '/';
      const pathname = rawUrl.split('?')[0];
      const method = (req.method || 'GET').toUpperCase();

      if (pathname === '/' || pathname === '/index.html') {
        if (method !== 'GET' && method !== 'HEAD') {
          sendText(res, 405, 'Method Not Allowed');
          return;
        }
        const html = renderWebPortalHtml({
          csrfToken: csrfToken ?? '',
          locale: syncedState.locale || 'zh-CN',
          fontSize: typeof syncedState.fontSize === 'number' ? syncedState.fontSize : 13,
          glassTint: syncedState.glassTint || 'auto',
          hardwareAccelerationActive: Boolean(syncedState.hardwareAccelerationActive),
          themeType: syncedState.theme?.themeType ?? 'dark',
          themeId: syncedState.theme?.themeId ?? 'obsidian-slate',
          glass: Boolean(syncedState.theme?.glass),
          glassDynamic: syncedState.theme?.glassDynamic !== false,
          glassAdaptive: Boolean(syncedState.theme?.glassAdaptive),
          tokens: syncedState.theme?.tokens ?? {},
          themes: syncedState.themes ?? [],
          glassTintPresets: syncedState.glassTintPresets ?? [],
          i18n: syncedState.i18n ?? {},
          extensionSettingSchemas: syncedState.extensionSettingSchemas ?? [],
          extSummaries: syncedState.extensions ?? [],
          settings: syncedState.settings ?? {},
          serverAddress: status.url || `${status.host}:${status.port}`,
        });
        const body = Buffer.from(html, 'utf-8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': String(body.byteLength),
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'SAMEORIGIN',
        });
        if (method === 'HEAD') res.end();
        else res.end(body);
        return;
      }

      if (pathname.startsWith('/app/')) {
        handleStaticAppAsset(req, res, pathname);
        return;
      }

      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, { ok: true, running: status.running, uptime: Math.round(process.uptime()) });
        return;
      }

      if (pathname === '/api/events' && method === 'GET') {
        if (!csrfToken) {
          sendText(res, 403, 'Forbidden');
          return;
        }
        let queryToken = '';
        try {
          const parsedUrl = new URL(rawUrl, 'http://localhost');
          queryToken = parsedUrl.searchParams.get('token') ?? '';
        } catch {
          queryToken = '';
        }
        const headerToken = typeof req.headers['x-obox-web-token'] === 'string'
          ? req.headers['x-obox-web-token']
          : '';
        const supplied = headerToken || queryToken;
        if (!supplied || !safeTimingEqual(supplied, csrfToken)) {
          sendText(res, 403, 'Forbidden');
          return;
        }
        const origin = req.headers.origin;
        const host = req.headers.host;
        if (typeof origin === 'string' && origin && typeof host === 'string' && host) {
          try {
            if (new URL(origin).host !== host) {
              sendText(res, 403, 'Forbidden');
              return;
            }
          } catch {
            sendText(res, 403, 'Forbidden');
            return;
          }
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
          'X-Content-Type-Options': 'nosniff',
        });
        res.write(`event: state\ndata: ${JSON.stringify(buildPublicStatePayload())}\n\n`);
        sseClients.add(res);
        req.on('close', () => {
          sseClients.delete(res);
        });
        res.on('error', () => {
          sseClients.delete(res);
        });
        return;
      }

      if (pathname === '/api/catalog' && method === 'GET') {
        if (!isAuthorizedApiRequest(req)) {
          sendJson(res, 403, { ok: false, error: 'Forbidden' });
          return;
        }
        try {
          const catalog = await buildCatalog();
          sendJson(res, 200, {
            ok: true,
            ...buildPublicStatePayload(),
            apps: catalog.apps,
            activityBar: catalog.activityBar,
            extensions: catalog.extensions,
          });
        } catch (err) {
          sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
        }
        return;
      }

      if (pathname === '/api/settings' && method === 'POST') {
        if (!isAuthorizedApiRequest(req)) {
          sendJson(res, 403, { ok: false, error: 'Forbidden' });
          return;
        }
        try {
          const body = await readJsonBody(req);
          const rawAction = typeof body.action === 'string' ? body.action : 'set';
          const isBlockedKey = (k: string) =>
            !k ||
            BLOCKED_SETTING_KEYS.has(k) ||
            k.toLowerCase().includes('apikey') ||
            k.toLowerCase().includes('secret');

          if (rawAction === 'resetAll') {
            deps.onSettingUpdated?.({ action: 'resetAll' });
            sendJson(res, 200, { ok: true });
            return;
          }
          if (rawAction === 'reset') {
            const key = typeof body.key === 'string' ? body.key.trim() : '';
            if (isBlockedKey(key)) {
              sendJson(res, 403, { ok: false, error: 'Protected setting key cannot be modified' });
              return;
            }
            deps.onSettingUpdated?.({ action: 'reset', key });
            sendJson(res, 200, { ok: true });
            return;
          }
          if (rawAction === 'replace') {
            const rawSettings =
              body.settings && typeof body.settings === 'object'
                ? (body.settings as Record<string, unknown>)
                : null;
            if (!rawSettings) {
              sendJson(res, 400, { ok: false, error: 'Invalid settings object' });
              return;
            }
            const sanitized = sanitizeSettingsMap(rawSettings);
            syncedState.settings = { ...(syncedState.settings ?? {}), ...sanitized };
            if (typeof sanitized['workbench.locale'] === 'string') {
              syncedState.locale = sanitized['workbench.locale'];
            }
            if (typeof sanitized['workbench.fontSize'] === 'number') {
              syncedState.fontSize = sanitized['workbench.fontSize'];
            }
            if (typeof sanitized['workbench.glassTint'] === 'string') {
              syncedState.glassTint = sanitized['workbench.glassTint'];
            }
            deps.onSettingUpdated?.({ action: 'replace', settings: sanitized });
            broadcastStateToSse();
            sendJson(res, 200, { ok: true, settings: syncedState.settings });
            return;
          }

          // Default: single setting update (`action === 'set'`)
          const key = typeof body.key === 'string' ? body.key.trim() : '';
          if (isBlockedKey(key)) {
            sendJson(res, 403, { ok: false, error: 'Protected setting key cannot be modified' });
            return;
          }
          const value = body.value;
          syncedState.settings = { ...(syncedState.settings ?? {}), [key]: value };
          if (key === 'workbench.locale' && typeof value === 'string') {
            syncedState.locale = value;
          } else if (key === 'workbench.fontSize' && typeof value === 'number') {
            syncedState.fontSize = value;
          } else if (key === 'workbench.glassTint' && typeof value === 'string') {
            syncedState.glassTint = value;
          }
          deps.onSettingUpdated?.({ action: 'set', key, value });
          broadcastStateToSse();
          sendJson(res, 200, { ok: true, settings: syncedState.settings });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
        }
        return;
      }

      if (pathname === '/api/commands' && method === 'GET') {
        if (!commandApiEnabled) {
          sendJson(res, 403, { ok: false, error: 'HTTP Command API is disabled in obox Settings -> Web.' });
          return;
        }
        if (!isAuthorizedCommandApiRequest(req)) {
          sendJson(res, 401, { ok: false, error: 'Unauthorized: provide Authorization: Bearer <token> or X-Obox-Web-Token' });
          return;
        }
        try {
          const commands = await listAvailableCommands();
          sendJson(res, 200, { ok: true, count: commands.length, commands });
        } catch (err) {
          sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
        }
        return;
      }

      if (
        (pathname === '/api/commands/execute' || pathname.startsWith('/api/commands/')) &&
        method === 'POST'
      ) {
        if (!commandApiEnabled) {
          sendJson(res, 403, { ok: false, error: 'HTTP Command API is disabled in obox Settings -> Web.' });
          return;
        }
        if (!isAuthorizedCommandApiRequest(req)) {
          sendJson(res, 401, { ok: false, error: 'Unauthorized: provide Authorization: Bearer <token> or X-Obox-Web-Token' });
          return;
        }
        const startedAt = Date.now();
        try {
          const body = await readJsonBody(req);
          const isPathForm = pathname !== '/api/commands/execute';
          let commandId = '';
          if (isPathForm) {
            try {
              commandId = decodeURIComponent(pathname.slice('/api/commands/'.length)).trim();
            } catch {
              sendJson(res, 400, { ok: false, error: 'Malformed command path encoding' });
              return;
            }
          } else {
            commandId = typeof body.command === 'string' ? body.command.trim() : '';
          }

          if (!commandId || !VALID_COMMAND_ID_RE.test(commandId)) {
            sendJson(res, 400, {
              ok: false,
              error: 'Missing or invalid "command" identifier',
            });
            return;
          }

          let args: unknown[] = [];
          if (body.args !== undefined) {
            if (!Array.isArray(body.args)) {
              sendJson(res, 400, { ok: false, command: commandId, error: '"args" must be a JSON array' });
              return;
            }
            if (body.args.length > MAX_COMMAND_ARGS) {
              sendJson(res, 400, {
                ok: false,
                command: commandId,
                error: `"args" exceeds maximum length of ${MAX_COMMAND_ARGS}`,
              });
              return;
            }
            args = body.args;
          } else if ('arg' in body) {
            args = [body.arg];
          } else if (isPathForm) {
            // Allow passing a direct JSON object payload to POST /api/commands/:command
            const restEntries = Object.entries(body).filter(([k]) => k !== 'timeoutMs');
            if (restEntries.length > 0) {
              args = [Object.fromEntries(restEntries)];
            }
          }

          const rawTimeout = typeof body.timeoutMs === 'number' && Number.isFinite(body.timeoutMs)
            ? Math.trunc(body.timeoutMs)
            : DEFAULT_COMMAND_TIMEOUT_MS;
          const timeoutMs = Math.max(MIN_COMMAND_TIMEOUT_MS, Math.min(MAX_COMMAND_TIMEOUT_MS, rawTimeout));

          const outcome = await executeRegisteredCommand(commandId, args, timeoutMs);
          const durationMs = Date.now() - startedAt;
          if (!res.writableEnded && !res.destroyed) {
            if (outcome.ok) {
              sendJson(res, outcome.status, {
                ok: true,
                command: commandId,
                result: outcome.result,
                durationMs,
              });
            } else {
              sendJson(res, outcome.status, {
                ok: false,
                command: commandId,
                error: outcome.error || 'Command execution failed',
                durationMs,
              });
            }
          }
        } catch (err) {
          if (!res.writableEnded && !res.destroyed) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
              durationMs: Date.now() - startedAt,
            });
          }
        }
        return;
      }

      if (pathname === '/api/rpc' && method === 'POST') {
        if (!isAuthorizedApiRequest(req)) {
          sendJson(res, 403, { ok: false, error: 'Forbidden' });
          return;
        }
        try {
          const body = await readJsonBody(req);
          const extensionId = typeof body.extensionId === 'string' ? body.extensionId : '';
          const rpcMethod = typeof body.method === 'string' ? body.method : '';
          const args = Array.isArray(body.args) ? body.args : [];
          if (!rpcMethod) {
            sendJson(res, 400, { ok: false, error: 'Missing RPC method' });
            return;
          }
          const result = await dispatchMainProcessRpc(extensionId, rpcMethod, args);
          sendJson(res, 200, { ok: true, result });
        } catch (err) {
          sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
        }
        return;
      }

      sendText(res, 404, 'Not Found');
    })();
  };

  const stop = async (): Promise<WebServerStatus> => {
    const prevHost = status.host;
    const prevPort = status.port;
    if (!server) {
      const next: WebServerStatus = {
        state: 'stopped',
        running: false,
        host: prevHost,
        port: prevPort,
        url: null,
        startedAt: null,
        commandApiEnabled,
        apiToken: null,
        commandEndpoint: null,
      };
      emitStatus(next);
      return next;
    }

    const closingServer = server;
    server = null;
    csrfToken = null;
    commandApiToken = null;
    emitStatus({
      ...status,
      state: 'stopping',
      running: false,
      apiToken: null,
      commandEndpoint: null,
      error: undefined,
    });

    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // Ignore SSE close error
      }
    }
    sseClients.clear();

    // Destroy active keep-alive sockets immediately so port & memory release instantaneously
    for (const sock of activeSockets) {
      try {
        sock.destroy();
      } catch {
        // Ignore socket destroy error
      }
    }
    activeSockets.clear();

    await new Promise<void>((resolve) => {
      try {
        closingServer.close(() => resolve());
      } catch {
        resolve();
      }
    });

    const stoppedStatus: WebServerStatus = {
      state: 'stopped',
      running: false,
      host: prevHost,
      port: prevPort,
      url: null,
      startedAt: null,
      commandApiEnabled,
      apiToken: null,
      commandEndpoint: null,
    };
    emitStatus(stoppedStatus);
    deps.onMemoryReclaimHint?.();
    return stoppedStatus;
  };

  const start = async (options?: WebServerStartOptions): Promise<WebServerStatus> => {
    if (typeof options?.commandApiEnabled === 'boolean') {
      commandApiEnabled = options.commandApiEnabled;
    }
    let host: string;
    let port: number;
    try {
      host = validateHost(options?.host ?? status.host);
      port = validatePort(options?.port ?? status.port);
    } catch (err) {
      const errStatus: WebServerStatus = {
        state: 'error',
        running: false,
        host: String(options?.host ?? status.host),
        port: Number(options?.port ?? status.port) || DEFAULT_PORT,
        url: null,
        startedAt: null,
        commandApiEnabled,
        apiToken: null,
        commandEndpoint: null,
        error: err instanceof Error ? err.message : String(err),
      };
      emitStatus(errStatus);
      return errStatus;
    }

    if (server && status.running && status.host === host && status.port === port) {
      if (status.commandApiEnabled !== commandApiEnabled) {
        commandApiToken = commandApiEnabled
          ? commandApiToken || resolveInitialCommandApiToken()
          : null;
        emitStatus({
          ...status,
          commandApiEnabled,
          apiToken: commandApiEnabled ? commandApiToken : null,
          commandEndpoint:
            commandApiEnabled && status.url ? `${status.url}/api/commands/execute` : null,
        });
      }
      return getStatus();
    }
    if (server) {
      await stop();
    }

    emitStatus({
      state: 'starting',
      running: false,
      host,
      port,
      url: null,
      startedAt: null,
      commandApiEnabled,
      apiToken: null,
      commandEndpoint: null,
    });

    const nextServer = http.createServer(handleRequest);
    nextServer.keepAliveTimeout = 5000;
    nextServer.headersTimeout = 10000;
    nextServer.requestTimeout = 120000;

    nextServer.on('connection', (socket: net.Socket) => {
      activeSockets.add(socket);
      socket.once('close', () => {
        activeSockets.delete(socket);
      });
    });

    const nextCsrfToken = crypto.randomBytes(24).toString('hex');
    const nextApiToken = commandApiEnabled ? resolveInitialCommandApiToken() : null;

    return new Promise<WebServerStatus>((resolve) => {
      const onError = (err: NodeJS.ErrnoException) => {
        try {
          nextServer.close();
        } catch {
          // Ignore close error
        }
        const message =
          err.code === 'EADDRINUSE'
            ? `Port ${port} is already in use`
            : err.code === 'EACCES'
              ? `Permission denied binding ${host}:${port}`
              : err.message || 'Failed to start Web server';
        const errStatus: WebServerStatus = {
          state: 'error',
          running: false,
          host,
          port,
          url: null,
          startedAt: null,
          commandApiEnabled,
          apiToken: null,
          commandEndpoint: null,
          error: message,
        };
        emitStatus(errStatus);
        resolve(errStatus);
      };

      nextServer.once('error', onError);
      nextServer.listen(port, host, () => {
        nextServer.removeListener('error', onError);
        nextServer.unref();
        server = nextServer;
        csrfToken = nextCsrfToken;
        commandApiToken = nextApiToken;
        const url = formatServerUrl(host, port);
        const runningStatus: WebServerStatus = {
          state: 'running',
          running: true,
          host,
          port,
          url,
          startedAt: Date.now(),
          commandApiEnabled,
          apiToken: nextApiToken,
          commandEndpoint: commandApiEnabled ? `${url}/api/commands/execute` : null,
        };
        emitStatus(runningStatus);
        resolve(runningStatus);
      });
    });
  };

  const rotateApiToken = (): WebServerStatus => {
    if (!server || !status.running || !commandApiEnabled) {
      return getStatus();
    }
    const nextApiToken = crypto.randomBytes(24).toString('hex');
    commandApiToken = nextApiToken;
    const nextStatus: WebServerStatus = {
      ...status,
      apiToken: nextApiToken,
    };
    emitStatus(nextStatus);
    return nextStatus;
  };

  const toggle = async (options?: WebServerStartOptions): Promise<WebServerStatus> => {
    if (server || status.running || status.state === 'starting') {
      return stop();
    }
    return start(options);
  };

  const dispose = (): void => {
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // Ignore
      }
    }
    sseClients.clear();
    if (server) {
      for (const sock of activeSockets) {
        try {
          sock.destroy();
        } catch {
          // Ignore
        }
      }
      activeSockets.clear();
      try {
        server.close();
      } catch {
        // Ignore
      }
      server = null;
      csrfToken = null;
      commandApiToken = null;
    }
  };

  return {
    getStatus,
    start,
    stop,
    toggle,
    rotateApiToken,
    updateSyncedState,
    dispose,
  };
}

export type WebServerManager = ReturnType<typeof createWebServerManager>;
