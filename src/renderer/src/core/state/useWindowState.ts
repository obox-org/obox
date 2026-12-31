import { useCallback, useEffect, useRef, useState } from 'react';
import type { CustomWindowRecord, OpenNewWindowOptions, OpenWindowTarget } from '../../api/types';
import { renderIconToPngDataUrl } from '../iconToDataUrl';
import type { AppLaunchMode, OpenWindowInstance, WorkbenchSettings } from '../types';
import type { RegisteredAppItem } from './useExtensionsState';

const STORAGE_PINNED_APPS_KEY = 'obox.apps.pinned.v1';
const DEFAULT_PINNED_APPS = ['app.json-toolkit', 'app.base64-inspector'];

function loadPinnedApps(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_PINNED_APPS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : DEFAULT_PINNED_APPS;
  } catch {
    return DEFAULT_PINNED_APPS;
  }
}

function computeCenteredPosition(width: number, height: number, staggerIndex: number, step = 28) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const offset = (staggerIndex % 5) * step;
  return {
    x: Math.max(64, Math.round((vw - width) / 2) + offset - 20),
    y: Math.max(52, Math.round((vh - height) / 2) + offset - 20),
  };
}

function upsertAppWindow(
  prev: OpenWindowInstance[],
  entry: RegisteredAppItem,
  mode: 'window' | 'modal',
  zIndex: number,
): OpenWindowInstance[] {
  const existing = prev.find((w) => w.appId === entry.app.id);
  if (existing) {
    return prev.map((w) =>
      w.instanceId === existing.instanceId ? { ...w, minimized: false, mode, zIndex } : w,
    );
  }
  const width = entry.app.defaultSize?.width ?? 760;
  const height = entry.app.defaultSize?.height ?? 520;
  const { x, y } = computeCenteredPosition(width, height, prev.length, 28);
  return [
    ...prev,
    {
      instanceId: `${entry.app.id}-${Date.now()}`,
      appId: entry.app.id,
      mode,
      minimized: false,
      maximized: false,
      x,
      y,
      width,
      height,
      zIndex,
    },
  ];
}

function upsertCustomWindow(
  prev: CustomWindowRecord[],
  id: string,
  target: OpenWindowTarget,
  options: OpenNewWindowOptions,
  zIndex: number,
): CustomWindowRecord[] {
  if (prev.some((w) => w.id === id)) {
    return prev.map((w) =>
      w.id === id ? { ...w, minimized: false, zIndex, title: options.title || w.title } : w,
    );
  }
  const width = options.width ?? 760;
  const height = options.height ?? 520;
  const pos = computeCenteredPosition(width, height, prev.length, 26);
  return [
    ...prev,
    {
      id,
      title: options.title || 'obox',
      icon: options.icon ?? 'AppWindow',
      target,
      appId: options.appId,
      url: options.url,
      html: options.html,
      width,
      height,
      x: options.x ?? pos.x,
      y: options.y ?? pos.y,
      zIndex,
      minimized: false,
      maximized: false,
      alwaysOnTop: Boolean(options.alwaysOnTop),
    },
  ];
}

