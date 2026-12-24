#!/usr/bin/env python3
"""Shared build utilities and extension classification rules for obox."""

from __future__ import annotations

import ast
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

ROOT_DIR = Path(__file__).resolve().parent.parent
EXTENSIONS_DIR = ROOT_DIR / "extensions"
STAGED_SYSTEM_DIR = ROOT_DIR / "build" / "extensions"
COMPILED_EXT_DIR = ROOT_DIR / "build" / "ext-compiled"
OIX_OUTPUT_DIR = ROOT_DIR / "dist-oix"
USER_INSTALL_DIR = Path.home() / "obox" / "extensions"

# Only Apps Hub, Extension Manager, Settings (with Obsidian Slate & Paper Studio themes),
# and Web Server are System Extensions. Every other extension is a User Extension.
SYSTEM_EXTENSION_NAMES: frozenset[str] = frozenset({"apps", "extensions", "settings", "web"})
REQUIRED_SYSTEM_THEMES: frozenset[str] = frozenset({"obsidian-slate", "paper-studio"})
IGNORED_DIR_NAMES: frozenset[str] = frozenset(
    {"node_modules", "__pycache__", ".git", ".vscode", "target", "dist"}
)

VALID_NATIVE_TARGETS: dict[str, str] = {
    "win32-x64": "win32-x64",
    "win-x64": "win32-x64",
    "windows-x64": "win32-x64",
    "win32-x86-64": "win32-x64",
    "win32-arm64": "win32-arm64",
    "win-arm64": "win32-arm64",
    "windows-arm64": "win32-arm64",
    "win32-aarch64": "win32-arm64",
    "linux": "linux",
    "linux-x64": "linux-x64",
    "linux-x86-64": "linux-x64",
    "linux-arm64": "linux-arm64",
    "linux-aarch64": "linux-arm64",
    "macos": "macos",
    "darwin": "macos",
    "macos-x64": "darwin-x64",
    "darwin-x64": "darwin-x64",
    "macos-arm64": "darwin-arm64",
    "darwin-arm64": "darwin-arm64",
}


class BuildError(RuntimeError):
    """Raised when a build or validation step fails."""


@dataclass(frozen=True)
class ExtensionInfo:
    """Normalized metadata for a discovered extension under ./extensions/<dir_name>."""

    dir_name: str
    ext_id: str
    author: str
    version: str
    runtime: str
    is_system: bool
    source_dir: Path
    manifest_path: Path
    manifest: dict[str, Any]

    @property
    def packaged_name(self) -> str:
        return f"{self.dir_name}.{self.author}"

    @property
    def is_native_runtime(self) -> bool:
        return self.runtime in {"rust", "python"}

    @property
    def display_name(self) -> str:
        raw_name = self.manifest.get("name", self.ext_id)
        if isinstance(raw_name, dict):
            return str(raw_name.get("zh-CN") or raw_name.get("en-US") or self.ext_id)
        if isinstance(raw_name, str) and raw_name.startswith("%") and raw_name.endswith("%"):
            key = raw_name[1:-1]
            zh_i18n = self.source_dir / "i18n" / "zh-CN.json"
            if zh_i18n.is_file():
                try:
                    data = json.loads(zh_i18n.read_text(encoding="utf-8"))
                    if key in data:
                        return str(data[key])
                except (OSError, json.JSONDecodeError):
                    pass
        return str(raw_name)


def log_step(tag: str, message: str) -> None:
    print(f"[{tag}] {message}", flush=True)


def detect_host_target() -> str:
    sys_name = platform.system().lower()
    machine = platform.machine().lower()
    is_arm = machine in {"arm64", "aarch64"}
    arch = "arm64" if is_arm else "x64"
    if sys_name == "windows":
        return f"win32-{arch}"
    if sys_name == "darwin":
        return f"darwin-{arch}"
    return f"linux-{arch}"


