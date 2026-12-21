import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface MstscLaunchOptions {
  host: string;
  port?: number;
  username?: string;
  password?: string;
  domain?: string;
  saveCredentials?: boolean;

  // CLI switches & display
  screenMode?: 'fullscreen' | 'windowed';
  fullscreen?: boolean;
  desktopWidth?: number;
  desktopHeight?: number;
  smartSizing?: boolean;
  dynamicResolution?: boolean;
  multimon?: boolean;
  span?: boolean;
  colorDepth?: number;
  desktopScaleFactor?: number;
  displayConnectionBar?: boolean;
  pinConnectionBar?: boolean;

  // Local resources
  audioMode?: number;
  audioCaptureMode?: boolean;
  keyboardHook?: number;
  redirectClipboard?: boolean;
  redirectPrinters?: boolean;
  redirectComPorts?: boolean;
  redirectSmartCards?: boolean;
  redirectPosDevices?: boolean;
  redirectDrives?: string;
  redirectWebAuthn?: boolean;

  // Experience & performance
  compression?: boolean;
  bitmapCache?: boolean;
  allowFontSmoothing?: boolean;
  allowDesktopComposition?: boolean;
  disableWallpaper?: boolean;
  disableFullWindowDrag?: boolean;
  disableMenuAnims?: boolean;
  disableThemes?: boolean;
  autoReconnection?: boolean;
  networkAutoDetect?: boolean;
  connectionType?: number;

  // Security, admin & gateway
  admin?: boolean;
  publicMode?: boolean;
  restrictedAdmin?: boolean;
  remoteGuard?: boolean;
  promptForCredentials?: boolean;
  authenticationLevel?: number;
  enableCredSspSupport?: boolean;
  negotiateSecurityLayer?: boolean;
  gatewayHostname?: string;
  gatewayUsageMethod?: number;
  gatewayCredentialSource?: number;
  gatewayProfileUsageMethod?: number;
  gatewayBypassLocal?: boolean;

  // Alternate shell
  alternateShell?: string;
  shellWorkingDirectory?: string;

  // Extra custom RDP lines (`key:type:value`)
  extraRdpLines?: string;
}

export interface MstscLaunchResult {
  ok: boolean;
  pid?: number;
  address?: string;
  rdpFile?: string;
  error?: string;
}

const VALID_HOST_RE = /^[a-zA-Z0-9._:\[\]-]{1,253}$/;
const VALID_RDP_LINE_RE = /^[a-zA-Z0-9_ .-]{1,64}:[is]:[^\r\n\0]*$/;

function sanitizeRdpValue(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n\0]/g, '')
    .trim();
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' ? Math.trunc(raw) : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function boolInt(raw: unknown, fallback: boolean): number {
  return (typeof raw === 'boolean' ? raw : fallback) ? 1 : 0;
}

function formatFullAddress(host: string, port: number): string {
  const isBareIpv6 = host.includes(':') && !host.startsWith('[');
  const formattedHost = isBareIpv6 ? `[${host}]` : host;
  return port === 3389 ? formattedHost : `${formattedHost}:${port}`;
}

