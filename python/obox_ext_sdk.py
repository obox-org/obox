"""
obox Extension SDK for Python (Nuitka compiled `.pyd` / `.so` extensions).

Provides 100% parity with `@obox/api` (`ExtensionContext`, all enums & primitives,
and all 13 `OboxAPI` namespaces). Both camelCase (TS/JS style) and snake_case
(Pythonic style) attributes/methods are supported.
"""

from __future__ import annotations

import contextlib
import io
import json
import os
import platform as _platform
import shutil
import sqlite3
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from enum import IntEnum
from typing import Any, Callable


# ============================================================================
# Enums (1:1 parity with @obox/api)
# ============================================================================


class StatusBarAlignment(IntEnum):
    Left = 1
    Right = 2


class ColorThemeKind(IntEnum):
    Light = 1
    Dark = 2


class ProgressLocation(IntEnum):
    Window = 10
    Notification = 15


class ExtensionMode(IntEnum):
    Production = 1
    Development = 2
    Test = 3


class ViewColumn(IntEnum):
    Active = -1
    Beside = -2
    One = 1
    Two = 2


class ConfigurationTarget(IntEnum):
    Global = 1


class LogLevel(IntEnum):
    Off = 0
    Trace = 1
    Debug = 2
    Info = 3
    Warning = 4
    Error = 5


# ============================================================================
# Core Primitives: Uri, ThemeIcon, Disposable, EventEmitter, CancellationToken
# ============================================================================


class Uri:
    def __init__(
        self,
        scheme: str = "file",
        authority: str = "",
        path: str = "",
        query: str = "",
        fragment: str = "",
        fs_path: str | None = None,
    ):
        self.scheme = scheme
        self.authority = authority
        self.path = path
        self.query = query
        self.fragment = fragment
        self.fs_path = self.fsPath = fs_path if fs_path is not None else path

    @classmethod
    def file(cls, file_path: str) -> "Uri":
        normalized = str(file_path).replace("\\", "/")
        uri_path = normalized if normalized.startswith("/") else f"/{normalized}"
        return cls(scheme="file", authority="", path=uri_path, fs_path=str(file_path))

    @classmethod
    def parse(cls, value: str) -> "Uri":
        raw = str(value)
        if raw.startswith("file://"):
            return cls.file(raw[7:])
        if "://" not in raw:
            return cls.file(raw)
        parsed = urllib.parse.urlsplit(raw)
        return cls(
            scheme=parsed.scheme,
            authority=parsed.netloc,
            path=parsed.path,
            query=parsed.query,
            fragment=parsed.fragment,
            fs_path=parsed.path,
        )

    @classmethod
    def join_path(cls, base: "Uri", *segments: str) -> "Uri":
        if base.scheme == "file":
            joined = os.path.normpath(os.path.join(base.fs_path, *segments))
            return cls.file(joined)
        parts = [base.path.rstrip("/")] + [s.lstrip("/") for s in segments if s]
        next_path = "/".join(parts)
        return cls(
            scheme=base.scheme,
            authority=base.authority,
            path=next_path,
            query=base.query,
            fragment=base.fragment,
            fs_path=next_path,
        )

    joinPath = join_path

    def with_(
        self,
        scheme: str | None = None,
        authority: str | None = None,
        path: str | None = None,
        query: str | None = None,
        fragment: str | None = None,
    ) -> "Uri":
        next_path = path if path is not None else self.path
        return Uri(
            scheme=scheme if scheme is not None else self.scheme,
            authority=authority if authority is not None else self.authority,
            path=next_path,
            query=query if query is not None else self.query,
            fragment=fragment if fragment is not None else self.fragment,
            fs_path=next_path,
        )

    def to_string(self, skip_encoding: bool = False) -> str:
        _ = skip_encoding
        prefix = f"{self.scheme}://{self.authority}" if self.scheme else ""
        out = f"{prefix}{self.path}"
        if self.query:
            out += f"?{self.query}"
        if self.fragment:
            out += f"#{self.fragment}"
        return out

    toString = to_string

    def __str__(self) -> str:
        return self.to_string()

    def __repr__(self) -> str:
        return f"Uri({self.to_string()!r})"


class ThemeIcon:
    def __init__(self, icon_id: str, color: str | None = None):
        self.id = str(icon_id)
        self.color = color


class Disposable:
    def __init__(
        self,
        on_dispose: Callable[[], None] | None = None,
        kind: str = "custom",
        item_id: str = "",
    ):
        self._on_dispose = on_dispose
        self._disposed = False
        self.kind = kind
        self.id = item_id

    @classmethod
    def from_list(cls, *items: "Disposable") -> "Disposable":
        captured = list(items)

        def _cleanup() -> None:
            for item in captured:
                try:
                    item.dispose()
                except Exception:
                    pass

        return cls(_cleanup, kind="composite")

    from_ = from_list

    def dispose(self) -> None:
        if not self._disposed:
            self._disposed = True
            if self._on_dispose is not None:
                self._on_dispose()


class EventEmitter:
    def __init__(self) -> None:
        self._listeners: list[Callable[[Any], Any]] = []
        self._disposed = False

    def event(self, listener: Callable[[Any], Any]) -> Disposable:
        if self._disposed:
            return Disposable()
        self._listeners.append(listener)

        def _unsub() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return Disposable(_unsub, kind="eventListener")

    subscribe = event

    def fire(self, data: Any = None) -> None:
        if self._disposed:
            return
        for cb in list(self._listeners):
            try:
                cb(data)
            except Exception:
                pass

    def dispose(self) -> None:
        self._disposed = True
        self._listeners.clear()


class CancellationToken:
    def __init__(self) -> None:
        self._cancelled = False
        self._emitter = EventEmitter()

    @property
    def is_cancellation_requested(self) -> bool:
        return self._cancelled

    isCancellationRequested = is_cancellation_requested

    def on_cancellation_requested(self, listener: Callable[[Any], Any]) -> Disposable:
        if self._cancelled:
            try:
                listener(None)
            except Exception:
                pass
            return Disposable()
        return self._emitter.event(listener)

    onCancellationRequested = on_cancellation_requested

    def _cancel(self) -> None:
        if not self._cancelled:
            self._cancelled = True
            self._emitter.fire(None)

    def _dispose(self) -> None:
        self._emitter.dispose()


class CancellationTokenSource:
    def __init__(self) -> None:
        self.token = CancellationToken()

    def cancel(self) -> None:
        self.token._cancel()

    def dispose(self) -> None:
        self.token._dispose()


# ============================================================================
# Host Bridge & Helpers
# ============================================================================


def _coerce_path(target: str | Uri) -> str:
    if isinstance(target, Uri):
        return target.fs_path
    return str(target)


def _sanitize_db_name(db_name: str | None) -> str:
    raw = (db_name or "data.db").strip()
    cleaned = "".join(ch if (ch.isalnum() or ch in "._-") else "_" for ch in raw).lstrip(".")
    if not cleaned:
        return "data.db"
    if cleaned.endswith(".db") or cleaned.endswith(".sqlite"):
        return cleaned
    return f"{cleaned}.db"


class _HostBridge:
    """Collects host RPC calls during activate/invoke/deactivate and syncs snapshot state."""

    def __init__(self, snapshot: dict[str, Any]):
        self.snapshot: dict[str, Any] = dict(snapshot or {})
        self.global_state_data: dict[str, Any] = dict(self.snapshot.get("globalState") or {})
        self.secrets_data: dict[str, str] = dict(self.snapshot.get("secrets") or {})
        self.settings_data: dict[str, Any] = dict(self.snapshot.get("settings") or {})
        self.default_settings_data: dict[str, Any] = dict(self.snapshot.get("defaultSettings") or {})
        self.registered_commands: list[str] = []
        self.command_handlers: dict[str, Callable[..., Any]] = {}
        self.host_calls: list[dict[str, str]] = []
        self._seq = 1
        self.db_connections: dict[str, sqlite3.Connection] = {}
        self.debug_logs: list[dict[str, Any]] = []
        self.debug_sessions: list[dict[str, Any]] = []
        self.local_tasks: dict[str, dict[str, Any]] = {}
        self.open_windows: list[dict[str, Any]] = list(self.snapshot.get("openWindows") or [])
        self.search_providers: list[dict[str, Any]] = list(self.snapshot.get("searchProviders") or [])
        self.keybindings: list[dict[str, Any]] = list(self.snapshot.get("keybindings") or [])
        self.tray_menu_items: list[dict[str, Any]] = list(self.snapshot.get("trayMenuItems") or [])
        self.clipboard_text: str = ""

    def next_id(self, prefix: str) -> str:
        val = self._seq
        self._seq += 1
        return f"{prefix}-{val}"

    def reset_turn(self, fresh_snapshot: dict[str, Any] | None = None) -> None:
        if fresh_snapshot:
            self.snapshot = dict(fresh_snapshot)
            self.global_state_data = dict(fresh_snapshot.get("globalState") or {})
            self.secrets_data = dict(fresh_snapshot.get("secrets") or {})
            self.settings_data = dict(fresh_snapshot.get("settings") or {})
            self.default_settings_data = dict(fresh_snapshot.get("defaultSettings") or {})
            if "openWindows" in fresh_snapshot:
                self.open_windows = list(fresh_snapshot.get("openWindows") or [])
            if "searchProviders" in fresh_snapshot:
                self.search_providers = list(fresh_snapshot.get("searchProviders") or [])
            if "keybindings" in fresh_snapshot:
                self.keybindings = list(fresh_snapshot.get("keybindings") or [])
            if "trayMenuItems" in fresh_snapshot:
                self.tray_menu_items = list(fresh_snapshot.get("trayMenuItems") or [])
        self.host_calls = []

    def record_call(self, method: str, params: dict[str, Any]) -> None:
        self.host_calls.append(
            {"method": method, "paramsJson": json.dumps(params, ensure_ascii=False, default=str)}
        )

    def close_all_dbs(self) -> None:
        for conn in list(self.db_connections.values()):
            try:
                conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
                conn.execute("PRAGMA shrink_memory;")
                conn.close()
            except Exception:
                pass
        self.db_connections.clear()


# ============================================================================
# ExtensionContext & Sub-Objects
# ============================================================================


class ExtensionInfo:
    def __init__(self, data: dict[str, Any]):
        ext_id = str(data.get("id") or data.get("extensionId") or "")
        ext_name = str(data.get("extensionName") or ext_id)
        ext_path = str(data.get("extensionPath") or "")
        self.id = ext_id
        self.extension_name = self.extensionName = ext_name
        self.author = str(data.get("author") or "")
        self.is_system = self.isSystem = bool(data.get("isSystem", False))
        self.extension_path = self.extensionPath = ext_path
        self.extension_uri = self.extensionUri = Uri.file(ext_path)
        self.is_active = self.isActive = bool(data.get("isActive", True))
        self.package_json = self.packageJSON = dict(data.get("packageJSON") or data.get("packageJson") or {})
        self.exports = data.get("exports")


class GlobalMemento:
    def __init__(self, extension_id: str, bridge: _HostBridge):
        self._extension_id = extension_id
        self._bridge = bridge
        self._sync_keys: list[str] = []

    def keys(self) -> list[str]:
        return list(self._bridge.global_state_data.keys())

    def get(self, key: str, default: Any = None) -> Any:
        return self._bridge.global_state_data.get(key, default)

    def update(self, key: str, value: Any) -> None:
        if value is None:
            self._bridge.global_state_data.pop(key, None)
        else:
            self._bridge.global_state_data[key] = value
        self._bridge.record_call(
            "context.globalState.update",
            {"extensionId": self._extension_id, "key": key, "value": value},
        )

    def set_keys_for_sync(self, keys: list[str]) -> None:
        self._sync_keys = list(keys)
        self._bridge.record_call(
            "context.globalState.setKeysForSync",
            {"extensionId": self._extension_id, "keys": self._sync_keys},
        )

    setKeysForSync = set_keys_for_sync


class SecretStorage:
    def __init__(self, extension_id: str, bridge: _HostBridge):
        self._extension_id = extension_id
        self._bridge = bridge
        self._on_did_change_emitter = EventEmitter()
        self.on_did_change = self.onDidChange = self._on_did_change_emitter.event

    def get(self, key: str) -> str | None:
        return self._bridge.secrets_data.get(key)

    def store(self, key: str, value: str) -> None:
        self._bridge.secrets_data[key] = str(value)
        self._bridge.record_call(
            "context.secrets.store",
            {"extensionId": self._extension_id, "key": key, "value": str(value)},
        )
        self._on_did_change_emitter.fire({"key": key})

    def delete(self, key: str) -> None:
        self._bridge.secrets_data.pop(key, None)
        self._bridge.record_call(
            "context.secrets.delete",
            {"extensionId": self._extension_id, "key": key},
        )
        self._on_did_change_emitter.fire({"key": key})


