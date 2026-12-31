import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync, zipSync } from 'fflate/browser';
import type { ElectronModule } from '../types';
import { compilePythonToPyd, getPythonRuntimeInfo } from './pyRuntime';

const MAX_OIX_SIZE_BYTES = 200 * 1024 * 1024;
const MAX_OIX_ENTRIES = 20_000;
const PY_IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const SKIP_DIRS = new Set(['data', 'storage', '__pycache__', 'node_modules', '.git']);

export interface OixPyFileEntry {
  relPath: string;
  sizeBytes: number;
  moduleName: string;
  packageDir: string | null;
  isEntry: boolean;
  isInit: boolean;
}

export interface OixPyManifestSummary {
  id: string;
  name: string;
  version: string;
  author: string;
  runtime: string;
  main: string | null;
  target: string | null;
  description: string;
}

export interface OixPyAnalyzeResult {
  ok: boolean;
  oixPath: string;
  fileName: string;
  archiveSizeBytes: number;
  rootPrefix: string;
  manifest: OixPyManifestSummary | null;
  pythonFiles: OixPyFileEntry[];
  existingBinaries: string[];
  totalEntries: number;
  otherFilesCount: number;
  pythonReady: boolean;
  nuitkaVersion: string | null;
  pythonVersion: string | null;
  targetPlatform: string;
  binaryExt: '.pyd' | '.so';
  error?: string;
}

export interface OixPyCompileOptions {
  sourceOixPath: string;
  outputOixPath?: string;
  compiler?: 'auto' | 'mingw64' | 'msvc' | 'clang' | 'gcc';
  jobs?: number;
  includePackages?: string[];
  timeoutMs?: number;
}

export interface OixPyCompiledModuleItem {
  sourceRelPath: string;
  kind: 'file' | 'package';
  moduleName: string;
  outputRelPath: string | null;
  sizeBytes: number;
  durationMs: number;
  ok: boolean;
  error?: string;
}

export interface OixPyCompileResult {
  ok: boolean;
  sourceOixPath: string;
  outputOixPath: string | null;
  outputSizeBytes: number;
  compiledModules: OixPyCompiledModuleItem[];
  removedPyCount: number;
  remainingPyCount: number;
  manifestUpdated: boolean;
  updatedMain: string | null;
  totalDurationMs: number;
  logs: string;
  error?: string;
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

function isSafeArchiveEntryPath(rawPath: string): boolean {
  if (!rawPath || rawPath.includes('\0')) return false;
  const norm = rawPath.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[A-Za-z]:/.test(norm)) return false;
  const parts = norm.split('/');
  for (const part of parts) {
    if (part === '..') return false;
  }
  return true;
}

function detectArchiveRootPrefix(entryNames: string[]): string {
  const cleanFiles = entryNames
    .map((n) => n.replace(/\\/g, '/'))
    .filter((n) => n && !n.endsWith('/'));

  if (cleanFiles.includes('manifest.json')) {
    return '';
  }

  const manifestEntry = cleanFiles.find((n) => {
    const parts = n.split('/');
    return parts.length === 2 && parts[1] === 'manifest.json';
  });
  if (manifestEntry) {
    const prefix = `${manifestEntry.split('/')[0]}/`;
    const allUnderPrefix = cleanFiles.every((n) => n.startsWith(prefix));
    if (allUnderPrefix) return prefix;
  }

  return '';
}

function isSkippedRelativePath(relPath: string): boolean {
  const parts = normalizePosix(relPath).split('/').filter(Boolean);
  return parts.some((seg) => SKIP_DIRS.has(seg.toLowerCase()));
}

function inferModuleNameFromRelPath(relPath: string, isEntryPythonRuntime: boolean): string {
  if (isEntryPythonRuntime) return 'index';
  const base = path.posix.basename(relPath, '.py');
  if (PY_IDENTIFIER_RE.test(base)) return base;
  const sanitized = base.replace(/[^A-Za-z0-9_]/g, '_');
  const prefixed = /^[A-Za-z_]/.test(sanitized) ? sanitized : `m_${sanitized}`;
  return prefixed.slice(0, 120) || 'module';
}

