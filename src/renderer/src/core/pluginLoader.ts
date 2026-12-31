import { createElement, lazy, type ComponentType } from 'react';
import legacySources from './legacySources.json';
import type { MicroAppProps } from './types';
import type { RawExtensionScanEntry } from './electronBridge';
import {
  resolveExtensionAppComponent,
  resolveExtensionStatusWidget,
  resolveExtensionViewComponent,
} from './extensionModuleRegistry';
import type {
  ActivityBarContribution,
  AppContribution,
  ExtensionCategory,
  ExtensionManifest,
  ExtensionRuntime,
  ExtensionSource,
  LocaleCode,
  LocalizedText,
  SearchProviderContribution,
  StatusBarContribution,
  ThemeContribution,
  ViewContribution,
} from './types';

function installedComponent<P>(
  id: string, path: string | undefined, files: Record<string, string>, name = 'default',
): ComponentType<P> | undefined {
  const entry = path?.replace(/^\.\//, '');
  if (!entry || !Object.hasOwn(legacySources, id)) return;
  const hashes = legacySources[id as keyof typeof legacySources];
  if (!Object.hasOwn(hashes, entry) || !files[entry]) return;
  return lazy(async () => {
    try {
      const { loadLegacyModule } = await import('./legacyTsx');
      const module = await loadLegacyModule(entry, files, hashes);
      if (typeof module[name] !== 'function') throw new Error('Missing component');
      return { default: module[name] as ComponentType<P> };
    } catch (error) {
      console.warn('Unable to open legacy extension', id, error);
      return { default: () => name === 'default'
        ? createElement('p', { role: 'alert' }, 'Unsupported extension package: ' + id)
        : null };
    }
  });
}

export interface ExtensionLoadDiagnostic {
  folderName: string;
  extensionDir: string;
  manifestPath: string;
  status: 'loaded' | 'error';
  extensionId?: string;
  author?: string;
  isSystem?: boolean;
  installPath?: string;
  error?: string;
  counts?: {
    activityBar: number;
    views: number;
    statusBar: number;
    apps: number;
    themes: number;
  };
}

export interface ParsedExtensionBundle {
  manifests: ExtensionManifest[];
  diagnostics: ExtensionLoadDiagnostic[];
}

const VALID_CATEGORIES = new Set<ExtensionCategory>([
  'system',
  'developer',
  'utilities',
  'productivity',
  'themes',
  'custom',
]);

type ExtensionI18nBundles = Partial<Record<LocaleCode, Record<string, string>>>;

function parseI18nBundles(i18nFiles?: Record<string, string>): ExtensionI18nBundles {
  const bundles: ExtensionI18nBundles = {};
  if (!i18nFiles) return bundles;

  for (const [localeKey, rawJson] of Object.entries(i18nFiles)) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        const dict: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string') dict[k] = v;
        }
        bundles[localeKey as LocaleCode] = dict;
      }
    } catch {
      // Ignore malformed locale file
    }
  }
  return bundles;
}

function resolveNlsValue(
  value: unknown,
  bundles: ExtensionI18nBundles,
  fallback: LocalizedText = '',
): LocalizedText {
  if (typeof value === 'string') {
    const match = /^%(.+)%$/.exec(value.trim());
    if (match) {
      const key = match[1];
      const map: Partial<Record<LocaleCode, string>> = {};
      for (const [loc, dict] of Object.entries(bundles)) {
        if (dict && typeof dict[key] === 'string') {
          map[loc as LocaleCode] = dict[key];
        }
      }
      if (Object.keys(map).length > 0) return map;
    }
    return value;
  }
  if (value && typeof value === 'object') {
    return value as LocalizedText;
  }
  return fallback;
}

function deriveExtensionName(rawId: string, folderName: string, author: string): string {
  const authorSuffix = `.${author}`;
  if (folderName) {
    return folderName.endsWith(authorSuffix)
      ? folderName.slice(0, -authorSuffix.length)
      : folderName;
  }
  return rawId.endsWith(authorSuffix) ? rawId.slice(0, -authorSuffix.length) : rawId;
}

/**
 * Parses an extension manifest from dev `./extensions/{name}/manifest.json` or installed
 * `<obox>/extensions/{name}.obox` / `~/obox/extensions/{name}.{author}`.
 *
 * Classification rule:
 * - `author === "obox"` => System Extension (packaged into `<obox>/extensions/{name}.obox`)
 * - `author !== "obox"` => User Extension (installed into `~/obox/extensions/{name}.{author}`)
 */
