/**
 * web.obox — System Extension Lifecycle Entrypoint
 *
 * Registers `web.toggle`, `web.start`, `web.stop`, `web.openBrowser`,
 * `web.copyApiToken`, `web.rotateApiToken`, and `web.copyCommandCurl` commands.
 * All HTTP serving and micro-frontend RPC business logic run inside the Electron main process.
 */

function readWebConfig(obox) {
  const cfg = obox.workspace.getConfiguration('web');
  const rawHost = cfg.get('host');
  const rawPort = cfg.get('port');
  const rawCommandApiEnabled = cfg.get('commandApiEnabled');
  const host = typeof rawHost === 'string' && rawHost.trim() ? rawHost.trim() : '127.0.0.1';
  const port = Number(rawPort) || 18080;
  const commandApiEnabled = rawCommandApiEnabled !== false;
  return { host, port, commandApiEnabled };
}

function getBridge() {
  return typeof window !== 'undefined' && window.electronAPI ? window.electronAPI : null;
}

function normalizeReachableUrl(url) {
  return String(url || '')
    .replace(/^http:\/\/0\.0\.0\.0:/i, 'http://127.0.0.1:')
    .replace(/^http:\/\/\[::\]:/i, 'http://[::1]:');
}

export function activate(context, obox) {
  context.subscriptions.push(
    obox.commands.registerCommand('web.toggle', async () => {
      const api = getBridge();
      if (!api || typeof api.webServerToggle !== 'function') return null;
      return api.webServerToggle(readWebConfig(obox));
    }),
    obox.commands.registerCommand('web.start', async () => {
      const api = getBridge();
      if (!api || typeof api.webServerStart !== 'function') return null;
      return api.webServerStart(readWebConfig(obox));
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
        return obox.env.openExternal(normalizeReachableUrl(status.url));
      }
      return false;
    }),
    obox.commands.registerCommand('web.copyApiToken', async () => {
      const api = getBridge();
      if (!api || typeof api.webServerGetStatus !== 'function') return false;
      const status = await api.webServerGetStatus();
      if (!status || !status.running || !status.apiToken) {
        obox.window.showWarningMessage('Web server is not running or Command API is disabled.');
        return false;
      }
      await obox.env.clipboard.writeText(status.apiToken);
      obox.window.showInformationMessage('Copied Web Command API Bearer Token.');
      return true;
    }),
    obox.commands.registerCommand('web.rotateApiToken', async () => {
      const api = getBridge();
      if (!api || typeof api.webServerRotateToken !== 'function') return null;
      const next = await api.webServerRotateToken();
      if (next && next.apiToken) {
        await obox.env.clipboard.writeText(next.apiToken);
        obox.window.showInformationMessage('Rotated Web Command API token and copied to clipboard.');
      }
      return next;
    }),
    obox.commands.registerCommand('web.copyCommandCurl', async (sampleCommand) => {
      const api = getBridge();
      if (!api || typeof api.webServerGetStatus !== 'function') return false;
      const status = await api.webServerGetStatus();
      if (!status || !status.running || !status.url || !status.apiToken) {
        obox.window.showWarningMessage('Web server is not running or Command API is disabled.');
        return false;
      }
      const endpoint = `${normalizeReachableUrl(status.url)}/api/commands/execute`;
      const cmdId =
        typeof sampleCommand === 'string' && sampleCommand.trim()
          ? sampleCommand.trim()
          : 'obox.openSettings';
      const snippet = `curl -X POST "${endpoint}" -H "Authorization: Bearer ${status.apiToken}" -H "Content-Type: application/json" -d '${JSON.stringify({ command: cmdId, args: [] })}'`;
      await obox.env.clipboard.writeText(snippet);
      obox.window.showInformationMessage('Copied HTTP POST curl example to clipboard.');
      return true;
    }),
  );
}

export function deactivate() {
  const api = getBridge();
  if (api && typeof api.webServerStop === 'function') {
    void api.webServerStop().catch(() => {});
  }
}
