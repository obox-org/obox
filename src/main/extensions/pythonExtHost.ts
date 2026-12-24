import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { NativeExtActionOutcome } from '../../../libs/napi/index.d';
import { locateEmbeddedPython } from '../python/pyRuntime';
import type { ElectronModule } from '../types';

interface PendingRpc {
  resolve: (outcome: NativeExtActionOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
}

const PYTHON_HOST_DRIVER = `
import importlib.machinery, importlib.util, json, os, sys, traceback

sdk_dir = os.environ.get("OBOX_PY_SDK_DIR", "")
if sdk_dir and os.path.isdir(sdk_dir) and sdk_dir not in sys.path:
    sys.path.insert(0, sdk_dir)

pyd_dir = os.environ.get("OBOX_PYD_DIR", "")
if pyd_dir and os.path.isdir(pyd_dir) and pyd_dir not in sys.path:
    sys.path.insert(0, pyd_dir)

import obox_ext_sdk
sys.modules["obox"] = obox_ext_sdk

LOADED = {}

def resolve_entry_file(ext_dir, entry_rel):
    candidates = []
    if entry_rel:
        norm = entry_rel.replace("\\\\", "/").lstrip("./")
        candidate = os.path.abspath(os.path.join(ext_dir, norm))
        if candidate.startswith(os.path.abspath(ext_dir)) and os.path.isfile(candidate):
            candidates.append(candidate)

    if os.name == "nt":
        defaults = ["index.pyd", "index.so"]
    else:
        defaults = ["index.so", "index.pyd"]

    for name in defaults:
        p = os.path.join(ext_dir, name)
        if os.path.isfile(p):
            candidates.append(p)

    # Also match Nuitka ABI-tagged extension modules like index.cp314t-win_amd64.pyd or index.cpython-314t-x86_64-linux-gnu.so
    if os.path.isdir(ext_dir):
        for fname in sorted(os.listdir(ext_dir)):
            low = fname.lower()
            if low.startswith("index.") and (low.endswith(".pyd") or low.endswith(".so")):
                p = os.path.join(ext_dir, fname)
                if os.path.isfile(p) and p not in candidates:
                    candidates.append(p)

    return candidates[0] if candidates else None

def load_native_py_module(ext_id, entry_path):
    mod_name = "obox_ext_" + "".join(ch if ch.isalnum() else "_" for ch in ext_id)
    ext_dir = os.path.dirname(entry_path)
    if ext_dir and ext_dir not in sys.path:
        sys.path.insert(0, ext_dir)

    low = entry_path.lower()
    if low.endswith(".pyd") or low.endswith(".so"):
        loader = importlib.machinery.ExtensionFileLoader("index", entry_path)
        spec = importlib.util.spec_from_loader("index", loader)
    else:
        spec = importlib.util.spec_from_file_location(mod_name, entry_path)

    if spec is None or spec.loader is None:
        raise RuntimeError(f"Failed to create Python module spec for {entry_path}")

    module = importlib.util.module_from_spec(spec)
    sys.modules[mod_name] = module
    spec.loader.exec_module(module)
    return module

def handle_request(req):
    action = req.get("action")
    ext_id = str(req.get("extensionId") or "")

    if action == "activate":
        # Clean up any previous activation of the same extension
        prev = LOADED.pop(ext_id, None)
        if prev is not None:
            for sub in list(prev["context"].subscriptions):
                try:
                    sub.dispose()
                except Exception:
                    pass
            deact = getattr(prev["module"], "deactivate", None)
            if callable(deact):
                try:
                    deact()
                except Exception:
                    pass
            try:
                prev["bridge"].close_all_dbs()
            except Exception:
                pass

        ext_dir = str(req.get("extensionDir") or "")
        entry_rel = req.get("entryRel")
        snapshot = json.loads(req.get("contextJson") or "{}")
        entry_path = resolve_entry_file(ext_dir, entry_rel)
        if not entry_path:
            return {
                "ok": False,
                "entryPath": None,
                "registeredCommands": [],
                "hostCalls": [],
                "resultJson": None,
                "error": f"No Nuitka Python entry (index.pyd / index.so) found in {ext_dir}",
            }

        bridge = obox_ext_sdk._HostBridge(snapshot)
        ctx = obox_ext_sdk.ExtensionContext(snapshot, bridge)
        api = obox_ext_sdk.OboxAPI(snapshot, bridge)
        module = load_native_py_module(ext_id, entry_path)

        activate_fn = getattr(module, "activate", None)
        deactivate_fn = getattr(module, "deactivate", None)
        missing_hooks = []
        if not callable(activate_fn):
            missing_hooks.append("activate")
        if not callable(deactivate_fn):
            missing_hooks.append("deactivate")
        if missing_hooks:
            return {
                "ok": False,
                "entryPath": entry_path,
                "registeredCommands": [],
                "hostCalls": [],
                "resultJson": None,
                "error": f"Python extension module ({os.path.basename(entry_path)}) must export both activate(context, obox) and deactivate() functions (missing: {', '.join(missing_hooks)}).",
            }

        try:
            exports_val = activate_fn(ctx, api)
        except TypeError as exc:
            if exc.__traceback__ is not None and exc.__traceback__.tb_next is None:
                exports_val = activate_fn(ctx)
            else:
                raise

        LOADED[ext_id] = {
            "module": module,
            "context": ctx,
            "api": api,
            "bridge": bridge,
            "entryPath": entry_path,
        }
        try:
            result_json = json.dumps(exports_val, ensure_ascii=False) if exports_val is not None else None
        except Exception:
            result_json = json.dumps(repr(exports_val), ensure_ascii=False)

        return {
            "ok": True,
            "entryPath": entry_path,
            "registeredCommands": list(bridge.registered_commands),
            "hostCalls": list(bridge.host_calls),
            "resultJson": result_json,
            "error": None,
        }

    if action == "invoke":
        rec = LOADED.get(ext_id)
        if not rec:
            return {
                "ok": False,
                "entryPath": None,
                "registeredCommands": [],
                "hostCalls": [],
                "resultJson": None,
                "error": f'Python extension "{ext_id}" is not loaded',
            }
        fresh_ctx = json.loads(req.get("contextJson") or "{}") if req.get("contextJson") else None
        bridge = rec["bridge"]
        bridge.reset_turn(fresh_ctx)
        cmd_id = str(req.get("commandId") or "")
        args = json.loads(req.get("argsJson") or "[]")
        handler = bridge.command_handlers.get(cmd_id)
        if not callable(handler):
            return {
                "ok": False,
                "entryPath": rec["entryPath"],
                "registeredCommands": list(bridge.registered_commands),
                "hostCalls": [],
                "resultJson": None,
                "error": f'Command "{cmd_id}" is not registered by Python extension "{ext_id}"',
            }
        res = handler(*args) if isinstance(args, list) else handler(args)
        try:
            result_json = json.dumps(res, ensure_ascii=False) if res is not None else None
        except Exception:
            result_json = json.dumps(repr(res), ensure_ascii=False)
        return {
            "ok": True,
            "entryPath": rec["entryPath"],
            "registeredCommands": list(bridge.registered_commands),
            "hostCalls": list(bridge.host_calls),
            "resultJson": result_json,
            "error": None,
        }

    if action == "deactivate":
        rec = LOADED.pop(ext_id, None)
        if not rec:
            return {
                "ok": True,
                "entryPath": None,
                "registeredCommands": [],
                "hostCalls": [],
                "resultJson": None,
                "error": None,
            }
        bridge = rec["bridge"]
        bridge.reset_turn()
        for sub in list(rec["context"].subscriptions):
            try:
                sub.dispose()
            except Exception:
                pass
        rec["context"].subscriptions.clear()
        deact = getattr(rec["module"], "deactivate", None)
        if callable(deact):
            deact()
        try:
            bridge.close_all_dbs()
        except Exception:
            pass
        return {
            "ok": True,
            "entryPath": rec["entryPath"],
            "registeredCommands": [],
            "hostCalls": list(bridge.host_calls),
            "resultJson": None,
            "error": None,
        }

    return {
        "ok": False,
        "entryPath": None,
        "registeredCommands": [],
        "hostCalls": [],
        "resultJson": None,
        "error": f"Unknown python host action: {action}",
    }

for raw_line in sys.stdin:
    line = raw_line.strip()
    if not line:
        continue
    req_id = None
    try:
        req = json.loads(line)
        req_id = req.get("id")
        outcome = handle_request(req)
    except Exception as exc:
        outcome = {
            "ok": False,
            "entryPath": None,
            "registeredCommands": [],
            "hostCalls": [],
            "resultJson": None,
            "error": f"{exc}\\n{traceback.format_exc()}",
        }
    sys.stdout.write(json.dumps({"id": req_id, "outcome": outcome}, ensure_ascii=False) + "\\n")
    sys.stdout.flush()
`.trim();

function resolvePythonSdkDir(app?: ElectronModule['app']): string {
  const electronProcess = process as NodeJS.Process & { resourcesPath?: string };
  const candidates = [
    app?.isPackaged && electronProcess.resourcesPath
      ? path.resolve(electronProcess.resourcesPath, 'python')
      : null,
    path.resolve(process.cwd(), 'python'),
  ].filter((p): p is string => Boolean(p));

  return candidates.find((p) => fs.existsSync(path.join(p, 'obox_ext_sdk.py'))) ?? candidates[0];
}

function resolvePythonBinary(app?: ElectronModule['app']): {
  executable: string;
  pythonHome?: string;
  pydDir?: string | null;
  pydPath?: string | null;
} {
  const loc = locateEmbeddedPython(app);
  if (loc.pythonExecutable) {
    return {
      executable: loc.pythonExecutable,
      pythonHome: loc.pythonDir,
      pydDir: loc.pydDir,
      pydPath: loc.pydPath,
    };
  }
  return {
    executable: process.platform === 'win32' ? 'python' : 'python3',
    pydDir: loc.pydDir,
    pydPath: loc.pydPath,
  };
}

export class PythonExtensionHost {
  private child: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuffer = '';
  private nextId = 1;
  private pending = new Map<number, PendingRpc>();
  private loadedExtensionIds = new Set<string>();
  private app?: ElectronModule['app'];

