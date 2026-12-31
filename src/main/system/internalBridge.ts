/**
 * obox — Loopback-Only Internal Host Bridge & Vite Extension Asset Server
 *
 * Binds strictly to 127.0.0.1 on an ephemeral port with two scoped capabilities:
 *  1. Native Host RPC (requires per-process `X-Obox-Bridge-Token` header):
 *     `obox.net.fetch`, `obox.net.getProxyConfig`, `obox.ai.chat`, `obox.ai.getConfig`,
 *     `obox.ai.listModels`, `obox.python.listPackages`, `obox.window.showNotification`,
 *     and `obox.window.closeNotification`.
 *  2. Extension Static Asset Server (`/ext-web/<sessionNonce>/<origin>/<folderName>/<relPath>`):
 *     Serves Vite-compiled extension directories (`dist/index.html`, `dist/assets/*.js`,
 *     `dist/assets/*.css`, fonts, images) with strict path confinement, blocking `data/`
 *     access, rewriting Vite root-relative `/assets/` links automatically, and injecting
 *     the `window.obox` sandbox bridge into `.html` documents.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { injectOboxShim } from '../../shared/sandboxShim';
import { getOboxElectronFastAddon } from '../native/oboxElectronFast';
import { getOboxNativeAddon } from '../native/oboxNative';
import {
  callPythonFileFunction,
  compilePythonToPyd,
  listPythonPackages,
  runPythonFile,
  type MainPyCallFileOptions,
  type MainPyCompilePydOptions,
  type MainPyRunFileOptions,
} from '../python/pyRuntime';
import type { ElectronModule } from '../types';
import {
  getAiPublicConfig,
  listAiModels,
  runSingleTurnAiChat,
  type AiChatRequest,
} from './aiService';
import {
  getProxyConfig,
  proxiedFetch,
  setBlockedInternalBridgePort,
  type NetFetchOptions,
} from './netProxy';
import type { FsAuthorizeRequest, FsAuthorizeResult, WorkspaceFsOperation } from './fsGuard';
import {
  OBOX_PERMISSIONS,
  type PermissionGroup,
  type PermissionManager,
  type PermissionMode,
  type PermissionRiskLevel,
} from './permissionManager';

export interface InternalHostBridgeOptions {
  app?: ElectronModule['app'];
  systemExtensionsDir?: string;
  getUserExtensionsDir?: () => string;
  permissionManager?: PermissionManager;
  onShowNotification?: (options: Record<string, unknown>) => Promise<{ ok: boolean; id: string }>;
  onCloseNotification?: (id: string) => boolean;
  onSelectScreenRegion?: (options?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onSetRecordingIndicator?: (options: Record<string, unknown>) => boolean | Promise<boolean>;
  onWriteClipboardImage?: (dataUrl: string) => boolean;
  onShowSaveDialog?: (
    options?: Record<string, unknown>,
  ) => Promise<{ canceled: boolean; filePath?: string }>;
  onAuthorizeFsAccess?: (req: FsAuthorizeRequest) => Promise<FsAuthorizeResult>;
}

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

let bridgeServer: http.Server | null = null;
let bridgeToken: string | null = null;
let extWebNonce: string | null = null;
let bridgePort = 0;
let bridgeOptions: InternalHostBridgeOptions = {};

function readJsonBody(
  req: http.IncomingMessage,
  maxBytes = 25 * 1024 * 1024,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy(new Error('Request payload exceeds maximum size'));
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

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = Buffer.from(JSON.stringify(payload), 'utf-8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.byteLength),
    Connection: 'close',
  });
  res.end(body);
}

function safeTimingEqual(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, 'utf-8');
  const b = Buffer.from(bStr, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isAuthorized(req: http.IncomingMessage): boolean {
  if (!bridgeToken) return false;
  const header = req.headers['x-obox-bridge-token'];
  const provided = typeof header === 'string' ? header : '';
  return safeTimingEqual(provided, bridgeToken);
}

/**
 * Rewrites Vite's default root-relative asset paths (`src="/assets/..."`, `href="/assets/..."`,
 * `href="/vite.svg"`) to relative `./` paths so Vite-compiled extension frontends load all JS,
 * CSS, and media assets cleanly regardless of whether `base: './'` was set in `vite.config`.
 */