class ExtensionLogger:
    def __init__(self, extension_id: str, bridge: _HostBridge):
        self._extension_id = extension_id
        self._bridge = bridge
        self.log_level = self.logLevel = LogLevel.Info

    def _emit(self, level: str, message: Any, *args: Any) -> None:
        text = str(message)
        if args:
            text = f"{text} " + " ".join(str(a) for a in args)
        self._bridge.record_call(
            "context.logger.log",
            {"extensionId": self._extension_id, "level": level, "message": text},
        )

    def trace(self, message: Any, *args: Any) -> None:
        self._emit("trace", message, *args)

    def debug(self, message: Any, *args: Any) -> None:
        self._emit("debug", message, *args)

    def info(self, message: Any, *args: Any) -> None:
        self._emit("info", message, *args)

    def warn(self, message: Any, *args: Any) -> None:
        self._emit("warn", message, *args)

    def error(self, message: Any, *args: Any) -> None:
        self._emit("error", message, *args)


class OboxL10n:
    def __init__(self, locale: str, bundle: dict[str, str]):
        self.locale = locale
        self.bundle = dict(bundle)

    def t(self, message: str | dict[str, Any], *args: Any, **kwargs: Any) -> str:
        if isinstance(message, dict):
            msg_key = str(message.get("message") or "")
            named = dict(message.get("args") or {})
            template = self.bundle.get(msg_key, msg_key)
            for k, v in named.items():
                template = template.replace(f"{{{k}}}", str(v))
            return template
        template = self.bundle.get(message, message)
        for idx, arg in enumerate(args):
            template = template.replace(f"{{{idx}}}", str(arg))
        for k, v in kwargs.items():
            template = template.replace(f"{{{k}}}", str(v))
        return template


class ExtensionContext:
    """VS Code / obox TypeScript-aligned ExtensionContext for Python extensions."""

    def __init__(self, snapshot: dict[str, Any], bridge: _HostBridge):
        ext_id = str(snapshot.get("extensionId") or "")
        ext_name = str(snapshot.get("extensionName") or ext_id)
        author = str(snapshot.get("author") or "")
        is_system = bool(snapshot.get("isSystem", False))
        ext_path = str(snapshot.get("extensionPath") or "")
        storage_path = str(snapshot.get("globalStoragePath") or "")
        log_path = str(snapshot.get("logPath") or "")
        locale = str(snapshot.get("locale") or "en-US")
        l10n_bundle = dict(snapshot.get("l10nBundle") or {})
        raw_mode = int(snapshot.get("extensionMode") or 1)
        ext_mode = ExtensionMode(raw_mode) if raw_mode in (1, 2, 3) else ExtensionMode.Production

        self.extension_id = self.extensionId = ext_id
        self.extension_name = self.extensionName = ext_name
        self.author = author
        self.is_system = self.isSystem = is_system
        self.extension_path = self.extensionPath = ext_path
        self.extension_uri = self.extensionUri = Uri.file(ext_path)
        self.extension_mode = self.extensionMode = ext_mode
        self.extension = ExtensionInfo(
            {
                "id": ext_id,
                "extensionName": ext_name,
                "author": author,
                "isSystem": is_system,
                "extensionPath": ext_path,
                "isActive": True,
                "packageJSON": snapshot.get("packageJson") or {},
            }
        )
        self.global_storage_path = self.globalStoragePath = storage_path
        self.global_storage_uri = self.globalStorageUri = Uri.file(storage_path)
        self.log_path = self.logPath = log_path
        self.log_uri = self.logUri = Uri.file(log_path)
        self.subscriptions: list[Disposable] = []
        self.global_state = self.globalState = GlobalMemento(ext_id, bridge)
        self.secrets = SecretStorage(ext_id, bridge)
        self.l10n = OboxL10n(locale, l10n_bundle)
        self.logger = ExtensionLogger(ext_id, bridge)

    def as_absolute_path(self, relative_path: str) -> str:
        return os.path.normpath(os.path.join(self.extension_path, relative_path))

    asAbsolutePath = as_absolute_path


# ============================================================================
# 1. Commands Namespace (`obox.commands`)
# ============================================================================


class CommandsAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge

    def register_command(self, command: str, callback: Callable[..., Any]) -> Disposable:
        self._bridge.command_handlers[command] = callback
        if command not in self._bridge.registered_commands:
            self._bridge.registered_commands.append(command)

        def _cleanup() -> None:
            self._bridge.command_handlers.pop(command, None)
            if command in self._bridge.registered_commands:
                self._bridge.registered_commands.remove(command)
            self._bridge.record_call("commands.unregisterCommand", {"command": command})

        return Disposable(_cleanup, kind="command", item_id=command)

    def execute_command(self, command: str, *args: Any) -> Any:
        if command in self._bridge.command_handlers:
            return self._bridge.command_handlers[command](*args)
        self._bridge.record_call(
            "commands.executeCommand",
            {"command": command, "args": list(args)},
        )
        return None

    def get_commands(self, filter_internal: bool = False) -> list[str]:
        seen: list[str] = []
        for cmd in list(self._bridge.snapshot.get("commands") or []) + list(
            self._bridge.registered_commands
        ):
            if cmd not in seen:
                if filter_internal and str(cmd).startswith("_"):
                    continue
                seen.append(str(cmd))
        return seen

    registerCommand = register_command
    executeCommand = execute_command
    getCommands = get_commands


# ============================================================================
# 2. Window Namespace (`obox.window`)
# ============================================================================


class StatusBarItem:
    def __init__(
        self,
        bridge: _HostBridge,
        item_id: str,
        alignment: StatusBarAlignment = StatusBarAlignment.Left,
        priority: int = 0,
    ):
        self._bridge = bridge
        self.id = item_id
        self.alignment = alignment
        self.priority = priority
        self.text = ""
        self.tooltip: str | None = None
        self.icon: str | None = None
        self.command: str | None = None
        self.command_args: list[Any] | None = None
        self._visible = False

    @property
    def commandArgs(self) -> list[Any] | None:
        return self.command_args

    @commandArgs.setter
    def commandArgs(self, val: list[Any] | None) -> None:
        self.command_args = val

    def show(self) -> None:
        self._visible = True
        self._bridge.record_call(
            "window.upsertStatusBarItem",
            {
                "id": self.id,
                "alignment": "right" if self.alignment == StatusBarAlignment.Right else "left",
                "priority": self.priority,
                "text": self.text,
                "tooltip": self.tooltip,
                "icon": self.icon,
                "command": self.command,
                "commandArgs": self.command_args,
                "visible": True,
            },
        )

    def hide(self) -> None:
        self._visible = False
        self._bridge.record_call("window.hideStatusBarItem", {"id": self.id})

    def dispose(self) -> None:
        self._visible = False
        self._bridge.record_call("window.disposeStatusBarItem", {"id": self.id})


class OutputChannel:
    def __init__(self, bridge: _HostBridge, name: str):
        self._bridge = bridge
        self.name = str(name)
        self.lines: list[str] = []

    def append(self, value: str) -> None:
        text = str(value)
        if self.lines:
            self.lines[-1] += text
        else:
            self.lines.append(text)
        self._bridge.record_call("window.outputChannel.append", {"name": self.name, "value": text})

    def append_line(self, value: str) -> None:
        text = str(value)
        self.lines.append(text)
        self._bridge.record_call(
            "window.outputChannel.appendLine", {"name": self.name, "value": text}
        )

    def clear(self) -> None:
        self.lines.clear()
        self._bridge.record_call("window.outputChannel.clear", {"name": self.name})

    def show(self, preserve_focus: bool = False) -> None:
        self._bridge.record_call(
            "window.outputChannel.show",
            {"name": self.name, "preserveFocus": bool(preserve_focus)},
        )

    def hide(self) -> None:
        self._bridge.record_call("window.outputChannel.hide", {"name": self.name})

    def dispose(self) -> None:
        self.lines.clear()
        self._bridge.record_call("window.outputChannel.dispose", {"name": self.name})

    appendLine = append_line


class WebviewPanel:
    def __init__(self, bridge: _HostBridge, panel_id: str, view_type: str, title: str):
        self._bridge = bridge
        self.id = panel_id
        self.view_type = self.viewType = view_type
        self._title = title
        self._html = ""
        self._dispose_emitter = EventEmitter()
        self.on_did_dispose = self.onDidDispose = self._dispose_emitter.event

    @property
    def title(self) -> str:
        return self._title

    @title.setter
    def title(self, value: str) -> None:
        self._title = str(value)
        self._bridge.record_call("window.updateWindow", {"id": self.id, "title": self._title})

    @property
    def html(self) -> str:
        return self._html

    @html.setter
    def html(self, value: str) -> None:
        self._html = str(value)
        self._bridge.record_call("window.webview.setHtml", {"id": self.id, "html": self._html})

    def post_message(self, message: Any) -> bool:
        self._bridge.record_call("window.postMessage", {"id": self.id, "message": message})
        return True

    def reveal(self) -> None:
        self._bridge.record_call("window.focusWindow", {"id": self.id})

    def dispose(self) -> None:
        self._bridge.record_call("window.closeWindow", {"windowId": self.id})
        self._dispose_emitter.fire(None)

    postMessage = post_message


class OboxWindowHandle:
    def __init__(self, bridge: _HostBridge, window_id: str, title: str, target: str = "floating"):
        self._bridge = bridge
        self.id = window_id
        self.title = title
        self.target = target
        self._close_emitter = EventEmitter()
        self.on_did_close = self.onDidClose = self._close_emitter.event

    def close(self) -> None:
        self._bridge.record_call("window.closeWindow", {"windowId": self.id})
        self._close_emitter.fire(None)

    def focus(self) -> None:
        self._bridge.record_call("window.focusWindow", {"id": self.id})

    def minimize(self) -> None:
        self._bridge.record_call("window.updateWindow", {"id": self.id, "action": "minimize"})

    def maximize(self) -> None:
        self._bridge.record_call("window.updateWindow", {"id": self.id, "action": "maximize"})

    def set_title(self, title: str) -> None:
        self.title = str(title)
        self._bridge.record_call("window.updateWindow", {"id": self.id, "title": self.title})

    def set_always_on_top(self, flag: bool) -> None:
        self._bridge.record_call(
            "window.updateWindow", {"id": self.id, "alwaysOnTop": bool(flag)}
        )

    def post_message(self, message: Any) -> bool:
        self._bridge.record_call("window.postMessage", {"id": self.id, "message": message})
        return True

    setTitle = set_title
    setAlwaysOnTop = set_always_on_top
    postMessage = post_message


class _ProgressReporter:
    def __init__(self, bridge: _HostBridge, progress_id: str, title: str):
        self._bridge = bridge
        self._id = progress_id
        self._title = title

    def report(self, value: dict[str, Any]) -> None:
        self._bridge.record_call(
            "window.progress.report",
            {
                "id": self._id,
                "title": self._title,
                "message": value.get("message"),
                "increment": value.get("increment"),
            },
        )


