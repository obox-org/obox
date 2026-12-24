#!/usr/bin/env node
/**
 * obox Extension Staging & Installation Script
 *
 * Rules:
 * 1. Development folders live under `./extensions/<name>` (NO author suffix).
 * 2. Author === "obox" => System Extension.
 *    When packaged into the installer, staged as `build/extensions/<name>.obox`
 *    and placed into `<obox-install-dir>/extensions/<name>.obox` via electron-builder `extraFiles`.
 * 3. Author !== "obox" => User Extension.
 *    NOT bundled into the installer's system directory; installed into
 *    `~/obox/extensions/<name>.<author>` (can be tested locally via `--install-user`).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const devExtensionsDir = path.join(rootDir, 'extensions');
const stagedSystemDir = path.join(rootDir, 'build', 'extensions');
const userExtensionsDir = path.join(os.homedir(), 'obox', 'extensions');
const shouldInstallUser = process.argv.includes('--install-user');

if (!fs.existsSync(devExtensionsDir)) {
  console.error(`[obox] Development extensions directory not found: ${devExtensionsDir}`);
  process.exit(1);
}

fs.rmSync(stagedSystemDir, { recursive: true, force: true });
fs.mkdirSync(stagedSystemDir, { recursive: true });

const entries = fs.readdirSync(devExtensionsDir, { withFileTypes: true });
const stagedSystem = [];
const skippedUser = [];
const installedUser = [];

const SYSTEM_EXTENSION_NAMES = new Set(['apps', 'extensions', 'settings', 'web']);

for (const dirent of entries) {
  if (!dirent.isDirectory() || dirent.name.startsWith('.')) continue;

  const extName = dirent.name;
  const sourceDir = path.join(devExtensionsDir, extName);
  const manifestPath = path.join(sourceDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) continue;

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  const author = String(manifest.author || 'community').trim();
  const packagedFolderName = `${extName}.${author}`;
  const isSystem = SYSTEM_EXTENSION_NAMES.has(extName) && author.toLowerCase() === 'obox';

  if (isSystem) {
    const targetDir = path.join(stagedSystemDir, packagedFolderName);
    fs.cpSync(sourceDir, targetDir, { recursive: true });
    stagedSystem.push(packagedFolderName);
  } else if (shouldInstallUser) {
    fs.mkdirSync(userExtensionsDir, { recursive: true });
    const targetDir = path.join(userExtensionsDir, packagedFolderName);
    fs.rmSync(targetDir, { recursive: true, force: true });
    fs.cpSync(sourceDir, targetDir, { recursive: true });
    installedUser.push(packagedFolderName);
  } else {
    skippedUser.push(packagedFolderName);
  }
}

console.log(
  `[obox] Staged ${stagedSystem.length} system extension(s) -> build/extensions/{name}.obox:\n  - ${stagedSystem.join('\n  - ')}`,
);

if (installedUser.length > 0) {
  console.log(
    `[obox] Installed ${installedUser.length} user extension(s) -> ${userExtensionsDir}:\n  - ${installedUser.join('\n  - ')}`,
  );
}

if (skippedUser.length > 0) {
  console.log(
    `[obox] Skipped ${skippedUser.length} user extension(s) (installed separately to ~/obox/extensions/{name}.{author}):\n  - ${skippedUser.join('\n  - ')}`,
  );
}
