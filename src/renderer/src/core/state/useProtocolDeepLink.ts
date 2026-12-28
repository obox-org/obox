import { useCallback, useEffect, useRef, useState } from 'react';
import {
  parseOboxProtocolUrl,
  type ParsedOboxProtocolUrl,
} from '../../../../shared/protocolUrl';
import type { OboxAPI } from '../../api/types';
import type { OboxElectronAPI } from '../electronBridge';
import type { ExtensionRecord, WorkbenchToast } from '../types';

interface QueuedProtocolRequest {
  id: number;
  parsed: ParsedOboxProtocolUrl;
  receivedAt: number;
}

const MAX_PROTOCOL_QUEUE = 16;
const WAIT_FOR_EXTENSION_DISCOVERY_MS = 4500;
const WAIT_FOR_EXTENSION_ACTIVATION_MS = 12000;

function matchesExtensionIdentifier(rec: ExtensionRecord, targetId: string): boolean {
  const needle = targetId.trim().toLowerCase();
  if (!needle) return false;
  const manifest = rec.manifest;
  if (manifest.id.toLowerCase() === needle) return true;
  if (manifest.folderName && manifest.folderName.toLowerCase() === needle) return true;
  if (manifest.extensionName && manifest.author) {
    const composite = `${manifest.extensionName}.${manifest.author}`.toLowerCase();
    if (composite === needle) return true;
  }
  return false;
}

function resolveOwnedCommandId(
  requestedCommand: string,
  ownedCommands: ReadonlySet<string>,
  manifestCommands: readonly string[],
  allRegisteredCommands: ReadonlySet<string>,
): string | null {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const addCandidate = (id: string) => {
    if (!id || seen.has(id)) return;
    if (!allRegisteredCommands.has(id)) return;
    seen.add(id);
    candidates.push(id);
  };

  for (const id of ownedCommands) {
    addCandidate(id);
  }
  for (const id of manifestCommands) {
    addCandidate(id);
  }

  if (candidates.length === 0) return null;

  // 1. Exact match
  if (candidates.includes(requestedCommand)) return requestedCommand;

  // 2. Case-insensitive exact match
  const lower = requestedCommand.toLowerCase();
  const ciExact = candidates.find((id) => id.toLowerCase() === lower);
  if (ciExact) return ciExact;

  // 3. Suffix match strictly within this extension's own commands (e.g. `wordMemory.study` for `/study`)
  const dotSuffix = `.${lower}`;
  const colonSuffix = `:${lower}`;
  const suffixMatch = candidates.find((id) => {
    const idLower = id.toLowerCase();
    return idLower.endsWith(dotSuffix) || idLower.endsWith(colonSuffix);
  });
  if (suffixMatch) return suffixMatch;

  return null;
}

/**
 * Listens for `obox://{extensionName}.{author}/{command}` OS deep-links
 * (cold-start + runtime `second-instance` / `open-url`), waits for the target
 * extension to finish loading/activating if needed, verifies command ownership,
 * and invokes the extension's registered command.
 */
