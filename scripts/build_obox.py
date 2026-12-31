#!/usr/bin/env python3
"""
Build script for obox and its System Extensions.

System Extensions bundled with obox (strictly limited to):
  - apps.obox       (应用中心 / Apps Hub)
  - extensions.obox (扩展管理 / Extension Manager)
  - settings.obox   (设置 / Settings + Obsidian Slate & Paper Studio themes)
  - web.obox        (Web 服务 / Built-in Web Portal Service)

All other extensions under ./extensions/ are User Extensions and must be built
individually via `python3 scripts/build_ext.py <name>`.

Usage examples:
  python3 scripts/build_obox.py
  python3 scripts/build_obox.py --target web
  python3 scripts/build_obox.py --target electron
  python3 scripts/build_obox.py --target package --platform win --arch x64
  python3 scripts/build_obox.py --skip-rust --skip-wasm
"""

from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

from build_common import (
    ROOT_DIR,
    STAGED_SYSTEM_DIR,
    SYSTEM_EXTENSION_NAMES,
    BuildError,
    ExtensionInfo,
    compile_ts_entries,
    copy_extension_tree,
    discover_extensions,
    exit_with_error,
    log_step,
    resolve_tool,
    run_cmd,
    validate_extension_files,
    validate_extension_policy,
)

TAG = "build_obox"


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Build obox together with its built-in System Extensions."
    )
    parser.add_argument(
        "--target",
        choices=("auto", "web", "electron", "package"),
        default="auto",
        help="Build target: auto (electron if installed, else web), web, electron, or package.",
    )
    parser.add_argument(
        "--platform",
        choices=("win", "mac", "linux"),
        default=None,
        help="Target OS platform when --target=package.",
    )
    parser.add_argument(
        "--arch",
        choices=("x64", "arm64"),
        default=None,
        help="Target CPU architecture when --target=package.",
    )
    parser.add_argument("--clean", action="store_true", help="Clean previous build outputs first.")
    parser.add_argument("--icons", action="store_true", help="Regenerate PNG/ICO icons from SVG.")
    parser.add_argument("--skip-rust", action="store_true", help="Skip Rust N-API native build.")
    parser.add_argument("--skip-wasm", action="store_true", help="Skip Rust WASM build.")
    parser.add_argument(
        "--require-rust",
        action="store_true",
        help="Fail immediately if cargo is missing instead of skipping Rust builds.",
    )
    parser.add_argument(
        "--skip-typecheck",
        action="store_true",
        help="Skip TypeScript typecheck (tsc --noEmit).",
    )
    parser.add_argument(
        "--patch-electron",
        action="store_true",
        help="Run scripts/patch_electron.py patch-installed before building/packaging.",
    )
    return parser.parse_args(argv)


def clean_outputs() -> None:
    for rel in ("dist", "out", "build/extensions", "build/ext-compiled"):
        target = ROOT_DIR / rel
        if target.exists():
            shutil.rmtree(target)
            log_step(TAG, f"Cleaned {rel}")


def validate_and_build_system_extensions() -> tuple[list[ExtensionInfo], list[ExtensionInfo]]:
    all_exts = discover_extensions()
    for ext in all_exts:
        validate_extension_policy(ext)

    system_exts = [e for e in all_exts if e.is_system]
    user_exts = [e for e in all_exts if not e.is_system]

    found_names = {e.dir_name for e in system_exts}
    missing = SYSTEM_EXTENSION_NAMES - found_names
    if missing:
        raise BuildError(f"Missing required system extension(s): {sorted(missing)}")

    if STAGED_SYSTEM_DIR.exists():
        shutil.rmtree(STAGED_SYSTEM_DIR)
    STAGED_SYSTEM_DIR.mkdir(parents=True, exist_ok=True)

    for ext in system_exts:
        ts_entries = validate_extension_files(ext)
        compile_ts_entries(ext, ts_entries, tag=f"{TAG}:{ext.dir_name}")
        staged_target = STAGED_SYSTEM_DIR / ext.packaged_name
        file_count = copy_extension_tree(ext.source_dir, staged_target)
        log_step(
            TAG,
            f"Built & staged system extension {ext.packaged_name} "
            f"({ext.display_name}, {file_count} files) -> {staged_target.relative_to(ROOT_DIR)}",
        )

    return system_exts, user_exts


def maybe_generate_icons(force: bool) -> None:
    ico_path = ROOT_DIR / "build" / "icon.ico"
    if not force and ico_path.is_file():
        return
    node_bin = resolve_tool("node")
    if not node_bin:
        raise BuildError("Node.js is required to generate icons.")
    run_cmd([node_bin, "scripts/generate-icons-from-svg.mjs"], tag=TAG)
    run_cmd([node_bin, "scripts/generate-win-ico.mjs"], tag=TAG)


