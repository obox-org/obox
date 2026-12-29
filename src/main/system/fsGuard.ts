/**
 * obox — Extension Filesystem Access Guard (`workspace.fs`)
 *
 * Enforces strict per-extension directory confinement:
 *   - By default, an extension may ONLY access paths strictly inside:
 *       1. Its own extension installation directory (`<extDir>`, including `<extDir>/storage` & `<extDir>/data`)
 *       2. Its own dedicated storage directory (`<oboxHome>/storage/<extensionId>`)
 *   - Symlinks and non-existent path tails are resolved to canonical paths before boundary checks.
 *   - Any operation targeting a path outside the extension's own directories ALWAYS requires
 *     explicit interactive user authorization via modal dialog on EVERY single call (never cached).
 */

import fs from 'node:fs';
import path from 'node:path';
import { getOboxNativeAddon } from '../native/oboxNative';
import type { ElectronBrowserWindow, ElectronModule } from '../types';
import { OBOX_PERMISSIONS, type PermissionManager } from './permissionManager';

export type WorkspaceFsOperation =
  | 'readFile'
  | 'writeFile'
  | 'writeBase64File'
  | 'stat'
  | 'readDirectory'
  | 'createDirectory'
  | 'delete';

export interface FsAuthorizeRequest {
  extensionId?: string;
  operation: WorkspaceFsOperation;
  targetPath: string;
  recursive?: boolean;
}

export interface FsAuthorizeResult {
  allowed: boolean;
  resolvedPath: string;
  inScope: boolean;
  prompted: boolean;
  error?: string;
}

export interface ExtensionFsGuardDeps {
  dialog: ElectronModule['dialog'];
  getMainWindow: () => ElectronBrowserWindow | null;
  systemExtensionsDir: string;
  getUserExtensionsDir: () => string;
  getOboxHomeDir?: () => string;
  permissionManager?: PermissionManager;
}

const VALID_EXT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

const OPERATION_LABELS: Record<WorkspaceFsOperation, { zh: string; isMutation: boolean }> = {
  readFile: { zh: '读取文件', isMutation: false },
  writeFile: { zh: '写入/修改文件', isMutation: true },
  writeBase64File: { zh: '写入二进制文件', isMutation: true },
  stat: { zh: '读取文件属性', isMutation: false },
  readDirectory: { zh: '读取目录内容', isMutation: false },
  createDirectory: { zh: '创建目录', isMutation: true },
  delete: { zh: '删除文件或目录', isMutation: true },
};

