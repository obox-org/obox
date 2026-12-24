import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getOboxNativeAddon } from '../native/oboxNative';
import { getProxyConfig, getProxyEnvForSubprocess } from '../system/netProxy';
import type { ElectronModule } from '../types';

export interface MainPyExecOptions {
  globals?: Record<string, unknown>;
  timeoutMs?: number;
  forceNative?: boolean;
}

export interface MainPyExecResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  resultRepr?: string | null;
  usesMatplotlib: boolean;
  recommendedBackend: 'python3.14t-pyo3' | 'matplotlib-webagg';
  durationMs: number;
  runtime: string;
  error?: string;
}

export interface MainPyRuntimeInfo {
  pythonDir: string;
  pythonExecutable: string | null;
  pydPath: string | null;
  ready: boolean;
  pythonVersion?: string;
  freeThreaded?: boolean;
  packages: {
    numpy: string | null;
    pandas: string | null;
    matplotlib: string | null;
    pip: string | null;
    paramiko: string | null;
    nuitka: string | null;
  };
  error?: string;
}

export interface MainPyPackageEntry {
  name: string;
  version: string;
}

export interface MainPyPackageListResult {
  ok: boolean;
  pythonPath: string | null;
  pythonVersion?: string;
  pipVersion?: string | null;
  packages: MainPyPackageEntry[];
  error?: string;
}

export interface MainPyPipActionResult {
  ok: boolean;
  package: string;
  stdout: string;
  stderr: string;
  durationMs: number;
  error?: string;
}

export interface MainPyCompilePydOptions {
  sourcePath: string;
  outputDir?: string;
  outputName?: string;
  includePackages?: string[];
  removeOutput?: boolean;
  noPyiFile?: boolean;
  jobs?: number;
  compiler?: 'auto' | 'mingw64' | 'msvc' | 'clang' | 'gcc';
  assumeYesForDownloads?: boolean;
  timeoutMs?: number;
}

export interface MainPyCompilePydResult {
  ok: boolean;
  sourcePath: string;
  outputDir: string;
  outputPath: string | null;
  moduleName: string;
  stdout: string;
  stderr: string;
  durationMs: number;
  error?: string;
}

export interface MainPyCallFileOptions {
  filePath: string;
  functionName: string;
  args?: unknown[];
  kwargs?: Record<string, unknown>;
  moduleName?: string;
  sysPaths?: string[];
  reload?: boolean;
  cwd?: string;
  timeoutMs?: number;
}

export interface MainPyCallFileResult {
  ok: boolean;
  result: unknown;
  resultRepr?: string | null;
  stdout: string;
  stderr: string;
  filePath: string;
  fileType: 'py' | 'pyd';
  moduleName: string;
  functionName: string;
  durationMs: number;
  runtime: string;
  error?: string;
}

export interface MainPyRunFileOptions {
  globals?: Record<string, unknown>;
  args?: string[];
  sysPaths?: string[];
  cwd?: string;
  timeoutMs?: number;
}

export interface MainPyWebAggResponse {
  ok: boolean;
  stdout?: string;
  stderr?: string;
  error?: string | null;
  durationMs?: number;
  figureCount?: number;
  width?: number;
  height?: number;
  dpr?: number;
  subplots?: {
    left: number;
    right: number;
    bottom: number;
    top: number;
    wspace: number;
    hspace: number;
  };
  toolbarState?: {
    mode: 'none' | 'pan' | 'zoom';
    canBack: boolean;
    canForward: boolean;
    subplots: {
      left: number;
      right: number;
      bottom: number;
      top: number;
      wspace: number;
      hspace: number;
    };
  };
  messages?: Array<
    | { kind: 'json'; data: Record<string, unknown> }
    | { kind: 'binary'; mime: string; data: string }
  >;
  pngBase64?: string;
  backend?: string;
}

const PERSISTENT_PYD_WORKER = `
import json, sys
for raw_line in sys.stdin:
    line = raw_line.strip()
    if not line:
        continue
    req_id = None
    try:
        req = json.loads(line)
        req_id = req.get("id")
        pyd_dir = req.get("pydDir")
        if pyd_dir and pyd_dir not in sys.path:
            sys.path.insert(0, pyd_dir)
        import obox_py
        action = req.get("action", "exec")
        if action == "runtime_info":
            raw_out = obox_py.runtime_info()
        elif action == "webagg":
            raw_out = obox_py.webagg_command(json.dumps(req.get("command") or {}))
        else:
            raw_out = obox_py.exec(req.get("code", ""), req.get("globalsJson"))
        sys.stdout.write(json.dumps({"id": req_id, "ok": True, "raw": raw_out}) + "\\n")
        sys.stdout.flush()
    except Exception as exc:
        sys.stdout.write(json.dumps({"id": req_id, "ok": False, "error": str(exc)}) + "\\n")
        sys.stdout.flush()
`.trim();

export function detectMatplotlibCode(code: string): boolean {
  const lower = code.toLowerCase();
  return (
    lower.includes('import matplotlib') ||
    lower.includes('from matplotlib') ||
    lower.includes('matplotlib.pyplot') ||
    lower.includes('plt.') ||
    lower.includes('mpl_toolkits')
  );
}

function resolveBaseDir(app?: ElectronModule['app']): string {
  const electronProcess = process as NodeJS.Process & { resourcesPath?: string };
  if (app?.isPackaged && electronProcess.resourcesPath) {
    return electronProcess.resourcesPath;
  }
  return process.cwd();
}

export function locateEmbeddedPython(app?: ElectronModule['app']): {
  pythonDir: string;
  pythonExecutable: string | null;
  pydPath: string | null;
  pydDir: string | null;
} {
  const baseDir = resolveBaseDir(app);
  const pythonDir = path.resolve(baseDir, 'python', '3.14t');

  const exeCandidates =
    process.platform === 'win32'
      ? [path.join(pythonDir, 'python3.14t.exe'), path.join(pythonDir, 'python.exe')]
      : [
          path.join(pythonDir, 'bin', 'python3.14t'),
          path.join(pythonDir, 'bin', 'python3'),
          path.join(pythonDir, 'python3.14t'),
        ];
  const pythonExecutable = exeCandidates.find((p) => fs.existsSync(p)) ?? null;

  const pydDirs = [
    path.resolve(baseDir, 'libs', 'py', 'dist'),
    path.resolve(baseDir, 'libs', 'py', 'target', 'release'),
  ];
  let pydPath: string | null = null;
  let pydDir: string | null = null;

  for (const dir of pydDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of ['obox_py.pyd', 'obox_py.so', 'libobox_py.so', 'libobox_py.dylib']) {
      const candidate = path.join(dir, file);
      if (fs.existsSync(candidate)) {
        pydPath = candidate;
        pydDir = dir;
        break;
      }
    }
    if (pydPath) break;
  }

  return { pythonDir, pythonExecutable, pydPath, pydDir };
}