def maybe_build_rust_artifacts(skip_rust: bool, skip_wasm: bool, require_rust: bool) -> None:
    if skip_rust and skip_wasm:
        return
    cargo_bin = resolve_tool("cargo")
    node_bin = resolve_tool("node")
    if not cargo_bin:
        if require_rust:
            raise BuildError("cargo not found in PATH or ~/.cargo/bin (--require-rust).")
        log_step(TAG, "cargo not detected; skipping Rust native/WASM rebuild.")
        return
    if not node_bin:
        raise BuildError("Node.js is required to invoke Rust build wrappers.")

    if not skip_rust:
        run_cmd([node_bin, "scripts/build-native-libs.mjs"], tag=TAG)
    if not skip_wasm:
        run_cmd([node_bin, "scripts/build-wasm-lib.mjs"], tag=TAG)


def run_typecheck() -> None:
    tsc_bin = resolve_tool("tsc")
    if not tsc_bin:
        log_step(TAG, "tsc not found; skipping typecheck.")
        return
    run_cmd([tsc_bin, "--noEmit"], tag=TAG)


def resolve_effective_target(requested: str) -> str:
    if requested != "auto":
        return requested
    return "electron" if resolve_tool("electron-vite") else "web"


def compile_obox_app(target: str, platform_name: str | None, arch: str | None) -> Path:
    if target == "web":
        vite_bin = resolve_tool("vite")
        if not vite_bin:
            raise BuildError("vite binary not found in node_modules/.bin.")
        run_cmd([vite_bin, "build"], tag=TAG)
        dist_ext_dir = ROOT_DIR / "dist" / "extensions"
        if dist_ext_dir.exists():
            shutil.rmtree(dist_ext_dir)
        shutil.copytree(STAGED_SYSTEM_DIR, dist_ext_dir)
        return ROOT_DIR / "dist"

    electron_vite = resolve_tool("electron-vite")
    if not electron_vite:
        raise BuildError(
            "electron-vite is not installed. Run with --target web or install Electron devDependencies."
        )
    run_cmd([electron_vite, "build"], tag=TAG)

    if target == "package":
        builder = resolve_tool("electron-builder")
        if not builder:
            raise BuildError("electron-builder is not installed.")
        cmd = [builder]
        if platform_name == "win":
            cmd.extend(["--win", "nsis"])
        elif platform_name == "mac":
            cmd.append("--mac")
        elif platform_name == "linux":
            cmd.append("--linux")
        if arch:
            cmd.append(f"--{arch}")
        run_cmd(cmd, tag=TAG)
        return ROOT_DIR / "release"

    return ROOT_DIR / "out"


def print_summary(
    target: str,
    output_dir: Path,
    system_exts: list[ExtensionInfo],
    user_exts: list[ExtensionInfo],
) -> None:
    log_step(TAG, "================ Build Summary ================")
    log_step(TAG, f"Target            : {target}")
    log_step(TAG, f"Output directory  : {output_dir.relative_to(ROOT_DIR)}")
    log_step(TAG, f"System extensions : {len(system_exts)} (bundled with obox)")
    for ext in system_exts:
        log_step(TAG, f"  + {ext.packaged_name} ({ext.display_name} v{ext.version})")
    log_step(
        TAG,
        f"User extensions   : {len(user_exts)} excluded from obox core "
        "(build individually via `python3 scripts/build_ext.py <name>`)",
    )


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(sys.argv[1:] if argv is None else argv)
        if args.clean:
            clean_outputs()

        system_exts, user_exts = validate_and_build_system_extensions()
        maybe_generate_icons(force=args.icons)
        maybe_build_rust_artifacts(
            skip_rust=args.skip_rust,
            skip_wasm=args.skip_wasm,
            require_rust=args.require_rust,
        )
        if not args.skip_typecheck:
            run_typecheck()

        effective_target = resolve_effective_target(args.target)
        if args.patch_electron or effective_target == "package":
            run_cmd(
                [sys.executable, str(ROOT_DIR / "scripts" / "patch_electron.py"), "patch-installed", "--optional"],
                tag=TAG,
            )
        output_dir = compile_obox_app(effective_target, args.platform, args.arch)
        print_summary(effective_target, output_dir, system_exts, user_exts)
        return 0
    except Exception as exc:  # noqa: BLE001
        return exit_with_error(TAG, exc)


if __name__ == "__main__":
    raise SystemExit(main())
