import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ElectronModule } from '../types';

const HOME_CONFIG_FILENAME = 'obox-home.json';
const HOME_MARKER_FILENAME = '.obox-home';

const KNOWN_OBOX_TOP_ENTRIES = new Set([
  HOME_MARKER_FILENAME,
  'extensions',
  'config',
  'data',
  'logs',
  'cache',
  'storage',
  'themes',
  'temp',
  'tmp',
  'permissions.json',
  'permissions.json.tmp',
  'settings.json',
  'obox.db',
  'obox.db-wal',
  'obox.db-shm',
  'obox-home.json',
  'window-preferences.json',
  'python',
  'runtime',
  'backups',
  'downloads',
  'scripts',
  'web',
  '.ds_store',
  'thumbs.db',
  'desktop.ini',
]);

const SUSPICIOUS_OS_ROOT_ENTRIES = new Set([
  'windows',
  'system32',
  'program files',
  'program files (x86)',
  'programdata',
  'applications',
  'system',
  'library',
  'usr',
  'etc',
  'bin',
  'sbin',
  'boot',
  'proc',
  'sys',
]);

interface OboxHomeConfigFile {
  homeDir: string;
  updatedAt: number;
}

export interface OboxHomeValidationResult {
  valid: boolean;
  resolvedPath: string;
  error?: string;
}

export interface OboxHomeMigrationResult {
  ok: boolean;
  previousHomeDir?: string;
  newHomeDir?: string;
  newUserExtensionsDir?: string;
  requiresRestart?: boolean;
  cleanupPending?: boolean;
  error?: string;
}

function normalizeCompare(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSameOrSubpath(parent: string, child: string): boolean {
  const p = normalizeCompare(parent);
  const c = normalizeCompare(child);
  if (p === c) return true;
  const withSep = p.endsWith(path.sep) ? p : `${p}${path.sep}`;
  return c.startsWith(withSep);
}

function isFilesystemRoot(dirPath: string): boolean {
  const resolved = path.resolve(dirPath);
  const parsed = path.parse(resolved);
  return normalizeCompare(resolved) === normalizeCompare(parsed.root);
}

function getBlockedSystemDirs(): string[] {
  const home = os.homedir();
  const dirs = [
    home,
    path.join(home, 'Desktop'),
    path.join(home, 'Documents'),
    path.join(home, 'Downloads'),
    path.join(home, 'Pictures'),
    path.join(home, 'Videos'),
    path.join(home, 'Music'),
    os.tmpdir(),
  ];

  if (process.platform === 'win32') {
    const sysDrive = process.env['SystemDrive'] || 'C:';
    dirs.push(
      path.join(sysDrive, '\\Windows'),
      path.join(sysDrive, '\\Program Files'),
      path.join(sysDrive, '\\Program Files (x86)'),
      path.join(sysDrive, '\\ProgramData'),
      path.join(sysDrive, '\\Users'),
      path.join(home, 'AppData'),
      path.join(home, 'AppData', 'Local'),
      path.join(home, 'AppData', 'Roaming'),
    );
  } else {
    dirs.push(
      '/bin',
      '/sbin',
      '/usr',
      '/etc',
      '/var',
      '/opt',
      '/lib',
      '/lib64',
      '/boot',
      '/dev',
      '/proc',
      '/sys',
      '/root',
      '/home',
      '/Users',
      '/System',
      '/Applications',
      '/Library',
    );
  }

  return dirs.map((d) => normalizeCompare(d));
}

function isBlockedSystemDirectory(dirPath: string): boolean {
  if (isFilesystemRoot(dirPath)) return true;
  const cmp = normalizeCompare(dirPath);
  const blocked = getBlockedSystemDirs();
  return blocked.includes(cmp);
}

export function getDefaultOboxHomeDir(): string {
  return path.join(os.homedir(), 'obox');
}

function getConfigFilePath(app: ElectronModule['app']): string {
  return path.join(app.getPath('userData'), HOME_CONFIG_FILENAME);
}

export function ensureOboxHomeMarker(homeDir: string): void {
  try {
    fs.mkdirSync(homeDir, { recursive: true });
    const markerPath = path.join(homeDir, HOME_MARKER_FILENAME);
    if (!fs.existsSync(markerPath)) {
      fs.writeFileSync(
        markerPath,
        JSON.stringify({ app: 'obox', version: 1, createdAt: Date.now() }, null, 2),
        'utf-8',
      );
    }
  } catch {
    // Ignore marker write error on read-only path
  }
}

export function readOboxHomeMarker(homeDir: string): boolean {
  try {
    const markerPath = path.join(homeDir, HOME_MARKER_FILENAME);
    if (!fs.existsSync(markerPath)) return false;
    const stat = fs.lstatSync(markerPath);
    if (!stat.isFile() || stat.isSymbolicLink()) return false;
    const raw = fs.readFileSync(markerPath, 'utf-8');
    const parsed = JSON.parse(raw) as { app?: unknown };
    return parsed?.app === 'obox';
  } catch {
    return false;
  }
}

export function resolveOboxHomeDir(app: ElectronModule['app']): string {
  try {
    const cfgPath = getConfigFilePath(app);
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as Partial<OboxHomeConfigFile>;
      if (typeof parsed.homeDir === 'string' && parsed.homeDir.trim().length > 0) {
        const candidate = path.resolve(parsed.homeDir.trim());
        if (!isBlockedSystemDirectory(candidate)) {
          ensureOboxHomeMarker(candidate);
          return candidate;
        }
      }
    }
  } catch {
    // Fall back to default ~/obox
  }
  const fallback = getDefaultOboxHomeDir();
  ensureOboxHomeMarker(fallback);
  return fallback;
}