function parseManifestSummary(rawJson: string): OixPyManifestSummary | null {
  try {
    const obj = JSON.parse(rawJson) as Record<string, unknown>;
    if (!obj || typeof obj !== 'object') return null;
    const resolveName = (val: unknown): string => {
      if (typeof val === 'string') return val;
      if (val && typeof val === 'object') {
        const rec = val as Record<string, unknown>;
        return String(rec['zh-CN'] ?? rec['en-US'] ?? Object.values(rec)[0] ?? '');
      }
      return '';
    };
    return {
      id: String(obj.id ?? ''),
      name: resolveName(obj.name),
      version: String(obj.version ?? ''),
      author: String(obj.author ?? obj.publisher ?? ''),
      runtime: String(obj.runtime ?? 'js'),
      main: typeof obj.main === 'string' && obj.main.trim() ? normalizePosix(obj.main.trim()) : null,
      target: typeof obj.target === 'string' && obj.target.trim() ? obj.target.trim() : null,
      description: resolveName(obj.description),
    };
  } catch {
    return null;
  }
}

function readAndUnzipOix(oixPath: string): {
  resolvedPath: string;
  sizeBytes: number;
  entries: Record<string, Uint8Array>;
  rootPrefix: string;
} {
  const raw = String(oixPath ?? '').trim();
  if (!raw || raw.includes('\0')) {
    throw new Error('请选择有效的 .oix 扩展包文件。');
  }
  const resolvedPath = path.resolve(raw);
  if (!resolvedPath.toLowerCase().endsWith('.oix')) {
    throw new Error('仅支持分析或编译 .oix 格式的扩展包文件。');
  }
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`找不到扩展包文件: ${resolvedPath}`);
  }
  const st = fs.statSync(resolvedPath);
  if (!st.isFile()) {
    throw new Error('所选路径不是有效的文件。');
  }
  if (st.size > MAX_OIX_SIZE_BYTES) {
    throw new Error(`扩展包体积超过 200 MB 上限 (${Math.round(st.size / 1048576)} MB)。`);
  }

  const rawBuf = fs.readFileSync(resolvedPath);
  const entries = unzipSync(new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength));
  const names = Object.keys(entries);
  if (names.length > MAX_OIX_ENTRIES) {
    throw new Error(`扩展包内文件条目数过多 (${names.length})。`);
  }
  for (const name of names) {
    if (!isSafeArchiveEntryPath(name)) {
      throw new Error(`检测到不安全的压缩包路径条目: ${name}`);
    }
  }
  const rootPrefix = detectArchiveRootPrefix(names);
  return { resolvedPath, sizeBytes: st.size, entries, rootPrefix };
}

function findTopLevelPackageDirsFromRelPaths(pyRelPaths: string[]): Map<string, string[]> {
  // Identify all directories containing __init__.py (excluding root '.' itself)
  const initDirs = new Set<string>();
  for (const rel of pyRelPaths) {
    if (path.posix.basename(rel) === '__init__.py') {
      const dir = path.posix.dirname(rel);
      if (dir && dir !== '.') {
        initDirs.add(dir);
      }
    }
  }

  // Keep only outermost package directories (not nested inside another package dir)
  const topPkgDirs = Array.from(initDirs)
    .filter((dir) => {
      const parts = dir.split('/');
      for (let i = 1; i < parts.length; i++) {
        if (initDirs.has(parts.slice(0, i).join('/'))) {
          return false;
        }
      }
      return true;
    })
    .sort();

  const pkgMap = new Map<string, string[]>();
  for (const dir of topPkgDirs) {
    const members = pyRelPaths.filter((rel) => rel.startsWith(`${dir}/`)).sort();
    pkgMap.set(dir, members);
  }
  return pkgMap;
}

