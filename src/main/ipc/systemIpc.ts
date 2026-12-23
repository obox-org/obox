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
  ipcMain.handle('system:launch-mstsc', (_event, rawOptions) =>
    launchWindowsMstsc(asRecord<MstscLaunchOptions>(rawOptions)),
  );
}

function registerFileSystemHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain } = deps;

  ipcMain.handle('fs:read-file', (_event, rawPath) => fs.readFileSync(String(rawPath), 'utf-8'));

  ipcMain.handle('fs:write-file', (_event, rawPath, rawContent) => {
    const filePath = String(rawPath);
    const content = String(rawContent ?? '');
    const native = getOboxNativeAddon();
    if (native) return native.writeFileAtomic(filePath, content);

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, 'utf-8');
    return true;
  });

  ipcMain.handle('fs:stat', (_event, rawPath) => {
    const filePath = String(rawPath);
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

  ipcMain.handle('fs:read-directory', (_event, rawPath) => {
    const dirPath = String(rawPath);
    const native = getOboxNativeAddon();
    if (native) return native.readDirEntries(dirPath);

    return fs.readdirSync(dirPath, { withFileTypes: true }).map((entry) => ({
      name: entry.name,
      type: entry.isDirectory() ? 'directory' : entry.isSymbolicLink() ? 'symlink' : 'file',
    }));
  });

  ipcMain.handle('fs:create-directory', (_event, rawPath) => {
    fs.mkdirSync(String(rawPath), { recursive: true });
    return true;
  });

  ipcMain.handle('fs:delete', (_event, rawPath, recursive) => {
    fs.rmSync(String(rawPath), { recursive: Boolean(recursive), force: true });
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