def normalize_native_target(raw: str) -> str:
    token = raw.strip().lower().replace("_", "-")
    if token in {"win", "win32", "windows"}:
        raise BuildError(
            f"Invalid target '{raw}': Windows Rust/Python extensions MUST declare architecture "
            "(win32-x64 or win32-arm64)."
        )
    normalized = VALID_NATIVE_TARGETS.get(token)
    if not normalized:
        raise BuildError(
            f"Unsupported native target '{raw}'. Supported targets: "
            "win32-x64, win32-arm64, linux, linux-x64, linux-arm64, macos, darwin-x64, darwin-arm64."
        )
    return normalized


def resolve_native_targets(ext: ExtensionInfo, target_override: str | None = None) -> list[str]:
    if not ext.is_native_runtime:
        return []
    raw_targets: list[str] = []
    if target_override:
        raw_targets.append(target_override)
    else:
        if isinstance(ext.manifest.get("target"), str) and ext.manifest["target"].strip():
            raw_targets.append(ext.manifest["target"].strip())
        if isinstance(ext.manifest.get("targets"), list):
            for item in ext.manifest["targets"]:
                if isinstance(item, str) and item.strip():
                    raw_targets.append(item.strip())

    if not raw_targets:
        raise BuildError(
            f"Native {ext.runtime} extension '{ext.dir_name}' MUST declare 'target' or 'targets' "
            "in manifest.json (or pass --target). Windows requires win32-x64/win32-arm64; "
            "Linux supports linux/linux-x64/linux-arm64; macOS supports macos/darwin-x64/darwin-arm64. "
            "TS/JS extensions do not require target declaration."
        )
    return [normalize_native_target(t) for t in raw_targets]


def build_env_with_cargo() -> dict[str, str]:
    env = os.environ.copy()
    cargo_bin = Path.home() / ".cargo" / "bin"
    if cargo_bin.is_dir():
        env["PATH"] = f"{cargo_bin}{os.pathsep}{env.get('PATH', '')}"
    return env


def resolve_local_bin(name: str) -> Path | None:
    bin_dir = ROOT_DIR / "node_modules" / ".bin"
    candidates = [f"{name}.cmd", f"{name}.exe", name] if os.name == "nt" else [name]
    for candidate in candidates:
        path = bin_dir / candidate
        if path.is_file():
            return path
    return None


def resolve_tool(name: str) -> str | None:
    local = resolve_local_bin(name)
    if local:
        return str(local)
    return shutil.which(name, path=build_env_with_cargo().get("PATH"))


def run_cmd(cmd: list[str], cwd: Path = ROOT_DIR, tag: str = "build") -> None:
    log_step(tag, f"$ {' '.join(cmd)}")
    result = subprocess.run(cmd, cwd=str(cwd), env=build_env_with_cargo())
    if result.returncode != 0:
        raise BuildError(f"Command failed (exit {result.returncode}): {' '.join(cmd)}")


def load_extension_info(ext_dir: Path) -> ExtensionInfo:
    manifest_path = ext_dir / "manifest.json"
    if not manifest_path.is_file():
        raise BuildError(f"Missing manifest.json in {ext_dir}")

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise BuildError(f"Invalid JSON in {manifest_path}: {exc}") from exc

    if not isinstance(manifest, dict):
        raise BuildError(f"Manifest root must be a JSON object: {manifest_path}")

    ext_id = str(manifest.get("id", "")).strip()
    author = str(manifest.get("author", "")).strip()
    version = str(manifest.get("version", "1.0.0")).strip() or "1.0.0"
    runtime = str(manifest.get("runtime", "js")).strip().lower() or "js"

    if not ext_id or not author:
        raise BuildError(f"Manifest must define non-empty 'id' and 'author': {manifest_path}")

    is_system = ext_dir.name in SYSTEM_EXTENSION_NAMES
    return ExtensionInfo(
        dir_name=ext_dir.name,
        ext_id=ext_id,
        author=author,
        version=version,
        runtime=runtime,
        is_system=is_system,
        source_dir=ext_dir,
        manifest_path=manifest_path,
        manifest=manifest,
    )


