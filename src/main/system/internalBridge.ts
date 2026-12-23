/**
 * obox — Loopback-Only Internal Host Bridge for Native Rust & Python Extensions
 *
 * Binds strictly to 127.0.0.1 on an ephemeral port with a per-process cryptographic token so
 * native Rust (`obox-ext-host`) and Python (`obox_ext_sdk.py`) extensions can invoke
 * `obox.net.fetch`, `obox.net.getProxyConfig`, `obox.ai.chat`, `obox.ai.getConfig`,
 * `obox.ai.listModels`, and `obox.python.listPackages` through the main process:
 *  - Global proxy settings (HTTP/HTTPS/SOCKS5, strictSSL, bypassList) apply automatically.
 *  - `ai.apiKey` stays strictly inside the main process and is never exposed to extensions.
 */

import crypto from 'node:crypto';
import http from 'node:http';
import { listPythonPackages } from '../python/pyRuntime';
import type { ElectronModule } from '../types';
import {
  getAiPublicConfig,
  listAiModels,
  runSingleTurnAiChat,
  type AiChatRequest,
} from './aiService';
import { getProxyConfig, proxiedFetch, type NetFetchOptions } from './netProxy';

let bridgeServer: http.Server | null = null;
let bridgeToken: string | null = null;

function readJsonBody(req: http.IncomingMessage, maxBytes = 25 * 1024 * 1024): Promise<Record<string, unknown>> {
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

function isAuthorized(req: http.IncomingMessage): boolean {
  if (!bridgeToken) return false;
  const header = req.headers['x-obox-bridge-token'];
  const provided = typeof header === 'string' ? header : '';
  const a = Buffer.from(provided, 'utf-8');
  const b = Buffer.from(bridgeToken, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function startInternalHostBridge(app?: ElectronModule['app']): Promise<void> {
  if (bridgeServer) return;
  bridgeToken = crypto.randomBytes(24).toString('hex');

  const server = http.createServer((req, res) => {
    void (async () => {
      if (!isAuthorized(req)) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized internal bridge request' });
        return;
      }

      const method = (req.method || 'GET').toUpperCase();
      const pathname = (req.url || '/').split('?')[0];

      try {
        if (method === 'GET' && pathname === '/net/proxy-config') {
          sendJson(res, 200, getProxyConfig());
          return;
        }
        if (method === 'POST' && pathname === '/net/fetch') {
          const body = await readJsonBody(req);
          const url = String(body.url ?? '');
          const options =
            body.options && typeof body.options === 'object'
              ? (body.options as NetFetchOptions)
              : {};
          const result = await proxiedFetch(url, options);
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
          const reqPayload: AiChatRequest = {
            prompt: String(body.prompt ?? ''),
            systemPrompt: typeof body.systemPrompt === 'string' ? body.systemPrompt : undefined,
            images: Array.isArray(body.images) ? (body.images as AiChatRequest['images']) : undefined,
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
          const result = await listPythonPackages(app);
          sendJson(res, 200, result);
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
  bridgeToken = null;
  delete process.env.OBOX_HOST_BRIDGE_URL;
  delete process.env.OBOX_HOST_BRIDGE_TOKEN;
}
