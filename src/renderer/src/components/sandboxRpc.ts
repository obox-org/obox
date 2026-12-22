import type {
  InputBoxOptions,
  MstscLaunchOptions,
  OboxAPI,
  OpenNewWindowOptions,
  QuickPickItem,
  QuickPickOptions,
} from '../api/types';
import type { AppContribution, LocaleCode, ThemeContribution } from '../core/types';

/**
 * Lightweight RPC bridge injected into sandboxed HTML micro-frontends so pure HTML extensions
 * can call `await window.obox.window.openWindow(...)`, `window.obox.commands.executeCommand(...)`, etc.
 */
const SANDBOX_OBOX_SHIM = `<script>
(function(){
  if (window.obox) return;
  var pending = new Map();
  var seq = 0;
  var MAX_PENDING = 64;
  var RPC_TIMEOUT_MS = 30000;
  function settle(id, fn, val) {
    var entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    fn(val);
  }
  function call(method, args) {
    return new Promise(function(resolve, reject) {
      if (pending.size >= MAX_PENDING) {
        var oldestKey = pending.keys().next().value;
        if (oldestKey !== undefined) {
          var oldest = pending.get(oldestKey);
          pending.delete(oldestKey);
          if (oldest) {
            clearTimeout(oldest.timer);
            oldest.reject(new Error('obox RPC queue overflow'));
          }
        }
      }
      var id = 'rpc_' + (++seq) + '_' + Date.now();
      var timer = setTimeout(function() {
        var entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        entry.reject(new Error('obox RPC timeout: ' + method));
      }, RPC_TIMEOUT_MS);
      pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      window.parent.postMessage({ type: 'obox:rpc', requestId: id, method: method, args: args || [] }, '*');
    });
  }
  function onMessage(e) {
    if (!e.data || e.data.type !== 'obox:rpc:result') return;
    var p = pending.get(e.data.requestId);
    if (!p) return;
    if (e.data.error) settle(e.data.requestId, p.reject, new Error(e.data.error));
    else settle(e.data.requestId, p.resolve, e.data.result);
  }
  function cleanup() {
    window.removeEventListener('message', onMessage);
    pending.forEach(function(entry) { clearTimeout(entry.timer); });
    pending.clear();
  }
  window.addEventListener('message', onMessage);
  window.addEventListener('pagehide', cleanup);
  window.addEventListener('unload', cleanup);
  window.obox = {
    commands: {
      executeCommand: function(cmd) { return call('commands.executeCommand', Array.prototype.slice.call(arguments)); }
    },
    window: {
      openWindow: function(opts) { return call('window.openWindow', [opts]); },
      showInformationMessage: function(msg) { return call('window.showInformationMessage', Array.prototype.slice.call(arguments)); },
      showWarningMessage: function(msg) { return call('window.showWarningMessage', Array.prototype.slice.call(arguments)); },
      showErrorMessage: function(msg) { return call('window.showErrorMessage', Array.prototype.slice.call(arguments)); },
      showInputBox: function(opts) { return call('window.showInputBox', [opts]); },
      showQuickPick: function(items, opts) { return call('window.showQuickPick', [items, opts]); }
    },
    env: {
      clipboard: {
        writeText: function(text) { return call('env.clipboard.writeText', [text]); },
        readText: function() { return call('env.clipboard.readText', []); }
      },
      openExternal: function(url) { return call('env.openExternal', [url]); },
      openPath: function(targetPath) { return call('env.openPath', [targetPath]); },
      showItemInFolder: function(targetPath) { return call('env.showItemInFolder', [targetPath]); },
      launchMstsc: function(options) { return call('env.launchMstsc', [options]); },
      getRuntimeInfo: function() { return call('env.getRuntimeInfo', []); }
    },
    db: {
      open: function(dbName) {
        var name = dbName || 'data.db';
        return call('db.open', [name]).then(function(info) {
          return {
            dbName: name,
            dbPath: info.dbPath,
            engine: info.engine,
            exec: function(sql) { return call('db.exec', [sql, name]); },
            run: function(sql, params) { return call('db.run', [sql, params || [], name]); },
            query: function(sql, params) { return call('db.query', [sql, params || [], name]); },
            get: function(sql, params) { return call('db.get', [sql, params || [], name]); },
            close: function() { return call('db.close', [name]); }
          };
        });
      },
      exec: function(sql, dbName) { return call('db.exec', [sql, dbName || 'data.db']); },
      run: function(sql, params, dbName) { return call('db.run', [sql, params || [], dbName || 'data.db']); },
      query: function(sql, params, dbName) { return call('db.query', [sql, params || [], dbName || 'data.db']); },
      get: function(sql, params, dbName) { return call('db.get', [sql, params || [], dbName || 'data.db']); },
      close: function(dbName) { return call('db.close', [dbName || 'data.db']); }
    },
    workspace: {
      getConfiguration: function(section) {
        return {
          get: function(key) { return call('workspace.getConfig', [section, key]); },
          update: function(key, value) { return call('workspace.updateConfig', [section, key, value]); }
        };
      }
    }
  };
})();
</script>`;

export function injectOboxShim(html: string): string {
  if (html.includes('</head>')) {
    return html.replace('</head>', `${SANDBOX_OBOX_SHIM}</head>`);
  }
  return `${SANDBOX_OBOX_SHIM}${html}`;
}

