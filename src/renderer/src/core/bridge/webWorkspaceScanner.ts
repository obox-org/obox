import type { RawExtensionScanEntry } from '../../../../preload/index.d';

function collectPrefixedFiles(
  modules: Record<string, string>,
  prefix: string,
  transformKey?: (relative: string) => string,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [fullPath, content] of Object.entries(modules)) {
    if (!fullPath.startsWith(prefix)) continue;
    const relative = fullPath.slice(prefix.length);
    result[transformKey ? transformKey(relative) : relative] = content;
  }
  return result;
}

function detectExtensionOrigin(manifestRaw: string): 'system' | 'user' {
  try {
    const parsed = JSON.parse(manifestRaw) as { author?: string };
    return (parsed.author || '').trim().toLowerCase() === 'obox' ? 'system' : 'user';
  } catch {
    return 'user';
  }
}

function normalizeGlobKeys(raw: Record<string, string>): Record<string, string> {
  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    const markerIdx = key.indexOf('/extensions/');
    const canonical = markerIdx >= 0 ? key.slice(markerIdx) : key;
    normalized[canonical] = value;
  }
  return normalized;
}

/**
 * Scans `/extensions/{name}/` in Vite web preview runtime without touching obox core.
 */
export function scanWorkspaceExtensionsDirectory(): RawExtensionScanEntry[] {
  const manifestModules = normalizeGlobKeys(
    import.meta.glob('../../../../../extensions/*/manifest.json', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>,
  );

  const htmlModules = normalizeGlobKeys(
    import.meta.glob('../../../../../extensions/*/**/*.html', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>,
  );

  const lifecycleJsModules = normalizeGlobKeys(
    import.meta.glob('../../../../../extensions/*/{extensions,extension}.js', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>,
  );

  const i18nModules = normalizeGlobKeys(
    import.meta.glob('../../../../../extensions/*/i18n/*.json', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>,
  );

  return Object.entries(manifestModules)
    .filter(([, manifestRaw]) => {
      try {
        const parsed = JSON.parse(manifestRaw) as { runtime?: string; defaultInstalled?: boolean };
        const rt = (parsed.runtime || '').toLowerCase();
        if (rt === 'rust' || rt === 'python') return false;
        if (parsed.defaultInstalled === false) return false;
        return true;
      } catch {
        return true;
      }
    })
    .map(([manifestPath, manifestRaw]) => {
      const folderName = manifestPath.split('/').filter(Boolean)[1] ?? 'unknown';
      const extensionDir = `/extensions/${folderName}`;
      return {
        folderName,
        extensionDir,
        manifestPath,
        manifestRaw,
        entryFiles: {
          ...collectPrefixedFiles(htmlModules, `${extensionDir}/`),
          ...collectPrefixedFiles(lifecycleJsModules, `${extensionDir}/`),
        },
        i18nFiles: collectPrefixedFiles(i18nModules, `${extensionDir}/i18n/`, (rel) =>
          rel.replace(/\.json$/i, ''),
        ),
        origin: detectExtensionOrigin(manifestRaw),
      };
    });
}
