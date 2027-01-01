/**
 * obox — Application Update Staging & Installation Engine
 *
 * Security invariants:
 * - User-configured update provider extensions perform discovery & download via `obox.net` /
 *   `downloadUpdateArtifact`, never executing installers directly.
 * - obox itself verifies path confinement (`<oboxHome>/updates/` or `<userExtensionsDir>/<ext>/storage/`),
 *   strict installer extension allowlist, and optional SHA-256 digest before launching any installer.
 * - Never invokes a shell (`shell: false`).
 */

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { proxiedDownloadFile, type NetDownloadProgress } from './netProxy';
import type { PermissionManager } from './permissionManager';
import { OBOX_PERMISSIONS } from './permissionManager';
import type { ElectronModule } from '../types';

const ALLOWED_INSTALLER_EXTS = new Set([
  '.exe',
  '.msi',
  '.dmg',
  '.pkg',
  '.appimage',
  '.deb',
  '.rpm',
  '.zip',
]);

const PENDING_CLEANUP_MANIFEST = '.pending-cleanup.json';
const MAX_PENDING_CLEANUP_ENTRIES = 32;
const STALE_PART_MAX_AGE_MS = 60 * 60 * 1000;

interface PendingCleanupEntry {
  filePath: string;
  launchedAt: number;
}

export interface AppRuntimeUpdateInfo {
  appVersion: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
  updatesDir: string;
}

export interface DownloadUpdateArtifactOptions {
  url: string;
  fileName: string;
  expectedSha256?: string;
  downloadId?: string;
  extensionId?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  permissionManager?: PermissionManager;
  onProgress?: (progress: NetDownloadProgress) => void;
}

export interface DownloadUpdateArtifactResult {
  ok: boolean;
  filePath: string;
  fileName: string;
  size: number;
  sha256?: string;
  verified?: boolean;
  status?: number;
  error?: string;
}

export interface InstallDownloadedUpdateOptions {
  filePath: string;
  expectedSha256?: string;
  quitAfterLaunch?: boolean;
}

export interface InstallDownloadedUpdateResult {
  ok: boolean;
  launched: boolean;
  filePath: string;
  sha256?: string;
  verified?: boolean;
  willQuit?: boolean;
  message?: string;
  error?: string;
}

export function getUpdatesStagingDir(oboxHomeDir: string): string {
  const dir = path.join(path.resolve(oboxHomeDir), 'updates');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function sanitizeUpdateFileName(rawName: string): string {
  const base = path.basename(String(rawName || '').trim());
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^\.+/, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return '';
  }
  return cleaned.slice(0, 180);
}

export function isAllowedInstallerFileName(fileName: string): boolean {
  const ext = path.extname(fileName).toLowerCase();
  return ALLOWED_INSTALLER_EXTS.has(ext);
}

export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function isPathInsideBase(resolvedTarget: string, baseDir: string): boolean {
  const normalizedBase = path.resolve(baseDir);
  if (process.platform === 'win32') {
    const t = resolvedTarget.toLowerCase();
    const b = normalizedBase.toLowerCase();
    return t.startsWith(b.endsWith(path.sep) ? b : `${b}${path.sep}`);
  }
  return resolvedTarget.startsWith(
    normalizedBase.endsWith(path.sep) ? normalizedBase : `${normalizedBase}${path.sep}`,
  );
}

function isConfinedUpdateOrStorageFile(
  rawFilePath: string,
  oboxHomeDir: string,
  userExtensionsDir: string,
): { ok: boolean; resolvedPath?: string; error?: string } {
  const trimmed = String(rawFilePath || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Missing installer file path.' };
  }
  let realTarget: string;
  try {
    realTarget = fs.realpathSync(path.resolve(trimmed));
  } catch {
    return { ok: false, error: 'Installer file does not exist on disk.' };
  }

  let st: fs.Stats;
  try {
    st = fs.statSync(realTarget);
  } catch {
    return { ok: false, error: 'Cannot stat installer file.' };
  }
  if (!st.isFile() || st.size <= 0) {
    return { ok: false, error: 'Installer target must be a non-empty file.' };
  }

  // Allow 1: `<oboxHome>/updates/<file>`
  const updatesDir = getUpdatesStagingDir(oboxHomeDir);
  let realUpdatesDir = updatesDir;
  try {
    realUpdatesDir = fs.realpathSync(updatesDir);
  } catch {
    // fallback to resolved
  }
  if (isPathInsideBase(realTarget, realUpdatesDir)) {
    return { ok: true, resolvedPath: realTarget };
  }

  // Allow 2: `<userExtensionsDir>/<extFolder>/(storage|data)/...`
  let realUserExts = path.resolve(userExtensionsDir);
  try {
    realUserExts = fs.realpathSync(realUserExts);
  } catch {
    // fallback
  }
  if (isPathInsideBase(realTarget, realUserExts)) {
    const rel = path.relative(realUserExts, realTarget).split(path.sep);
    if (rel.length >= 3 && (rel[1] === 'storage' || rel[1] === 'data')) {
      return { ok: true, resolvedPath: realTarget };
    }
  }

  return {
    ok: false,
    error:
      'Blocked installer outside obox updates directory or extension storage directory.',
  };
}

