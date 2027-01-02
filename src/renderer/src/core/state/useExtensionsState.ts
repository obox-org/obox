import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ExtensionScanResponse, OboxElectronAPI } from '../electronBridge';
import {
  parseExtensionManifest,
  parseScannedExtensions,
  type ExtensionLoadDiagnostic,
} from '../pluginLoader';
import type { ExtensionManifest, LocaleCode, LocalizedText, WorkbenchToast } from '../types';
import {
  buildExtensionRecords,
  type PersistedExtFlags,
  type RegisteredAppItem,
  type RegisteredViewItem,
} from './extensionSelectors';

export type { RegisteredAppItem, RegisteredViewItem };

const STORAGE_EXT_STATE_KEY = 'obox.extensions.state.v1';
const STORAGE_OIX_EXTS_KEY = 'obox.extensions.oix.v1';
const SESSION_RESTART_REQUIRED_KEY = 'obox.extensions.restartRequired.v1';

export interface OixInstallActionResult {
  ok: boolean;
  canceled?: boolean;
  extensionId?: string;
  isUpdate?: boolean;
  requiresRestart?: boolean;
  error?: string;
}

function loadRestartRequiredIds(): string[] {
  try {
    const raw = sessionStorage.getItem(SESSION_RESTART_REQUIRED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function loadStoredExtFlags(): PersistedExtFlags {
  try {
    const raw = localStorage.getItem(STORAGE_EXT_STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as PersistedExtFlags;
  } catch {
    return {};
  }
}

function loadStoredOixManifests(): ExtensionManifest[] {
  try {
    const raw = localStorage.getItem(STORAGE_OIX_EXTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return (parsed as ExtensionManifest[]).filter(
      (m) =>
        Boolean(m) &&
        typeof m === 'object' &&
        typeof m.id === 'string' &&
        Boolean(m.contributes && typeof m.contributes === 'object') &&
        !m.system &&
        m.author?.toLowerCase() !== 'obox',
    );
  } catch {
    return [];
  }
}

function formatScanSummary(locale: LocaleCode, okCount: number, errCount: number): string {
  if (locale === 'zh-CN') {
    return `已扫描扩展目录：成功加载 ${okCount} 个扩展${errCount > 0 ? `，${errCount} 个失败` : ''}`;
  }
  return `Scanned extensions: loaded ${okCount} extension(s)${errCount > 0 ? `, ${errCount} failed` : ''}`;
}

export function useExtensionsState(deps: {
  electronBridge: OboxElectronAPI;
  locale: LocaleCode;
  t: (key: string, params?: Record<string, string | number>) => string;
  rt: (value: LocalizedText) => string;
  notify: (message: string, tone?: WorkbenchToast['tone']) => void;
  skipScan?: boolean;
  onExternalOixInstalled?: (extensionId: string) => void;
}) {
  const {
    electronBridge,
    locale,
    t,
    rt,
    notify,
    skipScan = false,
    onExternalOixInstalled,
  } = deps;
  const [extFlags, setExtFlags] = useState<PersistedExtFlags>(loadStoredExtFlags);
  const [oixManifests, setOixManifests] = useState<ExtensionManifest[]>(() =>
    electronBridge.isElectron ? [] : loadStoredOixManifests(),
  );
  const [scannedExtensions, setScannedExtensions] = useState<ExtensionManifest[]>([]);
  const [extensionsDirectory, setExtensionsDirectory] = useState('./extensions');
  const [userExtensionsDirectory, setUserExtensionsDirectory] = useState('~/obox/extensions');
  const [extensionDiagnostics, setExtensionDiagnostics] = useState<ExtensionLoadDiagnostic[]>([]);
  const [restartRequiredExtIds, setRestartRequiredExtIds] = useState<string[]>(
    loadRestartRequiredIds,
  );

  useEffect(() => {
    try {
      sessionStorage.setItem(SESSION_RESTART_REQUIRED_KEY, JSON.stringify(restartRequiredExtIds));
    } catch {
      // Ignore sessionStorage error
    }
  }, [restartRequiredExtIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_EXT_STATE_KEY, JSON.stringify(extFlags));
    } catch {
      // Ignore storage quota errors
    }
  }, [extFlags]);

  useEffect(() => {
    if (electronBridge.isElectron) {
      try {
        localStorage.removeItem(STORAGE_OIX_EXTS_KEY);
      } catch {
        // Ignore storage errors
      }
      return;
    }
    try {
      localStorage.setItem(STORAGE_OIX_EXTS_KEY, JSON.stringify(oixManifests));
    } catch {
      // Ignore storage quota errors
    }
  }, [electronBridge.isElectron, oixManifests]);

  // Keep extension enable/disable & install state synchronized across Main, Quick Launcher, and Child windows
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_EXT_STATE_KEY || event.key === null) {
        setExtFlags(loadStoredExtFlags());
      }
      if (!electronBridge.isElectron && (event.key === STORAGE_OIX_EXTS_KEY || event.key === null)) {
        setOixManifests(loadStoredOixManifests());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [electronBridge.isElectron]);

  const applyScanResponse = useCallback(
    (response: ExtensionScanResponse, silent = false) => {
      setExtensionsDirectory(response.directory);
      if (response.userDirectory) setUserExtensionsDirectory(response.userDirectory);
      const { manifests: rawManifests, diagnostics } = parseScannedExtensions(response.entries);

      // Trim extension payloads in auxiliary windows so each renderer retains only what it needs:
      // - #notification / #tray-menu only need installed themes (drop scripts, apps, commands, etc.)
      // - #window?appId=... only keeps the target micro-app + themes.
      const hash = typeof window === 'undefined' ? '' : window.location.hash;
      const isThemeOnlyWindow = hash === '#notification' || hash === '#tray-menu';
      const targetAppId = hash.startsWith('#window?')
        ? new URLSearchParams(hash.slice('#window?'.length)).get('appId')
        : null;
      const manifests = isThemeOnlyWindow
        ? rawManifests
            .filter((manifest) => Boolean(manifest.contributes?.themes?.length))
            .map((manifest) => ({
              ...manifest,
              lifecycleScript: undefined,
              contributes: {
                themes: manifest.contributes?.themes,
              },
            }))
        : targetAppId
          ? rawManifests.map((manifest) => {
              const matchesApp = Boolean(
                manifest.contributes?.apps?.some((app) => app.id === targetAppId),
              );
              const hasThemes = Boolean(manifest.contributes?.themes?.length);
              if (matchesApp || hasThemes) {
                if (!matchesApp && manifest.contributes?.apps?.length) {
                  return {
                    ...manifest,
                    contributes: {
                      ...manifest.contributes,
                      apps: manifest.contributes.apps.map(({ inlineHtml: _h, ...rest }) => rest),
                    },
                  };
                }
                return manifest;
              }
              return {
                ...manifest,
                lifecycleScript: undefined,
                contributes: manifest.contributes?.apps?.length
                  ? {
                      ...manifest.contributes,
                      apps: manifest.contributes.apps.map(({ inlineHtml: _h, ...rest }) => rest),
                    }
                  : manifest.contributes,
              };
            })
          : rawManifests;

      setScannedExtensions(manifests);
      setExtensionDiagnostics(diagnostics);

      // Re-sync persisted flags from localStorage and heal any stale `installed: false`
      // tombstone for user extensions currently present on disk (e.g. reinstalled in Main window).
      const storedFlags = loadStoredExtFlags();
      let flagsChanged = false;
      const nextFlags: PersistedExtFlags = { ...storedFlags };
      for (const m of manifests) {
        if (!m.system && nextFlags[m.id]?.installed === false) {
          nextFlags[m.id] = { installed: true, enabled: true };
          flagsChanged = true;
        }
      }
      setExtFlags((prev) => {
        const prevRaw = JSON.stringify(prev);
        const nextRaw = JSON.stringify(nextFlags);
        return prevRaw === nextRaw ? prev : nextFlags;
      });
      if (flagsChanged) {
        try {
          localStorage.setItem(STORAGE_EXT_STATE_KEY, JSON.stringify(nextFlags));
        } catch {
          // Ignore storage error
        }
      }

      if (!silent) {
        const okCount = diagnostics.filter((d) => d.status === 'loaded').length;
        const errCount = diagnostics.filter((d) => d.status === 'error').length;
        notify(formatScanSummary(locale, okCount, errCount), errCount > 0 ? 'warning' : 'success');
      }
    },
    [locale, notify],
  );

  const rescanLocalExtensions = useCallback(
    async (silent = false) => {
      applyScanResponse(await electronBridge.scanExtensionsDirectory(), silent);
    },
    [applyScanResponse, electronBridge],
  );

  useEffect(() => {
    if (skipScan) return;
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const runInitialScan = (attempt: number) => {
      void electronBridge
        .scanExtensionsDirectory()
        .then((res) => {
          if (active) applyScanResponse(res, true);
        })
        .catch(() => {
          if (active && attempt < 3) {
            retryTimer = setTimeout(() => runInitialScan(attempt + 1), 400 * (attempt + 1));
          }
        });
    };
    runInitialScan(0);
    const unsub = electronBridge.onExtensionsChanged((payload) => applyScanResponse(payload, true));
    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [electronBridge, skipScan]);

  const extensions = useMemo(
    () => buildExtensionRecords(oixManifests, scannedExtensions, extFlags),
    [extFlags, oixManifests, scannedExtensions],
  );
  const enabledExtensions = useMemo(
    () => extensions.filter((rec) => rec.installed && rec.enabled),
    [extensions],
  );

  const toggleExtensionEnabled = useCallback(
    (extId: string) => {
      const target = extensions.find((e) => e.manifest.id === extId);
      if (!target || target.manifest.locked) return;
      const nextEnabled = !target.enabled;
      setExtFlags((prev) => {
        const next = { ...prev, [extId]: { installed: true, enabled: nextEnabled } };
        try {
          localStorage.setItem(STORAGE_EXT_STATE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage error
        }
        return next;
      });
      notify(
        t(nextEnabled ? 'ext.toast.enabled' : 'ext.toast.disabled', { name: rt(target.manifest.name) }),
        nextEnabled ? 'success' : 'info',
      );
    },
    [extensions, notify, rt, t],
  );

  const registerInstalledOixManifest = useCallback(
    (payload: {
      folderName?: string;
      manifestRaw: string;
      entryFiles?: Record<string, string>;
      i18nFiles?: Record<string, string>;
      isUpdate?: boolean;
      requiresRestart?: boolean;
      silent?: boolean;
    }): OixInstallActionResult => {
      const manifest = parseExtensionManifest(payload.manifestRaw, {
        ...payload,
        defaultSource: 'user',
      });
      if (manifest.system || manifest.author.toLowerCase() === 'obox' || manifest.locked) {
        const error = t('ext.oix.systemForbidden');
        if (!payload.silent) notify(error, 'error');
        return { ok: false, error };
      }
      const alreadyInstalled = extensions.some((rec) => rec.manifest.id === manifest.id && rec.installed);
      const isUpdate = Boolean(payload.isUpdate || alreadyInstalled);
      const isNativeRuntime = manifest.runtime === 'rust' || manifest.runtime === 'python';
      const requiresRestart = Boolean(
        payload.requiresRestart || manifest.requiresRestart || (isUpdate && isNativeRuntime),
      );
      if (!electronBridge.isElectron) {
        setOixManifests((prev) => [manifest, ...prev.filter((item) => item.id !== manifest.id)]);
      }
      setExtFlags((prev) => {
        const next = { ...prev, [manifest.id]: { installed: true, enabled: true } };
        try {
          localStorage.setItem(STORAGE_EXT_STATE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage error
        }
        return next;
      });
      if (requiresRestart) {
        setRestartRequiredExtIds((prev) =>
          prev.includes(manifest.id) ? prev : [...prev, manifest.id],
        );
        if (!payload.silent) {
          notify(t('ext.oix.installedRestartRequired', { name: rt(manifest.name) }), 'warning');
        }
      } else if (!payload.silent) {
        notify(t('ext.oix.installedSuccess', { name: rt(manifest.name) }), 'success');
      }
      return { ok: true, extensionId: manifest.id, isUpdate, requiresRestart };
    },
    [electronBridge.isElectron, extensions, notify, rt, t],
  );

  const installOixFile = useCallback(
    async (file: File): Promise<OixInstallActionResult> => {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const { parseOixBuffer } = await import('../oixParser');
        const check = parseOixBuffer(file.name, bytes);
        if (!check.ok) {
          notify(check.error, 'error');
          return { ok: false, error: check.error };
        }
        const res = await electronBridge.installOixBuffer(file.name, bytes);
        if (!res.ok || !res.manifestRaw) {
          const error = res.error || t('ext.oix.invalidFile');
          notify(error, 'error');
          return { ok: false, error };
        }
        return registerInstalledOixManifest({
          folderName: res.folderName,
          manifestRaw: res.manifestRaw,
          entryFiles: res.entryFiles,
          i18nFiles: res.i18nFiles,
          isUpdate: res.isUpdate,
          requiresRestart: res.requiresRestart,
        });
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        notify(error, 'error');
        return { ok: false, error };
      }
    },
    [electronBridge, notify, registerInstalledOixManifest, t],
  );

  const pickAndInstallOixFile = useCallback(async (): Promise<OixInstallActionResult> => {
    if (!electronBridge.isElectron) return { ok: false, canceled: true };
    const res = await electronBridge.pickAndInstallOix();
    if (res.canceled) return { ok: false, canceled: true };
    if (!res.ok || !res.manifestRaw) {
      const error = res.error || t('ext.oix.invalidFile');
      notify(error, 'error');
      return { ok: false, error };
    }
    return registerInstalledOixManifest({
      folderName: res.folderName,
      manifestRaw: res.manifestRaw,
      entryFiles: res.entryFiles,
      i18nFiles: res.i18nFiles,
      isUpdate: res.isUpdate,
      requiresRestart: res.requiresRestart,
    });
  }, [electronBridge, notify, registerInstalledOixManifest, t]);

  useEffect(() => {
    if (skipScan || !electronBridge.isElectron) return;
    let active = true;

    const handleAutoInstallEvent = (evt: {
      ok: boolean;
      fileName?: string;
      extensionId?: string;
      folderName?: string;
      manifestRaw?: string;
      entryFiles?: Record<string, string>;
      i18nFiles?: Record<string, string>;
      isUpdate?: boolean;
      requiresRestart?: boolean;
      error?: string;
    }) => {
      if (!active || !evt) return;
      if (!evt.ok || !evt.manifestRaw) {
        notify(evt.error || t('ext.oix.invalidFile'), 'error');
        return;
      }
      const res = registerInstalledOixManifest({
        folderName: evt.folderName,
        manifestRaw: evt.manifestRaw,
        entryFiles: evt.entryFiles,
        i18nFiles: evt.i18nFiles,
        isUpdate: evt.isUpdate,
        requiresRestart: evt.requiresRestart,
      });
      if (res.ok && res.extensionId) {
        onExternalOixInstalled?.(res.extensionId);
      }
    };

    const unsub = electronBridge.onOixAutoInstalled?.(handleAutoInstallEvent);
    void electronBridge
      .consumePendingOixAutoInstalls?.()
      .then((list) => {
        if (!active || !Array.isArray(list)) return;
        for (const item of list) {
          handleAutoInstallEvent(item);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      unsub?.();
    };
  }, [electronBridge, notify, onExternalOixInstalled, registerInstalledOixManifest, skipScan, t]);

  const restartApp = useCallback(async () => {
    try {
      sessionStorage.removeItem(SESSION_RESTART_REQUIRED_KEY);
    } catch {
      // Ignore storage error
    }
    setRestartRequiredExtIds([]);
    await electronBridge.restartApp();
  }, [electronBridge]);

  const uninstallExtension = useCallback(
    async (extId: string) => {
      const target = extensions.find((e) => e.manifest.id === extId);
      if (!target || target.manifest.locked || target.manifest.system) {
        notify(t('ext.oix.uninstallSystemForbidden'), 'warning');
        return;
      }
      const folderName = target.manifest.folderName || target.manifest.id;
      const appIds = (target.manifest.contributes?.apps ?? []).map((a) => a.id);
      if (electronBridge.isElectron) {
        const res = await electronBridge.uninstallUserExtension({
          folderName,
          extensionId: target.manifest.id,
          appIds,
        });
        if (!res || !res.ok) {
          notify(
            res?.error ||
              (locale === 'zh-CN'
                ? `卸载扩展 ${rt(target.manifest.name)} 失败`
                : `Failed to uninstall ${rt(target.manifest.name)}`),
            'error',
          );
          return;
        }
      }
      setScannedExtensions((prev) =>
        prev.filter((m) => m.id !== extId && m.folderName !== folderName),
      );
      setOixManifests((prev) => prev.filter((m) => m.id !== extId));
      setExtFlags((prev) => {
        const next: PersistedExtFlags = { ...prev };
        if (electronBridge.isElectron) {
          delete next[extId];
        } else {
          next[extId] = { installed: false, enabled: false };
        }
        try {
          localStorage.setItem(STORAGE_EXT_STATE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage error
        }
        return next;
      });
      setRestartRequiredExtIds((prev) => prev.filter((id) => id !== extId));
      notify(t('ext.toast.uninstalled', { name: rt(target.manifest.name) }), 'info');
    },
    [electronBridge, extensions, locale, notify, rt, t],
  );

  return {
    extensions,
    enabledExtensions,
    extensionsDirectory,
    userExtensionsDirectory,
    extensionDiagnostics,
    restartRequiredExtIds,
    restartApp,
    rescanLocalExtensions,
    registerInstalledOixManifest,
    toggleExtensionEnabled,
    installOixFile,
    pickAndInstallOixFile,
    uninstallExtension,
  };
}
