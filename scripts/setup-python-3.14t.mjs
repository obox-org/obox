#!/usr/bin/env node
/**
 * obox — Multi-Arch Python 3.14.11t (Free-Threaded) Embeddable Runtime & Wheel Provisioner
 *
 * Provisions `./python/3.14t/` completely independently of any system Python, supporting
 * BOTH `x64` (`x86_64`) and `arm64` (`aarch64`) target architectures (and automatic runtime
 * replacement when switching between x64 and arm64 in CI or local packaging).
 *
 * Capabilities:
 *   1. Windows (`win32`): Downloads official `python-3.14.11t-embeddable-amd64.zip` (x64)
 *      or `python-3.14.11t-embeddable-arm64.zip` (arm64) from python.org.
 *   2. macOS / Linux (`darwin` / `linux`): Downloads official `python-build-standalone`
 *      CPython 3.14t free-threaded relocatable runtime matching `x64` or `arm64`.
 *   3. Writes `python314t._pth` & `python314._pth` + `runtime-arch.json` marker so architecture
 *      mismatches automatically clean & replace `./python/3.14t/`.
 *   4. Installs matching `cp314-cp314t` wheels for `numpy`, `pandas`, `matplotlib`, and
 *      dependencies directly from PyPI into `Lib/site-packages/` (no system pip needed).
 *   5. Runs `optimizePythonRuntime()` unless `--no-prune` is passed, trimming ~30+ MB of
 *      tests, C headers, `.pyi` stubs, and sample datasets.
 *
 * Usage:
 *   npm run setup:python -- --arch x64
 *   npm run setup:python -- --arch arm64 --clean
 *   npm run setup:python -- --platform darwin --arch arm64
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { optimizePythonRuntime } from './optimize-python-runtime.mjs';

const PYTHON_VERSION = process.env.OBOX_PYTHON_VERSION || '3.14.11';
const PBS_RELEASE_TAG = process.env.OBOX_PBS_TAG || '20261215';
const rootDir = process.cwd();
const pyDir = path.join(rootDir, 'python', '3.14t');
const archMarkerPath = path.join(pyDir, 'runtime-arch.json');

function parseCliArgs(argv) {
  let arch = process.env.OBOX_TARGET_ARCH || process.arch;
  let platform = process.env.OBOX_TARGET_PLATFORM || 'win32';
  let clean = false;
  let prune = true;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--arch' && argv[i + 1]) {
      arch = argv[++i];
    } else if (arg.startsWith('--arch=')) {
      arch = arg.slice('--arch='.length);
    } else if (arg === '--platform' && argv[i + 1]) {
      platform = argv[++i];
    } else if (arg.startsWith('--platform=')) {
      platform = arg.slice('--platform='.length);
    } else if (arg === '--clean' || arg === '--force') {
      clean = true;
    } else if (arg === '--no-prune') {
      prune = false;
    }
  }

  // Normalize arch aliases (`x86_64` / `amd64` -> `x64`, `aarch64` -> `arm64`)
  const normArch =
    arch === 'x86_64' || arch === 'amd64' || arch === 'x64'
      ? 'x64'
      : arch === 'aarch64' || arch === 'arm64'
        ? 'arm64'
        : 'x64';

  const normPlatform =
    platform === 'win' || platform === 'windows' || platform === 'win32'
      ? 'win32'
      : platform === 'mac' || platform === 'macos' || platform === 'darwin'
        ? 'darwin'
        : 'linux';

  return { arch: normArch, platform: normPlatform, clean, prune };
}

const REQUIRED_PACKAGES = [
  'pip',
  'paramiko',
  'cryptography',
  'bcrypt',
  'pynacl',
  'cffi',
  'pycparser',
  'invoke',
  'numpy',
  'pandas',
  'matplotlib',
  'contourpy',
  'cycler',
  'fonttools',
  'kiwisolver',
  'packaging',
  'pillow',
  'pyparsing',
  'python-dateutil',
  'pytz',
  'tzdata',
  'six',
];

const PTH_CONTENT = [
  'python314.zip',
  '.',
  'Lib/site-packages',
  '../../libs/py/dist',
  '../../libs/py/target/release',
  '',
  '# Enable site module so pre-installed pip, paramiko, numpy, pandas, and matplotlib are discovered automatically',
  'import site',
  '',
].join('\n');

function getWindowsEmbedUrl(arch) {
  if (process.env.PYTHON_314T_URL) return process.env.PYTHON_314T_URL;
  const winArchTag = arch === 'arm64' ? 'arm64' : 'amd64';
  return `https://www.python.org/ftp/python/${PYTHON_VERSION}/python-${PYTHON_VERSION}t-embeddable-${winArchTag}.zip`;
}

async function resolveUnixStandaloneUrl(platform, arch) {
  if (process.env.PYTHON_314T_URL) return process.env.PYTHON_314T_URL;

  const targetTriple =
    platform === 'darwin'
      ? arch === 'arm64'
        ? 'aarch64-apple-darwin'
        : 'x86_64-apple-darwin'
      : arch === 'arm64'
        ? 'aarch64-unknown-linux-gnu'
        : 'x86_64-unknown-linux-gnu';

  // Query GitHub Releases API for the latest astral-sh/python-build-standalone 3.14 free-threaded asset
  try {
    const headers = { 'User-Agent': 'obox-python-setup' };
    if (process.env.GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }
    const apiRes = await fetch(
      'https://api.github.com/repos/astral-sh/python-build-standalone/releases/latest',
      { headers },
    );
    if (apiRes.ok) {
      const release = await apiRes.json();
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const found = assets.find((a) => {
        const name = String(a.name || '');
        return (
          name.startsWith('cpython-3.14.') &&
          name.includes('freethreaded') &&
          name.includes(`-${targetTriple}-`) &&
          name.endsWith('-install_only_stripped.tar.gz')
        );
      });
      if (found?.browser_download_url) {
        return found.browser_download_url;
      }
    }
  } catch {
    // Fall back to deterministic URL below
  }

  return `https://github.com/astral-sh/python-build-standalone/releases/download/${PBS_RELEASE_TAG}/cpython-${PYTHON_VERSION}+${PBS_RELEASE_TAG}-${targetTriple}-freethreaded-install_only_stripped.tar.gz`;
}

async function downloadBytes(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'obox-python-setup' } });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

function extractZipSafe(zipBytes, targetDir) {
  const entries = unzipSync(zipBytes);
  const resolvedTarget = path.resolve(targetDir);
  let count = 0;

  for (const [rawKey, bytes] of Object.entries(entries)) {
    const key = rawKey.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!key || key.endsWith('/')) continue;
    if (key.startsWith('/') || key.split('/').includes('..')) continue;

    const dest = path.resolve(resolvedTarget, key);
    if (dest !== resolvedTarget && !dest.startsWith(`${resolvedTarget}${path.sep}`)) continue;

    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
    count++;
  }
  return count;
}

function selectWheel(urls, platform, arch) {
  const wheels = urls.filter((u) => u.packagetype === 'bdist_wheel' && !u.yanked);
  const matchers = [];

  if (platform === 'win32') {
    const tag = arch === 'arm64' ? 'win_arm64' : 'win_amd64';
    matchers.push(
      (f) => f.includes(`cp314-cp314t-${tag}.whl`),
      (f) => f.includes(`cp314t-${tag}.whl`),
      (f) => f.includes(`abi3t-${tag}.whl`),
      (f) => f.includes(`cp314-cp314-${tag}.whl`),
      (f) => f.includes('py3-none-any.whl'),
      (f) => f.includes('py2.py3-none-any.whl'),
      (f) => f.includes(`abi3-${tag}.whl`),
    );
  } else if (platform === 'darwin') {
    const tag = arch === 'arm64' ? 'arm64' : 'x86_64';
    matchers.push(
      (f) => f.includes('cp314-cp314t-macosx') && (f.includes(`_${tag}.whl`) || f.includes('_universal2.whl')),
      (f) => f.includes('cp314t-macosx') && (f.includes(`_${tag}.whl`) || f.includes('_universal2.whl')),
      (f) => f.includes('abi3t-macosx') && (f.includes(`_${tag}.whl`) || f.includes('_universal2.whl')),
      (f) => f.includes('py3-none-any.whl'),
      (f) => f.includes('py2.py3-none-any.whl'),
      (f) => f.includes('abi3-macosx') && (f.includes(`_${tag}.whl`) || f.includes('_universal2.whl')),
    );
  } else {
    const tag = arch === 'arm64' ? 'aarch64' : 'x86_64';
    matchers.push(
      (f) => f.includes('cp314-cp314t-manylinux') && f.includes(`_${tag}.whl`),
      (f) => f.includes('cp314t-manylinux') && f.includes(`_${tag}.whl`),
      (f) => f.includes('abi3t-manylinux') && f.includes(`_${tag}.whl`),
      (f) => f.includes('py3-none-any.whl'),
      (f) => f.includes('py2.py3-none-any.whl'),
      (f) => f.includes('abi3-manylinux') && f.includes(`_${tag}.whl`),
    );
  }

  for (const match of matchers) {
    const found = wheels.find((w) => match(w.filename));
    if (found) return found;
  }
  return null;
}

function getSitePackagesDir(platform) {
  if (platform === 'win32') {
    return path.join(pyDir, 'Lib', 'site-packages');
  }
  const unixFreeThreaded = path.join(pyDir, 'lib', 'python3.14t', 'site-packages');
  const unixStd = path.join(pyDir, 'lib', 'python3.14', 'site-packages');
  if (fs.existsSync(path.join(pyDir, 'lib', 'python3.14t'))) {
    return unixFreeThreaded;
  }
  return unixStd;
}

function resolveWheelAcrossReleases(meta, platform, arch) {
  const latestWheel = selectWheel(meta.urls || [], platform, arch);
  if (latestWheel) {
    return { version: meta.info?.version || 'latest', wheel: latestWheel };
  }

  // Fallback across previous stable releases (e.g. darwin-x64 universal2 wheels on cryptography/bcrypt)
  const releases = meta.releases && typeof meta.releases === 'object' ? meta.releases : {};
  const versions = Object.keys(releases).reverse();
  for (const ver of versions) {
    if (/(a|b|rc|dev)\d*$/i.test(ver)) continue;
    const files = Array.isArray(releases[ver]) ? releases[ver] : [];
    const candidate = selectWheel(files, platform, arch);
    if (candidate) {
      return { version: ver, wheel: candidate };
    }
  }
  return null;
}

async function installWheelFromPyPI(pkgName, platform, arch, sitePackagesDir) {
  const metaRes = await fetch(`https://pypi.org/pypi/${pkgName}/json`, {
    headers: { 'User-Agent': 'obox-python-setup' },
  });
  if (!metaRes.ok) {
    throw new Error(`Failed to fetch PyPI metadata for ${pkgName}: HTTP ${metaRes.status}`);
  }
  const meta = await metaRes.json();
  const resolved = resolveWheelAcrossReleases(meta, platform, arch);
  if (!resolved) {
    throw new Error(`No compatible cp314t (${platform}-${arch}) or pure-Python wheel found for ${pkgName}`);
  }

  const { version, wheel } = resolved;
  console.log(
    `[obox:python] Installing ${pkgName} ${version} (${wheel.filename}, ${(wheel.size / 1048576).toFixed(2)} MB)...`,
  );
  const bytes = await downloadBytes(wheel.url);
  const extracted = extractZipSafe(bytes, sitePackagesDir);
  console.log(
    `[obox:python]   -> extracted ${extracted} files into ${path.relative(rootDir, sitePackagesDir)}`,
  );
}

function readInstalledArchMarker() {
  try {
    if (fs.existsSync(archMarkerPath)) {
      return JSON.parse(fs.readFileSync(archMarkerPath, 'utf-8'));
    }
  } catch {
    // Ignore corrupt marker
  }
  return null;
}

async function main() {
  const { arch, platform, clean, prune } = parseCliArgs(process.argv.slice(2));
  const currentMarker = readInstalledArchMarker();
  const archMismatch =
    currentMarker && (currentMarker.arch !== arch || currentMarker.platform !== platform);

  if (clean || archMismatch) {
    console.log(
      `[obox:python] ${archMismatch ? `Switching Python 3.14t runtime (${currentMarker.platform}-${currentMarker.arch} -> ${platform}-${arch})` : 'Cleaning existing python/3.14t directory'}...`,
    );
    fs.rmSync(pyDir, { recursive: true, force: true });
  }

  fs.mkdirSync(pyDir, { recursive: true });

  // 1. Provision embedded Python 3.14t runtime for target platform + arch
  if (platform === 'win32') {
    const dllPath = path.join(pyDir, 'python314t.dll');
    if (!fs.existsSync(dllPath)) {
      const url = getWindowsEmbedUrl(arch);
      console.log(`[obox:python] Downloading Windows ${arch} embeddable runtime: ${url}`);
      const zipBytes = await downloadBytes(url);
      const count = extractZipSafe(zipBytes, pyDir);
      console.log(`[obox:python] Extracted ${count} Python 3.14t (${arch}) files into python/3.14t/`);
    } else {
      console.log(`[obox:python] Windows ${arch} python314t.dll already present in python/3.14t/`);
    }

    fs.writeFileSync(path.join(pyDir, 'python314t._pth'), PTH_CONTENT, 'utf-8');
    fs.writeFileSync(path.join(pyDir, 'python314._pth'), PTH_CONTENT, 'utf-8');
  } else {
    const binPy = path.join(pyDir, 'bin', 'python3.14t');
    const binPy3 = path.join(pyDir, 'bin', 'python3');
    if (!fs.existsSync(binPy) && !fs.existsSync(binPy3)) {
      const url = await resolveUnixStandaloneUrl(platform, arch);
      console.log(`[obox:python] Downloading ${platform}-${arch} standalone 3.14t runtime: ${url}`);
      const tarBytes = await downloadBytes(url);
      const tmpArchive = path.join(os.tmpdir(), `obox-py314t-${platform}-${arch}.tar.gz`);
      fs.writeFileSync(tmpArchive, tarBytes);
      try {
        execFileSync('tar', ['-xzf', tmpArchive, '-C', pyDir, '--strip-components=1'], {
          stdio: 'inherit',
        });
      } finally {
        fs.rmSync(tmpArchive, { force: true });
      }
      console.log(`[obox:python] Extracted ${platform}-${arch} Python 3.14t into python/3.14t/`);
    } else {
      console.log(`[obox:python] ${platform}-${arch} Python 3.14t already present in python/3.14t/`);
    }
  }

  // 2. Install matching cp314t wheels for numpy, pandas, matplotlib, and runtime dependencies
  const sitePackagesDir = getSitePackagesDir(platform);
  fs.mkdirSync(sitePackagesDir, { recursive: true });
  await Promise.all(
    REQUIRED_PACKAGES.map((pkg) => installWheelFromPyPI(pkg, platform, arch, sitePackagesDir)),
  );

  // 3. Record target platform/arch marker so CI & packaging can verify architecture alignment
  fs.writeFileSync(
    archMarkerPath,
    JSON.stringify(
      {
        pythonVersion: `${PYTHON_VERSION}t`,
        platform,
        arch,
        freeThreaded: true,
        provisionedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
    'utf-8',
  );

  // 4. Optimize packaged Python footprint (strip tests, headers, stubs, caches, sample datasets)
  if (prune) {
    optimizePythonRuntime(pyDir);
  }

  console.log(
    `[obox:python] Embedded Python ${PYTHON_VERSION}t (${platform}-${arch}) with numpy, pandas, and matplotlib is ready!`,
  );
}

main().catch((err) => {
  console.error('[obox:python] Provision failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