export async function analyzeOixPythonPackage(
  oixPath: string,
  app?: ElectronModule['app'],
): Promise<OixPyAnalyzeResult> {
  const binaryExt: '.pyd' | '.so' = process.platform === 'win32' ? '.pyd' : '.so';
  const targetPlatform = `${process.platform}-${process.arch}`;
  const runtimeInfo = await getPythonRuntimeInfo(app).catch(() => null);

  try {
    const { resolvedPath, sizeBytes, entries, rootPrefix } = readAndUnzipOix(oixPath);

    let manifest: OixPyManifestSummary | null = null;
    const manifestKey = `${rootPrefix}manifest.json`;
    if (entries[manifestKey]) {
      manifest = parseManifestSummary(strFromU8(entries[manifestKey]));
    }

    const rawPyEntries: Array<{ relPath: string; sizeBytes: number }> = [];
    const existingBinaries: string[] = [];
    let totalEntries = 0;
    let otherFilesCount = 0;

    for (const [rawKey, data] of Object.entries(entries)) {
      const normKey = rawKey.replace(/\\/g, '/');
      if (!normKey || normKey.endsWith('/')) continue;
      const rel = rootPrefix && normKey.startsWith(rootPrefix) ? normKey.slice(rootPrefix.length) : normKey;
      if (!rel) continue;
      totalEntries++;

      const lower = rel.toLowerCase();
      if (lower.endsWith('.py') && !isSkippedRelativePath(rel)) {
        rawPyEntries.push({ relPath: rel, sizeBytes: data.byteLength });
      } else if (lower.endsWith('.pyd') || lower.endsWith('.so')) {
        existingBinaries.push(rel);
      } else {
        otherFilesCount++;
      }
    }

    rawPyEntries.sort((a, b) => a.relPath.localeCompare(b.relPath));
    const pkgMap = findTopLevelPackageDirsFromRelPaths(rawPyEntries.map((item) => item.relPath));
    const mainNorm = manifest?.main ? normalizePosix(manifest.main).replace(/^\.\//, '') : null;

    const pythonFiles: OixPyFileEntry[] = rawPyEntries.map((item) => {
      let packageDir: string | null = null;
      for (const dir of pkgMap.keys()) {
        if (item.relPath.startsWith(`${dir}/`)) {
          packageDir = dir;
          break;
        }
      }
      const isEntry = Boolean(mainNorm && item.relPath === mainNorm);
      const isEntryPythonRuntime = isEntry && manifest?.runtime === 'python';
      const moduleName = packageDir
        ? path.posix.basename(packageDir)
        : inferModuleNameFromRelPath(item.relPath, isEntryPythonRuntime);
      return {
        relPath: item.relPath,
        sizeBytes: item.sizeBytes,
        moduleName,
        packageDir,
        isEntry,
        isInit: path.posix.basename(item.relPath) === '__init__.py',
      };
    });

    return {
      ok: true,
      oixPath: resolvedPath.replace(/\\/g, '/'),
      fileName: path.basename(resolvedPath),
      archiveSizeBytes: sizeBytes,
      rootPrefix,
      manifest,
      pythonFiles,
      existingBinaries: existingBinaries.sort(),
      totalEntries,
      otherFilesCount,
      pythonReady: Boolean(runtimeInfo?.ready && runtimeInfo.packages.nuitka),
      nuitkaVersion: runtimeInfo?.packages.nuitka ?? null,
      pythonVersion: runtimeInfo?.pythonVersion ?? null,
      targetPlatform,
      binaryExt,
    };
  } catch (err) {
    return {
      ok: false,
      oixPath: String(oixPath ?? ''),
      fileName: oixPath ? path.basename(String(oixPath)) : '',
      archiveSizeBytes: 0,
      rootPrefix: '',
      manifest: null,
      pythonFiles: [],
      existingBinaries: [],
      totalEntries: 0,
      otherFilesCount: 0,
      pythonReady: Boolean(runtimeInfo?.ready && runtimeInfo.packages.nuitka),
      nuitkaVersion: runtimeInfo?.packages.nuitka ?? null,
      pythonVersion: runtimeInfo?.pythonVersion ?? null,
      targetPlatform,
      binaryExt,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function walkFilesRecursive(baseDir: string, currentDir = baseDir): string[] {
  const out: string[] = [];
  if (!fs.existsSync(currentDir)) return out;
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      out.push(...walkFilesRecursive(baseDir, full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function purgePythonArtifacts(rootDir: string, currentDir = rootDir): number {
  let removedPy = 0;
  if (!fs.existsSync(currentDir)) return 0;

  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    const relFromRoot = normalizePosix(path.relative(rootDir, full));
    const lowerName = entry.name.toLowerCase();

    if (entry.isDirectory()) {
      if (relFromRoot === 'data' || relFromRoot === 'storage') {
        continue;
      }
      if (
        lowerName === '__pycache__' ||
        lowerName.endsWith('.build') ||
        lowerName.endsWith('.dist') ||
        lowerName.endsWith('.onefile-build') ||
        lowerName.startsWith('.obox-nuitka-stage-')
      ) {
        fs.rmSync(full, { recursive: true, force: true });
        continue;
      }
      removedPy += purgePythonArtifacts(rootDir, full);
      // Prune directory if now completely empty
      try {
        if (fs.readdirSync(full).length === 0) {
          fs.rmdirSync(full);
        }
      } catch {
        // Ignore non-empty dir
      }
    } else if (entry.isFile()) {
      if (lowerName.endsWith('.py')) {
        fs.unlinkSync(full);
        removedPy++;
      } else if (
        lowerName.endsWith('.pyc') ||
        lowerName.endsWith('.pyo') ||
        lowerName.endsWith('.pyi')
      ) {
        fs.unlinkSync(full);
      }
    }
  }
  return removedPy;
}

export async function compileOixPythonPackage(
  options: OixPyCompileOptions,
  app?: ElectronModule['app'],
): Promise<OixPyCompileResult> {
  const startedAll = Date.now();
  const binaryExt: '.pyd' | '.so' = process.platform === 'win32' ? '.pyd' : '.so';
  const compiledModules: OixPyCompiledModuleItem[] = [];
  const logLines: string[] = [];

  const fail = (error: string, sourcePath = String(options?.sourceOixPath ?? '')): OixPyCompileResult => ({
    ok: false,
    sourceOixPath: sourcePath,
    outputOixPath: null,
    outputSizeBytes: 0,
    compiledModules,
    removedPyCount: 0,
    remainingPyCount: 0,
    manifestUpdated: false,
    updatedMain: null,
    totalDurationMs: Date.now() - startedAll,
    logs: logLines.join('\n'),
    error,
  });

  // Verify Nuitka runtime readiness upfront
  const runtimeInfo = await getPythonRuntimeInfo(app).catch(() => null);
  if (!runtimeInfo?.ready || !runtimeInfo.pythonExecutable) {
    return fail('未检测到 obox 内置 Python 3.14t 运行时，请先确认 Python 环境完整。');
  }
  if (!runtimeInfo.packages.nuitka) {
    return fail('obox 内置 Python 环境中未检测到 Nuitka，请先在「设置 → Python 环境」中安装 nuitka。');
  }

  let parsed: ReturnType<typeof readAndUnzipOix>;
  try {
    parsed = readAndUnzipOix(options?.sourceOixPath ?? '');
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  const { resolvedPath: sourceResolved, entries, rootPrefix } = parsed;

  const rawOut = typeof options?.outputOixPath === 'string' ? options.outputOixPath.trim() : '';
  if (rawOut.includes('\0')) {
    return fail('输出路径包含非法字符。', sourceResolved);
  }
  const defaultOutPath = path.join(
    path.dirname(sourceResolved),
    `${path.basename(sourceResolved, path.extname(sourceResolved))}-compiled.oix`,
  );
  const resolvedOutputPath = path.resolve(rawOut || defaultOutPath);
  if (!resolvedOutputPath.toLowerCase().endsWith('.oix')) {
    return fail('输出文件路径必须以 .oix 结尾。', sourceResolved);
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obox-oix-pycompile-'));
  const extRoot = path.join(workDir, 'ext');
  fs.mkdirSync(extRoot, { recursive: true });

  try {
    logLines.push(`[obox-py-compiler] Source: ${sourceResolved.replace(/\\/g, '/')}`);
    logLines.push(
      `[obox-py-compiler] Runtime: Python ${runtimeInfo.pythonVersion ?? '3.14t'} | Nuitka ${runtimeInfo.packages.nuitka}`,
    );

    // 1. Extract archive entries safely into extRoot
    for (const [rawKey, data] of Object.entries(entries)) {
      const normKey = rawKey.replace(/\\/g, '/');
      if (!normKey || normKey.endsWith('/')) continue;
      const rel = rootPrefix && normKey.startsWith(rootPrefix) ? normKey.slice(rootPrefix.length) : normKey;
      if (!rel) continue;
      const destPath = path.resolve(extRoot, ...rel.split('/'));
      if (destPath !== extRoot && !destPath.startsWith(`${extRoot}${path.sep}`)) {
        throw new Error(`路径越界: ${rel}`);
      }
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    }

    // 2. Read manifest.json if present
    const manifestPath = path.join(extRoot, 'manifest.json');
    let manifestObj: Record<string, unknown> | null = null;
    let manifestMainNorm: string | null = null;
    if (fs.existsSync(manifestPath)) {
      try {
        manifestObj = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Record<string, unknown>;
        if (typeof manifestObj.main === 'string' && manifestObj.main.trim()) {
          manifestMainNorm = normalizePosix(manifestObj.main.trim()).replace(/^\.\//, '');
        }
      } catch {
        manifestObj = null;
      }
    }

    // 3. Inventory all .py files in extRoot (excluding data/storage/__pycache__)
    const allExtractedFiles = walkFilesRecursive(extRoot);
    const pyRelPaths = allExtractedFiles
      .map((full) => normalizePosix(path.relative(extRoot, full)))
      .filter((rel) => rel.toLowerCase().endsWith('.py') && !isSkippedRelativePath(rel))
      .sort();

    if (pyRelPaths.length === 0) {
      return fail('该 .oix 扩展包中未发现需要编译的 Python (.py) 文件。', sourceResolved);
    }

    const pkgMap = findTopLevelPackageDirsFromRelPaths(pyRelPaths);
    const handledInPackages = new Set<string>();
    for (const members of pkgMap.values()) {
      for (const m of members) handledInPackages.add(m);
    }

    const standalonePyRelPaths = pyRelPaths.filter((rel) => !handledInPackages.has(rel));
    const extraIncludePackages = Array.isArray(options.includePackages)
      ? options.includePackages.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      : [];

    const compiledMainRelBySource = new Map<string, string>();

    // Helper to normalize compiled output to `<moduleName>.pyd` (win32) or `<moduleName>.so` (POSIX)
    const normalizeCompiledArtifact = (
      rawOutputPath: string,
      outputDir: string,
      moduleName: string,
    ): string => {
      const targetName = `${moduleName}${binaryExt}`;
      const targetPath = path.join(outputDir, targetName);
      if (path.resolve(rawOutputPath) !== path.resolve(targetPath)) {
        if (fs.existsSync(targetPath)) {
          fs.unlinkSync(targetPath);
        }
        fs.renameSync(rawOutputPath, targetPath);
      }
      return targetPath;
    };

    // 4a. Compile top-level Python packages as single Nuitka package modules
    for (const [pkgRelDir] of pkgMap.entries()) {
      const pkgAbsDir = path.resolve(extRoot, ...pkgRelDir.split('/'));
      const pkgOutputDir = path.dirname(pkgAbsDir);
      const pkgName = path.posix.basename(pkgRelDir);
      logLines.push(`[nuitka] Compiling package: ${pkgRelDir}/ -> ${pkgName}${binaryExt}`);

      const res = await compilePythonToPyd(
        {
          sourcePath: pkgAbsDir,
          outputDir: pkgOutputDir,
          outputName: pkgName,
          includePackages: Array.from(new Set([pkgName, ...extraIncludePackages])),
          removeOutput: true,
          noPyiFile: true,
          assumeYesForDownloads: true,
          compiler: options.compiler,
          jobs: options.jobs,
          timeoutMs: options.timeoutMs,
        },
        app,
      );

      if (res.stdout.trim()) logLines.push(res.stdout.trim());
      if (res.stderr.trim()) logLines.push(res.stderr.trim());

      if (!res.ok || !res.outputPath || !fs.existsSync(res.outputPath)) {
        const errMsg = res.error || res.stderr || `Nuitka 编译包 ${pkgRelDir} 失败`;
        compiledModules.push({
          sourceRelPath: `${pkgRelDir}/`,
          kind: 'package',
          moduleName: pkgName,
          outputRelPath: null,
          sizeBytes: 0,
          durationMs: res.durationMs,
          ok: false,
          error: errMsg,
        });
        return fail(`编译 Python 包 "${pkgRelDir}" 失败: ${errMsg}`, sourceResolved);
      }

      const finalAbs = normalizeCompiledArtifact(res.outputPath, pkgOutputDir, pkgName);
      const finalRel = normalizePosix(path.relative(extRoot, finalAbs));
      const finalSize = fs.statSync(finalAbs).size;

      compiledModules.push({
        sourceRelPath: `${pkgRelDir}/`,
        kind: 'package',
        moduleName: pkgName,
        outputRelPath: finalRel,
        sizeBytes: finalSize,
        durationMs: res.durationMs,
        ok: true,
      });

      if (manifestMainNorm && manifestMainNorm.startsWith(`${pkgRelDir}/`)) {
        compiledMainRelBySource.set(manifestMainNorm, finalRel);
      }
    }

    // 4b. Compile all standalone .py modules
    for (const relPath of standalonePyRelPaths) {
      const absSource = path.resolve(extRoot, ...relPath.split('/'));
      const isEntry = Boolean(manifestMainNorm && relPath === manifestMainNorm);
      const isEntryPythonRuntime = isEntry && manifestObj?.runtime === 'python';
      const moduleName = inferModuleNameFromRelPath(relPath, isEntryPythonRuntime);
      const outputDir = isEntryPythonRuntime ? extRoot : path.dirname(absSource);

      logLines.push(`[nuitka] Compiling module: ${relPath} -> ${moduleName}${binaryExt}`);

      const res = await compilePythonToPyd(
        {
          sourcePath: absSource,
          outputDir,
          outputName: moduleName,
          includePackages: extraIncludePackages,
          removeOutput: true,
          noPyiFile: true,
          assumeYesForDownloads: true,
          compiler: options.compiler,
          jobs: options.jobs,
          timeoutMs: options.timeoutMs,
        },
        app,
      );

      if (res.stdout.trim()) logLines.push(res.stdout.trim());
      if (res.stderr.trim()) logLines.push(res.stderr.trim());

      if (!res.ok || !res.outputPath || !fs.existsSync(res.outputPath)) {
        const errMsg = res.error || res.stderr || `Nuitka 编译模块 ${relPath} 失败`;
        compiledModules.push({
          sourceRelPath: relPath,
          kind: 'file',
          moduleName,
          outputRelPath: null,
          sizeBytes: 0,
          durationMs: res.durationMs,
          ok: false,
          error: errMsg,
        });
        return fail(`编译 "${relPath}" 失败: ${errMsg}`, sourceResolved);
      }

      const finalAbs = normalizeCompiledArtifact(res.outputPath, outputDir, moduleName);
      const finalRel = normalizePosix(path.relative(extRoot, finalAbs));
      const finalSize = fs.statSync(finalAbs).size;

      compiledModules.push({
        sourceRelPath: relPath,
        kind: 'file',
        moduleName,
        outputRelPath: finalRel,
        sizeBytes: finalSize,
        durationMs: res.durationMs,
        ok: true,
      });

      if (isEntry) {
        compiledMainRelBySource.set(relPath, finalRel);
      }
    }

    // 5. Purge ALL .py / .pyc / .pyo / .pyi / __pycache__ / *.build artifacts
    const removedPyCount = purgePythonArtifacts(extRoot);

    // 6. Hard safety verification: ZERO .py files may remain in the repackaged extension
    const remainingPyFiles = walkFilesRecursive(extRoot)
      .map((full) => normalizePosix(path.relative(extRoot, full)))
      .filter((rel) => rel.toLowerCase().endsWith('.py'));

    if (remainingPyFiles.length > 0) {
      return fail(
        `校验失败：打包目录中仍残留 ${remainingPyFiles.length} 个 .py 文件 (${remainingPyFiles.slice(0, 3).join(', ')})。`,
        sourceResolved,
      );
    }

    // 7. Update manifest.json if manifest.main pointed to a compiled .py file
    let manifestUpdated = false;
    let updatedMain: string | null = null;
    if (manifestObj && manifestMainNorm && compiledMainRelBySource.has(manifestMainNorm)) {
      updatedMain = compiledMainRelBySource.get(manifestMainNorm) ?? null;
      if (updatedMain) {
        manifestObj.main = updatedMain;
        if (manifestObj.runtime === 'python' && !manifestObj.target) {
          manifestObj.target = `${process.platform}-${process.arch}`;
        }
        fs.writeFileSync(manifestPath, `${JSON.stringify(manifestObj, null, 2)}\n`, 'utf-8');
        manifestUpdated = true;
        logLines.push(`[manifest] Updated manifest.main -> "${updatedMain}"`);
      }
    }

    // 8. Repackage into .oix archive atomically
    const zipEntries: Record<string, Uint8Array> = {};
    for (const fullPath of walkFilesRecursive(extRoot)) {
      const rel = normalizePosix(path.relative(extRoot, fullPath));
      if (!rel) continue;
      const entryKey = rootPrefix ? `${rootPrefix}${rel}` : rel;
      const buf = fs.readFileSync(fullPath);
      zipEntries[entryKey] = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }

    const zipped = zipSync(zipEntries, { level: 6 });
    fs.mkdirSync(path.dirname(resolvedOutputPath), { recursive: true });
    const tempOutPath = `${resolvedOutputPath}.tmp-${Date.now()}`;
    fs.writeFileSync(tempOutPath, Buffer.from(zipped.buffer, zipped.byteOffset, zipped.byteLength));
    fs.renameSync(tempOutPath, resolvedOutputPath);

    const outputSizeBytes = fs.statSync(resolvedOutputPath).size;
    logLines.push(
      `[obox-py-compiler] Done: ${compiledModules.length} compiled, ${removedPyCount} .py removed, 0 .py remaining -> ${resolvedOutputPath.replace(/\\/g, '/')}`,
    );

    return {
      ok: true,
      sourceOixPath: sourceResolved.replace(/\\/g, '/'),
      outputOixPath: resolvedOutputPath.replace(/\\/g, '/'),
      outputSizeBytes,
      compiledModules,
      removedPyCount,
      remainingPyCount: 0,
      manifestUpdated,
      updatedMain,
      totalDurationMs: Date.now() - startedAll,
      logs: logLines.join('\n'),
    };
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err), sourceResolved);
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // Ignore temp cleanup failure
    }
  }
}
