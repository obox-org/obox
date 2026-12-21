#!/usr/bin/env node
/**
 * obox — Python 3.14t Runtime Size Optimizer
 *
 * Strips non-runtime bloat (test suites, C headers, type stubs, __pycache__, sample datasets,
 * static libs, and debug symbols) from `./python/3.14t` before packaging with electron-builder,
 * significantly shrinking installer size while preserving `numpy`, `pandas`, `matplotlib`,
 * `importlib.metadata`, and all compiled `.pyd`/`.so`/`.dll` binaries.
 *
 * Usage:
 *   node scripts/optimize-python-runtime.mjs [--dir python/3.14t]
 */

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dirIdx = args.indexOf('--dir');
const targetDir = path.resolve(
  process.cwd(),
  dirIdx >= 0 && args[dirIdx + 1] ? args[dirIdx + 1] : path.join('python', '3.14t'),
);

const PRUNE_DIR_NAMES = new Set([
  '__pycache__',
  'tests',
  'test',
  'testing',
  'sample_data',
  'include',
  'docs',
  'doc',
  'benchmarks',
  'examples',
  'f2py',
]);

const PRUNE_FILE_EXTENSIONS = new Set([
  '.pyc',
  '.pyo',
  '.pyi',
  '.c',
  '.h',
  '.hpp',
  '.cpp',
  '.pyx',
  '.pxd',
  '.pdb',
  '.lib',
  '.a',
  '.exp',
]);

// Inside *.dist-info keep METADATA so importlib.metadata.version() continues working; remove bulky records
const KEEP_DIST_INFO_FILES = new Set(['METADATA', 'top_level.txt']);

function measureDirBytes(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += measureDirBytes(full);
    } else if (entry.isFile()) {
      total += fs.statSync(full).size;
    }
  }
  return total;
}

export function optimizePythonRuntime(pythonDir = targetDir) {
  if (!fs.existsSync(pythonDir)) {
    console.warn(`[obox:python:opt] Directory not found: ${pythonDir}`);
    return { beforeBytes: 0, afterBytes: 0, removedFiles: 0, removedDirs: 0 };
  }

  const beforeBytes = measureDirBytes(pythonDir);
  let removedFiles = 0;
  let removedDirs = 0;

  const sitePackages = path.join(pythonDir, 'Lib', 'site-packages');
  const walkRoot = fs.existsSync(sitePackages) ? sitePackages : pythonDir;

  function pruneRecursive(currentDir, insideDistInfo = false) {
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        // Keep matplotlib.testing? No — test helpers are only needed for pytest; skip only top-level `tests`/`test`/etc.
        // Preserve `numpy/testing` only if numpy imports it at runtime? Actually numpy.__init__ does NOT import testing,
        // but pandas.testing is sometimes referenced lazily; keep `testing` dir if needed and drop `tests`/`test`.
        const lower = entry.name.toLowerCase();
        const isDistInfo = lower.endsWith('.dist-info');

        if (
          !isDistInfo &&
          lower !== 'testing' &&
          PRUNE_DIR_NAMES.has(lower)
        ) {
          fs.rmSync(fullPath, { recursive: true, force: true });
          removedDirs++;
          continue;
        }

        // Prune large unused matplotlib baseline images & tex cache
        if (lower === 'baseline_images' || lower === 'tex.cache') {
          fs.rmSync(fullPath, { recursive: true, force: true });
          removedDirs++;
          continue;
        }

        pruneRecursive(fullPath, insideDistInfo || isDistInfo);
      } else if (entry.isFile()) {
        if (insideDistInfo) {
          if (!KEEP_DIST_INFO_FILES.has(entry.name)) {
            fs.rmSync(fullPath, { force: true });
            removedFiles++;
          }
          continue;
        }

        const ext = path.extname(entry.name).toLowerCase();
        if (PRUNE_FILE_EXTENSIONS.has(ext)) {
          fs.rmSync(fullPath, { force: true });
          removedFiles++;
        }
      }
    }
  }

  pruneRecursive(walkRoot, false);

  // Also strip any __pycache__, *.pdb, and redundant duplicate Windows stub launchers.
  // NOTE: `python314.zip` MUST be preserved — it is Python's compressed standard library (~4 MB).
  // `pythonw.exe` / `pythonw3.14t.exe` / duplicate `python.exe` can always be removed safely;
  // pass `--strip-all-exe` when embedding `python314t.dll` exclusively via Rust `embed-host`.
  const stripAllExe = process.argv.includes('--strip-all-exe');
  const redundantLaunchers = new Set(['pythonw.exe', 'pythonw3.14t.exe', 'python.exe']);
  for (const entry of fs.readdirSync(pythonDir, { withFileTypes: true })) {
    const full = path.join(pythonDir, entry.name);
    const lower = entry.name.toLowerCase();
    if (entry.isDirectory() && lower === '__pycache__') {
      fs.rmSync(full, { recursive: true, force: true });
      removedDirs++;
    } else if (
      entry.isFile() &&
      (/\.(pdb|pyc|pyo)$/i.test(lower) ||
        redundantLaunchers.has(lower) ||
        (stripAllExe && lower.endsWith('.exe')))
    ) {
      fs.rmSync(full, { force: true });
      removedFiles++;
    }
  }

  const afterBytes = measureDirBytes(pythonDir);
  const savedMb = ((beforeBytes - afterBytes) / 1048576).toFixed(2);
  console.log(
    `[obox:python:opt] Pruned ${removedDirs} dirs & ${removedFiles} files: ` +
      `${(beforeBytes / 1048576).toFixed(2)} MB -> ${(afterBytes / 1048576).toFixed(2)} MB (saved ${savedMb} MB)`,
  );

  return { beforeBytes, afterBytes, removedFiles, removedDirs };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('optimize-python-runtime.mjs')) {
  optimizePythonRuntime(targetDir);
}