function getPendingCleanupManifestPath(oboxHomeDir: string): string {
  return path.join(getUpdatesStagingDir(oboxHomeDir), PENDING_CLEANUP_MANIFEST);
}

function readPendingCleanupEntries(oboxHomeDir: string): PendingCleanupEntry[] {
  const manifestPath = getPendingCleanupManifestPath(oboxHomeDir);
  try {
    if (!fs.existsSync(manifestPath)) return [];
    const raw = fs.readFileSync(manifestPath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is PendingCleanupEntry =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as PendingCleanupEntry).filePath === 'string' &&
          (item as PendingCleanupEntry).filePath.trim().length > 0,
      )
      .slice(-MAX_PENDING_CLEANUP_ENTRIES);
  } catch {
    return [];
  }
}

function writePendingCleanupEntries(oboxHomeDir: string, entries: PendingCleanupEntry[]): void {
  const manifestPath = getPendingCleanupManifestPath(oboxHomeDir);
  try {
    if (entries.length === 0) {
      if (fs.existsSync(manifestPath)) {
        fs.unlinkSync(manifestPath);
      }
      return;
    }
    fs.writeFileSync(
      manifestPath,
      JSON.stringify(entries.slice(-MAX_PENDING_CLEANUP_ENTRIES), null, 2),
      'utf-8',
    );
  } catch {
    // Best-effort cleanup tracking
  }
}

function recordPendingInstallerCleanup(oboxHomeDir: string, filePath: string): void {
  const normalized = path.resolve(filePath);
  const existing = readPendingCleanupEntries(oboxHomeDir).filter(
    (entry) =>
      (process.platform === 'win32'
        ? entry.filePath.toLowerCase() !== normalized.toLowerCase()
        : entry.filePath !== normalized),
  );
  existing.push({ filePath: normalized, launchedAt: Date.now() });
  writePendingCleanupEntries(oboxHomeDir, existing);
}

function removePendingInstallerCleanup(oboxHomeDir: string, filePath: string): void {
  const normalized = path.resolve(filePath);
  const remaining = readPendingCleanupEntries(oboxHomeDir).filter(
    (entry) =>
      (process.platform === 'win32'
        ? entry.filePath.toLowerCase() !== normalized.toLowerCase()
        : entry.filePath !== normalized),
  );
  writePendingCleanupEntries(oboxHomeDir, remaining);
}

async function safeUnlinkConfinedInstaller(
  rawFilePath: string,
  oboxHomeDir: string,
  userExtensionsDir: string,
): Promise<'deleted' | 'missing' | 'busy' | 'blocked'> {
  const trimmed = String(rawFilePath || '').trim();
  if (!trimmed) return 'missing';

  let realTarget: string;
  try {
    realTarget = fs.realpathSync(path.resolve(trimmed));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return 'missing';
    return 'blocked';
  }

  const confinement = isConfinedUpdateOrStorageFile(realTarget, oboxHomeDir, userExtensionsDir);
  if (!confinement.ok || !confinement.resolvedPath) {
    return 'blocked';
  }

  const fileName = path.basename(confinement.resolvedPath);
  if (!isAllowedInstallerFileName(fileName)) {
    return 'blocked';
  }

  try {
    await fs.promises.unlink(confinement.resolvedPath);
    return 'deleted';
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return 'missing';
    return 'busy';
  }
}

/**
 * Deletes update installer packages that were previously launched for installation,
 * plus any stale `.part` temporary files left behind in `<oboxHome>/updates/`.
 * If a file is still briefly locked by an exiting installer (common on Windows),
 * retries with short backoff without blocking app startup.
 */
