---
name: obox-python-extension
description: Guide for building native Python extensions (runtime: "python", compiled to index.pyd/index.so) using obox_ext_sdk.py, embedded Python 3.14t with pip/paramiko/matplotlib, and 6-platform .oix CI.
---

# obox Python Extension Skill

Use this skill when building Python-backed obox extensions (`runtime: "python"`) compiled to `.pyd`/`.so` via Nuitka or invoking obox's embedded Python 3.14t runtime (`pip`, `paramiko`, `numpy`, `pandas`, `matplotlib`).

> **Frontend UI Delegation (Mandatory)**: Whenever a Python extension includes a micro-app UI (`contributes.apps`), you **MUST** invoke **`.agents/skills/obox-frontend-design/SKILL.md`** (grounded in root `/DESIGN.md`) to build the interface with **Vite + React** into `dist/index.html`.

## 1. Embedded Python 3.14t Environment

obox bundles an isolated, free-threaded **Python 3.14t** runtime (`python/3.14t/`) pre-installed with:
- **`pip`** — Users can inspect and install additional third-party PyPI packages directly from **Settings → Python Environment** (automatically honoring obox Proxy settings).
- **`paramiko`** (with `cryptography`, `bcrypt`, `pynacl`, `invoke`) — Ready for SSH/SFTP automation extensions.
- **`numpy`**, **`pandas`**, **`matplotlib`**, **`pillow`** — Ready for scientific computation and interactive WebAgg / PNG charting.

## 2. Python Extension Structure (`src/extension.py`)

Extensions export `activate(context, obox)` and `deactivate()` and use `obox_ext_sdk`:

```python
from __future__ import annotations
from typing import Any

def activate(context: Any, obox: Any) -> dict[str, Any]:
    def render_chart(title: str = "Signal") -> dict[str, Any]:
        code = f"""
import numpy as np
import matplotlib.pyplot as plt
x = np.linspace(0, 2 * np.pi, 200)
fig, ax = plt.subplots(figsize=(6, 3.6), dpi=130)
ax.plot(x, np.sin(x), label='sin(x)')
ax.set_title({title!r})
ax.legend()
fig.tight_layout()
"""
        return obox.python.matplotlib.render_png({"code": code, "dpi": 130})

    disp = obox.commands.register_command("myPyExt.renderChart", render_chart)
    context.subscriptions.append(disp)
    return {"ready": True}

def deactivate() -> None:
    pass
```

### Host APIs & `obox://` Deep Links in Python SDK
- `obox.net.fetch(url, options)` — Performs an HTTP/HTTPS request routed automatically through obox's configured proxy (`http://`, `https://`, `socks5://`, `strictSSL`, `bypassList`).
- `obox.ai.chat({"prompt": "...", "images": [...]})` — Invokes single-turn AI chat through the configured OpenAI/Anthropic provider & proxy.
- `obox.python.list_packages()` / `obox.python.install_package("requests")` — Queries or installs third-party libraries into the embedded Python environment.
- `obox.workspace.fs` (`read_file`, `write_file`, `stat`, `read_directory`, `create_directory`, `delete`) — Enforces extension directory confinement via authenticated loopback `POST /fs/authorize` (and strict canonical path checking in headless mode). Direct no-prompt access is limited to `context.extension_path` (including `storage/` & `data/`) and `context.global_storage_path`; accessing any path outside triggers a modal user authorization dialog on **every single operation** (never cached).
- `obox://{extensionName}.{author}/{command}` — Any command registered via `obox.commands.register_command(...)` can be deep-linked from OS URLs, receiving query parameters and `__oboxProtocol` in its argument payload.

## 3. Compiling to `.pyd` / `.so` with Nuitka

Build a platform-native compiled extension module (`index.pyd` on Windows, `index.so` on macOS/Linux):

```bash
python -m nuitka --module src/extension.py \
  --output-filename=index \
  --no-pyi-file \
  --remove-output \
  --output-dir=dist
```

Rename the output to `index.pyd` (Windows) or `index.so` (macOS/Linux) and declare it in `manifest.json`:

```json
{
  "id": "my-py-ext.community",
  "name": "%ext.name%",
  "author": "community",
  "publisher": "community",
  "version": "1.0.0",
  "description": "%ext.description%",
  "icon": "BarChart3",
  "category": "developer",
  "runtime": "python",
  "target": "win32-x64",
  "main": "index.pyd",
  "contributes": {
    "commands": [{ "command": "myPyExt.renderChart", "title": "Render Chart" }]
  }
}
```

## 4. Packaging & Security Rules

- Always choose an accurate `"category"` in `manifest.json` (and each `contributes.apps[].category`) matching the extension's purpose: `"developer"` (开发工具, e.g. data science / Matplotlib / SSH / DevOps), `"utilities"` (实用工具, e.g. file/image/PDF/converter tools), `"productivity"` (效率专注, e.g. notes/learning/AI assistants), or `"custom"` (其他, only when none of the above apply).
- Always release platform-specific `.oix` archives (`win32-x64`, `win32-arm64`, `darwin-x64`, `darwin-arm64`, `linux-x64`, `linux-arm64`) with `macos-15` runners.
- **Python Runtime Audit Hook (`sys.addaudithook`) & Permissions**: `pythonExtHost.ts` runs extensions inside an isolated Python child process with canonical `os.path.commonpath` + `os.path.realpath` confinement and a runtime `sys.addaudithook` blocking `open()` outside `<extensionDir>` / `~/obox/storage/{extensionId}`, blocking `subprocess.Popen`/`os.system`/`os.exec`/`os.spawn`, and blocking `socket.connect` unless the corresponding permission is granted via `PermissionManager`. Declare required permissions in `manifest.json` `"permissions"`.
- Store persistent extension data inside `<extensionDir>/storage/`, `<extensionDir>/data/`, or `context.global_storage_path` so `obox.workspace.fs` and file I/O run cleanly without prompting and survive `.oix` upgrades.
- Never shell out with `os.system` or `subprocess(..., shell=True)` on untrusted user strings.
- Close Paramiko SSH/SFTP clients and SQLite connections inside `try/finally` and `deactivate()` to prevent socket or memory leaks.
