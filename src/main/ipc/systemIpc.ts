import fs from 'node:fs';
import path from 'node:path';
import { getOboxNativeAddon } from '../native/oboxNative';
import {
  getAiPublicConfig,
  listAiModels,
  runSingleTurnAiChat,
  setAiConfig,
  type AiChatRequest,
  type AiConfig,
} from '../system/aiService';
import { launchWindowsMstsc, type MstscLaunchOptions } from '../system/mstscLauncher';
import {
  getProxyConfig,
  proxiedFetch,
  setProxyConfig,
  testProxyConnection,
  type NetFetchOptions,
  type ProxyConfig,
} from '../system/netProxy';
import { isSafeExternalUrl } from '../windows/childWindowManager';
import { parseOboxProtocolUrl } from '../../shared/protocolUrl';
import { asRecord, type RegisterIpcDeps } from './types';

function registerDesktopSystemHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain, dialog, shell, clipboard } = deps;

  ipcMain.handle('dialog:show-open', async (_event, rawOpts) =>
    dialog.showOpenDialog(asRecord<Record<string, unknown>>(rawOpts)),
  );
  ipcMain.handle('dialog:show-save', async (_event, rawOpts) =>
    dialog.showSaveDialog(asRecord<Record<string, unknown>>(rawOpts)),
  );
  ipcMain.handle('shell:open-external', async (_event, rawUrl) => {
    const url = String(rawUrl || '');
    const parsedProtocol = parseOboxProtocolUrl(url);
    if (parsedProtocol) {
      deps.onOpenProtocolUrl?.(parsedProtocol.rawUrl);
      return true;
    }
    if (!isSafeExternalUrl(url)) return false;
    await shell.openExternal(url);
    return true;
  });
  ipcMain.handle('shell:open-path', async (_event, rawPath) => {
    const targetPath = String(rawPath || '').trim();
    if (!targetPath || !fs.existsSync(targetPath)) {
      return { ok: false, error: 'Path does not exist' };
    }
    const errMsg = await shell.openPath(targetPath);
    return errMsg ? { ok: false, error: errMsg } : { ok: true };
  });
  ipcMain.handle('shell:show-in-folder', (_event, rawPath) => {
    const targetPath = String(rawPath || '').trim();
    if (!targetPath || !fs.existsSync(targetPath)) return false;
    shell.showItemInFolder(targetPath);
    return true;
  });
  ipcMain.handle('clipboard:read-text', () => clipboard.readText());
  ipcMain.handle('clipboard:write-text', (_event, rawText) => {
    clipboard.writeText(String(rawText ?? ''));
  });
  ipcMain.handle('clipboard:write-image', (_event, rawDataUrl) => {
    const raw = String(rawDataUrl ?? '').trim();
    if (!raw || !deps.nativeImage || typeof clipboard.writeImage !== 'function') {
      return false;
    }
    const dataUrl = raw.startsWith('data:') ? raw : `data:image/png;base64,${raw}`;
    const img = deps.nativeImage.createFromDataURL(dataUrl);
    if (!img || img.isEmpty()) return false;
    clipboard.writeImage(img);
    return true;
  });
  ipcMain.handle('env:list-capture-sources', async (_event, rawOpts) => {
    if (!deps.desktopCapturer) {
      return { ok: false, sources: [], error: 'desktopCapturer is not available in this runtime.' };
    }
    const opts = asRecord<{ includeWindows?: boolean; thumbWidth?: number; thumbHeight?: number }>(
      rawOpts,
    );
    const types: Array<'screen' | 'window'> = opts.includeWindows
      ? ['screen', 'window']
      : ['screen'];
    const tw = typeof opts.thumbWidth === 'number' && opts.thumbWidth > 0 ? opts.thumbWidth : 320;
    const th = typeof opts.thumbHeight === 'number' && opts.thumbHeight > 0 ? opts.thumbHeight : 180;
    try {
      const sources = await deps.desktopCapturer.getSources({
        types,
        thumbnailSize: { width: Math.min(1280, tw), height: Math.min(720, th) },
      });
      return {
        ok: true,
        sources: sources.map((s) => ({
          id: s.id,
          name: s.name,
          displayId: s.display_id ?? '',
          kind: s.id.startsWith('screen:') ? 'screen' : 'window',
          thumbnailDataUrl: s.thumbnail?.toDataURL?.() ?? '',
        })),
      };
    } catch (err) {
      return {
        ok: false,
        sources: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
  ipcMain.handle('env:capture-screen', async (_event, rawOpts) => {
    if (!deps.desktopCapturer) {
      return { ok: false, error: 'desktopCapturer is not available in this runtime.' };
    }
    const opts = asRecord<{
      sourceId?: string;
      displayId?: string;
      maxWidth?: number;
      maxHeight?: number;
      includeWindows?: boolean;
    }>(rawOpts);
    try {
      const primary = deps.screen?.getPrimaryDisplay();
      const scaleFactor = Math.max(1, Number(primary?.scaleFactor ?? 1));
      const baseW = Math.round((primary?.bounds?.width ?? primary?.workArea?.width ?? 1920) * scaleFactor);
      const baseH = Math.round((primary?.bounds?.height ?? primary?.workArea?.height ?? 1080) * scaleFactor);
      const maxW = typeof opts.maxWidth === 'number' && opts.maxWidth > 0 ? opts.maxWidth : 3840;
      const maxH = typeof opts.maxHeight === 'number' && opts.maxHeight > 0 ? opts.maxHeight : 2160;
      const reqW = Math.max(320, Math.min(maxW, baseW));
      const reqH = Math.max(200, Math.min(maxH, baseH));

      const types: Array<'screen' | 'window'> = opts.includeWindows
        ? ['screen', 'window']
        : ['screen'];
      const sources = await deps.desktopCapturer.getSources({
        types,
        thumbnailSize: { width: reqW, height: reqH },
      });
      if (sources.length === 0) {
        return { ok: false, error: 'No screen capture source available.' };
      }
      const picked =
        (opts.sourceId ? sources.find((s) => s.id === opts.sourceId) : undefined) ??
        (opts.displayId ? sources.find((s) => s.display_id === opts.displayId) : undefined) ??
        sources[0];
      const dataUrl = picked.thumbnail?.toDataURL?.() ?? '';
      const size = picked.thumbnail?.getSize?.() ?? { width: reqW, height: reqH };
      return {
        ok: Boolean(dataUrl),
        sourceId: picked.id,
        name: picked.name,
        displayId: picked.display_id ?? '',
        width: size.width,
        height: size.height,
        scaleFactor,
        dataUrl,
        sources: sources.map((s) => ({
          id: s.id,
          name: s.name,
          displayId: s.display_id ?? '',
          kind: s.id.startsWith('screen:') ? 'screen' : 'window',
        })),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
  ipcMain.handle('env:select-screen-region', async (_event, rawOpts) => {
    if (!deps.onSelectScreenRegion) {
      return { ok: false, canceled: true, error: 'Screen overlay manager is unavailable.' };
    }
    return deps.onSelectScreenRegion(asRecord<Record<string, unknown>>(rawOpts));
  });
  ipcMain.handle('screen-overlay:complete', (_event, rawPayload) => {
    if (!deps.onCompleteScreenRegion) return false;
    return deps.onCompleteScreenRegion(asRecord<Record<string, unknown>>(rawPayload));
  });
  ipcMain.handle('screen-overlay:cancel', (_event, rawSessionId) => {
    if (!deps.onCancelScreenRegion) return false;
    return deps.onCancelScreenRegion(
      typeof rawSessionId === 'string' && rawSessionId.trim() ? rawSessionId.trim() : undefined,
    );
  });
  ipcMain.handle('env:set-recording-indicator', (_event, rawOpts) => {
    if (!deps.onSetRecordingIndicator) return false;
    return deps.onSetRecordingIndicator(asRecord<Record<string, unknown>>(rawOpts));
  });
  ipcMain.handle('system:launch-mstsc', (_event, rawOptions) =>
    launchWindowsMstsc(asRecord<MstscLaunchOptions>(rawOptions)),
  );
}

function registerFileSystemHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain, fsGuard } = deps;

  ipcMain.handle('fs:read-file', async (_event, rawPath, rawExtensionId) => {
    const filePath = await fsGuard.assertAuthorized({
      extensionId: typeof rawExtensionId === 'string' ? rawExtensionId : undefined,
      operation: 'readFile',
      targetPath: String(rawPath ?? ''),
    });
    return fs.readFileSync(filePath, 'utf-8');
  });

  ipcMain.handle('fs:write-file', async (_event, rawPath, rawContent, rawExtensionId) => {
    const filePath = await fsGuard.assertAuthorized({
      extensionId: typeof rawExtensionId === 'string' ? rawExtensionId : undefined,
      operation: 'writeFile',
      targetPath: String(rawPath ?? ''),
    });
    const content = String(rawContent ?? '');
    const native = getOboxNativeAddon();
    if (native) return native.writeFileAtomic(filePath, content);

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, 'utf-8');
    return true;
  });

  ipcMain.handle('fs:write-base64-file', async (_event, rawPath, rawBase64, rawExtensionId) => {
    const trimmed = String(rawPath || '').trim();
    if (!trimmed) return false;
    const filePath = await fsGuard.assertAuthorized({
      extensionId: typeof rawExtensionId === 'string' ? rawExtensionId : undefined,
      operation: 'writeBase64File',
      targetPath: trimmed,
    });
    const raw = String(rawBase64 ?? '');
    const cleaned = raw.includes(',') && raw.startsWith('data:') ? raw.slice(raw.indexOf(',') + 1) : raw;
    const buf = Buffer.from(cleaned, 'base64');
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, buf);
    return true;
  });

  ipcMain.handle('fs:stat', async (_event, rawPath, rawExtensionId) => {
    const filePath = await fsGuard.assertAuthorized({
      extensionId: typeof rawExtensionId === 'string' ? rawExtensionId : undefined,
      operation: 'stat',
      targetPath: String(rawPath ?? ''),
    });
    const native = getOboxNativeAddon();
    if (native) return native.statPath(filePath);

    const stat = fs.statSync(filePath);
    return {
      isFile: stat.isFile(),
      isDirectory: stat.isDirectory(),
      size: stat.size,
      ctime: stat.ctimeMs,
      mtime: stat.mtimeMs,
    };
  });

  ipcMain.handle('fs:read-directory', async (_event, rawPath, rawExtensionId) => {
    const dirPath = await fsGuard.assertAuthorized({
      extensionId: typeof rawExtensionId === 'string' ? rawExtensionId : undefined,
      operation: 'readDirectory',
      targetPath: String(rawPath ?? ''),
    });
    const native = getOboxNativeAddon();
    if (native) return native.readDirEntries(dirPath);

    return fs.readdirSync(dirPath, { withFileTypes: true }).map((entry) => ({
      name: entry.name,
      type: entry.isDirectory() ? 'directory' : entry.isSymbolicLink() ? 'symlink' : 'file',
    }));
  });

  ipcMain.handle('fs:create-directory', async (_event, rawPath, rawExtensionId) => {
    const dirPath = await fsGuard.assertAuthorized({
      extensionId: typeof rawExtensionId === 'string' ? rawExtensionId : undefined,
      operation: 'createDirectory',
      targetPath: String(rawPath ?? ''),
    });
    fs.mkdirSync(dirPath, { recursive: true });
    return true;
  });

  ipcMain.handle('fs:delete', async (_event, rawPath, recursive, rawExtensionId) => {
    const targetPath = await fsGuard.assertAuthorized({
      extensionId: typeof rawExtensionId === 'string' ? rawExtensionId : undefined,
      operation: 'delete',
      targetPath: String(rawPath ?? ''),
      recursive: Boolean(recursive),
    });
    fs.rmSync(targetPath, { recursive: Boolean(recursive), force: true });
    return true;
  });
}

function registerNetworkAndAiHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain } = deps;

  ipcMain.handle('proxy:get-config', () => getProxyConfig());

  ipcMain.handle('proxy:set-config', (_event, rawConfig) => {
    const patch = asRecord<ProxyConfig>(rawConfig);
    return setProxyConfig(patch, deps.session);
  });

  ipcMain.handle('proxy:test', async (_event, rawConfig, rawTargetUrl) => {
    const override = rawConfig ? asRecord<ProxyConfig>(rawConfig) : undefined;
    const targetUrl =
      typeof rawTargetUrl === 'string' && rawTargetUrl.trim() ? rawTargetUrl.trim() : undefined;
    return testProxyConnection(override, targetUrl);
  });

  ipcMain.handle('net:fetch', async (_event, rawUrl, rawOptions) => {
    const options = asRecord<NetFetchOptions>(rawOptions);
    return proxiedFetch(String(rawUrl ?? ''), options);
  });

  ipcMain.handle('ai:set-config', (_event, rawConfig) => {
    const patch = asRecord<AiConfig>(rawConfig);
    return setAiConfig(patch);
  });

  ipcMain.handle('ai:get-config', () => getAiPublicConfig());

  ipcMain.handle('ai:list-models', async (_event, rawOverride) => {
    const override = rawOverride ? asRecord<AiConfig>(rawOverride) : undefined;
    return listAiModels(override);
  });

  ipcMain.handle('ai:chat', async (_event, rawRequest, rawOverride) => {
    const req = asRecord<AiChatRequest>(rawRequest);
    const override = rawOverride ? asRecord<AiConfig>(rawOverride) : undefined;
    return runSingleTurnAiChat(
      {
        prompt: String(req.prompt ?? ''),
        systemPrompt: typeof req.systemPrompt === 'string' ? req.systemPrompt : undefined,
        images: Array.isArray(req.images) ? req.images : undefined,
        model: typeof req.model === 'string' ? req.model : undefined,
        maxTokens: typeof req.maxTokens === 'number' ? req.maxTokens : undefined,
        temperature: typeof req.temperature === 'number' ? req.temperature : undefined,
        contextLength: typeof req.contextLength === 'number' ? req.contextLength : undefined,
      },
      override,
    );
  });
}

export function registerSystemIpcHandlers(deps: RegisterIpcDeps): void {
  registerDesktopSystemHandlers(deps);
  registerFileSystemHandlers(deps);
  registerNetworkAndAiHandlers(deps);
}