export async function cleanupCompletedUpdateInstallers(
  oboxHomeDir: string,
  userExtensionsDir: string,
  retryAttempt = 0,
): Promise<{ deletedCount: number; remainingCount: number }> {
  let deletedCount = 0;
  const pending = readPendingCleanupEntries(oboxHomeDir);
  const stillBusy: PendingCleanupEntry[] = [];

  for (const entry of pending) {
    const outcome = await safeUnlinkConfinedInstaller(
      entry.filePath,
      oboxHomeDir,
      userExtensionsDir,
    );
    if (outcome === 'deleted') {
      deletedCount += 1;
    } else if (outcome === 'busy') {
      stillBusy.push(entry);
    }
    // 'missing' or 'blocked' entries are dropped from the queue
  }

  writePendingCleanupEntries(oboxHomeDir, stillBusy);

  // Sweep stale incomplete `.part` files inside `<oboxHome>/updates/`
  try {
    const updatesDir = getUpdatesStagingDir(oboxHomeDir);
    const now = Date.now();
    const items = await fs.promises.readdir(updatesDir, { withFileTypes: true });
    for (const item of items) {
      if (!item.isFile() || !item.name.endsWith('.part')) continue;
      const fullPath = path.join(updatesDir, item.name);
      try {
        const st = await fs.promises.stat(fullPath);
        if (now - st.mtimeMs >= STALE_PART_MAX_AGE_MS) {
          await fs.promises.unlink(fullPath);
        }
      } catch {
        // ignore individual temp cleanup errors
      }
    }
  } catch {
    // ignore staging directory sweep errors
  }

  // Retry briefly if Windows installer still holds a handle on the executable right after launching obox
  if (stillBusy.length > 0 && retryAttempt < 3) {
    const delayMs = retryAttempt === 0 ? 5_000 : retryAttempt === 1 ? 15_000 : 30_000;
    const timer = setTimeout(() => {
      void cleanupCompletedUpdateInstallers(oboxHomeDir, userExtensionsDir, retryAttempt + 1).catch(
        () => {},
      );
    }, delayMs);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }
  }

  return { deletedCount, remainingCount: stillBusy.length };
}

export function getAppUpdateRuntimeInfo(
  app: ElectronModule['app'] | undefined,
  oboxHomeDir: string,
): AppRuntimeUpdateInfo {
  let appVersion = '1.0.0';
  try {
    const ver = app?.getVersion?.();
    if (typeof ver === 'string' && ver.trim()) {
      appVersion = ver.trim();
    }
  } catch {
    // ignore
  }
  return {
    appVersion,
    platform: process.platform,
    arch: process.arch,
    isPackaged: Boolean(app?.isPackaged),
    updatesDir: getUpdatesStagingDir(oboxHomeDir),
  };
}

export async function downloadUpdateArtifact(
  oboxHomeDir: string,
  options: DownloadUpdateArtifactOptions,
): Promise<DownloadUpdateArtifactResult> {
  const safeName = sanitizeUpdateFileName(options.fileName);
  if (!safeName) {
    return {
      ok: false,
      filePath: '',
      fileName: '',
      size: 0,
      error: 'Invalid update file name.',
    };
  }
  if (!isAllowedInstallerFileName(safeName)) {
    return {
      ok: false,
      filePath: '',
      fileName: safeName,
      size: 0,
      error: `Disallowed update package file extension for "${safeName}".`,
    };
  }

  if (options.extensionId && options.permissionManager) {
    await options.permissionManager.enforcePermission(
      options.extensionId,
      OBOX_PERMISSIONS.NET_ACCESS,
      { target: options.url },
    );
  }

  const updatesDir = getUpdatesStagingDir(oboxHomeDir);
  const destPath = path.join(updatesDir, safeName);
  if (!isPathInsideBase(path.resolve(destPath), updatesDir)) {
    return {
      ok: false,
      filePath: '',
      fileName: safeName,
      size: 0,
      error: 'Resolved download path escaped updates staging directory.',
    };
  }

  const res = await proxiedDownloadFile(options.url, destPath, {
    downloadId: options.downloadId,
    headers: options.headers,
    timeoutMs: options.timeoutMs ?? 180_000,
    expectedSha256: options.expectedSha256,
    extensionId: options.extensionId,
    permissionManager: options.permissionManager,
    onProgress: options.onProgress,
  });

  return {
    ok: res.ok,
    filePath: res.filePath,
    fileName: res.fileName,
    size: res.size,
    sha256: res.sha256,
    verified: res.verified,
    status: res.status,
    error: res.error,
  };
}

