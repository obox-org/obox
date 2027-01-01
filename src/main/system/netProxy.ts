/**
 * obox — Zero-Dependency Proxy-Aware Network Engine (HTTP / HTTPS / SOCKS5)
 *
 * Centralizes proxy configuration, Electron Chromium session sync, subprocess env generation
 * (for embedded Python `pip`), and Node.js `http`/`https`/`tls`/`net` requests with full
 * HTTP CONNECT, SOCKS5 (RFC 1928 / RFC 1929), `strictSSL`, and `bypassList` support.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';

import type { PermissionManager } from './permissionManager';
import { OBOX_PERMISSIONS } from './permissionManager';

export interface ProxyConfig {
  enabled: boolean;
  url: string;
  strictSSL: boolean;
  bypassList: string;
}

export interface NetFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  timeoutMs?: number;
  responseType?: 'text' | 'json' | 'base64';
  maxRedirects?: number;
  maxResponseBytes?: number;
  proxyOverride?: Partial<ProxyConfig>;
  extensionId?: string;
  permissionManager?: PermissionManager;
}

export interface NetFetchResponse {
  ok: boolean;
  status: number;
  statusText: string;
  url: string;
  headers: Record<string, string>;
  body: string;
  proxied: boolean;
  error?: string;
}

export interface NetDownloadProgress {
  downloadId: string;
  url: string;
  fileName: string;
  bytesReceived: number;
  totalBytes: number;
  percent: number;
}

export interface NetDownloadOptions {
  downloadId?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRedirects?: number;
  maxDownloadBytes?: number;
  expectedSha256?: string;
  proxyOverride?: Partial<ProxyConfig>;
  extensionId?: string;
  permissionManager?: PermissionManager;
  onProgress?: (progress: NetDownloadProgress) => void;
}

export interface NetDownloadResult {
  ok: boolean;
  status: number;
  url: string;
  filePath: string;
  fileName: string;
  size: number;
  sha256?: string;
  verified?: boolean;
  proxied: boolean;
  error?: string;
}

interface StreamSink {
  onStatus: (status: number, headers: Record<string, string>) => boolean;
  onChunk: (chunk: Buffer) => void;
  onFinish: () => Promise<void>;
  onAbort: () => void;
}

export interface ProxyTestResult {
  ok: boolean;
  proxied: boolean;
  latencyMs: number;
  status?: number;
  message: string;
  error?: string;
}

const DEFAULT_PROXY_CONFIG: ProxyConfig = {
  enabled: false,
  url: '',
  strictSSL: true,
  bypassList: 'localhost,127.0.0.1,::1',
};

let activeProxyConfig: ProxyConfig = { ...DEFAULT_PROXY_CONFIG };

const ALLOWED_PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:']);
const DEFAULT_MAX_RESPONSE_BYTES = 50 * 1024 * 1024; // 50 MiB response safety ceiling
let blockedInternalBridgePort = 0;

/** Registers the active loopback internal host bridge port so extensions can never call it via net.fetch. */
export function setBlockedInternalBridgePort(port: number): void {
  blockedInternalBridgePort = Number.isInteger(port) && port > 0 ? port : 0;
}

export function isLoopbackOrPrivateHost(hostname: string): {
  isLoopback: boolean;
  isPrivate: boolean;
  isMetadata: boolean;
} {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return { isLoopback: false, isPrivate: false, isMetadata: false };

  if (
    clean === 'localhost' ||
    clean.endsWith('.localhost') ||
    clean === '::1' ||
    clean === '0:0:0:0:0:0:0:1' ||
    clean === '0.0.0.0' ||
    clean === '::'
  ) {
    return { isLoopback: true, isPrivate: true, isMetadata: false };
  }

  // IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1, ::ffff:169.254.169.254)
  const v4Mapped = clean.startsWith('::ffff:') ? clean.slice('::ffff:'.length) : clean;
  if (net.isIP(v4Mapped) === 4) {
    const parts = v4Mapped.split('.').map((n) => Number(n));
    const [a, b] = parts;
    if (a === 127 || a === 0) {
      return { isLoopback: true, isPrivate: true, isMetadata: false };
    }
    if (a === 169 && b === 254) {
      return { isLoopback: false, isPrivate: true, isMetadata: true };
    }
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
      return { isLoopback: false, isPrivate: true, isMetadata: false };
    }
    if (a === 100 && b >= 64 && b <= 127) {
      return { isLoopback: false, isPrivate: true, isMetadata: false };
    }
    return { isLoopback: false, isPrivate: false, isMetadata: false };
  }

  if (net.isIP(clean) === 6) {
    if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80')) {
      return { isLoopback: false, isPrivate: true, isMetadata: clean.startsWith('fe80') };
    }
  }

  return { isLoopback: false, isPrivate: false, isMetadata: false };
}