export function useProtocolDeepLink(deps: {
  enabled: boolean;
  electronBridge: OboxElectronAPI;
  oboxApi: OboxAPI;
  extensions: ExtensionRecord[];
  activatedIds: ReadonlySet<string>;
  getExtensionRegisteredCommands: (extensionId: string) => ReadonlySet<string>;
  notify: (message: string, tone?: WorkbenchToast['tone']) => void;
}) {
  const {
    enabled,
    electronBridge,
    oboxApi,
    extensions,
    activatedIds,
    getExtensionRegisteredCommands,
    notify,
  } = deps;

  const [queue, setQueue] = useState<QueuedProtocolRequest[]>([]);
  const seqRef = useRef(0);
  const inFlightIdsRef = useRef(new Set<number>());

  const enqueueRawUrl = useCallback(
    (rawUrl: string) => {
      const parsed = parseOboxProtocolUrl(rawUrl);
      if (!parsed) {
        notify('无效的 obox:// 协议链接', 'warning');
        return;
      }
      const item: QueuedProtocolRequest = {
        id: ++seqRef.current,
        parsed,
        receivedAt: Date.now(),
      };
      setQueue((prev) => {
        const next = prev.length >= MAX_PROTOCOL_QUEUE ? prev.slice(1) : prev;
        return [...next, item];
      });
    },
    [notify],
  );

  // Subscribe to runtime OS deep-link events and drain any cold-start pending links
  useEffect(() => {
    if (!enabled) return;
    let active = true;

    const unsub = electronBridge.onProtocolUrl((rawUrl) => {
      if (active) enqueueRawUrl(rawUrl);
    });

    void electronBridge
      .consumePendingProtocolUrls()
      .then((urls) => {
        if (!active || !Array.isArray(urls)) return;
        for (const rawUrl of urls) {
          if (typeof rawUrl === 'string' && rawUrl.trim()) {
            enqueueRawUrl(rawUrl);
          }
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      unsub();
    };
  }, [electronBridge, enabled, enqueueRawUrl]);

  // Periodically nudge pending items while queue is non-empty so timeout/error notifications fire cleanly
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled || queue.length === 0) return;
    const timer = setTimeout(() => setTick((t) => t + 1), 400);
    return () => clearTimeout(timer);
  }, [enabled, queue.length, tick]);

  // Process queued protocol requests whenever extensions or activation state updates
  useEffect(() => {
    if (!enabled || queue.length === 0) return;

    let cancelled = false;
    void (async () => {
      const now = Date.now();
      const toRemove = new Set<number>();
      const toExecute: Array<{ item: QueuedProtocolRequest; ext: ExtensionRecord; commandId: string }> =
        [];

      let allRegisteredCommands: Set<string> | null = null;
      const getAllRegisteredCommands = async (): Promise<Set<string>> => {
        if (!allRegisteredCommands) {
          const list = await oboxApi.commands.getCommands();
          allRegisteredCommands = new Set(Array.isArray(list) ? list : []);
        }
        return allRegisteredCommands;
      };

      for (const item of queue) {
        if (cancelled) return;
        if (inFlightIdsRef.current.has(item.id)) continue;

        const { extensionId, command } = item.parsed;
        const targetExt = extensions.find((rec) => matchesExtensionIdentifier(rec, extensionId));

        if (!targetExt) {
          if (extensions.length === 0 || now - item.receivedAt < WAIT_FOR_EXTENSION_DISCOVERY_MS) {
            continue;
          }
          toRemove.add(item.id);
          notify(`未找到扩展「${extensionId}」，无法执行 obox:// 链接`, 'warning');
          continue;
        }

        if (!targetExt.enabled) {
          toRemove.add(item.id);
          notify(`扩展「${extensionId}」已禁用，无法执行命令「${command}」`, 'warning');
          continue;
        }

        if (!activatedIds.has(targetExt.manifest.id)) {
          if (now - item.receivedAt < WAIT_FOR_EXTENSION_ACTIVATION_MS) {
            continue;
          }
          toRemove.add(item.id);
          notify(`扩展「${extensionId}」激活超时，无法执行命令「${command}」`, 'warning');
          continue;
        }

        const ownedCommands = getExtensionRegisteredCommands(targetExt.manifest.id);
        const manifestCommands = (targetExt.manifest.contributes?.commands ?? [])
          .map((c) => c.command)
          .filter(Boolean);
        const resolvedCmd = resolveOwnedCommandId(
          command,
          ownedCommands,
          manifestCommands,
          await getAllRegisteredCommands(),
        );
        if (cancelled) return;

        if (!resolvedCmd) {
          toRemove.add(item.id);
          notify(`扩展「${extensionId}」未注册命令「${command}」`, 'warning');
          continue;
        }

        inFlightIdsRef.current.add(item.id);
        toRemove.add(item.id);
        toExecute.push({ item, ext: targetExt, commandId: resolvedCmd });
      }

      if (cancelled) return;

      if (toRemove.size > 0) {
        setQueue((prev) => prev.filter((item) => !toRemove.has(item.id)));
      }

      for (const { item, ext, commandId } of toExecute) {
        const payload = {
          ...item.parsed.params,
          __oboxProtocol: {
            url: item.parsed.rawUrl,
            extensionId: item.parsed.extensionId,
            command: item.parsed.command,
            params: item.parsed.params,
          },
        };
        oboxApi.debug.log(
          ext.manifest.id,
          'info',
          `Handling obox:// deep-link -> ${commandId}`,
          item.parsed.params,
        );
        void Promise.resolve(oboxApi.commands.executeCommand(commandId, payload))
          .catch((err) => {
            const msg = err instanceof Error ? err.message : String(err);
            oboxApi.debug.log(ext.manifest.id, 'error', `obox:// command "${commandId}" failed: ${msg}`);
            notify(`执行命令「${commandId}」失败：${msg}`, 'error');
          })
          .finally(() => {
            inFlightIdsRef.current.delete(item.id);
          });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activatedIds,
    enabled,
    extensions,
    getExtensionRegisteredCommands,
    notify,
    oboxApi,
    queue,
    tick,
  ]);
}