export function saveOboxHomeDir(app: ElectronModule['app'], newHomeDir: string): void {
  const cfgPath = getConfigFilePath(app);
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  const payload: OboxHomeConfigFile = {
    homeDir: path.resolve(newHomeDir),
    updatedAt: Date.now(),
  };
  fs.writeFileSync(cfgPath, JSON.stringify(payload, null, 2), 'utf-8');
}

/**
 * Strictly validates that `sourceDir` is a genuine obox home directory before any migration or move.
 * Refuses to operate on non-obox directories, system directories, home root, or folders containing
 * unrecognized user files.
 */
export function verifyIsGenuineOboxDirectory(sourceDir: string): OboxHomeValidationResult {
  const trimmed = String(sourceDir ?? '').trim();
  if (!trimmed || !path.isAbsolute(trimmed)) {
    return { valid: false, resolvedPath: '', error: '源目录必须是有效的绝对路径。' };
  }

  const resolved = path.resolve(trimmed);
  if (isBlockedSystemDirectory(resolved)) {
    return {
      valid: false,
      resolvedPath: resolved,
      error: '禁止对系统目录或用户主目录执行迁移操作。',
    };
  }

  const hasOboxName = path.basename(resolved).toLowerCase() === 'obox';
  const exists = fs.existsSync(resolved);

  if (!exists) {
    if (!hasOboxName) {
      return {
        valid: false,
        resolvedPath: resolved,
        error: '源目录不是有效的 obox 目录（目录名不为 obox 且未包含 obox 标识）。',
      };
    }
    return { valid: true, resolvedPath: resolved };
  }

  let lstat: fs.Stats;
  try {
    lstat = fs.lstatSync(resolved);
  } catch (err) {
    return {
      valid: false,
      resolvedPath: resolved,
      error: `无法读取源目录状态：${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (lstat.isSymbolicLink() || !lstat.isDirectory()) {
    return {
      valid: false,
      resolvedPath: resolved,
      error: '源路径不是普通的本地目录（禁止迁移符号链接或文件）。',
    };
  }

  const hasMarker = readOboxHomeMarker(resolved);
  if (!hasOboxName && !hasMarker) {
    return {
      valid: false,
      resolvedPath: resolved,
      error: '该目录缺少 obox 标识文件且目录名不为 obox，为防止误操作已拒绝迁移。',
    };
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(resolved, { withFileTypes: true });
  } catch (err) {
    return {
      valid: false,
      resolvedPath: resolved,
      error: `无法扫描源目录内容：${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const unknownEntries: string[] = [];
  for (const entry of entries) {
    const lower = entry.name.toLowerCase();
    if (lower === 'extensions' && (entry.isSymbolicLink() || !entry.isDirectory())) {
      return {
        valid: false,
        resolvedPath: resolved,
        error: '检测到异常的 extensions 路径（非目录或符号链接），已中止迁移。',
      };
    }
    if (SUSPICIOUS_OS_ROOT_ENTRIES.has(lower)) {
      return {
        valid: false,
        resolvedPath: resolved,
        error: `源目录中包含系统级目录（${entry.name}），为防止误操作已禁止迁移。`,
      };
    }
    if (!KNOWN_OBOX_TOP_ENTRIES.has(lower)) {
      unknownEntries.push(entry.name);
    }
  }

  // When `.obox-home` (`{ "app": "obox" }`) is verified, the directory is definitively owned by
  // obox — allow additional obox/extension runtime files safely. Only enforce strict top-level
  // allowlist purity when migrating an unmarked directory matched solely by its `obox` basename.
  if (!hasMarker && unknownEntries.length > 0) {
    const preview = unknownEntries.slice(0, 4).join(', ');
    return {
      valid: false,
      resolvedPath: resolved,
      error: `源目录缺少 obox 标识文件且包含非 obox 文件或目录（${preview}），禁止迁移非纯净 obox 目录。`,
    };
  }

  return { valid: true, resolvedPath: resolved };
}

/**
 * Resolves a user-picked destination folder to a safe final `obox` home directory path.
 * If the picked folder already has files and isn't named `obox`, appends `/obox` automatically.
 */
export function resolveDestinationOboxDir(pickedDir: string): string {
  const resolved = path.resolve(String(pickedDir ?? '').trim());
  const baseName = path.basename(resolved).toLowerCase();
  if (baseName === 'obox') {
    return resolved;
  }
  try {
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      const entries = fs.readdirSync(resolved);
      if (entries.length === 0) {
        return path.join(resolved, 'obox');
      }
    }
  } catch {
    // Fall through to appending /obox
  }
  return path.join(resolved, 'obox');
}

export function validateMigrationTarget(
  sourceDir: string,
  targetDir: string,
): OboxHomeValidationResult {
  const trimmed = String(targetDir ?? '').trim();
  if (!trimmed || !path.isAbsolute(trimmed)) {
    return { valid: false, resolvedPath: '', error: '目标目录必须是有效的绝对路径。' };
  }

  const resolvedTarget = path.resolve(trimmed);
  const resolvedSource = path.resolve(sourceDir);

  if (isBlockedSystemDirectory(resolvedTarget)) {
    return {
      valid: false,
      resolvedPath: resolvedTarget,
      error: '禁止将 obox 目录迁移到系统目录或用户主目录根路径。',
    };
  }

  if (normalizeCompare(resolvedTarget) === normalizeCompare(resolvedSource)) {
    return {
      valid: false,
      resolvedPath: resolvedTarget,
      error: '目标目录与当前 obox 目录相同。',
    };
  }

  if (isSameOrSubpath(resolvedSource, resolvedTarget)) {
    return {
      valid: false,
      resolvedPath: resolvedTarget,
      error: '不能将 obox 目录迁移到当前目录的子目录中。',
    };
  }

  if (isSameOrSubpath(resolvedTarget, resolvedSource)) {
    return {
      valid: false,
      resolvedPath: resolvedTarget,
      error: '不能将 obox 目录迁移到包含当前目录的父目录中。',
    };
  }

  if (fs.existsSync(resolvedTarget)) {
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(resolvedTarget);
    } catch (err) {
      return {
        valid: false,
        resolvedPath: resolvedTarget,
        error: `无法访问目标路径：${err instanceof Error ? err.message : String(err)}`,
      };
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      return {
        valid: false,
        resolvedPath: resolvedTarget,
        error: '目标路径已存在且不是目录。',
      };
    }
    const existing = fs.readdirSync(resolvedTarget);
    if (existing.length > 0) {
      return {
        valid: false,
        resolvedPath: resolvedTarget,
        error: '目标 obox 目录非空，请选择一个空目录或新的目标位置。',
      };
    }
  }

  return { valid: true, resolvedPath: resolvedTarget };
}

interface CopyStats {
  files: number;
  bytes: number;
}

function measureDirectoryTree(rootDir: string): CopyStats {
  let files = 0;
  let bytes = 0;
  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        files += 1;
        bytes += fs.statSync(full).size;
      }
    }
  };
  walk(rootDir);
  return { files, bytes };
}