export function parseExtensionManifest(
  manifestRaw: string,
  options: {
    folderName?: string;
    extensionDir?: string;
    entryFiles?: Record<string, string>;
    i18nFiles?: Record<string, string>;
    entryBaseUrl?: string;
    defaultSource?: ExtensionSource;
  } = {},
): ExtensionManifest {
  const {
    folderName = '',
    extensionDir,
    entryFiles = {},
    i18nFiles,
    entryBaseUrl,
    defaultSource = 'dynamic',
  } = options;
  const raw = JSON.parse(manifestRaw) as Record<string, unknown>;
  const i18nBundles = parseI18nBundles(i18nFiles);

  if (!raw || typeof raw !== 'object') {
    throw new Error('Manifest root must be a JSON object.');
  }

  const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!rawId) {
    throw new Error('Manifest is missing required field "id".');
  }

  if (!raw.name || (typeof raw.name !== 'string' && typeof raw.name !== 'object')) {
    throw new Error('Manifest is missing required field "name".');
  }

  const author =
    typeof raw.author === 'string' && raw.author.trim()
      ? raw.author.trim()
      : rawId.includes('.')
        ? rawId.split('.').pop() || 'community'
        : 'community';
  const publisher = typeof raw.publisher === 'string' ? raw.publisher : author;

  // Author === "obox" is the canonical rule for System Extensions; all others are User Extensions
  const isSystem = author.toLowerCase() === 'obox';
  const locked = isSystem && Boolean(raw.locked);

  const extensionName = deriveExtensionName(rawId, folderName, author);
  const installedFolderName = `${extensionName}.${author}`;
  const id = rawId.includes('.') ? rawId : installedFolderName;
  const installPath = isSystem
    ? `<obox>/extensions/${installedFolderName}`
    : `~/obox/extensions/${installedFolderName}`;

  const source: ExtensionSource = isSystem
    ? 'system'
    : raw.source === 'user' || raw.source === 'dynamic'
      ? (raw.source as ExtensionSource)
      : defaultSource;

  const category: ExtensionCategory =
    typeof raw.category === 'string' && VALID_CATEGORIES.has(raw.category as ExtensionCategory)
      ? (raw.category as ExtensionCategory)
      : isSystem
        ? 'system'
        : 'custom';

  const name = resolveNlsValue(raw.name, i18nBundles, id);
  const description = resolveNlsValue(raw.description, i18nBundles, '');
  const resolvedFolder = folderName || extensionName;

  const rawContributes = (raw.contributes && typeof raw.contributes === 'object'
    ? raw.contributes
    : {}) as Record<string, unknown>;

  // 1. Activity Bar icons
  const activityBar: ActivityBarContribution[] = Array.isArray(rawContributes.activityBar)
    ? rawContributes.activityBar
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item, idx): ActivityBarContribution => ({
          id: typeof item.id === 'string' ? item.id : `${id}.nav.${idx}`,
          title: resolveNlsValue(item.title, i18nBundles, name),
          icon: typeof item.icon === 'string' ? item.icon : 'Puzzle',
          order: typeof item.order === 'number' ? item.order : 50 + idx,
          position: item.position === 'bottom' ? 'bottom' : 'top',
          actionType: item.actionType === 'view' ? 'view' : 'app',
          targetId: typeof item.targetId === 'string' ? item.targetId : '',
        }))
        .filter((item) => Boolean(item.targetId))
    : [];

  // 2. Workbench Views (used by system extensions: apps.obox, extensions.obox, settings.obox)
  const views: ViewContribution[] = Array.isArray(rawContributes.views)
    ? rawContributes.views
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item): ViewContribution => {
          const entry = typeof item.entry === 'string' ? item.entry : undefined;
          return {
            id: typeof item.id === 'string' ? item.id : id,
            title: resolveNlsValue(item.title, i18nBundles, name),
            entry,
            component: resolveExtensionViewComponent(resolvedFolder, entry),
          };
        })
    : [];

  // 2b. Commands (VS Code-style contributes.commands)
  const commands = Array.isArray(rawContributes.commands)
    ? rawContributes.commands
        .filter((item): item is Record<string, unknown> =>
          Boolean(item && typeof item === 'object' && typeof item.command === 'string'),
        )
        .map((item) => ({
          command: String(item.command),
          title: resolveNlsValue(item.title, i18nBundles, String(item.command)),
          category: item.category ? resolveNlsValue(item.category, i18nBundles) : undefined,
          icon: typeof item.icon === 'string' ? item.icon : undefined,
        }))
    : [];

  // 3. Status Bar widgets
  const statusBar: StatusBarContribution[] = Array.isArray(rawContributes.statusBar)
    ? rawContributes.statusBar
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item, idx): StatusBarContribution => {
          const widgetEntry = typeof item.widgetEntry === 'string' ? item.widgetEntry : undefined;
          return {
            id: typeof item.id === 'string' ? item.id : `${id}.status.${idx}`,
            alignment: item.alignment === 'left' ? 'left' : 'right',
            priority: typeof item.priority === 'number' ? item.priority : 20,
            icon: typeof item.icon === 'string' ? item.icon : undefined,
            text: resolveNlsValue(item.text, i18nBundles, id),
            tooltip: item.tooltip ? resolveNlsValue(item.tooltip, i18nBundles) : undefined,
            widgetEntry,
            render: resolveExtensionStatusWidget(resolvedFolder, widgetEntry) ??
              installedComponent<{ onAction?: () => void }>(id, widgetEntry, entryFiles, 'StatusBarWidget'),
            command: typeof item.command === 'string' ? item.command : undefined,
            commandArg: typeof item.commandArg === 'string' ? item.commandArg : undefined,
            commandArgs: Array.isArray(item.commandArgs) ? item.commandArgs : undefined,
          };
        })
    : [];

  // 4. Micro-Frontend Apps (React module entry OR Vite-compiled dist / sandboxed HTML / remoteUrl)
  const apps: AppContribution[] = Array.isArray(rawContributes.apps)
    ? rawContributes.apps
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item, idx): AppContribution => {
          const entry = typeof item.entry === 'string' ? item.entry : undefined;
          let entryPathRaw = entry;
          let entrySuffix = '';
          if (entry) {
            const cutIdx = entry.search(/[?#]/);
            if (cutIdx >= 0) {
              entryPathRaw = entry.slice(0, cutIdx);
              entrySuffix = entry.slice(cutIdx);
            }
          }
          const entryClean = entryPathRaw?.replace(/^\.\//, '').replace(/\/+$/, '');
          const isReactModule = Boolean(entryClean && entryClean.endsWith('.tsx'));
          const component = isReactModule
            ? resolveExtensionAppComponent(resolvedFolder, entryClean) ??
              installedComponent<MicroAppProps>(id, entryClean, entryFiles)
            : undefined;

          // Support both file entries (`dist/index.html`, `index.html`) and directory entries (`dist`, `dist/`)
          const normalizedHtmlEntry = !isReactModule && entryClean
            ? /\.(html?|xhtml)$/i.test(entryClean)
              ? entryClean
              : `${entryClean}/index.html`
            : undefined;

          const hasEntryFile = (rel: string | undefined): boolean =>
            Boolean(rel && Object.prototype.hasOwnProperty.call(entryFiles, rel));

          // Resolve localBundleUrl when running in Electron with the loopback extension asset server.
          // Vite-compiled bundles (e.g. `dist/index.html` with `<script type="module" src="./assets/...">`
          // and `<link rel="stylesheet" href="./assets/...">`) load all JS/CSS/fonts/images automatically.
          const remoteUrl = typeof item.remoteUrl === 'string' ? item.remoteUrl : undefined;
          let localBundleUrl: string | undefined;
          if (!isReactModule && !remoteUrl && entryBaseUrl) {
            const candidateEntry =
              normalizedHtmlEntry && hasEntryFile(normalizedHtmlEntry)
                ? normalizedHtmlEntry
                : normalizedHtmlEntry && entryClean
                  ? normalizedHtmlEntry
                  : hasEntryFile('dist/index.html')
                    ? 'dist/index.html'
                    : hasEntryFile('index.html')
                      ? 'index.html'
                      : undefined;
            if (candidateEntry) {
              const encodedRel = candidateEntry
                .split('/')
                .map((seg) => encodeURIComponent(seg))
                .join('/');
              localBundleUrl = `${entryBaseUrl.replace(/\/+$/, '')}/${encodedRel}${entrySuffix}`;
            }
          }

          // When served via loopback `localBundleUrl`, omit duplicate inlineHtml from renderer RAM
          const resolvedHtml =
            !isReactModule && !localBundleUrl
              ? (normalizedHtmlEntry && entryFiles[normalizedHtmlEntry]) ||
                (entryClean && entryFiles[entryClean]) ||
                (typeof item.inlineHtml === 'string' ? item.inlineHtml : undefined) ||
                entryFiles['dist/index.html'] ||
                entryFiles['index.html']
              : undefined;

          return {
            id: typeof item.id === 'string' ? item.id : `${id}.app.${idx}`,
            name: resolveNlsValue(item.name, i18nBundles, name),
            shortDescription: resolveNlsValue(item.shortDescription, i18nBundles, description),
            icon: typeof item.icon === 'string' ? item.icon : typeof raw.icon === 'string' ? raw.icon : 'AppWindow',
            category,
            defaultLaunchMode:
              item.defaultLaunchMode === 'window' ||
              item.defaultLaunchMode === 'modal' ||
              item.defaultLaunchMode === 'embedded'
                ? item.defaultLaunchMode
                : undefined,
            defaultSize:
              item.defaultSize &&
              typeof item.defaultSize === 'object' &&
              typeof (item.defaultSize as { width?: unknown }).width === 'number' &&
              typeof (item.defaultSize as { height?: unknown }).height === 'number'
                ? (item.defaultSize as { width: number; height: number })
                : { width: 760, height: 520 },
            entry,
            component,
            remoteUrl,
            localBundleUrl,
            inlineHtml: resolvedHtml || undefined,
            i18nBundles: Object.keys(i18nBundles).length > 0 ? i18nBundles : undefined,
            extensionId: id,
            hidden: Boolean(item.hidden),
          };
        })
    : [];

  // 5. Themes
  const themes: ThemeContribution[] = Array.isArray(rawContributes.themes)
    ? rawContributes.themes
        .filter((item): item is Record<string, unknown> =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              item.tokens &&
              typeof item.tokens === 'object',
          ),
        )
        .map((item): ThemeContribution => ({
          id: String(item.id),
          label: resolveNlsValue(item.label, i18nBundles, String(item.id)),
          description: item.description ? resolveNlsValue(item.description, i18nBundles) : undefined,
          type: item.type === 'light' ? 'light' : 'dark',
          glass: Boolean(item.glass),
          ...(typeof item.glassDynamic === 'boolean' ? { glassDynamic: item.glassDynamic } : {}),
          ...(typeof item.glassAdaptive === 'boolean' ? { glassAdaptive: item.glassAdaptive } : {}),
          ...(item.adaptiveTokens && typeof item.adaptiveTokens === 'object'
            ? { adaptiveTokens: item.adaptiveTokens as ThemeContribution['adaptiveTokens'] }
            : {}),
          tokens: item.tokens as ThemeContribution['tokens'],
        }))
    : [];

  // 6. Settings Schemas
  const settingsSchemas = Array.isArray(rawContributes.settings)
    ? rawContributes.settings
        .filter((item): item is Record<string, unknown> =>
          Boolean(item && typeof item === 'object' && typeof item.key === 'string'),
        )
        .map((item) => ({
          key: String(item.key),
          section:
            item.section === 'appearance' ||
            item.section === 'localization' ||
            item.section === 'windows' ||
            item.section === 'web' ||
            item.section === 'extensions'
              ? (item.section as 'appearance' | 'localization' | 'windows' | 'web' | 'extensions')
              : ('extensions' as const),
          title: resolveNlsValue(item.title, i18nBundles, String(item.key)),
          description: resolveNlsValue(item.description, i18nBundles, ''),
          type:
            item.type === 'boolean' ||
            item.type === 'number' ||
            item.type === 'select' ||
            item.type === 'string' ||
            item.type === 'color' ||
            item.type === 'directory' ||
            item.type === 'timeList'
              ? (item.type as
                  | 'boolean'
                  | 'number'
                  | 'select'
                  | 'string'
                  | 'color'
                  | 'directory'
                  | 'timeList')
              : ('string' as const),
          defaultValue:
            typeof item.defaultValue === 'boolean' ||
            typeof item.defaultValue === 'number' ||
            typeof item.defaultValue === 'string'
              ? item.defaultValue
              : '',
          options: Array.isArray(item.options)
            ? item.options
                .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
                .map((o) => ({
                  value: String(o.value ?? ''),
                  label: resolveNlsValue(o.label, i18nBundles, String(o.value ?? '')),
                }))
            : undefined,
          min: typeof item.min === 'number' && Number.isFinite(item.min) ? item.min : undefined,
          max: typeof item.max === 'number' && Number.isFinite(item.max) ? item.max : undefined,
          step: typeof item.step === 'number' && Number.isFinite(item.step) ? item.step : undefined,
          placeholder: item.placeholder ? resolveNlsValue(item.placeholder, i18nBundles) : undefined,
          readOnly: item.readOnly === true ? true : undefined,
        }))
    : [];

  // 7. Search Providers (pluggable search bar extensions)
  const searchProviders: SearchProviderContribution[] = Array.isArray(rawContributes.searchProviders)
    ? rawContributes.searchProviders
        .filter((item): item is Record<string, unknown> =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              typeof item.searchCommand === 'string',
          ),
        )
        .map((item) => ({
          id: String(item.id),
          title: resolveNlsValue(item.title, i18nBundles, name),
          placeholder: item.placeholder ? resolveNlsValue(item.placeholder, i18nBundles) : undefined,
          searchCommand: String(item.searchCommand),
          openCommand: typeof item.openCommand === 'string' ? item.openCommand : undefined,
          revealCommand: typeof item.revealCommand === 'string' ? item.revealCommand : undefined,
          statusCommand: typeof item.statusCommand === 'string' ? item.statusCommand : undefined,
          incrementalCommand:
            typeof item.incrementalCommand === 'string' ? item.incrementalCommand : undefined,
          rebuildCommand: typeof item.rebuildCommand === 'string' ? item.rebuildCommand : undefined,
          priority: typeof item.priority === 'number' ? item.priority : 10,
          extensionId: id,
        }))
    : [];

  const rawRuntime = typeof raw.runtime === 'string' ? raw.runtime.trim().toLowerCase() : '';
  const runtime: ExtensionRuntime | undefined =
    rawRuntime === 'rust' || rawRuntime === 'python' || rawRuntime === 'ts' || rawRuntime === 'js'
      ? (rawRuntime as ExtensionRuntime)
      : undefined;
  const target = typeof raw.target === 'string' && raw.target.trim() ? raw.target.trim() : undefined;
  const targets = Array.isArray(raw.targets)
    ? raw.targets.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : undefined;
  const rawPlatforms = Array.isArray(raw.platforms)
    ? raw.platforms
    : Array.isArray(raw.os)
      ? raw.os
      : [];
  const platforms = rawPlatforms
    .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    .map((p) => p.trim().toLowerCase());

  const mainField = typeof raw.main === 'string' && raw.main.trim() ? raw.main.trim() : undefined;
  const cleanedMain = mainField?.replace(/^\.\//, '');
  let lifecycleScriptPath: string | undefined;
  let lifecycleScript: string | undefined;
  if (runtime !== 'rust' && runtime !== 'python') {
    const jsCandidates = [
      ...(cleanedMain && /\.(js|cjs|mjs)$/i.test(cleanedMain) ? [cleanedMain] : []),
      'extensions.js',
      'extension.js',
    ];
    for (const candidate of jsCandidates) {
      if (typeof entryFiles[candidate] === 'string') {
        lifecycleScriptPath = candidate;
        lifecycleScript = entryFiles[candidate];
        break;
      }
    }
  }

  return {
    id,
    extensionName,
    name,
    author,
    publisher,
    version: typeof raw.version === 'string' ? raw.version : '1.0.0',
    description,
    icon: typeof raw.icon === 'string' ? raw.icon : 'Puzzle',
    category,
    source,
    runtime,
    target,
    targets: targets && targets.length > 0 ? targets : undefined,
    platforms: platforms.length > 0 ? platforms : undefined,
    main: mainField ?? lifecycleScriptPath,
    lifecycleScript,
    lifecycleScriptPath,
    defaultInstalled: typeof raw.defaultInstalled === 'boolean' ? raw.defaultInstalled : undefined,
    folderName: resolvedFolder,
    extensionDir,
    installPath,
    system: isSystem,
    locked,
    requiresRestart: raw.requiresRestart === true ? true : undefined,
    i18nBundles: Object.keys(i18nBundles).length > 0 ? i18nBundles : undefined,
    contributes: {
      activityBar: activityBar.length > 0 ? activityBar : undefined,
      views: views.length > 0 ? views : undefined,
      commands: commands.length > 0 ? commands : undefined,
      statusBar: statusBar.length > 0 ? statusBar : undefined,
      apps: apps.length > 0 ? apps : undefined,
      themes: themes.length > 0 ? themes : undefined,
      settings: settingsSchemas.length > 0 ? settingsSchemas : undefined,
      searchProviders: searchProviders.length > 0 ? searchProviders : undefined,
    },
  };
}

