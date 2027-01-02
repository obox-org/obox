import fs from 'node:fs';
import path from 'node:path';
import {
  installOixBufferToDiskAsync,
  installOixFileFromDiskAsync,
  peekOixExtensionIdFromBuffer,
  peekOixExtensionIdFromFile,
  uninstallUserExtensionFromDisk,
} from '../extensions/oixInstaller';
import {
  installUserExtensionToDisk,
  invalidateExtensionScanCache,
} from '../extensions/scanner';
import {
  getDefaultOboxHomeDir,
  moveOboxDirectorySafely,
  resolveDestinationOboxDir,
  saveOboxHomeDir,
  validateMigrationTarget,
  verifyIsGenuineOboxDirectory,
} from '../system/oboxHome';
import { proxiedDownloadFile } from '../system/netProxy';
import { OBOX_PERMISSIONS } from '../system/permissionManager';
import { asRecord, type RegisterIpcDeps } from './types';

function toUint8Array(raw: Uint8Array | number[] | undefined): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (Array.isArray(raw)) return Uint8Array.from(raw);
  return new Uint8Array();
}

export function registerExtensionsIpcHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain, dialog } = deps;

  const notifyExtensionsChanged = async () => {
    invalidateExtensionScanCache();
    deps.broadcastToAllWindows('extensions:changed', await deps.collectAllExtensions());
  };

  ipcMain.handle('extensions:get-directory', () => deps.systemExtensionsDir);
  ipcMain.handle('extensions:get-user-directory', () => deps.getUserExtensionsDir());
  ipcMain.handle('extensions:scan', async () => deps.collectAllExtensions());
  ipcMain.handle(
    'extensions:consume-pending-oix-installs',
    () => deps.onConsumePendingOixAutoInstalls?.() ?? [],
  );

  const getCurrentOboxHome = () =>
    deps.getOboxHomeDir?.() ?? path.dirname(deps.getUserExtensionsDir());

  ipcMain.handle('obox-home:get-path', () => {
    const currentHome = getCurrentOboxHome();
    const verification = verifyIsGenuineOboxDirectory(currentHome);
    return {
      homeDir: currentHome,
      userExtensionsDir: deps.getUserExtensionsDir(),
      defaultHomeDir: getDefaultOboxHomeDir(),
      isValidOboxDir: verification.valid,
      validationError: verification.error,
    };
  });

  ipcMain.handle('obox-home:pick-target', async () => {
    const currentHome = getCurrentOboxHome();
    const res = await dialog.showOpenDialog({
      title: '选择迁移后的新目录位置',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: path.dirname(currentHome),
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true };
    }
    const pickedDir = res.filePaths[0];
    const resolvedTargetDir = resolveDestinationOboxDir(pickedDir);
    const targetCheck = validateMigrationTarget(currentHome, resolvedTargetDir);
    return {
      canceled: false,
      pickedDir,
      resolvedTargetDir: targetCheck.resolvedPath || resolvedTargetDir,
      valid: targetCheck.valid,
      error: targetCheck.error,
    };
  });

  ipcMain.handle('obox-home:migrate', async (_event, rawTargetDir) => {
    const targetDir = typeof rawTargetDir === 'string' ? rawTargetDir.trim() : '';
    const currentHome = getCurrentOboxHome();

    // 1. Strict pre-flight verification before stopping anything
    const srcCheck = verifyIsGenuineOboxDirectory(currentHome);
    if (!srcCheck.valid) {
      return {
        ok: false,
        previousHomeDir: currentHome,
        error: srcCheck.error || '当前目录不是有效的 obox 目录，禁止迁移。',
      };
    }

    const dstCheck = validateMigrationTarget(srcCheck.resolvedPath, targetDir);
    if (!dstCheck.valid) {
      return {
        ok: false,
        previousHomeDir: currentHome,
        error: dstCheck.error || '目标目录无效。',
      };
    }

    // 2. Stop watcher, close all child windows, close SQLite handles, and deactivate all native extensions
    try {
      deps.stopExtensionsWatcher?.();
    } catch {
      // Ignore watcher close error
    }
    try {
      deps.childManager.destroyAll();
    } catch {
      // Ignore child window close error
    }
    try {
      deps.sqliteManager.dispose();
    } catch {
      // Ignore SQLite close error
    }
    const { hadNativeLoaded } = await deps.nativeExtManager
      .releaseAll()
      .catch(() => ({ hadNativeLoaded: false }));

    // Give OS a brief grace window to flush & unlock files before moving
    await new Promise((resolve) => setTimeout(resolve, 180));

    // 3. Perform verified move (atomic rename with verified cross-device copy fallback)
    const moveRes = await moveOboxDirectorySafely(srcCheck.resolvedPath, dstCheck.resolvedPath);
    if (!moveRes.ok) {
      // Restore watcher on the original directory if migration failed
      deps.setUserExtensionsDir(path.join(srcCheck.resolvedPath, 'extensions'));
      return {
        ok: false,
        previousHomeDir: srcCheck.resolvedPath,
        error: moveRes.error || '迁移 obox 目录失败。',
      };
    }

    const nextHomeDir = dstCheck.resolvedPath;
    const nextUserExtensionsDir = path.join(nextHomeDir, 'extensions');

    // 4. Persist new home path and update active runtime directories
    if (deps.app) {
      saveOboxHomeDir(deps.app, nextHomeDir);
    }
    deps.setOboxHomeDir?.(nextHomeDir);
    deps.setUserExtensionsDir(nextUserExtensionsDir);

    const bundle = await deps.collectAllExtensions();
    deps.broadcastToAllWindows('extensions:changed', bundle);

    return {
      ok: true,
      previousHomeDir: srcCheck.resolvedPath,
      newHomeDir: nextHomeDir,
      newUserExtensionsDir: nextUserExtensionsDir,
      requiresRestart: Boolean(hadNativeLoaded || moveRes.cleanupPending),
      cleanupPending: Boolean(moveRes.cleanupPending),
    };
  });

  ipcMain.handle('extensions:choose-directory', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      defaultPath: deps.getUserExtensionsDir(),
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true, ...(await deps.collectAllExtensions()) };
    }
    deps.setUserExtensionsDir(res.filePaths[0]);
    const bundle = await deps.collectAllExtensions();
    deps.broadcastToAllWindows('extensions:changed', bundle);
    return { canceled: false, ...bundle };
  });

  ipcMain.handle('extensions:install-user-extension', async (_event, rawPayload) => {
    const payload = asRecord<{
      extensionName?: string;
      author?: string;
      manifestRaw?: string;
      entryFiles?: Record<string, string>;
      i18nFiles?: Record<string, string>;
    }>(rawPayload);
    const result = installUserExtensionToDisk(deps.getUserExtensionsDir(), payload);
    if (result.ok) await notifyExtensionsChanged();
    return result;
  });

  const finalizeOixResult = async (
    result: Awaited<ReturnType<typeof installOixFileFromDiskAsync>>,
    wasReleasedBeforeInstall = false,
  ) => {
    if (!result.ok) return result;
    const extId = result.extensionId || result.folderName || '';
    const wasLoadedNative = Boolean(
      wasReleasedBeforeInstall || (extId && deps.nativeExtManager.isLoaded(extId)),
    );
    const requiresRestart = Boolean(result.requiresRestart || wasLoadedNative);
    await notifyExtensionsChanged();
    return {
      ...result,
      requiresRestart,
    };
  };

  ipcMain.handle('extensions:pick-and-install-oix', async () => {
    const res = await dialog.showOpenDialog({
      title: '从 .oix 文件安装用户扩展',
      properties: ['openFile'],
      filters: [{ name: 'obox Extension Package (*.oix)', extensions: ['oix'] }],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }
    const oixPath = res.filePaths[0];
    const targetExtId = peekOixExtensionIdFromFile(oixPath);
    const wasReleased = targetExtId
      ? await deps.nativeExtManager.releaseForOverwrite(targetExtId).catch(() => false)
      : false;
    const result = await installOixFileFromDiskAsync(deps.getUserExtensionsDir(), oixPath);
    return finalizeOixResult(result, wasReleased);
  });

  ipcMain.handle('extensions:install-oix-buffer', async (_event, rawPayload) => {
    const payload = asRecord<{ fileName?: string; bytes?: Uint8Array | number[] }>(rawPayload);
    const fileName = typeof payload.fileName === 'string' ? payload.fileName : '';
    const bytes = toUint8Array(payload.bytes);
    const targetExtId = peekOixExtensionIdFromBuffer(bytes);
    const wasReleased = targetExtId
      ? await deps.nativeExtManager.releaseForOverwrite(targetExtId).catch(() => false)
      : false;
    const result = await installOixBufferToDiskAsync(
      deps.getUserExtensionsDir(),
      fileName,
      bytes,
    );
    return finalizeOixResult(result, wasReleased);
  });

  ipcMain.handle('extensions:install-oix-file', async (_event, rawFilePath) => {
    const rawPath = String(rawFilePath ?? '').trim();
    if (!rawPath) {
      return { ok: false, error: '无效的 .oix 文件路径。' };
    }
    let resolvedFile: string;
    try {
      resolvedFile = fs.realpathSync(path.resolve(rawPath));
    } catch {
      return { ok: false, error: '找不到指定的 .oix 文件。' };
    }
    if (!resolvedFile.toLowerCase().endsWith('.oix')) {
      return { ok: false, error: '仅支持安装 .oix 扩展包文件。' };
    }

    // Confine programmatic `.oix` path installs to `<oboxHome>/updates`, `<oboxHome>/storage/<extId>`, or `<userExtensionsDir>/*/(storage|data)`
    const currentHome = getCurrentOboxHome();
    const updatesBase = path.resolve(currentHome, 'updates');
    const globalStorageBase = path.resolve(currentHome, 'storage');
    const userExtsBase = path.resolve(deps.getUserExtensionsDir());
    const norm = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);
    const resolveRealOrNormalized = (base: string) => {
      try {
        return fs.realpathSync(base);
      } catch {
        return path.resolve(base);
      }
    };
    const inDir = (target: string, base: string) => {
      const b = norm(resolveRealOrNormalized(base));
      return norm(target).startsWith(b.endsWith(path.sep) ? b : `${b}${path.sep}`);
    };

    let allowed = inDir(resolvedFile, updatesBase) || inDir(resolvedFile, globalStorageBase);
    if (!allowed && inDir(resolvedFile, userExtsBase)) {
      const realUserBase = resolveRealOrNormalized(userExtsBase);
      const rel = path.relative(norm(realUserBase), norm(resolvedFile)).split(path.sep);
      if (rel.length >= 3 && (rel[1] === 'storage' || rel[1] === 'data')) {
        allowed = true;
      }
    }
    if (!allowed) {
      return {
        ok: false,
        error: '安全策略拦截：仅允许安装位于 obox 更新目录或扩展存储目录中的 .oix 文件。',
      };
    }

    const targetExtId = peekOixExtensionIdFromFile(resolvedFile);
    const wasReleased = targetExtId
      ? await deps.nativeExtManager.releaseForOverwrite(targetExtId).catch(() => false)
      : false;
    const result = await installOixFileFromDiskAsync(deps.getUserExtensionsDir(), resolvedFile);
    if (result.ok) {
      await fs.promises.unlink(resolvedFile).catch(() => {});
    }
    return finalizeOixResult(result, wasReleased);
  });

  ipcMain.handle('extensions:download-and-install-oix', async (_event, rawPayload) => {
    const payload = asRecord<{
      url?: string;
      fileName?: string;
      expectedSha256?: string;
      headers?: Record<string, string>;
      extensionId?: string;
      timeoutMs?: number;
    }>(rawPayload);
    const cleanUrl = String(payload.url ?? '').trim();
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
      return { ok: false, error: '无效的扩展下载地址（仅支持 HTTP/HTTPS）。' };
    }

    const callerExtId =
      typeof payload.extensionId === 'string' && payload.extensionId.trim()
        ? payload.extensionId.trim()
        : undefined;
    if (callerExtId && deps.permissionManager) {
      try {
        await deps.permissionManager.enforcePermission(callerExtId, OBOX_PERMISSIONS.NET_ACCESS, {
          target: cleanUrl,
        });
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    const rawFileName = String(payload.fileName ?? '').trim();
    const cleanedName = rawFileName
      .replace(/[/\\:*?"<>|\x00-\x1f]/g, '-')
      .replace(/\.{2,}/g, '.')
      .trim();
    const safeFileName =
      cleanedName && cleanedName !== '.' && cleanedName !== '..'
        ? cleanedName.toLowerCase().endsWith('.oix')
          ? cleanedName
          : `${cleanedName}.oix`
        : `extension-${Date.now()}.oix`;

    const updatesDir = path.join(getCurrentOboxHome(), 'updates');
    await fs.promises.mkdir(updatesDir, { recursive: true });
    const stagedPath = path.join(
      updatesDir,
      `mkt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safeFileName}`,
    );

    try {
      const dlRes = await proxiedDownloadFile(cleanUrl, stagedPath, {
        expectedSha256:
          typeof payload.expectedSha256 === 'string' && payload.expectedSha256.trim()
            ? payload.expectedSha256.trim()
            : undefined,
        headers: {
          'User-Agent': 'obox-marketplace-installer/1.0',
          ...(payload.headers && typeof payload.headers === 'object' ? payload.headers : {}),
        },
        timeoutMs: typeof payload.timeoutMs === 'number' ? payload.timeoutMs : 180_000,
        extensionId: callerExtId,
        permissionManager: deps.permissionManager,
        onProgress: (progress) => {
          deps.broadcastToAllWindows('net:download-progress', progress);
        },
      });
      if (!dlRes.ok) {
        return {
          ok: false,
          error: dlRes.error || `下载扩展安装包失败 (HTTP ${dlRes.status || 0})。`,
        };
      }

      const targetExtId = peekOixExtensionIdFromFile(stagedPath);
      const wasReleased = targetExtId
        ? await deps.nativeExtManager.releaseForOverwrite(targetExtId).catch(() => false)
        : false;
      const result = await installOixFileFromDiskAsync(deps.getUserExtensionsDir(), stagedPath);
      return finalizeOixResult(result, wasReleased);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      await fs.promises.unlink(stagedPath).catch(() => {});
    }
  });

  ipcMain.handle('extensions:read-readme', async (_event, rawTarget) => {
    const query =
      typeof rawTarget === 'string'
        ? { extensionId: rawTarget.trim(), folderName: rawTarget.trim() }
        : asRecord<{ extensionId?: string; folderName?: string }>(rawTarget);
    const rawId = String(query.extensionId ?? '').trim();
    const rawFolder = String(query.folderName ?? '').trim();
    const clean = (s: string) => s.replace(/[^a-zA-Z0-9._-]/g, '');
    const candidates = new Set<string>();
    if (clean(rawFolder)) candidates.add(clean(rawFolder));
    if (clean(rawId)) {
      candidates.add(clean(rawId));
      if (rawId.endsWith('.obox')) {
        candidates.add(clean(rawId.slice(0, -'.obox'.length)));
      }
    }
    if (candidates.size === 0) {
      return { ok: false, found: false, content: '' };
    }

    const roots = [deps.getUserExtensionsDir(), deps.systemExtensionsDir];
    const readmeNames = ['README.md', 'readme.md', 'Readme.md', 'README.MD'];
    const MAX_README_BYTES = 512 * 1024;

    for (const rootDir of roots) {
      let realRoot: string;
      try {
        realRoot = fs.realpathSync(path.resolve(rootDir));
      } catch {
        continue;
      }
      for (const folder of candidates) {
        if (!folder || folder === '.' || folder === '..') continue;
        const candidateDir = path.join(realRoot, folder);
        let realDir: string;
        try {
          realDir = fs.realpathSync(candidateDir);
        } catch {
          continue;
        }
        const rootPrefix = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`;
        if (
          process.platform === 'win32'
            ? !realDir.toLowerCase().startsWith(rootPrefix.toLowerCase())
            : !realDir.startsWith(rootPrefix)
        ) {
          continue;
        }
        for (const name of readmeNames) {
          const filePath = path.join(realDir, name);
          try {
            const realFile = fs.realpathSync(filePath);
            const dirPrefix = realDir.endsWith(path.sep) ? realDir : `${realDir}${path.sep}`;
            if (
              process.platform === 'win32'
                ? !realFile.toLowerCase().startsWith(dirPrefix.toLowerCase())
                : !realFile.startsWith(dirPrefix)
            ) {
              continue;
            }
            const stat = await fs.promises.stat(realFile);
            if (!stat.isFile() || stat.size > MAX_README_BYTES) continue;
            const content = await fs.promises.readFile(realFile, 'utf-8');
            return { ok: true, found: true, content, path: realFile };
          } catch {
            // Try next candidate filename
          }
        }
      }
    }

    return { ok: true, found: false, content: '' };
  });

  ipcMain.handle('extensions:uninstall-user-extension', async (_event, rawTarget) => {
    let folder = '';
    let extensionId = '';
    let appIds: string[] = [];
    if (typeof rawTarget === 'string') {
      folder = rawTarget.trim();
      extensionId = folder;
    } else if (rawTarget && typeof rawTarget === 'object') {
      const rec = rawTarget as {
        folderName?: unknown;
        extensionId?: unknown;
        appIds?: unknown;
      };
      folder = typeof rec.folderName === 'string' ? rec.folderName.trim() : '';
      extensionId = typeof rec.extensionId === 'string' ? rec.extensionId.trim() : '';
      if (!folder) folder = extensionId;
      if (!extensionId) extensionId = folder;
      if (Array.isArray(rec.appIds)) {
        appIds = rec.appIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
      }
    }

    if (!folder) {
      return { ok: false, error: '无效的扩展卸载目标。' };
    }

    // Close any open micro-app child windows belonging to this extension first
    const openChildIds = deps.childManager.list();
    for (const childId of openChildIds) {
      const matchesApp = appIds.some(
        (appId) => childId === appId || childId === `float-${appId}` || childId.startsWith(`${appId}-`),
      );
      const matchesExt =
        childId.toLowerCase().includes(extensionId.toLowerCase()) ||
        childId.toLowerCase().includes(folder.toLowerCase());
      if (matchesApp || matchesExt) {
        deps.childManager.close(childId);
      }
    }

    // Close any open SQLite database handles under `<userExtensionsDir>/<folder>/data`
    try {
      deps.sqliteManager.closeExtension(folder);
      if (extensionId && extensionId !== folder) {
        deps.sqliteManager.closeExtension(extensionId);
      }
    } catch {
      // Ignore SQLite close errors
    }

    // Ensure any loaded native DLL/SO/PYD handle (including Python worker subprocess) is released before deleting files on Windows
    const releaseTargets = Array.from(new Set([extensionId, folder].filter(Boolean)));
    for (const targetId of releaseTargets) {
      await deps.nativeExtManager.releaseForOverwrite(targetId).catch(() => {});
    }

    const result = uninstallUserExtensionFromDisk(deps.getUserExtensionsDir(), folder);
    if (result.ok) {
      await notifyExtensionsChanged();
    }
    return result;
  });

  type Sender = {
    id: number;
    once: (event: 'destroyed', listener: () => void) => void;
    isDestroyed: () => boolean;
  };
  const tracked = new WeakSet<Sender>();
  ipcMain.handle('native-ext:activate', async (event, rawPayload) => {
    const { sender } = event as { sender: Sender };
    const owner = sender.id;
    if (!tracked.has(sender)) {
      tracked.add(sender);
      sender.once('destroyed', () => deps.nativeExtManager.releaseOwner(owner));
    }
    const payload = asRecord<{
      extensionId?: string;
      folderName?: string;
      extensionDir?: string;
      runtime?: 'rust' | 'python';
      entry?: string;
      entryRel?: string;
      contextJson?: string;
    }>(rawPayload);
    const runtime = payload.runtime === 'python' ? 'python' : 'rust';
    const outcome = await deps.nativeExtManager.activate({
      extensionId: String(payload.extensionId ?? ''),
      folderName: payload.folderName ? String(payload.folderName) : undefined,
      extensionDir: payload.extensionDir ? String(payload.extensionDir) : undefined,
      runtime,
      entry: payload.entry ? String(payload.entry) : undefined,
      entryRel: payload.entryRel ? String(payload.entryRel) : undefined,
      contextJson: String(payload.contextJson ?? '{}'),
    }, owner);
    if (sender.isDestroyed()) deps.nativeExtManager.releaseOwner(owner);
    return outcome;
  });

  ipcMain.handle('native-ext:invoke-command', async (_event, rawPayload) => {
    const payload = asRecord<{
      extensionId?: string;
      runtime?: 'rust' | 'python';
      commandId?: string;
      argsJson?: string;
      contextJson?: string;
    }>(rawPayload);
    const runtime = payload.runtime === 'python' ? 'python' : 'rust';
    return deps.nativeExtManager.invokeCommand({
      extensionId: String(payload.extensionId ?? ''),
      runtime,
      commandId: String(payload.commandId ?? ''),
      argsJson: String(payload.argsJson ?? '[]'),
      contextJson: typeof payload.contextJson === 'string' ? payload.contextJson : undefined,
    });
  });

  ipcMain.handle('native-ext:deactivate', async (event, rawPayload) => {
    const payload = asRecord<{ extensionId?: string; runtime?: 'rust' | 'python' }>(rawPayload);
    const runtime = payload.runtime === 'python' ? 'python' : 'rust';
    return deps.nativeExtManager.deactivate({
      extensionId: String(payload.extensionId ?? ''),
      runtime,
    }, (event as { sender: Sender }).sender.id);
  });
}