export async function installDownloadedUpdate(
  deps: {
    oboxHomeDir: string;
    userExtensionsDir: string;
    shell: ElectronModule['shell'];
    onQuitApp?: () => void;
  },
  options: InstallDownloadedUpdateOptions,
): Promise<InstallDownloadedUpdateResult> {
  const confinement = isConfinedUpdateOrStorageFile(
    options.filePath,
    deps.oboxHomeDir,
    deps.userExtensionsDir,
  );
  if (!confinement.ok || !confinement.resolvedPath) {
    return {
      ok: false,
      launched: false,
      filePath: String(options.filePath || ''),
      error: confinement.error || 'Installer path check failed.',
    };
  }

  const resolvedPath = confinement.resolvedPath;
  const fileName = path.basename(resolvedPath);
  if (!isAllowedInstallerFileName(fileName)) {
    return {
      ok: false,
      launched: false,
      filePath: resolvedPath,
      error: `Unsupported installer file type: ${path.extname(fileName) || fileName}`,
    };
  }

  const actualSha256 = await computeFileSha256(resolvedPath);
  const expected =
    typeof options.expectedSha256 === 'string'
      ? options.expectedSha256.trim().toLowerCase()
      : '';
  if (expected && expected !== actualSha256.toLowerCase()) {
    await safeUnlinkConfinedInstaller(resolvedPath, deps.oboxHomeDir, deps.userExtensionsDir).catch(
      () => {},
    );
    return {
      ok: false,
      launched: false,
      filePath: resolvedPath,
      sha256: actualSha256,
      verified: false,
      error: `SHA-256 checksum mismatch (expected ${expected.slice(0, 12)}..., got ${actualSha256.slice(0, 12)}...).`,
    };
  }

  const ext = path.extname(fileName).toLowerCase();
  let launched = false;
  let launchErr = '';

  const attachChildExitCleanup = (child: ReturnType<typeof spawn>) => {
    child.once('exit', () => {
      void safeUnlinkConfinedInstaller(resolvedPath, deps.oboxHomeDir, deps.userExtensionsDir)
        .then((outcome) => {
          if (outcome === 'deleted' || outcome === 'missing') {
            removePendingInstallerCleanup(deps.oboxHomeDir, resolvedPath);
          }
        })
        .catch(() => {});
    });
  };

  try {
    if (process.platform === 'win32' && ext === '.exe') {
      const child = spawn(resolvedPath, [], {
        detached: true,
        stdio: 'ignore',
        shell: false,
        windowsHide: false,
      });
      attachChildExitCleanup(child);
      child.unref();
      launched = true;
    } else if (process.platform === 'linux' && ext === '.appimage') {
      await fs.promises.chmod(resolvedPath, 0o755);
      const child = spawn(resolvedPath, [], {
        detached: true,
        stdio: 'ignore',
        shell: false,
      });
      attachChildExitCleanup(child);
      child.unref();
      launched = true;
    } else {
      const errMsg = await deps.shell.openPath(resolvedPath);
      if (errMsg) {
        launchErr = errMsg;
      } else {
        launched = true;
      }
    }
  } catch (err) {
    launchErr = err instanceof Error ? err.message : String(err);
  }

  if (!launched) {
    return {
      ok: false,
      launched: false,
      filePath: resolvedPath,
      sha256: actualSha256,
      verified: expected ? true : undefined,
      error: launchErr || 'Failed to launch update installer.',
    };
  }

  // Record installer for automatic deletion once installation completes (and on next obox launch)
  recordPendingInstallerCleanup(deps.oboxHomeDir, resolvedPath);

  const shouldQuit =
    options.quitAfterLaunch !== false &&
    (ext === '.exe' || ext === '.msi' || ext === '.appimage');
  if (shouldQuit && deps.onQuitApp) {
    setTimeout(() => {
      try {
        deps.onQuitApp?.();
      } catch {
        // ignore
      }
    }, 800);
  }

  return {
    ok: true,
    launched: true,
    filePath: resolvedPath,
    sha256: actualSha256,
    verified: expected ? true : undefined,
    willQuit: shouldQuit,
    message: shouldQuit
      ? 'Installer launched; obox will close and automatically remove the installer after installation completes.'
      : 'Installer opened; the package will be automatically cleaned up after installation.',
  };
}
