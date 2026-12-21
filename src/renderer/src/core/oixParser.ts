import { strFromU8, unzipSync } from 'fflate';

export interface ParsedOixPackage {
  extensionId: string;
  extensionName: string;
  author: string;
  installedFolderName: string;
  manifestRaw: string;
  entryFiles: Record<string, string>;
  i18nFiles: Record<string, string>;
}

type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

const VALID_IDENTIFIER_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const MAX_OIX_SIZE_BYTES = 50 * 1024 * 1024;

function sanitizeSegment(segment: string): string {
  return segment.replace(/[^a-zA-Z0-9._-]/g, '');
}

function normalizeArchivePath(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalized || normalized.endsWith('/')) return null;
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return null;
  const parts = normalized.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..') || parts[0] === '__MACOSX') {
    return null;
  }
  return normalized;
}

function extractSafeArchiveFiles(buffer: Uint8Array): ParseResult<Map<string, Uint8Array>> {
  try {
    const unzipped = unzipSync(buffer);
    const files = new Map<string, Uint8Array>();
    for (const [entryPath, bytes] of Object.entries(unzipped)) {
      const safePath = normalizeArchivePath(entryPath);
      if (safePath) files.set(safePath, bytes);
    }
    return { ok: true, value: files };
  } catch {
    return { ok: false, error: '无法解析 .oix 文件：请确认该文件是有效的 .oix (ZIP) 扩展包。' };
  }
}

function locateManifest(
  files: Map<string, Uint8Array>,
): ParseResult<{ rootPrefix: string; manifestRaw: string }> {
  let rootPrefix = '';
  let manifestBytes = files.get('manifest.json');
  if (!manifestBytes) {
    const candidates = Array.from(files.keys()).filter(
      (p) => p.split('/').length === 2 && p.endsWith('/manifest.json'),
    );
    if (candidates.length === 1) {
      rootPrefix = candidates[0].slice(0, -'manifest.json'.length);
      manifestBytes = files.get(candidates[0]);
    }
  }
  if (!manifestBytes) {
    return { ok: false, error: '无效的 .oix 包：压缩包根目录未找到 manifest.json。' };
  }
  return { ok: true, value: { rootPrefix, manifestRaw: strFromU8(manifestBytes) } };
}

function validateUserManifest(
  manifestRaw: string,
): ParseResult<{ extensionName: string; author: string }> {
  let parsed: Record<string, unknown>;
  try {
    const data = JSON.parse(manifestRaw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, error: '无效的 .oix 包：manifest.json 必须是合法的 JSON 对象。' };
    }
    parsed = data as Record<string, unknown>;
  } catch {
    return { ok: false, error: '无效的 .oix 包：manifest.json JSON 语法错误。' };
  }

  const rawId = typeof parsed.id === 'string' ? parsed.id.trim() : '';
  const rawAuthor = typeof parsed.author === 'string' ? parsed.author.trim() : '';
  if (!rawId) return { ok: false, error: '无效的 .oix 包：manifest.json 缺少必填字段 "id"。' };
  if (!parsed.name || (typeof parsed.name !== 'string' && typeof parsed.name !== 'object')) {
    return { ok: false, error: '无效的 .oix 包：manifest.json 缺少必填字段 "name"。' };
  }
  if (!rawAuthor) {
    return { ok: false, error: '无效的 .oix 包：manifest.json 缺少必填字段 "author"。' };
  }

  const isSystemExt =
    rawAuthor.toLowerCase() === 'obox' ||
    rawId.toLowerCase().endsWith('.obox') ||
    parsed.system === true ||
    parsed.locked === true ||
    String(parsed.source || '').toLowerCase() === 'system';
  if (isSystemExt) {
    return {
      ok: false,
      error:
        '禁止安装系统扩展：author 为 "obox" 或声明为系统扩展的 .oix 包不允许安装，仅允许安装用户扩展。',
    };
  }

  const author = sanitizeSegment(rawAuthor);
  const suffix = `.${rawAuthor}`;
  const rawExtName = rawId.toLowerCase().endsWith(suffix.toLowerCase())
    ? rawId.slice(0, -suffix.length)
    : rawId.split('.')[0] || '';
  const extensionName = sanitizeSegment(rawExtName);

  if (!VALID_IDENTIFIER_RE.test(extensionName) || !VALID_IDENTIFIER_RE.test(author)) {
    return { ok: false, error: `无效的扩展名称或作者标识：${rawExtName}.${rawAuthor}` };
  }

  const runtimeRaw = String(parsed.runtime || '').trim().toLowerCase();
  if (runtimeRaw === 'rust' || runtimeRaw === 'python') {
    const rawTargets: string[] = [];
    if (typeof parsed.target === 'string' && parsed.target.trim()) {
      rawTargets.push(parsed.target.trim());
    }
    if (Array.isArray(parsed.targets)) {
      for (const t of parsed.targets) {
        if (typeof t === 'string' && t.trim()) rawTargets.push(t.trim());
      }
    }
    if (rawTargets.length === 0) {
      return {
        ok: false,
        error: `无效的 ${runtimeRaw} 扩展包：manifest.json 必须声明目标平台 "target" 或 "targets"（Windows 需指明 win32-x64 / win32-arm64，或 linux / macos）。TS/JS 扩展无需声明。`,
      };
    }
    const validRe =
      /^(win32-x64|win-x64|windows-x64|win32-arm64|win-arm64|windows-arm64|linux|linux-x64|linux-arm64|macos|darwin|macos-x64|darwin-x64|macos-arm64|darwin-arm64)$/i;
    for (const t of rawTargets) {
      const norm = t.replace(/_/g, '-');
      if (/^(win|win32|windows)$/i.test(norm)) {
        return {
          ok: false,
          error: `无效的目标平台 "${t}"：Windows 原生扩展必须明确声明架构（win32-x64 或 win32-arm64）。`,
        };
      }
      if (!validRe.test(norm)) {
        return {
          ok: false,
          error: `不支持的目标平台 "${t}"：支持 win32-x64、win32-arm64、linux、macos。`,
        };
      }
    }
  }

  return { ok: true, value: { extensionName, author } };
}