export function parseScannedExtensions(entries: RawExtensionScanEntry[]): ParsedExtensionBundle {
  const manifests: ExtensionManifest[] = [];
  const diagnostics: ExtensionLoadDiagnostic[] = [];

  for (const entry of entries) {
    if (entry.error) {
      diagnostics.push({
        folderName: entry.folderName,
        extensionDir: entry.extensionDir,
        manifestPath: entry.manifestPath,
        status: 'error',
        error: entry.error,
      });
      continue;
    }

    try {
      const manifest = parseExtensionManifest(entry.manifestRaw, {
        folderName: entry.folderName,
        extensionDir: entry.extensionDir,
        entryFiles: entry.entryFiles,
        i18nFiles: entry.i18nFiles,
        entryBaseUrl: entry.entryBaseUrl,
        defaultSource: entry.origin === 'system' ? 'system' : 'dynamic',
      });
      manifests.push(manifest);
      diagnostics.push({
        folderName: entry.folderName,
        extensionDir: entry.extensionDir,
        manifestPath: entry.manifestPath,
        status: 'loaded',
        extensionId: manifest.id,
        author: manifest.author,
        isSystem: manifest.system,
        installPath: manifest.installPath,
        counts: {
          activityBar: manifest.contributes.activityBar?.length ?? 0,
          views: manifest.contributes.views?.length ?? 0,
          statusBar: manifest.contributes.statusBar?.length ?? 0,
          apps: manifest.contributes.apps?.length ?? 0,
          themes: manifest.contributes.themes?.length ?? 0,
        },
      });
    } catch (err) {
      diagnostics.push({
        folderName: entry.folderName,
        extensionDir: entry.extensionDir,
        manifestPath: entry.manifestPath,
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Sort: locked core system extensions -> other obox system extensions -> user extensions
  manifests.sort((a, b) => {
    if (a.locked && !b.locked) return -1;
    if (!a.locked && b.locked) return 1;
    if (a.system && !b.system) return -1;
    if (!a.system && b.system) return 1;
    return a.id.localeCompare(b.id);
  });

  return { manifests, diagnostics };
}

export async function readExtensionsFromFileList(files: FileList): Promise<RawExtensionScanEntry[]> {
  const groups = new Map<string, { file: File; relSegments: string[] }[]>();

  for (const file of Array.from(files)) {
    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const segments = relPath.split('/').filter(Boolean);
    if (segments.length < 2) continue;

    const folderKey = segments.length >= 3 ? segments[1] : segments[0];
    const innerSegments = segments.length >= 3 ? segments.slice(2) : segments.slice(1);
    const list = groups.get(folderKey) ?? [];
    list.push({ file, relSegments: innerSegments });
    groups.set(folderKey, list);
  }

  const entries: RawExtensionScanEntry[] = [];

  for (const [folderName, folderItems] of groups.entries()) {
    const manifestEntry = folderItems.find(
      (item) =>
        item.relSegments.length === 1 &&
        (item.file.name === 'manifest.json' || item.file.name === 'extension.json'),
    );
    if (!manifestEntry) continue;

    try {
      const manifestRaw = await manifestEntry.file.text();
      const entryFiles: Record<string, string> = {};
      const i18nFiles: Record<string, string> = {};

      for (const item of folderItems) {
        if (
          item.file.name.endsWith('.html') ||
          item.file.name.endsWith('.htm') ||
          item.file.name.endsWith('.js') ||
          item.file.name.endsWith('.cjs') ||
          item.file.name.endsWith('.mjs')
        ) {
          entryFiles[item.relSegments.join('/')] = await item.file.text();
        } else if (
          item.relSegments.length === 2 &&
          item.relSegments[0] === 'i18n' &&
          item.file.name.endsWith('.json')
        ) {
          const localeKey = item.file.name.replace(/\.json$/i, '');
          i18nFiles[localeKey] = await item.file.text();
        }
      }

      entries.push({
        folderName,
        extensionDir: `./extensions/${folderName}`,
        manifestPath: `./extensions/${folderName}/${manifestEntry.file.name}`,
        manifestRaw,
        entryFiles,
        i18nFiles,
        origin: 'user',
      });
    } catch (err) {
      entries.push({
        folderName,
        extensionDir: `./extensions/${folderName}`,
        manifestPath: `./extensions/${folderName}/${manifestEntry.file.name}`,
        manifestRaw: '',
        entryFiles: {},
        i18nFiles: {},
        origin: 'user',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return entries;
}