def discover_extensions() -> list[ExtensionInfo]:
    if not EXTENSIONS_DIR.is_dir():
        raise BuildError(f"Extensions directory not found: {EXTENSIONS_DIR}")

    items: list[ExtensionInfo] = []
    for child in sorted(EXTENSIONS_DIR.iterdir(), key=lambda p: p.name):
        if not child.is_dir() or child.name.startswith("."):
            continue
        if not (child / "manifest.json").is_file():
            continue
        items.append(load_extension_info(child))
    return items


def validate_extension_policy(ext: ExtensionInfo, target_override: str | None = None) -> None:
    author_is_obox = ext.author.lower() == "obox"
    id_is_obox = ext.ext_id.lower().endswith(".obox")
    flagged_system = bool(ext.manifest.get("system")) or bool(ext.manifest.get("locked"))

    if ext.is_system:
        if not (author_is_obox and id_is_obox and flagged_system):
            raise BuildError(
                f"System extension '{ext.dir_name}' must declare author='obox', "
                f"id='{ext.dir_name}.obox', system=true, and locked=true."
            )
        if ext.dir_name == "settings":
            themes = ext.manifest.get("contributes", {}).get("themes", [])
            theme_ids = {t.get("id") for t in themes if isinstance(t, dict)}
            missing = REQUIRED_SYSTEM_THEMES - theme_ids
            if missing:
                raise BuildError(
                    f"System extension 'settings' is missing required system themes: {sorted(missing)}"
                )
    else:
        if author_is_obox or id_is_obox or flagged_system:
            raise BuildError(
                f"User extension '{ext.dir_name}' must NOT declare author='obox', '.obox' id, "
                f"or system/locked flags. Only {sorted(SYSTEM_EXTENSION_NAMES)} are system extensions."
            )

    if ext.is_native_runtime:
        resolve_native_targets(ext, target_override)


def collect_declared_entries(ext: ExtensionInfo) -> list[str]:
    entries: list[str] = []
    main_entry = ext.manifest.get("main")
    if isinstance(main_entry, str) and main_entry.strip():
        # For Rust/Python native extensions, main binary (index.dll/.so/.dylib/.pyd) is produced by compile step
        if not ext.is_native_runtime:
            entries.append(main_entry.strip())

    contributes = ext.manifest.get("contributes", {})
    if not isinstance(contributes, dict):
        return entries

    for section, field in (("views", "entry"), ("apps", "entry"), ("statusBar", "widgetEntry")):
        for item in contributes.get(section, []) or []:
            if isinstance(item, dict) and isinstance(item.get(field), str):
                val = item[field].strip()
                if val:
                    entries.append(val)
    return entries


def validate_extension_files(ext: ExtensionInfo) -> list[Path]:
    ts_entries: list[Path] = []
    for rel in collect_declared_entries(ext):
        clean_rel = rel.lstrip("./")
        entry_path = (ext.source_dir / clean_rel).resolve()
        if not entry_path.is_file():
            raise BuildError(f"Declared entry '{rel}' not found for '{ext.dir_name}'")
        if entry_path.suffix in {".ts", ".tsx"}:
            ts_entries.append(entry_path)

    if not ext.is_native_runtime:
        main_entry = str(ext.manifest.get("main") or "extensions.js").strip().lstrip("./")
        lifecycle_path = (ext.source_dir / main_entry).resolve()
        if not lifecycle_path.is_file():
            raise BuildError(
                f"JS/TS extension '{ext.dir_name}' is missing lifecycle entry '{main_entry}' "
                "(must export activate and deactivate)."
            )
        content = lifecycle_path.read_text(encoding="utf-8", errors="ignore")
        if not (re.search(r"\bactivate\b", content) and re.search(r"\bdeactivate\b", content)):
            raise BuildError(
                f"JS/TS extension '{ext.dir_name}' ({main_entry}) must define and export both "
                "'activate' and 'deactivate'."
            )

    i18n_dir = ext.source_dir / "i18n"
    if i18n_dir.is_dir():
        for json_file in sorted(i18n_dir.glob("*.json")):
            try:
                json.loads(json_file.read_text(encoding="utf-8"))
            except json.JSONDecodeError as exc:
                raise BuildError(f"Invalid i18n JSON in {json_file}: {exc}") from exc

    return ts_entries


