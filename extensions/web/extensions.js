/**
 * web.obox — System Extension Lifecycle Entrypoint
 *
 * Registers `web.toggle`, `web.start`, `web.stop`, and `web.openBrowser` commands.
 * All HTTP serving and micro-frontend RPC business logic run inside the Electron main process.
 */

function readWebHostPort(obox) {
  const cfg = obox.workspace.getConfiguration('web');
  const rawHost = cfg.get('host');
  const rawPort = cfg.get('port');
  const host = typeof rawHost === 'string' && rawHost.trim() ? rawHost.trim() : '127.0.0.1';
  const port = Number(rawPort) || 18080;
  return { host, port };
}

function getBridge() {
  return typeof window !== 'undefined' && window.electronAPI ? window.electronAPI : null;
}

export function activate(context, obox) {
  context.subscriptions.push(
    obox.commands.registerCommand('web.toggle', async () => {
      const api = getBridge();
      if (!api || typeof api.webServerToggle !== 'function') return null;
      return api.webServerToggle(readWebHostPort(obox));
    }),
    obox.commands.registerCommand('web.start', async () => {
      const api = getBridge();
      if (!api || typeof api.webServerStart !== 'function') return null;
      return api.webServerStart(readWebHostPort(obox));
    }),
    obox.commands.registerCommand('web.stop', async () => {
      const api = getBridge();
      if (!api || typeof api.webServerStop !== 'function') return null;
      return api.webServerStop();
    }),
    obox.commands.registerCommand('web.openBrowser', async () => {
      const api = getBridge();
      if (!api || typeof api.webServerGetStatus !== 'function') return false;
      const status = await api.webServerGetStatus();
      if (status && status.running && status.url) {
        const browseUrl = status.url
          .replace(/^http:\/\/0\.0\.0\.0:/i, 'http://127.0.0.1:')
          .replace(/^http:\/\/\[::\]:/i, 'http://[::1]:');
        return obox.env.openExternal(browseUrl);
      }
      return false;
    }),
  );
}

export function deactivate() {
  const api = getBridge();
  if (api && typeof api.webServerStop === 'function') {
    void api.webServerStop().catch(() => {});
  }
}