function buildRdpContent(opts: MstscLaunchOptions, host: string, port: number): string {
  const isFullscreen =
    opts.screenMode === 'fullscreen' || (opts.screenMode !== 'windowed' && opts.fullscreen === true);
  const fullAddress = formatFullAddress(host, port);
  const cleanUser = sanitizeRdpValue(opts.username);
  const cleanDomain = sanitizeRdpValue(opts.domain);
  const qualifiedUser =
    cleanDomain && cleanUser && !cleanUser.includes('\\') && !cleanUser.includes('@')
      ? `${cleanDomain}\\${cleanUser}`
      : cleanUser;

  const lines: string[] = [
    `full address:s:${fullAddress}`,
    `server port:i:${port}`,
    `screen mode id:i:${isFullscreen ? 2 : 1}`,
    `desktopwidth:i:${clampInt(opts.desktopWidth, 640, 7680, 1440)}`,
    `desktopheight:i:${clampInt(opts.desktopHeight, 480, 4320, 900)}`,
    `session bpp:i:${[15, 16, 24, 32].includes(Number(opts.colorDepth)) ? Number(opts.colorDepth) : 32}`,
    `smart sizing:i:${boolInt(opts.smartSizing, true)}`,
    `dynamic resolution:i:${boolInt(opts.dynamicResolution, true)}`,
    `use multimon:i:${boolInt(opts.multimon, false)}`,
    `span monitors:i:${boolInt(opts.span, false)}`,
    `displayconnectionbar:i:${boolInt(opts.displayConnectionBar, true)}`,
    `pinconnectionbar:i:${boolInt(opts.pinConnectionBar, false)}`,
    `desktopscalefactor:i:${clampInt(opts.desktopScaleFactor, 100, 500, 100)}`,

    // Local resources
    `audiomode:i:${clampInt(opts.audioMode, 0, 2, 0)}`,
    `audiocapturemode:i:${boolInt(opts.audioCaptureMode, false)}`,
    `keyboardhook:i:${clampInt(opts.keyboardHook, 0, 2, 2)}`,
    `redirectclipboard:i:${boolInt(opts.redirectClipboard, true)}`,
    `redirectprinters:i:${boolInt(opts.redirectPrinters, false)}`,
    `redirectcomports:i:${boolInt(opts.redirectComPorts, false)}`,
    `redirectsmartcards:i:${boolInt(opts.redirectSmartCards, false)}`,
    `redirectposdevices:i:${boolInt(opts.redirectPosDevices, false)}`,
    `redirectwebauthn:i:${boolInt(opts.redirectWebAuthn, true)}`,

    // Experience & performance
    `compression:i:${boolInt(opts.compression, true)}`,
    `bitmapcachepersistenable:i:${boolInt(opts.bitmapCache, true)}`,
    `allow font smoothing:i:${boolInt(opts.allowFontSmoothing, true)}`,
    `allow desktop composition:i:${boolInt(opts.allowDesktopComposition, true)}`,
    `disable wallpaper:i:${boolInt(opts.disableWallpaper, false)}`,
    `disable full window drag:i:${boolInt(opts.disableFullWindowDrag, false)}`,
    `disable menu anims:i:${boolInt(opts.disableMenuAnims, false)}`,
    `disable themes:i:${boolInt(opts.disableThemes, false)}`,
    `autoreconnection enabled:i:${boolInt(opts.autoReconnection, true)}`,
    `networkautodetect:i:${boolInt(opts.networkAutoDetect, true)}`,
    `connection type:i:${clampInt(opts.connectionType, 1, 7, 7)}`,

    // Security & credentials
    `authentication level:i:${clampInt(opts.authenticationLevel, 0, 2, 2)}`,
    `enablecredsspsupport:i:${boolInt(opts.enableCredSspSupport, true)}`,
    `negotiate security layer:i:${boolInt(opts.negotiateSecurityLayer, true)}`,
    `prompt for credentials:i:${boolInt(opts.promptForCredentials, !opts.password)}`,
    `administrative session:i:${boolInt(opts.admin, false)}`,
  ];

  if (qualifiedUser) {
    lines.push(`username:s:${qualifiedUser}`);
  }
  if (cleanDomain) {
    lines.push(`domain:s:${cleanDomain}`);
  }

  const drives = sanitizeRdpValue(opts.redirectDrives);
  if (drives) {
    lines.push(`drivestoredirect:s:${drives}`);
  }

  const gatewayHost = sanitizeRdpValue(opts.gatewayHostname);
  if (gatewayHost && VALID_HOST_RE.test(gatewayHost)) {
    const gatewayUsage =
      opts.gatewayUsageMethod !== undefined
        ? clampInt(opts.gatewayUsageMethod, 0, 4, 2)
        : opts.gatewayBypassLocal === false
          ? 1
          : 2;
    lines.push(`gatewayhostname:s:${gatewayHost}`);
    lines.push(`gatewayusagemethod:i:${gatewayUsage}`);
    lines.push(`gatewaycredentialssource:i:${clampInt(opts.gatewayCredentialSource, 0, 4, 4)}`);
    lines.push(
      `gatewayprofileusagemethod:i:${clampInt(opts.gatewayProfileUsageMethod, 0, 1, 1)}`,
    );
    lines.push('gatewaybrokeringtype:i:0', 'use redirection server name:i:0');
  } else {
    lines.push('gatewayusagemethod:i:0');
  }

  const altShell = sanitizeRdpValue(opts.alternateShell);
  if (altShell) {
    lines.push(`alternate shell:s:${altShell}`);
  }
  const workDir = sanitizeRdpValue(opts.shellWorkingDirectory);
  if (workDir) {
    lines.push(`shell working directory:s:${workDir}`);
  }

  if (typeof opts.extraRdpLines === 'string' && opts.extraRdpLines.trim()) {
    for (const rawLine of opts.extraRdpLines.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) continue;
      if (VALID_RDP_LINE_RE.test(trimmed)) {
        lines.push(trimmed);
      }
    }
  }

  return `${lines.join('\r\n')}\r\n`;
}

