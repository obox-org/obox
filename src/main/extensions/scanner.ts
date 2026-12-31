import fs from 'node:fs';
import fsp from 'node:fs/promises';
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

// ============================================================================
// In-Memory Signature-Keyed Scan Cache + In-Flight Deduplication
// ============================================================================

interface CachedDirectoryScan {
  signature: string;
  entries: RawScannedExtensionEntry[];
}

const directoryScanCache = new Map<string, CachedDirectoryScan>();
const inFlightDirectoryScans = new Map<string, Promise<RawScannedExtensionEntry[]>>();

export function invalidateExtensionScanCache(targetDir?: string): void {
  if (!targetDir) {
    directoryScanCache.clear();
    return;
  }
  const resolved = path.resolve(targetDir);
  for (const key of Array.from(directoryScanCache.keys())) {
    if (key.startsWith(`${resolved}::`)) {
      directoryScanCache.delete(key);
    }
  }
}

async function safeStat(filePath: string): Promise<fs.Stats | null> {
  try {
    return await fsp.stat(filePath);
  } catch {
    return null;
  }
}

/**
 * Computes a fast async directory fingerprint using directory entries and mtimes of
 * key extension metadata/entrypoint files. Avoids re-reading unchanged extension payloads.
 */
async function computeDirectoryScanSignatureAsync(targetDir: string): Promise<string> {
  let dirents: fs.Dirent[];
  try {
    dirents = await fsp.readdir(targetDir, { withFileTypes: true });
  } catch {
    return 'missing';
  }

  const folderNames = dirents
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name)
    .sort();

  if (folderNames.length === 0) return 'empty';

  const parts = await Promise.all(
    folderNames.map(async (folder) => {
      const extDir = path.join(targetDir, folder);
      const [m1, m2, js1, js2, dHtml, rHtml, i18nStat] = await Promise.all([
        safeStat(path.join(extDir, 'manifest.json')),
        safeStat(path.join(extDir, 'extension.json')),
        safeStat(path.join(extDir, 'extensions.js')),
        safeStat(path.join(extDir, 'extension.js')),
        safeStat(path.join(extDir, 'dist', 'index.html')),
        safeStat(path.join(extDir, 'index.html')),
        safeStat(path.join(extDir, 'i18n')),
      ]);
      const stamp = (st: fs.Stats | null) =>
        st ? `${Math.round(st.mtimeMs)}:${st.size}` : '-';
      return `${folder}|${stamp(m1)}|${stamp(m2)}|${stamp(js1)}|${stamp(js2)}|${stamp(dHtml)}|${stamp(rHtml)}|${stamp(i18nStat)}`;
    }),
  );

  return parts.join(';');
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