  constructor(app?: ElectronModule['app']) {
    this.app = app;
  }

  private ensureWorker(): ChildProcessWithoutNullStreams {
    if (this.child && !this.child.killed && this.child.exitCode === null) {
      return this.child;
    }

    const { executable, pythonHome, pydDir, pydPath } = resolvePythonBinary(this.app);
    const sdkDir = resolvePythonSdkDir(this.app);
    const child = spawn(executable, ['-u', '-c', PYTHON_HOST_DRIVER], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ...(pythonHome ? { PYTHONHOME: pythonHome, OBOX_EMBED_PYTHON_DIR: pythonHome } : {}),
        ...(pydDir ? { OBOX_PYD_DIR: pydDir } : {}),
        ...(pydPath ? { OBOX_PYD_PATH: pydPath } : {}),
        PYTHONUTF8: '1',
        OBOX_PY_SDK_DIR: sdkDir,
      },
    });

    this.stdoutBuffer = '';
    child.stdout.setEncoding('utf-8');
    child.stdout.on('data', (chunk: string) => {
      this.stdoutBuffer += chunk;
      let nl = this.stdoutBuffer.indexOf('\n');
      while (nl !== -1) {
        const line = this.stdoutBuffer.slice(0, nl).trim();
        this.stdoutBuffer = this.stdoutBuffer.slice(nl + 1);
        if (line) this.handleLine(line);
        nl = this.stdoutBuffer.indexOf('\n');
      }
    });