async function assertUrlAllowedForCaller(url: URL, options: NetFetchOptions): Promise<void> {
  const hostStatus = isLoopbackOrPrivateHost(url.hostname);
  const effectivePort = Number(url.port) || defaultPortForProtocol(url.protocol);

  // Unconditionally block access to obox's own internal host bridge port
  if (
    blockedInternalBridgePort > 0 &&
    hostStatus.isLoopback &&
    effectivePort === blockedInternalBridgePort
  ) {
    throw new Error('Blocked network request targeting obox internal host bridge port.');
  }

  // Always block cloud instance metadata endpoints (169.254.x.x / link-local) for extension requests
  if (options.extensionId && hostStatus.isMetadata) {
    throw new Error(`Blocked network request to link-local/metadata address: ${url.hostname}`);
  }

  // Loopback / private LAN destinations require explicit `obox.permission.NET_LOCAL` for extensions
  if (options.extensionId && hostStatus.isPrivate) {
    if (!options.permissionManager) {
      throw new Error(
        `Blocked extension network access to local/private host "${url.hostname}" without NET_LOCAL permission.`,
      );
    }
    await options.permissionManager.enforcePermission(
      options.extensionId,
      OBOX_PERMISSIONS.NET_LOCAL,
      { target: `${url.hostname}:${effectivePort}` },
    );
  }
}

export function normalizeProxyConfig(input?: Partial<ProxyConfig> | null): ProxyConfig {
  const raw = input ?? {};
  return {
    enabled: Boolean(raw.enabled),
    url: typeof raw.url === 'string' ? raw.url.trim() : activeProxyConfig.url,
    strictSSL: typeof raw.strictSSL === 'boolean' ? raw.strictSSL : true,
    bypassList:
      typeof raw.bypassList === 'string' ? raw.bypassList.trim() : DEFAULT_PROXY_CONFIG.bypassList,
  };
}

export function getProxyConfig(): ProxyConfig {
  return { ...activeProxyConfig };
}

export function parseProxyUrl(rawUrl: string): URL | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (!ALLOWED_PROXY_PROTOCOLS.has(parsed.protocol)) return null;
    if (!parsed.hostname) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setProxyConfig(
  patch: Partial<ProxyConfig>,
  session?: { setProxy?: (config: Record<string, unknown>) => Promise<void> },
): ProxyConfig {
  activeProxyConfig = normalizeProxyConfig({ ...activeProxyConfig, ...patch });
  if (session?.setProxy) {
    void syncElectronSessionProxy(session, activeProxyConfig);
  }
  return getProxyConfig();
}

export async function syncElectronSessionProxy(
  session: { setProxy?: (config: Record<string, unknown>) => Promise<void> },
  cfg: ProxyConfig = activeProxyConfig,
): Promise<void> {
  if (!session.setProxy) return;
  try {
    if (!cfg.enabled || !cfg.url) {
      await session.setProxy({ mode: 'system' });
      return;
    }
    const parsed = parseProxyUrl(cfg.url);
    if (!parsed) {
      await session.setProxy({ mode: 'direct' });
      return;
    }
    const scheme = parsed.protocol === 'socks5h:' ? 'socks5' : parsed.protocol.replace(/:$/, '');
    const port = parsed.port || (scheme === 'https' ? '443' : scheme === 'socks5' ? '1080' : '80');
    const proxyRules = `${scheme}://${parsed.hostname}:${port}`;
    const proxyBypassRules = cfg.bypassList
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(',');
    await session.setProxy({
      mode: 'fixed_servers',
      proxyRules,
      proxyBypassRules: proxyBypassRules || '<local>',
    });
  } catch {
    // Ignore session proxy sync error during startup/shutdown
  }
}

