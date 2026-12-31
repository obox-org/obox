import fs from 'node:fs';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate/browser';
import { getOboxNativeAddon } from '../native/oboxNative';
import { sanitizeSegment } from './scanner';

export interface OixInstallResult {
  ok: boolean;
  canceled?: boolean;
  installedDir?: string;
  folderName?: string;
  extensionId?: string;
  extensionName?: string;
  author?: string;
  manifestRaw?: string;
  entryFiles?: Record<string, string>;
  i18nFiles?: Record<string, string>;
  isUpdate?: boolean;
  requiresRestart?: boolean;
  error?: string;
}

const VALID_IDENTIFIER_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const MAX_OIX_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB safety limit

function normalizeArchivePath(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalized || normalized.endsWith('/')) return null;
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return null;
  const parts = normalized.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return null;
  if (parts[0] === '__MACOSX') return null;
  return normalized;
}

function validateUserExtensionManifest(manifestRaw: string):
  | {
      ok: true;
      extensionId: string;
      extensionName: string;
      author: string;
      installedFolderName: string;
      runtime: string;
      manifestRequiresRestart: boolean;
    }
  | { ok: false; error: string } {
  let parsed: Record<string, unknown>;
  try {
    const data = JSON.parse(manifestRaw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, error: '无效的 .oix 包：manifest.json 必须是合法的 JSON 对象。' };
    }
    parsed = data as Record<string, unknown>;
  } catch {
    return { ok: false, error: '无效的 .oix 包：manifest.json JSON 解析失败。' };
  }

  const rawId = typeof parsed.id === 'string' ? parsed.id.trim() : '';
  if (!rawId) {
    return { ok: false, error: '无效的 .oix 包：manifest.json 缺少必填字段 "id"。' };
  }
  if (!parsed.name || (typeof parsed.name !== 'string' && typeof parsed.name !== 'object')) {
    return { ok: false, error: '无效的 .oix 包：manifest.json 缺少必填字段 "name"。' };
  }

  const rawAuthor = typeof parsed.author === 'string' ? parsed.author.trim() : '';
  if (!rawAuthor) {
    return { ok: false, error: '无效的 .oix 包：manifest.json 缺少必填字段 "author"。' };
  }

  // Strictly block System Extensions (author === "obox", .obox id, system/locked flags)
  if (
    rawAuthor.toLowerCase() === 'obox' ||
    rawId.toLowerCase().endsWith('.obox') ||
    parsed.system === true ||
    parsed.locked === true ||
    String(parsed.source || '').toLowerCase() === 'system'
  ) {
    return {
      ok: false,
      error:
        '禁止安装系统扩展：author 为 "obox" 或声明为系统扩展的 .oix 包不允许安装，仅允许安装用户扩展。',
    };
  }

  const author = sanitizeSegment(rawAuthor);
  const authorSuffix = `.${rawAuthor}`;
  const rawExtName = rawId.toLowerCase().endsWith(authorSuffix.toLowerCase())
    ? rawId.slice(0, -authorSuffix.length)
    : rawId.split('.')[0] || '';
  const extensionName = sanitizeSegment(rawExtName);

  if (!VALID_IDENTIFIER_RE.test(extensionName) || !VALID_IDENTIFIER_RE.test(author)) {
    return {
      ok: false,
      error: `无效的扩展名称或作者标识（仅支持字母、数字、中划线与下划线）：${rawExtName}.${rawAuthor}`,
    };
  }

  const installedFolderName = `${extensionName}.${author}`;
  const declaredPlatforms: string[] = [];
  for (const key of ['platforms', 'os'] as const) {
    const val = parsed[key];
    if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === 'string' && item.trim()) {
          declaredPlatforms.push(item.trim().toLowerCase());
        }
      }
    }
  }
  if (declaredPlatforms.length > 0) {
    const hostMatched = declaredPlatforms.some((p) => {
      if (p === 'win' || p === 'win32' || p === 'windows') return process.platform === 'win32';
      if (p === 'mac' || p === 'macos' || p === 'darwin') return process.platform === 'darwin';
      if (p === 'linux') return process.platform === 'linux';
      return false;
    });
    if (!hostMatched) {
      return {
        ok: false,
        error: `平台不兼容：该扩展仅支持 [${declaredPlatforms.join(', ')}]，当前操作系统为 ${process.platform}。`,
      };
    }
  }

  const runtimeRaw = String(parsed.runtime || '').trim().toLowerCase();
  if (runtimeRaw === 'rust' || runtimeRaw === 'python') {
    const targetError = validateNativeRuntimeTargets(runtimeRaw, parsed);
    if (targetError) return { ok: false, error: targetError };
  }

  return {
    ok: true,
    extensionId: installedFolderName,
    extensionName,
    author,
    installedFolderName,
    runtime: runtimeRaw || 'js',
    manifestRequiresRestart: parsed.requiresRestart === true,
  };
}