interface PendingWorkerRequest {
  resolve: (rawJson: string) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let workerProcess: ChildProcessWithoutNullStreams | null = null;
let workerStdoutBuffer = '';
let workerSeq = 0;
const pendingWorkerRequests = new Map<number, PendingWorkerRequest>();

function rejectAllPendingWorkerRequests(reason: string): void {
  for (const [id, pending] of pendingWorkerRequests.entries()) {
    clearTimeout(pending.timer);
    pending.reject(new Error(reason));
    pendingWorkerRequests.delete(id);
  }
}

function ensureFallbackWorker(loc: ReturnType<typeof locateEmbeddedPython>): ChildProcessWithoutNullStreams {
  if (workerProcess && !workerProcess.killed && workerProcess.exitCode === null) {
    return workerProcess;
  }
  if (!loc.pythonExecutable) {
    throw new Error(
      `Embedded Python 3.14t runtime not found in ${loc.pythonDir} and Rust NAPI middleware is unavailable.`,
    );
  }
  if (!loc.pydPath || !loc.pydDir) {
    throw new Error('Rust PyO3 module obox_py.pyd not found. Run "npm run build:py".');
  }

  const child = spawn(loc.pythonExecutable, ['-I', '-u', '-c', PERSISTENT_PYD_WORKER], {
    cwd: loc.pythonDir,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PYTHONHOME: loc.pythonDir,
      PYTHONUTF8: '1',
    },
  });

  workerStdoutBuffer = '';
  child.stdout.setEncoding('utf-8');
  child.stdout.on('data', (chunk: string) => {
    workerStdoutBuffer += chunk;
    let idx = workerStdoutBuffer.indexOf('\n');
    while (idx !== -1) {
      const line = workerStdoutBuffer.slice(0, idx).trim();
      workerStdoutBuffer = workerStdoutBuffer.slice(idx + 1);
      if (line) {
        try {
          const msg = JSON.parse(line) as { id?: number; ok?: boolean; raw?: string; error?: string };
          if (typeof msg.id === 'number') {
            const pending = pendingWorkerRequests.get(msg.id);
            if (pending) {
              clearTimeout(pending.timer);
              pendingWorkerRequests.delete(msg.id);
              if (msg.ok && typeof msg.raw === 'string') {
                pending.resolve(msg.raw);
              } else {
                pending.reject(new Error(msg.error || 'obox_py.pyd worker error'));
              }
            }
          }
        } catch {
          // Ignore non-JSON noise
        }
      }
      idx = workerStdoutBuffer.indexOf('\n');
    }
  });

  child.stderr.setEncoding('utf-8');
  child.stderr.on('data', () => {
    // Drain stderr continuously so CPython 3.14t GIL / Matplotlib font warnings never fill the pipe buffer
  });

  child.on('exit', (code) => {
    workerProcess = null;
    rejectAllPendingWorkerRequests(`Embedded Python worker exited (code ${code ?? 'unknown'})`);
  });
  child.on('error', (err) => {
    workerProcess = null;
    rejectAllPendingWorkerRequests(err.message);
  });

  workerProcess = child;
  return child;
}

function sendFallbackWorkerRequest(
  loc: ReturnType<typeof locateEmbeddedPython>,
  payload: Record<string, unknown>,
  timeoutMs: number,
): Promise<string> {
  const child = ensureFallbackWorker(loc);
  const id = ++workerSeq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingWorkerRequests.delete(id);
      reject(new Error(`Python execution timed out after ${timeoutMs}ms`));
    }, Math.max(1000, Math.min(timeoutMs, 120000)));

    pendingWorkerRequests.set(id, { resolve, reject, timer });
    child.stdin.write(`${JSON.stringify({ id, pydDir: loc.pydDir, ...payload })}\n`);
  });
}

export function disposePythonRuntime(): void {
  if (workerProcess && !workerProcess.killed) {
    try {
      workerProcess.kill();
    } catch {
      // Ignore shutdown error
    }
  }
  workerProcess = null;
  rejectAllPendingWorkerRequests('Python runtime disposed');
}

/**
 * Invokes `obox_py.pyd` / `obox_py.so` directly through the Rust N-API middleware (`libs/napi`)
 * in-process (works even when `python.exe` is stripped in packaged builds). Falls back to a
 * persistent embedded Python worker only if the Rust N-API addon is not built in dev mode.
 */
async function callRustPydMiddleware(
  loc: ReturnType<typeof locateEmbeddedPython>,
  op: 'exec' | 'runtime_info' | 'webagg',
  params: { code?: string; globalsJson?: string; command?: Record<string, unknown> },
  timeoutMs: number,
): Promise<Record<string, unknown>> {
  if (!loc.pydPath) {
    throw new Error('Rust PyO3 module obox_py.pyd not found. Run "npm run build:py".');
  }
  if (!fs.existsSync(loc.pythonDir)) {
    throw new Error(
      `Embedded Python 3.14t directory not found at ${loc.pythonDir}. Run "npm run setup:python".`,
    );
  }

  const native = getOboxNativeAddon();
  let rawJson: string | null = null;

  if (native) {
    if (op === 'exec' && typeof native.pyExecPydAsync === 'function') {
      rawJson = await native.pyExecPydAsync(
        loc.pythonDir,
        loc.pydPath,
        params.code ?? '',
        params.globalsJson,
      );
    } else if (op === 'runtime_info' && typeof native.pyRuntimeInfoPydAsync === 'function') {
      rawJson = await native.pyRuntimeInfoPydAsync(loc.pythonDir, loc.pydPath);
    } else if (op === 'webagg' && typeof native.pyWebaggPydAsync === 'function') {
      rawJson = await native.pyWebaggPydAsync(
        loc.pythonDir,
        loc.pydPath,
        JSON.stringify(params.command ?? {}),
      );
    }
  }

  if (rawJson === null) {
    rawJson = await sendFallbackWorkerRequest(
      loc,
      {
        action: op,
        code: params.code,
        globalsJson: params.globalsJson,
        command: params.command,
      },
      timeoutMs,
    );
  }

  try {
    return JSON.parse(rawJson) as Record<string, unknown>;
  } catch {
    throw new Error(`Unexpected JSON from obox_py.pyd: ${rawJson.slice(0, 300)}`);
  }
}