async function withLegacyImportsAsync(dir: string, files: Record<string, string>) {
  if (!files['src/MatplotlibStudioApp.tsx']) return files;
  try {
    const root = await fsp.realpath(dir);
    await Promise.all(
      ['src/chartPresets.ts', 'src/MatplotlibToolbar.tsx'].map(async (key) => {
        try {
          const file = await fsp.realpath(path.join(root, key));
          if (!file.startsWith(root + path.sep)) return;
          const stat = await fsp.stat(file);
          if (stat.isFile() && stat.size <= 256 * 1024) {
            files[key] = await fsp.readFile(file, 'utf8');
          }
        } catch {
          // Ignore missing sibling
        }
      }),
    );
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

async function scanSingleExtensionFolderAsync(
  targetDir: string,
  folderName: string,
  defaultOrigin: 'system' | 'user',
): Promise<RawScannedExtensionEntry | null> {
  const extensionDir = path.join(targetDir, folderName);
  const manifestCandidate = path.join(extensionDir, 'manifest.json');
  const legacyCandidate = path.join(extensionDir, 'extension.json');

  const manifestStat = await safeStat(manifestCandidate);
  const manifestPath = manifestStat?.isFile()
    ? manifestCandidate
    : (await safeStat(legacyCandidate))?.isFile()
      ? legacyCandidate
      : null;

  if (!manifestPath) return null;

  try {
    const manifestRaw = await fsp.readFile(manifestPath, 'utf-8');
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
    const readTasks: Promise<void>[] = [];

    for (const appDef of parsed?.contributes?.apps ?? []) {
      if (typeof appDef.entry === 'string' && appDef.entry.trim()) {
        const cleanedEntry = appDef.entry
          .trim()
          .split(/[?#]/)[0]
          .replace(/^\.\//, '')
          .replace(/\/+$/, '');
        if (!cleanedEntry) continue;
        const resolvedEntry = path.resolve(resolvedExtDir, cleanedEntry);
        if (!resolvedEntry.startsWith(`${resolvedExtDir}${path.sep}`)) continue;
        readTasks.push(
          (async () => {
            const st = await safeStat(resolvedEntry);
            if (!st) return;
            if (st.isFile()) {
              entryFiles[cleanedEntry] = await fsp.readFile(resolvedEntry, 'utf-8');
            } else if (st.isDirectory()) {
              const dirIndex = path.join(resolvedEntry, 'index.html');
              const idxStat = await safeStat(dirIndex);
              if (idxStat?.isFile()) {
                entryFiles[`${cleanedEntry}/index.html`] = await fsp.readFile(dirIndex, 'utf-8');
              }
            }
          })(),
        );
      }
    }

    const defaultDistIndex = path.join(resolvedExtDir, 'dist', 'index.html');
    readTasks.push(
      (async () => {
        if (entryFiles['dist/index.html']) return;
        const st = await safeStat(defaultDistIndex);
        if (st?.isFile()) {
          entryFiles['dist/index.html'] = await fsp.readFile(defaultDistIndex, 'utf-8');
        }
      })(),
    );

    const defaultIndex = path.join(resolvedExtDir, 'index.html');
    readTasks.push(
      (async () => {
        if (entryFiles['index.html']) return;
        const st = await safeStat(defaultIndex);
        if (st?.isFile()) {
          entryFiles['index.html'] = await fsp.readFile(defaultIndex, 'utf-8');
        }
      })(),
    );

    const runtime = typeof parsed.runtime === 'string' ? parsed.runtime.trim().toLowerCase() : '';
    if (runtime !== 'rust' && runtime !== 'python') {
      const jsCandidates: string[] = [];
      if (typeof parsed.main === 'string' && parsed.main.trim()) {
        const cleanedMain = parsed.main.trim().replace(/^\.\//, '');
        if (/\.(js|cjs|mjs)$/i.test(cleanedMain)) {
          jsCandidates.push(cleanedMain);
        }
      }
      jsCandidates.push('extensions.js', 'extension.js');
      const uniqueJs = Array.from(new Set(jsCandidates));
      for (const relJs of uniqueJs) {
        const resolvedJs = path.resolve(resolvedExtDir, relJs);
        if (!resolvedJs.startsWith(`${resolvedExtDir}${path.sep}`)) continue;
        readTasks.push(
          (async () => {
            if (entryFiles[relJs]) return;
            const st = await safeStat(resolvedJs);
            if (st?.isFile()) {
              entryFiles[relJs] = await fsp.readFile(resolvedJs, 'utf-8');
            }
          })(),
        );
      }
    }

    const i18nDir = path.join(extensionDir, 'i18n');
    readTasks.push(
      (async () => {
        let langFiles: string[];
        try {
          langFiles = await fsp.readdir(i18nDir);
        } catch {
          return;
        }
        await Promise.all(
          langFiles
            .filter((f) => f.endsWith('.json'))
            .map(async (langFile) => {
              const localeKey = langFile.replace(/\.json$/i, '');
              try {
                i18nFiles[localeKey] = await fsp.readFile(path.join(i18nDir, langFile), 'utf-8');
              } catch {
                // Ignore unreadable locale file
              }
            }),
        );
      })(),
    );

    await Promise.all(readTasks);
    await withLegacyImportsAsync(extensionDir, entryFiles);

    return {
      folderName,
      extensionDir,
      manifestPath,
      manifestRaw,
      entryFiles,
      i18nFiles,
      origin: resolvedOrigin,
    };
  } catch (err) {
    return {
      folderName,
      extensionDir,
      manifestPath,
      manifestRaw: '',
      entryFiles: {},
      i18nFiles: {},
      origin: defaultOrigin,
      error: err instanceof Error ? err.message : String(err),
    };
  }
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
 * Non-blocking, mtime-cached, deduplicated extension directory scanner.
 * Uses Rust NAPI `AsyncTask` + Rayon when available, and parallel `fs.promises` otherwise.
 */
export async function scanExtensionsDirectoryOnDiskAsync(
  targetDir: string,
  defaultOrigin: 'system' | 'user' = 'system',
  options?: { bypassCache?: boolean },
): Promise<RawScannedExtensionEntry[]> {
  const resolvedDir = path.resolve(targetDir);
  const cacheKey = `${resolvedDir}::${defaultOrigin}`;

  const inFlight = !options?.bypassCache ? inFlightDirectoryScans.get(cacheKey) : undefined;
  if (inFlight) return inFlight;

  const task = (async (): Promise<RawScannedExtensionEntry[]> => {
    const signature = await computeDirectoryScanSignatureAsync(resolvedDir);
    if (!options?.bypassCache && signature !== 'missing') {
      const cached = directoryScanCache.get(cacheKey);
      if (cached && cached.signature === signature) {
        return cached.entries;
      }
    }

    const native = getOboxNativeAddon();
    if (native && typeof native.scanExtensionsDirAsync === 'function') {
      try {
        const nativeEntries = normalizeNativeScannedEntries(
          await native.scanExtensionsDirAsync(resolvedDir, defaultOrigin),
        );
        directoryScanCache.set(cacheKey, { signature, entries: nativeEntries });
        return nativeEntries;
      } catch {
        // Fall back to async JS scanner on unexpected native error
      }
    }

    let dirents: fs.Dirent[];
    try {
      dirents = await fsp.readdir(resolvedDir, { withFileTypes: true });
    } catch {
      try {
        await fsp.mkdir(resolvedDir, { recursive: true });
      } catch {
        // Ignore mkdir error
      }
      directoryScanCache.set(cacheKey, { signature: 'empty', entries: [] });
      return [];
    }

    const folders = dirents
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name);

    const scanned = await Promise.all(
      folders.map((folderName) =>
        scanSingleExtensionFolderAsync(resolvedDir, folderName, defaultOrigin),
      ),
    );
    const entries = scanned.filter((item): item is RawScannedExtensionEntry => item !== null);
    const finalSig = signature === 'missing' ? await computeDirectoryScanSignatureAsync(resolvedDir) : signature;
    directoryScanCache.set(cacheKey, { signature: finalSig, entries });
    return entries;
  })();

  inFlightDirectoryScans.set(cacheKey, task);
  try {
    return await task;
  } finally {
    if (inFlightDirectoryScans.get(cacheKey) === task) {
      inFlightDirectoryScans.delete(cacheKey);
    }
  }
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

  invalidateExtensionScanCache(userExtensionsDir);
  return { ok: true, installedDir: targetDir, folderName: installedFolderName };
}
