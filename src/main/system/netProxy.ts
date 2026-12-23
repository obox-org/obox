/**
 * obox — Zero-Dependency Proxy-Aware Network Engine (HTTP / HTTPS / SOCKS5)
 *
 * Centralizes proxy configuration, Electron Chromium session sync, subprocess env generation
 * (for embedded Python `pip`), and Node.js `http`/`https`/`tls`/`net` requests with full
 * HTTP CONNECT, SOCKS5 (RFC 1928 / RFC 1929), `strictSSL`, and `bypassList` support.
 */

import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';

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
  proxyOverride?: Partial<ProxyConfig>;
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
  try {
    const parsed = new URL(trimmed);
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

  const socket = await new Promise<net.Socket>((resolve, reject) => {
    const sock = net.createConnection({ host: proxyHost, port: proxyPort });
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error(`SOCKS5 proxy connection timed out (${proxyHost}:${proxyPort})`));
    }, timeoutMs);
    sock.once('connect', () => {
      clearTimeout(timer);
      resolve(sock);
    });
    sock.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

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
    const ipVer = net.isIP(targetHost);
    if (ipVer === 4) {
      const octets = targetHost.split('.').map((n) => Number(n) & 0xff);
      addrPayload = Buffer.concat([Buffer.from([0x01]), Buffer.from(octets)]);
    } else {
      const hostBuf = Buffer.from(targetHost, 'utf-8');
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

function openHttpConnectTunnel(
  proxyUrl: URL,
  targetHost: string,
  targetPort: number,
  strictSSL: boolean,
  timeoutMs: number,
): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const isHttpsProxy = proxyUrl.protocol === 'https:';
    const proxyPort = Number(proxyUrl.port) || defaultPortForProtocol(proxyUrl.protocol);
    const headers: Record<string, string> = {
      Host: `${targetHost}:${targetPort}`,
    };
    const proxyAuth = buildProxyAuthHeader(proxyUrl);
    if (proxyAuth) headers['Proxy-Authorization'] = proxyAuth;

    const reqFn = isHttpsProxy ? https.request : http.request;
    const connectReq = reqFn({
      host: proxyUrl.hostname,
      port: proxyPort,
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
      headers,
      timeout: timeoutMs,
      ...(isHttpsProxy ? { rejectUnauthorized: strictSSL } : {}),
    });

    connectReq.once('connect', (res, socket, head) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`HTTP proxy CONNECT rejected with status ${res.statusCode}`));
        return;
      }
      if (head && head.length > 0) {
        socket.unshift(head);
      }
      resolve(socket);
    });
    connectReq.once('timeout', () => {
      connectReq.destroy(new Error(`HTTP proxy CONNECT timed out after ${timeoutMs}ms`));
    });
    connectReq.once('error', reject);
    connectReq.end();
  });
}

function executeSingleRequest(
  targetUrl: URL,
  options: NetFetchOptions,
  cfg: ProxyConfig,
): Promise<{
  status: number;
  statusText: string;
  headers: Record<string, string>;
  buffer: Buffer;
  proxied: boolean;
}> {
  const timeoutMs = Math.max(1000, Math.min(options.timeoutMs ?? 60_000, 300_000));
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

  let bodyBuf: Buffer | undefined;
  if (options.body !== undefined) {
    bodyBuf =
      options.body instanceof Uint8Array
        ? Buffer.from(options.body.buffer, options.body.byteOffset, options.body.byteLength)
        : Buffer.from(String(options.body), 'utf-8');
    if (!Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-length')) {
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
      const req = reqModule.request(reqOptions, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const headersOut: Record<string, string> = {};
          for (const [hk, hv] of Object.entries(res.headers)) {
            if (Array.isArray(hv)) headersOut[hk] = hv.join(', ');
            else if (typeof hv === 'string') headersOut[hk] = hv;
          }
          resolve({
            status: res.statusCode ?? 0,
            statusText: res.statusMessage ?? '',
            headers: headersOut,
            buffer: Buffer.concat(chunks),
            proxied,
          });
        });
        res.on('error', reject);
      });

      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
      });
      req.on('error', reject);
      if (bodyBuf) req.write(bodyBuf);
      req.end();
    });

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
    return openSocks5Tunnel(proxyUrl, targetUrl.hostname, targetPort, timeoutMs).then((rawSock) => {
      if (isHttpsTarget) {
        const tlsSock = tls.connect({
          socket: rawSock,
          servername: targetUrl.hostname,
          rejectUnauthorized: cfg.strictSSL,
        });
        return runWithHttpRequest(
          https,
          {
            protocol: 'https:',
            hostname: targetUrl.hostname,
            port: targetPort,
            path: `${targetUrl.pathname}${targetUrl.search}`,
            method,
            headers: reqHeaders,
            createConnection: () => tlsSock,
            agent: false,
          },
          true,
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
          createConnection: () => rawSock,
          agent: false,
        },
        true,
      );
    });
  }

  // Case 3: HTTP / HTTPS proxy
  if (!isHttpsTarget) {
    const proxyPort = Number(proxyUrl.port) || defaultPortForProtocol(proxyUrl.protocol);
    const proxyAuth = buildProxyAuthHeader(proxyUrl);
    const headersWithProxy: Record<string, string> = {
      Host: targetUrl.host,
      ...reqHeaders,
      ...(proxyAuth ? { 'Proxy-Authorization': proxyAuth } : {}),
    };
    const reqModule = proxyUrl.protocol === 'https:' ? https : http;
    return runWithHttpRequest(
      reqModule,
      {
        protocol: proxyUrl.protocol,
        hostname: proxyUrl.hostname,
        port: proxyPort,
        path: targetUrl.toString(),
        method,
        headers: headersWithProxy,
        ...(proxyUrl.protocol === 'https:' ? { rejectUnauthorized: cfg.strictSSL } : {}),
      },
      true,
    );
  }

  // HTTPS target over HTTP/HTTPS proxy -> CONNECT tunnel + TLS upgrade
  return openHttpConnectTunnel(
    proxyUrl,
    targetUrl.hostname,
    targetPort,
    cfg.strictSSL,
    timeoutMs,
  ).then((tunnelSock) => {
    const tlsSock = tls.connect({
      socket: tunnelSock,
      servername: targetUrl.hostname,
      rejectUnauthorized: cfg.strictSSL,
    });
    return runWithHttpRequest(
      https,
      {
        protocol: 'https:',
        hostname: targetUrl.hostname,
        port: targetPort,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers: reqHeaders,
        createConnection: () => tlsSock,
        agent: false,
      },
      true,
    );
  });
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

export async function testProxyConnection(
  overrideConfig?: Partial<ProxyConfig>,
  targetUrl = 'https://api.github.com',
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

  const started = Date.now();
  const res = await proxiedFetch(targetUrl, {
    method: 'HEAD',
    headers: { 'User-Agent': 'obox-proxy-check/1.0' },
    timeoutMs: 10_000,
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