export async function execPythonNative(
  code: string,
  options: MainPyExecOptions = {},
  app?: ElectronModule['app'],
): Promise<MainPyExecResult> {
  const started = Date.now();
  const usesMatplotlib = detectMatplotlibCode(code);
  const loc = locateEmbeddedPython(app);

  try {
    const raw = await callRustPydMiddleware(
      loc,
      'exec',
      {
        code,
        globalsJson: options.globals ? JSON.stringify(options.globals) : undefined,
      },
      options.timeoutMs ?? 30000,
    );
    return {
      ok: Boolean(raw.ok),
      stdout: String(raw.stdout ?? ''),
      stderr: String(raw.stderr ?? ''),
      resultRepr: typeof raw.result_repr === 'string' ? raw.result_repr : null,
      usesMatplotlib: Boolean(raw.uses_matplotlib ?? usesMatplotlib),
      recommendedBackend:
        raw.recommended_backend === 'matplotlib-webagg'
          ? 'matplotlib-webagg'
          : 'python3.14t-pyo3',
      durationMs: Number(raw.duration_ms ?? Date.now() - started),
      runtime: String(raw.runtime ?? 'python3.14t-pyo3'),
      error: typeof raw.error === 'string' ? raw.error : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      stdout: '',
      stderr: err instanceof Error ? err.message : String(err),
      usesMatplotlib,
      recommendedBackend: usesMatplotlib ? 'matplotlib-webagg' : 'python3.14t-pyo3',
      durationMs: Date.now() - started,
      runtime: 'python3.14t-pyo3',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function invokeMatplotlibWebAgg(
  command: Record<string, unknown>,
  app?: ElectronModule['app'],
): Promise<MainPyWebAggResponse> {
  const loc = locateEmbeddedPython(app);
  try {
    const raw = await callRustPydMiddleware(loc, 'webagg', { command }, 90000);
    return raw as unknown as MainPyWebAggResponse;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      stderr: err instanceof Error ? err.message : String(err),
      messages: [],
      backend: 'matplotlib-webagg',
    };
  }
}

export async function getPythonRuntimeInfo(
  app?: ElectronModule['app'],
): Promise<MainPyRuntimeInfo> {
  const loc = locateEmbeddedPython(app);
  const nativeReady = Boolean(getOboxNativeAddon()?.pyRuntimeInfoPydAsync);

  if (!loc.pydPath || (!nativeReady && !loc.pythonExecutable)) {
    return {
      pythonDir: loc.pythonDir,
      pythonExecutable: loc.pythonExecutable,
      pydPath: loc.pydPath,
      ready: false,
      packages: {
        numpy: null,
        pandas: null,
        matplotlib: null,
        pip: null,
        paramiko: null,
        nuitka: null,
      },
      error: !loc.pydPath
        ? 'Rust PyO3 module obox_py.pyd not compiled yet (run "npm run build:py").'
        : 'Embedded python/3.14t runtime not provisioned yet (run "npm run setup:python").',
    };
  }

  try {
    const raw = await callRustPydMiddleware(loc, 'runtime_info', {}, 15000);
    if (raw.ok === false && typeof raw.error === 'string') {
      throw new Error(raw.error);
    }
    const pkgs = (raw.packages && typeof raw.packages === 'object'
      ? raw.packages
      : {}) as Record<string, unknown>;
    return {
      pythonDir: loc.pythonDir,
      pythonExecutable: loc.pythonExecutable,
      pydPath: loc.pydPath,
      ready: true,
      pythonVersion: typeof raw.python_version === 'string' ? raw.python_version : '3.14t',
      freeThreaded: Boolean(raw.free_threaded),
      packages: {
        numpy: typeof pkgs.numpy === 'string' ? pkgs.numpy : null,
        pandas: typeof pkgs.pandas === 'string' ? pkgs.pandas : null,
        matplotlib: typeof pkgs.matplotlib === 'string' ? pkgs.matplotlib : null,
        pip: typeof pkgs.pip === 'string' ? pkgs.pip : null,
        paramiko: typeof pkgs.paramiko === 'string' ? pkgs.paramiko : null,
        nuitka: typeof pkgs.nuitka === 'string' ? pkgs.nuitka : null,
      },
    };
  } catch (err) {
    return {
      pythonDir: loc.pythonDir,
      pythonExecutable: loc.pythonExecutable,
      pydPath: loc.pydPath,
      ready: false,
      packages: {
        numpy: null,
        pandas: null,
        matplotlib: null,
        pip: null,
        paramiko: null,
        nuitka: null,
      },
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

const PIP_PACKAGE_SPEC_RE =
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}(\[[A-Za-z0-9._,-]{1,64}\])?([<>=!~]=?[A-Za-z0-9.*+_!-]+(,[<>=!~]=?[A-Za-z0-9.*+_!-]+)*)?$/;
const PIP_PACKAGE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export function validatePipPackageSpec(raw: string): { ok: true; spec: string } | { ok: false; error: string } {
  const spec = String(raw || '').trim();
  if (!spec) {
    return { ok: false, error: 'Package name cannot be empty.' };
  }
  if (spec.length > 160) {
    return { ok: false, error: 'Package specification is too long (max 160 chars).' };
  }
  if (spec.startsWith('-') || /\s/.test(spec) || /['"`\\/$;&|<>]/.test(spec)) {
    return { ok: false, error: 'Invalid characters in package specification.' };
  }
  if (!PIP_PACKAGE_SPEC_RE.test(spec)) {
    return {
      ok: false,
      error: 'Invalid PEP 508 package specifier (example: "requests", "paramiko>=3.4", "httpx[socks]").',
    };
  }
  return { ok: true, spec };
}

export function validatePipPackageName(raw: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = String(raw || '').trim();
  if (!name || name.length > 100 || !PIP_PACKAGE_NAME_RE.test(name)) {
    return { ok: false, error: 'Invalid Python package name.' };
  }
  return { ok: true, name };
}

function buildEmbeddedPipEnv(pythonDir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Clear inherited proxy vars first so disabling proxy in obox Settings truly disables proxy for pip
  for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy']) {
    delete env[key];
  }
  const proxyEnv = getProxyEnvForSubprocess();
  return {
    ...env,
    ...proxyEnv,
    PYTHONHOME: pythonDir,
    PYTHONUTF8: '1',
    PIP_DISABLE_PIP_VERSION_CHECK: '1',
    PIP_NO_INPUT: '1',
  };
}

function runEmbeddedPythonCommand(
  pythonExecutable: string,
  pythonDir: string,
  args: string[],
  timeoutMs: number,
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonExecutable, args, {
      cwd: pythonDir,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildEmbeddedPipEnv(pythonDir),
    });

    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // Ignore kill error
      }
    }, Math.max(5_000, Math.min(timeoutMs, 300_000)));

    child.stdout.setEncoding('utf-8');
    child.stderr.setEncoding('utf-8');
    child.stdout.on('data', (chunk: string) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk: string) => stderrChunks.push(chunk));

    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout: stdoutChunks.join(''),
        stderr: stderrChunks.join(''),
        timedOut,
      });
    });
  });
}

