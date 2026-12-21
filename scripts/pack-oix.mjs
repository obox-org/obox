#!/usr/bin/env node
/**
 * obox User Extension `.oix` Packager
 *
 * Packages a user extension directory `./extensions/<name>` into:
 *   - TS/JS extensions: `dist-oix/<name>.<author>-<version>.oix` (no target required)
 *   - Rust / Python extensions: `dist-oix/<name>.<author>-<version>-<target>.oix`
 *     (MUST declare platform target: Windows requires arch `win32-x64` / `win32-arm64`; Linux `linux`/`linux-x64`/`linux-arm64`; macOS `macos`/`darwin-x64`/`darwin-arm64`)
 *
 * Strictly rejects System Extensions (`author === "obox"`, `.obox` ID, `system: true`, `locked: true`).
 *
 * Usage:
 *   npm run pack:oix -- <extensionName> [--target win32-x64] [--out-dir dist-oix]
 */

import fs from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';

const rawArgs = process.argv.slice(2);
let targetName = '';
let cliTarget = '';
let cliOutDir = '';

for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i];
  if (arg === '--target' && rawArgs[i + 1]) {
    cliTarget = rawArgs[++i];
  } else if (arg === '--out-dir' && rawArgs[i + 1]) {
    cliOutDir = rawArgs[++i];
  } else if (!arg.startsWith('--') && !targetName) {
    targetName = arg;
  }
}

if (!targetName) {
  console.error('Usage: npm run pack:oix -- <extensionName> [--target <target>] [--out-dir <dir>]');
  process.exit(1);
}

const VALID_TARGET_ALIASES = new Map([
  ['win32-x64', 'win32-x64'],
  ['win-x64', 'win32-x64'],
  ['windows-x64', 'win32-x64'],
  ['win32-x86-64', 'win32-x64'],
  ['win32-arm64', 'win32-arm64'],
  ['win-arm64', 'win32-arm64'],
  ['windows-arm64', 'win32-arm64'],
  ['win32-aarch64', 'win32-arm64'],
  ['linux', 'linux'],
  ['linux-x64', 'linux-x64'],
  ['linux-x86-64', 'linux-x64'],
  ['linux-arm64', 'linux-arm64'],
  ['linux-aarch64', 'linux-arm64'],
  ['macos', 'macos'],
  ['darwin', 'macos'],
  ['macos-x64', 'darwin-x64'],
  ['darwin-x64', 'darwin-x64'],
  ['macos-arm64', 'darwin-arm64'],
  ['darwin-arm64', 'darwin-arm64'],
]);

function normalizeTarget(raw) {
  const token = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-');
  if (token === 'win' || token === 'win32' || token === 'windows') {
    console.error(
      `[obox] Invalid target "${raw}": Windows native extensions must declare architecture (win32-x64 or win32-arm64).`,
    );
    process.exit(1);
  }
  const normalized = VALID_TARGET_ALIASES.get(token);
  if (!normalized) {
    console.error(
      `[obox] Unsupported target "${raw}". Supported: win32-x64, win32-arm64, linux, linux-x64, linux-arm64, macos, darwin-x64, darwin-arm64.`,
    );
    process.exit(1);
  }
  return normalized;
}

const rootDir = process.cwd();
const sourceDir = path.resolve(rootDir, 'extensions', targetName);
const manifestPath = path.join(sourceDir, 'manifest.json');

if (!fs.existsSync(manifestPath)) {
  console.error(`[obox] Extension manifest not found: ${manifestPath}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
const author = String(manifest.author || '').trim();
const version = String(manifest.version || '1.0.0').trim();
const rawId = String(manifest.id || '').trim();
const runtime = String(manifest.runtime || 'js')
  .trim()
  .toLowerCase();

if (!author) {
  console.error('[obox] manifest.json must specify a non-empty "author".');
  process.exit(1);
}

if (
  author.toLowerCase() === 'obox' ||
  rawId.toLowerCase().endsWith('.obox') ||
  manifest.system === true ||
  manifest.locked === true
) {
  console.error(
    `[obox] Refused: "${targetName}" is a System Extension (author: "${author}"). Only User Extensions can be packaged as .oix files.`,
  );
  process.exit(1);
}

const isNativeRuntime = runtime === 'rust' || runtime === 'python';
let primaryTarget = '';

if (isNativeRuntime) {
  const rawTargets = [];
  if (cliTarget) {
    rawTargets.push(cliTarget);
  } else {
    if (typeof manifest.target === 'string' && manifest.target.trim()) {
      rawTargets.push(manifest.target.trim());
    }
    if (Array.isArray(manifest.targets)) {
      for (const item of manifest.targets) {
        if (typeof item === 'string' && item.trim()) rawTargets.push(item.trim());
      }
    }
  }

  if (rawTargets.length === 0) {
    console.error(
      `[obox] Refused: ${runtime} extension "${targetName}" must declare target platform/arch ("target" or "targets" in manifest.json, or pass --target). Windows requires win32-x64 or win32-arm64; Linux uses linux/linux-x64/linux-arm64; macOS uses macos/darwin-x64/darwin-arm64. TS/JS extensions do not require target.`,
    );
    process.exit(1);
  }

  const normalizedTargets = rawTargets.map(normalizeTarget);
  primaryTarget = normalizedTargets[0];
  if (cliTarget) {
    manifest.target = primaryTarget;
    delete manifest.targets;
  }
}

const EXCLUDED_DIRS = new Set(['node_modules', 'target', '__pycache__', 'build', 'dist']);
const filesMap = {};

function walk(dir, relPrefix = '') {
  for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (dirent.name.startsWith('.') || EXCLUDED_DIRS.has(dirent.name)) continue;
    if (dirent.name.endsWith('.build') || dirent.name.endsWith('.dist')) continue;
    const full = path.join(dir, dirent.name);
    const rel = relPrefix ? `${relPrefix}/${dirent.name}` : dirent.name;
    if (dirent.isDirectory()) {
      walk(full, rel);
    } else if (dirent.isFile()) {
      if (isNativeRuntime && (rel === 'Cargo.lock' || rel === 'extensions.js' || rel === 'extension.js')) continue;
      filesMap[rel] = new Uint8Array(fs.readFileSync(full));
    }
  }
}

walk(sourceDir);

// Ensure manifest.json in archive reflects any --target override cleanly
if (cliTarget && isNativeRuntime) {
  filesMap['manifest.json'] = new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
}

const outDir = cliOutDir ? path.resolve(rootDir, cliOutDir) : path.join(rootDir, 'dist-oix');
fs.mkdirSync(outDir, { recursive: true });
const outFileName =
  isNativeRuntime && primaryTarget
    ? `${targetName}.${author}-${version}-${primaryTarget}.oix`
    : `${targetName}.${author}-${version}.oix`;
const outFile = path.join(outDir, outFileName);
const archiveBytes = zipSync(filesMap, { level: 6 });
fs.writeFileSync(outFile, archiveBytes);

console.log(
  `[obox] Packed ${runtime} user extension "${targetName}.${author}"${primaryTarget ? ` [${primaryTarget}]` : ''} (${Object.keys(filesMap).length} files) -> ${path.relative(rootDir, outFile)}`,
);