function normalizeTargetToken(raw: string): string | null {
  const token = raw.trim().toLowerCase().replace(/_/g, '-');
  if (['win32-x64', 'win-x64', 'windows-x64', 'win32-x86-64', 'windows-x86-64'].includes(token)) {
    return 'win32-x64';
  }
  if (['win32-arm64', 'win-arm64', 'windows-arm64', 'win32-aarch64', 'windows-aarch64'].includes(token)) {
    return 'win32-arm64';
  }
  if (token === 'linux') return 'linux';
  if (['linux-x64', 'linux-x86-64'].includes(token)) return 'linux-x64';
  if (['linux-arm64', 'linux-aarch64'].includes(token)) return 'linux-arm64';
  if (['macos', 'darwin'].includes(token)) return 'macos';
  if (['macos-x64', 'darwin-x64', 'macos-x86-64', 'darwin-x86-64'].includes(token)) {
    return 'macos-x64';
  }
  if (['macos-arm64', 'darwin-arm64', 'macos-aarch64', 'darwin-aarch64'].includes(token)) {
    return 'macos-arm64';
  }
  return null;
}

function targetMatchesHost(normalized: string): boolean {
  const osName = process.platform;
  const arch = process.arch;
  if (normalized === 'win32-x64') return osName === 'win32' && arch === 'x64';
  if (normalized === 'win32-arm64') return osName === 'win32' && arch === 'arm64';
  if (normalized === 'linux') return osName === 'linux';
  if (normalized === 'linux-x64') return osName === 'linux' && arch === 'x64';
  if (normalized === 'linux-arm64') return osName === 'linux' && arch === 'arm64';
  if (normalized === 'macos') return osName === 'darwin';
  if (normalized === 'macos-x64') return osName === 'darwin' && arch === 'x64';
  if (normalized === 'macos-arm64') return osName === 'darwin' && arch === 'arm64';
  return false;
}

function validateNativeRuntimeTargets(
  runtime: string,
  parsed: Record<string, unknown>,
): string | null {
  const rawTargets: string[] = [];
  if (typeof parsed.target === 'string' && parsed.target.trim()) {
    rawTargets.push(parsed.target.trim());
  }
  if (Array.isArray(parsed.targets)) {
    for (const item of parsed.targets) {
      if (typeof item === 'string' && item.trim()) rawTargets.push(item.trim());
    }
  }

  if (rawTargets.length === 0) {
    return `无效的 ${runtime} 扩展包：manifest.json 必须声明目标平台 "target" 或 "targets"（Windows 必须指明架构 win32-x64 / win32-arm64，或 linux / macos）。TS/JS 扩展无需声明。`;
  }

  const normalizedTargets: string[] = [];
  for (const raw of rawTargets) {
    const low = raw.toLowerCase();
    if (low === 'win' || low === 'win32' || low === 'windows') {
      return `无效的目标平台 "${raw}"：Windows 原生扩展必须明确声明架构（win32-x64 或 win32-arm64）。`;
    }
    const norm = normalizeTargetToken(raw);
    if (!norm) {
      return `不支持的目标平台 "${raw}"：支持 win32-x64、win32-arm64、linux（或 linux-x64/linux-arm64）、macos（或 darwin-x64/darwin-arm64）。`;
    }
    normalizedTargets.push(norm);
  }

  if (!normalizedTargets.some(targetMatchesHost)) {
    return `平台不兼容：该 ${runtime} 扩展目标为 [${normalizedTargets.join(', ')}]，当前运行环境为 ${process.platform}-${process.arch}。`;
  }
  return null;
}

function cleanupTrashDir(targetDir: string): void {
  const trashDir = path.join(targetDir, 'data', '.trash');
  if (!fs.existsSync(trashDir)) return;
  try {
    for (const entry of fs.readdirSync(trashDir)) {
      try {
        fs.rmSync(path.join(trashDir, entry), { recursive: true, force: true });
      } catch {
        // Still locked by OS; will be cleaned on a future install/restart
      }
    }
    if (fs.readdirSync(trashDir).length === 0) {
      fs.rmdirSync(trashDir);
    }
  } catch {
    // Ignore cleanup errors
  }
}