function rewriteViteHtmlAssets(html: string): string {
  const electronFast = getOboxElectronFastAddon();
  if (electronFast?.rewriteViteHtmlAssets && !html.includes('/ext-web/')) {
    try {
      return electronFast.rewriteViteHtmlAssets(html, '.');
    } catch {
      // Fall through to obox-napi / JS
    }
  }
  const addon = getOboxNativeAddon();
  if (addon?.rewriteViteHtmlAssets) {
    try {
      return addon.rewriteViteHtmlAssets(html);
    } catch {
      // Fall back to JS implementation
    }
  }
  return html.replace(
    /\b(src|href)=(["'])\/(?!\/|ext-web\/)([^"']*)\2/gi,
    (_match, attr: string, quote: string, target: string) => `${attr}=${quote}./${target}${quote}`,
  );
}

function handleExtensionWebAsset(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
): boolean {
  if (!pathname.startsWith('/ext-web/')) return false;
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return true;
  }

  // Expected: /ext-web/<nonce>/<origin>/<folderName>/<relPath...>
  const rawSegments = pathname.slice('/ext-web/'.length).split('/');
  if (rawSegments.length < 4 || !extWebNonce) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return true;
  }

  const [nonce, origin, encodedFolder, ...encodedRel] = rawSegments;
  if (!safeTimingEqual(nonce, extWebNonce)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return true;
  }

  let folderName = '';
  let relSegments: string[] = [];
  try {
    folderName = decodeURIComponent(encodedFolder);
    relSegments = encodedRel.map((seg) => decodeURIComponent(seg)).filter((seg) => seg.length > 0);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return true;
  }

  if (
    !folderName ||
    folderName.includes('..') ||
    folderName.includes('/') ||
    folderName.includes('\\')
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return true;
  }

  if (relSegments.length === 0) {
    relSegments = ['index.html'];
  }
  // Never expose persistent `<extensionDir>/data/` or `<extensionDir>/storage/` over HTTP
  const firstSegment = relSegments[0].toLowerCase();
  if (
    firstSegment === 'data' ||
    firstSegment === 'storage' ||
    relSegments.some((seg) => seg === '..' || seg === '.' || seg.includes('\0'))
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return true;
  }

  const baseRoot =
    origin === 'system'
      ? bridgeOptions.systemExtensionsDir
      : origin === 'user'
        ? bridgeOptions.getUserExtensionsDir?.()
        : undefined;
  if (!baseRoot) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return true;
  }

  try {
    let realFilePath = '';
    let contentType = 'application/octet-stream';
    let isHtml = false;

    const addon = getOboxNativeAddon();
    if (addon?.resolveConfinedStaticFile) {
      const resolved = addon.resolveConfinedStaticFile(baseRoot, folderName, relSegments);
      if (resolved.status !== 200 || !resolved.realPath) {
        const statusText = resolved.status === 403 ? 'Forbidden' : 'Not Found';
        res.writeHead(resolved.status || 404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(statusText);
        return true;
      }
      realFilePath = resolved.realPath;
      contentType = resolved.contentType;
      isHtml = resolved.isHtml;
    } else {
      const resolvedBase = path.resolve(baseRoot);
      const extDir = path.resolve(resolvedBase, folderName);
      if (extDir === resolvedBase || !extDir.startsWith(`${resolvedBase}${path.sep}`)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return true;
      }

      let filePath = path.resolve(extDir, ...relSegments);
      if (filePath !== extDir && !filePath.startsWith(`${extDir}${path.sep}`)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return true;
      }

      if (!fs.existsSync(filePath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return true;
      }
      let st = fs.statSync(filePath);
      if (st.isDirectory()) {
        const dirIndex = path.join(filePath, 'index.html');
        if (!fs.existsSync(dirIndex) || !fs.statSync(dirIndex).isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return true;
        }
        filePath = dirIndex;
        st = fs.statSync(filePath);
      }
      if (!st.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return true;
      }

      // Verify canonical path does not escape via symlinks
      const realExtDir = fs.realpathSync(extDir);
      realFilePath = fs.realpathSync(filePath);
      if (!realFilePath.startsWith(`${realExtDir}${path.sep}`)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return true;
      }

      const ext = path.extname(realFilePath).toLowerCase();
      contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
      isHtml = ext === '.html' || ext === '.htm';
    }

    if (isHtml) {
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
      return true;
    }

    const data = fs.readFileSync(realFilePath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': String(data.byteLength),
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (method === 'HEAD') res.end();
    else res.end(data);
    return true;
  } catch {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Error');
    return true;
  }
}

export function getExtensionWebBaseUrl(): string | undefined {
  if (!bridgeServer || !extWebNonce || bridgePort <= 0) return undefined;
  return `http://127.0.0.1:${bridgePort}/ext-web/${extWebNonce}`;
}

export function updateInternalHostBridgeOptions(patch: Partial<InternalHostBridgeOptions>): void {
  bridgeOptions = { ...bridgeOptions, ...patch };
}

export async function startInternalHostBridge(
  options?: ElectronModule['app'] | InternalHostBridgeOptions,
): Promise<void> {
  if (options && 'whenReady' in options) {
    bridgeOptions = { ...bridgeOptions, app: options };
  } else if (options) {
    bridgeOptions = { ...bridgeOptions, ...options };
  }
  if (bridgeServer) return;

  bridgeToken = crypto.randomBytes(24).toString('hex');
  extWebNonce = crypto.randomBytes(16).toString('hex');

  const server = http.createServer((req, res) => {
    void (async () => {
      const pathname = (req.url || '/').split('?')[0];

      // 1. Scoped Vite/HTML extension static assets (authenticated by unguessable 128-bit session nonce)
      if (pathname.startsWith('/ext-web/')) {
        handleExtensionWebAsset(req, res, pathname);
        return;
      }

      // 2. Native Rust / Python RPC routes (authenticated by X-Obox-Bridge-Token)
      if (!isAuthorized(req)) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized internal bridge request' });
        return;
      }

      const method = (req.method || 'GET').toUpperCase();

      try {
        if (method === 'GET' && pathname === '/net/proxy-config') {
          sendJson(res, 200, getProxyConfig());
          return;
        }
        if (method === 'POST' && pathname === '/net/fetch') {
          const body = await readJsonBody(req);
          const url = String(body.url ?? '');
          const extId =
            typeof body.extensionId === 'string' && body.extensionId.trim()
              ? body.extensionId.trim()
              : undefined;
          if (extId && bridgeOptions.permissionManager) {
            await bridgeOptions.permissionManager.enforcePermission(
              extId,
              OBOX_PERMISSIONS.NET_ACCESS,
              { target: url },
            );
          }
          const fetchOpts =
            body.options && typeof body.options === 'object'
              ? (body.options as NetFetchOptions)
              : {};
          const result = await proxiedFetch(url, {
            ...fetchOpts,
            extensionId: extId,
            permissionManager: bridgeOptions.permissionManager,
          });
          sendJson(res, 200, result);
          return;
        }
        if (method === 'GET' && pathname === '/ai/config') {
          sendJson(res, 200, getAiPublicConfig());
          return;
        }
        if (method === 'GET' && pathname === '/ai/models') {
          const result = await listAiModels();
          sendJson(res, 200, result);
          return;
        }
        if (method === 'POST' && pathname === '/ai/chat') {
          const body = await readJsonBody(req);
          const extId =
            typeof body.extensionId === 'string' && body.extensionId.trim()
              ? body.extensionId.trim()
              : undefined;
          if (extId && bridgeOptions.permissionManager) {
            await bridgeOptions.permissionManager.enforcePermission(
              extId,
              OBOX_PERMISSIONS.AI_CHAT,
            );
          }
          const reqPayload: AiChatRequest = {
            prompt: String(body.prompt ?? ''),
            systemPrompt: typeof body.systemPrompt === 'string' ? body.systemPrompt : undefined,
            images: Array.isArray(body.images)
              ? (body.images as AiChatRequest['images'])
              : undefined,
            model: typeof body.model === 'string' ? body.model : undefined,
            maxTokens: typeof body.maxTokens === 'number' ? body.maxTokens : undefined,
            temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
            contextLength: typeof body.contextLength === 'number' ? body.contextLength : undefined,
          };
          const result = await runSingleTurnAiChat(reqPayload);
          sendJson(res, 200, result);
          return;
        }
        if (method === 'GET' && pathname === '/python/packages') {
          const result = await listPythonPackages(bridgeOptions.app);
          sendJson(res, 200, result);
          return;
        }
        if (method === 'POST' && pathname === '/python/call-file') {
          const body = await readJsonBody(req);
          const extId =
            typeof body.extensionId === 'string' && body.extensionId.trim()
              ? body.extensionId.trim()
              : undefined;
          if (extId && bridgeOptions.permissionManager) {
            await bridgeOptions.permissionManager.enforcePermission(
              extId,
              OBOX_PERMISSIONS.PYTHON_EXEC,
              { target: String(body.filePath ?? '') },
            );
          }
          const result = await callPythonFileFunction(
            body as unknown as MainPyCallFileOptions,
            bridgeOptions.app,
          );
          sendJson(res, 200, result);
          return;
        }
        if (method === 'POST' && pathname === '/python/run-file') {
          const body = await readJsonBody(req);
          const extId =
            typeof body.extensionId === 'string' && body.extensionId.trim()
              ? body.extensionId.trim()
              : undefined;
          if (extId && bridgeOptions.permissionManager) {
            await bridgeOptions.permissionManager.enforcePermission(
              extId,
              OBOX_PERMISSIONS.PYTHON_EXEC,
              { target: String(body.filePath ?? '') },
            );
          }
          const result = await runPythonFile(
            String(body.filePath ?? ''),
            body as unknown as MainPyRunFileOptions,
            bridgeOptions.app,
          );
          sendJson(res, 200, result);
          return;
        }
        if (method === 'POST' && pathname === '/python/compile-pyd') {
          const body = await readJsonBody(req);
          const extId =
            typeof body.extensionId === 'string' && body.extensionId.trim()
              ? body.extensionId.trim()
              : undefined;
          if (extId && bridgeOptions.permissionManager) {
            await bridgeOptions.permissionManager.enforcePermission(
              extId,
              OBOX_PERMISSIONS.PYTHON_EXEC,
              { target: String(body.sourcePath ?? '') },
            );
          }
          const result = await compilePythonToPyd(
            body as unknown as MainPyCompilePydOptions,
            bridgeOptions.app,
          );
          sendJson(res, 200, result);
          return;
        }
        if (method === 'POST' && pathname === '/notification/show') {
          const body = await readJsonBody(req);
          if (bridgeOptions.onShowNotification) {
            const result = await bridgeOptions.onShowNotification(body);
            sendJson(res, 200, result);
          } else {
            sendJson(res, 200, { ok: false, id: '', error: 'Notification handler unavailable' });
          }
          return;
        }
        if (method === 'POST' && pathname === '/notification/close') {
          const body = await readJsonBody(req);
          const id = String(body.id ?? '');
          const closed = bridgeOptions.onCloseNotification
            ? bridgeOptions.onCloseNotification(id)
            : false;
          sendJson(res, 200, { ok: closed });
          return;
        }
        if (method === 'POST' && pathname === '/env/select-screen-region') {
          const body = await readJsonBody(req);
          if (bridgeOptions.onSelectScreenRegion) {
            const result = await bridgeOptions.onSelectScreenRegion(body);
            sendJson(res, 200, result);
          } else {
            sendJson(res, 200, {
              ok: false,
              canceled: true,
              error: 'Screen region overlay handler unavailable',
            });
          }
          return;
        }
        if (method === 'POST' && pathname === '/env/recording-indicator') {
          const body = await readJsonBody(req);
          const ok = bridgeOptions.onSetRecordingIndicator
            ? await bridgeOptions.onSetRecordingIndicator(body)
            : false;
          sendJson(res, 200, { ok });
          return;
        }
        if (method === 'POST' && pathname === '/env/clipboard-write-image') {
          const body = await readJsonBody(req);
          const dataUrl = String(body.dataUrl ?? body.value ?? '');
          const ok = bridgeOptions.onWriteClipboardImage
            ? bridgeOptions.onWriteClipboardImage(dataUrl)
            : false;
          sendJson(res, 200, { ok });
          return;
        }
        if (method === 'POST' && pathname === '/env/show-save-dialog') {
          const body = await readJsonBody(req);
          const opts =
            body.options && typeof body.options === 'object'
              ? (body.options as Record<string, unknown>)
              : body;
          if (bridgeOptions.onShowSaveDialog) {
            const result = await bridgeOptions.onShowSaveDialog(opts);
            sendJson(res, 200, { ok: true, ...result });
          } else {
            sendJson(res, 200, { ok: false, canceled: true });
          }
          return;
        }
        if (method === 'POST' && pathname === '/fs/authorize') {
          const body = await readJsonBody(req);
          const rawOp = String(body.operation ?? '').trim();
          const validOps = new Set<WorkspaceFsOperation>([
            'readFile',
            'writeFile',
            'writeBase64File',
            'stat',
            'readDirectory',
            'createDirectory',
            'delete',
          ]);
          const operation: WorkspaceFsOperation = validOps.has(rawOp as WorkspaceFsOperation)
            ? (rawOp as WorkspaceFsOperation)
            : 'writeFile';
          if (bridgeOptions.onAuthorizeFsAccess) {
            const result = await bridgeOptions.onAuthorizeFsAccess({
              extensionId: typeof body.extensionId === 'string' ? body.extensionId : undefined,
              operation,
              targetPath: String(body.path ?? body.targetPath ?? ''),
              recursive: Boolean(body.recursive),
            });
            sendJson(res, 200, { ok: result.allowed, ...result });
          } else {
            sendJson(res, 200, {
              ok: false,
              allowed: false,
              error: 'Filesystem authorization guard unavailable',
            });
          }
          return;
        }

        if (method === 'POST' && pathname === '/permissions/check') {
          const body = await readJsonBody(req);
          if (!bridgeOptions.permissionManager) {
            sendJson(res, 200, { ok: false, granted: false, status: 'denied', mode: 'deny' });
            return;
          }
          const result = bridgeOptions.permissionManager.checkPermission(
            String(body.extensionId ?? ''),
            String(body.permission ?? ''),
          );
          sendJson(res, 200, { ok: true, ...result });
          return;
        }
        if (method === 'POST' && pathname === '/permissions/request') {
          const body = await readJsonBody(req);
          if (!bridgeOptions.permissionManager) {
            sendJson(res, 200, { ok: false, granted: false, status: 'denied', mode: 'deny' });
            return;
          }
          const result = await bridgeOptions.permissionManager.requestPermission(
            String(body.extensionId ?? ''),
            String(body.permission ?? ''),
            {
              rationale: typeof body.rationale === 'string' ? body.rationale : undefined,
              target: typeof body.target === 'string' ? body.target : undefined,
            },
          );
          sendJson(res, 200, { ok: true, ...result });
          return;
        }
        if (method === 'POST' && pathname === '/permissions/register') {
          const body = await readJsonBody(req);
          if (!bridgeOptions.permissionManager) {
            sendJson(res, 200, { ok: false, error: 'Permission manager unavailable' });
            return;
          }
          const def = bridgeOptions.permissionManager.registerPermission(
            String(body.extensionId ?? ''),
            {
              id: String(body.id ?? ''),
              name: String(body.name ?? ''),
              nameZh: typeof body.nameZh === 'string' ? body.nameZh : undefined,
              description: typeof body.description === 'string' ? body.description : undefined,
              descriptionZh: typeof body.descriptionZh === 'string' ? body.descriptionZh : undefined,
              group: body.group as PermissionGroup | undefined,
              risk: body.risk as PermissionRiskLevel | undefined,
              defaultMode: body.defaultMode as PermissionMode | undefined,
            },
          );
          sendJson(res, 200, { ok: true, definition: def });
          return;
        }

        sendJson(res, 404, { ok: false, error: `Unknown bridge route: ${method} ${pathname}` });
      } catch (err) {
        sendJson(res, 500, {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })();
  });

  await new Promise<void>((resolve) => {
    server.once('error', () => {
      resolve();
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        bridgePort = addr.port;
        setBlockedInternalBridgePort(addr.port);
        process.env.OBOX_HOST_BRIDGE_URL = `http://127.0.0.1:${addr.port}`;
        process.env.OBOX_HOST_BRIDGE_TOKEN = bridgeToken ?? '';
      }
      server.unref();
      bridgeServer = server;
      resolve();
    });
  });
}

export function disposeInternalHostBridge(): void {
  if (bridgeServer) {
    try {
      bridgeServer.close();
    } catch {
      // Ignore close error on shutdown
    }
    bridgeServer = null;
  }
  setBlockedInternalBridgePort(0);
  bridgeToken = null;
  extWebNonce = null;
  bridgePort = 0;
  bridgeOptions = {};
  delete process.env.OBOX_HOST_BRIDGE_URL;
  delete process.env.OBOX_HOST_BRIDGE_TOKEN;
}
