import fs from 'node:fs';
import path from 'node:path';
import type { NativeExtActionOutcome } from '../../../libs/napi/index.d';
import { getOboxNativeAddon } from '../native/oboxNative';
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
  refCount: number;
  outcome: NativeExtActionOutcome;
}

export function createNativeExtensionManager(deps: {
  app?: ElectronModule['app'];
  systemExtensionsDir: string;
  getUserExtensionsDir: () => string;
}) {
  const pythonHost = new PythonExtensionHost(deps.app);
  const activeEntries = new Map<string, ActiveNativeEntry>();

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
      existing.refCount += 1;
      return existing.outcome;
    }

    const entryRel = payload.entryRel ?? payload.entry;
    let outcome: NativeExtActionOutcome;

    if (payload.runtime === 'rust') {
      const native = getOboxNativeAddon();
      if (!native || typeof native.activateRustExtension !== 'function') {
        return {
          ok: false,
          registeredCommands: [],
          hostCalls: [],
          error: 'Rust N-API native addon (obox-ext-host) is not loaded.',
        };
      }
      outcome = native.activateRustExtension(
        payload.extensionId,
        extDir,
        entryRel,
        payload.contextJson,
      );
    } else if (payload.runtime === 'python') {
      outcome = await pythonHost.activate(payload.extensionId, extDir, entryRel, payload.contextJson);
    } else {
      return {
        ok: false,
        registeredCommands: [],
        hostCalls: [],
        error: `Unsupported native extension runtime: ${String(payload.runtime)}`,
      };
    }

    if (outcome.ok) {
      activeEntries.set(key, { extDir, refCount: 1, outcome });
    }
    return outcome;
  };

  const invokeCommand = async (
    payload: InvokeNativeCommandPayload,
  ): Promise<NativeExtActionOutcome> => {
    if (payload.runtime === 'rust') {
      const native = getOboxNativeAddon();
      if (!native || typeof native.invokeRustExtensionCommand !== 'function') {
        return {
          ok: false,
          registeredCommands: [],
          hostCalls: [],
          error: 'Rust N-API native addon (obox-ext-host) is not loaded.',
        };
      }
      return native.invokeRustExtensionCommand(
        payload.extensionId,
        payload.commandId,
        payload.argsJson,
        payload.contextJson,
      );
    }

    if (payload.runtime === 'python') {
      return pythonHost.invokeCommand(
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
      error: `Unsupported native extension runtime: ${String(payload.runtime)}`,
    };
  };

  const deactivate = async (
    payload: DeactivateNativeExtensionPayload,
  ): Promise<NativeExtActionOutcome> => {
    const key = cacheKey(payload.runtime, payload.extensionId);
    const existing = activeEntries.get(key);
    if (existing && !payload.force) {
      existing.refCount = Math.max(0, existing.refCount - 1);
      if (existing.refCount > 0) {
        return { ok: true, registeredCommands: [], hostCalls: [] };
      }
    }
    activeEntries.delete(key);

    if (payload.runtime === 'rust') {
      const native = getOboxNativeAddon();
      if (!native || typeof native.deactivateRustExtension !== 'function') {
        return { ok: true, registeredCommands: [], hostCalls: [] };
      }
      return native.deactivateRustExtension(payload.extensionId);
    }

    if (payload.runtime === 'python') {
      return pythonHost.deactivate(payload.extensionId);
    }

    return { ok: true, registeredCommands: [], hostCalls: [] };
  };

  const dispose = () => {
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
    pythonHost.dispose();
  };

  return { activate, invokeCommand, deactivate, dispose };
}