function moveLockedPathAside(targetDir: string, lockedPath: string): boolean {
  try {
    const trashDir = path.join(targetDir, 'data', '.trash');
    fs.mkdirSync(trashDir, { recursive: true });
    const base = path.basename(lockedPath) || 'locked';
    const dest = path.join(trashDir, `${base}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.old`);
    fs.renameSync(lockedPath, dest);
    return true;
  } catch {
    return false;
  }
}

function writeFileReplacingLocked(targetDir: string, destPath: string, bytes: Uint8Array): void {
  try {
    fs.writeFileSync(destPath, bytes);
  } catch (err) {
    if (fs.existsSync(destPath) && moveLockedPathAside(targetDir, destPath)) {
      fs.writeFileSync(destPath, bytes);
      return;
    }
    throw err;
  }
}

/**
 * Peeks the target extension folder/ID (`{name}.{author}`) from a `.oix` buffer
 * without extracting it, so active native extensions can be unloaded before overwriting.
 */
export function peekOixExtensionIdFromBuffer(buffer: Uint8Array): string | null {
  try {
    if (!buffer || buffer.byteLength === 0 || buffer.byteLength > MAX_OIX_SIZE_BYTES) return null;
    const unzipped = unzipSync(buffer, {
      filter: (file) => {
        const norm = normalizeArchivePath(file.name);
        return Boolean(norm && (norm === 'manifest.json' || (norm.split('/').length === 2 && norm.endsWith('/manifest.json'))));
      },
    });
    const keys = Object.keys(unzipped);
    let manifestBytes: Uint8Array | undefined;
    for (const k of keys) {
      const norm = normalizeArchivePath(k);
      if (norm === 'manifest.json') {
        manifestBytes = unzipped[k];
        break;
      }
    }
    if (!manifestBytes && keys.length === 1) {
      manifestBytes = unzipped[keys[0]];
    }
    if (!manifestBytes) return null;
    const validated = validateUserExtensionManifest(strFromU8(manifestBytes));
    return validated.ok ? validated.extensionId : null;
  } catch {
    return null;
  }
}

/**
 * Peeks the target extension folder/ID from a `.oix` file on disk (immediately closes the file).
 */
export function peekOixExtensionIdFromFile(oixFilePath: string): string | null {
  try {
    if (!oixFilePath || !oixFilePath.toLowerCase().endsWith('.oix') || !fs.existsSync(oixFilePath)) {
      return null;
    }
    const buf = fs.readFileSync(oixFilePath);
    return peekOixExtensionIdFromBuffer(new Uint8Array(buf));
  } catch {
    return null;
  }
}

/**
 * Extracts and installs a `.oix` extension archive into `~/obox/extensions/{name}.{author}`.
 * Strictly enforces:
 * - `.oix` extension check
 * - ZIP archive with valid `manifest.json`
 * - Zip-Slip path traversal protection
 * - User extensions ONLY (`author !== "obox"`, rejects any system extension)
 */
function normalizeNativeOixResult(result: OixInstallResult): OixInstallResult {
  const legacy = result as OixInstallResult & { i18NFiles?: Record<string, string> };
  return {
    ...result,
    entryFiles: result.entryFiles ?? {},
    i18nFiles: result.i18nFiles ?? legacy.i18NFiles ?? {},
  };
}