    child.stderr.setEncoding('utf-8');
    child.stderr.on('data', () => {
      // Continuously drain stderr so Python 3.14t / Matplotlib warnings never stall the OS pipe
    });

    child.on('exit', () => {
      for (const [id, req] of this.pending.entries()) {
        clearTimeout(req.timer);
        req.resolve({
          ok: false,
          registeredCommands: [],
          hostCalls: [],
          error: 'Python extension host process exited unexpectedly.',
        });
        this.pending.delete(id);
      }
      if (this.child === child) {
        this.child = null;
      }
      this.loadedExtensionIds.clear();
    });

    child.on('error', (err) => {
      for (const [id, req] of this.pending.entries()) {
        clearTimeout(req.timer);
        req.resolve({
          ok: false,
          registeredCommands: [],
          hostCalls: [],
          error: `Failed to start Python runtime (${executable}): ${err.message}`,
        });
        this.pending.delete(id);
      }
      if (this.child === child) {
        this.child = null;
      }
      this.loadedExtensionIds.clear();
    });

    this.child = child;
    return child;
  }

  private handleLine(line: string): void {
    try {
      const msg = JSON.parse(line) as { id?: number; outcome?: NativeExtActionOutcome };
      if (typeof msg.id !== 'number') return;
      const req = this.pending.get(msg.id);
      if (!req) return;
      clearTimeout(req.timer);
      this.pending.delete(msg.id);
      req.resolve(
        msg.outcome ?? {
          ok: false,
          registeredCommands: [],
          hostCalls: [],
          error: 'Empty outcome from Python extension host',
        },
      );
    } catch {
      // Ignore non-JSON diagnostic lines
    }
  }

  private sendRequest(payload: Record<string, unknown>, timeoutMs = 60000): Promise<NativeExtActionOutcome> {
    return new Promise((resolve) => {
      let worker: ChildProcessWithoutNullStreams;
      try {
        worker = this.ensureWorker();
      } catch (err) {
        resolve({
          ok: false,
          registeredCommands: [],
          hostCalls: [],
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }

      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({
          ok: false,
          registeredCommands: [],
          hostCalls: [],
          error: `Python extension RPC timed out after ${timeoutMs}ms`,
        });
      }, timeoutMs);

      this.pending.set(id, { resolve, timer });
      try {
        worker.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({
          ok: false,
          registeredCommands: [],
          hostCalls: [],
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
  }

  hasExtension(extensionId: string): boolean {
    const target = String(extensionId || '').trim().toLowerCase();
    if (!target) return false;
    for (const id of this.loadedExtensionIds) {
      if (id.toLowerCase() === target) return true;
    }
    return false;
  }

  async activate(
    extensionId: string,
    extensionDir: string,
    entryRel: string | undefined,
    contextJson: string,
  ): Promise<NativeExtActionOutcome> {
    const outcome = await this.sendRequest({
      action: 'activate',
      extensionId,
      extensionDir,
      entryRel,
      contextJson,
    });
    if (outcome.ok) {
      this.loadedExtensionIds.add(extensionId);
    }
    return outcome;
  }

  invokeCommand(
    extensionId: string,
    commandId: string,
    argsJson: string,
    contextJson?: string,
  ): Promise<NativeExtActionOutcome> {
    return this.sendRequest({
      action: 'invoke',
      extensionId,
      commandId,
      argsJson,
      contextJson,
    });
  }

  async deactivate(extensionId: string): Promise<NativeExtActionOutcome> {
    this.loadedExtensionIds.delete(extensionId);
    if (!this.child) {
      return { ok: true, registeredCommands: [], hostCalls: [] };
    }
    return this.sendRequest({ action: 'deactivate', extensionId }, 8000);
  }

  /**
   * Gracefully deactivates and terminates the Python host subprocess so Windows releases
   * any `LoadLibraryExW` file locks on `.pyd` extension DLLs prior to `.oix` reinstall/uninstall.
   * The worker respawns lazily on the next Python extension activation.
   */
  async recycleForUnlock(extensionId?: string): Promise<void> {
    if (extensionId && this.child && this.hasExtension(extensionId)) {
      await this.deactivate(extensionId).catch(() => {});
    }
    const proc = this.child;
    if (!proc) {
      this.loadedExtensionIds.clear();
      return;
    }
    this.child = null;
    this.loadedExtensionIds.clear();

    if (proc.exitCode !== null || proc.killed) {
      return;
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // Ignore force kill error
        }
        finish();
      }, 1500);

      proc.once('exit', finish);
      proc.once('close', finish);
      try {
        proc.stdin.end();
      } catch {
        // Ignore stdin close error
      }
      try {
        proc.kill();
      } catch {
        finish();
      }
    });
  }

  dispose(): void {
    this.loadedExtensionIds.clear();
    if (this.child && !this.child.killed) {
      try {
        this.child.kill();
      } catch {
        // Ignore cleanup failure
      }
    }
    this.child = null;
  }
}
