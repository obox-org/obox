import fs from 'node:fs';
import path from 'node:path';
import type { NativeExtActionOutcome } from '../../../libs/napi/index.d';
import { getOboxNativeAddon } from '../native/oboxNative';
import { locateEmbeddedPython } from '../python/pyRuntime';
import type { ElectronModule } from '../types';
import { PythonExtensionHost } from './pythonExtHost';
import { sanitizeSegment } from './scanner';

export type NativeExtensionRuntime = 'rust' | 'python';

export interface ActivateNativeExtensionPayload {
  extensionId: string;
  folderName?: string;
  extensionDir?: string;
  runtime: NativeExtensionRuntime;
  entry?: string;
  entryRel?: string;
  contextJson: string;
}

export interface InvokeNativeCommandPayload {
  extensionId: string;
  runtime: NativeExtensionRuntime;
  commandId: string;
  argsJson: string;
  contextJson?: string;
}

export interface DeactivateNativeExtensionPayload {
  extensionId: string;
  runtime: NativeExtensionRuntime;
  force?: boolean;
}

interface ActiveNativeEntry {
  extDir: string;
  runtime: NativeExtensionRuntime;
  extensionId: string;
  owners: Set<number>;
  outcome: NativeExtActionOutcome;
}

export function createNativeExtensionManager(deps: {
  app?: ElectronModule['app'];
  systemExtensionsDir: string;
  getUserExtensionsDir: () => string;
  getGrantedPermissions?: (extensionId: string) => string[];
}) {
  const pythonHost = new PythonExtensionHost(deps.app);
  const activeEntries = new Map<string, ActiveNativeEntry>();
  const inFlightActivations = new Map<string, Promise<NativeExtActionOutcome>>();
  let disposed = false;
  let pyBridgeConfigured = false;

  const ensureRustPyBridgeConfigured = () => {
    if (pyBridgeConfigured) return;
    const native = getOboxNativeAddon();
    if (!native || typeof native.configureRustExtPyBridge !== 'function') return;
    const loc = locateEmbeddedPython(deps.app);
    if (loc.pydPath && fs.existsSync(loc.pydPath)) {
      pyBridgeConfigured = Boolean(native.configureRustExtPyBridge(loc.pythonDir, loc.pydPath));
    }
  };

  const cacheKey = (runtime: NativeExtensionRuntime, extensionId: string) =>
    `${runtime}:${extensionId}`;

  const resolveExtensionDirOnDisk = (
    extensionDir: string | undefined,
    folderName: string | undefined,
    extensionId: string,
  ): string | null => {
    const searchBases = [deps.getUserExtensionsDir(), deps.systemExtensionsDir].map((b) =>
      path.resolve(b),
    );

    if (extensionDir) {
      const resolved = path.resolve(extensionDir);
      const withinAllowedBase = searchBases.some(
        (base) => resolved !== base && resolved.startsWith(`${base}${path.sep}`),
      );
      if (withinAllowedBase && fs.existsSync(resolved)) {
        return resolved;
      }
    }

    const safeCandidates = Array.from(
      new Set(
        [folderName ? sanitizeSegment(folderName) : '', sanitizeSegment(extensionId)].filter(
          Boolean,
        ),
      ),
    );

    for (const resolvedBase of searchBases) {
      for (const name of safeCandidates) {
        const candidate = path.resolve(resolvedBase, name);
        if (
          candidate !== resolvedBase &&
          candidate.startsWith(`${resolvedBase}${path.sep}`) &&
          fs.existsSync(candidate)
        ) {
          return candidate;
        }
      }
    }
    return null;
  };

  const activate = async (
    payload: ActivateNativeExtensionPayload,
    owner: number,
  ): Promise<NativeExtActionOutcome> => {
    const extDir = resolveExtensionDirOnDisk(
      payload.extensionDir,
      payload.folderName,
      payload.extensionId,
    );
    if (!extDir) {
      return {
        ok: false,
        registeredCommands: [],
        hostCalls: [],
        error: `Extension directory not found on disk for "${payload.extensionId}".`,
      };
    }

    const key = cacheKey(payload.runtime, payload.extensionId);
    const existing = activeEntries.get(key);
    if (existing && existing.extDir === extDir && existing.outcome.ok) {
      // Reuse already-loaded DLL/Python extension across Main, Quick Launcher, and Child windows
      // so in-memory state (e.g. full-disk file index) stays warm and shared.
      existing.owners.add(owner);
      return existing.outcome;
    }

    // Coalesce concurrent activations for the same extension (e.g. Main + Quick Launcher booting simultaneously)
    const pending = inFlightActivations.get(key);
    if (pending) {
      const outcome = await pending;
      const loaded = activeEntries.get(key);
      if (outcome.ok && loaded) {
        loaded.owners.add(owner);
      }
      return outcome;
    }

    const entryRel = payload.entryRel ?? payload.entry;
    const activationPromise = (async (): Promise<NativeExtActionOutcome> => {
      let outcome: NativeExtActionOutcome;
      if (payload.runtime === 'rust') {
        const native = getOboxNativeAddon();
        if (!native) {
          return {
            ok: false,
            registeredCommands: [],
            hostCalls: [],
            error: 'Rust N-API native addon (obox-ext-host) is not loaded.',
          };
        }
        ensureRustPyBridgeConfigured();
        if (typeof native.activateRustExtensionAsync === 'function') {
          outcome = await native.activateRustExtensionAsync(
            payload.extensionId,
            extDir,
            entryRel,
            payload.contextJson,
          );
        } else if (typeof native.activateRustExtension === 'function') {
          outcome = native.activateRustExtension(
            payload.extensionId,
            extDir,
            entryRel,
            payload.contextJson,
          );
        } else {
          return {
            ok: false,
            registeredCommands: [],
            hostCalls: [],
            error: 'Rust N-API native addon (obox-ext-host) is not loaded.',
          };
        }
      } else if (payload.runtime === 'python') {
        const grantedPermissions = deps.getGrantedPermissions?.(payload.extensionId) ?? [];
        outcome = await pythonHost.activate(
          payload.extensionId,
          extDir,
          entryRel,
          payload.contextJson,
          grantedPermissions,
        );
      } else {
        return {
          ok: false,
          registeredCommands: [],
          hostCalls: [],
          error: `Unsupported native extension runtime: ${String(payload.runtime)}`,
        };
      }

      if (outcome.ok) {
        activeEntries.set(key, {
          extDir, runtime: payload.runtime, extensionId: payload.extensionId,
          owners: new Set([owner]), outcome,
        });
      }
      return outcome;
    })();

    inFlightActivations.set(key, activationPromise);
    try {
      return await activationPromise;
    } finally {
      if (inFlightActivations.get(key) === activationPromise) {
        inFlightActivations.delete(key);
      }
    }
  };

  const invokeCommand = async (
    payload: InvokeNativeCommandPayload,
  ): Promise<NativeExtActionOutcome> => {
    if (payload.runtime === 'rust') {
      const native = getOboxNativeAddon();
      if (!native) {
        return {
          ok: false,
          registeredCommands: [],
          hostCalls: [],
          error: 'Rust N-API native addon (obox-ext-host) is not loaded.',
        };
      }
      ensureRustPyBridgeConfigured();
      if (typeof native.invokeRustExtensionCommandAsync === 'function') {
        return native.invokeRustExtensionCommandAsync(
          payload.extensionId,
          payload.commandId,
          payload.argsJson,
          payload.contextJson,
        );
      }
      if (typeof native.invokeRustExtensionCommand === 'function') {
        return native.invokeRustExtensionCommand(
          payload.extensionId,
          payload.commandId,
          payload.argsJson,
          payload.contextJson,
        );
      }
      return {
        ok: false,
        registeredCommands: [],
        hostCalls: [],
        error: 'Rust N-API native addon (obox-ext-host) is not loaded.',
      };
    }

    if (payload.runtime === 'python') {
      const grantedPermissions = deps.getGrantedPermissions?.(payload.extensionId) ?? [];
      return pythonHost.invokeCommand(
        payload.extensionId,
        payload.commandId,
        payload.argsJson,
        payload.contextJson,
        grantedPermissions,
      );
    }

    return {
      ok: false,
      registeredCommands: [],
      hostCalls: [],
      error: `Unsupported native extension runtime: ${String(payload.runtime)}`,
    };
  };

  const deactivate = async (
    payload: DeactivateNativeExtensionPayload,
    owner?: number,
  ): Promise<NativeExtActionOutcome> => {
    const key = cacheKey(payload.runtime, payload.extensionId);
    const existing = activeEntries.get(key);
    if (!payload.force) {
      if (!existing || owner === undefined || !existing.owners.delete(owner) || existing.owners.size) {
        return { ok: true, registeredCommands: [], hostCalls: [] };
      }
    }
    activeEntries.delete(key);

    if (payload.runtime === 'rust') {
      const native = getOboxNativeAddon();
      if (!native) {
        return { ok: true, registeredCommands: [], hostCalls: [] };
      }
      if (typeof native.deactivateRustExtensionAsync === 'function') {
        return native.deactivateRustExtensionAsync(payload.extensionId);
      }
      if (typeof native.deactivateRustExtension === 'function') {
        return native.deactivateRustExtension(payload.extensionId);
      }
      return { ok: true, registeredCommands: [], hostCalls: [] };
    }

    if (payload.runtime === 'python') {
      return pythonHost.deactivate(payload.extensionId);
    }

    return { ok: true, registeredCommands: [], hostCalls: [] };
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    const native = getOboxNativeAddon();
    for (const [key] of activeEntries) {
      const [runtime, extId] = key.split(':');
      if (runtime === 'rust' && extId && native && typeof native.deactivateRustExtension === 'function') {
        try {
          native.deactivateRustExtension(extId);
        } catch {
          // Ignore shutdown deactivation errors
        }
      }
    }
    activeEntries.clear();
    inFlightActivations.clear();
    pythonHost.dispose();
  };

  // Closing a renderer does not guarantee React cleanup or a final IPC call.
  const releaseOwner = (owner: number) => {
    for (const entry of activeEntries.values()) {
      if (entry.owners.has(owner)) {
        void deactivate(entry, owner).catch((error) =>
          console.error('[obox] Failed to release native extension', error),
        );
      }
    }
  };

  const isLoaded = (extensionId: string): boolean => {
    const normalized = String(extensionId || '').trim().toLowerCase();
    if (!normalized) return false;
    for (const entry of activeEntries.values()) {
      if (entry.extensionId.toLowerCase() === normalized) return true;
    }
    if (pythonHost.hasExtension(normalized)) return true;
    const native = getOboxNativeAddon();
    if (native && typeof native.listLoadedRustExtensions === 'function') {
      try {
        const loaded = native.listLoadedRustExtensions();
        if (loaded.some((id) => id.toLowerCase() === normalized)) return true;
      } catch {
        // Ignore query error
      }
    }
    return false;
  };

  /**
   * Releases active Rust and Python native handles for `extensionId` prior to `.oix`
   * reinstall/overwrite or uninstall. Recycles the Python worker subprocess whenever
   * it has loaded `extensionId` so Windows frees `.pyd` DLL locks immediately.
   * Returns `true` if a native runtime held this extension before release.
   */
  const releaseForOverwrite = async (extensionId: string): Promise<boolean> => {
    const normalized = String(extensionId || '').trim().toLowerCase();
    if (!normalized) return false;

    const matchingEntries: ActiveNativeEntry[] = [];
    for (const entry of activeEntries.values()) {
      const dirName = path.basename(entry.extDir).toLowerCase();
      if (entry.extensionId.toLowerCase() === normalized || dirName === normalized) {
        matchingEntries.push(entry);
      }
    }

    const hadPython =
      pythonHost.hasExtension(normalized) ||
      matchingEntries.some((entry) => entry.runtime === 'python');
    let hadRust = matchingEntries.some((entry) => entry.runtime === 'rust');

    const native = getOboxNativeAddon();
    if (!hadRust && native && typeof native.listLoadedRustExtensions === 'function') {
      try {
        const loaded = native.listLoadedRustExtensions();
        if (loaded.some((id) => id.toLowerCase() === normalized)) {
          hadRust = true;
        }
      } catch {
        // Ignore query error
      }
    }

    for (const entry of matchingEntries) {
      await deactivate({ extensionId: entry.extensionId, runtime: entry.runtime, force: true }).catch(
        () => {},
      );
    }

    if (hadRust && matchingEntries.every((e) => e.runtime !== 'rust')) {
      await deactivate({ extensionId, runtime: 'rust', force: true }).catch(() => {});
    }

    if (hadPython) {
      // Remove all python active entries since recycling the shared Python host stops all loaded Python modules
      for (const [key, entry] of Array.from(activeEntries.entries())) {
        if (entry.runtime === 'python') {
          activeEntries.delete(key);
        }
      }
      await pythonHost.recycleForUnlock(extensionId);
    }

    return hadRust || hadPython;
  };

  const invokeCommandById = async (
    commandId: string,
    argsJson: string,
    contextJson?: string,
  ): Promise<NativeExtActionOutcome | null> => {
    for (const entry of activeEntries.values()) {
      if (entry.outcome.registeredCommands.includes(commandId)) {
        return invokeCommand({
          extensionId: entry.extensionId,
          runtime: entry.runtime,
          commandId,
          argsJson,
          contextJson,
        });
      }
    }
    return null;
  };

  const releaseAll = async (): Promise<{ hadNativeLoaded: boolean }> => {
    const entries = Array.from(activeEntries.values());
    let hadRust = entries.some((e) => e.runtime === 'rust');
    const hadPython = entries.some((e) => e.runtime === 'python');

    const native = getOboxNativeAddon();
    const extraRustIds = new Set<string>();
    if (native && typeof native.listLoadedRustExtensions === 'function') {
      try {
        for (const id of native.listLoadedRustExtensions()) {
          hadRust = true;
          extraRustIds.add(id);
        }
      } catch {
        // Ignore query error
      }
    }

    for (const entry of entries) {
      extraRustIds.delete(entry.extensionId);
      await deactivate({
        extensionId: entry.extensionId,
        runtime: entry.runtime,
        force: true,
      }).catch(() => {});
    }

    for (const rustId of extraRustIds) {
      await deactivate({
        extensionId: rustId,
        runtime: 'rust',
        force: true,
      }).catch(() => {});
    }

    activeEntries.clear();
    inFlightActivations.clear();

    if (hadPython) {
      await pythonHost.recycleForUnlock('*').catch(() => {});
    }

    return { hadNativeLoaded: hadRust || hadPython };
  };

  return {
    activate,
    invokeCommand,
    invokeCommandById,
    deactivate,
    releaseOwner,
    releaseForOverwrite,
    releaseAll,
    dispose,
    isLoaded,
  };
}
