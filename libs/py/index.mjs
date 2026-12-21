/**
 * libs/py — Node / Electron Bridge to Rust+PyO3 `obox_py.pyd` (`exec` interface)
 *
 * Locates the embedded `python/3.14t` runtime and compiled `obox_py.pyd` (or `.so`),
 * invokes `obox_py.exec(code, globals_json)` safely via stdin JSON (no shell interpolation),
 * and returns structured execution output + Matplotlib routing metadata.
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PYD_BOOTSTRAP_SCRIPT = `
import json, sys, os
payload = json.loads(sys.stdin.read() or "{}")
action = payload.get("action", "exec")
pyd_dir = payload.get("pydDir")
if pyd_dir and pyd_dir not in sys.path:
    sys.path.insert(0, pyd_dir)

import obox_py
if action == "runtime_info":
    sys.stdout.write(obox_py.runtime_info())
else:
    code = payload.get("code", "")
    globals_json = payload.get("globalsJson")
    sys.stdout.write(obox_py.exec(code, globals_json))
`.trim();

export function detectMatplotlibUsage(code) {
  const lower = String(code || '').toLowerCase();
  return (
    lower.includes('import matplotlib') ||
    lower.includes('from matplotlib') ||
    lower.includes('matplotlib.pyplot') ||
    lower.includes('plt.') ||
    lower.includes('mpl_toolkits')
  );
}

export function resolveEmbeddedPythonPaths(baseDir) {
  const pyDir = path.resolve(baseDir, 'python', '3.14t');
  const pydCandidates = [
    path.resolve(baseDir, 'libs', 'py', 'dist'),
    path.resolve(baseDir, 'libs', 'py', 'target', 'release'),
  ];

  const exeCandidates =
    process.platform === 'win32'
      ? [path.join(pyDir, 'python3.14t.exe'), path.join(pyDir, 'python.exe')]
      : [
          path.join(pyDir, 'bin', 'python3.14t'),
          path.join(pyDir, 'bin', 'python3'),
          path.join(pyDir, 'python3.14t'),
        ];

  const pythonExecutable = exeCandidates.find((p) => fs.existsSync(p)) || null;

  let pydPath = null;
  let pydDir = null;
  for (const dir of pydCandidates) {
    if (!fs.existsSync(dir)) continue;
    for (const fileName of ['obox_py.pyd', 'obox_py.so', 'libobox_py.so', 'libobox_py.dylib']) {
      const candidate = path.join(dir, fileName);
      if (fs.existsSync(candidate)) {
        pydPath = candidate;
        pydDir = dir;
        break;
      }
    }
    if (pydPath) break;
  }

  return {
    pythonDir: pyDir,
    pythonExecutable,
    pydPath,
    pydDir,
  };
}

function invokePydBridge(paths, payload, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    if (!paths.pythonExecutable) {
      reject(new Error(`Embedded Python 3.14t executable not found in ${paths.pythonDir}`));
      return;
    }
    if (!paths.pydPath || !paths.pydDir) {
      reject(new Error('Rust PyO3 module obox_py.pyd is not built yet. Run "npm run build:py".'));
      return;
    }

    const child = execFile(
      paths.pythonExecutable,
      ['-I', '-c', PYD_BOOTSTRAP_SCRIPT],
      {
        cwd: paths.pythonDir,
        timeout: timeoutMs,
        maxBuffer: 10 * 1024 * 1024,
        env: {
          ...process.env,
          PYTHONHOME: paths.pythonDir,
          PYTHONUTF8: '1',
        },
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr?.trim() || error.message));
          return;
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error(`Invalid JSON returned by obox_py.pyd: ${stdout}`));
        }
      },
    );

    child.stdin?.write(JSON.stringify({ ...payload, pydDir: paths.pydDir }));
    child.stdin?.end();
  });
}

export async function execPythonViaPyd(baseDir, code, options = {}) {
  const paths = resolveEmbeddedPythonPaths(baseDir);
  const globalsJson =
    options.globals && typeof options.globals === 'object'
      ? JSON.stringify(options.globals)
      : undefined;
  return invokePydBridge(
    paths,
    { action: 'exec', code: String(code ?? ''), globalsJson },
    options.timeoutMs ?? 30000,
  );
}

export async function getPyRuntimeInfoViaPyd(baseDir) {
  const paths = resolveEmbeddedPythonPaths(baseDir);
  return invokePydBridge(paths, { action: 'runtime_info' }, 10000);
}
