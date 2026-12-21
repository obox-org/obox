#!/usr/bin/env node
/**
 * Builds the Rust + PyO3 `libs/py` library against `./python/3.14t`
 * for the requested target architecture (`--arch x64|arm64`) and exports
 * the output native extension to `libs/py/dist/obox_py.pyd` (Windows)
 * or `libs/py/dist/obox_py.so` (macOS/Linux).
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const pyDir = path.join(rootDir, 'python', '3.14t');
const crateDir = path.join(rootDir, 'libs', 'py');
const distDir = path.join(crateDir, 'dist');

function parseTargetArch(argv) {
  let raw = process.env.OBOX_TARGET_ARCH || process.arch;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--arch' && argv[i + 1]) raw = argv[++i];
    else if (argv[i].startsWith('--arch=')) raw = argv[i].slice('--arch='.length);
  }
  return raw === 'arm64' || raw === 'aarch64' ? 'arm64' : 'x64';
}

function resolveRustTarget(platform, arch) {
  if (platform === 'win32') {
    return arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
  }
  if (platform === 'darwin') {
    return arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin';
  }
  return arch === 'arm64' ? 'aarch64-unknown-linux-gnu' : 'x86_64-unknown-linux-gnu';
}

const targetArch = parseTargetArch(process.argv.slice(2));
const rustTarget = process.env.CARGO_BUILD_TARGET || resolveRustTarget(process.platform, targetArch);
const isCrossCompile =
  (process.arch === 'x64' && targetArch === 'arm64') ||
  (process.arch === 'arm64' && targetArch === 'x64');

const exeCandidates =
  process.platform === 'win32'
    ? [path.join(pyDir, 'python3.14t.exe'), path.join(pyDir, 'python.exe')]
    : [path.join(pyDir, 'bin', 'python3.14t'), path.join(pyDir, 'bin', 'python3')];

const pyExe = exeCandidates.find((p) => fs.existsSync(p));
const env = { ...process.env };
const winImportLibExists =
  process.platform === 'win32' && fs.existsSync(path.join(pyDir, 'libs', 'python314t.lib'));
const useGeneratedConfig = isCrossCompile || (process.platform === 'win32' && !winImportLibExists);

if (pyExe && !useGeneratedConfig) {
  env.PYO3_PYTHON = pyExe;
  env.PYTHONHOME = pyDir;
  console.log(`[obox:py] Binding PyO3 to embedded Python 3.14t (${targetArch}): ${pyExe}`);
} else if (useGeneratedConfig) {
  const crossLibDir =
    process.platform === 'win32' ? path.join(pyDir, 'libs') : path.join(pyDir, 'lib');
  const libName = process.platform === 'win32' ? 'python314t' : 'python3.14t';
  const configDir = path.join(crateDir, 'target');
  fs.mkdirSync(configDir, { recursive: true });
  const configPath = path.join(configDir, `pyo3-config-${rustTarget}.txt`);
  const configLines = [
    'implementation=CPython',
    'version=3.14',
    'shared=true',
    'abi3=false',
    `lib_name=${libName}`,
    'pointer_width=64',
    'build_flags=Py_GIL_DISABLED',
    'suppress_build_script_link_lines=false',
  ];
  if (fs.existsSync(crossLibDir)) {
    configLines.push(`lib_dir=${crossLibDir}`);
  }
  fs.writeFileSync(configPath, `${configLines.join('\n')}\n`, 'utf-8');
  env.PYO3_CONFIG_FILE = configPath;
  console.log(
    `[obox:py] Building PyO3 for ${rustTarget} against Python 3.14t (config: ${path.relative(rootDir, configPath)})`,
  );
} else {
  console.warn(
    `[obox:py] Embedded Python 3.14t executable not found in ${pyDir}; run "npm run setup:python -- --arch ${targetArch}" first.`,
  );
}

const cargoArgs = [
  'build',
  '--release',
  '--manifest-path',
  path.join(crateDir, 'Cargo.toml'),
  '--target',
  rustTarget,
];

execFileSync('cargo', cargoArgs, {
  cwd: rootDir,
  env,
  stdio: 'inherit',
});

const releaseDir = path.join(crateDir, 'target', rustTarget, 'release');
fs.mkdirSync(distDir, { recursive: true });

// Clean previous arch artifacts in distDir so x64 and arm64 outputs never mix
for (const old of fs.readdirSync(distDir)) {
  if (/^(obox_py|libobox_py)\.(pyd|so|dylib|dll)$/i.test(old)) {
    fs.rmSync(path.join(distDir, old), { force: true });
  }
}

const builtCandidates =
  process.platform === 'win32'
    ? [['obox_py.dll', 'obox_py.pyd']]
    : process.platform === 'darwin'
      ? [['libobox_py.dylib', 'obox_py.so']]
      : [['libobox_py.so', 'obox_py.so']];

for (const [srcName, dstName] of builtCandidates) {
  const srcPath = path.join(releaseDir, srcName);
  if (fs.existsSync(srcPath)) {
    const dstPath = path.join(distDir, dstName);
    fs.copyFileSync(srcPath, dstPath);
    console.log(`[obox:py] Exported PyO3 (${targetArch}) -> ${path.relative(rootDir, dstPath)}`);
  }
}
