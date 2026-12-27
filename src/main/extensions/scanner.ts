import fs from 'node:fs';
import path from 'node:path';
import { getOboxNativeAddon } from '../native/oboxNative';
import type { ElectronModule, RawScannedExtensionEntry } from '../types';

export function sanitizeSegment(segment: string): string {
  return segment.replace(/[^a-zA-Z0-9._-]/g, '');
}

export function resolveSystemExtensionsDir(app: ElectronModule['app']): string {
  if (!app.isPackaged) {
    return path.resolve(process.cwd(), 'extensions');
  }

  const exeDir = path.dirname(app.getPath('exe'));
  const installExtensionsDir =
    process.platform === 'darwin'
      ? path.resolve(exeDir, '..', 'extensions')
      : path.join(exeDir, 'extensions');

  if (fs.existsSync(installExtensionsDir)) {
    return installExtensionsDir;
  }

  const electronProcess = process as NodeJS.Process & { resourcesPath?: string };
  if (electronProcess.resourcesPath) {
    const resourcesExtensionsDir = path.join(electronProcess.resourcesPath, 'extensions');
    if (fs.existsSync(resourcesExtensionsDir)) {
      return resourcesExtensionsDir;
    }
  }

  return installExtensionsDir;
}

// The legacy multi-file TSX app imports two siblings absent from the manifest.
function withLegacyImports(dir: string, files: Record<string, string>) {
  if (!files['src/MatplotlibStudioApp.tsx']) return files;
  try {
    const root = fs.realpathSync(dir);
    for (const key of ['src/chartPresets.ts', 'src/MatplotlibToolbar.tsx']) {
      const file = fs.realpathSync(path.join(root, key));
      if (!file.startsWith(root + path.sep)) continue;
      const stat = fs.statSync(file);
      if (stat.isFile() && stat.size <= 256 * 1024) files[key] = fs.readFileSync(file, 'utf8');
    }
  } catch {
    // Incomplete packages fail verification when opened.
  }
  return files;
}

function normalizeNativeScannedEntries(
  entries: RawScannedExtensionEntry[],
): RawScannedExtensionEntry[] {
  return entries.map((entry) => {
    const legacy = entry as RawScannedExtensionEntry & { i18NFiles?: Record<string, string> };
    return {
      ...entry,
      entryFiles: withLegacyImports(entry.extensionDir, entry.entryFiles ?? {}),
      i18nFiles: entry.i18nFiles ?? legacy.i18NFiles ?? {},
    };
  });
}