export function postSandboxHostContext(
  targetWindow: Window | null | undefined,
  app: AppContribution,
  theme: ThemeContribution,
  locale: LocaleCode,
): void {
  if (!targetWindow) return;

  targetWindow.postMessage(
    {
      type: 'obox:theme',
      themeId: theme.id,
      themeType: theme.type,
      tokens: theme.tokens,
      locale,
    },
    '*',
  );

  const fallbackMessages = app.i18nBundles?.['en-US'] ?? {};
  const activeMessages = app.i18nBundles?.[locale] ?? {};
  targetWindow.postMessage(
    {
      type: 'obox:i18n',
      locale,
      fallbackLocale: 'en-US',
      messages: { ...fallbackMessages, ...activeMessages },
    },
    '*',
  );
}

async function handleWindowRpc(obox: OboxAPI, method: string, args: unknown[]): Promise<unknown> {
  switch (method) {
    case 'window.openWindow': {
      const handle = await obox.window.openWindow(args[0] as OpenNewWindowOptions);
      return { id: handle.id, title: handle.title, target: handle.target };
    }
    case 'window.showInformationMessage':
      return obox.window.showInformationMessage(String(args[0] ?? ''), ...args.slice(1).map(String));
    case 'window.showWarningMessage':
      return obox.window.showWarningMessage(String(args[0] ?? ''), ...args.slice(1).map(String));
    case 'window.showErrorMessage':
      return obox.window.showErrorMessage(String(args[0] ?? ''), ...args.slice(1).map(String));
    case 'window.showInputBox':
      return obox.window.showInputBox(args[0] as InputBoxOptions | undefined);
    case 'window.showQuickPick':
      return obox.window.showQuickPick(
        (Array.isArray(args[0]) ? args[0] : []) as Array<QuickPickItem | string>,
        args[1] as QuickPickOptions | undefined,
      );
    default:
      throw new Error(`Unknown obox RPC method: ${method}`);
  }
}

export interface SandboxRpcContext {
  extensionId: string;
}

async function handleDbRpc(
  obox: OboxAPI,
  method: string,
  args: unknown[],
  extensionId: string,
): Promise<unknown> {
  switch (method) {
    case 'db.open': {
      const dbName = typeof args[0] === 'string' && args[0].trim() ? args[0].trim() : 'data.db';
      const handle = await obox.db.open(extensionId, dbName);
      return {
        ok: true,
        extensionId: handle.extensionId,
        dbName: handle.dbName,
        dbPath: handle.dbPath,
        engine: handle.engine,
      };
    }
    case 'db.exec':
      return obox.db.exec(
        extensionId,
        String(args[0] ?? ''),
        typeof args[1] === 'string' ? args[1] : undefined,
      );
    case 'db.run':
      return obox.db.run(
        extensionId,
        String(args[0] ?? ''),
        Array.isArray(args[1]) ? args[1] : [],
        typeof args[2] === 'string' ? args[2] : undefined,
      );
    case 'db.query':
      return obox.db.query(
        extensionId,
        String(args[0] ?? ''),
        Array.isArray(args[1]) ? args[1] : [],
        typeof args[2] === 'string' ? args[2] : undefined,
      );
    case 'db.get':
      return obox.db.get(
        extensionId,
        String(args[0] ?? ''),
        Array.isArray(args[1]) ? args[1] : [],
        typeof args[2] === 'string' ? args[2] : undefined,
      );
    case 'db.close':
      return obox.db.close(extensionId, typeof args[0] === 'string' ? args[0] : undefined);
    default:
      throw new Error(`Unknown obox DB RPC method: ${method}`);
  }
}

export async function dispatchSandboxRpc(
  obox: OboxAPI,
  method: string,
  args: unknown[],
  context?: SandboxRpcContext,
): Promise<unknown> {
  if (method.startsWith('window.')) {
    return handleWindowRpc(obox, method, args);
  }
  if (method.startsWith('db.')) {
    const extId = context?.extensionId?.trim();
    if (!extId) {
      throw new Error('Extension identity is required to access local SQLite3 database.');
    }
    return handleDbRpc(obox, method, args, extId);
  }
  switch (method) {
    case 'commands.executeCommand':
      return obox.commands.executeCommand(String(args[0] ?? ''), ...args.slice(1));
    case 'env.clipboard.writeText':
      await obox.env.clipboard.writeText(String(args[0] ?? ''));
      return true;
    case 'env.clipboard.readText':
      return obox.env.clipboard.readText();
    case 'env.openExternal':
      return obox.env.openExternal(String(args[0] ?? ''));
    case 'env.openPath':
      return obox.env.openPath(String(args[0] ?? ''));
    case 'env.showItemInFolder':
      return obox.env.showItemInFolder(String(args[0] ?? ''));
    case 'env.launchMstsc':
      return obox.env.launchMstsc((args[0] ?? {}) as MstscLaunchOptions);
    case 'env.getRuntimeInfo':
      return {
        platform: obox.env.platform,
        isElectron: obox.env.isElectron,
        language: obox.env.language,
      };
    case 'workspace.getConfig': {
      const cfg = obox.workspace.getConfiguration(typeof args[0] === 'string' ? args[0] : undefined);
      return cfg.get(String(args[1] ?? ''));
    }
    case 'workspace.updateConfig': {
      const cfg = obox.workspace.getConfiguration(typeof args[0] === 'string' ? args[0] : undefined);
      await cfg.update(String(args[1] ?? ''), args[2]);
      return true;
    }
    default:
      throw new Error(`Unknown obox RPC method: ${method}`);
  }
}