class WindowAPI:
    def __init__(self, snapshot: dict[str, Any], bridge: _HostBridge):
        self._bridge = bridge
        active_theme = dict(snapshot.get("activeTheme") or {})
        kind = (
            ColorThemeKind.Light
            if str(active_theme.get("mode") or "").lower() == "light"
            else ColorThemeKind.Dark
        )
        self.active_color_theme = self.activeColorTheme = {
            "id": str(active_theme.get("id") or "dark"),
            "kind": kind,
            "tokens": active_theme.get("tokens") or {},
        }
        win_state = dict(snapshot.get("windowState") or {})
        self.state = {
            "focused": bool(win_state.get("focused", True)),
            "maximized": bool(win_state.get("maximized", False)),
            "pinned": bool(win_state.get("pinned", False)),
        }
        self._open_window_emitter = EventEmitter()
        self._close_window_emitter = EventEmitter()
        self._theme_emitter = EventEmitter()
        self._state_emitter = EventEmitter()
        self.on_did_open_window = self.onDidOpenWindow = self._open_window_emitter.event
        self.on_did_close_window = self.onDidCloseWindow = self._close_window_emitter.event
        self.on_did_change_active_color_theme = self.onDidChangeActiveColorTheme = (
            self._theme_emitter.event
        )
        self.on_did_change_window_state = self.onDidChangeWindowState = self._state_emitter.event

    def show_information_message(self, message: str, *items: str) -> str | None:
        self._bridge.record_call(
            "window.showInformationMessage",
            {"message": str(message), "items": [str(i) for i in items]},
        )
        return None

    def show_warning_message(self, message: str, *items: str) -> str | None:
        self._bridge.record_call(
            "window.showWarningMessage",
            {"message": str(message), "items": [str(i) for i in items]},
        )
        return None

    def show_error_message(self, message: str, *items: str) -> str | None:
        self._bridge.record_call(
            "window.showErrorMessage",
            {"message": str(message), "items": [str(i) for i in items]},
        )
        return None

    def set_status_bar_message(
        self, text_or_id: str, text_or_timeout: Any = None, tooltip: str | None = None
    ) -> Disposable:
        # Support both TS signature setStatusBarMessage(text, hideAfterTimeout?)
        # and legacy Python signature set_status_bar_message(item_id, text, tooltip?)
        if isinstance(text_or_timeout, str):
            item_id = str(text_or_id)
            self._bridge.record_call(
                "window.upsertStatusBarItem",
                {"id": item_id, "text": text_or_timeout, "tooltip": tooltip},
            )
            return Disposable(
                lambda: self._bridge.record_call("window.disposeStatusBarItem", {"id": item_id}),
                kind="statusBarMessage",
                item_id=item_id,
            )
        item_id = self._bridge.next_id("sb-msg")
        self._bridge.record_call(
            "window.setStatusBarMessage",
            {
                "id": item_id,
                "text": str(text_or_id),
                "hideAfterTimeout": text_or_timeout if isinstance(text_or_timeout, (int, float)) else None,
            },
        )
        return Disposable(
            lambda: self._bridge.record_call("window.disposeStatusBarItem", {"id": item_id}),
            kind="statusBarMessage",
            item_id=item_id,
        )

    def show_quick_pick(
        self, items: list[Any], options: dict[str, Any] | None = None
    ) -> Any:
        self._bridge.record_call(
            "window.showQuickPick", {"items": list(items), "options": options or {}}
        )
        return None

    def show_input_box(self, options: dict[str, Any] | None = None) -> str | None:
        self._bridge.record_call("window.showInputBox", {"options": options or {}})
        return None

    def with_progress(
        self,
        options: dict[str, Any],
        task: Callable[[_ProgressReporter, CancellationToken], Any],
    ) -> Any:
        progress_id = self._bridge.next_id("progress")
        title = str((options or {}).get("title") or "")
        self._bridge.record_call(
            "window.progress.start",
            {
                "id": progress_id,
                "title": title,
                "location": int((options or {}).get("location") or ProgressLocation.Notification),
                "cancellable": bool((options or {}).get("cancellable", False)),
            },
        )
        reporter = _ProgressReporter(self._bridge, progress_id, title)
        cts = CancellationTokenSource()
        try:
            return task(reporter, cts.token)
        finally:
            self._bridge.record_call("window.progress.end", {"id": progress_id})
            cts.dispose()

    def show_open_dialog(self, options: dict[str, Any] | None = None) -> list[str] | None:
        self._bridge.record_call("window.showOpenDialog", {"options": options or {}})
        return None

    def show_save_dialog(self, options: dict[str, Any] | None = None) -> str | None:
        self._bridge.record_call("window.showSaveDialog", {"options": options or {}})
        return None

    def create_status_bar_item(
        self,
        alignment: StatusBarAlignment = StatusBarAlignment.Left,
        priority: int = 0,
    ) -> StatusBarItem:
        return StatusBarItem(self._bridge, self._bridge.next_id("sb-item"), alignment, priority)

    def create_output_channel(self, name: str) -> OutputChannel:
        self._bridge.record_call("window.createOutputChannel", {"name": str(name)})
        return OutputChannel(self._bridge, str(name))

    def create_webview_panel(
        self, view_type: str, title: str, options: dict[str, Any] | None = None
    ) -> WebviewPanel:
        panel_id = self._bridge.next_id("webview")
        self._bridge.record_call(
            "window.createWebviewPanel",
            {"id": panel_id, "viewType": str(view_type), "title": str(title), "options": options or {}},
        )
        return WebviewPanel(self._bridge, panel_id, str(view_type), str(title))

    def open_window(self, options: dict[str, Any]) -> OboxWindowHandle:
        opts = dict(options or {})
        win_id = str(opts.get("id") or self._bridge.next_id("obox-win"))
        opts["id"] = win_id
        title = str(opts.get("title") or "obox")
        target = str(opts.get("target") or "floating")
        self._bridge.record_call("window.openWindow", opts)
        handle = OboxWindowHandle(self._bridge, win_id, title, target)
        self._bridge.open_windows.append({"id": win_id, "title": title, "target": target})
        self._open_window_emitter.fire(handle)
        return handle

    create_window = open_window

    def get_open_windows(self) -> list[OboxWindowHandle]:
        return [
            OboxWindowHandle(
                self._bridge,
                str(w.get("id") or ""),
                str(w.get("title") or ""),
                str(w.get("target") or "floating"),
            )
            for w in self._bridge.open_windows
        ]

    def close_window(self, window_id: str) -> None:
        self._bridge.open_windows = [
            w for w in self._bridge.open_windows if str(w.get("id")) != str(window_id)
        ]
        self._bridge.record_call("window.closeWindow", {"windowId": str(window_id)})
        self._close_window_emitter.fire(str(window_id))

    def show_notification(self, options: dict[str, Any]) -> dict[str, Any]:
        payload = dict(options or {})
        if "custom_html" in payload and "customHtml" not in payload:
            payload["customHtml"] = payload.pop("custom_html")
        if "duration_ms" in payload and "durationMs" not in payload:
            payload["durationMs"] = payload.pop("duration_ms")
        res = _call_internal_host_bridge("POST", "/notification/show", payload)
        if res is not None:
            return res
        notif_id = str(payload.get("id") or self._bridge.next_id("notif"))
        payload["id"] = notif_id
        self._bridge.record_call("window.showNotification", payload)
        return {"ok": True, "id": notif_id}

    def close_notification(self, notification_id: str) -> bool:
        res = _call_internal_host_bridge("POST", "/notification/close", {"id": str(notification_id)})
        if res is not None:
            return bool(res.get("ok", True))
        self._bridge.record_call("window.closeNotification", {"id": str(notification_id)})
        return True

    showInformationMessage = show_information_message
    showWarningMessage = show_warning_message
    showErrorMessage = show_error_message
    showNotification = show_notification
    closeNotification = close_notification
    setStatusBarMessage = set_status_bar_message
    showQuickPick = show_quick_pick
    showInputBox = show_input_box
    withProgress = with_progress
    showOpenDialog = show_open_dialog
    showSaveDialog = show_save_dialog
    createStatusBarItem = create_status_bar_item
    createOutputChannel = create_output_channel
    createWebviewPanel = create_webview_panel
    openWindow = open_window
    createWindow = create_window
    getOpenWindows = get_open_windows
    closeWindow = close_window


# ============================================================================
# 3. Workspace Namespace (`obox.workspace`)
# ============================================================================


class ConfigurationChangeEvent:
    def __init__(self, changed_keys: list[str] | None = None):
        self._changed_keys = list(changed_keys or [])

    def affects_configuration(self, section: str) -> bool:
        if not self._changed_keys:
            return True
        return any(k == section or k.startswith(f"{section}.") for k in self._changed_keys)

    affectsConfiguration = affects_configuration


class WorkspaceConfiguration:
    def __init__(
        self,
        bridge: _HostBridge,
        section: str | None = None,
        on_change_emitter: EventEmitter | None = None,
    ):
        self._bridge = bridge
        self._section = section.strip() if section else None
        self._on_change_emitter = on_change_emitter

    def _full_key(self, key: str) -> str:
        return f"{self._section}.{key}" if self._section else key

    def get(self, section: str, default: Any = None) -> Any:
        full = self._full_key(section)
        return self._bridge.settings_data.get(full, default)

    def has(self, section: str) -> bool:
        full = self._full_key(section)
        return full in self._bridge.settings_data

    def inspect(self, section: str) -> dict[str, Any]:
        full = self._full_key(section)
        return {
            "key": full,
            "defaultValue": self._bridge.default_settings_data.get(full),
            "globalValue": self._bridge.settings_data.get(full),
        }

    def update(self, section: str, value: Any) -> None:
        full = self._full_key(section)
        self._bridge.settings_data[full] = value
        self._bridge.record_call("workspace.updateConfiguration", {"key": full, "value": value})
        if self._on_change_emitter is not None:
            self._on_change_emitter.fire(ConfigurationChangeEvent([full]))


def _canonicalize_with_tail(raw_path: str, base_dir: str = "") -> str:
    cleaned = str(raw_path or "").strip()
    if not cleaned:
        raise ValueError("Target filesystem path cannot be empty")
    if "\x00" in cleaned:
        raise ValueError("Target filesystem path contains illegal null byte")
    if base_dir and not os.path.isabs(cleaned):
        absolute = os.path.abspath(os.path.join(base_dir, cleaned))
    else:
        absolute = os.path.abspath(cleaned)
    trailing: list[str] = []
    cursor = absolute
    while True:
        if os.path.exists(cursor):
            real = os.path.realpath(cursor)
            return os.path.join(real, *reversed(trailing)) if trailing else real
        parent = os.path.dirname(cursor)
        if parent == cursor:
            return absolute
        trailing.append(os.path.basename(cursor))
        cursor = parent


def _is_within_root(candidate: str, root: str, allow_equal_root: bool = True) -> bool:
    c_norm = os.path.normcase(os.path.abspath(candidate))
    r_norm = os.path.normcase(os.path.abspath(root))
    if c_norm == r_norm:
        return allow_equal_root
    prefix = r_norm if r_norm.endswith(os.sep) else f"{r_norm}{os.sep}"
    return c_norm.startswith(prefix)


class WorkspaceFileSystem:
    def __init__(
        self,
        extension_id: str = "",
        extension_path: str = "",
        storage_path: str = "",
    ):
        self._extension_id = str(extension_id or "").strip()
        self._extension_path = str(extension_path or "").strip()
        self._storage_path = str(storage_path or "").strip()

    def _authorize(self, operation: str, raw_target: str | Uri, recursive: bool = False) -> str:
        target = _coerce_path(raw_target)
        res = _call_internal_host_bridge(
            "POST",
            "/fs/authorize",
            {
                "extensionId": self._extension_id,
                "operation": operation,
                "path": target,
                "recursive": bool(recursive),
            },
            timeout=300.0,
        )
        if res is not None:
            if res.get("allowed"):
                resolved = str(res.get("resolvedPath") or "").strip()
                return resolved or target
            raise PermissionError(
                str(res.get("error") or f"Access denied for workspace.fs.{operation}: {target}")
            )

        # Headless fallback (no desktop host bridge): strictly confine to extension & storage dirs
        canonical_target = _canonicalize_with_tail(target, self._extension_path)
        allow_equal_root = operation != "delete"
        allowed_roots: list[str] = []
        if self._extension_path:
            allowed_roots.append(_canonicalize_with_tail(self._extension_path))
        if self._storage_path:
            allowed_roots.append(_canonicalize_with_tail(self._storage_path))
        if any(_is_within_root(canonical_target, root, allow_equal_root) for root in allowed_roots):
            return canonical_target
        raise PermissionError(
            f"Access denied: workspace.fs.{operation} outside extension directory requires user authorization ({canonical_target})"
        )

    def read_file(self, file_path: str | Uri) -> str:
        target = self._authorize("readFile", file_path)
        with open(target, "r", encoding="utf-8") as fh:
            return fh.read()

    def write_file(self, file_path: str | Uri, content: str | bytes | bytearray) -> None:
        target = self._authorize("writeFile", file_path)
        parent = os.path.dirname(target)
        if parent:
            os.makedirs(parent, exist_ok=True)
        if isinstance(content, (bytes, bytearray)):
            with open(target, "wb") as fh:
                fh.write(content)
        else:
            with open(target, "w", encoding="utf-8") as fh:
                fh.write(str(content))

    def stat(self, file_path: str | Uri) -> dict[str, Any]:
        target = self._authorize("stat", file_path)
        st = os.stat(target)
        return {
            "isFile": os.path.isfile(target),
            "isDirectory": os.path.isdir(target),
            "size": int(st.st_size),
            "ctime": float(st.st_ctime * 1000.0),
            "mtime": float(st.st_mtime * 1000.0),
        }

    def read_directory(self, dir_path: str | Uri) -> list[dict[str, str]]:
        target = self._authorize("readDirectory", dir_path)
        entries: list[dict[str, str]] = []
        for entry in sorted(os.scandir(target), key=lambda e: e.name):
            if entry.is_symlink():
                kind = "symlink"
            elif entry.is_dir():
                kind = "directory"
            else:
                kind = "file"
            entries.append({"name": entry.name, "type": kind})
        return entries

    def create_directory(self, dir_path: str | Uri) -> None:
        target = self._authorize("createDirectory", dir_path)
        os.makedirs(target, exist_ok=True)

    def delete(self, target_path: str | Uri, options: dict[str, Any] | None = None) -> None:
        recursive = bool((options or {}).get("recursive", False))
        target = self._authorize("delete", target_path, recursive=recursive)
        if os.path.isdir(target) and not os.path.islink(target):
            if recursive:
                shutil.rmtree(target)
            else:
                os.rmdir(target)
        elif os.path.exists(target) or os.path.islink(target):
            os.unlink(target)

    readFile = read_file
    writeFile = write_file
    readDirectory = read_directory
    createDirectory = create_directory


class WorkspaceAPI:
    def __init__(self, snapshot: dict[str, Any], bridge: _HostBridge):
        self._bridge = bridge
        self.fs = WorkspaceFileSystem(
            extension_id=str(snapshot.get("extensionId") or ""),
            extension_path=str(snapshot.get("extensionPath") or ""),
            storage_path=str(snapshot.get("globalStoragePath") or ""),
        )
        self.extensions_path = self.extensionsPath = str(snapshot.get("extensionsPath") or "")
        self.user_extensions_path = self.userExtensionsPath = str(
            snapshot.get("userExtensionsPath") or ""
        )
        self._config_emitter = EventEmitter()
        self.on_did_change_configuration = self.onDidChangeConfiguration = (
            self._config_emitter.event
        )

    def get_configuration(self, section: str | None = None) -> WorkspaceConfiguration:
        return WorkspaceConfiguration(self._bridge, section, self._config_emitter)

    def update_configuration(self, key: str, value: Any) -> None:
        self._bridge.settings_data[key] = value
        self._bridge.record_call("workspace.updateConfiguration", {"key": key, "value": value})
        self._config_emitter.fire(ConfigurationChangeEvent([key]))

    getConfiguration = get_configuration
    updateConfiguration = update_configuration


