#!/usr/bin/env python3
"""
Single-extension compiler & packager for obox.

Supports TS/JS, Rust (`index.dll`/`index.so`/`index.dylib` + `index.rlib`), and
Python Nuitka (`index.pyd`/`index.so`) extensions:
  - User Extensions   -> packages into `dist-oix/<name>.<author>-<version>[-<target>].oix`
                         (and optionally installs into `~/obox/extensions/` via `--install`)
  - System Extensions -> stages into `build/extensions/<name>.obox` (apps, extensions, settings)

Usage examples:
  python3 scripts/build_ext.py --list
  python3 scripts/build_ext.py file-search --target win32-x64
  python3 scripts/build_ext.py file-search --target win32-arm64 --rust-target aarch64-pc-windows-msvc
  python3 scripts/build_ext.py my-py-ext --target linux-x64
  python3 scripts/build_ext.py --all-user
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from build_common import (
    OIX_OUTPUT_DIR,
    ROOT_DIR,
    STAGED_SYSTEM_DIR,
    USER_INSTALL_DIR,
    BuildError,
    ExtensionInfo,
    compile_python_nuitka_extension,
    compile_rust_extension,
    compile_ts_entries,
    copy_extension_tree,
    discover_extensions,
    exit_with_error,
    log_step,
    pack_oix_archive,
    validate_extension_files,
    validate_extension_policy,
)

TAG = "build_ext"


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Build and package a single obox extension (TS/JS, Rust, or Python Nuitka)."
    )
    parser.add_argument(
        "name",
        nargs="?",
        help="Extension folder name (e.g. 'file-search') or ID (e.g. 'file-search.community').",
    )
    parser.add_argument(
        "-e",
        "--ext",
        dest="ext_flag",
        help="Alternative flag to specify extension name or ID.",
    )
    parser.add_argument(
        "-l",
        "--list",
        action="store_true",
        help="List all discovered System Extensions and User Extensions.",
    )
    parser.add_argument(
        "--all-user",
        action="store_true",
        help="Build and package all User Extensions into .oix archives.",
    )
    parser.add_argument(
        "--target",
        dest="target",
        default=None,
        help="Target platform/arch for Rust/Python extensions (win32-x64, win32-arm64, linux, linux-x64, linux-arm64, macos, darwin-x64, darwin-arm64).",
    )
    parser.add_argument(
        "--rust-target",
        dest="rust_target",
        default=None,
        help="Optional Cargo target triple (e.g. aarch64-pc-windows-msvc, x86_64-apple-darwin).",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=OIX_OUTPUT_DIR,
        help="Output directory for generated .oix user extension archives (default: dist-oix).",
    )
    parser.add_argument(
        "--install",
        action="store_true",
        help="Install built User Extension directly into ~/obox/extensions/<name>.<author>.",
    )
    parser.add_argument(
        "--no-pack",
        action="store_true",
        help="Validate and compile only without generating a .oix archive.",
    )
    return parser.parse_args(argv)


def print_extension_list(extensions: list[ExtensionInfo]) -> None:
    system_exts = [e for e in extensions if e.is_system]
    user_exts = [e for e in extensions if not e.is_system]

    print(f"System Extensions ({len(system_exts)}) — built together with obox:")
    for ext in system_exts:
        print(
            f"  - {ext.dir_name:<20} [{ext.runtime:<6}] id={ext.ext_id:<26} v{ext.version:<7} {ext.display_name}"
        )

    print(f"\nUser Extensions ({len(user_exts)}) — packaged as .oix:")
    for ext in user_exts:
        print(
            f"  - {ext.dir_name:<20} [{ext.runtime:<6}] id={ext.ext_id:<26} v{ext.version:<7} {ext.display_name}"
        )


def find_extension(extensions: list[ExtensionInfo], query: str) -> ExtensionInfo:
    needle = query.strip().lower()
    for ext in extensions:
        if needle in {ext.dir_name.lower(), ext.ext_id.lower(), ext.packaged_name.lower()}:
            return ext

    available = ", ".join(ext.dir_name for ext in extensions)
    raise BuildError(f"Extension '{query}' not found. Available extensions: {available}")


def build_single_extension(
    ext: ExtensionInfo,
    out_dir: Path,
    install_local: bool,
    no_pack: bool,
    target_override: str | None = None,
    rust_target: str | None = None,
) -> None:
    validate_extension_policy(ext, target_override=target_override)
    ts_entries = validate_extension_files(ext)
    compiled_dir = compile_ts_entries(ext, ts_entries, tag=f"{TAG}:{ext.dir_name}")

    if compiled_dir:
        log_step(
            TAG,
            f"Compiled {len(ts_entries)} TypeScript entry file(s) -> {compiled_dir.relative_to(ROOT_DIR)}",
        )

    if ext.runtime == "rust":
        artifacts = compile_rust_extension(ext, rust_target=rust_target, tag=f"{TAG}:{ext.dir_name}")
        log_step(
            TAG,
            f"Compiled Rust native extension artifacts: {', '.join(a.name for a in artifacts)}",
        )
    elif ext.runtime == "python":
        artifacts = compile_python_nuitka_extension(ext, tag=f"{TAG}:{ext.dir_name}")
        log_step(
            TAG,
            f"Compiled Python Nuitka extension module: {', '.join(a.name for a in artifacts)}",
        )

    if ext.is_system:
        if install_local:
            raise BuildError(
                f"Refused --install for system extension '{ext.dir_name}'. "
                "System extensions live only in <obox>/extensions/."
            )
        staged_target = STAGED_SYSTEM_DIR / ext.packaged_name
        file_count = copy_extension_tree(ext.source_dir, staged_target)
        log_step(
            TAG,
            f"Built & staged SYSTEM extension {ext.packaged_name} "
            f"({ext.display_name}, {file_count} files) -> {staged_target.relative_to(ROOT_DIR)}",
        )
        return

    if not no_pack:
        oix_path, file_count = pack_oix_archive(
            ext,
            out_dir=out_dir,
            target_override=target_override,
        )
        size_kb = oix_path.stat().st_size / 1024.0
        rel_out = oix_path.relative_to(ROOT_DIR) if oix_path.is_relative_to(ROOT_DIR) else oix_path
        log_step(
            TAG,
            f"Built USER extension {ext.packaged_name} [{ext.runtime}] ({ext.display_name}, {file_count} files, "
            f"{size_kb:.1f} KB) -> {rel_out}",
        )
    else:
        log_step(TAG, f"Validated & compiled USER extension {ext.packaged_name} (--no-pack)")

    if install_local:
        install_target = USER_INSTALL_DIR / ext.packaged_name
        copied = copy_extension_tree(ext.source_dir, install_target)
        log_step(TAG, f"Installed {ext.packaged_name} ({copied} files) -> {install_target}")


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(sys.argv[1:] if argv is None else argv)
        extensions = discover_extensions()

        if args.list:
            print_extension_list(extensions)
            return 0

        if args.all_user:
            user_exts = [e for e in extensions if not e.is_system]
            for ext in user_exts:
                build_single_extension(
                    ext,
                    out_dir=args.out_dir,
                    install_local=args.install,
                    no_pack=args.no_pack,
                    target_override=args.target,
                    rust_target=args.rust_target,
                )
            log_step(TAG, f"Successfully built all {len(user_exts)} user extension(s).")
            return 0

        target_name = args.ext_flag or args.name
        if not target_name:
            raise BuildError(
                "Please specify an extension name (e.g. `python3 scripts/build_ext.py file-search`), "
                "or pass `--list` / `--all-user`."
            )

        selected = find_extension(extensions, target_name)
        build_single_extension(
            selected,
            out_dir=args.out_dir,
            install_local=args.install,
            no_pack=args.no_pack,
            target_override=args.target,
            rust_target=args.rust_target,
        )
        return 0
    except Exception as exc:  # noqa: BLE001
        return exit_with_error(TAG, exc)


if __name__ == "__main__":
    raise SystemExit(main())