export function sanitizeFsExtensionId(raw?: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('..') || !VALID_EXT_ID_RE.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Resolves a path to its canonical form by finding the deepest existing ancestor,
 * running `fs.realpathSync` on that ancestor (defeating symlink escapes), and
 * re-attaching any non-existent trailing path segments.
 */
export function resolveCanonicalPath(rawPath: string, baseDir?: string): string {
  const input = String(rawPath ?? '').trim();
  if (!input) {
    throw new Error('Target filesystem path cannot be empty');
  }
  if (input.includes('\0')) {
    throw new Error('Target filesystem path contains illegal null byte');
  }

  const absolute = baseDir && !path.isAbsolute(input) ? path.resolve(baseDir, input) : path.resolve(input);

  // Prefer Rust N-API canonical path resolution when loaded for faster syscall throughput
  try {
    const native = getOboxNativeAddon();
    if (native?.canonicalizePathWithTail) {
      return native.canonicalizePathWithTail(absolute);
    }
  } catch {
    // Fall back to Node fs.realpathSync loop
  }

  const trailingSegments: string[] = [];
  let cursor = absolute;

  while (true) {
    try {
      const realAncestor = fs.realpathSync(cursor);
      return trailingSegments.length > 0
        ? path.join(realAncestor, ...trailingSegments.reverse())
        : realAncestor;
    } catch {
      const parent = path.dirname(cursor);
      if (parent === cursor) {
        // Reached filesystem root without finding an existing ancestor
        return absolute;
      }
      trailingSegments.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

function normalizeForComparison(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Checks whether `candidatePath` is inside `rootDir` (with strict `path.sep` boundary check).
 * When `allowEqualRoot` is false (e.g., for `delete`), `candidatePath === rootDir` returns false.
 */
export function isCanonicalPathWithinRoot(
  candidatePath: string,
  rootDir: string,
  allowEqualRoot = true,
): boolean {
  const normCandidate = normalizeForComparison(candidatePath);
  const normRoot = normalizeForComparison(rootDir);
  if (normCandidate === normRoot) {
    return allowEqualRoot;
  }
  const prefix = normRoot.endsWith(path.sep) ? normRoot : `${normRoot}${path.sep}`;
  return normCandidate.startsWith(prefix);
}

function findManifestMatchedDir(parentDir: string, extensionId: string): string | null {
  if (!parentDir || !fs.existsSync(parentDir)) return null;
  const targetLower = extensionId.toLowerCase();
  try {
    const entries = fs.readdirSync(parentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const candidateDir = path.join(parentDir, entry.name);
      if (entry.name.toLowerCase() === targetLower) {
        return candidateDir;
      }
      const manifestPath = path.join(candidateDir, 'manifest.json');
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as {
          id?: unknown;
          name?: unknown;
          extensionName?: unknown;
          author?: unknown;
        };
        const mId = typeof parsed.id === 'string' ? parsed.id.trim().toLowerCase() : '';
        if (mId && mId === targetLower) {
          return candidateDir;
        }
        const mExtName =
          typeof parsed.extensionName === 'string'
            ? parsed.extensionName.trim()
            : typeof parsed.name === 'string'
              ? parsed.name.trim()
              : '';
        const mAuthor = typeof parsed.author === 'string' ? parsed.author.trim() : '';
        if (mExtName && mAuthor && `${mExtName}.${mAuthor}`.toLowerCase() === targetLower) {
          return candidateDir;
        }
      } catch {
        // Ignore invalid manifest
      }
    }
  } catch {
    // Ignore unreadable directory
  }
  return null;
}

/**
 * Resolves the allowed directories for an extension:
 *   1. The extension's own installation directory (including its `storage/` and `data/` subdirectories)
 *   2. The extension's own dedicated storage directory (`<oboxHome>/storage/<extensionId>`)
 */
export function resolveAllowedDirectoriesForExtension(
  extensionId: string,
  deps: Pick<ExtensionFsGuardDeps, 'systemExtensionsDir' | 'getUserExtensionsDir' | 'getOboxHomeDir'>,
): { primaryExtDir: string | null; allowedRoots: string[] } {
  const safeId = sanitizeFsExtensionId(extensionId);
  if (!safeId) {
    return { primaryExtDir: null, allowedRoots: [] };
  }

  const userExtBase = path.resolve(deps.getUserExtensionsDir());
  const sysExtBase = path.resolve(deps.systemExtensionsDir);
  const roots: string[] = [];
  let primaryExtDir: string | null = null;

  const pushUniqueRoot = (dirPath: string) => {
    try {
      const canonical = resolveCanonicalPath(dirPath);
      const norm = normalizeForComparison(canonical);
      if (!roots.some((existing) => normalizeForComparison(existing) === norm)) {
        roots.push(canonical);
      }
    } catch {
      // Ignore malformed candidate
    }
  };

  // 1. Check user extensions directory (`~/obox/extensions/{name}.{author}`)
  const matchedUserDir = findManifestMatchedDir(userExtBase, safeId);
  if (matchedUserDir) {
    primaryExtDir = resolveCanonicalPath(matchedUserDir);
    pushUniqueRoot(matchedUserDir);
  }

  // 2. Check system extensions directory (`<obox>/extensions/{name}.obox` or `./extensions/{name}`)
  const matchedSysDir = findManifestMatchedDir(sysExtBase, safeId);
  if (matchedSysDir) {
    if (!primaryExtDir) primaryExtDir = resolveCanonicalPath(matchedSysDir);
    pushUniqueRoot(matchedSysDir);
  } else if (safeId.toLowerCase().startsWith('obox.')) {
    const shortName = safeId.slice('obox.'.length);
    if (shortName && VALID_EXT_ID_RE.test(shortName)) {
      for (const candidateName of [`${shortName}.obox`, shortName]) {
        const candidateDir = path.join(sysExtBase, candidateName);
        if (fs.existsSync(candidateDir)) {
          if (!primaryExtDir) primaryExtDir = resolveCanonicalPath(candidateDir);
          pushUniqueRoot(candidateDir);
        }
      }
    }
  }

  // If the extension directory hasn't been created on disk yet (e.g. brand new user extension),
  // still allow its canonical user extension directory path so it can create its own files/storage.
  if (!primaryExtDir && !safeId.toLowerCase().startsWith('obox.') && !safeId.toLowerCase().endsWith('.obox')) {
    const defaultUserExtDir = path.join(userExtBase, safeId);
    if (isCanonicalPathWithinRoot(defaultUserExtDir, userExtBase, false)) {
      primaryExtDir = resolveCanonicalPath(defaultUserExtDir);
      pushUniqueRoot(defaultUserExtDir);
    }
  }

  // 3. Dedicated storage root (`<oboxHome>/storage/<extensionId>`) if oboxHome is configured
  const oboxHome = deps.getOboxHomeDir?.();
  if (oboxHome && oboxHome.trim()) {
    const storageBase = path.join(path.resolve(oboxHome), 'storage');
    const extStorageDir = path.join(storageBase, safeId);
    if (isCanonicalPathWithinRoot(extStorageDir, storageBase, false)) {
      pushUniqueRoot(extStorageDir);
    }
  }

  return { primaryExtDir, allowedRoots: roots };
}

export function createExtensionFsGuard(deps: ExtensionFsGuardDeps) {
  // Serialize interactive authorization dialogs so simultaneous requests never overlap
  let promptChain: Promise<unknown> = Promise.resolve();

  const requestUserApproval = async (
    callerLabel: string,
    operation: WorkspaceFsOperation,
    resolvedPath: string,
    recursive?: boolean,
  ): Promise<boolean> => {
    if (typeof deps.dialog.showMessageBox !== 'function') {
      return false;
    }
    const opMeta = OPERATION_LABELS[operation] ?? { zh: operation, isMutation: true };
    const opLabel =
      operation === 'delete' && recursive ? `${opMeta.zh}（含子目录递归删除）` : opMeta.zh;
    const parentWindow = deps.getMainWindow();
    const safeParent = parentWindow && !parentWindow.isDestroyed() ? parentWindow : undefined;

    const options: Record<string, unknown> = {
      type: opMeta.isMutation ? 'warning' : 'question',
      title: 'obox 文件访问授权确认',
      message: `扩展「${callerLabel}」请求${opLabel}扩展目录以外的路径`,
      detail: [
        `调用扩展：${callerLabel}`,
        `操作类型：${opLabel}`,
        `目标路径：${resolvedPath}`,
        '',
        '该路径不在该扩展自身目录或其存储目录内。为保障本机文件安全，每次访问外部路径均需您手动确认授权（不会自动记住）。',
      ].join('\n'),
      buttons: ['拒绝', '仅本次授权'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    };

    const result = safeParent
      ? await deps.dialog.showMessageBox(safeParent, options)
      : await deps.dialog.showMessageBox(options);
    return result?.response === 1;
  };

  const authorize = async (req: FsAuthorizeRequest): Promise<FsAuthorizeResult> => {
    const safeExtId = sanitizeFsExtensionId(req.extensionId);
    const { primaryExtDir, allowedRoots } = safeExtId
      ? resolveAllowedDirectoriesForExtension(safeExtId, deps)
      : { primaryExtDir: null, allowedRoots: [] };

    const resolvedPath = resolveCanonicalPath(req.targetPath, primaryExtDir ?? undefined);

    // For `delete`, disallow deleting the extension root directory itself without explicit user confirmation
    const allowEqualRoot = req.operation !== 'delete';
    const inScope =
      allowedRoots.length > 0 &&
      allowedRoots.some((root) => isCanonicalPathWithinRoot(resolvedPath, root, allowEqualRoot));

    if (inScope) {
      return {
        allowed: true,
        resolvedPath,
        inScope: true,
        prompted: false,
      };
    }

    // Outside extension's own directory & storage directory: enforce iOS/Android PermissionManager policy
    const callerLabel = safeExtId ?? '未知扩展/调用方';
    const opMeta = OPERATION_LABELS[req.operation] ?? { zh: req.operation, isMutation: true };
    const permId = opMeta.isMutation ? OBOX_PERMISSIONS.FS_WRITE : OBOX_PERMISSIONS.FS_READ;

    if (deps.permissionManager && safeExtId) {
      const permRes = await deps.permissionManager.requestPermission(safeExtId, permId, {
        target: resolvedPath,
        rationale: `请求${opMeta.zh}扩展目录以外的路径`,
      });
      if (!permRes.granted) {
        return {
          allowed: false,
          resolvedPath,
          inScope: false,
          prompted: permRes.prompted,
          error: `用户或权限策略拒绝了扩展「${callerLabel}」对扩展目录外路径的 ${req.operation} 操作：${resolvedPath}`,
        };
      }
      return {
        allowed: true,
        resolvedPath,
        inScope: false,
        prompted: permRes.prompted,
      };
    }

    let approved = false;
    const runPrompt = async () => {
      approved = await requestUserApproval(callerLabel, req.operation, resolvedPath, req.recursive);
    };
    const next = promptChain.then(runPrompt, runPrompt);
    promptChain = next.catch(() => {});
    await next;

    if (!approved) {
      return {
        allowed: false,
        resolvedPath,
        inScope: false,
        prompted: true,
        error: `用户拒绝了扩展「${callerLabel}」对扩展目录外路径的 ${req.operation} 操作：${resolvedPath}`,
      };
    }

    return {
      allowed: true,
      resolvedPath,
      inScope: false,
      prompted: true,
    };
  };

  const assertAuthorized = async (req: FsAuthorizeRequest): Promise<string> => {
    const outcome = await authorize(req);
    if (!outcome.allowed) {
      throw new Error(
        outcome.error ||
          `Access denied: workspace.fs.${req.operation} requires user authorization for ${outcome.resolvedPath}`,
      );
    }
    return outcome.resolvedPath;
  };

  return {
    authorize,
    assertAuthorized,
  };
}

export type ExtensionFsGuard = ReturnType<typeof createExtensionFsGuard>;