export async function launchWindowsMstsc(
  rawOptions: Partial<MstscLaunchOptions>,
): Promise<MstscLaunchResult> {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      error: `远程桌面 (mstsc.exe) 仅支持 Windows 操作系统（当前环境：${process.platform}）。`,
    };
  }

  const host = sanitizeRdpValue(rawOptions.host);
  if (!host || !VALID_HOST_RE.test(host) || host.startsWith('-')) {
    return { ok: false, error: '无效的远程主机地址（仅支持合法的域名、IPv4 或 IPv6 地址）。' };
  }

  const port = clampInt(rawOptions.port, 1, 65535, 3389);
  const cleanUser = sanitizeRdpValue(rawOptions.username);
  const cleanDomain = sanitizeRdpValue(rawOptions.domain);
  const password = typeof rawOptions.password === 'string' ? rawOptions.password : '';
  const qualifiedUser =
    cleanDomain && cleanUser && !cleanUser.includes('\\') && !cleanUser.includes('@')
      ? `${cleanDomain}\\${cleanUser}`
      : cleanUser;

  const cmdkeyTarget = `TERMSRV/${host}`;
  let registeredTempCredential = false;

  try {
    if (password && qualifiedUser) {
      await execFileAsync(
        'cmdkey.exe',
        [`/generic:${cmdkeyTarget}`, `/user:${qualifiedUser}`, `/pass:${password}`],
        { windowsHide: true, timeout: 8000 },
      );
      registeredTempCredential = !rawOptions.saveCredentials;
    }

    const rdpContent = buildRdpContent(rawOptions as MstscLaunchOptions, host, port);
    const tempFileName = `obox-rdp-${crypto.randomBytes(8).toString('hex')}.rdp`;
    const rdpFilePath = path.join(os.tmpdir(), tempFileName);

    // Windows mstsc.exe natively expects UTF-16LE with BOM for full Unicode fidelity
    const utf16Bom = Buffer.from([0xff, 0xfe]);
    const payload = Buffer.concat([utf16Bom, Buffer.from(rdpContent, 'utf16le')]);
    fs.writeFileSync(rdpFilePath, payload, { mode: 0o600 });

    const cliArgs: string[] = [rdpFilePath];
    if (rawOptions.admin) cliArgs.push('/admin');
    if (rawOptions.publicMode) cliArgs.push('/public');
    if (rawOptions.restrictedAdmin) cliArgs.push('/restrictedAdmin');
    if (rawOptions.remoteGuard) cliArgs.push('/remoteGuard');
    if (rawOptions.multimon) cliArgs.push('/multimon');
    if (rawOptions.span) cliArgs.push('/span');
    if (rawOptions.promptForCredentials) cliArgs.push('/prompt');

    const child = spawn('mstsc.exe', cliArgs, {
      detached: true,
      stdio: 'ignore',
      shell: false,
      windowsHide: false,
    });
    child.unref();

    // Schedule cleanup of temporary .rdp file & ephemeral Windows credential after mstsc reads them
    const cleanupTimer = setTimeout(() => {
      try {
        if (fs.existsSync(rdpFilePath)) fs.unlinkSync(rdpFilePath);
      } catch {
        // Ignore cleanup failure
      }
      if (registeredTempCredential) {
        void execFileAsync('cmdkey.exe', [`/delete:${cmdkeyTarget}`], {
          windowsHide: true,
          timeout: 5000,
        }).catch(() => {});
      }
    }, 20_000);
    cleanupTimer.unref?.();

    return {
      ok: true,
      pid: child.pid,
      address: formatFullAddress(host, port),
      rdpFile: rdpFilePath,
    };
  } catch (err) {
    if (registeredTempCredential) {
      void execFileAsync('cmdkey.exe', [`/delete:${cmdkeyTarget}`], {
        windowsHide: true,
        timeout: 5000,
      }).catch(() => {});
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
