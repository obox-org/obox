#!/usr/bin/env python3
"""
obox — Electron Patch & Custom Distribution Manager (`obox-org/obox-electron`)

Supports both:
  1. Plan B custom source-patched Electron consumption (`mirror-env`, `sync-source`):
     Integrates with https://github.com/obox-org/obox-electron (parsing acceleration,
     Skia Graphite/OOP-R rendering acceleration, low-memory GN/C++ patches, and Rust
     `obox-electron-fast` native runtime).
  2. Deterministic post-install Electron binary patching (`patch-installed`, `status`):
     Hardens Electron Fuse flags in the installed binary and prunes unused Chromium
     `locales/*.pak` files to shrink installer size and runtime overhead.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import subprocess
import sys
import urllib.error
import urllib.request

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
OBOX_ELECTRON_REPO = "https://github.com/obox-org/obox-electron.git"
OBOX_ELECTRON_MIRROR = "https://github.com/obox-org/obox-electron/releases/download/"
OBOX_ELECTRON_API_LATEST = "https://api.github.com/repos/obox-org/obox-electron/releases/latest"

KEPT_LOCALES = {"en-us", "zh-cn", "zh-tw", "ja"}

# Electron Fuse v1 sentinel & slot indices
FUSE_SENTINEL = b"dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX"
FUSE_INDEX = {
    "RunAsNode": 0,
    "EnableCookieEncryption": 1,
    "EnableNodeOptionsEnvironmentVariable": 2,
    "EnableNodeCliInspectArguments": 3,
    "EnableEmbeddedAsarIntegrityValidation": 4,
    "OnlyLoadAppFromAsar": 5,
}
DEFAULT_FUSES = {
    "RunAsNode": False,
    "EnableCookieEncryption": True,
    "EnableNodeOptionsEnvironmentVariable": False,
    "EnableNodeCliInspectArguments": False,
}


def find_electron_binaries(dist_dir: pathlib.Path) -> list[pathlib.Path]:
    candidates = [
        dist_dir / "electron.exe",
        dist_dir / "obox.exe",
        dist_dir / "electron",
        dist_dir / "obox",
        dist_dir
        / "Electron.app"
        / "Contents"
        / "Frameworks"
        / "Electron Framework.framework"
        / "Electron Framework",
    ]
    return [p for p in candidates if p.is_file()]


def patch_fuses(binary_path: pathlib.Path, dry_run: bool = False) -> bool:
    data = bytearray(binary_path.read_bytes())
    idx = data.find(FUSE_SENTINEL)
    if idx < 0:
        print(f"[patch_electron] Fuse sentinel not found in {binary_path}; skipped.")
        return False

    wire_version = data[idx + len(FUSE_SENTINEL)]
    fuse_count = data[idx + len(FUSE_SENTINEL) + 1]
    base_offset = idx + len(FUSE_SENTINEL) + 2
    print(f"[patch_electron] Fuse wire v{wire_version} ({fuse_count} slots) in {binary_path.name}")

    changed = False
    for name, enabled in DEFAULT_FUSES.items():
        slot = FUSE_INDEX.get(name)
        if slot is None or slot >= fuse_count:
            continue
        pos = base_offset + slot
        cur = data[pos]
        if cur == ord("r"):
            continue
        desired = ord("1") if enabled else ord("0")
        if cur != desired:
            print(f"[patch_electron]   {name}: {chr(cur)} -> {chr(desired)}")
            data[pos] = desired
            changed = True

    if changed and not dry_run:
        binary_path.write_bytes(data)
    return changed


def prune_locales(dist_dir: pathlib.Path, dry_run: bool = False) -> int:
    locales_dir = dist_dir / "locales"
    if not locales_dir.is_dir():
        return 0
    removed = 0
    for pak in locales_dir.glob("*.pak"):
        if pak.stem.lower() not in KEPT_LOCALES:
            if not dry_run:
                pak.unlink()
            removed += 1
    return removed


def cmd_patch_installed(dist_dir: pathlib.Path, optional: bool, dry_run: bool) -> int:
    if not dist_dir.is_dir():
        msg = f"[patch_electron] Electron dist directory not found: {dist_dir}"
        if optional:
            print(f"{msg} (--optional, skipping)")
            return 0
        print(msg, file=sys.stderr)
        return 1

    removed = prune_locales(dist_dir, dry_run=dry_run)
    print(f"[patch_electron] Pruned {removed} unused locale .pak file(s) in {dist_dir}")

    binaries = find_electron_binaries(dist_dir)
    for bin_path in binaries:
        patch_fuses(bin_path, dry_run=dry_run)

    if not dry_run:
        marker = dist_dir / "obox-electron-patched.json"
        marker.write_text(
            json.dumps(
                {
                    "patchedBy": "scripts/patch_electron.py",
                    "customElectronRepo": "https://github.com/obox-org/obox-electron",
                    "prunedLocales": removed,
                    "keptLocales": sorted(KEPT_LOCALES),
                    "fuses": DEFAULT_FUSES,
                },
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )
    return 0


def query_latest_custom_release() -> dict[str, object] | None:
    req = urllib.request.Request(
        OBOX_ELECTRON_API_LATEST,
        headers={"Accept": "application/vnd.github+json", "User-Agent": "obox-patch-electron"},
    )
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, ValueError):
        return None


def cmd_mirror_env(github_env: bool) -> int:
    release = query_latest_custom_release()
    if not release or not release.get("tag_name"):
        print("[patch_electron] No published release found on obox-org/obox-electron yet; keeping default Electron mirror.")
        return 0
    tag = str(release["tag_name"])
    lines = [
        f"ELECTRON_MIRROR={OBOX_ELECTRON_MIRROR}",
        f"ELECTRON_CUSTOM_DIR={tag}",
    ]
    if github_env and os.environ.get("GITHUB_ENV"):
        with open(os.environ["GITHUB_ENV"], "a", encoding="utf-8") as f:
            for line in lines:
                f.write(line + "\n")
        print(f"[patch_electron] Exported custom obox-electron mirror ({tag}) to GITHUB_ENV")
    else:
        for line in lines:
            print(f"export {line}")
    return 0


def cmd_sync_source(dest: pathlib.Path, verify: bool) -> int:
    if (dest / ".git").is_dir():
        subprocess.run(["git", "-C", str(dest), "pull", "--ff-only"], check=True)
    else:
        dest.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["git", "clone", "--depth", "1", OBOX_ELECTRON_REPO, str(dest)], check=True)
    if verify:
        subprocess.run([sys.executable, str(dest / "scripts" / "verify_repo.py")], check=True)
    return 0


def cmd_status(dist_dir: pathlib.Path) -> int:
    custom_marker = dist_dir / "obox-electron.json"
    patched_marker = dist_dir / "obox-electron-patched.json"
    info = {
        "distDir": str(dist_dir),
        "distExists": dist_dir.is_dir(),
        "customSourceBuild": custom_marker.is_file(),
        "postInstallPatched": patched_marker.is_file(),
        "customRepo": "https://github.com/obox-org/obox-electron",
        "mirrorUrl": OBOX_ELECTRON_MIRROR,
    }
    print(json.dumps(info, indent=2))
    return 0


def main(argv: list[str] | None = None) -> int:
    default_dist = ROOT_DIR / "node_modules" / "electron" / "dist"
    parser = argparse.ArgumentParser(description="obox Electron patch & custom mirror helper")
    sub = parser.add_subparsers(dest="command", required=True)

    p_patch = sub.add_parser("patch-installed", help="Patch installed Electron dist (fuses + locale pruning)")
    p_patch.add_argument("--dist", type=pathlib.Path, default=default_dist)
    p_patch.add_argument("--optional", action="store_true", help="Exit 0 if Electron dist is not installed")
    p_patch.add_argument("--dry-run", action="store_true")

    p_mirror = sub.add_parser("mirror-env", help="Resolve custom obox-electron GitHub Release mirror env vars")
    p_mirror.add_argument("--github-env", action="store_true", help="Append exports to $GITHUB_ENV when available")

    p_sync = sub.add_parser("sync-source", help="Clone/update obox-org/obox-electron source patch repo")
    p_sync.add_argument("--dest", type=pathlib.Path, default=ROOT_DIR / ".cache" / "obox-electron")
    p_sync.add_argument("--verify", action="store_true", help="Run verify_repo.py after syncing")

    p_status = sub.add_parser("status", help="Show current Electron custom/patch status")
    p_status.add_argument("--dist", type=pathlib.Path, default=default_dist)

    args = parser.parse_args(argv)
    if args.command == "patch-installed":
        return cmd_patch_installed(args.dist.resolve(), optional=args.optional, dry_run=args.dry_run)
    if args.command == "mirror-env":
        return cmd_mirror_env(github_env=args.github_env)
    if args.command == "sync-source":
        return cmd_sync_source(args.dest.resolve(), verify=args.verify)
    if args.command == "status":
        return cmd_status(args.dist.resolve())
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