export function parseBypassPatterns(bypassList: string): string[] {
  return bypassList
    .split(/[\n,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function shouldBypassProxy(hostname: string, port: string, bypassList: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const hostWithPort = port ? `${host}:${port}` : host;
  const patterns = parseBypassPatterns(bypassList);

  for (const pat of patterns) {
    if (pat === '*') return true;
    if (pat === '<local>') {
      if (!host.includes('.') || host === 'localhost' || host === '127.0.0.1' || host === '::1') {
        return true;
      }
      continue;
    }
    const cleanPat = pat.replace(/^\[|\]$/g, '');
    if (cleanPat === host || cleanPat === hostWithPort) return true;
    if (cleanPat.startsWith('*.')) {
      const suffix = cleanPat.slice(1); // `.example.com`
      if (host.endsWith(suffix) || host === suffix.slice(1)) return true;
    } else if (cleanPat.startsWith('.')) {
      if (host.endsWith(cleanPat) || host === cleanPat.slice(1)) return true;
    }
  }
  return false;
}

export function getProxyEnvForSubprocess(cfg: ProxyConfig = activeProxyConfig): Record<string, string> {
  const env: Record<string, string> = {};
  if (!cfg.enabled || !cfg.url) return env;
  const parsed = parseProxyUrl(cfg.url);
  if (!parsed) return env;

  const proxyStr = parsed.toString().replace(/\/$/, '');
  env.HTTP_PROXY = proxyStr;
  env.HTTPS_PROXY = proxyStr;
  env.ALL_PROXY = proxyStr;
  env.http_proxy = proxyStr;
  env.https_proxy = proxyStr;
  env.all_proxy = proxyStr;

  const noProxy = parseBypassPatterns(cfg.bypassList)
    .filter((p) => p !== '<local>')
    .join(',');
  if (noProxy) {
    env.NO_PROXY = noProxy;
    env.no_proxy = noProxy;
  }
  return env;
}

function defaultPortForProtocol(protocol: string): number {
  if (protocol === 'https:') return 443;
  if (protocol === 'socks5:' || protocol === 'socks5h:') return 1080;
  return 80;
}

function getCandidateProxyHosts(hostname: string): string[] {
  const clean = hostname.replace(/^\[|\]$/g, '');
  if (clean.toLowerCase() === 'localhost') {
    return ['127.0.0.1', '::1'];
  }
  return [clean];
}

function isTlsProtocolMismatchError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const code = (err as { code?: string } | null)?.code ?? '';
  return (
    /wrong version number|packet length too long|http request|unknown protocol|ssl3_get_record|disconnected before secure tls connection/i.test(
      msg,
    ) ||
    code === 'EPROTO' ||
    code === 'ERR_SSL_WRONG_VERSION_NUMBER' ||
    code === 'ERR_SSL_HTTP_REQUEST' ||
    code === 'ERR_SSL_PACKET_LENGTH_TOO_LONG'
  );
}

function isConnectionRefusedError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code ?? '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return code === 'ECONNREFUSED' || /ECONNREFUSED/i.test(msg);
}

function connectTcpWithFallback(
  hostname: string,
  port: number,
  timeoutMs: number,
  label: string,
): Promise<net.Socket> {
  const hosts = getCandidateProxyHosts(hostname);
  const tryHost = (idx: number): Promise<net.Socket> =>
    new Promise<net.Socket>((resolve, reject) => {
      const host = hosts[idx];
      let settled = false;
      const sock = net.createConnection({ host, port });
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        sock.destroy();
        reject(new Error(`${label} timed out (${host}:${port})`));
      }, timeoutMs);
      sock.once('connect', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(sock);
      });
      sock.once('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        sock.destroy();
        if (idx + 1 < hosts.length && isConnectionRefusedError(err)) {
          tryHost(idx + 1).then(resolve, reject);
          return;
        }
        reject(err);
      });
    });

  return tryHost(0);
}

function readExactBytes(socket: net.Socket, count: number, timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let received = 0;

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('SOCKS5 handshake timed out'));
    }, timeoutMs);

    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };

    const onClose = () => {
      cleanup();
      reject(new Error('SOCKS5 connection closed unexpectedly'));
    };

    const onData = (chunk: Buffer) => {
      chunks.push(chunk);
      received += chunk.length;
      if (received >= count) {
        const merged = Buffer.concat(chunks);
        const exact = merged.subarray(0, count);
        const leftover = merged.subarray(count);
        cleanup();
        if (leftover.length > 0) {
          socket.unshift(leftover);
        }
        resolve(exact);
      }
    };

    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

async function openSocks5Tunnel(
  proxyUrl: URL,
  targetHost: string,
  targetPort: number,
  timeoutMs: number,
): Promise<net.Socket> {
  const proxyHost = proxyUrl.hostname;
  const proxyPort = Number(proxyUrl.port) || 1080;

  const socket = await connectTcpWithFallback(
    proxyHost,
    proxyPort,
    timeoutMs,
    'SOCKS5 proxy connection',
  );

  try {
    const hasAuth = Boolean(proxyUrl.username || proxyUrl.password);
    // Greeting: VER=0x05, NMETHODS, METHODS (0x00 No Auth, optional 0x02 User/Pass)
    const methods = hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]);
    socket.write(methods);

    const greetResp = await readExactBytes(socket, 2, timeoutMs);
    if (greetResp[0] !== 0x05) {
      throw new Error(`Invalid SOCKS5 version reply: ${greetResp[0]}`);
    }
    const chosenMethod = greetResp[1];
    if (chosenMethod === 0xff) {
      throw new Error('SOCKS5 proxy rejected authentication methods');
    }

    if (chosenMethod === 0x02) {
      const userBuf = Buffer.from(decodeURIComponent(proxyUrl.username || ''), 'utf-8');
      const passBuf = Buffer.from(decodeURIComponent(proxyUrl.password || ''), 'utf-8');
      if (userBuf.length > 255 || passBuf.length > 255) {
        throw new Error('SOCKS5 credentials exceed 255 bytes');
      }
      const authReq = Buffer.concat([
        Buffer.from([0x01, userBuf.length]),
        userBuf,
        Buffer.from([passBuf.length]),
        passBuf,
      ]);
      socket.write(authReq);
      const authResp = await readExactBytes(socket, 2, timeoutMs);
      if (authResp[1] !== 0x00) {
        throw new Error('SOCKS5 proxy authentication failed');
      }
    }

    // CONNECT request: VER=0x05, CMD=0x01 (CONNECT), RSV=0x00, ATYP, DST.ADDR, DST.PORT
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort, 0);

    let addrPayload: Buffer;
    const cleanTargetHost = targetHost.replace(/^\[|\]$/g, '');
    const ipVer = net.isIP(cleanTargetHost);
    if (ipVer === 4) {
      const octets = cleanTargetHost.split('.').map((n) => Number(n) & 0xff);
      addrPayload = Buffer.concat([Buffer.from([0x01]), Buffer.from(octets)]);
    } else {
      const hostBuf = Buffer.from(cleanTargetHost, 'utf-8');
      if (hostBuf.length > 255) {
        throw new Error('Target hostname too long for SOCKS5');
      }
      addrPayload = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf]);
    }

    const connectReq = Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addrPayload, portBuf]);
    socket.write(connectReq);

    const head = await readExactBytes(socket, 4, timeoutMs);
    if (head[0] !== 0x05) {
      throw new Error('Malformed SOCKS5 CONNECT response');
    }
    if (head[1] !== 0x00) {
      throw new Error(`SOCKS5 CONNECT failed with reply code 0x${head[1].toString(16)}`);
    }

    const atyp = head[3];
    if (atyp === 0x01) {
      await readExactBytes(socket, 4 + 2, timeoutMs);
    } else if (atyp === 0x03) {
      const lenBuf = await readExactBytes(socket, 1, timeoutMs);
      await readExactBytes(socket, lenBuf[0] + 2, timeoutMs);
    } else if (atyp === 0x04) {
      await readExactBytes(socket, 16 + 2, timeoutMs);
    } else {
      throw new Error(`Unsupported SOCKS5 address type: ${atyp}`);
    }

    return socket;
  } catch (err) {
    socket.destroy();
    throw err;
  }
}

