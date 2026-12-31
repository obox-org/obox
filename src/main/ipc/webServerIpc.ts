import type { WebServerStartOptions, WebServerStatus, WebServerSyncedState } from '../system/webServer';
import { asRecord, type RegisterIpcDeps } from './types';

const FALLBACK_STATUS: WebServerStatus = {
  state: 'stopped',
  running: false,
  host: '127.0.0.1',
  port: 18080,
  url: null,
  startedAt: null,
  commandApiEnabled: true,
  apiToken: null,
  commandEndpoint: null,
};

export function registerWebServerIpcHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain, webServerManager } = deps;

  ipcMain.handle('web-server:get-status', () =>
    webServerManager ? webServerManager.getStatus() : { ...FALLBACK_STATUS },
  );

  ipcMain.handle('web-server:start', async (_event, rawOptions) => {
    if (!webServerManager) {
      return { ...FALLBACK_STATUS, state: 'error', error: 'Web server is only available in the main process.' };
    }
    const opts = asRecord<WebServerStartOptions>(rawOptions);
    return webServerManager.start({
      host: typeof opts.host === 'string' ? opts.host : undefined,
      port: typeof opts.port === 'number' ? opts.port : undefined,
      commandApiEnabled:
        typeof opts.commandApiEnabled === 'boolean' ? opts.commandApiEnabled : undefined,
    });
  });

  ipcMain.handle('web-server:stop', async () =>
    webServerManager ? webServerManager.stop() : { ...FALLBACK_STATUS },
  );

  ipcMain.handle('web-server:toggle', async (_event, rawOptions) => {
    if (!webServerManager) {
      return { ...FALLBACK_STATUS, state: 'error', error: 'Web server is only available in the main process.' };
    }
    const opts = asRecord<WebServerStartOptions>(rawOptions);
    return webServerManager.toggle({
      host: typeof opts.host === 'string' ? opts.host : undefined,
      port: typeof opts.port === 'number' ? opts.port : undefined,
      commandApiEnabled:
        typeof opts.commandApiEnabled === 'boolean' ? opts.commandApiEnabled : undefined,
    });
  });

  ipcMain.handle('web-server:rotate-token', () =>
    webServerManager ? webServerManager.rotateApiToken() : { ...FALLBACK_STATUS },
  );

  ipcMain.handle('web-server:sync-state', (_event, rawState) => {
    if (!webServerManager) return false;
    const state = asRecord<WebServerSyncedState>(rawState);
    webServerManager.updateSyncedState(state);
    return true;
  });

  ipcMain.handle('web-server:exec-command-reply', (_event, rawPayload) => {
    const payload = asRecord<{
      requestId: string;
      ok: boolean;
      found: boolean;
      result?: unknown;
      error?: string;
    }>(rawPayload);
    if (typeof payload.requestId !== 'string' || !payload.requestId) return false;
    return (
      deps.replyWebServerCommandResult?.({
        requestId: payload.requestId,
        ok: Boolean(payload.ok),
        found: Boolean(payload.found),
        result: payload.result,
        error: typeof payload.error === 'string' ? payload.error : undefined,
      }) ?? false
    );
  });
}
