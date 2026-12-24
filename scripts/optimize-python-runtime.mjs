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

// Inside *.dist-info keep files required by importlib.metadata and pip list/show/uninstall
const KEEP_DIST_INFO_FILES = new Set([
  'METADATA',
  'RECORD',
  'WHEEL',
  'INSTALLER',
  'top_level.txt',
  'entry_points.txt',
]);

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

  const sitePackagesCandidates = [
    path.join(pythonDir, 'Lib', 'site-packages'),
    path.join(pythonDir, 'lib', 'python3.14t', 'site-packages'),
    path.join(pythonDir, 'lib', 'python3.14', 'site-packages'),
  ];
  const walkRoot = sitePackagesCandidates.find((p) => fs.existsSync(p)) ?? pythonDir;

  function pruneRecursive(currentDir, insideDistInfo = false, insideNuitka = false) {
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        const lower = entry.name.toLowerCase();
        const isDistInfo = lower.endsWith('.dist-info');
        const nextInsideNuitka = insideNuitka || lower === 'nuitka';

        // Inside `site-packages/nuitka`, ONLY strip `__pycache__` — Nuitka requires its
        // `build/include/*.h`, `build/static_src/*.c`, and `inline_copy/` to compile `.pyd` files!
        if (nextInsideNuitka) {
          if (lower === '__pycache__') {
            fs.rmSync(fullPath, { recursive: true, force: true });
            removedDirs++;
            continue;
          }
          pruneRecursive(fullPath, insideDistInfo || isDistInfo, true);
          continue;
        }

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

        pruneRecursive(fullPath, insideDistInfo || isDistInfo, false);
      } else if (entry.isFile()) {
        if (insideDistInfo) {
          if (!KEEP_DIST_INFO_FILES.has(entry.name)) {
            fs.rmSync(fullPath, { force: true });
            removedFiles++;
          }
          continue;
        }

        const ext = path.extname(entry.name).toLowerCase();
        if (insideNuitka) {
          if (ext === '.pyc' || ext === '.pyo') {
            fs.rmSync(fullPath, { force: true });
            removedFiles++;
          }
          continue;
        }

        if (PRUNE_FILE_EXTENSIONS.has(ext)) {
          fs.rmSync(fullPath, { force: true });
          removedFiles++;
        }
      }
    }
  }

  pruneRecursive(walkRoot, false, false);

  // Trim large unused stdlib test/GUI suites in standalone builds while keeping `include/` & `libs/` intact for Nuitka
  const stdlibBloatDirs = [
    path.join(pythonDir, 'Lib', 'test'),
    path.join(pythonDir, 'Lib', 'idlelib'),
    path.join(pythonDir, 'Lib', 'turtledemo'),
    path.join(pythonDir, 'lib', 'python3.14t', 'test'),
    path.join(pythonDir, 'lib', 'python3.14t', 'idlelib'),
    path.join(pythonDir, 'lib', 'python3.14t', 'turtledemo'),
  ];
  for (const bloatDir of stdlibBloatDirs) {
    if (fs.existsSync(bloatDir)) {
      fs.rmSync(bloatDir, { recursive: true, force: true });
      removedDirs++;
    }
  }

  const dllsDir = path.join(pythonDir, 'DLLs');
  if (fs.existsSync(dllsDir)) {
    for (const entry of fs.readdirSync(dllsDir, { withFileTypes: true })) {
      if (entry.isFile() && /^_test.*\.pyd$/i.test(entry.name)) {
        fs.rmSync(path.join(dllsDir, entry.name), { force: true });
        removedFiles++;
      }
    }
  }

  // Strip __pycache__, *.pdb, and GUI-only pythonw stub launchers while preserving
  // `python.exe` / `python3.14t.exe`, `include/`, and `libs/` so `pip` & `nuitka --module` work cleanly.
  const stripAllExe = process.argv.includes('--strip-all-exe');
  const redundantLaunchers = new Set(['pythonw.exe', 'pythonw3.14t.exe']);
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