function buildProxyAuthHeader(proxyUrl: URL): string | undefined {
  if (!proxyUrl.username && !proxyUrl.password) return undefined;
  const creds = `${decodeURIComponent(proxyUrl.username)}:${decodeURIComponent(proxyUrl.password)}`;
  return `Basic ${Buffer.from(creds, 'utf-8').toString('base64')}`;
}

function openHttpConnectTunnelOnce(
  proxyHost: string,
  proxyPort: number,
  isHttpsProxy: boolean,
  proxyAuth: string | undefined,
  targetHost: string,
  targetPort: number,
  strictSSL: boolean,
  timeoutMs: number,
): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const authority = `${targetHost}:${targetPort}`;
    const headers: Record<string, string> = {
      Host: authority,
      'Proxy-Connection': 'Keep-Alive',
    };
    if (proxyAuth) headers['Proxy-Authorization'] = proxyAuth;

    const reqFn = isHttpsProxy ? https.request : http.request;
    const connectReq = reqFn({
      host: proxyHost,
      port: proxyPort,
      method: 'CONNECT',
      path: authority,
      headers,
      agent: false,
      ...(isHttpsProxy ? { rejectUnauthorized: strictSSL } : {}),
    });

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      connectReq.destroy();
      reject(err);
    };

    const timer = setTimeout(() => {
      finishReject(new Error(`HTTP proxy CONNECT timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    connectReq.once('connect', (res, socket, head) => {
      if (settled) {
        socket.destroy();
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(
          new Error(
            `HTTP proxy CONNECT rejected with status ${res.statusCode ?? 'unknown'}${
              res.statusMessage ? ` (${res.statusMessage})` : ''
            }`,
          ),
        );
        return;
      }
      if (head && head.length > 0) {
        socket.unshift(head);
      }
      resolve(socket);
    });

    connectReq.once('response', (res) => {
      res.resume();
      finishReject(
        new Error(
          `HTTP proxy CONNECT rejected with status ${res.statusCode ?? 'unknown'}${
            res.statusMessage ? ` (${res.statusMessage})` : ''
          }`,
        ),
      );
    });

    connectReq.once('error', (err) => {
      finishReject(err instanceof Error ? err : new Error(String(err)));
    });

    connectReq.once('close', () => {
      if (!settled) {
        finishReject(new Error('HTTP proxy closed connection before establishing tunnel'));
      }
    });

    connectReq.end();
  });
}

async function openHttpConnectTunnel(
  proxyUrl: URL,
  targetHost: string,
  targetPort: number,
  strictSSL: boolean,
  timeoutMs: number,
): Promise<net.Socket> {
  const isHttpsProxy = proxyUrl.protocol === 'https:';
  const proxyPort = Number(proxyUrl.port) || defaultPortForProtocol(proxyUrl.protocol);
  const proxyAuth = buildProxyAuthHeader(proxyUrl);
  const hosts = getCandidateProxyHosts(proxyUrl.hostname);

  let lastErr: unknown;
  for (let i = 0; i < hosts.length; i++) {
    const host = hosts[i];
    try {
      return await openHttpConnectTunnelOnce(
        host,
        proxyPort,
        isHttpsProxy,
        proxyAuth,
        targetHost,
        targetPort,
        strictSSL,
        timeoutMs,
      );
    } catch (err) {
      lastErr = err;
      // Many users enter `https://127.0.0.1:7890` for local proxies that actually speak plain HTTP CONNECT
      if (isHttpsProxy && isTlsProtocolMismatchError(err)) {
        return openHttpConnectTunnelOnce(
          host,
          proxyPort,
          false,
          proxyAuth,
          targetHost,
          targetPort,
          strictSSL,
          timeoutMs,
        );
      }
      if (i + 1 < hosts.length && isConnectionRefusedError(err)) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Failed to open HTTP proxy tunnel');
}

async function executeSingleRequest(
  targetUrl: URL,
  options: NetFetchOptions,
  cfg: ProxyConfig,
  streamSink?: StreamSink,
): Promise<{
  status: number;
  statusText: string;
  headers: Record<string, string>;
  buffer: Buffer;
  proxied: boolean;
}> {
  const timeoutMs = Math.max(1000, Math.min(options.timeoutMs ?? 60_000, 600_000));
  const method = (options.method || 'GET').toUpperCase();
  const isHttpsTarget = targetUrl.protocol === 'https:';
  const targetPort = Number(targetUrl.port) || defaultPortForProtocol(targetUrl.protocol);
  const proxyUrl = cfg.enabled ? parseProxyUrl(cfg.url) : null;
  const useProxy = Boolean(
    proxyUrl && !shouldBypassProxy(targetUrl.hostname, targetUrl.port, cfg.bypassList),
  );

  const reqHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(options.headers ?? {})) {
    if (typeof v === 'string') reqHeaders[k] = v;
  }

  const hasHeader = (name: string) =>
    Object.keys(reqHeaders).some((k) => k.toLowerCase() === name.toLowerCase());

  let bodyBuf: Buffer | undefined;
  if (options.body !== undefined) {
    bodyBuf =
      options.body instanceof Uint8Array
        ? Buffer.from(options.body.buffer, options.body.byteOffset, options.body.byteLength)
        : Buffer.from(String(options.body), 'utf-8');
    if (!hasHeader('content-length')) {
      reqHeaders['Content-Length'] = String(bodyBuf.byteLength);
    }
  }

  const runWithHttpRequest = (
    reqModule: typeof http | typeof https,
    reqOptions: http.RequestOptions | https.RequestOptions,
    proxied: boolean,
  ) =>
    new Promise<{
      status: number;
      statusText: string;
      headers: Record<string, string>;
      buffer: Buffer;
      proxied: boolean;
    }>((resolve, reject) => {
      let settled = false;
      const done = (
        err: Error | null,
        val?: {
          status: number;
          statusText: string;
          headers: Record<string, string>;
          buffer: Buffer;
          proxied: boolean;
        },
      ) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve(val!);
      };

      const maxBytes = Math.max(
        1024,
        Math.min(
          options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
          streamSink ? 512 * 1024 * 1024 : 200 * 1024 * 1024,
        ),
      );
      const req = reqModule.request(reqOptions, (res) => {
        const headersOut: Record<string, string> = {};
        for (const [hk, hv] of Object.entries(res.headers)) {
          if (Array.isArray(hv)) headersOut[hk] = hv.join(', ');
          else if (typeof hv === 'string') headersOut[hk] = hv;
        }
        const status = res.statusCode ?? 0;
        const streaming = Boolean(streamSink && streamSink.onStatus(status, headersOut));
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > maxBytes) {
            if (streaming) streamSink?.onAbort();
            req.destroy(new Error(`Response exceeded maximum allowed size (${maxBytes} bytes)`));
            return;
          }
          if (streaming) {
            try {
              streamSink!.onChunk(chunk);
            } catch (writeErr) {
              streamSink?.onAbort();
              req.destroy(writeErr instanceof Error ? writeErr : new Error(String(writeErr)));
            }
          } else {
            chunks.push(chunk);
          }
        });
        res.on('end', () => {
          const finish = async () => {
            if (streaming) {
              await streamSink!.onFinish();
            }
            done(null, {
              status,
              statusText: res.statusMessage ?? '',
              headers: headersOut,
              buffer: streaming ? Buffer.alloc(0) : Buffer.concat(chunks),
              proxied,
            });
          };
          void finish().catch((err) => {
            if (streaming) streamSink?.onAbort();
            done(err instanceof Error ? err : new Error(String(err)));
          });
        });
        res.on('error', (err) => {
          if (streaming) streamSink?.onAbort();
          done(err instanceof Error ? err : new Error(String(err)));
        });
      });

      const timer = setTimeout(() => {
        streamSink?.onAbort();
        req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      req.on('error', (err) => done(err instanceof Error ? err : new Error(String(err))));
      if (bodyBuf) req.write(bodyBuf);
      req.end();
    });

  const sendOverTunnel = async (rawSock: net.Socket): Promise<{
    status: number;
    statusText: string;
    headers: Record<string, string>;
    buffer: Buffer;
    proxied: boolean;
  }> => {
    const tunnelHeaders: Record<string, string> = {
      ...(hasHeader('host') ? {} : { Host: targetUrl.host }),
      ...(hasHeader('connection') ? {} : { Connection: 'close' }),
      ...reqHeaders,
    };

    if (isHttpsTarget) {
      const cleanHost = targetUrl.hostname.replace(/^\[|\]$/g, '');
      const tlsAgent = new https.Agent({ keepAlive: false });
      let tlsSock: tls.TLSSocket | null = null;
      (tlsAgent as unknown as { createConnection: () => tls.TLSSocket }).createConnection = () => {
        tlsSock = tls.connect({
          socket: rawSock,
          rejectUnauthorized: cfg.strictSSL,
          ...(net.isIP(cleanHost) === 0 ? { servername: cleanHost } : {}),
        });
        rawSock.on('error', (err) => {
          if (tlsSock && !tlsSock.destroyed) tlsSock.destroy(err);
        });
        return tlsSock;
      };
      try {
        const result = await runWithHttpRequest(
          https,
          {
            protocol: 'https:',
            hostname: targetUrl.hostname,
            port: targetPort,
            path: `${targetUrl.pathname}${targetUrl.search}`,
            method,
            headers: tunnelHeaders,
            agent: tlsAgent,
          },
          true,
        );
        rawSock.on('error', () => {});
        return result;
      } catch (err) {
        rawSock.on('error', () => {});
        if (tlsSock && !(tlsSock as tls.TLSSocket).destroyed) (tlsSock as tls.TLSSocket).destroy();
        if (!rawSock.destroyed) rawSock.destroy();
        throw err;
      }
    }

    const httpAgent = new http.Agent({ keepAlive: false });
    (httpAgent as unknown as { createConnection: () => net.Socket }).createConnection = () =>
      rawSock;
    try {
      const result = await runWithHttpRequest(
        http,
        {
          protocol: 'http:',
          hostname: targetUrl.hostname,
          port: targetPort,
          path: `${targetUrl.pathname}${targetUrl.search}`,
          method,
          headers: tunnelHeaders,
          agent: httpAgent,
        },
        true,
      );
      rawSock.on('error', () => {});
      return result;
    } catch (err) {
      rawSock.on('error', () => {});
      if (!rawSock.destroyed) rawSock.destroy();
      throw err;
    }
  };

  // Case 1: Direct request (no proxy or bypassed)
  if (!useProxy || !proxyUrl) {
    if (isHttpsTarget) {
      return runWithHttpRequest(
        https,
        {
          protocol: 'https:',
          hostname: targetUrl.hostname,
          port: targetPort,
          path: `${targetUrl.pathname}${targetUrl.search}`,
          method,
          headers: reqHeaders,
          rejectUnauthorized: cfg.strictSSL,
        },
        false,
      );
    }
    return runWithHttpRequest(
      http,
      {
        protocol: 'http:',
        hostname: targetUrl.hostname,
        port: targetPort,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers: reqHeaders,
      },
      false,
    );
  }

  // Case 2: SOCKS5 / SOCKS5h proxy
  if (proxyUrl.protocol === 'socks5:' || proxyUrl.protocol === 'socks5h:') {
    const rawSock = await openSocks5Tunnel(proxyUrl, targetUrl.hostname, targetPort, timeoutMs);
    return sendOverTunnel(rawSock);
  }

  // Case 3: HTTP / HTTPS proxy for plain HTTP target
  if (!isHttpsTarget) {
    const proxyPort = Number(proxyUrl.port) || defaultPortForProtocol(proxyUrl.protocol);
    const proxyAuth = buildProxyAuthHeader(proxyUrl);
    const headersWithProxy: Record<string, string> = {
      Host: targetUrl.host,
      Connection: 'close',
      ...reqHeaders,
      ...(proxyAuth ? { 'Proxy-Authorization': proxyAuth } : {}),
    };
    const isHttpsProxy = proxyUrl.protocol === 'https:';
    const hosts = getCandidateProxyHosts(proxyUrl.hostname);

    let lastErr: unknown;
    for (let i = 0; i < hosts.length; i++) {
      const host = hosts[i];
      try {
        return await runWithHttpRequest(
          isHttpsProxy ? https : http,
          {
            protocol: isHttpsProxy ? 'https:' : 'http:',
            hostname: host,
            port: proxyPort,
            path: targetUrl.toString(),
            method,
            headers: headersWithProxy,
            agent: false,
            ...(isHttpsProxy ? { rejectUnauthorized: cfg.strictSSL } : {}),
          },
          true,
        );
      } catch (err) {
        lastErr = err;
        if (isHttpsProxy && isTlsProtocolMismatchError(err)) {
          return runWithHttpRequest(
            http,
            {
              protocol: 'http:',
              hostname: host,
              port: proxyPort,
              path: targetUrl.toString(),
              method,
              headers: headersWithProxy,
              agent: false,
            },
            true,
          );
        }
        if (i + 1 < hosts.length && isConnectionRefusedError(err)) {
          continue;
        }
        throw err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('HTTP proxy request failed');
  }

  // Case 4: HTTPS target over HTTP/HTTPS proxy -> CONNECT tunnel + TLS upgrade
  const tunnelSock = await openHttpConnectTunnel(
    proxyUrl,
    targetUrl.hostname,
    targetPort,
    cfg.strictSSL,
    timeoutMs,
  );
  return sendOverTunnel(tunnelSock);
}

export async function proxiedFetch(
  rawUrl: string,
  options: NetFetchOptions = {},
): Promise<NetFetchResponse> {
  const cfg = options.proxyOverride
    ? normalizeProxyConfig({ ...activeProxyConfig, ...options.proxyOverride })
    : getProxyConfig();

  let currentUrl: URL;
  try {
    currentUrl = new URL(String(rawUrl || '').trim());
  } catch {
    return {
      ok: false,
      status: 0,
      statusText: 'Invalid URL',
      url: String(rawUrl || ''),
      headers: {},
      body: '',
      proxied: false,
      error: `Invalid URL: ${rawUrl}`,
    };
  }

  if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') {
    return {
      ok: false,
      status: 0,
      statusText: 'Disallowed Protocol',
      url: currentUrl.toString(),
      headers: {},
      body: '',
      proxied: false,
      error: `Unsupported protocol "${currentUrl.protocol}". Only http: and https: are allowed.`,
    };
  }

  const maxRedirects = Math.max(0, Math.min(options.maxRedirects ?? 5, 10));
  let method = (options.method || 'GET').toUpperCase();
  let body = options.body;

  try {
    for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount++) {
      // Enforce internal bridge & private-network policy on initial URL and EVERY redirect hop
      await assertUrlAllowedForCaller(currentUrl, options);

      const res = await executeSingleRequest(currentUrl, { ...options, method, body }, cfg);
      const location = res.headers['location'];
      if (
        location &&
        redirectCount < maxRedirects &&
        (res.status === 301 ||
          res.status === 302 ||
          res.status === 303 ||
          res.status === 307 ||
          res.status === 308)
      ) {
        const nextUrl = new URL(location, currentUrl);
        if (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') {
          throw new Error(`Blocked redirect to disallowed protocol: ${nextUrl.protocol}`);
        }
        currentUrl = nextUrl;
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
          method = 'GET';
          body = undefined;
        }
        continue;
      }

      const encodedBody =
        options.responseType === 'base64'
          ? res.buffer.toString('base64')
          : res.buffer.toString('utf-8');

      return {
        ok: res.status >= 200 && res.status < 300,
        status: res.status,
        statusText: res.statusText,
        url: currentUrl.toString(),
        headers: res.headers,
        body: encodedBody,
        proxied: res.proxied,
      };
    }

    throw new Error(`Exceeded maximum redirects (${maxRedirects})`);
  } catch (err) {
    return {
      ok: false,
      status: 0,
      statusText: 'Network Error',
      url: currentUrl.toString(),
      headers: {},
      body: '',
      proxied: Boolean(cfg.enabled && cfg.url),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function proxiedDownloadFile(
  rawUrl: string,
  destPath: string,
  options: NetDownloadOptions = {},
): Promise<NetDownloadResult> {
  const cfg = options.proxyOverride
    ? normalizeProxyConfig({ ...activeProxyConfig, ...options.proxyOverride })
    : getProxyConfig();

  const resolvedDest = path.resolve(String(destPath || '').trim());
  const fileName = path.basename(resolvedDest);
  const downloadId =
    options.downloadId?.trim() || `dl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  let currentUrl: URL;
  try {
    currentUrl = new URL(String(rawUrl || '').trim());
  } catch {
    return {
      ok: false,
      status: 0,
      url: String(rawUrl || ''),
      filePath: resolvedDest,
      fileName,
      size: 0,
      proxied: false,
      error: `Invalid URL: ${rawUrl}`,
    };
  }

  if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') {
    return {
      ok: false,
      status: 0,
      url: currentUrl.toString(),
      filePath: resolvedDest,
      fileName,
      size: 0,
      proxied: false,
      error: `Unsupported protocol "${currentUrl.protocol}". Only http: and https: are allowed.`,
    };
  }

  await fs.promises.mkdir(path.dirname(resolvedDest), { recursive: true });
  const tempPath = `${resolvedDest}.part-${Date.now()}`;
  const maxRedirects = Math.max(0, Math.min(options.maxRedirects ?? 8, 12));
  const maxDownloadBytes = Math.max(
    1024,
    Math.min(options.maxDownloadBytes ?? 512 * 1024 * 1024, 512 * 1024 * 1024),
  );

  const cleanupTemp = () => {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // ignore
    }
  };

  try {
    for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount++) {
      await assertUrlAllowedForCaller(currentUrl, {
        extensionId: options.extensionId,
        permissionManager: options.permissionManager,
      });

      let writeStream: fs.WriteStream | null = null;
      let hash: crypto.Hash | null = null;
      let bytesReceived = 0;
      let totalBytes = 0;
      let lastProgressAt = 0;
      let streamStarted = false;

      const emitProgress = (force = false) => {
        if (!options.onProgress) return;
        const now = Date.now();
        if (!force && now - lastProgressAt < 120) return;
        lastProgressAt = now;
        const percent =
          totalBytes > 0 ? Math.min(100, Math.round((bytesReceived / totalBytes) * 100)) : 0;
        options.onProgress({
          downloadId,
          url: currentUrl.toString(),
          fileName,
          bytesReceived,
          totalBytes,
          percent,
        });
      };

      const sink: StreamSink = {
        onStatus(status, headers) {
          if (status >= 200 && status < 300) {
            totalBytes = Number(headers['content-length'] ?? 0) || 0;
            writeStream = fs.createWriteStream(tempPath);
            hash = crypto.createHash('sha256');
            streamStarted = true;
            emitProgress(true);
            return true;
          }
          return false;
        },
        onChunk(chunk) {
          bytesReceived += chunk.length;
          hash?.update(chunk);
          writeStream?.write(chunk);
          emitProgress(false);
        },
        async onFinish() {
          if (!writeStream) return;
          const ws = writeStream;
          await new Promise<void>((resolve, reject) => {
            ws.once('error', reject);
            ws.end(() => resolve());
          });
          emitProgress(true);
        },
        onAbort() {
          try {
            writeStream?.destroy();
          } catch {
            // ignore
          }
          writeStream = null;
          cleanupTemp();
        },
      };

      const res = await executeSingleRequest(
        currentUrl,
        {
          method: 'GET',
          headers: {
            'User-Agent': 'obox-downloader/1.0',
            ...options.headers,
          },
          timeoutMs: options.timeoutMs ?? 180_000,
          maxResponseBytes: maxDownloadBytes,
          extensionId: options.extensionId,
          permissionManager: options.permissionManager,
        },
        cfg,
        sink,
      );

      const location = res.headers['location'];
      if (
        location &&
        redirectCount < maxRedirects &&
        (res.status === 301 ||
          res.status === 302 ||
          res.status === 303 ||
          res.status === 307 ||
          res.status === 308)
      ) {
        cleanupTemp();
        const nextUrl = new URL(location, currentUrl);
        if (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') {
          throw new Error(`Blocked redirect to disallowed protocol: ${nextUrl.protocol}`);
        }
        currentUrl = nextUrl;
        continue;
      }

      if (res.status < 200 || res.status >= 300 || !streamStarted) {
        cleanupTemp();
        return {
          ok: false,
          status: res.status,
          url: currentUrl.toString(),
          filePath: resolvedDest,
          fileName,
          size: 0,
          proxied: res.proxied,
          error: `HTTP ${res.status} ${res.statusText || 'Download failed'}`,
        };
      }

      const activeHash = hash as crypto.Hash | null;
      const actualSha256 = activeHash ? activeHash.digest('hex') : '';
      const expected =
        typeof options.expectedSha256 === 'string'
          ? options.expectedSha256.trim().toLowerCase()
          : '';
      if (expected && actualSha256.toLowerCase() !== expected) {
        cleanupTemp();
        return {
          ok: false,
          status: res.status,
          url: currentUrl.toString(),
          filePath: resolvedDest,
          fileName,
          size: bytesReceived,
          sha256: actualSha256,
          verified: false,
          proxied: res.proxied,
          error: `SHA-256 verification failed (expected ${expected.slice(0, 12)}..., got ${actualSha256.slice(0, 12)}...)`,
        };
      }

      await fs.promises.rename(tempPath, resolvedDest);
      return {
        ok: true,
        status: res.status,
        url: currentUrl.toString(),
        filePath: resolvedDest,
        fileName,
        size: bytesReceived,
        sha256: actualSha256,
        verified: expected ? true : undefined,
        proxied: res.proxied,
      };
    }

    cleanupTemp();
    throw new Error(`Exceeded maximum redirects (${maxRedirects})`);
  } catch (err) {
    cleanupTemp();
    return {
      ok: false,
      status: 0,
      url: currentUrl.toString(),
      filePath: resolvedDest,
      fileName,
      size: 0,
      proxied: Boolean(cfg.enabled && cfg.url),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function testProxyConnection(
  overrideConfig?: Partial<ProxyConfig>,
  targetUrl = 'https://www.google.com/generate_204',
): Promise<ProxyTestResult> {
  const cfg = overrideConfig
    ? normalizeProxyConfig({ ...activeProxyConfig, ...overrideConfig })
    : getProxyConfig();

  if (cfg.enabled) {
    const parsed = parseProxyUrl(cfg.url);
    if (!parsed) {
      return {
        ok: false,
        proxied: false,
        latencyMs: 0,
        message: 'Invalid proxy URL',
        error: 'Proxy URL must use http://, https://, socks5://, or socks5h://',
      };
    }
  }

  const trimmedTarget = String(targetUrl || '').trim() || 'https://www.google.com/generate_204';
  const normalizedTarget = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmedTarget)
    ? trimmedTarget
    : `https://${trimmedTarget}`;

  const started = Date.now();
  const res = await proxiedFetch(normalizedTarget, {
    method: 'GET',
    headers: {
      'User-Agent': 'obox-proxy-check/1.0',
      Connection: 'close',
    },
    timeoutMs: 12_000,
    proxyOverride: cfg,
  });
  const latencyMs = Date.now() - started;

  if (res.status > 0) {
    return {
      ok: true,
      proxied: res.proxied,
      latencyMs,
      status: res.status,
      message: res.proxied
        ? `Connected via proxy (${res.status}) in ${latencyMs}ms`
        : `Direct connection succeeded (${res.status}) in ${latencyMs}ms`,
    };
  }

  return {
    ok: false,
    proxied: res.proxied,
    latencyMs,
    message: res.error || 'Proxy connection failed',
    error: res.error || 'Proxy connection failed',
  };
}
