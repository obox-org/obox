import { useCallback, useEffect, useRef, useState } from 'react';
import type { OboxRuntimeController } from '../../api/runtime/hostBridge';
import type { ExtensionActivationModule, ExtensionContext, OboxAPI } from '../../api/types';
import type { NativeHostCall, OboxElectronAPI } from '../electronBridge';
import { resolveExtensionActivationModule } from '../extensionModuleRegistry';
import { loadExtensionLifecycleScript } from '../lifecycleScriptLoader';
import type {
  AppLaunchMode,
  ExtensionRecord,
  SearchProviderContribution,
  WorkbenchSettings,
  WorkbenchToast,
} from '../types';

interface ActivatedExtensionRecord {
  context: ExtensionContext;
  attempted?: boolean;
  activated?: boolean;
  deactivate?: () => void | Promise<void>;
  exports?: unknown;
  activationMs?: number;
  lastError?: string;
}

function buildNativeContextSnapshot(
  rec: ExtensionRecord,
  ctx: ExtensionContext,
  oboxApi: OboxAPI,
  settings: WorkbenchSettings,
): string {
  const globalStateObj: Record<string, unknown> = {};
  for (const key of ctx.globalState.keys()) {
    globalStateObj[key] = ctx.globalState.get(key);
  }
  const locale = oboxApi.env.language;
  const l10nBundle =
    rec.manifest.i18nBundles?.[locale] ?? rec.manifest.i18nBundles?.['en-US'] ?? {};

  return JSON.stringify({
    extensionId: rec.manifest.id,
    extensionName: rec.manifest.extensionName ?? rec.manifest.folderName ?? rec.manifest.id,
    author: rec.manifest.author,
    isSystem: Boolean(rec.manifest.system),
    extensionPath: rec.manifest.extensionDir ?? rec.manifest.installPath ?? '',
    globalStoragePath: ctx.globalStoragePath,
    logPath: ctx.logPath,
    locale,
    platform: oboxApi.env.platform,
    arch: '',
    globalState: globalStateObj,
    secrets: {},
    settings,
    l10nBundle,
  });
}

function replayNativeHostCalls(
  extId: string,
  calls: NativeHostCall[],
  ctx: ExtensionContext,
  oboxApi: OboxAPI,
): void {
  for (const call of calls) {
    let params: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(call.paramsJson || '{}');
      if (parsed && typeof parsed === 'object') params = parsed as Record<string, unknown>;
    } catch {
      params = {};
    }

    switch (call.method) {
      case 'window.showInformationMessage':
        void oboxApi.window.showInformationMessage(String(params.message ?? ''));
        break;
      case 'window.showWarningMessage':
        void oboxApi.window.showWarningMessage(String(params.message ?? ''));
        break;
      case 'window.showErrorMessage':
        void oboxApi.window.showErrorMessage(String(params.message ?? ''));
        break;
      case 'window.upsertStatusBarItem': {
        const item = oboxApi.window.createStatusBarItem(undefined, 0);
        item.text = String(params.text ?? '');
        if (typeof params.tooltip === 'string') item.tooltip = params.tooltip;
        item.show();
        ctx.subscriptions.push(item);
        break;
      }
      case 'context.globalState.update':
        void ctx.globalState.update(String(params.key ?? ''), params.value);
        break;
      case 'context.secrets.store':
        void ctx.secrets.store(String(params.key ?? ''), String(params.value ?? ''));
        break;
      case 'context.secrets.delete':
        void ctx.secrets.delete(String(params.key ?? ''));
        break;
      case 'context.logger.log': {
        const level = String(params.level ?? 'info');
        const msg = String(params.message ?? '');
        if (level === 'error') ctx.logger.error(msg);
        else if (level === 'warn') ctx.logger.warn(msg);
        else if (level === 'debug') ctx.logger.debug(msg);
        else if (level === 'trace') ctx.logger.trace(msg);
        else ctx.logger.info(msg);
        break;
      }
      case 'workspace.updateConfiguration':
        void oboxApi.workspace
          .getConfiguration()
          .update(String(params.key ?? ''), params.value);
        break;
      case 'env.openExternal':
        void oboxApi.env.openExternal(String(params.url ?? ''));
        break;
      case 'env.openPath':
        void oboxApi.env.openPath(String(params.path ?? ''));
        break;
      case 'env.showItemInFolder':
        void oboxApi.env.showItemInFolder(String(params.path ?? ''));
        break;
      case 'apps.open': {
        const mode =
          params.mode === 'window' || params.mode === 'modal' || params.mode === 'embedded'
            ? (params.mode as AppLaunchMode)
            : undefined;
        void oboxApi.apps.open(String(params.appId ?? ''), mode);
        break;
      }
      case 'themes.setTheme':
        oboxApi.themes.setTheme(String(params.themeId ?? ''));
        break;
      case 'commands.executeCommand': {
        const cmd = String(params.command ?? '');
        const cmdArgs = Array.isArray(params.args) ? params.args : [];
        if (cmd) void oboxApi.commands.executeCommand(cmd, ...cmdArgs);
        break;
      }
      case 'search.registerSearchProvider': {
        const id = String(params.id ?? '');
        const searchCommand = String(params.searchCommand ?? '');
        if (id && searchCommand) {
          const provider: SearchProviderContribution = {
            id,
            title: String(params.title ?? id),
            placeholder: typeof params.placeholder === 'string' ? params.placeholder : undefined,
            searchCommand,
            openCommand: typeof params.openCommand === 'string' ? params.openCommand : undefined,
            revealCommand:
              typeof params.revealCommand === 'string' ? params.revealCommand : undefined,
            statusCommand:
              typeof params.statusCommand === 'string' ? params.statusCommand : undefined,
            incrementalCommand:
              typeof params.incrementalCommand === 'string'
                ? params.incrementalCommand
                : undefined,
            rebuildCommand:
              typeof params.rebuildCommand === 'string' ? params.rebuildCommand : undefined,
            priority: typeof params.priority === 'number' ? params.priority : 10,
            extensionId: extId,
          };
          const disp = oboxApi.search.registerSearchProvider(provider);
          ctx.subscriptions.push(disp);
        }
        break;
      }
      default:
        break;
    }
  }
}

