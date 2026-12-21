#!/usr/bin/env node
/**
 * Build the modular Rust NAPI-RS native addon (`libs/napi` -> `obox-oix`, `obox-scanner`, `obox-fs`)
 * into `libs/napi/dist/obox-native.<platform>-<arch>.node`.
 *
 * Supports Windows x86_64 (`x86_64-pc-windows-msvc`) & Windows arm64 (`aarch64-pc-windows-msvc`),
 * as well as macOS and Linux x64/arm64 targets.
 *
 * Usage:
 *   node scripts/build-native-libs.mjs                          # host platform & arch
 *   node scripts/build-native-libs.mjs --arch x64               # host platform, x64
 *   node scripts/build-native-libs.mjs --arch arm64             # host platform, arm64
 *   node scripts/build-native-libs.mjs --platform win32 --arch arm64
 *   node scripts/build-native-libs.mjs --all-win                # build BOTH win32 x64 & arm64
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const LIBS_WORKSPACE_DIR = path.join(ROOT, 'libs');
const DIST_DIR = path.join(LIBS_WORKSPACE_DIR, 'napi', 'dist');

const TARGET_MATRIX = {
  win32: {
    x64: {
      rustTarget: 'x86_64-pc-windows-msvc',
      cargoOutput: 'obox_native.dll',
      nodeFileName: 'obox-native.win32-x64-msvc.node',
    },
    arm64: {
      rustTarget: 'aarch64-pc-windows-msvc',
      cargoOutput: 'obox_native.dll',
      nodeFileName: 'obox-native.win32-arm64-msvc.node',
    },
  },
  darwin: {
    x64: {
      rustTarget: 'x86_64-apple-darwin',
      cargoOutput: 'libobox_native.dylib',
      nodeFileName: 'obox-native.darwin-x64.node',
    },
    arm64: {
      rustTarget: 'aarch64-apple-darwin',
      cargoOutput: 'libobox_native.dylib',
      nodeFileName: 'obox-native.darwin-arm64.node',
    },
  },
  linux: {
    x64: {
      rustTarget: 'x86_64-unknown-linux-gnu',
      cargoOutput: 'libobox_native.so',
      nodeFileName: 'obox-native.linux-x64-gnu.node',
    },
    arm64: {
      rustTarget: 'aarch64-unknown-linux-gnu',
      cargoOutput: 'libobox_native.so',
      nodeFileName: 'obox-native.linux-arm64-gnu.node',
    },
  },
};

function parseArgs(argv) {
  let platform = process.platform;
  let arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  let allWin = false;
  let keepOther = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--platform' && argv[i + 1]) {
      platform = argv[++i];
    } else if (arg === '--arch' && argv[i + 1]) {
      const raw = argv[++i].toLowerCase();
      arch = raw === 'aarch64' || raw === 'arm64' ? 'arm64' : 'x64';
    } else if (arg === '--all-win') {
      allWin = true;
      keepOther = true;
    } else if (arg === '--keep-other') {
      keepOther = true;
    }
  }

  return { platform, arch, allWin, keepOther };
}

function buildSingleTarget(platform, arch) {
  const spec = TARGET_MATRIX[platform]?.[arch];
  if (!spec) {
    throw new Error(`Unsupported target platform/arch: ${platform}/${arch}`);
  }

  console.log(
    `[obox:napi] Building obox-napi for ${platform}/${arch} (Rust target: ${spec.rustTarget})...`,
  );

  const cargoArgs = ['build', '--release', '-p', 'obox-napi', '--target', spec.rustTarget];
  const res = spawnSync('cargo', cargoArgs, {
    cwd: LIBS_WORKSPACE_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      CARGO_BUILD_TARGET: spec.rustTarget,
    },
  });

  if (res.error) {
    throw new Error(
      `Failed to invoke cargo (${res.error.message}). Install Rust toolchain with target "${spec.rustTarget}".`,
    );
  }
  if (res.status !== 0) {
    throw new Error(`cargo build failed for ${spec.rustTarget} with exit code ${res.status}`);
  }

  const builtLib = path.join(
    LIBS_WORKSPACE_DIR,
    'target',
    spec.rustTarget,
    'release',
    spec.cargoOutput,
  );
  if (!fs.existsSync(builtLib)) {
    throw new Error(`Expected compiled Rust cdylib not found at ${builtLib}`);
  }

  fs.mkdirSync(DIST_DIR, { recursive: true });
  const destNodePath = path.join(DIST_DIR, spec.nodeFileName);
  fs.copyFileSync(builtLib, destNodePath);

  const sizeKb = (fs.statSync(destNodePath).size / 1024).toFixed(1);
  console.log(`[obox:napi] Exported ${path.relative(ROOT, destNodePath)} (${sizeKb} KB)`);
  return destNodePath;
}

function main() {
  const { platform, arch, allWin, keepOther } = parseArgs(process.argv.slice(2));

  if (!keepOther && fs.existsSync(DIST_DIR)) {
    for (const file of fs.readdirSync(DIST_DIR)) {
      if (file.endsWith('.node')) {
        fs.rmSync(path.join(DIST_DIR, file), { force: true });
      }
    }
  }

  if (allWin) {
    buildSingleTarget('win32', 'x64');
    buildSingleTarget('win32', 'arm64');
  } else {
    buildSingleTarget(platform, arch);
  }
}

try {
  main();
} catch (err) {
  console.error(`[obox:napi] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