export function installOixBufferToDisk(
  userExtensionsDir: string,
  fileName: string,
  buffer: Uint8Array,
): OixInstallResult {
  const native = getOboxNativeAddon();
  if (native) {
    try {
      return normalizeNativeOixResult(
        native.installOixBuffer(
          userExtensionsDir,
          fileName,
          Buffer.isBuffer(buffer)
            ? buffer
            : Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength),
        ),
      );
    } catch {
      // Fall back to JS implementation
    }
  }

  if (!fileName.toLowerCase().endsWith('.oix')) {
    return { ok: false, error: '仅支持从 .oix 扩展包文件进行安装。' };
  }
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_OIX_SIZE_BYTES) {
    return { ok: false, error: '.oix 文件为空或超出大小限制（最大 50MB）。' };
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(buffer);
  } catch {
    return { ok: false, error: '无法解压 .oix 文件：请确认该文件是有效的 .oix (ZIP) 扩展包。' };
  }

  const normalizedFiles = new Map<string, Uint8Array>();
  for (const [entryPath, bytes] of Object.entries(unzipped)) {
    const safePath = normalizeArchivePath(entryPath);
    if (!safePath) continue;
    normalizedFiles.set(safePath, bytes);
  }

  // Locate manifest.json either at archive root or inside a single top-level folder
  let rootPrefix = '';
  let manifestBytes = normalizedFiles.get('manifest.json');
  if (!manifestBytes) {
    const manifestCandidates = Array.from(normalizedFiles.keys()).filter(
      (p) => p.split('/').length === 2 && p.endsWith('/manifest.json'),
    );
    if (manifestCandidates.length === 1) {
      rootPrefix = manifestCandidates[0].slice(0, -'manifest.json'.length);
      manifestBytes = normalizedFiles.get(manifestCandidates[0]);
    }
  }

  if (!manifestBytes) {
    return { ok: false, error: '无效的 .oix 包：压缩包根目录未找到 manifest.json。' };
  }

  const manifestRaw = strFromU8(manifestBytes);
  const validation = validateUserExtensionManifest(manifestRaw);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  const {
    extensionId,
    extensionName,
    author,
    installedFolderName,
    runtime,
    manifestRequiresRestart,
  } = validation;
  const resolvedBaseDir = path.resolve(userExtensionsDir);
  const targetDir = path.resolve(resolvedBaseDir, installedFolderName);

  if (targetDir === resolvedBaseDir || !targetDir.startsWith(`${resolvedBaseDir}${path.sep}`)) {
    return { ok: false, error: '非法安装路径，已拒绝写入。' };
  }

  // Update in place while strictly preserving `<targetDir>/data` and `<targetDir>/storage`
  fs.mkdirSync(resolvedBaseDir, { recursive: true });
  const isUpdate = fs.existsSync(targetDir);
  if (isUpdate) {
    cleanupTrashDir(targetDir);
    for (const entry of fs.readdirSync(targetDir)) {
      const lower = entry.toLowerCase();
      if (lower === 'data' || lower === 'storage') continue;
      const entryPath = path.join(targetDir, entry);
      try {
        fs.rmSync(entryPath, { recursive: true, force: true });
      } catch {
        // On Windows, a loaded .pyd/.dll cannot be deleted directly, but NTFS allows renaming it aside
        moveLockedPathAside(targetDir, entryPath);
      }
    }
  } else {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  fs.mkdirSync(path.join(targetDir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(targetDir, 'storage'), { recursive: true });

  const entryFiles: Record<string, string> = {};
  const i18nFiles: Record<string, string> = {};

  for (const [archivePath, bytes] of normalizedFiles.entries()) {
    if (rootPrefix && !archivePath.startsWith(rootPrefix)) continue;
    const relPath = rootPrefix ? archivePath.slice(rootPrefix.length) : archivePath;
    if (!relPath) continue;

    // Never allow archive entries to overwrite or wipe the extension's persistent data/ or storage/ folders
    const topSegment = (relPath.split('/')[0] || '').toLowerCase();
    if (topSegment === 'data' || topSegment === 'storage') continue;

    const destPath = path.resolve(targetDir, relPath);
    if (!destPath.startsWith(`${targetDir}${path.sep}`)) {
      // Zip-Slip guard: clean up only newly created directories (preserve existing data/ on update)
      if (!isUpdate) {
        fs.rmSync(targetDir, { recursive: true, force: true });
      }
      return { ok: false, error: `检测到不安全的压缩包路径（${relPath}），已中止安装。` };
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    try {
      writeFileReplacingLocked(targetDir, destPath, bytes);
    } catch (err) {
      return {
        ok: false,
        error: `写入文件失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }

    if (
      relPath.endsWith('.html') ||
      relPath.endsWith('.htm') ||
      relPath.endsWith('.js') ||
      relPath.endsWith('.cjs') ||
      relPath.endsWith('.mjs')
    ) {
      entryFiles[relPath] = strFromU8(bytes);
    } else if (relPath.startsWith('i18n/') && relPath.endsWith('.json') && relPath.split('/').length === 2) {
      const localeKey = relPath.slice('i18n/'.length, -'.json'.length);
      i18nFiles[localeKey] = strFromU8(bytes);
    }
  }

  const requiresRestart =
    manifestRequiresRestart || (isUpdate && (runtime === 'rust' || runtime === 'python'));

  return {
    ok: true,
    installedDir: targetDir,
    folderName: installedFolderName,
    extensionId,
    extensionName,
    author,
    manifestRaw,
    entryFiles,
    i18nFiles,
    isUpdate,
    requiresRestart,
  };
}

export function installOixFileFromDisk(
  userExtensionsDir: string,
  oixFilePath: string,
): OixInstallResult {
  const native = getOboxNativeAddon();
  if (native) {
    try {
      return normalizeNativeOixResult(native.installOixFile(userExtensionsDir, oixFilePath));
    } catch {
      // Fall back to JS implementation
    }
  }

  if (!oixFilePath || !oixFilePath.toLowerCase().endsWith('.oix')) {
    return { ok: false, error: '仅支持安装 .oix 后缀的扩展包文件。' };
  }
  if (!fs.existsSync(oixFilePath)) {
    return { ok: false, error: `找不到 .oix 文件：${oixFilePath}` };
  }
  try {
    const buf = fs.readFileSync(oixFilePath);
    return installOixBufferToDisk(userExtensionsDir, path.basename(oixFilePath), new Uint8Array(buf));
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function cleanupUserRootTrash(resolvedBaseDir: string): void {
  const trashDir = path.join(resolvedBaseDir, '.trash');
  if (!fs.existsSync(trashDir)) return;
  try {
    for (const entry of fs.readdirSync(trashDir)) {
      try {
        fs.rmSync(path.join(trashDir, entry), { recursive: true, force: true });
      } catch {
        // Still locked; will be removed on next restart
      }
    }
    if (fs.readdirSync(trashDir).length === 0) {
      fs.rmdirSync(trashDir);
    }
  } catch {
    // Ignore cleanup errors
  }
}

function moveUninstalledDirToTrash(
  resolvedBaseDir: string,
  safeFolder: string,
  targetDir: string,
): boolean {
  try {
    const trashDir = path.join(resolvedBaseDir, '.trash');
    fs.mkdirSync(trashDir, { recursive: true });
    const dest = path.join(
      trashDir,
      `${safeFolder}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.removed`,
    );
    fs.renameSync(targetDir, dest);
    try {
      fs.rmSync(dest, { recursive: true, force: true });
    } catch {
      // Directory is already moved out of user extensions scan path
    }
    return true;
  } catch {
    return false;
  }
}

export function uninstallUserExtensionFromDisk(
  userExtensionsDir: string,
  extensionIdOrFolder: string,
): { ok: boolean; error?: string } {
  const safeFolder = sanitizeSegment(extensionIdOrFolder);
  if (!safeFolder || safeFolder.toLowerCase().endsWith('.obox')) {
    return { ok: false, error: '禁止卸载系统扩展。' };
  }

  const native = getOboxNativeAddon();
  if (native) {
    try {
      const nativeRes = native.uninstallUserExtension(userExtensionsDir, safeFolder);
      if (nativeRes && nativeRes.ok) {
        return nativeRes;
      }
    } catch {
      // Fall back to JS implementation
    }
  }

  const resolvedBaseDir = path.resolve(userExtensionsDir);
  cleanupUserRootTrash(resolvedBaseDir);
  const targetDir = path.resolve(resolvedBaseDir, safeFolder);
  if (targetDir === resolvedBaseDir || !targetDir.startsWith(`${resolvedBaseDir}${path.sep}`)) {
    return { ok: false, error: '非法的卸载路径。' };
  }

  if (fs.existsSync(targetDir)) {
    try {
      fs.rmSync(targetDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 80 });
    } catch (err) {
      if (moveUninstalledDirToTrash(resolvedBaseDir, safeFolder, targetDir)) {
        return { ok: true };
      }
      return {
        ok: false,
        error: `卸载扩展目录失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
  return { ok: true };
}

/**
 * Non-blocking `.oix` buffer installer using Rust NAPI `AsyncTask` so large archives never stall the Main thread.
 */
export async function installOixBufferToDiskAsync(
  userExtensionsDir: string,
  fileName: string,
  buffer: Uint8Array,
): Promise<OixInstallResult> {
  const native = getOboxNativeAddon();
  if (native && typeof native.installOixBufferAsync === 'function') {
    try {
      const nodeBuf = Buffer.isBuffer(buffer)
        ? buffer
        : Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
      return normalizeNativeOixResult(
        await native.installOixBufferAsync(userExtensionsDir, fileName, nodeBuf),
      );
    } catch {
      // Fall back to synchronous/JS installer
    }
  }
  return installOixBufferToDisk(userExtensionsDir, fileName, buffer);
}

/**
 * Non-blocking `.oix` disk file installer using Rust NAPI `AsyncTask`.
 */
export async function installOixFileFromDiskAsync(
  userExtensionsDir: string,
  oixFilePath: string,
): Promise<OixInstallResult> {
  const native = getOboxNativeAddon();
  if (native && typeof native.installOixFileAsync === 'function') {
    try {
      return normalizeNativeOixResult(
        await native.installOixFileAsync(userExtensionsDir, oixFilePath),
      );
    } catch {
      // Fall back to synchronous/JS installer
    }
  }
  return installOixFileFromDisk(userExtensionsDir, oixFilePath);
}