export async function listPythonPackages(
  app?: ElectronModule['app'],
): Promise<MainPyPackageListResult> {
  const loc = locateEmbeddedPython(app);

  if (loc.pythonExecutable) {
    try {
      const [verRes, listRes] = await Promise.all([
        runEmbeddedPythonCommand(
          loc.pythonExecutable,
          loc.pythonDir,
          ['-I', '-c', 'import sys; print(sys.version.split()[0])'],
          10_000,
        ),
        runEmbeddedPythonCommand(
          loc.pythonExecutable,
          loc.pythonDir,
          ['-I', '-m', 'pip', 'list', '--format=json', '--disable-pip-version-check'],
          30_000,
        ),
      ]);

      const pythonVersion = verRes.stdout.trim() || '3.14t';
      if (listRes.code === 0 && listRes.stdout.trim()) {
        const parsed = JSON.parse(listRes.stdout.trim()) as Array<{ name?: string; version?: string }>;
        const packages: MainPyPackageEntry[] = Array.isArray(parsed)
          ? parsed
              .filter((p) => p && typeof p.name === 'string')
              .map((p) => ({ name: String(p.name), version: String(p.version ?? '') }))
              .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
          : [];
        const pipEntry = packages.find((p) => p.name.toLowerCase() === 'pip');
        return {
          ok: true,
          pythonPath: loc.pythonExecutable,
          pythonVersion,
          pipVersion: pipEntry?.version ?? null,
          packages,
        };
      }
    } catch {
      // Fall through to importlib.metadata fallback
    }
  }

  // Fallback via embedded Rust PyO3 runtime (`importlib.metadata`)
  const fallbackScript = [
    'import importlib.metadata as m, json, sys',
    'pkgs = sorted([{"name": d.metadata.get("Name") or d.name, "version": d.version} for d in m.distributions() if (d.metadata.get("Name") or d.name)], key=lambda x: x["name"].lower())',
    'print(json.dumps({"pythonVersion": sys.version.split()[0], "packages": pkgs}))',
  ].join('\n');
  const execRes = await execPythonNative(fallbackScript, { timeoutMs: 15_000 }, app);
  if (execRes.ok && execRes.stdout.trim()) {
    try {
      const parsed = JSON.parse(execRes.stdout.trim()) as {
        pythonVersion?: string;
        packages?: MainPyPackageEntry[];
      };
      const packages = Array.isArray(parsed.packages) ? parsed.packages : [];
      const pipEntry = packages.find((p) => p.name.toLowerCase() === 'pip');
      return {
        ok: true,
        pythonPath: loc.pythonExecutable,
        pythonVersion: parsed.pythonVersion || '3.14t',
        pipVersion: pipEntry?.version ?? null,
        packages,
      };
    } catch {
      // Ignore parse failure
    }
  }

  return {
    ok: false,
    pythonPath: loc.pythonExecutable,
    packages: [],
    error:
      execRes.error ||
      `Embedded Python 3.14t runtime not provisioned at ${loc.pythonDir}. Run "npm run setup:python".`,
  };
}

export async function installPythonPackage(
  rawSpec: string,
  app?: ElectronModule['app'],
): Promise<MainPyPipActionResult> {
  const started = Date.now();
  const checked = validatePipPackageSpec(rawSpec);
  if (!checked.ok) {
    return {
      ok: false,
      package: String(rawSpec || ''),
      stdout: '',
      stderr: checked.error,
      durationMs: Date.now() - started,
      error: checked.error,
    };
  }

  const loc = locateEmbeddedPython(app);
  if (!loc.pythonExecutable) {
    const err = `Embedded Python executable not found in ${loc.pythonDir}. Run "npm run setup:python".`;
    return {
      ok: false,
      package: checked.spec,
      stdout: '',
      stderr: err,
      durationMs: Date.now() - started,
      error: err,
    };
  }

  const proxyCfg = getProxyConfig();
  const args = ['-I', '-m', 'pip', 'install', '--no-input', '--disable-pip-version-check'];
  if (!proxyCfg.strictSSL) {
    args.push(
      '--trusted-host',
      'pypi.org',
      '--trusted-host',
      'files.pythonhosted.org',
      '--trusted-host',
      'pypi.python.org',
    );
  }
  args.push(checked.spec);

  try {
    const res = await runEmbeddedPythonCommand(loc.pythonExecutable, loc.pythonDir, args, 240_000);
    if (res.timedOut) {
      return {
        ok: false,
        package: checked.spec,
        stdout: res.stdout,
        stderr: res.stderr,
        durationMs: Date.now() - started,
        error: 'pip install timed out after 240s.',
      };
    }
    const ok = res.code === 0;
    return {
      ok,
      package: checked.spec,
      stdout: res.stdout,
      stderr: res.stderr,
      durationMs: Date.now() - started,
      error: ok ? undefined : res.stderr.trim() || `pip exited with code ${res.code}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      package: checked.spec,
      stdout: '',
      stderr: msg,
      durationMs: Date.now() - started,
      error: msg,
    };
  }
}

export async function uninstallPythonPackage(
  rawName: string,
  app?: ElectronModule['app'],
): Promise<MainPyPipActionResult> {
  const started = Date.now();
  const checked = validatePipPackageName(rawName);
  if (!checked.ok) {
    return {
      ok: false,
      package: String(rawName || ''),
      stdout: '',
      stderr: checked.error,
      durationMs: Date.now() - started,
      error: checked.error,
    };
  }

  if (checked.name.toLowerCase() === 'pip') {
    const err = 'Cannot uninstall pip from the embedded Python runtime.';
    return {
      ok: false,
      package: checked.name,
      stdout: '',
      stderr: err,
      durationMs: Date.now() - started,
      error: err,
    };
  }

  const loc = locateEmbeddedPython(app);
  if (!loc.pythonExecutable) {
    const err = `Embedded Python executable not found in ${loc.pythonDir}.`;
    return {
      ok: false,
      package: checked.name,
      stdout: '',
      stderr: err,
      durationMs: Date.now() - started,
      error: err,
    };
  }

  const args = ['-I', '-m', 'pip', 'uninstall', '-y', '--no-input', checked.name];
  try {
    const res = await runEmbeddedPythonCommand(loc.pythonExecutable, loc.pythonDir, args, 60_000);
    const ok = res.code === 0 && !res.timedOut;
    return {
      ok,
      package: checked.name,
      stdout: res.stdout,
      stderr: res.stderr,
      durationMs: Date.now() - started,
      error: ok ? undefined : res.stderr.trim() || `pip uninstall exited with code ${res.code}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      package: checked.name,
      stdout: '',
      stderr: msg,
      durationMs: Date.now() - started,
      error: msg,
    };
  }
}

// ============================================================================
// Nuitka `.py` -> `.pyd` / `.so` Compilation & `.py`/`.pyd` Function Execution
// ============================================================================

const PY_IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const PY_DOTTED_PATH_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}(\.[A-Za-z_][A-Za-z0-9_]{0,127}){0,8}$/;
const PY_CALL_RESULT_MARKER = '__OBOX_PY_CALL_RESULT__=';

function inferPythonModuleName(filePath: string, explicit?: string): string {
  if (typeof explicit === 'string' && explicit.trim().length > 0) {
    const cleaned = explicit.trim().replace(/\.(pyd|so|py)$/i, '');
    if (PY_IDENTIFIER_RE.test(cleaned)) {
      return cleaned;
    }
  }
  const base = path.basename(filePath);
  // Handles `mod.py`, `mod.pyd`, `mod.cp314t-win_amd64.pyd`, `mod.cpython-314t-x86_64-linux-gnu.so`
  const stem = base.split('.')[0] ?? base;
  return stem;
}

