import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export interface OboxElectronCpuFeatures {
  version: string;
  arch: string;
  activeSimd: string;
  maxSimd: string;
  simdCompiled: boolean;
  inlineAsmCompiled: boolean;
  asmEnabled: boolean;
  rustAccelEnabled: boolean;
  sse2: boolean;
  sse42: boolean;
  avx2: boolean;
  bmi1: boolean;
  popcnt: boolean;
  neon: boolean;
}

export interface OboxElectronAsarSplitResult {
  isAsar: boolean;
  asarPath: string;
  filePath: string;
}

export interface OboxElectronBenchmarkResult {
  simdLevel: string;
  asmEnabled: boolean;
  bytesScanned: number;
  elapsedMs: number;
  throughputGbps: number;
  checksum: number;
}

export interface OboxElectronFastAddon {
  getCpuFeatures: () => OboxElectronCpuFeatures;
  setSimdMode: (mode: string) => string;
  setAsmEnabled: (enabled: boolean) => boolean;
  splitAsarPathFast: (rawPath: string, isWindows?: boolean) => OboxElectronAsarSplitResult;
  findAsarPrefixOffsetBuf: (pathBuf: Buffer, isWindows?: boolean) => number;
  findAsarOffsetsBatch: (joinedBuf: Buffer, isWindows?: boolean) => number[];
  parseFeaturesStringFast: (features: string) => {
    options: Record<string, unknown>;
    webPreferences: Record<string, unknown>;
  };
  parseKvFeaturesFast: (source: string) => Record<string, unknown>;
  parseHttpHeadersFast: (raw: string) => Record<string, string>;
  minifyJsonFast: (input: string) => string;
  minifyJsonBuffer: (input: Buffer) => Buffer;
  fastIpcChannelHash: (channel: string) => string;
  isValidAscii: (input: string) => boolean;
  isValidAsciiBuffer: (input: Buffer) => boolean;
  rewriteViteHtmlAssets: (html: string, basePrefix: string) => string;
  rewriteViteHtmlBuffer: (html: Buffer, basePrefix: string) => Buffer;
  resolveConfinedStaticFile: (rootDir: string, relRequestPath: string) => string | null;
  computeExtensionsDirSignature: (dir: string) => string;
  trimProcessMemory: (pids?: number[]) => number;
  benchmarkSimdScan: (iterations?: number) => OboxElectronBenchmarkResult;
}

const nodeRequire = createRequire(import.meta.url);

let attempted = false;
let cachedAddon: OboxElectronFastAddon | null = null;
let cachedPath: string | null = null;

function isRustAccelDisabled(): boolean {
  const val = String(process.env['OBOX_RUST_ACCEL'] ?? '1').trim().toLowerCase();
  return val === '0' || val === 'false' || val === 'off' || val === 'no';
}

function getCandidateBinaryNames(): string[] {
  const plat = process.platform;
  const arch = process.arch;
  return [`obox_electron_fast.${plat}-${arch}.node`, 'obox_electron_fast.node'];
}

function getCandidateSearchDirs(): string[] {
  const dirs: string[] = [];
  const electronProc = process as NodeJS.Process & { resourcesPath?: string };
  if (electronProc.resourcesPath) {
    dirs.push(electronProc.resourcesPath, path.join(electronProc.resourcesPath, 'obox-runtime'));
  }
  if (process.execPath) {
    const execDir = path.dirname(process.execPath);
    dirs.push(execDir, path.join(execDir, 'resources'));
  }
  const cwdElectronDist = path.resolve(process.cwd(), 'node_modules', 'electron', 'dist');
  dirs.push(
    path.join(cwdElectronDist, 'resources'),
    path.join(cwdElectronDist, 'Electron.app', 'Contents', 'Resources'),
  );
  return dirs;
}

/**
 * Loads the Rust + SSE2/SSE4.2/AVX2/NEON + Inline ASM native library bundled
 * directly inside the prebuilt `obox-electron` v1.0.0 distribution.
 */
export function getOboxElectronFastAddon(): OboxElectronFastAddon | null {
  if (isRustAccelDisabled()) return null;
  if (attempted) return cachedAddon;
  attempted = true;

  // Prefer the already-bootstrapped handle attached by obox-electron's `lib/browser/init.ts`
  const attached = (process as NodeJS.Process & { oboxFast?: OboxElectronFastAddon }).oboxFast;
  if (attached && typeof attached.getCpuFeatures === 'function') {
    cachedAddon = attached;
    cachedPath = '<process.oboxFast>';
    return cachedAddon;
  }

  const names = getCandidateBinaryNames();
  const dirs = getCandidateSearchDirs();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of names) {
      const fullPath = path.join(dir, name);
      if (!fs.existsSync(fullPath)) continue;
      try {
        const mod = nodeRequire(fullPath) as OboxElectronFastAddon;
        if (mod && typeof mod.getCpuFeatures === 'function') {
          cachedAddon = mod;
          cachedPath = fullPath;
          return cachedAddon;
        }
      } catch (err) {
        console.warn(
          `[obox:electron-fast] Failed to load ${fullPath}:`,
          err instanceof Error ? err.message : String(err),
        );
      }
    }
  }

  return null;
}

export function getOboxElectronFastAddonPath(): string | null {
  if (!attempted) {
    getOboxElectronFastAddon();
  }
  return cachedPath;
}