# ============================================================================
# 4. Extensions Namespace (`obox.extensions`)
# ============================================================================


class ExtensionsAPI:
    def __init__(self, snapshot: dict[str, Any], bridge: _HostBridge):
        self._bridge = bridge
        self._all: list[ExtensionInfo] = [
            ExtensionInfo(item) for item in (snapshot.get("extensions") or []) if isinstance(item, dict)
        ]
        self._change_emitter = EventEmitter()
        self.on_did_change = self.onDidChange = self._change_emitter.event

    @property
    def all(self) -> list[ExtensionInfo]:
        return list(self._all)

    def get_extension(self, extension_id: str) -> ExtensionInfo | None:
        for ext in self._all:
            if ext.id == extension_id:
                return ext
        return None

    def rescan(self) -> None:
        self._bridge.record_call("extensions.rescan", {})
        self._change_emitter.fire(None)

    getExtension = get_extension


# ============================================================================
# 5. Env Namespace (`obox.env`)
# ============================================================================


class ClipboardAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge

    def read_text(self) -> str:
        return self._bridge.clipboard_text

    def write_text(self, value: str) -> None:
        text = str(value)
        self._bridge.clipboard_text = text
        self._bridge.record_call("env.clipboard.writeText", {"value": text})

    def write_image(self, data_url: str) -> dict[str, Any]:
        self._bridge.record_call("env.clipboard.writeImage", {"dataUrl": str(data_url)})
        return {"ok": True}

    readText = read_text
    writeText = write_text
    writeImage = write_image


class EnvAPI:
    def __init__(self, snapshot: dict[str, Any], bridge: _HostBridge):
        self._bridge = bridge
        self.app_name = self.appName = "obox"
        self.language = str(snapshot.get("locale") or "en-US")
        self.platform = str(snapshot.get("platform") or sys.platform)
        self.arch = str(snapshot.get("arch") or _platform.machine())
        self.is_electron = self.isElectron = True
        self.machine_id = self.machineId = str(snapshot.get("machineId") or "")
        self.session_id = self.sessionId = str(snapshot.get("sessionId") or "")
        self.clipboard = ClipboardAPI(bridge)
        self._lang_emitter = EventEmitter()
        self.on_did_change_language = self.onDidChangeLanguage = self._lang_emitter.event

    def open_external(self, uri: str | Uri) -> bool:
        self._bridge.record_call("env.openExternal", {"url": str(uri)})
        return True

    def open_path(self, target_path: str | Uri) -> dict[str, Any]:
        self._bridge.record_call("env.openPath", {"path": _coerce_path(target_path)})
        return {"ok": True}

    def show_item_in_folder(self, target_path: str | Uri) -> bool:
        self._bridge.record_call("env.showItemInFolder", {"path": _coerce_path(target_path)})
        return True

    def launch_mstsc(self, options: dict[str, Any]) -> dict[str, Any]:
        self._bridge.record_call("env.launchMstsc", dict(options or {}))
        return {"ok": True}

    def select_screen_region(self, options: dict[str, Any] | None = None) -> dict[str, Any]:
        res = _call_internal_host_bridge("POST", "/env/select-screen-region", dict(options or {}))
        if res is not None:
            return res
        return {"ok": False, "canceled": True, "error": "Screen region overlay bridge unavailable"}

    def set_recording_indicator(self, options: dict[str, Any]) -> bool:
        payload = dict(options or {})
        res = _call_internal_host_bridge("POST", "/env/recording-indicator", payload)
        if res is not None:
            return bool(res.get("ok", True))
        self._bridge.record_call("env.setRecordingIndicator", payload)
        return True

    openExternal = open_external
    openPath = open_path
    showItemInFolder = show_item_in_folder
    launchMstsc = launch_mstsc
    selectScreenRegion = select_screen_region
    setRecordingIndicator = set_recording_indicator


# ============================================================================
# 6. Apps Namespace (`obox.apps`)
# ============================================================================


class AppsAPI:
    def __init__(self, snapshot: dict[str, Any], bridge: _HostBridge):
        self._bridge = bridge
        self._apps = list(snapshot.get("apps") or [])
        self._emitter = EventEmitter()
        self.on_did_change_apps = self.onDidChangeApps = self._emitter.event

    def get_all(self) -> list[dict[str, Any]]:
        return list(self._bridge.snapshot.get("apps") or self._apps)

    def open(self, app_id: str, mode: str | None = None) -> None:
        self._bridge.record_call("apps.open", {"appId": str(app_id), "mode": mode})

    def pin(self, app_id: str) -> None:
        self._bridge.record_call("apps.pin", {"appId": str(app_id)})
        self._emitter.fire(None)

    def unpin(self, app_id: str) -> None:
        self._bridge.record_call("apps.unpin", {"appId": str(app_id)})
        self._emitter.fire(None)

    getAll = get_all


# ============================================================================
# 7. Themes Namespace (`obox.themes`)
# ============================================================================


class ThemesAPI:
    def __init__(self, snapshot: dict[str, Any], bridge: _HostBridge):
        self._bridge = bridge
        self._themes = list(snapshot.get("themes") or [])
        self._active = dict(snapshot.get("activeTheme") or {})
        self._emitter = EventEmitter()
        self.on_did_change_theme = self.onDidChangeTheme = self._emitter.event

    def get_all(self) -> list[dict[str, Any]]:
        return list(self._bridge.snapshot.get("themes") or self._themes)

    def get_active_theme(self) -> dict[str, Any]:
        return dict(self._bridge.snapshot.get("activeTheme") or self._active)

    def set_theme(self, theme_id: str) -> None:
        self._bridge.record_call("themes.setTheme", {"themeId": str(theme_id)})
        for t in self.get_all():
            if t.get("id") == theme_id:
                self._active = dict(t)
                break
        self._emitter.fire(self._active or {"id": str(theme_id)})

    getAll = get_all
    getActiveTheme = get_active_theme
    setTheme = set_theme


# ============================================================================
# 8. Search Namespace (`obox.search`)
# ============================================================================


class SearchAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge
        self._emitter = EventEmitter()
        self.on_did_change_providers = self.onDidChangeProviders = self._emitter.event

    def register_search_provider(self, provider: dict[str, Any]) -> Disposable:
        item = dict(provider or {})
        provider_id = str(item.get("id") or "")
        self._bridge.search_providers = [
            p for p in self._bridge.search_providers if p.get("id") != provider_id
        ]
        self._bridge.search_providers.append(item)
        self._bridge.record_call("search.registerSearchProvider", item)
        self._emitter.fire(None)

        def _cleanup() -> None:
            self._bridge.search_providers = [
                p for p in self._bridge.search_providers if p.get("id") != provider_id
            ]
            self._bridge.record_call("search.unregisterSearchProvider", {"id": provider_id})
            self._emitter.fire(None)

        return Disposable(_cleanup, kind="searchProvider", item_id=provider_id)

    def get_providers(self) -> list[dict[str, Any]]:
        return list(self._bridge.search_providers)

    registerSearchProvider = register_search_provider
    getProviders = get_providers


# ============================================================================
# 8b. Keybindings Namespace (`obox.keybindings`)
# ============================================================================


class KeybindingsAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge
        self._emitter = EventEmitter()
        self.on_did_change = self.onDidChange = self._emitter.event

    def register(self, binding: dict[str, Any]) -> Disposable:
        item = dict(binding or {})
        kb_id = str(
            item.get("id")
            or f"{item.get('extensionId') or 'ext'}:{item.get('command') or self._bridge.next_id('kb')}"
        )
        item["id"] = kb_id
        if item.get("scope") not in ("internal", "global"):
            item["scope"] = "internal"
        self._bridge.keybindings = [
            k for k in self._bridge.keybindings if str(k.get("id") or "") != kb_id
        ]
        self._bridge.keybindings.append(item)
        self._bridge.record_call("keybindings.register", item)
        self._emitter.fire(None)

        def _cleanup() -> None:
            self.unregister(kb_id)

        return Disposable(_cleanup, kind="keybinding", item_id=kb_id)

    def unregister(self, binding_id: str) -> bool:
        target = str(binding_id)
        before = len(self._bridge.keybindings)
        self._bridge.keybindings = [
            k for k in self._bridge.keybindings if str(k.get("id") or "") != target
        ]
        self._bridge.record_call("keybindings.unregister", {"id": target})
        self._emitter.fire(None)
        return len(self._bridge.keybindings) < before

    def list(self) -> list[dict[str, Any]]:
        return list(self._bridge.keybindings)

    def get_conflicts(self) -> list[dict[str, Any]]:
        return [
            k
            for k in self._bridge.keybindings
            if bool(k.get("conflicted")) or bool(k.get("osConflict"))
        ]

    getConflicts = get_conflicts


# ============================================================================
# 8c. Tray Menu Namespace (`obox.tray`)
# ============================================================================


class TrayAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge
        self._emitter = EventEmitter()
        self.on_did_change = self.onDidChange = self._emitter.event

    def register_menu_item(self, item: dict[str, Any]) -> Disposable:
        payload = dict(item or {})
        if "separator_before" in payload and "separatorBefore" not in payload:
            payload["separatorBefore"] = bool(payload.pop("separator_before"))
        if "separator_after" in payload and "separatorAfter" not in payload:
            payload["separatorAfter"] = bool(payload.pop("separator_after"))
        if "custom_html" in payload and "customHtml" not in payload:
            payload["customHtml"] = payload.pop("custom_html")
        item_id = str(payload.get("id") or self._bridge.next_id("tray-item"))
        payload["id"] = item_id
        self._bridge.tray_menu_items = [
            t for t in self._bridge.tray_menu_items if str(t.get("id") or "") != item_id
        ]
        self._bridge.tray_menu_items.append(payload)
        self._bridge.record_call("tray.registerMenuItem", payload)
        self._emitter.fire(None)

        def _cleanup() -> None:
            self.unregister_menu_item(item_id)

        return Disposable(_cleanup, kind="trayMenuItem", item_id=item_id)

    def unregister_menu_item(self, item_id: str) -> bool:
        target = str(item_id)
        before = len(self._bridge.tray_menu_items)
        self._bridge.tray_menu_items = [
            t for t in self._bridge.tray_menu_items if str(t.get("id") or "") != target
        ]
        self._bridge.record_call("tray.unregisterMenuItem", {"id": target})
        self._emitter.fire(None)
        return len(self._bridge.tray_menu_items) < before

    def list_menu_items(self) -> list[dict[str, Any]]:
        return list(self._bridge.tray_menu_items)

    registerMenuItem = register_menu_item
    unregisterMenuItem = unregister_menu_item
    listMenuItems = list_menu_items


# ============================================================================
# 9. Python Namespace (`obox.python`)
# ============================================================================


def _load_obox_py() -> Any | None:
    """Loads the compiled PyO3 backend module (`obox_py.pyd` / `obox_py.so`)."""
    existing = sys.modules.get("obox_py")
    if existing is not None:
        return existing

    pyd_dir = os.environ.get("OBOX_PYD_DIR", "").strip()
    pyd_path = os.environ.get("OBOX_PYD_PATH", "").strip()
    search_dirs: list[str] = []
    if pyd_dir and os.path.isdir(pyd_dir):
        search_dirs.append(pyd_dir)
    if pyd_path and os.path.isfile(pyd_path):
        parent = os.path.dirname(pyd_path)
        if parent and parent not in search_dirs:
            search_dirs.append(parent)

    for d in search_dirs:
        if d not in sys.path:
            sys.path.insert(0, d)

    try:
        import obox_py  # type: ignore

        return obox_py
    except Exception:
        pass

    if pyd_path and os.path.isfile(pyd_path):
        try:
            import importlib.machinery
            import importlib.util

            loader = importlib.machinery.ExtensionFileLoader("obox_py", pyd_path)
            spec = importlib.util.spec_from_loader("obox_py", loader)
            if spec is not None and spec.loader is not None:
                mod = importlib.util.module_from_spec(spec)
                sys.modules["obox_py"] = mod
                spec.loader.exec_module(mod)
                return mod
        except Exception:
            pass

    return None


def _pkg_version(name: str) -> str | None:
    try:
        import importlib.metadata as _meta

        return str(_meta.version(name))
    except Exception:
        pass
    try:
        mod = __import__(name)
        return str(getattr(mod, "__version__", "installed"))
    except Exception:
        return None


class MatplotlibAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge
        self._progress_emitter = EventEmitter()

    def _call_pyd_webagg(self, command: dict[str, Any]) -> dict[str, Any]:
        mod = _load_obox_py()
        if mod is not None and callable(getattr(mod, "webagg_command", None)):
            raw = mod.webagg_command(json.dumps(command, ensure_ascii=False))
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, dict):
                    return parsed
            except Exception:
                return {"ok": False, "error": f"Invalid JSON returned from obox_py.webagg_command: {raw}"}
        return {
            "ok": False,
            "error": "Native PyO3 module obox_py.pyd/obox_py.so is not available in this Python process.",
        }

    def webagg_command(self, command: dict[str, Any]) -> dict[str, Any]:
        payload = dict(command or {})
        return self._call_pyd_webagg(payload)

    def render_png(
        self,
        code_or_options: str | dict[str, Any],
        theme: dict[str, Any] | None = None,
        dpi: int | None = None,
        globals_dict: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if isinstance(code_or_options, dict):
            cmd = dict(code_or_options)
        else:
            cmd = {"code": str(code_or_options)}
            if theme is not None:
                cmd["theme"] = theme
            if dpi is not None:
                cmd["dpi"] = int(dpi)
            if globals_dict is not None:
                cmd["globals"] = dict(globals_dict)
        cmd["op"] = "render_png"
        return self._call_pyd_webagg(cmd)

    def render_to_canvas(self, options: dict[str, Any]) -> dict[str, Any]:
        payload = {k: v for k, v in (options or {}).items() if k != "container"}
        payload["op"] = "render"
        return self._call_pyd_webagg(payload)

    def toolbar_action(self, action: str) -> dict[str, Any]:
        return self._call_pyd_webagg({"op": "toolbar", "action": str(action)})

    def get_toolbar_state(self) -> dict[str, Any]:
        return self._call_pyd_webagg({"op": "get_state"})

    def adjust_subplots(self, params: dict[str, Any]) -> dict[str, Any]:
        return self._call_pyd_webagg({"op": "subplots", "params": dict(params or {})})

    def toggle_grid(self, enabled: bool) -> dict[str, Any]:
        return self._call_pyd_webagg({"op": "grid", "enabled": bool(enabled)})

    def export_png_base64(self, dpi: int | None = None) -> str:
        res = self._call_pyd_webagg({"op": "export_png", "dpi": int(dpi) if dpi else 200})
        return str(res.get("pngBase64") or res.get("base64") or "")

    def dispose(self) -> dict[str, Any]:
        return self._call_pyd_webagg({"op": "dispose"})

    def on_load_progress(self, listener: Callable[[Any], Any]) -> Callable[[], None]:
        disp = self._progress_emitter.event(listener)
        return disp.dispose

    webaggCommand = webagg_command
    renderPng = render_png
    renderToCanvas = render_to_canvas
    toolbarAction = toolbar_action
    getToolbarState = get_toolbar_state
    adjustSubplots = adjust_subplots
    toggleGrid = toggle_grid
    exportPngBase64 = export_png_base64
    onLoadProgress = on_load_progress


class PythonAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge
        self.matplotlib = MatplotlibAPI(bridge)

    def uses_matplotlib(self, code: str) -> bool:
        low = str(code).lower()
        return any(tok in low for tok in ("matplotlib", "pyplot", "plt.", "pylab", "mpl_toolkits"))

    def get_runtime_info(self) -> dict[str, Any]:
        mod = _load_obox_py()
        pyd_path = os.environ.get("OBOX_PYD_PATH") or (
            getattr(mod, "__file__", None) if mod is not None else None
        )
        if mod is not None and callable(getattr(mod, "runtime_info", None)):
            try:
                parsed = json.loads(mod.runtime_info())
                if isinstance(parsed, dict):
                    parsed.setdefault("ready", True)
                    parsed.setdefault("pythonDir", os.environ.get("OBOX_EMBED_PYTHON_DIR") or os.path.dirname(sys.executable))
                    parsed.setdefault("pythonExecutable", sys.executable)
                    parsed["pydPath"] = pyd_path
                    return parsed
            except Exception:
                pass

        gil_enabled = getattr(sys, "_is_gil_enabled", None)
        free_threaded = bool(callable(gil_enabled) and not gil_enabled())
        return {
            "pythonDir": os.environ.get("OBOX_EMBED_PYTHON_DIR") or os.path.dirname(sys.executable),
            "pythonExecutable": sys.executable,
            "pydPath": pyd_path,
            "ready": True,
            "pythonVersion": sys.version.split()[0],
            "freeThreaded": free_threaded,
            "packages": {
                "numpy": _pkg_version("numpy"),
                "pandas": _pkg_version("pandas"),
                "matplotlib": _pkg_version("matplotlib"),
                "pip": _pkg_version("pip"),
                "paramiko": _pkg_version("paramiko"),
                "nuitka": _pkg_version("nuitka"),
            },
        }

    def list_packages(self) -> dict[str, Any]:
        bridge_res = _call_internal_host_bridge("GET", "/python/packages")
        if bridge_res is not None:
            return bridge_res
        try:
            import importlib.metadata as _meta

            pkgs = sorted(
                [
                    {"name": d.metadata.get("Name") or d.name, "version": d.version}
                    for d in _meta.distributions()
                    if (d.metadata.get("Name") or d.name)
                ],
                key=lambda x: str(x["name"]).lower(),
            )
            pip_entry = next((p for p in pkgs if str(p["name"]).lower() == "pip"), None)
            return {
                "ok": True,
                "pythonPath": sys.executable,
                "pythonVersion": sys.version.split()[0],
                "pipVersion": pip_entry["version"] if pip_entry else None,
                "packages": pkgs,
            }
        except Exception as exc:
            return {"ok": False, "pythonPath": sys.executable, "packages": [], "error": str(exc)}

    def exec(self, code: str, options: dict[str, Any] | None = None) -> dict[str, Any]:
        mod = _load_obox_py()
        globals_dict = (options or {}).get("globals")
        if mod is not None and callable(getattr(mod, "exec", None)):
            globals_json = (
                json.dumps(globals_dict, ensure_ascii=False)
                if isinstance(globals_dict, dict)
                else None
            )
            raw = mod.exec(str(code), globals_json)
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, dict):
                    return parsed
            except Exception:
                pass

        started = time.perf_counter()
        uses_mpl = self.uses_matplotlib(code)
        stdout_buf = io.StringIO()
        stderr_buf = io.StringIO()
        ns: dict[str, Any] = dict(globals_dict or {})
        try:
            with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
                compiled = compile(str(code), "<obox-python>", "exec")
                exec(compiled, ns)
            duration_ms = round((time.perf_counter() - started) * 1000.0, 3)
            return {
                "ok": True,
                "stdout": stdout_buf.getvalue(),
                "stderr": stderr_buf.getvalue(),
                "resultRepr": repr(ns.get("result")) if "result" in ns else None,
                "usesMatplotlib": uses_mpl,
                "recommendedBackend": "matplotlib-webagg" if uses_mpl else "python3.14t-pyo3",
                "durationMs": duration_ms,
                "runtime": f"python-{sys.version.split()[0]}",
            }
        except Exception as exc:
            duration_ms = round((time.perf_counter() - started) * 1000.0, 3)
            return {
                "ok": False,
                "stdout": stdout_buf.getvalue(),
                "stderr": stderr_buf.getvalue(),
                "resultRepr": None,
                "usesMatplotlib": uses_mpl,
                "recommendedBackend": "matplotlib-webagg" if uses_mpl else "python3.14t-pyo3",
                "durationMs": duration_ms,
                "runtime": f"python-{sys.version.split()[0]}",
                "error": str(exc),
            }

    def call_file(
        self,
        file_path_or_options: str | dict[str, Any],
        function_name: str | None = None,
        args: list[Any] | None = None,
        kwargs: dict[str, Any] | None = None,
        *,
        module_name: str | None = None,
        sys_paths: list[str] | None = None,
        reload: bool = False,
        cwd: str | None = None,
        timeout_ms: int | None = None,
    ) -> dict[str, Any]:
        """Load a `.py` script or compiled `.pyd`/`.so` module and invoke a function inside it."""
        if isinstance(file_path_or_options, dict):
            opts = dict(file_path_or_options)
            file_path = str(opts.get("filePath") or opts.get("file_path") or "").strip()
            fn_name = str(opts.get("functionName") or opts.get("function_name") or "").strip()
            call_args = list(opts.get("args") or [])
            call_kwargs = dict(opts.get("kwargs") or {})
            mod_name = opts.get("moduleName") or opts.get("module_name")
            extra_paths = list(opts.get("sysPaths") or opts.get("sys_paths") or [])
            force_reload = bool(opts.get("reload", False))
            run_cwd = opts.get("cwd")
            req_timeout = opts.get("timeoutMs") or opts.get("timeout_ms")
        else:
            file_path = str(file_path_or_options or "").strip()
            fn_name = str(function_name or "").strip()
            call_args = list(args or [])
            call_kwargs = dict(kwargs or {})
            mod_name = module_name
            extra_paths = list(sys_paths or [])
            force_reload = bool(reload)
            run_cwd = cwd
            req_timeout = timeout_ms

        started = time.perf_counter()
        abs_path = os.path.abspath(file_path) if file_path else ""
        lower_path = abs_path.lower()
        is_pyd = lower_path.endswith((".pyd", ".so", ".dylib"))
        file_type = "pyd" if is_pyd else "py"

        if not abs_path or not os.path.isfile(abs_path):
            return {
                "ok": False,
                "result": None,
                "resultRepr": None,
                "stdout": "",
                "stderr": f"Python module file not found: {file_path}",
                "filePath": abs_path or file_path,
                "fileType": file_type,
                "moduleName": str(mod_name or ""),
                "functionName": fn_name,
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                "runtime": f"python-{sys.version.split()[0]}",
                "error": f"Python module file not found: {file_path}",
            }

        if not fn_name:
            return {
                "ok": False,
                "result": None,
                "resultRepr": None,
                "stdout": "",
                "stderr": "function_name is required.",
                "filePath": abs_path,
                "fileType": file_type,
                "moduleName": str(mod_name or ""),
                "functionName": "",
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                "runtime": f"python-{sys.version.split()[0]}",
                "error": "function_name is required.",
            }

        # For reloaded native .pyd/.so modules, delegate to Electron host bridge so it runs in an isolated subprocess
        if is_pyd and force_reload:
            bridge_payload: dict[str, Any] = {
                "filePath": abs_path,
                "functionName": fn_name,
                "args": call_args,
                "kwargs": call_kwargs,
                "reload": True,
            }
            if mod_name:
                bridge_payload["moduleName"] = str(mod_name)
            if extra_paths:
                bridge_payload["sysPaths"] = [str(p) for p in extra_paths]
            if run_cwd:
                bridge_payload["cwd"] = str(run_cwd)
            if req_timeout:
                bridge_payload["timeoutMs"] = int(req_timeout)
            bridge_res = _call_internal_host_bridge(
                "POST",
                "/python/call-file",
                bridge_payload,
                timeout=max(30.0, float(req_timeout or 30000) / 1000.0 + 15.0),
            )
            if bridge_res is not None:
                return bridge_res

        import asyncio
        import importlib.machinery
        import importlib.util
        import re

        base_name = os.path.basename(abs_path)
        inferred_mod = base_name.split(".", 1)[0]
        target_mod_name = str(mod_name).strip() if mod_name else re.sub(r"[^A-Za-z0-9_]", "_", inferred_mod)
        if not target_mod_name or target_mod_name[0].isdigit():
            target_mod_name = f"_obox_mod_{target_mod_name}"

        stdout_buf = io.StringIO()
        stderr_buf = io.StringIO()
        added_paths: list[str] = []
        dll_handles: list[Any] = []
        prev_cwd = os.getcwd()
        try:
            parent_dir = os.path.dirname(abs_path)
            for p in [parent_dir] + [str(x) for x in extra_paths]:
                if p and os.path.isdir(p) and p not in sys.path:
                    sys.path.insert(0, p)
                    added_paths.append(p)
            if is_pyd and hasattr(os, "add_dll_directory") and parent_dir and os.path.isdir(parent_dir):
                try:
                    dll_handles.append(os.add_dll_directory(parent_dir))
                except Exception:
                    pass
            if run_cwd and os.path.isdir(str(run_cwd)):
                os.chdir(str(run_cwd))

            with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
                if is_pyd:
                    existing = sys.modules.get(target_mod_name)
                    if existing is not None and getattr(existing, "__file__", None) and os.path.abspath(str(existing.__file__)) == abs_path:
                        mod = existing
                    else:
                        loader = importlib.machinery.ExtensionFileLoader(target_mod_name, abs_path)
                        spec = importlib.util.spec_from_loader(target_mod_name, loader)
                        if spec is None or spec.loader is None:
                            raise ImportError(f"Failed to create extension module spec for {abs_path}")
                        mod = importlib.util.module_from_spec(spec)
                        sys.modules[target_mod_name] = mod
                        spec.loader.exec_module(mod)
                else:
                    cache_key = f"_obox_pyfile_{abs_path}"
                    mtime = os.path.getmtime(abs_path)
                    cached = None if force_reload else sys.modules.get(cache_key)
                    if cached is not None and getattr(cached, "__obox_mtime__", None) == mtime:
                        mod = cached
                    else:
                        spec = importlib.util.spec_from_file_location(target_mod_name, abs_path)
                        if spec is None or spec.loader is None:
                            raise ImportError(f"Failed to load Python file: {abs_path}")
                        mod = importlib.util.module_from_spec(spec)
                        setattr(mod, "__obox_mtime__", mtime)
                        sys.modules[cache_key] = mod
                        spec.loader.exec_module(mod)

                target_obj: Any = mod
                for attr in fn_name.split("."):
                    target_obj = getattr(target_obj, attr)
                if not callable(target_obj):
                    raise TypeError(f"Attribute '{fn_name}' in '{abs_path}' is not callable")

                raw_result = target_obj(*call_args, **call_kwargs)
                if asyncio.iscoroutine(raw_result):
                    raw_result = asyncio.run(raw_result)

            return {
                "ok": True,
                "result": raw_result,
                "resultRepr": repr(raw_result),
                "stdout": stdout_buf.getvalue(),
                "stderr": stderr_buf.getvalue(),
                "filePath": abs_path,
                "fileType": file_type,
                "moduleName": target_mod_name,
                "functionName": fn_name,
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                "runtime": f"python-{sys.version.split()[0]}",
            }
        except Exception as exc:
            return {
                "ok": False,
                "result": None,
                "resultRepr": None,
                "stdout": stdout_buf.getvalue(),
                "stderr": stderr_buf.getvalue(),
                "filePath": abs_path,
                "fileType": file_type,
                "moduleName": target_mod_name,
                "functionName": fn_name,
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                "runtime": f"python-{sys.version.split()[0]}",
                "error": str(exc),
            }
        finally:
            try:
                if run_cwd and os.getcwd() != prev_cwd:
                    os.chdir(prev_cwd)
            except Exception:
                pass
            for h in dll_handles:
                try:
                    h.close()
                except Exception:
                    pass

    def run_file(
        self, file_path: str, options: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        """Execute a `.py` file via `runpy.run_path` inside embedded Python 3.14t."""
        opts = dict(options or {})
        abs_path = os.path.abspath(str(file_path or "").strip())
        started = time.perf_counter()
        if not abs_path or not os.path.isfile(abs_path):
            return {
                "ok": False,
                "stdout": "",
                "stderr": f"Python file not found: {file_path}",
                "resultRepr": None,
                "usesMatplotlib": False,
                "recommendedBackend": "python3.14t-pyo3",
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                "runtime": f"python-{sys.version.split()[0]}",
                "error": f"Python file not found: {file_path}",
            }

        import runpy

        stdout_buf = io.StringIO()
        stderr_buf = io.StringIO()
        prev_argv = list(sys.argv)
        prev_cwd = os.getcwd()
        extra_paths = list(opts.get("sysPaths") or opts.get("sys_paths") or [])
        run_cwd = opts.get("cwd")
        cli_args = [str(a) for a in (opts.get("args") or [])]
        init_globals = dict(opts.get("globals") or {})
        try:
            parent_dir = os.path.dirname(abs_path)
            for p in [parent_dir] + [str(x) for x in extra_paths]:
                if p and os.path.isdir(p) and p not in sys.path:
                    sys.path.insert(0, p)
            sys.argv = [abs_path] + cli_args
            if run_cwd and os.path.isdir(str(run_cwd)):
                os.chdir(str(run_cwd))
            with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
                ns = runpy.run_path(abs_path, init_globals=init_globals, run_name="__main__")
            return {
                "ok": True,
                "stdout": stdout_buf.getvalue(),
                "stderr": stderr_buf.getvalue(),
                "resultRepr": repr(ns.get("result")) if "result" in ns else None,
                "usesMatplotlib": False,
                "recommendedBackend": "python3.14t-pyo3",
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                "runtime": f"python-{sys.version.split()[0]}",
            }
        except Exception as exc:
            return {
                "ok": False,
                "stdout": stdout_buf.getvalue(),
                "stderr": stderr_buf.getvalue(),
                "resultRepr": None,
                "usesMatplotlib": False,
                "recommendedBackend": "python3.14t-pyo3",
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                "runtime": f"python-{sys.version.split()[0]}",
                "error": str(exc),
            }
        finally:
            sys.argv = prev_argv
            try:
                if run_cwd and os.getcwd() != prev_cwd:
                    os.chdir(prev_cwd)
            except Exception:
                pass

    def compile_to_pyd(
        self,
        source_path_or_options: str | dict[str, Any],
        output_dir: str | None = None,
        output_name: str | None = None,
        **extra: Any,
    ) -> dict[str, Any]:
        """Compile a `.py` file (or Python package directory) to a native `.pyd`/`.so` module using Nuitka."""
        if isinstance(source_path_or_options, dict):
            raw = dict(source_path_or_options)
        else:
            raw = {"sourcePath": str(source_path_or_options or "")}
            if output_dir is not None:
                raw["outputDir"] = output_dir
            if output_name is not None:
                raw["outputName"] = output_name
            raw.update(extra)

        key_map = {
            "source_path": "sourcePath",
            "output_dir": "outputDir",
            "output_name": "outputName",
            "include_packages": "includePackages",
            "remove_output": "removeOutput",
            "no_pyi_file": "noPyiFile",
            "assume_yes_for_downloads": "assumeYesForDownloads",
            "timeout_ms": "timeoutMs",
        }
        payload: dict[str, Any] = {}
        for k, v in raw.items():
            payload[key_map.get(k, k)] = v

        timeout_ms = int(payload.get("timeoutMs") or 300000)
        bridge_res = _call_internal_host_bridge(
            "POST",
            "/python/compile-pyd",
            payload,
            timeout=max(60.0, timeout_ms / 1000.0 + 20.0),
        )
        if bridge_res is not None:
            return bridge_res

        # Standalone fallback outside Electron main process
        import re
        import subprocess
        import tempfile

        started = time.perf_counter()
        source_path = os.path.abspath(str(payload.get("sourcePath") or "").strip())
        if not source_path or not os.path.exists(source_path):
            return {
                "ok": False,
                "sourcePath": source_path,
                "outputDir": str(payload.get("outputDir") or ""),
                "outputPath": None,
                "moduleName": "",
                "stdout": "",
                "stderr": f"Source path not found: {source_path}",
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                "error": f"Source path not found: {source_path}",
            }

        is_dir = os.path.isdir(source_path)
        out_dir = os.path.abspath(str(payload.get("outputDir") or (os.path.dirname(source_path) if not is_dir else os.path.dirname(source_path))))
        os.makedirs(out_dir, exist_ok=True)
        default_mod = os.path.basename(source_path) if is_dir else os.path.splitext(os.path.basename(source_path))[0]
        mod_name = str(payload.get("outputName") or default_mod).strip()
        if not re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", mod_name):
            return {
                "ok": False,
                "sourcePath": source_path,
                "outputDir": out_dir,
                "outputPath": None,
                "moduleName": mod_name,
                "stdout": "",
                "stderr": f"Invalid Python module name: {mod_name}",
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                "error": f"Invalid Python module name: {mod_name}",
            }

        stage_dir: str | None = None
        compile_target = source_path
        try:
            if not is_dir and mod_name != default_mod:
                stage_dir = tempfile.mkdtemp(prefix="obox-nuitka-")
                compile_target = os.path.join(stage_dir, f"{mod_name}.py")
                shutil.copy2(source_path, compile_target)

            cmd = [sys.executable, "-m", "nuitka", "--module", f"--output-dir={out_dir}"]
            if payload.get("removeOutput", True):
                cmd.append("--remove-output")
            if payload.get("noPyiFile", True):
                cmd.append("--no-pyi-file")
            if payload.get("assumeYesForDownloads", True):
                cmd.append("--assume-yes-for-downloads")
            for pkg in payload.get("includePackages") or []:
                pkg_s = str(pkg).strip()
                if re.match(r"^[A-Za-z_][A-Za-z0-9_.]*$", pkg_s):
                    cmd.append(f"--include-package={pkg_s}")
            if isinstance(payload.get("jobs"), int) and payload["jobs"] > 0:
                cmd.append(f"--jobs={payload['jobs']}")
            compiler = str(payload.get("compiler") or "auto").lower()
            if compiler == "mingw64":
                cmd.append("--mingw64")
            elif compiler == "msvc":
                cmd.append("--msvc=latest")
            elif compiler == "clang":
                cmd.append("--clang")
            cmd.append(compile_target)

            before_ext = {f for f in os.listdir(out_dir) if f.lower().endswith((".pyd", ".so"))}
            proc = subprocess.run(
                cmd,
                cwd=out_dir,
                capture_output=True,
                text=True,
                timeout=max(10.0, timeout_ms / 1000.0),
                shell=False,
            )
            emitted: str | None = None
            if proc.returncode == 0:
                candidates = [
                    f
                    for f in os.listdir(out_dir)
                    if f.lower().endswith((".pyd", ".so"))
                    and (f.startswith(f"{mod_name}.") or f == f"{mod_name}.pyd" or f == f"{mod_name}.so")
                ]
                new_candidates = [f for f in candidates if f not in before_ext]
                picked = new_candidates[0] if new_candidates else (candidates[0] if candidates else None)
                if picked:
                    emitted = os.path.join(out_dir, picked)

            return {
                "ok": proc.returncode == 0 and emitted is not None,
                "sourcePath": source_path,
                "outputDir": out_dir,
                "outputPath": emitted,
                "moduleName": mod_name,
                "stdout": proc.stdout,
                "stderr": proc.stderr,
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                **(
                    {}
                    if proc.returncode == 0 and emitted is not None
                    else {"error": proc.stderr.strip() or f"Nuitka exited with code {proc.returncode}"}
                ),
            }
        except Exception as exc:
            return {
                "ok": False,
                "sourcePath": source_path,
                "outputDir": out_dir,
                "outputPath": None,
                "moduleName": mod_name,
                "stdout": "",
                "stderr": str(exc),
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                "error": str(exc),
            }
        finally:
            if stage_dir and os.path.isdir(stage_dir):
                shutil.rmtree(stage_dir, ignore_errors=True)

    usesMatplotlib = uses_matplotlib
    getRuntimeInfo = get_runtime_info
    listPackages = list_packages
    callFile = call_file
    runFile = run_file
    compileToPyd = compile_to_pyd


# ============================================================================
# 9b. Internal Loopback Host Bridge + Network (`obox.net`) + AI (`obox.ai`)
# ============================================================================


def _call_internal_host_bridge(
    method: str,
    path: str,
    payload: dict[str, Any] | None = None,
    timeout: float = 125.0,
) -> dict[str, Any] | None:
    base_url = os.environ.get("OBOX_HOST_BRIDGE_URL", "").strip().rstrip("/")
    token = os.environ.get("OBOX_HOST_BRIDGE_TOKEN", "").strip()
    if not base_url or not token:
        return None
    data = (
        json.dumps(payload, ensure_ascii=False).encode("utf-8")
        if payload is not None
        else None
    )
    req = urllib.request.Request(
        f"{base_url}{path}",
        data=data,
        method=method.upper(),
        headers={
            "X-Obox-Bridge-Token": token,
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    # Bypass any OS/env proxies when talking to local 127.0.0.1 host bridge
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {"ok": False, "error": raw}
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass
        return {"ok": False, "error": f"Host bridge HTTP {exc.code}: {raw[:200]}"}
    except Exception as exc:
        return {"ok": False, "error": f"Host bridge error: {exc}"}


class NetAPI:
    """Proxy-aware HTTP/HTTPS networking (`obox.net`) matching `@obox/api`."""

    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge

    def get_proxy_config(self) -> dict[str, Any]:
        res = _call_internal_host_bridge("GET", "/net/proxy-config")
        if res is not None:
            return res
        s = self._bridge.settings_data
        return {
            "enabled": bool(s.get("proxy.enabled", False)),
            "url": str(s.get("proxy.url") or ""),
            "strictSSL": bool(s.get("proxy.strictSSL", True)),
            "bypassList": str(s.get("proxy.bypassList") or "localhost,127.0.0.1,::1"),
        }

    def fetch(self, url: str, options: dict[str, Any] | None = None) -> dict[str, Any]:
        opts = dict(options or {})
        res = _call_internal_host_bridge("POST", "/net/fetch", {"url": str(url), "options": opts})
        if res is not None:
            return res
        # Standalone fallback outside Electron main process
        method = str(opts.get("method") or "GET").upper()
        headers = dict(opts.get("headers") or {})
        body_raw = opts.get("body")
        data = (
            body_raw.encode("utf-8")
            if isinstance(body_raw, str)
            else bytes(body_raw)
            if isinstance(body_raw, (bytes, bytearray))
            else None
        )
        req = urllib.request.Request(str(url), data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=float(opts.get("timeoutMs", 60000)) / 1000.0) as resp:
                raw_bytes = resp.read()
                resp_type = opts.get("responseType") or opts.get("response_type")
                body_str = (
                    __import__("base64").b64encode(raw_bytes).decode("ascii")
                    if resp_type == "base64"
                    else raw_bytes.decode("utf-8", errors="replace")
                )
                return {
                    "ok": 200 <= resp.status < 300,
                    "status": int(resp.status),
                    "statusText": getattr(resp, "reason", ""),
                    "url": resp.geturl(),
                    "headers": {k.lower(): v for k, v in resp.headers.items()},
                    "body": body_str,
                    "proxied": False,
                }
        except Exception as exc:
            return {
                "ok": False,
                "status": 0,
                "statusText": "Network Error",
                "url": str(url),
                "headers": {},
                "body": "",
                "proxied": False,
                "error": str(exc),
            }

    getProxyConfig = get_proxy_config


class AiAPI:
    """Strictly single-turn AI chat (`obox.ai`, OpenAI & Anthropic + image upload)."""

    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge

    def chat(self, request: dict[str, Any]) -> dict[str, Any]:
        payload = dict(request or {})
        # Normalize snake_case keys to camelCase expected by main process
        if "system_prompt" in payload and "systemPrompt" not in payload:
            payload["systemPrompt"] = payload.pop("system_prompt")
        if "max_tokens" in payload and "maxTokens" not in payload:
            payload["maxTokens"] = payload.pop("max_tokens")
        if "context_length" in payload and "contextLength" not in payload:
            payload["contextLength"] = payload.pop("context_length")
        res = _call_internal_host_bridge("POST", "/ai/chat", payload)
        if res is not None:
            return res
        return {
            "ok": False,
            "content": "",
            "provider": str(self._bridge.settings_data.get("ai.provider") or "openai"),
            "model": str(payload.get("model") or self._bridge.settings_data.get("ai.model") or ""),
            "durationMs": 0,
            "error": "obox.ai.chat requires the Electron desktop obox runtime.",
        }

    def get_config(self) -> dict[str, Any]:
        res = _call_internal_host_bridge("GET", "/ai/config")
        if res is not None:
            return res
        s = self._bridge.settings_data
        return {
            "provider": str(s.get("ai.provider") or "openai"),
            "baseUrl": str(s.get("ai.baseUrl") or "https://api.openai.com/v1"),
            "model": str(s.get("ai.model") or "gpt-4o-mini"),
            "contextLength": int(s.get("ai.contextLength") or 128000),
            "maxTokens": int(s.get("ai.maxTokens") or 4096),
            "temperature": float(s.get("ai.temperature") or 0.7),
            "systemPrompt": str(s.get("ai.systemPrompt") or ""),
            "configured": False,
        }

    def list_models(self) -> dict[str, Any]:
        res = _call_internal_host_bridge("GET", "/ai/models")
        if res is not None:
            return res
        return {
            "ok": False,
            "unsupported": True,
            "provider": str(self._bridge.settings_data.get("ai.provider") or "openai"),
            "models": [],
            "error": "obox.ai.listModels requires the Electron desktop obox runtime.",
        }

    getConfig = get_config
    listModels = list_models


# ============================================================================
# 10. Debug Namespace (`obox.debug`)
# ============================================================================


class DebugAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge
        self._log_emitter = EventEmitter()
        self._start_emitter = EventEmitter()
        self._end_emitter = EventEmitter()
        self.on_did_receive_log = self.onDidReceiveLog = self._log_emitter.event
        self.on_did_start_debug_session = self.onDidStartDebugSession = self._start_emitter.event
        self.on_did_terminate_debug_session = self.onDidTerminateDebugSession = (
            self._end_emitter.event
        )

    def start_debugging(
        self, extension_id: str, config: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        cfg = dict(config or {})
        session = {
            "id": self._bridge.next_id("dbg"),
            "extensionId": str(extension_id),
            "startedAt": int(time.time() * 1000),
            "status": "running",
            "breakpoints": list(cfg.get("breakpoints") or []),
            "breakOnError": bool(cfg.get("breakOnError", False)),
        }
        self._bridge.debug_sessions.append(session)
        self._bridge.record_call(
            "debug.startDebugging", {"extensionId": str(extension_id), "config": cfg}
        )
        self._start_emitter.fire(session)
        return session

    def stop_debugging(self, session_id: str | None = None) -> None:
        if session_id is None:
            stopped = list(self._bridge.debug_sessions)
            self._bridge.debug_sessions.clear()
        else:
            stopped = [s for s in self._bridge.debug_sessions if s["id"] == session_id]
            self._bridge.debug_sessions = [
                s for s in self._bridge.debug_sessions if s["id"] != session_id
            ]
        self._bridge.record_call("debug.stopDebugging", {"sessionId": session_id})
        for s in stopped:
            s["status"] = "stopped"
            self._end_emitter.fire(s)

    def get_active_sessions(self) -> list[dict[str, Any]]:
        return list(self._bridge.debug_sessions)

    def log(
        self,
        extension_id: str,
        level: str,
        message: str,
        data: Any = None,
        duration_ms: float | None = None,
    ) -> dict[str, Any]:
        entry = {
            "id": self._bridge.next_id("log"),
            "timestamp": int(time.time() * 1000),
            "extensionId": str(extension_id),
            "level": str(level),
            "message": str(message),
            "data": data,
            "durationMs": duration_ms,
        }
        self._bridge.debug_logs.append(entry)
        if len(self._bridge.debug_logs) > 200:
            self._bridge.debug_logs = self._bridge.debug_logs[-200:]
        self._bridge.record_call("debug.log", entry)
        self._log_emitter.fire(entry)
        return entry

    def trace(self, extension_id: str, label: str, fn: Callable[[], Any]) -> Any:
        started = time.perf_counter()
        try:
            res = fn()
            elapsed = round((time.perf_counter() - started) * 1000.0, 3)
            self.log(extension_id, "debug", f"[trace] {label}", None, elapsed)
            return res
        except Exception as exc:
            elapsed = round((time.perf_counter() - started) * 1000.0, 3)
            self.log(extension_id, "error", f"[trace] {label} failed: {exc}", None, elapsed)
            raise

    def get_logs(self, filter_opts: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        logs = list(self._bridge.debug_logs)
        if filter_opts:
            ext_id = filter_opts.get("extensionId")
            level = filter_opts.get("level")
            limit = filter_opts.get("limit")
            if ext_id:
                logs = [l for l in logs if l.get("extensionId") == ext_id]
            if level:
                logs = [l for l in logs if l.get("level") == level]
            if isinstance(limit, int) and limit > 0:
                logs = logs[-limit:]
        return logs

    def clear_logs(self, extension_id: str | None = None) -> None:
        if extension_id:
            self._bridge.debug_logs = [
                l for l in self._bridge.debug_logs if l.get("extensionId") != extension_id
            ]
        else:
            self._bridge.debug_logs.clear()
        self._bridge.record_call("debug.clearLogs", {"extensionId": extension_id})

    def inspect_extension(self, extension_id: str) -> dict[str, Any] | None:
        for ext in self._bridge.snapshot.get("extensions") or []:
            if isinstance(ext, dict) and ext.get("id") == extension_id:
                return dict(ext)
        return None

    def list_extension_snapshots(self) -> list[dict[str, Any]]:
        return [
            dict(ext) for ext in (self._bridge.snapshot.get("extensions") or []) if isinstance(ext, dict)
        ]

    def reload_extension(self, extension_id: str) -> bool:
        self._bridge.record_call("debug.reloadExtension", {"extensionId": str(extension_id)})
        return True

    def evaluate_command(self, command_id: str, *args: Any) -> dict[str, Any]:
        started = time.perf_counter()
        if command_id in self._bridge.command_handlers:
            try:
                res = self._bridge.command_handlers[command_id](*args)
                return {
                    "ok": True,
                    "commandId": command_id,
                    "result": res,
                    "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                }
            except Exception as exc:
                return {
                    "ok": False,
                    "commandId": command_id,
                    "error": str(exc),
                    "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
                }
        self._bridge.record_call(
            "debug.evaluateCommand", {"commandId": command_id, "args": list(args)}
        )
        return {
            "ok": True,
            "commandId": command_id,
            "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
        }

    def open_dev_tools(self, mode: str | None = None) -> bool:
        self._bridge.record_call("debug.openDevTools", {"mode": mode})
        return True

    def toggle_dev_tools(self) -> bool:
        self._bridge.record_call("debug.toggleDevTools", {})
        return True

    def get_runtime_metrics(self) -> dict[str, Any]:
        return {
            "pid": os.getpid(),
            "platform": sys.platform,
            "arch": _platform.machine(),
            "uptimeSec": 0.0,
            "nodeVersion": "",
            "electronVersion": None,
            "isPackaged": True,
            "heapUsedMb": 0.0,
            "heapTotalMb": 0.0,
            "rssMb": 0.0,
            "activeExtensions": len(self._bridge.snapshot.get("extensions") or []),
            "activeDebugSessions": len(self._bridge.debug_sessions),
            "bufferedLogs": len(self._bridge.debug_logs),
        }

    def open_debug_panel(self, extension_id: str | None = None) -> None:
        self._bridge.record_call("debug.openDebugPanel", {"extensionId": extension_id})

    def close_debug_panel(self) -> None:
        self._bridge.record_call("debug.closeDebugPanel", {})

    startDebugging = start_debugging
    stopDebugging = stop_debugging
    getActiveSessions = get_active_sessions
    getLogs = get_logs
    clearLogs = clear_logs
    inspectExtension = inspect_extension
    listExtensionSnapshots = list_extension_snapshots
    reloadExtension = reload_extension
    evaluateCommand = evaluate_command
    openDevTools = open_dev_tools
    toggleDevTools = toggle_dev_tools
    getRuntimeMetrics = get_runtime_metrics
    openDebugPanel = open_debug_panel
    closeDebugPanel = close_debug_panel


# ============================================================================
# 11. Native Namespace (`obox.native`: tasks, render, compute)
# ============================================================================


def _encode_png_pure_python(rgba: bytes | bytearray | list[int], width: int, height: int) -> bytes:
    buf = bytes(rgba)
    stride = width * 4
    expected = stride * height
    if width <= 0 or height <= 0 or len(buf) < expected:
        raise ValueError(f"Invalid RGBA buffer for {width}x{height}")
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        raw.extend(buf[y * stride : (y + 1) * stride])
    compressed = zlib.compress(bytes(raw), level=1)

    def _chunk(ctype: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", compressed)
        + _chunk(b"IEND", b"")
    )


class NativeTasksAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge

    def submit(self, kind: str, payload: Any = None) -> dict[str, Any]:
        task_id = self._bridge.next_id("py-task")
        now_ms = time.time() * 1000.0
        snap = {
            "id": task_id,
            "kind": str(kind),
            "status": "queued",
            "progress": 0.0,
            "message": "Submitted to obox host",
            "createdAtMs": now_ms,
        }
        self._bridge.local_tasks[task_id] = snap
        self._bridge.record_call("native.tasks.submit", {"kind": str(kind), "payload": payload})
        return dict(snap)

    def get(self, task_id: str) -> dict[str, Any] | None:
        item = self._bridge.local_tasks.get(task_id)
        return dict(item) if item else None

    def list(self) -> list[dict[str, Any]]:
        return [dict(v) for v in self._bridge.local_tasks.values()]

    def cancel(self, task_id: str) -> bool:
        item = self._bridge.local_tasks.get(task_id)
        if item is not None:
            item["status"] = "cancelled"
        self._bridge.record_call("native.tasks.cancel", {"taskId": str(task_id)})
        return item is not None

    def clear_finished(self) -> int:
        before = len(self._bridge.local_tasks)
        self._bridge.local_tasks = {
            k: v
            for k, v in self._bridge.local_tasks.items()
            if v.get("status") in ("queued", "running")
        }
        self._bridge.record_call("native.tasks.clearFinished", {})
        return before - len(self._bridge.local_tasks)

    def wait_for(self, task_id: str, options: dict[str, Any] | None = None) -> dict[str, Any]:
        _ = options
        return self.get(task_id) or {"id": task_id, "status": "completed", "progress": 100.0}

    clearFinished = clear_finished
    waitFor = wait_for


class NativeRenderAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge

    def waveform(self, options: dict[str, Any]) -> dict[str, Any]:
        started = time.perf_counter()
        w = max(16, int(options.get("width", 320)))
        h = max(16, int(options.get("height", 120)))
        bg = list(options.get("bgRgba") or options.get("bg_rgba") or [15, 18, 24, 255])
        rgba = bytearray(bytes(bg[:4]) * (w * h))
        return {
            "width": w,
            "height": h,
            "rgba": bytes(rgba),
            "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
            "renderer": "python-software",
        }

    def heatmap(self, options: dict[str, Any]) -> dict[str, Any]:
        started = time.perf_counter()
        w = max(16, int(options.get("width", 128)))
        h = max(16, int(options.get("height", 128)))
        rgba = bytearray(b"\x10\x14\x1c\xff" * (w * h))
        return {
            "width": w,
            "height": h,
            "rgba": bytes(rgba),
            "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
            "renderer": "python-software",
        }

    def process_rgba(
        self,
        rgba: bytes | bytearray | list[int],
        width: int,
        height: int,
        options: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        started = time.perf_counter()
        opts = options or {}
        buf = bytearray(rgba)
        grayscale = bool(opts.get("grayscale", False))
        invert = bool(opts.get("invert", False))
        if grayscale or invert:
            for i in range(0, min(len(buf), width * height * 4), 4):
                r, g, b = buf[i], buf[i + 1], buf[i + 2]
                if grayscale:
                    luma = int(0.2126 * r + 0.7152 * g + 0.0722 * b)
                    r = g = b = luma
                if invert:
                    r, g, b = 255 - r, 255 - g, 255 - b
                buf[i], buf[i + 1], buf[i + 2] = r, g, b
        return {
            "width": width,
            "height": height,
            "rgba": bytes(buf),
            "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
            "renderer": "python-software",
        }

    def encode_png(
        self, rgba: bytes | bytearray | list[int], width: int, height: int
    ) -> bytes:
        return _encode_png_pure_python(rgba, int(width), int(height))

    def draw_frame_to_canvas(self, canvas: Any, frame: dict[str, Any]) -> bool:
        self._bridge.record_call(
            "native.render.drawFrameToCanvas", {"canvasId": str(canvas), "frame": frame}
        )
        return True

    processRgba = process_rgba
    encodePng = encode_png
    drawFrameToCanvas = draw_frame_to_canvas


class NativeComputeAPI:
    def get_backend_info(self) -> dict[str, Any]:
        return {
            "backend": "python-native",
            "wasmAvailable": False,
            "nativeAvailable": True,
            "pythonVersion": sys.version.split()[0],
        }

    def fuzzy_search(
        self, query: str, items: list[dict[str, Any]], limit: int = 50
    ) -> dict[str, Any]:
        started = time.perf_counter()
        q = str(query or "").strip().lower()
        scored: list[tuple[float, str]] = []
        for item in items or []:
            item_id = str(item.get("id") or "")
            label = str(item.get("label") or item.get("title") or "")
            keywords = str(item.get("keywords") or "")
            hay = f"{label} {keywords}".lower()
            if not q:
                scored.append((1.0, item_id))
            elif hay == q:
                scored.append((1000.0, item_id))
            elif q in hay:
                scored.append((500.0 - min(400.0, float(hay.index(q))), item_id))
            else:
                pos = 0
                score = 0.0
                consecutive = 0.0
                ok = True
                for ch in q:
                    found = hay.find(ch, pos)
                    if found == -1:
                        ok = False
                        break
                    consecutive = consecutive + 1.0 if found == pos else 1.0
                    score += 10.0 + consecutive * 4.0
                    pos = found + 1
                if ok:
                    scored.append((score, item_id))
        scored.sort(key=lambda t: t[0], reverse=True)
        matches = [{"id": item_id, "score": score} for score, item_id in scored[:limit]]
        return {
            "matches": matches,
            "backend": "python-native",
            "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
        }

    def lttb_downsample(
        self, xs: list[float], ys: list[float], threshold: int
    ) -> dict[str, Any]:
        started = time.perf_counter()
        n = min(len(xs), len(ys))
        if threshold >= n or threshold < 3:
            return {
                "xs": list(xs[:n]),
                "ys": list(ys[:n]),
                "backend": "python-native",
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
            }
        out_x = [xs[0]]
        out_y = [ys[0]]
        bucket_size = (n - 2) / (threshold - 2)
        a = 0
        for i in range(threshold - 2):
            avg_start = int((i + 1) * bucket_size) + 1
            avg_end = min(n, int((i + 2) * bucket_size) + 1)
            avg_len = max(1, avg_end - avg_start)
            avg_x = sum(xs[avg_start:avg_end]) / avg_len
            avg_y = sum(ys[avg_start:avg_end]) / avg_len

            range_offs = int(i * bucket_size) + 1
            range_to = max(range_offs + 1, min(n - 1, int((i + 1) * bucket_size) + 1))
            ax, ay = xs[a], ys[a]
            max_area = -1.0
            next_a = range_offs
            for j in range(range_offs, range_to):
                area = abs((ax - avg_x) * (ys[j] - ay) - (ax - xs[j]) * (avg_y - ay)) * 0.5
                if area > max_area:
                    max_area = area
                    next_a = j
            out_x.append(xs[next_a])
            out_y.append(ys[next_a])
            a = next_a
        out_x.append(xs[n - 1])
        out_y.append(ys[n - 1])
        return {
            "xs": out_x,
            "ys": out_y,
            "backend": "python-native",
            "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
        }

    def format_json(self, raw: str, indent: int = 2) -> dict[str, Any]:
        started = time.perf_counter()
        try:
            parsed = json.loads(raw)
            formatted = json.dumps(parsed, indent=indent, ensure_ascii=False)
            return {
                "ok": True,
                "formatted": formatted,
                "backend": "python-native",
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
            }
        except Exception as exc:
            return {
                "ok": False,
                "error": str(exc),
                "backend": "python-native",
                "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
            }

    def filter_text_lines(
        self, text: str, pattern: str, options: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        started = time.perf_counter()
        opts = options or {}
        case_sensitive = bool(opts.get("caseSensitive", False))
        max_matches = int(opts.get("maxMatches", 1000))
        needle = pattern if case_sensitive else pattern.lower()
        matches: list[dict[str, Any]] = []
        for idx, line in enumerate(str(text).splitlines(), start=1):
            hay = line if case_sensitive else line.lower()
            if not needle or needle in hay:
                matches.append({"lineNumber": idx, "text": line})
                if len(matches) >= max_matches:
                    break
        return {
            "matches": matches,
            "backend": "python-native",
            "durationMs": round((time.perf_counter() - started) * 1000.0, 3),
        }

    getBackendInfo = get_backend_info
    fuzzySearch = fuzzy_search
    lttbDownsample = lttb_downsample
    formatJson = format_json
    filterTextLines = filter_text_lines


class NativeAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge
        self.tasks = NativeTasksAPI(bridge)
        self.render = NativeRenderAPI(bridge)
        self.compute = NativeComputeAPI()

    def get_info(self) -> dict[str, Any]:
        return {
            "available": True,
            "version": "1.0.0",
            "os": sys.platform,
            "arch": _platform.machine(),
            "crates": ["python-sdk-host", "sqlite3"],
        }

    getInfo = get_info


# ============================================================================
# 12. Local SQLite3 Database Namespace (`obox.db`)
# ============================================================================


class OboxDatabaseHandle:
    def __init__(
        self,
        bridge: _HostBridge,
        extension_id: str,
        db_name: str,
        db_path: str,
    ):
        self._bridge = bridge
        self.extension_id = self.extensionId = extension_id
        self.db_name = self.dbName = db_name
        self.db_path = self.dbPath = db_path
        self.engine = "python-sqlite3"

    def _conn(self) -> sqlite3.Connection:
        conn = self._bridge.db_connections.get(self.db_path)
        if conn is None:
            parent = os.path.dirname(self.db_path)
            if parent:
                os.makedirs(parent, exist_ok=True)
            conn = sqlite3.connect(self.db_path)
            conn.row_factory = sqlite3.Row
            conn.executescript(
                "PRAGMA journal_mode = WAL;"
                "PRAGMA foreign_keys = ON;"
                "PRAGMA busy_timeout = 5000;"
                "PRAGMA cache_size = -1024;"
                "PRAGMA mmap_size = 0;"
                "PRAGMA temp_store = FILE;"
                "PRAGMA journal_size_limit = 4194304;"
            )
            self._bridge.db_connections[self.db_path] = conn
        return conn

    def exec(self, sql: str) -> dict[str, Any]:
        conn = self._conn()
        conn.executescript(sql)
        conn.commit()
        conn.execute("PRAGMA shrink_memory;")
        return {"ok": True}

    def run(self, sql: str, params: list[Any] | tuple[Any, ...] | None = None) -> dict[str, Any]:
        conn = self._conn()
        cur = conn.execute(sql, list(params or []))
        conn.commit()
        changes = cur.rowcount if cur.rowcount is not None and cur.rowcount >= 0 else 0
        last_id = cur.lastrowid or 0
        cur.close()
        conn.execute("PRAGMA shrink_memory;")
        return {"ok": True, "changes": changes, "lastInsertRowid": last_id}

    def query(
        self, sql: str, params: list[Any] | tuple[Any, ...] | None = None
    ) -> list[dict[str, Any]]:
        conn = self._conn()
        cur = conn.execute(sql, list(params or []))
        rows = [dict(r) for r in cur.fetchall()]
        cur.close()
        conn.execute("PRAGMA shrink_memory;")
        return rows

    def get(
        self, sql: str, params: list[Any] | tuple[Any, ...] | None = None
    ) -> dict[str, Any] | None:
        rows = self.query(sql, params)
        return rows[0] if rows else None

    def close(self) -> dict[str, Any]:
        conn = self._bridge.db_connections.pop(self.db_path, None)
        if conn is not None:
            try:
                conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
                conn.execute("PRAGMA shrink_memory;")
            except Exception:
                pass
            conn.close()
            return {"ok": True}
        return {"ok": False}


class DbAPI:
    def __init__(self, snapshot: dict[str, Any], bridge: _HostBridge):
        self._bridge = bridge
        self._default_dir = str(
            snapshot.get("extensionPath") or snapshot.get("globalStoragePath") or ""
        )

    def _resolve_db_path(self, extension_id: str, db_name: str | None) -> str:
        base_dir = self._default_dir
        if not base_dir:
            user_ext = str(self._bridge.snapshot.get("userExtensionsPath") or "")
            if user_ext:
                base_dir = os.path.join(user_ext, extension_id)
        if not base_dir:
            raise RuntimeError("Extension directory is not configured for local SQLite storage")
        safe_name = _sanitize_db_name(db_name)
        already_data = os.path.basename(os.path.normpath(base_dir)).lower() == "data"
        data_dir = base_dir if already_data else os.path.join(base_dir, "data")
        os.makedirs(data_dir, exist_ok=True)
        db_path = os.path.join(data_dir, safe_name)
        if not already_data:
            legacy_path = os.path.join(base_dir, safe_name)
            if os.path.exists(legacy_path) and not os.path.exists(db_path):
                try:
                    os.replace(legacy_path, db_path)
                    for suffix in ("-wal", "-shm"):
                        legacy_sc = legacy_path + suffix
                        next_sc = db_path + suffix
                        if os.path.exists(legacy_sc) and not os.path.exists(next_sc):
                            try:
                                os.replace(legacy_sc, next_sc)
                            except OSError:
                                pass
                except OSError:
                    pass
        return db_path

    def open(self, extension_id: str, db_name: str = "data.db") -> OboxDatabaseHandle:
        safe_name = _sanitize_db_name(db_name)
        db_path = self._resolve_db_path(extension_id, safe_name)
        handle = OboxDatabaseHandle(self._bridge, extension_id, safe_name, db_path)
        handle._conn()
        return handle

    def exec(self, extension_id: str, sql: str, db_name: str = "data.db") -> dict[str, Any]:
        return self.open(extension_id, db_name).exec(sql)

    def run(
        self,
        extension_id: str,
        sql: str,
        params: list[Any] | tuple[Any, ...] | None = None,
        db_name: str = "data.db",
    ) -> dict[str, Any]:
        return self.open(extension_id, db_name).run(sql, params)

    def query(
        self,
        extension_id: str,
        sql: str,
        params: list[Any] | tuple[Any, ...] | None = None,
        db_name: str = "data.db",
    ) -> list[dict[str, Any]]:
        return self.open(extension_id, db_name).query(sql, params)

    def get(
        self,
        extension_id: str,
        sql: str,
        params: list[Any] | tuple[Any, ...] | None = None,
        db_name: str = "data.db",
    ) -> dict[str, Any] | None:
        return self.open(extension_id, db_name).get(sql, params)

    def close(self, extension_id: str, db_name: str = "data.db") -> dict[str, Any]:
        safe_name = _sanitize_db_name(db_name)
        db_path = self._resolve_db_path(extension_id, safe_name)
        return OboxDatabaseHandle(self._bridge, extension_id, safe_name, db_path).close()


# ============================================================================
# Top-level OboxAPI (100% parity with all 13 @obox/api namespaces & enums)
# ============================================================================


class OboxAPI:
    """Top-level OboxAPI matching TypeScript/JavaScript `@obox/api` 1:1."""

    def __init__(self, snapshot: dict[str, Any], bridge: _HostBridge):
        self.version = "1.0.0"
        self.commands = CommandsAPI(bridge)
        self.window = WindowAPI(snapshot, bridge)
        self.workspace = WorkspaceAPI(snapshot, bridge)
        self.extensions = ExtensionsAPI(snapshot, bridge)
        self.env = EnvAPI(snapshot, bridge)
        self.l10n = OboxL10n(
            str(snapshot.get("locale") or "en-US"),
            dict(snapshot.get("l10nBundle") or {}),
        )
        self.apps = AppsAPI(snapshot, bridge)
        self.themes = ThemesAPI(snapshot, bridge)
        self.search = SearchAPI(bridge)
        self.keybindings = KeybindingsAPI(bridge)
        self.tray = TrayAPI(bridge)
        self.python = PythonAPI(bridge)
        self.net = NetAPI(bridge)
        self.ai = AiAPI(bridge)
        self.debug = DebugAPI(bridge)
        self.native = NativeAPI(bridge)
        self.db = DbAPI(snapshot, bridge)

        # Expose enums directly on OboxAPI just like @obox/api
        self.StatusBarAlignment = StatusBarAlignment
        self.ColorThemeKind = ColorThemeKind
        self.ProgressLocation = ProgressLocation
        self.ExtensionMode = ExtensionMode
        self.ViewColumn = ViewColumn
        self.ConfigurationTarget = ConfigurationTarget
        self.LogLevel = LogLevel