function buildEmbeddedNuitkaEnv(pythonDir: string): NodeJS.ProcessEnv {
  const env = buildEmbeddedPipEnv(pythonDir);
  // Clear inherited PYTHONPATH so external system Python does not interfere,
  // while keeping `-I` off so Nuitka can pass its own PYTHONPATH to SCons.
  delete env.PYTHONPATH;
  env.PYTHONNOUSERSITE = '1';
  const extraBinDirs =
    process.platform === 'win32'
      ? [pythonDir, path.join(pythonDir, 'Scripts')]
      : [path.join(pythonDir, 'bin'), pythonDir];
  const sep = process.platform === 'win32' ? ';' : ':';
  env.PATH = `${extraBinDirs.join(sep)}${env.PATH ? `${sep}${env.PATH}` : ''}`;
  return env;
}

function runSubprocessWithEnv(
  executable: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  stdinPayload?: string,
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd,
      shell: false,
      stdio: [stdinPayload !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      env,
    });

    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // Ignore kill error
      }
    }, Math.max(5_000, Math.min(timeoutMs, 900_000)));

    child.stdout?.setEncoding('utf-8');
    child.stderr?.setEncoding('utf-8');
    child.stdout?.on('data', (chunk: string) => stdoutChunks.push(chunk));
    child.stderr?.on('data', (chunk: string) => stderrChunks.push(chunk));

    if (stdinPayload !== undefined && child.stdin) {
      child.stdin.write(stdinPayload, 'utf-8');
      child.stdin.end();
    }

    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout: stdoutChunks.join(''),
        stderr: stderrChunks.join(''),
        timedOut,
      });
    });
  });
}

function findCompiledExtensionOutput(
  outputDir: string,
  moduleName: string,
  startedAtMs: number,
): string | null {
  if (!fs.existsSync(outputDir)) return null;
  const escaped = moduleName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escaped}(\\.[^.]+)?\\.(pyd|so)$`, 'i');
  const candidates: Array<{ filePath: string; mtimeMs: number }> = [];

  for (const entry of fs.readdirSync(outputDir, { withFileTypes: true })) {
    if (!entry.isFile() || !pattern.test(entry.name)) continue;
    const full = path.join(outputDir, entry.name);
    try {
      const st = fs.statSync(full);
      candidates.push({ filePath: full, mtimeMs: st.mtimeMs });
    } catch {
      // Ignore stat error
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const recent = candidates.find((c) => c.mtimeMs >= startedAtMs - 5_000);
  return (recent ?? candidates[0]).filePath;
}

/**
 * Compiles a `.py` file (or Python package directory) into a native `.pyd` (Windows) or `.so`
 * (macOS/Linux) extension module using the embedded Python 3.14t runtime and Nuitka (`--module`).
 */
export async function compilePythonToPyd(
  options: MainPyCompilePydOptions,
  app?: ElectronModule['app'],
): Promise<MainPyCompilePydResult> {
  const started = Date.now();
  const rawSource = String(options?.sourcePath ?? '').trim();

  if (!rawSource || rawSource.includes('\0')) {
    const err = 'sourcePath is required and must be a valid path to a .py file or Python package.';
    return {
      ok: false,
      sourcePath: rawSource,
      outputDir: '',
      outputPath: null,
      moduleName: '',
      stdout: '',
      stderr: err,
      durationMs: Date.now() - started,
      error: err,
    };
  }

  const resolvedSource = path.resolve(rawSource);
  if (!fs.existsSync(resolvedSource)) {
    const err = `Source path not found: ${resolvedSource}`;
    return {
      ok: false,
      sourcePath: resolvedSource,
      outputDir: '',
      outputPath: null,
      moduleName: '',
      stdout: '',
      stderr: err,
      durationMs: Date.now() - started,
      error: err,
    };
  }

  const stat = fs.statSync(resolvedSource);
  const isPyFile = stat.isFile() && resolvedSource.toLowerCase().endsWith('.py');
  const isPyPackageDir = stat.isDirectory() && fs.existsSync(path.join(resolvedSource, '__init__.py'));
  if (!isPyFile && !isPyPackageDir) {
    const err = 'sourcePath must be a .py file or a Python package directory containing __init__.py.';
    return {
      ok: false,
      sourcePath: resolvedSource,
      outputDir: path.dirname(resolvedSource),
      outputPath: null,
      moduleName: '',
      stdout: '',
      stderr: err,
      durationMs: Date.now() - started,
      error: err,
    };
  }

  const rawOutputDir =
    typeof options.outputDir === 'string' && options.outputDir.trim().length > 0
      ? options.outputDir.trim()
      : path.dirname(resolvedSource);
  if (rawOutputDir.includes('\0')) {
    const err = 'Invalid outputDir.';
    return {
      ok: false,
      sourcePath: resolvedSource,
      outputDir: '',
      outputPath: null,
      moduleName: '',
      stdout: '',
      stderr: err,
      durationMs: Date.now() - started,
      error: err,
    };
  }
  const resolvedOutputDir = path.resolve(rawOutputDir);

  const sourceStem = isPyFile ? path.basename(resolvedSource, path.extname(resolvedSource)) : path.basename(resolvedSource);
  const desiredModuleName =
    typeof options.outputName === 'string' && options.outputName.trim().length > 0
      ? options.outputName.trim().replace(/\.(pyd|so|py)$/i, '')
      : sourceStem;

  if (!PY_IDENTIFIER_RE.test(desiredModuleName)) {
    const err = `Invalid Python module name "${desiredModuleName}". Module names must be valid Python identifiers.`;
    return {
      ok: false,
      sourcePath: resolvedSource,
      outputDir: resolvedOutputDir,
      outputPath: null,
      moduleName: desiredModuleName,
      stdout: '',
      stderr: err,
      durationMs: Date.now() - started,
      error: err,
    };
  }

  const includePackages: string[] = [];
  if (Array.isArray(options.includePackages)) {
    for (const rawPkg of options.includePackages) {
      const pkg = String(rawPkg ?? '').trim();
      if (!pkg) continue;
      if (!PY_DOTTED_PATH_RE.test(pkg)) {
        const err = `Invalid includePackages entry: "${pkg}"`;
        return {
          ok: false,
          sourcePath: resolvedSource,
          outputDir: resolvedOutputDir,
          outputPath: null,
          moduleName: desiredModuleName,
          stdout: '',
          stderr: err,
          durationMs: Date.now() - started,
          error: err,
        };
      }
      includePackages.push(pkg);
    }
  }

  const loc = locateEmbeddedPython(app);
  if (!loc.pythonExecutable) {
    const err = `Embedded Python 3.14t executable not found in ${loc.pythonDir}. Run "npm run setup:python".`;
    return {
      ok: false,
      sourcePath: resolvedSource,
      outputDir: resolvedOutputDir,
      outputPath: null,
      moduleName: desiredModuleName,
      stdout: '',
      stderr: err,
      durationMs: Date.now() - started,
      error: err,
    };
  }

  fs.mkdirSync(resolvedOutputDir, { recursive: true });

  // If custom outputName differs from source stem, stage a temporary `<moduleName>.py`
  // so Nuitka generates the matching `PyInit_<moduleName>` C symbol.
  let stagedDir: string | null = null;
  let compileTargetPath = resolvedSource;
  if (isPyFile && desiredModuleName !== sourceStem) {
    stagedDir = fs.mkdtempSync(path.join(resolvedOutputDir, '.obox-nuitka-stage-'));
    compileTargetPath = path.join(stagedDir, `${desiredModuleName}.py`);
    fs.copyFileSync(resolvedSource, compileTargetPath);
  }

  const args = ['-m', 'nuitka', '--module', compileTargetPath, `--output-dir=${resolvedOutputDir}`];
  if (options.removeOutput !== false) {
    args.push('--remove-output');
  }
  if (options.noPyiFile !== false) {
    args.push('--no-pyi-file');
  }
  if (options.assumeYesForDownloads !== false) {
    args.push('--assume-yes-for-downloads');
  }

  if (options.compiler === 'mingw64') {
    args.push('--mingw64');
  } else if (options.compiler === 'msvc') {
    args.push('--msvc=latest');
  } else if (options.compiler === 'clang') {
    args.push('--clang');
  }

  for (const pkg of includePackages) {
    args.push(`--include-package=${pkg}`);
  }
  if (typeof options.jobs === 'number' && Number.isFinite(options.jobs) && options.jobs >= 1) {
    args.push(`--jobs=${Math.min(32, Math.floor(options.jobs))}`);
  }

  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs)
      ? options.timeoutMs
      : 300_000;

  try {
    const res = await runSubprocessWithEnv(
      loc.pythonExecutable,
      args,
      resolvedOutputDir,
      buildEmbeddedNuitkaEnv(loc.pythonDir),
      timeoutMs,
    );

    if (res.timedOut) {
      return {
        ok: false,
        sourcePath: resolvedSource,
        outputDir: resolvedOutputDir,
        outputPath: null,
        moduleName: desiredModuleName,
        stdout: res.stdout,
        stderr: res.stderr,
        durationMs: Date.now() - started,
        error: `Nuitka compilation timed out after ${Math.round(timeoutMs / 1000)}s.`,
      };
    }

    const outputPath =
      res.code === 0
        ? findCompiledExtensionOutput(resolvedOutputDir, desiredModuleName, started)
        : null;

    if (res.code === 0 && outputPath) {
      return {
        ok: true,
        sourcePath: resolvedSource,
        outputDir: resolvedOutputDir,
        outputPath,
        moduleName: desiredModuleName,
        stdout: res.stdout,
        stderr: res.stderr,
        durationMs: Date.now() - started,
      };
    }

    const errMsg =
      res.code !== 0
        ? res.stderr.trim() || res.stdout.trim() || `Nuitka exited with code ${res.code}`
        : `Nuitka completed without emitting a compiled .pyd/.so file for "${desiredModuleName}".`;

    return {
      ok: false,
      sourcePath: resolvedSource,
      outputDir: resolvedOutputDir,
      outputPath: null,
      moduleName: desiredModuleName,
      stdout: res.stdout,
      stderr: res.stderr,
      durationMs: Date.now() - started,
      error: errMsg,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      sourcePath: resolvedSource,
      outputDir: resolvedOutputDir,
      outputPath: null,
      moduleName: desiredModuleName,
      stdout: '',
      stderr: msg,
      durationMs: Date.now() - started,
      error: msg,
    };
  } finally {
    if (stagedDir) {
      fs.rmSync(stagedDir, { recursive: true, force: true });
    }
  }
}

const PY_CALL_FILE_RUNNER = `
import asyncio, base64, dataclasses, datetime, importlib.machinery, importlib.util, inspect, io, json, os, pathlib, sys, traceback

