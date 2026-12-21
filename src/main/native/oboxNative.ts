import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { OboxNativeAddon } from '../../../libs/napi/index.d';

export type { OboxNativeAddon };

const nodeRequire = createRequire(import.meta.url);

let cachedAttempted = false;
let cachedAddon: OboxNativeAddon | null = null;
let cachedAddonPath: string | null = null;

export function getExpectedNapiBinaryNames(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string[] {
  const names: string[] = [];
  if (platform === 'win32') {
    if (arch === 'arm64') {
      names.push('obox-native.win32-arm64-msvc.node');
    } else if (arch === 'x64') {
      names.push('obox-native.win32-x64-msvc.node');
    }
  } else if (platform === 'darwin') {
    if (arch === 'arm64') {
      names.push('obox-native.darwin-arm64.node');
    } else if (arch === 'x64') {
      names.push('obox-native.darwin-x64.node');
    }
  } else if (platform === 'linux') {
    if (arch === 'arm64') {
      names.push('obox-native.linux-arm64-gnu.node');
    } else if (arch === 'x64') {
      names.push('obox-native.linux-x64-gnu.node');
    }
  }
  names.push('obox-native.node');
  return names;
}

function getSearchDirs(): string[] {
  const dirs: string[] = [];
  const electronProcess = process as NodeJS.Process & { resourcesPath?: string };
  if (electronProcess.resourcesPath) {
    dirs.push(path.join(electronProcess.resourcesPath, 'libs', 'napi', 'dist'));
  }
  dirs.push(
    path.resolve(process.cwd(), 'libs', 'napi', 'dist'),
    path.resolve(process.cwd(), 'libs', 'target', 'release'),
  );
  return dirs;
}

/**
 * Loads the precompiled Rust NAPI-RS native library (`obox-native.<platform>-<arch>.node`)
 * if present for the current OS & CPU architecture (Windows x64 / arm64, macOS, Linux).
 * Returns `null` when not yet built so callers seamlessly fall back to pure TypeScript.
 */
export function getOboxNativeAddon(): OboxNativeAddon | null {
  if (cachedAttempted) return cachedAddon;
  cachedAttempted = true;

  const candidateNames = getExpectedNapiBinaryNames();
  const searchDirs = getSearchDirs();

  for (const dir of searchDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const fileName of candidateNames) {
      const fullPath = path.join(dir, fileName);
      if (!fs.existsSync(fullPath)) continue;
      try {
        const mod = nodeRequire(fullPath) as OboxNativeAddon;
        if (mod && typeof mod.scanExtensionsDir === 'function') {
          cachedAddon = mod;
          cachedAddonPath = fullPath;
          return cachedAddon;
        }
      } catch (err) {
        console.warn(
          `[obox:native] Failed to load NAPI addon ${fullPath}:`,
          err instanceof Error ? err.message : String(err),
        );
      }
    }
  }

  return null;
}

export function getOboxNativeAddonPath(): string | null {
  if (!cachedAttempted) {
    getOboxNativeAddon();
  }
  return cachedAddonPath;
}