def compile_ts_entries(ext: ExtensionInfo, ts_entries: list[Path], tag: str = "ext") -> Path | None:
    if not ts_entries:
        return None

    esbuild_bin = resolve_tool("esbuild")
    if not esbuild_bin:
        log_step(tag, f"esbuild not found; skipping standalone TS bundle check for {ext.dir_name}")
        return None

    out_dir = COMPILED_EXT_DIR / ext.packaged_name
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    cmd = [
        esbuild_bin,
        *[str(p) for p in ts_entries],
        "--bundle",
        "--format=esm",
        "--target=es2022",
        "--jsx=automatic",
        "--loader:.tsx=tsx",
        "--loader:.ts=ts",
        "--external:react",
        "--external:react-dom",
        "--external:react/jsx-runtime",
        "--external:lucide-react",
        "--external:@obox/api",
        f"--outdir={out_dir}",
    ]
    run_cmd(cmd, cwd=ROOT_DIR, tag=tag)
    return out_dir


def validate_rust_lifecycle_exports(ext: ExtensionInfo) -> None:
    """Verify Rust extension exports both `activate` and `deactivate` into index.dll/.so/.dylib/.rlib."""
    src_dir = ext.source_dir / "src"
    if not src_dir.is_dir():
        raise BuildError(f"Rust extension '{ext.dir_name}' is missing src/ directory.")

    combined = "\n".join(
        p.read_text(encoding="utf-8", errors="ignore")
        for p in sorted(src_dir.rglob("*.rs"))
    )
    uses_macro = bool(re.search(r"\bobox_export_extension!\s*\(", combined))
    has_raw_activate = bool(
        re.search(r'extern\s+"C"\s+fn\s+(?:activate|obox_ext_activate)\b', combined)
    )
    has_raw_deactivate = bool(
        re.search(r'extern\s+"C"\s+fn\s+(?:deactivate|obox_ext_deactivate)\b', combined)
    )
    if not (uses_macro or (has_raw_activate and has_raw_deactivate)):
        raise BuildError(
            f"Rust extension '{ext.dir_name}' MUST export both 'activate' and 'deactivate' inside "
            "index.dll / index.so / index.dylib / index.rlib "
            "(invoke obox_export_extension!(activate, deactivate) or export #[no_mangle] pub extern \"C\" fn activate/deactivate)."
        )


def validate_python_lifecycle_exports(ext: ExtensionInfo, src_entry: Path) -> None:
    """Verify Python extension defines top-level `activate` and `deactivate` before compiling to index.pyd/.so."""
    try:
        tree = ast.parse(src_entry.read_text(encoding="utf-8"), filename=str(src_entry))
    except SyntaxError as exc:
        raise BuildError(f"Syntax error in Python extension '{ext.dir_name}' ({src_entry}): {exc}") from exc

    exported: set[str] = set()
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            exported.add(node.name)
        elif isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    exported.add(target.id)
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            exported.add(node.target.id)
        elif isinstance(node, ast.ImportFrom):
            for alias in node.names:
                exported.add(alias.asname or alias.name)

    missing = [hook for hook in ("activate", "deactivate") if hook not in exported]
    if missing:
        raise BuildError(
            f"Python extension '{ext.dir_name}' ({src_entry.name}) MUST define both top-level "
            f"'activate(context, obox)' and 'deactivate()' so they are exported in index.pyd / index.so "
            f"(missing: {', '.join(missing)})."
        )


