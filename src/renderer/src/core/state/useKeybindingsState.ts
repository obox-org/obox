import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OboxAPI } from '../../api/types';
import type { OboxElectronAPI } from '../electronBridge';
import {
  isEditableElement,
  keyEventToAccelerator,
  normalizeKeybinding,
} from '../keybindingUtils';
import type {
  CommandContribution,
  ExtensionRecord,
  KeybindingContribution,
  KeybindingScope,
  LocalizedText,
  ResolvedKeybinding,
} from '../types';

const STORAGE_KEY = 'obox.keybindings.overrides.v1';

export interface KeybindingOverride {
  key?: string;
  scope?: KeybindingScope;
}

type KeybindingOverrideMap = Record<string, KeybindingOverride>;

interface BuiltinKeybindingDef {
  id: string;
  command: string;
  titleKey: string;
  key: string;
  mac?: string;
  scope: KeybindingScope;
  args?: unknown[];
}

const BUILTIN_KEYBINDINGS: BuiltinKeybindingDef[] = [
  {
    id: 'obox.builtin:showCommandPalette',
    command: 'obox.showCommandPalette',
    titleKey: 'kb.builtin.commandPalette',
    key: 'Ctrl+K',
    mac: 'Meta+K',
    scope: 'internal',
  },
  {
    id: 'obox.builtin:showQuickLauncher',
    command: 'obox.showQuickLauncher',
    titleKey: 'kb.builtin.quickLauncher',
    key: 'Alt+Space',
    scope: 'global',
  },
  {
    id: 'obox.builtin:openSettings',
    command: 'obox.openSettings',
    titleKey: 'kb.builtin.openSettings',
    key: 'Ctrl+,',
    mac: 'Meta+,',
    scope: 'internal',
  },
  {
    id: 'obox.builtin:openKeybindings',
    command: 'obox.openKeybindings',
    titleKey: 'kb.builtin.openKeybindings',
    key: 'Ctrl+Shift+K',
    mac: 'Meta+Shift+K',
    scope: 'internal',
  },
  {
    id: 'obox.builtin:openView:apps',
    command: 'obox.openView',
    titleKey: 'kb.builtin.openApps',
    key: 'Ctrl+1',
    mac: 'Meta+1',
    scope: 'internal',
    args: ['apps'],
  },
  {
    id: 'obox.builtin:openView:extensions',
    command: 'obox.openView',
    titleKey: 'kb.builtin.openExtensions',
    key: 'Ctrl+Shift+X',
    mac: 'Meta+Shift+X',
    scope: 'internal',
    args: ['extensions'],
  },
  {
    id: 'obox.builtin:debugPanel',
    command: 'obox.debug.openPanel',
    titleKey: 'kb.builtin.debugPanel',
    key: 'Ctrl+Shift+D',
    mac: 'Meta+Shift+D',
    scope: 'internal',
  },
  {
    id: 'obox.builtin:toggleDevTools',
    command: 'obox.debug.toggleDevTools',
    titleKey: 'kb.builtin.toggleDevTools',
    key: 'F12',
    scope: 'internal',
  },
  {
    id: 'obox.builtin:rescanExtensions',
    command: 'obox.rescanExtensions',
    titleKey: 'kb.builtin.rescanExtensions',
    key: 'Ctrl+Shift+E',
    mac: 'Meta+Shift+E',
    scope: 'internal',
  },
  {
    id: 'obox.builtin:cycleLocale',
    command: 'obox.cycleLocale',
    titleKey: 'kb.builtin.cycleLocale',
    key: 'Ctrl+Alt+L',
    scope: 'internal',
  },
];

