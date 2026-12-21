import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getOboxNativeAddon } from '../native/oboxNative';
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
  };
  error?: string;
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
    const raw = await callRustPydMiddleware(loc, 'webagg', { command }, 60000);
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
      packages: { numpy: null, pandas: null, matplotlib: null },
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
      },
    };
  } catch (err) {
    return {
      pythonDir: loc.pythonDir,
      pythonExecutable: loc.pythonExecutable,
      pydPath: loc.pydPath,
      ready: false,
      packages: { numpy: null, pandas: null, matplotlib: null },
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