/**
 * Manages ExtensionContext lifecycle for ALL enabled extensions:
 * - JS/TS extensions: strictly loads and executes `activate(context, obox)` / `deactivate()` from `extensions.js` (or `manifest.main`).
 * - Rust native extensions (`runtime: "rust"`): strictly invokes exported `activate` / `deactivate` in `index.dll`/`index.so`/`index.dylib`/`index.rlib`.
 * - Python native extensions (`runtime: "python"`): strictly invokes exported `activate` / `deactivate` in `index.pyd`/`index.so`.
 * - Exposes reactive `activatedIds` so obox only loads contributions from extensions whose `activate()` succeeded,
 *   and unloads them when `deactivate()` + subscription disposal completes.
 */
export function useExtensionLifecycle(deps: {
  enabledExtensions: ExtensionRecord[];
  electronBridge: OboxElectronAPI;
  settings: WorkbenchSettings;
  oboxRuntime: OboxRuntimeController;
  oboxApi: OboxAPI;
  notify: (message: string, tone?: WorkbenchToast['tone']) => void;
}) {
  const { enabledExtensions, electronBridge, settings, oboxRuntime, oboxApi, notify } = deps;
  const activatedRef = useRef(new Map<string, ActivatedExtensionRecord>());
  const [activatedIds, setActivatedIds] = useState<ReadonlySet<string>>(() => new Set());
  const enabledRef = useRef(enabledExtensions);
  enabledRef.current = enabledExtensions;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const markActivated = useCallback((extId: string) => {
    setActivatedIds((prev) => {
      if (prev.has(extId)) return prev;
      const next = new Set(prev);
      next.add(extId);
      return next;
    });
  }, []);

  const markDeactivated = useCallback((extId: string) => {
    setActivatedIds((prev) => {
      if (!prev.has(extId)) return prev;
      const next = new Set(prev);
      next.delete(extId);
      return next;
    });
  }, []);

  const deactivateOne = useCallback(
    async (extId: string) => {
      const entry = activatedRef.current.get(extId);
      if (!entry) {
        markDeactivated(extId);
        return;
      }
      for (const sub of entry.context.subscriptions) {
        try {
          sub.dispose();
        } catch {
          // Isolate disposal error
        }
      }
      entry.context.subscriptions.length = 0;
      try {
        await entry.deactivate?.();
      } catch (err) {
        oboxApi.debug.log(
          extId,
          'error',
          `Deactivation error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      activatedRef.current.delete(extId);
      markDeactivated(extId);
      oboxApi.debug.log(extId, 'debug', 'Extension deactivated');
      oboxRuntime.fireExtensionsChanged();
    },
    [markDeactivated, oboxApi, oboxRuntime],
  );

  const activateOne = useCallback(
    async (rec: ExtensionRecord): Promise<boolean> => {
      const extId = rec.manifest.id;
      const startedAt = performance.now();
      const existing = activatedRef.current.get(extId);
      const ctx = existing?.context ?? oboxRuntime.createExtensionContext(rec.manifest, rec.manifest.i18nBundles);
      const record: ActivatedExtensionRecord = { context: ctx, attempted: true, activated: false };
      activatedRef.current.set(extId, record);

      const failActivation = (msg: string, shouldNotify = true): false => {
        record.activated = false;
        record.activationMs = Number((performance.now() - startedAt).toFixed(2));
        record.lastError = msg;
        markDeactivated(extId);
        oboxApi.debug.log(extId, 'error', msg, undefined, record.activationMs);
        if (shouldNotify) {
          notify(`Extension "${extId}" activation failed: ${msg}`, 'error');
        }
        return false;
      };

      const runtime = rec.manifest.runtime;
      if (runtime === 'rust' || runtime === 'python') {
        const contextJson = buildNativeContextSnapshot(rec, ctx, oboxApi, settingsRef.current);
        const nativeEntryRel =
          rec.manifest.main && !/\.(js|cjs|mjs|ts)$/i.test(rec.manifest.main)
            ? rec.manifest.main
            : undefined;
        try {
          const outcome = await electronBridge.activateNativeExtension({
            extensionId: extId,
            runtime,
            extensionDir: rec.manifest.extensionDir ?? '',
            entryRel: nativeEntryRel,
            contextJson,
          });
          if (!outcome.ok) {
            return failActivation(
              outcome.error || `Failed to activate ${runtime} extension "${extId}"`,
              false,
            );
          }

          replayNativeHostCalls(extId, outcome.hostCalls ?? [], ctx, oboxApi);

          let lastSentContextJson = contextJson;
          for (const cmdId of outcome.registeredCommands ?? []) {
            const disp = oboxApi.commands.registerCommand(cmdId, async (...args: unknown[]) => {
              const freshCtxJson = buildNativeContextSnapshot(
                rec,
                ctx,
                oboxApi,
                settingsRef.current,
              );
              const changedCtx = freshCtxJson !== lastSentContextJson ? freshCtxJson : undefined;
              if (changedCtx !== undefined) {
                lastSentContextJson = freshCtxJson;
              }
              const cmdRes = await electronBridge.invokeNativeExtensionCommand({
                extensionId: extId,
                runtime,
                commandId: cmdId,
                argsJson: JSON.stringify(args),
                contextJson: changedCtx,
              });
              if (cmdRes.hostCalls && cmdRes.hostCalls.length > 0) {
                replayNativeHostCalls(extId, cmdRes.hostCalls, ctx, oboxApi);
              }
              if (!cmdRes.ok) {
                throw new Error(cmdRes.error || `Native command "${cmdId}" failed`);
              }
              if (typeof cmdRes.resultJson === 'string' && cmdRes.resultJson.length > 0) {
                try {
                  return JSON.parse(cmdRes.resultJson);
                } catch {
                  return cmdRes.resultJson;
                }
              }
              return undefined;
            });
            ctx.subscriptions.push(disp);
          }

          if (outcome.resultJson) {
            try {
              record.exports = JSON.parse(outcome.resultJson);
            } catch {
              record.exports = outcome.resultJson;
            }
          }

          record.deactivate = async () => {
            const res = await electronBridge.deactivateNativeExtension({
              extensionId: extId,
              runtime,
            });
            if (res.hostCalls && res.hostCalls.length > 0) {
              replayNativeHostCalls(extId, res.hostCalls, ctx, oboxApi);
            }
          };

          record.activated = true;
          record.activationMs = Number((performance.now() - startedAt).toFixed(2));
          record.lastError = undefined;
          markActivated(extId);
          oboxApi.debug.log(
            extId,
            'info',
            `Activated ${runtime} native extension (${record.activationMs} ms)`,
            {
              entryPath: outcome.entryPath,
              commands: outcome.registeredCommands?.length ?? 0,
            },
            record.activationMs,
          );
          oboxRuntime.fireExtensionsChanged();
          return true;
        } catch (err) {
          return failActivation(
            `Native ${runtime} activation failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      // JS/TS extension: strictly load lifecycle module from extensions.js (or manifest.main)
      let lifecycleModule: ExtensionActivationModule | undefined;
      let entryLabel = rec.manifest.lifecycleScriptPath ?? rec.manifest.main ?? 'extensions.js';
      try {
        if (rec.manifest.lifecycleScript) {
          lifecycleModule = loadExtensionLifecycleScript(
            extId,
            entryLabel,
            rec.manifest.lifecycleScript,
            oboxApi,
            ctx,
          );
        } else if (rec.manifest.main) {
          const folder = rec.manifest.folderName ?? rec.manifest.extensionName ?? extId;
          lifecycleModule = resolveExtensionActivationModule(folder, rec.manifest.main);
        }
      } catch (err) {
        return failActivation(
          `Failed to load ${entryLabel}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      if (!lifecycleModule) {
        return failActivation(
          `Missing lifecycle entrypoint "${entryLabel}": JS/TS extensions must provide extensions.js exporting both activate(context, obox) and deactivate().`,
        );
      }

      const missingHooks: string[] = [];
      if (typeof lifecycleModule.activate !== 'function') missingHooks.push('activate');
      if (typeof lifecycleModule.deactivate !== 'function') missingHooks.push('deactivate');
      if (missingHooks.length > 0) {
        return failActivation(
          `Lifecycle module "${entryLabel}" must export both activate(context, obox) and deactivate() (missing: ${missingHooks.join(', ')}).`,
        );
      }

      record.deactivate = lifecycleModule.deactivate;
      try {
        const result = lifecycleModule.activate!(ctx, oboxApi);
        if (result && typeof (result as Promise<unknown>).then === 'function') {
          record.exports = await (result as Promise<unknown>);
        } else {
          record.exports = result;
        }
        record.activated = true;
        record.activationMs = Number((performance.now() - startedAt).toFixed(2));
        record.lastError = undefined;
        markActivated(extId);
        oboxApi.debug.log(
          extId,
          'info',
          `Activated via ${entryLabel} (${record.activationMs} ms)`,
          { subscriptions: ctx.subscriptions.length },
          record.activationMs,
        );
        oboxRuntime.fireExtensionsChanged();
        return true;
      } catch (err) {
        return failActivation(
          `Activation (${entryLabel}) failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
    [electronBridge, markActivated, markDeactivated, notify, oboxApi, oboxRuntime],
  );

  useEffect(() => {
    const enabledIds = new Set(enabledExtensions.map((rec) => rec.manifest.id));

    for (const extId of Array.from(activatedRef.current.keys())) {
      if (!enabledIds.has(extId)) {
        void deactivateOne(extId);
      }
    }

    for (const rec of enabledExtensions) {
      if (activatedRef.current.get(rec.manifest.id)?.attempted) continue;
      void activateOne(rec);
    }
  }, [activateOne, deactivateOne, enabledExtensions]);

  useEffect(() => {
    return () => {
      for (const extId of Array.from(activatedRef.current.keys())) {
        void deactivateOne(extId);
      }
    };
  }, [deactivateOne]);

  const getExtensionContext = useCallback(
    (extensionId: string): ExtensionContext | null => {
      const existing = activatedRef.current.get(extensionId);
      if (existing) return existing.context;
      const found = enabledRef.current.find((r) => r.manifest.id === extensionId);
      if (!found) return null;
      const ctx = oboxRuntime.createExtensionContext(found.manifest, found.manifest.i18nBundles);
      activatedRef.current.set(extensionId, { context: ctx });
      return ctx;
    },
    [oboxRuntime],
  );

  const getExtensionExports = useCallback((extensionId: string): unknown => {
    return activatedRef.current.get(extensionId)?.exports;
  }, []);

  const getExtensionLifecycleMetrics = useCallback(
    (extensionId: string): { activationMs?: number; lastError?: string } | undefined => {
      const entry = activatedRef.current.get(extensionId);
      if (!entry) return undefined;
      return {
        activationMs: entry.activationMs,
        lastError: entry.lastError,
      };
    },
    [],
  );

  const reloadExtension = useCallback(
    async (extensionId: string): Promise<boolean> => {
      const found = enabledRef.current.find((r) => r.manifest.id === extensionId);
      if (!found) {
        oboxApi.debug.log(extensionId, 'warn', 'Cannot reload: extension is not enabled');
        return false;
      }
      await deactivateOne(extensionId);
      const ok = await activateOne(found);
      oboxRuntime.fireExtensionsChanged();
      return ok;
    },
    [activateOne, deactivateOne, oboxApi, oboxRuntime],
  );

  return {
    activatedIds,
    getExtensionContext,
    getExtensionExports,
    getExtensionLifecycleMetrics,
    reloadExtension,
  };
}