function copyDirectoryTreeVerified(srcDir: string, dstDir: string): CopyStats {
  let files = 0;
  let bytes = 0;
  fs.mkdirSync(dstDir, { recursive: true });
  const walk = (curSrc: string, curDst: string) => {
    fs.mkdirSync(curDst, { recursive: true });
    const entries = fs.readdirSync(curSrc, { withFileTypes: true });
    for (const entry of entries) {
      const srcItem = path.join(curSrc, entry.name);
      const dstItem = path.join(curDst, entry.name);
      if (entry.isSymbolicLink()) {
        // Skip symlinks to prevent escaping source directory boundaries
        continue;
      }
      if (entry.isDirectory()) {
        walk(srcItem, dstItem);
      } else if (entry.isFile()) {
        fs.copyFileSync(srcItem, dstItem);
        const stat = fs.statSync(dstItem);
        files += 1;
        bytes += stat.size;
      }
    }
  };
  walk(srcDir, dstDir);
  return { files, bytes };
}

export async function moveOboxDirectorySafely(
  sourceDir: string,
  targetDir: string,
): Promise<{ ok: boolean; cleanupPending?: boolean; error?: string }> {
  const srcCheck = verifyIsGenuineOboxDirectory(sourceDir);
  if (!srcCheck.valid) {
    return { ok: false, error: srcCheck.error || '源目录校验失败。' };
  }

  const dstCheck = validateMigrationTarget(srcCheck.resolvedPath, targetDir);
  if (!dstCheck.valid) {
    return { ok: false, error: dstCheck.error || '目标目录校验失败。' };
  }

  const resolvedSrc = srcCheck.resolvedPath;
  const resolvedDst = dstCheck.resolvedPath;

  try {
    fs.mkdirSync(path.dirname(resolvedDst), { recursive: true });
  } catch (err) {
    return {
      ok: false,
      error: `无法创建目标父目录：${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!fs.existsSync(resolvedSrc)) {
    fs.mkdirSync(path.join(resolvedDst, 'extensions'), { recursive: true });
    ensureOboxHomeMarker(resolvedDst);
    return { ok: true };
  }

  // If destination directory exists and is empty, remove it first so renameSync can succeed atomically
  if (fs.existsSync(resolvedDst)) {
    try {
      fs.rmdirSync(resolvedDst);
    } catch {
      // Fall back to copy-and-verify below
    }
  }

  // Fast path: atomic same-volume rename
  if (!fs.existsSync(resolvedDst)) {
    try {
      fs.renameSync(resolvedSrc, resolvedDst);
      fs.mkdirSync(path.join(resolvedDst, 'extensions'), { recursive: true });
      ensureOboxHomeMarker(resolvedDst);
      return { ok: true };
    } catch (renameErr) {
      const code = (renameErr as NodeJS.ErrnoException)?.code;
      if (code !== 'EXDEV' && code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') {
        return {
          ok: false,
          error: `移动目录失败：${renameErr instanceof Error ? renameErr.message : String(renameErr)}`,
        };
      }
    }
  }

  // Cross-volume or locked-handle fallback: full recursive copy + exact byte/file-count verification
  let expected: CopyStats;
  let copied: CopyStats;
  try {
    expected = measureDirectoryTree(resolvedSrc);
    copied = copyDirectoryTreeVerified(resolvedSrc, resolvedDst);
  } catch (copyErr) {
    try {
      if (fs.existsSync(resolvedDst)) {
        fs.rmSync(resolvedDst, { recursive: true, force: true });
      }
    } catch {
      // Ignore rollback cleanup error
    }
    return {
      ok: false,
      error: `复制 obox 目录内容失败：${copyErr instanceof Error ? copyErr.message : String(copyErr)}`,
    };
  }

  if (copied.files !== expected.files || copied.bytes !== expected.bytes) {
    try {
      fs.rmSync(resolvedDst, { recursive: true, force: true });
    } catch {
      // Ignore rollback cleanup error
    }
    return {
      ok: false,
      error: `目录校验不一致（源 ${expected.files} 个文件/${expected.bytes}B，目标 ${copied.files} 个文件/${copied.bytes}B），已回滚操作。`,
    };
  }

  fs.mkdirSync(path.join(resolvedDst, 'extensions'), { recursive: true });
  ensureOboxHomeMarker(resolvedDst);

  // Clean up verified source directory (re-check before deleting!)
  let cleanupPending = false;
  const recheck = verifyIsGenuineOboxDirectory(resolvedSrc);
  if (recheck.valid) {
    try {
      fs.rmSync(resolvedSrc, { recursive: true, force: true, maxRetries: 3, retryDelay: 120 });
    } catch {
      cleanupPending = true;
    }
  }

  return { ok: true, cleanupPending };
}