def compile_rust_extension(
    ext: ExtensionInfo,
    rust_target: str | None = None,
    tag: str = "ext:rust",
) -> list[Path]:
    """Compile a Rust extension crate into `index.dll`/`index.so`/`index.dylib` (+ `index.rlib` if built)."""
    cargo_toml = ext.source_dir / "Cargo.toml"
    if not cargo_toml.is_file():
        raise BuildError(f"Rust extension '{ext.dir_name}' is missing Cargo.toml")

    validate_rust_lifecycle_exports(ext)

    cargo_bin = resolve_tool("cargo")
    if not cargo_bin:
        raise BuildError("cargo toolchain not found on PATH; required to build Rust extensions.")

    cmd = [cargo_bin, "build", "--release", "--manifest-path", str(cargo_toml)]
    if rust_target:
        cmd.extend(["--target", rust_target])
    run_cmd(cmd, cwd=ext.source_dir, tag=tag)

    release_dir = (
        ext.source_dir / "target" / rust_target / "release"
        if rust_target
        else ext.source_dir / "target" / "release"
    )
    if not release_dir.is_dir():
        raise BuildError(f"Rust release output directory not found: {release_dir}")

    # Determine expected dynamic library extension for target
    if rust_target and "windows" in rust_target:
        dll_ext = ".dll"
    elif rust_target and "apple-darwin" in rust_target:
        dll_ext = ".dylib"
    elif rust_target and "linux" in rust_target:
        dll_ext = ".so"
    elif os.name == "nt":
        dll_ext = ".dll"
    elif sys.platform == "darwin":
        dll_ext = ".dylib"
    else:
        dll_ext = ".so"

    for stale_name in ("index.dll", "index.so", "index.dylib", "index.rlib"):
        stale_path = ext.source_dir / stale_name
        if stale_path.is_file():
            stale_path.unlink()

    produced: list[Path] = []
    # Find compiled cdylib & optional rlib in release_dir
    cdylib_candidates = [
        p
        for p in sorted(release_dir.iterdir())
        if p.is_file() and p.suffix.lower() == dll_ext and not p.name.startswith("build_script")
    ]
    if not cdylib_candidates:
        raise BuildError(
            f"No compiled {dll_ext} artifact found in {release_dir}. "
            'Ensure Cargo.toml sets `[lib] crate-type = ["cdylib", "rlib"]`.'
        )

    dest_cdylib = ext.source_dir / f"index{dll_ext}"
    shutil.copy2(cdylib_candidates[0], dest_cdylib)
    produced.append(dest_cdylib)

    rlib_candidates = [
        p
        for p in sorted(release_dir.iterdir())
        if p.is_file() and p.suffix.lower() == ".rlib"
    ]
    if rlib_candidates:
        dest_rlib = ext.source_dir / "index.rlib"
        shutil.copy2(rlib_candidates[0], dest_rlib)
        produced.append(dest_rlib)

    return produced


def compile_python_nuitka_extension(ext: ExtensionInfo, tag: str = "ext:python") -> list[Path]:
    """Compile a Python extension (`src/index.py` or `index.py`) via Nuitka into `index.pyd` / `index.so`."""
    candidates = [ext.source_dir / "src" / "index.py", ext.source_dir / "index.py"]
    src_entry = next((p for p in candidates if p.is_file()), None)
    if not src_entry:
        raise BuildError(
            f"Python extension '{ext.dir_name}' must provide 'src/index.py' or 'index.py' for Nuitka compilation."
        )

    validate_python_lifecycle_exports(ext, src_entry)

    py_bin = sys.executable or resolve_tool("python3") or resolve_tool("python")
    if not py_bin:
        raise BuildError("Python interpreter not found; required to run Nuitka.")

    build_tmp = COMPILED_EXT_DIR / f"{ext.packaged_name}-nuitka"
    if build_tmp.exists():
        shutil.rmtree(build_tmp)
    build_tmp.mkdir(parents=True, exist_ok=True)

    cmd = [
        py_bin,
        "-m",
        "nuitka",
        "--module",
        "--remove-output",
        "--no-pyi-file",
        f"--output-dir={build_tmp}",
        str(src_entry),
    ]
    run_cmd(cmd, cwd=ext.source_dir, tag=tag)

    ext_suffix = ".pyd" if os.name == "nt" else ".so"
    built_modules = [
        p
        for p in sorted(build_tmp.iterdir())
        if p.is_file() and p.suffix.lower() in {".pyd", ".so"}
    ]
    if not built_modules:
        raise BuildError(f"Nuitka succeeded but no .pyd/.so output was found in {build_tmp}")

    dest_file = ext.source_dir / f"index{ext_suffix}"
    shutil.copy2(built_modules[0], dest_file)
    return [dest_file]