def _obox_json_default(obj):
    if hasattr(obj, "tolist") and callable(obj.tolist):
        return obj.tolist()
    if hasattr(obj, "item") and callable(obj.item):
        try:
            return obj.item()
        except Exception:
            pass
    if isinstance(obj, bytes):
        try:
            return obj.decode("utf-8")
        except Exception:
            return {"__type__": "bytes", "base64": base64.b64encode(obj).decode("ascii")}
    if isinstance(obj, (set, tuple)):
        return list(obj)
    if isinstance(obj, pathlib.Path):
        return str(obj)
    if isinstance(obj, (datetime.datetime, datetime.date, datetime.time)):
        return obj.isoformat()
    if dataclasses.is_dataclass(obj) and not isinstance(obj, type):
        return dataclasses.asdict(obj)
    return repr(obj)

def _obox_invoke_file(payload):
    file_path = os.path.abspath(str(payload["filePath"]))
    func_path = str(payload["functionName"])
    args = payload.get("args") or []
    kwargs = payload.get("kwargs") or {}
    file_type = str(payload.get("fileType") or "py")
    mod_name = str(payload.get("moduleName") or "")
    extra_paths = payload.get("sysPaths") or []
    reload_flag = bool(payload.get("reload", False))
    cwd_override = payload.get("cwd")

    file_dir = os.path.dirname(file_path)
    added_paths = []
    for p in [file_dir, *extra_paths]:
        if isinstance(p, str) and p.strip():
            ap = os.path.abspath(p.strip())
            if ap not in sys.path:
                sys.path.insert(0, ap)
                added_paths.append(ap)

    dll_handle = None
    if file_type == "pyd" and hasattr(os, "add_dll_directory") and os.path.isdir(file_dir):
        try:
            dll_handle = os.add_dll_directory(file_dir)
        except Exception:
            dll_handle = None

    prev_cwd = os.getcwd()
    try:
        if isinstance(cwd_override, str) and cwd_override.strip():
            os.chdir(os.path.abspath(cwd_override.strip()))

        module = None
        if file_type == "pyd":
            existing = sys.modules.get(mod_name)
            existing_file = getattr(existing, "__file__", None) if existing is not None else None
            if existing is not None and existing_file and os.path.abspath(str(existing_file)) == file_path:
                module = existing
            else:
                loader = importlib.machinery.ExtensionFileLoader(mod_name, file_path)
                spec = importlib.util.spec_from_loader(mod_name, loader, origin=file_path)
                if spec is None:
                    raise ImportError(f"Failed to create extension spec for {file_path}")
                module = importlib.util.module_from_spec(spec)
                sys.modules[mod_name] = module
                loader.exec_module(module)
        else:
            mtime_ns = os.stat(file_path).st_mtime_ns
            cache_key = f"__obox_file_mod__{mod_name}"
            existing = sys.modules.get(cache_key)
            if (
                not reload_flag
                and existing is not None
                and getattr(existing, "__obox_file_path__", None) == file_path
                and getattr(existing, "__obox_mtime_ns__", None) == mtime_ns
            ):
                module = existing
            else:
                spec = importlib.util.spec_from_file_location(mod_name, file_path)
                if spec is None or spec.loader is None:
                    raise ImportError(f"Failed to load Python module from {file_path}")
                module = importlib.util.module_from_spec(spec)
                module.__obox_file_path__ = file_path
                module.__obox_mtime_ns__ = mtime_ns
                sys.modules[mod_name] = module
                sys.modules[cache_key] = module
                spec.loader.exec_module(module)

        target = module
        for attr in func_path.split("."):
            if not hasattr(target, attr):
                raise AttributeError(f"Attribute '{func_path}' not found in {os.path.basename(file_path)}")
            target = getattr(target, attr)

        if not callable(target):
            raise TypeError(f"'{func_path}' in {os.path.basename(file_path)} is not callable")

        ret = target(*args, **kwargs)
        if inspect.isawaitable(ret):
            ret = asyncio.run(ret)

        return {
            "ok": True,
            "result": json.loads(json.dumps(ret, ensure_ascii=False, default=_obox_json_default)),
            "resultRepr": repr(ret),
            "error": None,
        }
    except Exception as exc:
        return {
            "ok": False,
            "result": None,
            "resultRepr": None,
            "error": str(exc),
            "traceback": traceback.format_exc(),
        }
    finally:
        try:
            os.chdir(prev_cwd)
        except Exception:
            pass
        if dll_handle is not None:
            try:
                dll_handle.close()
            except Exception:
                pass
