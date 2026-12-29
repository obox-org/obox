/**
 * obox — Remote SSH / SFTP Service (Paramiko over Embedded Python 3.14t)
 *
 * Provides secure, shell-free SFTP browsing operations (`test`, `listDir`, `mkdir`, `stat`)
 * powering `obox.window.showRemoteOpenDialog` and `obox.window.showRemoteDirectoryDialog`.
 *
 * Security invariants:
 *   - Runs via `spawn(..., { shell: false })` with JSON payloads strictly over stdin/stdout.
 *   - Never interpolates credentials, hosts, or paths into shell commands or Python source code.
 *   - Enforces strict host/port/path validation and bounded timeouts.
 *   - Gated by `obox.permission.SSH_SFTP` in `PermissionManager`.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { locateEmbeddedPython } from '../python/pyRuntime';
import type { ElectronModule } from '../types';

export interface SftpConnectionConfig {
  host: string;
  port?: number;
  username: string;
  authType?: 'password' | 'privateKey';
  password?: string;
  privateKeyPath?: string;
  privateKeyContent?: string;
  passphrase?: string;
  timeoutMs?: number;
}

export interface RemoteFsEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymlink: boolean;
  size: number;
  mtime: number;
  permissions: string;
  extension: string;
}

export interface SftpConnectTestResult {
  ok: boolean;
  homeDir?: string;
  serverBanner?: string;
  error?: string;
}

export interface SftpListDirResult {
  ok: boolean;
  path: string;
  homeDir?: string;
  entries: RemoteFsEntry[];
  error?: string;
}

export interface SftpActionResult {
  ok: boolean;
  path?: string;
  entry?: RemoteFsEntry;
  error?: string;
}

const SFTP_PYTHON_WORKER = `
import io, json, os, posixpath, stat, sys

def format_mode(mode):
    if mode is None:
        return "----------"
    try:
        return stat.filemode(mode)
    except Exception:
        return "----------"

def build_entry(base_dir, attr):
    name = str(attr.filename)
    full_path = posixpath.join(base_dir, name) if base_dir != "/" else "/" + name
    mode = attr.st_mode or 0
    is_dir = stat.S_ISDIR(mode)
    is_link = stat.S_ISLNK(mode)
    ext = ""
    if not is_dir and "." in name and not name.startswith("."):
        ext = name.rsplit(".", 1)[-1].lower()
    return {
        "name": name,
        "path": posixpath.normpath(full_path),
        "isDirectory": bool(is_dir),
        "isSymlink": bool(is_link),
        "size": int(attr.st_size or 0),
        "mtime": int((attr.st_mtime or 0) * 1000),
        "permissions": format_mode(mode),
        "extension": ext,
    }

def load_private_key(paramiko_mod, key_path, key_content, passphrase):
    key_classes = []
    for cls_name in ("Ed25519Key", "ECDSAKey", "RSAKey", "DSSKey"):
        cls = getattr(paramiko_mod, cls_name, None)
        if cls is not None:
            key_classes.append(cls)
    last_err = None
    for cls in key_classes:
        try:
            if key_content:
                return cls.from_private_key(io.StringIO(key_content), password=passphrase or None)
            if key_path:
                return cls.from_private_key_file(key_path, password=passphrase or None)
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"Failed to parse SSH private key: {last_err}")

def main():
    raw = sys.stdin.read()
    req = json.loads(raw or "{}")
    action = str(req.get("action") or "list")
    conn = req.get("connection") or {}
    host = str(conn.get("host") or "").strip()
    port = int(conn.get("port") or 22)
    username = str(conn.get("username") or "").strip()
    auth_type = str(conn.get("authType") or "password")
    password = conn.get("password") or ""
    key_path = str(conn.get("privateKeyPath") or "").strip()
    key_content = str(conn.get("privateKeyContent") or "").strip()
    passphrase = conn.get("passphrase") or ""
    timeout_sec = max(3.0, min(float(conn.get("timeoutMs") or 15000) / 1000.0, 60.0))

    try:
        import paramiko
    except Exception as exc:
        sys.stdout.write(json.dumps({"ok": False, "error": f"paramiko is not available in Python runtime: {exc}"}))
        return

    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    sftp = None
    try:
        connect_kwargs = {
            "hostname": host,
            "port": port,
            "username": username,
            "timeout": timeout_sec,
            "banner_timeout": timeout_sec,
            "auth_timeout": timeout_sec,
            "look_for_keys": False,
            "allow_agent": False,
        }
        if auth_type == "privateKey" or key_path or key_content:
            connect_kwargs["pkey"] = load_private_key(paramiko, key_path, key_content, passphrase)
        else:
            connect_kwargs["password"] = str(password)

        client.connect(**connect_kwargs)
        sftp = client.open_sftp()
        home_dir = sftp.normalize(".")

        if action == "test":
            transport = client.get_transport()
            banner = transport.remote_version if transport else ""
            sys.stdout.write(json.dumps({"ok": True, "homeDir": home_dir, "serverBanner": banner}, ensure_ascii=False))
            return

        raw_path = str(req.get("remotePath") or "").strip()
        if not raw_path or raw_path == "~":
            target_path = home_dir
        elif raw_path.startswith("~/"):
            target_path = posixpath.normpath(posixpath.join(home_dir, raw_path[2:]))
        else:
            target_path = posixpath.normpath(raw_path)

        if action == "list":
            resolved = sftp.normalize(target_path)
            attrs = sftp.listdir_attr(resolved)
            entries = []
            for a in attrs:
                item = build_entry(resolved, a)
                # Follow symlink metadata cleanly to detect linked directories
                if item["isSymlink"]:
                    try:
                        st = sftp.stat(item["path"])
                        if st.st_mode and stat.S_ISDIR(st.st_mode):
                            item["isDirectory"] = True
                    except Exception:
                        pass
                entries.append(item)
            entries.sort(key=lambda e: (0 if e["isDirectory"] else 1, e["name"].lower()))
            sys.stdout.write(json.dumps({"ok": True, "path": resolved, "homeDir": home_dir, "entries": entries}, ensure_ascii=False))
            return

        if action == "mkdir":
            sftp.mkdir(target_path)
            sys.stdout.write(json.dumps({"ok": True, "path": target_path}, ensure_ascii=False))
            return

        if action == "stat":
            st = sftp.stat(target_path)
            st.filename = posixpath.basename(target_path) or "/"
            parent_dir = posixpath.dirname(target_path) or "/"
            sys.stdout.write(json.dumps({"ok": True, "path": target_path, "entry": build_entry(parent_dir, st)}, ensure_ascii=False))
            return

        sys.stdout.write(json.dumps({"ok": False, "error": f"Unknown SFTP action: {action}"}))
    except Exception as exc:
        sys.stdout.write(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
    finally:
        try:
            if sftp is not None:
                sftp.close()
        except Exception:
            pass
        try:
            client.close()
        except Exception:
            pass

if __name__ == "__main__":
    main()
`.trim();

function validateConnection(conn: SftpConnectionConfig): string | null {
  const host = String(conn?.host ?? '').trim();
  const username = String(conn?.username ?? '').trim();
  const port = Number(conn?.port ?? 22);
  if (!host || /[\s\0\r\n]/.test(host) || host.length > 255) {
    return 'Invalid SSH host address';
  }
  if (!username || /[\0\r\n]/.test(username) || username.length > 128) {
    return 'Invalid SSH username';
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return 'SSH port must be between 1 and 65535';
  }
  if (conn.privateKeyPath) {
    const kp = String(conn.privateKeyPath).trim();
    if (kp.includes('\0') || !fs.existsSync(kp)) {
      return `SSH private key file not found: ${kp}`;
    }
  }
  return null;
}

function invokeSftpWorker(
  payload: Record<string, unknown>,
  app?: ElectronModule['app'],
  timeoutMs = 20_000,
): Promise<Record<string, unknown>> {
  const loc = locateEmbeddedPython(app);
  const executable =
    loc.pythonExecutable ?? (process.platform === 'win32' ? 'python' : 'python3');

  return new Promise((resolve) => {
    const child = spawn(executable, ['-I', '-u', '-c', SFTP_PYTHON_WORKER], {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ...(loc.pythonExecutable ? { PYTHONHOME: loc.pythonDir } : {}),
        PYTHONUTF8: '1',
      },
    });

    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    let settled = false;

    const finish = (result: Record<string, unknown>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // Ignore kill error
      }
      finish({ ok: false, error: `SFTP operation timed out after ${timeoutMs}ms` });
    }, Math.max(5_000, Math.min(timeoutMs, 60_000)));

    child.stdout.setEncoding('utf-8');
    child.stderr.setEncoding('utf-8');
    child.stdout.on('data', (chunk: string) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk: string) => stderrChunks.push(chunk));

    child.once('error', (err) => {
      finish({ ok: false, error: `Failed to start Python SFTP worker: ${err.message}` });
    });

    child.once('close', () => {
      const out = stdoutChunks.join('').trim();
      if (!out) {
        const err = stderrChunks.join('').trim() || 'Empty response from SFTP worker';
        finish({ ok: false, error: err });
        return;
      }
      try {
        const parsed = JSON.parse(out) as Record<string, unknown>;
        finish(parsed);
      } catch {
        finish({ ok: false, error: `Malformed SFTP worker output: ${out.slice(0, 240)}` });
      }
    });

    try {
      child.stdin.write(JSON.stringify(payload), 'utf-8');
      child.stdin.end();
    } catch (err) {
      finish({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

export async function sftpConnectTest(
  connection: SftpConnectionConfig,
  app?: ElectronModule['app'],
): Promise<SftpConnectTestResult> {
  const err = validateConnection(connection);
  if (err) return { ok: false, error: err };
  const raw = await invokeSftpWorker(
    { action: 'test', connection },
    app,
    connection.timeoutMs ?? 15_000,
  );
  return {
    ok: Boolean(raw.ok),
    homeDir: typeof raw.homeDir === 'string' ? raw.homeDir : undefined,
    serverBanner: typeof raw.serverBanner === 'string' ? raw.serverBanner : undefined,
    error: typeof raw.error === 'string' ? raw.error : undefined,
  };
}

export async function sftpListDirectory(
  connection: SftpConnectionConfig,
  remotePath = '~',
  app?: ElectronModule['app'],
): Promise<SftpListDirResult> {
  const err = validateConnection(connection);
  if (err) return { ok: false, path: remotePath, entries: [], error: err };
  const raw = await invokeSftpWorker(
    { action: 'list', connection, remotePath },
    app,
    connection.timeoutMs ?? 20_000,
  );
  return {
    ok: Boolean(raw.ok),
    path: typeof raw.path === 'string' ? raw.path : remotePath,
    homeDir: typeof raw.homeDir === 'string' ? raw.homeDir : undefined,
    entries: Array.isArray(raw.entries) ? (raw.entries as RemoteFsEntry[]) : [],
    error: typeof raw.error === 'string' ? raw.error : undefined,
  };
}

export async function sftpMakeDirectory(
  connection: SftpConnectionConfig,
  remotePath: string,
  app?: ElectronModule['app'],
): Promise<SftpActionResult> {
  const err = validateConnection(connection);
  if (err) return { ok: false, error: err };
  const cleaned = String(remotePath ?? '').trim();
  if (!cleaned || cleaned.includes('\0')) {
    return { ok: false, error: 'Invalid remote directory path' };
  }
  const raw = await invokeSftpWorker(
    { action: 'mkdir', connection, remotePath: cleaned },
    app,
    connection.timeoutMs ?? 15_000,
  );
  return {
    ok: Boolean(raw.ok),
    path: typeof raw.path === 'string' ? raw.path : cleaned,
    error: typeof raw.error === 'string' ? raw.error : undefined,
  };
}

export async function sftpStatPath(
  connection: SftpConnectionConfig,
  remotePath: string,
  app?: ElectronModule['app'],
): Promise<SftpActionResult> {
  const err = validateConnection(connection);
  if (err) return { ok: false, error: err };
  const raw = await invokeSftpWorker(
    { action: 'stat', connection, remotePath },
    app,
    connection.timeoutMs ?? 15_000,
  );
  return {
    ok: Boolean(raw.ok),
    path: typeof raw.path === 'string' ? raw.path : remotePath,
    entry: raw.entry as RemoteFsEntry | undefined,
    error: typeof raw.error === 'string' ? raw.error : undefined,
  };
}