def copy_extension_tree(source_dir: Path, target_dir: Path) -> int:
    if target_dir.exists():
        shutil.rmtree(target_dir)
    target_dir.mkdir(parents=True, exist_ok=True)

    count = 0
    for root, dirs, files in os.walk(source_dir):
        dirs[:] = [
            d
            for d in dirs
            if not d.startswith(".")
            and d not in IGNORED_DIR_NAMES
            and not d.endswith(".build")
            and not d.endswith(".dist")
        ]
        rel_root = Path(root).relative_to(source_dir)
        dest_root = target_dir / rel_root
        dest_root.mkdir(parents=True, exist_ok=True)
        for fname in files:
            if fname.startswith("."):
                continue
            shutil.copy2(Path(root) / fname, dest_root / fname)
            count += 1
    return count


def pack_oix_archive(
    ext: ExtensionInfo,
    out_dir: Path = OIX_OUTPUT_DIR,
    target_override: str | None = None,
) -> tuple[Path, int]:
    if ext.is_system:
        raise BuildError(
            f"Refused to pack system extension '{ext.dir_name}' as .oix. "
            "System extensions are built and staged via scripts/build_obox.py."
        )

    targets = resolve_native_targets(ext, target_override) if ext.is_native_runtime else []
    primary_target = targets[0] if targets else ""

    out_dir.mkdir(parents=True, exist_ok=True)
    if ext.is_native_runtime and primary_target:
        out_file = out_dir / f"{ext.packaged_name}-{ext.version}-{primary_target}.oix"
    else:
        out_file = out_dir / f"{ext.packaged_name}-{ext.version}.oix"

    file_count = 0
    manifest_override_bytes: bytes | None = None
    if ext.is_native_runtime and target_override and primary_target:
        updated = dict(ext.manifest)
        updated["target"] = primary_target
        updated.pop("targets", None)
        manifest_override_bytes = (json.dumps(updated, indent=2, ensure_ascii=False) + "\n").encode(
            "utf-8"
        )

    with zipfile.ZipFile(out_file, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for root, dirs, files in os.walk(ext.source_dir):
            dirs[:] = [
                d
                for d in dirs
                if not d.startswith(".")
                and d not in IGNORED_DIR_NAMES
                and not d.endswith(".build")
                and not d.endswith(".dist")
            ]
            # Exclude Rust source & Cargo files from packaged native `.oix` to keep archive lean
            if ext.runtime == "rust" and Path(root) == ext.source_dir:
                dirs[:] = [d for d in dirs if d != "src"]
            for fname in sorted(files):
                if fname.startswith("."):
                    continue
                if ext.runtime == "rust" and fname in {"Cargo.toml", "Cargo.lock"}:
                    continue
                if ext.runtime == "python" and fname == "index.py":
                    continue
                if ext.is_native_runtime and Path(root) == ext.source_dir and fname in {"extensions.js", "extension.js"}:
                    continue
                full_path = Path(root) / fname
                arcname = full_path.relative_to(ext.source_dir).as_posix()
                if arcname == "manifest.json" and manifest_override_bytes is not None:
                    zf.writestr(arcname, manifest_override_bytes)
                else:
                    zf.write(full_path, arcname)
                file_count += 1

    return out_file, file_count


def exit_with_error(tag: str, exc: Exception) -> int:
    print(f"[{tag}] ERROR: {exc}", file=sys.stderr, flush=True)
    return 1