export function scanExtensionsDirectoryOnDisk(
  targetDir: string,
  defaultOrigin: 'system' | 'user' = 'system',
): RawScannedExtensionEntry[] {
  const native = getOboxNativeAddon();
  if (native) {
    try {
      return normalizeNativeScannedEntries(native.scanExtensionsDir(targetDir, defaultOrigin));
    } catch {
      // Fall through to pure JS scanner on unexpected native error
    }
  }

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
    return [];
  }

  const results: RawScannedExtensionEntry[] = [];
  const entries = fs.readdirSync(targetDir, { withFileTypes: true });

  for (const dirent of entries) {
    if (!dirent.isDirectory() || dirent.name.startsWith('.')) continue;

    const extensionDir = path.join(targetDir, dirent.name);
    const manifestPath = fs.existsSync(path.join(extensionDir, 'manifest.json'))
      ? path.join(extensionDir, 'manifest.json')
      : path.join(extensionDir, 'extension.json');

    if (!fs.existsSync(manifestPath)) continue;

    try {
      const manifestRaw = fs.readFileSync(manifestPath, 'utf-8');
      const entryFiles: Record<string, string> = {};
      const i18nFiles: Record<string, string> = {};

      const parsed = JSON.parse(manifestRaw) as {
        author?: string;
        runtime?: string;
        main?: string;
        contributes?: { apps?: Array<{ entry?: string }> };
      };

      const author = typeof parsed.author === 'string' ? parsed.author.trim().toLowerCase() : '';
      const resolvedOrigin: 'system' | 'user' =
        author === 'obox' ? 'system' : author ? 'user' : defaultOrigin;

      const resolvedExtDir = path.resolve(extensionDir);
      for (const appDef of parsed?.contributes?.apps ?? []) {
        if (typeof appDef.entry === 'string' && appDef.entry.trim()) {
          const cleanedEntry = appDef.entry
            .trim()
            .split(/[?#]/)[0]
            .replace(/^\.\//, '')
            .replace(/\/+$/, '');
          if (!cleanedEntry) continue;
          const resolvedEntry = path.resolve(resolvedExtDir, cleanedEntry);
          if (resolvedEntry.startsWith(`${resolvedExtDir}${path.sep}`) && fs.existsSync(resolvedEntry)) {
            const st = fs.statSync(resolvedEntry);
            if (st.isFile()) {
              entryFiles[cleanedEntry] = fs.readFileSync(resolvedEntry, 'utf-8');
            } else if (st.isDirectory()) {
              const dirIndex = path.join(resolvedEntry, 'index.html');
              if (fs.existsSync(dirIndex) && fs.statSync(dirIndex).isFile()) {
                entryFiles[`${cleanedEntry}/index.html`] = fs.readFileSync(dirIndex, 'utf-8');
              }
            }
          }
        }
      }

      const defaultDistIndex = path.join(resolvedExtDir, 'dist', 'index.html');
      if (
        !entryFiles['dist/index.html'] &&
        fs.existsSync(defaultDistIndex) &&
        fs.statSync(defaultDistIndex).isFile()
      ) {
        entryFiles['dist/index.html'] = fs.readFileSync(defaultDistIndex, 'utf-8');
      }

      const defaultIndex = path.join(resolvedExtDir, 'index.html');
      if (!entryFiles['index.html'] && fs.existsSync(defaultIndex) && fs.statSync(defaultIndex).isFile()) {
        entryFiles['index.html'] = fs.readFileSync(defaultIndex, 'utf-8');
      }

      const runtime = typeof parsed.runtime === 'string' ? parsed.runtime.trim().toLowerCase() : '';
      // Load VS Code-style JS lifecycle entrypoint only for JS/TS extensions;
      // Rust/Python extensions export `activate` and `deactivate` directly inside index.dll/.so/.dylib/.rlib/.pyd.
      if (runtime !== 'rust' && runtime !== 'python') {
        const jsCandidates: string[] = [];
        if (typeof parsed.main === 'string' && parsed.main.trim()) {
          const cleanedMain = parsed.main.trim().replace(/^\.\//, '');
          if (/\.(js|cjs|mjs)$/i.test(cleanedMain)) {
            jsCandidates.push(cleanedMain);
          }
        }
        jsCandidates.push('extensions.js', 'extension.js');
        for (const relJs of jsCandidates) {
          if (entryFiles[relJs]) continue;
          const resolvedJs = path.resolve(resolvedExtDir, relJs);
          if (
            resolvedJs.startsWith(`${resolvedExtDir}${path.sep}`) &&
            fs.existsSync(resolvedJs) &&
            fs.statSync(resolvedJs).isFile()
          ) {
            entryFiles[relJs] = fs.readFileSync(resolvedJs, 'utf-8');
          }
        }
      }

      const i18nDir = path.join(extensionDir, 'i18n');
      if (fs.existsSync(i18nDir)) {
        for (const langFile of fs.readdirSync(i18nDir)) {
          if (langFile.endsWith('.json')) {
            const localeKey = langFile.replace(/\.json$/i, '');
            i18nFiles[localeKey] = fs.readFileSync(path.join(i18nDir, langFile), 'utf-8');
          }
        }
      }

      results.push({
        folderName: dirent.name,
        extensionDir,
        manifestPath,
        manifestRaw,
        entryFiles: withLegacyImports(extensionDir, entryFiles),
        i18nFiles,
        origin: resolvedOrigin,
      });
    } catch (err) {
      results.push({
        folderName: dirent.name,
        extensionDir,
        manifestPath,
        manifestRaw: '',
        entryFiles: {},
        i18nFiles: {},
        origin: defaultOrigin,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return results;
}

/**
 * Non-blocking extension directory scanner using Rust NAPI `AsyncTask` + Rayon when available.
 */
export async function scanExtensionsDirectoryOnDiskAsync(
  targetDir: string,
  defaultOrigin: 'system' | 'user' = 'system',
): Promise<RawScannedExtensionEntry[]> {
  const native = getOboxNativeAddon();
  if (native && typeof native.scanExtensionsDirAsync === 'function') {
    try {
      return normalizeNativeScannedEntries(
        await native.scanExtensionsDirAsync(targetDir, defaultOrigin),
      );
    } catch {
      // Fall back to sync/JS scanner on unexpected native error
    }
  }
  return scanExtensionsDirectoryOnDisk(targetDir, defaultOrigin);
}

export function installUserExtensionToDisk(
  userExtensionsDir: string,
  payload: {
    extensionName?: string;
    author?: string;
    manifestRaw?: string;
    entryFiles?: Record<string, string>;
    i18nFiles?: Record<string, string>;
  },
): { ok: true; installedDir: string; folderName: string } | { ok: false; error: string } {
  const extName = sanitizeSegment(payload.extensionName || '');
  const author = sanitizeSegment(payload.author || '');
  if (!extName || !author || typeof payload.manifestRaw !== 'string') {
    return { ok: false, error: 'Invalid extensionName, author, or manifestRaw.' };
  }
  if (author.toLowerCase() === 'obox') {
    return {
      ok: false,
      error: '禁止安装系统扩展：author 为 "obox" 的扩展仅允许随安装包内置于系统扩展目录。',
    };
  }

  try {
    const parsed = JSON.parse(payload.manifestRaw) as Record<string, unknown>;
    const manifestAuthor = typeof parsed.author === 'string' ? parsed.author.trim().toLowerCase() : '';
    const manifestId = typeof parsed.id === 'string' ? parsed.id.trim().toLowerCase() : '';
    if (
      manifestAuthor === 'obox' ||
      manifestId.endsWith('.obox') ||
      parsed.system === true ||
      parsed.locked === true ||
      String(parsed.source || '').toLowerCase() === 'system'
    ) {
      return {
        ok: false,
        error: '禁止安装系统扩展：仅允许安装用户扩展至 ~/obox/extensions 目录。',
      };
    }
  } catch {
    return { ok: false, error: '无效的 manifest.json 内容。' };
  }

  const installedFolderName = `${extName}.${author}`;
  const resolvedUserDir = path.resolve(userExtensionsDir);
  const targetDir = path.resolve(resolvedUserDir, installedFolderName);
  if (targetDir === resolvedUserDir || !targetDir.startsWith(`${resolvedUserDir}${path.sep}`)) {
    return { ok: false, error: 'Invalid target installation path.' };
  }

  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, 'manifest.json'), payload.manifestRaw, 'utf-8');

  for (const [relFile, content] of Object.entries(payload.entryFiles ?? {})) {
    const dest = path.resolve(targetDir, relFile);
    if (dest.startsWith(targetDir)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, content, 'utf-8');
    }
  }

  const i18nEntries = Object.entries(payload.i18nFiles ?? {});
  if (i18nEntries.length > 0) {
    const i18nDir = path.join(targetDir, 'i18n');
    fs.mkdirSync(i18nDir, { recursive: true });
    for (const [locale, content] of i18nEntries) {
      const safeLocale = sanitizeSegment(locale);
      if (safeLocale) {
        fs.writeFileSync(path.join(i18nDir, `${safeLocale}.json`), content, 'utf-8');
      }
    }
  }

  return { ok: true, installedDir: targetDir, folderName: installedFolderName };
}