function collectPackageAssets(
  files: Map<string, Uint8Array>,
  rootPrefix: string,
): { entryFiles: Record<string, string>; i18nFiles: Record<string, string> } {
  const entryFiles: Record<string, string> = {};
  const i18nFiles: Record<string, string> = {};

  for (const [archivePath, bytes] of files.entries()) {
    if (rootPrefix && !archivePath.startsWith(rootPrefix)) continue;
    const relPath = rootPrefix ? archivePath.slice(rootPrefix.length) : archivePath;
    if (!relPath) continue;

    if (
      relPath.endsWith('.html') ||
      relPath.endsWith('.htm') ||
      relPath.endsWith('.js') ||
      relPath.endsWith('.cjs') ||
      relPath.endsWith('.mjs')
    ) {
      entryFiles[relPath] = strFromU8(bytes);
    } else if (
      relPath.startsWith('i18n/') &&
      relPath.endsWith('.json') &&
      relPath.split('/').length === 2
    ) {
      i18nFiles[relPath.slice('i18n/'.length, -'.json'.length)] = strFromU8(bytes);
    }
  }
  return { entryFiles, i18nFiles };
}

export function parseOixBuffer(
  fileName: string,
  buffer: Uint8Array,
): { ok: true; pkg: ParsedOixPackage } | { ok: false; error: string } {
  if (!fileName.toLowerCase().endsWith('.oix')) {
    return { ok: false, error: '仅支持从 .oix 扩展包文件进行安装。' };
  }
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_OIX_SIZE_BYTES) {
    return { ok: false, error: '.oix 文件为空或超出大小限制（最大 50MB）。' };
  }

  const extracted = extractSafeArchiveFiles(buffer);
  if (!extracted.ok) return extracted;

  const located = locateManifest(extracted.value);
  if (!located.ok) return located;

  const validated = validateUserManifest(located.value.manifestRaw);
  if (!validated.ok) return validated;

  const { entryFiles, i18nFiles } = collectPackageAssets(
    extracted.value,
    located.value.rootPrefix,
  );
  const { extensionName, author } = validated.value;
  const installedFolderName = `${extensionName}.${author}`;

  return {
    ok: true,
    pkg: {
      extensionId: installedFolderName,
      extensionName,
      author,
      installedFolderName,
      manifestRaw: located.value.manifestRaw,
      entryFiles,
      i18nFiles,
    },
  };
}