function loadOverrides(): KeybindingOverrideMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as KeybindingOverrideMap;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function saveOverrides(map: KeybindingOverrideMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function isMainWorkbenchWindow(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hash || '';
  return (
    h !== '#launcher' &&
    h !== '#notification' &&
    h !== '#tray-menu' &&
    !h.startsWith('#window?')
  );
}

export function useKeybindingsState(deps: {
  oboxApi: OboxAPI;
  electronBridge: OboxElectronAPI;
  extensions: ExtensionRecord[];
  registeredCommands: CommandContribution[];
  manifestKeybindings: KeybindingContribution[];
  t: (key: string, params?: Record<string, string | number>) => string;
  rt: (value: LocalizedText) => string;
}) {
  const { oboxApi, electronBridge, extensions, registeredCommands, manifestKeybindings, t, rt } =
    deps;

  const [overrides, setOverrides] = useState<KeybindingOverrideMap>(() => loadOverrides());
  const [runtimeVersion, setRuntimeVersion] = useState(0);
  const [osConflicts, setOsConflicts] = useState<Record<string, string>>({});
  const recordingRef = useRef(false);

  const setRecordingKeybinding = useCallback((active: boolean) => {
    recordingRef.current = active;
  }, []);

  useEffect(() => {
    const disp = oboxApi.keybindings.onDidChange(() => {
      setRuntimeVersion((v) => v + 1);
    });
    return () => disp.dispose();
  }, [oboxApi]);

  const commandTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const cmd of registeredCommands) {
      if (cmd?.command) {
        map.set(cmd.command, rt(cmd.title));
      }
    }
    return map;
  }, [registeredCommands, rt]);

  const extensionLookup = useMemo(() => {
    const map = new Map<string, { name: string; sourceType: 'system' | 'user' }>();
    for (const rec of extensions) {
      map.set(rec.manifest.id, {
        name: rt(rec.manifest.name),
        sourceType: rec.manifest.system ? 'system' : 'user',
      });
    }
    return map;
  }, [extensions, rt]);

  const isMac = (electronBridge.platform || '').toLowerCase() === 'darwin';

  const resolvedKeybindings = useMemo<ResolvedKeybinding[]>(() => {
    void runtimeVersion;

    interface RawEntry {
      id: string;
      command: string;
      title: string;
      args?: unknown[];
      defaultKey: string;
      defaultScope: KeybindingScope;
      sourceId: string;
      sourceName: string;
      sourceType: 'builtin' | 'system' | 'user';
    }

    const rawEntries: RawEntry[] = [];
    const indexById = new Map<string, number>();

    const pushOrMerge = (entry: RawEntry) => {
      const existingIdx = indexById.get(entry.id);
      if (existingIdx !== undefined) {
        const prev = rawEntries[existingIdx];
        rawEntries[existingIdx] = {
          ...prev,
          ...entry,
          title: entry.title || prev.title,
          defaultKey: entry.defaultKey || prev.defaultKey,
        };
        return;
      }
      indexById.set(entry.id, rawEntries.length);
      rawEntries.push(entry);
    };

    // 1. Built-in obox shortcuts (highest registration precedence)
    for (const def of BUILTIN_KEYBINDINGS) {
      const chosenDefault = normalizeKeybinding(isMac && def.mac ? def.mac : def.key);
      pushOrMerge({
        id: def.id,
        command: def.command,
        title: t(def.titleKey),
        args: def.args,
        defaultKey: chosenDefault,
        defaultScope: def.scope,
        sourceId: 'obox',
        sourceName: 'obox',
        sourceType: 'builtin',
      });
    }

    // 2. Manifest-declared extension shortcuts (system first, then user — matches enabledExtensions order)
    for (const kb of manifestKeybindings) {
      const id = kb.id || `${kb.extensionId ?? 'ext'}:${kb.command}`;
      const chosenDefault = normalizeKeybinding(isMac && kb.mac ? kb.mac : kb.key);
      const extMeta = kb.extensionId ? extensionLookup.get(kb.extensionId) : undefined;
      const sourceName = kb.extensionName
        ? rt(kb.extensionName)
        : extMeta?.name || kb.extensionId || 'Extension';
      const sourceType = kb.sourceType || extMeta?.sourceType || 'user';
      const title = kb.title
        ? rt(kb.title)
        : commandTitleMap.get(kb.command) || kb.command;

      pushOrMerge({
        id,
        command: kb.command,
        title,
        args: kb.args,
        defaultKey: chosenDefault,
        defaultScope: kb.scope === 'global' ? 'global' : 'internal',
        sourceId: kb.extensionId || 'extension',
        sourceName,
        sourceType,
      });
    }

    // 3. Dynamically registered shortcuts (`obox.keybindings.register`)
    for (const kb of oboxApi.keybindings.getRegistered()) {
      const id = kb.id || `${kb.extensionId ?? 'runtime'}:${kb.command}`;
      const chosenDefault = normalizeKeybinding(isMac && kb.mac ? kb.mac : kb.key);
      const extMeta = kb.extensionId ? extensionLookup.get(kb.extensionId) : undefined;
      const sourceName = kb.extensionName
        ? rt(kb.extensionName)
        : extMeta?.name || kb.extensionId || 'Extension';
      const sourceType = kb.sourceType || extMeta?.sourceType || 'user';
      const title = kb.title
        ? rt(kb.title)
        : commandTitleMap.get(kb.command) || kb.command;

      pushOrMerge({
        id,
        command: kb.command,
        title,
        args: kb.args,
        defaultKey: chosenDefault,
        defaultScope: kb.scope === 'global' ? 'global' : 'internal',
        sourceId: kb.extensionId || 'extension',
        sourceName,
        sourceType,
      });
    }

    // 4. Apply user overrides and enforce strict registration-order conflict resolution:
    //    Earlier registered shortcut wins; later conflicting shortcut is disabled!
    const claimedByKey = new Map<string, ResolvedKeybinding>();
    const resolved: ResolvedKeybinding[] = [];

    rawEntries.forEach((entry, idx) => {
      const override = overrides[entry.id];
      const key =
        override && typeof override.key === 'string'
          ? normalizeKeybinding(override.key)
          : entry.defaultKey;
      const scope: KeybindingScope =
        override && (override.scope === 'global' || override.scope === 'internal')
          ? override.scope
          : entry.defaultScope;
      const modified = key !== entry.defaultKey || scope !== entry.defaultScope;

      let conflicted = false;
      let conflictWith: ResolvedKeybinding['conflictWith'];
      let effective = Boolean(key);

      if (key) {
        const winner = claimedByKey.get(key);
        if (winner) {
          conflicted = true;
          effective = false;
          conflictWith = {
            id: winner.id,
            command: winner.command,
            title: winner.title,
            sourceName: winner.sourceName,
            sourceType: winner.sourceType,
            scope: winner.scope,
            key: winner.key,
          };
        }
      }

      const osConflict = effective && scope === 'global' ? osConflicts[entry.id] : undefined;
      if (osConflict) {
        conflicted = true;
        effective = false;
      }

      const item: ResolvedKeybinding = {
        id: entry.id,
        command: entry.command,
        title: entry.title,
        args: entry.args,
        defaultKey: entry.defaultKey,
        key,
        defaultScope: entry.defaultScope,
        scope,
        modified,
        effective,
        conflicted,
        conflictWith,
        osConflict,
        sourceId: entry.sourceId,
        sourceName: entry.sourceName,
        sourceType: entry.sourceType,
        order: idx,
      };

      if (!conflicted && key && !claimedByKey.has(key)) {
        claimedByKey.set(key, item);
      }

      resolved.push(item);
    });

    return resolved;
  }, [
    commandTitleMap,
    extensionLookup,
    isMac,
    manifestKeybindings,
    oboxApi,
    osConflicts,
    overrides,
    rt,
    runtimeVersion,
    t,
  ]);

  // Sync active global shortcuts to Electron main process (only from main workbench window)
  const globalSyncSignature = useMemo(() => {
    const activeGlobals = resolvedKeybindings
      .filter((kb) => kb.scope === 'global' && Boolean(kb.key) && !kb.conflictWith)
      .map((kb) => ({
        id: kb.id,
        accelerator: kb.key,
        command: kb.command,
        args: kb.args,
      }));
    return JSON.stringify(activeGlobals);
  }, [resolvedKeybindings]);

  useEffect(() => {
    if (!isMainWorkbenchWindow()) return;
    let cancelled = false;
    let payload: Array<{ id: string; accelerator: string; command: string; args?: unknown[] }> = [];
    try {
      payload = JSON.parse(globalSyncSignature);
    } catch {
      payload = [];
    }
    void electronBridge
      .syncGlobalShortcuts(payload)
      .then((res) => {
        if (cancelled) return;
        const nextFailed = res?.failed ?? {};
        setOsConflicts((prev) => {
          const prevJson = JSON.stringify(prev);
          const nextJson = JSON.stringify(nextFailed);
          return prevJson === nextJson ? prev : nextFailed;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [electronBridge, globalSyncSignature]);

  // Listen to global shortcut triggers from Electron main process
  useEffect(() => {
    if (!isMainWorkbenchWindow()) return;
    const unsub = electronBridge.onGlobalShortcutTriggered((event) => {
      if (!event?.command) return;
      void oboxApi.commands.executeCommand(event.command, ...(event.args ?? []));
    });
    return () => unsub();
  }, [electronBridge, oboxApi]);

  // Listen to window keydown for active internal shortcuts
  const internalLookupRef = useRef<Map<string, ResolvedKeybinding>>(new Map());
  useEffect(() => {
    const map = new Map<string, ResolvedKeybinding>();
    for (const kb of resolvedKeybindings) {
      if (kb.effective && kb.scope === 'internal' && kb.key) {
        map.set(kb.key, kb);
      }
    }
    internalLookupRef.current = map;
  }, [resolvedKeybindings]);

  useEffect(() => {
    if (!isMainWorkbenchWindow()) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (recordingRef.current) return;
      const accel = keyEventToAccelerator(ev);
      if (!accel) return;
      const binding = internalLookupRef.current.get(accel);
      if (!binding) return;

      // Avoid hijacking normal typing inside text inputs unless Ctrl/Alt/Meta or F-key is pressed
      const hasModifier = ev.ctrlKey || ev.altKey || ev.metaKey;
      const isFunctionKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(accel);
      if (isEditableElement(ev.target) && !hasModifier && !isFunctionKey) {
        return;
      }

      ev.preventDefault();
      ev.stopPropagation();
      void oboxApi.commands.executeCommand(binding.command, ...(binding.args ?? []));
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [oboxApi]);

  const updateKeybinding = useCallback(
    (id: string, nextKey: string, nextScope?: KeybindingScope) => {
      const normalized = normalizeKeybinding(nextKey);
      setOverrides((prev) => {
        const current = prev[id] ?? {};
        const next: KeybindingOverrideMap = {
          ...prev,
          [id]: {
            ...current,
            key: normalized,
            ...(nextScope ? { scope: nextScope } : {}),
          },
        };
        saveOverrides(next);
        return next;
      });
    },
    [],
  );

  const updateKeybindingScope = useCallback((id: string, scope: KeybindingScope) => {
    setOverrides((prev) => {
      const current = prev[id] ?? {};
      const next: KeybindingOverrideMap = {
        ...prev,
        [id]: { ...current, scope },
      };
      saveOverrides(next);
      return next;
    });
  }, []);

  const clearKeybinding = useCallback((id: string) => {
    setOverrides((prev) => {
      const current = prev[id] ?? {};
      const next: KeybindingOverrideMap = {
        ...prev,
        [id]: { ...current, key: '' },
      };
      saveOverrides(next);
      return next;
    });
  }, []);

  const resetKeybinding = useCallback((id: string) => {
    setOverrides((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      saveOverrides(next);
      return next;
    });
  }, []);

  const resetAllKeybindings = useCallback(() => {
    setOverrides({});
    saveOverrides({});
  }, []);

  return {
    resolvedKeybindings,
    updateKeybinding,
    updateKeybindingScope,
    clearKeybinding,
    resetKeybinding,
    resetAllKeybindings,
    setRecordingKeybinding,
  };
}