export function useWindowState(deps: {
  registeredApps: RegisteredAppItem[];
  settings: WorkbenchSettings;
  electronBridge: import('../../../../preload/index.d').OboxElectronAPI;
  rt: (value: import('../types').LocalizedText) => string;
  setActiveView: (viewId: string) => void;
  setEmbeddedAppId: (appId: string | null) => void;
}) {
  const { registeredApps, settings, electronBridge, rt, setActiveView, setEmbeddedAppId } = deps;
  const [openWindows, setOpenWindows] = useState<OpenWindowInstance[]>([]);
  const [customWindows, setCustomWindows] = useState<CustomWindowRecord[]>([]);
  const [pinnedAppIds, setPinnedAppIds] = useState<string[]>(loadPinnedApps);
  const zCounterRef = useRef(40);
  const customCloseCbsRef = useRef(new Map<string, Set<() => void>>());

  const nextZ = () => ++zCounterRef.current;

  useEffect(() => {
    localStorage.setItem(STORAGE_PINNED_APPS_KEY, JSON.stringify(pinnedAppIds));
  }, [pinnedAppIds]);

  const togglePinApp = useCallback((appId: string) => {
    setPinnedAppIds((prev) =>
      prev.includes(appId) ? prev.filter((id) => id !== appId) : [...prev, appId],
    );
  }, []);
  const pinApp = useCallback((appId: string) => {
    setPinnedAppIds((prev) => (prev.includes(appId) ? prev : [...prev, appId]));
  }, []);
  const unpinApp = useCallback((appId: string) => {
    setPinnedAppIds((prev) => prev.filter((id) => id !== appId));
  }, []);

  const patchWindow = useCallback(
    (id: string, patch: Partial<OpenWindowInstance> | ((w: OpenWindowInstance) => OpenWindowInstance)) => {
      setOpenWindows((prev) =>
        prev.map((w) => (w.instanceId === id ? (typeof patch === 'function' ? patch(w) : { ...w, ...patch }) : w)),
      );
    },
    [],
  );

  const patchCustom = useCallback(
    (id: string, patch: Partial<CustomWindowRecord> | ((w: CustomWindowRecord) => CustomWindowRecord)) => {
      setCustomWindows((prev) =>
        prev.map((w) => (w.id === id ? (typeof patch === 'function' ? patch(w) : { ...w, ...patch }) : w)),
      );
    },
    [],
  );

  const openApp = useCallback(
    (appId: string, preferredMode?: AppLaunchMode) => {
      const entry = registeredApps.find((item) => item.app.id === appId);
      if (!entry) return;
      const mode = preferredMode ?? entry.app.defaultLaunchMode ?? settings['apps.defaultLaunchMode'];
      const hwExtList = Array.isArray(settings['window.hardwareAcceleration.extensions'])
        ? settings['window.hardwareAcceleration.extensions']
        : [];
      const extHwAccel = Boolean(entry.extensionId && hwExtList.includes(entry.extensionId));
      const useGpuChildWindow =
        electronBridge.isElectron &&
        (mode === 'window' || (extHwAccel && preferredMode !== 'embedded'));
      if (mode === 'embedded' && !useGpuChildWindow) {
        setActiveView('apps');
        setEmbeddedAppId(appId);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('obox:app-activated', { detail: { appId } }));
        }
        return;
      }
      // Keep a separate top-level window while sharing the desktop native extension host,
      // or automatically elevate to a GPU-enabled process when hardware acceleration is enabled for this extension.
      if (useGpuChildWindow) {
        const iconSpec = entry.app.icon || 'AppWindow';
        void renderIconToPngDataUrl(iconSpec).then((iconDataUrl) =>
          electronBridge
            .openChildWindow({
              id: `float-${entry.app.id}`,
              title: rt(entry.app.name),
              width: entry.app.defaultSize?.width ?? 860,
              height: entry.app.defaultSize?.height ?? 600,
              minWidth: 420,
              minHeight: 300,
              resizable: true,
              appId: entry.app.id,
              extensionId: entry.extensionId,
              standaloneProcess: false,
              hardwareAcceleration: extHwAccel,
              themeId: settings['workbench.colorTheme'],
              glassTint: settings['workbench.glassTint'],
              locale: settings['workbench.locale'],
              fontFamily: settings['workbench.fontFamily'],
              fontSize: settings['workbench.fontSize'],
              iconDataUrl,
            })
            .then((res) => {
              if (res?.ok && res.reused) {
                void electronBridge.postMessageToChildWindow(res.id, {
                  type: 'obox:app-activated',
                  appId: entry.app.id,
                });
              }
            }),
        );
        return;
      }
      setOpenWindows((prev) => upsertAppWindow(prev, entry, mode === 'modal' ? 'modal' : 'window', nextZ()));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('obox:app-activated', { detail: { appId } }));
      }
    },
    [electronBridge, registeredApps, rt, setActiveView, setEmbeddedAppId, settings],
  );

  const closeWindow = useCallback((id: string) => {
    setOpenWindows((prev) => prev.filter((w) => w.instanceId !== id));
  }, []);
  const focusWindow = useCallback((id: string) => patchWindow(id, { minimized: false, zIndex: nextZ() }), [patchWindow]);
  const minimizeWindow = useCallback((id: string) => patchWindow(id, { minimized: true }), [patchWindow]);
  const toggleMaximizeWindow = useCallback((id: string) => patchWindow(id, (w) => ({ ...w, maximized: !w.maximized })), [patchWindow]);
  const moveWindow = useCallback((id: string, x: number, y: number) => patchWindow(id, { x, y }), [patchWindow]);

  const switchWindowMode = useCallback(
    (id: string, nextMode: AppLaunchMode) => {
      const target = openWindows.find((w) => w.instanceId === id);
      if (!target) return;
      if (nextMode === 'embedded') {
        closeWindow(id);
        setActiveView('apps');
        setEmbeddedAppId(target.appId);
        return;
      }
      if (nextMode === 'window' && electronBridge.isElectron) {
        closeWindow(id);
        openApp(target.appId, 'window');
        return;
      }
      patchWindow(id, { mode: nextMode, minimized: false, zIndex: nextZ() });
    },
    [closeWindow, electronBridge.isElectron, openApp, openWindows, patchWindow, setActiveView, setEmbeddedAppId],
  );

  const closeCustomWindow = useCallback((id: string) => {
    setCustomWindows((prev) => prev.filter((w) => w.id !== id));
    customCloseCbsRef.current.get(id)?.forEach((fn) => fn());
    customCloseCbsRef.current.delete(id);
  }, []);
  const focusCustomWindow = useCallback((id: string) => patchCustom(id, { minimized: false, zIndex: nextZ() }), [patchCustom]);
  const minimizeCustomWindow = useCallback((id: string) => patchCustom(id, { minimized: true }), [patchCustom]);
  const toggleMaximizeCustomWindow = useCallback((id: string) => patchCustom(id, (w) => ({ ...w, maximized: !w.maximized })), [patchCustom]);
  const moveCustomWindow = useCallback((id: string, x: number, y: number) => patchCustom(id, { x, y }), [patchCustom]);

  const openWorkbenchWindow = useCallback(
    (options: OpenNewWindowOptions) => {
      const id = options.id || `obox-win-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const target: OpenWindowTarget = options.target === 'modal' ? 'modal' : 'floating';
      if (options.target === 'embedded' && options.appId) {
        openApp(options.appId, 'embedded');
      } else {
        setCustomWindows((prev) => upsertCustomWindow(prev, id, target, options, nextZ()));
      }
      return {
        id,
        target,
        close: () => closeCustomWindow(id),
        focus: () => focusCustomWindow(id),
        minimize: () => minimizeCustomWindow(id),
        maximize: () => toggleMaximizeCustomWindow(id),
        setTitle: (title: string) => patchCustom(id, { title }),
        setHtml: (html: string) => patchCustom(id, { html }),
        setAlwaysOnTop: (alwaysOnTop: boolean) => patchCustom(id, { alwaysOnTop }),
        onClose: (cb: () => void) => {
          const set = customCloseCbsRef.current.get(id) ?? new Set<() => void>();
          set.add(cb);
          customCloseCbsRef.current.set(id, set);
        },
      };
    },
    [closeCustomWindow, focusCustomWindow, minimizeCustomWindow, openApp, patchCustom, toggleMaximizeCustomWindow],
  );

  return {
    openWindows,
    customWindows,
    pinnedAppIds,
    togglePinApp,
    pinApp,
    unpinApp,
    openApp,
    closeWindow,
    focusWindow,
    minimizeWindow,
    toggleMaximizeWindow,
    moveWindow,
    switchWindowMode,
    closeCustomWindow,
    focusCustomWindow,
    minimizeCustomWindow,
    toggleMaximizeCustomWindow,
    moveCustomWindow,
    openWorkbenchWindow,
  };
}
