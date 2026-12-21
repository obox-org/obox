#!/usr/bin/env node
/**
 * Build Rust WebAssembly compute module (`libs/wasm` -> `obox_wasm.js` + `obox_wasm_bg.wasm`)
 * for the Renderer Web Worker (`renderCompute.worker.ts`).
 *
 * Outputs identical artifacts to:
 *   - `public/wasm/`                (Vite web preview / root build)
 *   - `src/renderer/public/wasm/`   (electron-vite renderer build -> `out/renderer/wasm/`)
 *
 * Usage:
 *   node scripts/build-wasm-lib.mjs
 *   node scripts/build-wasm-lib.mjs --optional   # Warn & skip instead of failing when wasm toolchain missing
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const WASM_CRATE_DIR = path.join(ROOT, 'libs', 'wasm');
const PKG_OUT_DIR = path.join(WASM_CRATE_DIR, 'pkg');
const TARGET_DIRS = [
  path.join(ROOT, 'public', 'wasm'),
  path.join(ROOT, 'src', 'renderer', 'public', 'wasm'),
];

const optional = process.argv.includes('--optional');

function hasTool(cmd, args = ['--version']) {
  const res = spawnSync(cmd, args, { stdio: 'pipe' });
  return !res.error && res.status === 0;
}

function runOrThrow(cmd, args, cwd) {
  console.log(`[build-wasm] $ ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (res.error) {
    throw res.error;
  }
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

function copyArtifacts(srcDir) {
  const requiredFiles = ['obox_wasm.js', 'obox_wasm_bg.wasm'];
  const optionalFiles = ['obox_wasm.d.ts', 'obox_wasm_bg.wasm.d.ts'];

  for (const file of requiredFiles) {
    const full = path.join(srcDir, file);
    if (!fs.existsSync(full)) {
      throw new Error(`Expected WASM artifact missing: ${full}`);
    }
  }

  for (const destDir of TARGET_DIRS) {
    fs.mkdirSync(destDir, { recursive: true });
    for (const file of [...requiredFiles, ...optionalFiles]) {
      const src = path.join(srcDir, file);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(destDir, file));
      }
    }
    const wasmStat = fs.statSync(path.join(destDir, 'obox_wasm_bg.wasm'));
    console.log(
      `[build-wasm] Installed obox_wasm_bg.wasm (${(wasmStat.size / 1024).toFixed(1)} KB) -> ${path.relative(ROOT, destDir)}`,
    );
  }
}

function main() {
  if (!fs.existsSync(path.join(WASM_CRATE_DIR, 'Cargo.toml'))) {
    throw new Error(`libs/wasm/Cargo.toml not found at ${WASM_CRATE_DIR}`);
  }

  if (!hasTool('cargo')) {
    const msg = 'Rust toolchain (`cargo`) is not installed. Worker will use pure-TS fallback.';
    if (optional) {
      console.warn(`[build-wasm] WARN: ${msg}`);
      return;
    }
    throw new Error(msg);
  }

  fs.mkdirSync(PKG_OUT_DIR, { recursive: true });

  if (hasTool('wasm-pack')) {
    runOrThrow(
      'wasm-pack',
      ['build', '--target', 'web', '--release', '--out-dir', PKG_OUT_DIR, '--out-name', 'obox_wasm'],
      WASM_CRATE_DIR,
    );
    copyArtifacts(PKG_OUT_DIR);
    return;
  }

  if (!hasTool('wasm-bindgen')) {
    const msg =
      'Neither `wasm-pack` nor `wasm-bindgen` CLI found. Install `wasm-bindgen-cli` (`cargo install wasm-bindgen-cli`) or `wasm-pack`.';
    if (optional) {
      console.warn(`[build-wasm] WARN: ${msg} Worker will use pure-TS fallback.`);
      return;
    }
    throw new Error(msg);
  }

  runOrThrow(
    'cargo',
    ['build', '--release', '--target', 'wasm32-unknown-unknown'],
    WASM_CRATE_DIR,
  );

  const builtWasm = path.join(
    WASM_CRATE_DIR,
    'target',
    'wasm32-unknown-unknown',
    'release',
    'obox_wasm.wasm',
  );
  if (!fs.existsSync(builtWasm)) {
    throw new Error(`Compiled wasm not found at ${builtWasm}`);
  }

  runOrThrow(
    'wasm-bindgen',
    [builtWasm, '--target', 'web', '--out-dir', PKG_OUT_DIR, '--out-name', 'obox_wasm'],
    WASM_CRATE_DIR,
  );

  copyArtifacts(PKG_OUT_DIR);
}

try {
  main();
} catch (err) {
  console.error(`[build-wasm] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
