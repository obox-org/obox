import { lazy, type ComponentType } from 'react';
import type { ExtensionActivationModule } from '../api/types';
import type { MicroAppProps } from './types';

interface ExtensionModuleExports extends ExtensionActivationModule {
  default?: ComponentType<unknown>;
  StatusBarWidget?: ComponentType<{ onAction?: () => void }>;
}

/**
 * Zero-touch module registry for `/extensions/<name>/src/**`.
 *
 * Performance optimization (code splitting):
 * - Lightweight lifecycle activation files (`src/extension.ts`) are loaded eagerly so
 *   VS Code-style `activate(context, obox)` runs immediately on workbench startup.
 * - Heavy React UI views, micro-apps (e.g., Matplotlib Studio), and widgets (`.tsx`) are
 *   code-split via async `import.meta.glob` and wrapped in cached `React.lazy(...)`
 *   components so they are only downloaded/parsed when the user actually opens them.
 */
function normalizeExtensionGlobMap<T>(raw: Record<string, T>): Record<string, T> {
  const normalized: Record<string, T> = {};
  for (const [key, value] of Object.entries(raw)) {
    const markerIdx = key.indexOf('/extensions/');
    const canonical = markerIdx >= 0 ? key.slice(markerIdx) : key;
    normalized[canonical] = value;
  }
  return normalized;
}

const eagerActivationModules = normalizeExtensionGlobMap(
  import.meta.glob('../../../../extensions/*/src/extension.ts', {
    eager: true,
  }) as Record<string, ExtensionModuleExports>,
);

const lazyUiModuleLoaders = normalizeExtensionGlobMap(
  import.meta.glob('../../../../extensions/*/src/**/*.tsx') as Record<
    string,
    () => Promise<ExtensionModuleExports>
  >,
);

const lazyDefaultCache = new Map<string, ComponentType<unknown>>();
const lazyWidgetCache = new Map<string, ComponentType<{ onAction?: () => void }>>();

function resolvePathKey<T>(
  table: Record<string, T>,
  folderName: string,
  entry?: string,
): string | undefined {
  if (!entry) return undefined;
  const normalized = entry.replace(/^\.\//, '');
  const exactPath = `/extensions/${folderName}/${normalized}`;
  if (table[exactPath]) return exactPath;

  const dotIndex = folderName.lastIndexOf('.');
  if (dotIndex > 0) {
    const devFolderName = folderName.slice(0, dotIndex);
    const devPath = `/extensions/${devFolderName}/${normalized}`;
    if (table[devPath]) return devPath;
  }
  return undefined;
}

function getOrCreateLazyDefault(pathKey: string): ComponentType<unknown> {
  const cached = lazyDefaultCache.get(pathKey);
  if (cached) return cached;

  const loader = lazyUiModuleLoaders[pathKey];
  const LazyComp = lazy(async () => {
    const mod = await loader();
    if (!mod.default) {
      throw new Error(`Extension UI module "${pathKey}" has no default export`);
    }
    return { default: mod.default };
  }) as unknown as ComponentType<unknown>;

  lazyDefaultCache.set(pathKey, LazyComp);
  return LazyComp;
}

export function resolveExtensionViewComponent(
  folderName: string,
  entry?: string,
): ComponentType | undefined {
  const pathKey = resolvePathKey(lazyUiModuleLoaders, folderName, entry);
  if (!pathKey) return undefined;
  return getOrCreateLazyDefault(pathKey) as ComponentType;
}

export function resolveExtensionAppComponent(
  folderName: string,
  entry?: string,
): ComponentType<MicroAppProps> | undefined {
  const pathKey = resolvePathKey(lazyUiModuleLoaders, folderName, entry);
  if (!pathKey) return undefined;
  return getOrCreateLazyDefault(pathKey) as ComponentType<MicroAppProps>;
}

export function resolveExtensionStatusWidget(
  folderName: string,
  widgetEntry?: string,
): ComponentType<{ onAction?: () => void }> | undefined {
  const pathKey = resolvePathKey(lazyUiModuleLoaders, folderName, widgetEntry);
  if (!pathKey) return undefined;

  const cached = lazyWidgetCache.get(pathKey);
  if (cached) return cached;

  const loader = lazyUiModuleLoaders[pathKey];
  const LazyWidget = lazy(async () => {
    const mod = await loader();
    const Comp = (mod.StatusBarWidget ?? mod.default) as
      | ComponentType<{ onAction?: () => void }>
      | undefined;
    if (!Comp) {
      throw new Error(`Extension widget "${pathKey}" has no StatusBarWidget or default export`);
    }
    return { default: Comp };
  }) as unknown as ComponentType<{ onAction?: () => void }>;

  lazyWidgetCache.set(pathKey, LazyWidget);
  return LazyWidget;
}

export function resolveExtensionActivationModule(
  folderName: string,
  mainEntry?: string,
): ExtensionActivationModule | undefined {
  const pathKey = resolvePathKey(eagerActivationModules, folderName, mainEntry);
  if (!pathKey) return undefined;
  const mod = eagerActivationModules[pathKey];
  if (!mod) return undefined;
  if (typeof mod.activate === 'function' || typeof mod.deactivate === 'function') {
    return mod;
  }
  return undefined;
}