`.trim();

/**
 * Loads a `.py` Python source file OR a compiled `.pyd` / `.so` native Python extension module
 * and calls the specified function (or dotted callable) with JSON arguments and keyword arguments.
 */
export async function callPythonFileFunction(
  options: MainPyCallFileOptions,
  app?: ElectronModule['app'],
): Promise<MainPyCallFileResult> {
  const started = Date.now();
  const rawFile = String(options?.filePath ?? '').trim();
  const funcName = String(options?.functionName ?? '').trim();

  const fail = (
    error: string,
    fileType: 'py' | 'pyd' = 'py',
    moduleName = '',
    stdout = '',
    stderr = error,
    runtime = 'python3.14t-pyo3',
  ): MainPyCallFileResult => ({
    ok: false,
    result: null,
    resultRepr: null,
    stdout,
    stderr,
    filePath: rawFile,
    fileType,
    moduleName,
    functionName: funcName,
    durationMs: Date.now() - started,
    runtime,
    error,
  });

  if (!rawFile || rawFile.includes('\0')) {
    return fail('filePath is required and must point to a .py, .pyd, or .so file.');
  }
  if (!funcName || !PY_DOTTED_PATH_RE.test(funcName)) {
    return fail(`Invalid functionName "${funcName}". Expected a valid Python identifier or dotted path.`);
  }

  const resolvedFile = path.resolve(rawFile);
  if (!fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) {
    return fail(`Python/PYD file not found: ${resolvedFile}`);
  }

  const ext = path.extname(resolvedFile).toLowerCase();
  if (ext !== '.py' && ext !== '.pyd' && ext !== '.so') {
    return fail(`Unsupported file extension "${ext}". Expected .py, .pyd, or .so.`);
  }

  const fileType: 'py' | 'pyd' = ext === '.py' ? 'py' : 'pyd';
  const moduleName = inferPythonModuleName(resolvedFile, options.moduleName);
  if (!PY_IDENTIFIER_RE.test(moduleName)) {
    return fail(
      `Invalid Python module name "${moduleName}" inferred from ${path.basename(resolvedFile)}. Pass an explicit moduleName if needed.`,
      fileType,
      moduleName,
    );
  }

  const args = Array.isArray(options.args) ? options.args : [];
  const kwargs =
    options.kwargs && typeof options.kwargs === 'object' && !Array.isArray(options.kwargs)
      ? options.kwargs
      : {};
  const sysPaths = Array.isArray(options.sysPaths)
    ? options.sysPaths.map((p) => String(p ?? '').trim()).filter(Boolean)
    : [];
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs)
      ? options.timeoutMs
      : 30_000;

  const invokePayload = {
    filePath: resolvedFile,
    functionName: funcName,
    args,
    kwargs,
    fileType,
    moduleName,
    sysPaths,
    reload: Boolean(options.reload),
    cwd: typeof options.cwd === 'string' && options.cwd.trim() ? options.cwd.trim() : null,
  };

  // When `reload: true` is requested for a compiled `.pyd`/`.so`, run in an isolated embedded
  // Python subprocess so newly recompiled binaries are loaded freshly without OS DLL caching.
  const loc = locateEmbeddedPython(app);
  if (fileType === 'pyd' && options.reload === true && loc.pythonExecutable) {
    const subprocessScript = [
      PY_CALL_FILE_RUNNER,
      'import sys as _sys, json as _json, io as _io',
      '_payload = _json.loads(_sys.stdin.read())',
      '_out_buf, _err_buf = _io.StringIO(), _io.StringIO()',
      '_prev_out, _prev_err = _sys.stdout, _sys.stderr',
      '_sys.stdout, _sys.stderr = _out_buf, _err_buf',
      'try:',
      '    _res = _obox_invoke_file(_payload)',
      'finally:',
      '    _sys.stdout, _sys.stderr = _prev_out, _prev_err',
      '_res["stdout"] = _out_buf.getvalue()',
      '_res["stderr"] = _err_buf.getvalue() + (("\\n" if _err_buf.getvalue() and _res.get("traceback") else "") + (_res.get("traceback") or ""))',
      `print(${JSON.stringify(PY_CALL_RESULT_MARKER)} + _json.dumps(_res, ensure_ascii=False))`,
    ].join('\n');

    try {
      const subRes = await runSubprocessWithEnv(
        loc.pythonExecutable,
        ['-I', '-u', '-c', subprocessScript],
        loc.pythonDir,
        buildEmbeddedPipEnv(loc.pythonDir),
        timeoutMs,
        JSON.stringify(invokePayload),
      );
      if (subRes.timedOut) {
        return fail(
          `Python file execution timed out after ${timeoutMs}ms`,
          fileType,
          moduleName,
          subRes.stdout,
          subRes.stderr,
          'python3.14t-subprocess',
        );
      }
      const markerIdx = subRes.stdout.lastIndexOf(PY_CALL_RESULT_MARKER);
      if (markerIdx >= 0) {
        const jsonPart = subRes.stdout.slice(markerIdx + PY_CALL_RESULT_MARKER.length).trim();
        const parsed = JSON.parse(jsonPart) as {
          ok?: boolean;
          result?: unknown;
          resultRepr?: string | null;
          stdout?: string;
          stderr?: string;
          error?: string | null;
        };
        return {
          ok: Boolean(parsed.ok),
          result: parsed.result ?? null,
          resultRepr: parsed.resultRepr ?? null,
          stdout: String(parsed.stdout ?? ''),
          stderr: [parsed.stderr, subRes.stderr].filter(Boolean).join('\n').trim(),
          filePath: resolvedFile,
          fileType,
          moduleName,
          functionName: funcName,
          durationMs: Date.now() - started,
          runtime: 'python3.14t-subprocess',
          error: parsed.ok ? undefined : String(parsed.error || 'Python function call failed'),
        };
      }
      return fail(
        subRes.stderr.trim() || `Embedded Python exited with code ${subRes.code}`,
        fileType,
        moduleName,
        subRes.stdout,
        subRes.stderr,
        'python3.14t-subprocess',
      );
    } catch (err) {
      return fail(
        err instanceof Error ? err.message : String(err),
        fileType,
        moduleName,
        '',
        err instanceof Error ? err.message : String(err),
        'python3.14t-subprocess',
      );
    }
  }

  // Fast path: execute directly inside the persistent embedded Python 3.14t (`obox_py.pyd`) runtime
  const inProcessCode = [
    PY_CALL_FILE_RUNNER,
    '_obox_user_out, _obox_user_err = io.StringIO(), io.StringIO()',
    '_obox_prev_out, _obox_prev_err = sys.stdout, sys.stderr',
    'sys.stdout, sys.stderr = _obox_user_out, _obox_user_err',
    'try:',
    '    _obox_outcome = _obox_invoke_file(__obox_call_payload__)',
    'finally:',
    '    sys.stdout, sys.stderr = _obox_prev_out, _obox_prev_err',
    '_obox_outcome["stdout"] = _obox_user_out.getvalue()',
    '_obox_outcome["stderr"] = _obox_user_err.getvalue() + (("\\n" if _obox_user_err.getvalue() and _obox_outcome.get("traceback") else "") + (_obox_outcome.get("traceback") or ""))',
    `print(${JSON.stringify(PY_CALL_RESULT_MARKER)} + json.dumps(_obox_outcome, ensure_ascii=False))`,
  ].join('\n');

  const execRes = await execPythonNative(
    inProcessCode,
    {
      globals: { __obox_call_payload__: invokePayload },
      timeoutMs,
    },
    app,
  );

  if (!execRes.ok) {
    return fail(
      execRes.error || execRes.stderr || 'Embedded Python execution failed',
      fileType,
      moduleName,
      execRes.stdout,
      execRes.stderr,
      execRes.runtime,
    );
  }

  const markerIdx = execRes.stdout.lastIndexOf(PY_CALL_RESULT_MARKER);
  if (markerIdx < 0) {
    return fail(
      'Embedded Python runner did not return a structured call result.',
      fileType,
      moduleName,
      execRes.stdout,
      execRes.stderr,
      execRes.runtime,
    );
  }

  try {
    const jsonPart = execRes.stdout.slice(markerIdx + PY_CALL_RESULT_MARKER.length).trim();
    const parsed = JSON.parse(jsonPart) as {
      ok?: boolean;
      result?: unknown;
      resultRepr?: string | null;
      stdout?: string;
      stderr?: string;
      error?: string | null;
    };
    return {
      ok: Boolean(parsed.ok),
      result: parsed.result ?? null,
      resultRepr: parsed.resultRepr ?? null,
      stdout: String(parsed.stdout ?? ''),
      stderr: [parsed.stderr, execRes.stderr].filter(Boolean).join('\n').trim(),
      filePath: resolvedFile,
      fileType,
      moduleName,
      functionName: funcName,
      durationMs: Date.now() - started,
      runtime: execRes.runtime,
      error: parsed.ok ? undefined : String(parsed.error || 'Python function call failed'),
    };
  } catch (err) {
    return fail(
      `Failed to parse Python call result: ${err instanceof Error ? err.message : String(err)}`,
      fileType,
      moduleName,
      execRes.stdout,
      execRes.stderr,
      execRes.runtime,
    );
  }
}

/**
 * Executes a `.py` script file top-to-bottom inside the embedded Python 3.14t runtime.
 */
export async function runPythonFile(
  filePath: string,
  options: MainPyRunFileOptions = {},
  app?: ElectronModule['app'],
): Promise<MainPyExecResult> {
  const started = Date.now();
  const rawFile = String(filePath ?? '').trim();
  if (!rawFile || rawFile.includes('\0')) {
    const err = 'filePath is required and must point to a .py file.';
    return {
      ok: false,
      stdout: '',
      stderr: err,
      usesMatplotlib: false,
      recommendedBackend: 'python3.14t-pyo3',
      durationMs: Date.now() - started,
      runtime: 'python3.14t-pyo3',
      error: err,
    };
  }

  const resolvedFile = path.resolve(rawFile);
  if (!fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) {
    const err = `Python file not found: ${resolvedFile}`;
    return {
      ok: false,
      stdout: '',
      stderr: err,
      usesMatplotlib: false,
      recommendedBackend: 'python3.14t-pyo3',
      durationMs: Date.now() - started,
      runtime: 'python3.14t-pyo3',
      error: err,
    };
  }

  const ext = path.extname(resolvedFile).toLowerCase();
  if (ext !== '.py') {
    const err = `runFile expects a .py file (got "${ext}"). Use callFile() to invoke functions in .pyd/.so modules.`;
    return {
      ok: false,
      stdout: '',
      stderr: err,
      usesMatplotlib: false,
      recommendedBackend: 'python3.14t-pyo3',
      durationMs: Date.now() - started,
      runtime: 'python3.14t-pyo3',
      error: err,
    };
  }

  const sourceCode = fs.readFileSync(resolvedFile, 'utf-8');
  const usesMatplotlib = detectMatplotlibCode(sourceCode);
  const sysPaths = Array.isArray(options.sysPaths)
    ? options.sysPaths.map((p) => String(p ?? '').trim()).filter(Boolean)
    : [];
  const argv = [
    resolvedFile,
    ...(Array.isArray(options.args) ? options.args.map((a) => String(a)) : []),
  ];

  const runner = [
    'import os, sys, runpy',
    '_file = os.path.abspath(__obox_run_cfg__["filePath"])',
    '_dir = os.path.dirname(_file)',
    'for _p in [_dir, *(__obox_run_cfg__.get("sysPaths") or [])]:',
    '    if isinstance(_p, str) and _p.strip():',
    '        _ap = os.path.abspath(_p.strip())',
    '        if _ap not in sys.path:',
    '            sys.path.insert(0, _ap)',
    '_prev_argv = sys.argv',
    '_prev_cwd = os.getcwd()',
    'sys.argv = list(__obox_run_cfg__.get("argv") or [_file])',
    '_init_globals = dict(__obox_run_cfg__.get("globals") or {})',
    'try:',
    '    if __obox_run_cfg__.get("cwd"):',
    '        os.chdir(os.path.abspath(__obox_run_cfg__["cwd"]))',
    '    _ns = runpy.run_path(_file, init_globals=_init_globals, run_name="__main__")',
    '    if "__obox_result__" in _ns:',
    '        __obox_result__ = _ns["__obox_result__"]',
    'finally:',
    '    sys.argv = _prev_argv',
    '    try:',
    '        os.chdir(_prev_cwd)',
    '    except Exception:',
    '        pass',
  ].join('\n');

  const res = await execPythonNative(
    runner,
    {
      globals: {
        __obox_run_cfg__: {
          filePath: resolvedFile,
          sysPaths,
          argv,
          cwd: typeof options.cwd === 'string' && options.cwd.trim() ? options.cwd.trim() : null,
          globals: options.globals ?? {},
        },
      },
      timeoutMs: options.timeoutMs ?? 30_000,
    },
    app,
  );
  return {
    ...res,
    usesMatplotlib: res.usesMatplotlib || usesMatplotlib,
  };
}
