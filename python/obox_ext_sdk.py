"""
obox Extension SDK for Python (Nuitka compiled `.pyd` / `.so` extensions).

Provides an ExtensionContext + OboxAPI interface matching TypeScript/JavaScript extensions 1:1.
Both camelCase (TS/JS style) and snake_case (Pythonic style) attributes/methods are supported.

Every Python extension (`src/index.py` or `index.py`, compiled with Nuitka to `index.pyd` / `index.so`)
MUST export both top-level `activate(context, obox)` and `deactivate()` functions:

    def activate(context, obox):
        context.logger.info("Python Nuitka extension activated!")

        def hello(*args):
            obox.window.show_information_message("Hello from Python (Nuitka)!")
            return {"ok": True, "args": list(args)}

        disposable = obox.commands.register_command("myPyExt.hello", hello)
        context.subscriptions.append(disposable)
        return {"ready": True}

    def deactivate():
        pass
"""

from __future__ import annotations

import json
import os
from typing import Any, Callable


class Disposable:
    def __init__(self, on_dispose: Callable[[], None] | None = None, kind: str = "custom", item_id: str = ""):
        self._on_dispose = on_dispose
        self._disposed = False
        self.kind = kind
        self.id = item_id

    def dispose(self) -> None:
        if not self._disposed:
            self._disposed = True
            if self._on_dispose is not None:
                self._on_dispose()


class _HostBridge:
    """Collects host RPC calls during activate/invoke/deactivate and syncs snapshot state."""

    def __init__(self, snapshot: dict[str, Any]):
        self.snapshot = snapshot
        self.global_state_data: dict[str, Any] = dict(snapshot.get("globalState") or {})
        self.secrets_data: dict[str, str] = dict(snapshot.get("secrets") or {})
        self.settings_data: dict[str, Any] = dict(snapshot.get("settings") or {})
        self.registered_commands: list[str] = []
        self.command_handlers: dict[str, Callable[..., Any]] = {}
        self.host_calls: list[dict[str, str]] = []

    def reset_turn(self, fresh_snapshot: dict[str, Any] | None = None) -> None:
        if fresh_snapshot:
            self.snapshot = fresh_snapshot
            self.global_state_data = dict(fresh_snapshot.get("globalState") or {})
            self.secrets_data = dict(fresh_snapshot.get("secrets") or {})
            self.settings_data = dict(fresh_snapshot.get("settings") or {})
        self.host_calls = []

    def record_call(self, method: str, params: dict[str, Any]) -> None:
        self.host_calls.append({"method": method, "paramsJson": json.dumps(params, ensure_ascii=False)})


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

    setKeysForSync = set_keys_for_sync


class SecretStorage:
    def __init__(self, extension_id: str, bridge: _HostBridge):
        self._extension_id = extension_id
        self._bridge = bridge

    def get(self, key: str) -> str | None:
        return self._bridge.secrets_data.get(key)

    def store(self, key: str, value: str) -> None:
        self._bridge.secrets_data[key] = str(value)
        self._bridge.record_call(
            "context.secrets.store",
            {"extensionId": self._extension_id, "key": key, "value": str(value)},
        )

    def delete(self, key: str) -> None:
        self._bridge.secrets_data.pop(key, None)
        self._bridge.record_call(
            "context.secrets.delete",
            {"extensionId": self._extension_id, "key": key},
        )


class ExtensionLogger:
    def __init__(self, extension_id: str, bridge: _HostBridge):
        self._extension_id = extension_id
        self._bridge = bridge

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

    def t(self, message: str, *args: Any, **kwargs: Any) -> str:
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

        self.extension_id = self.extensionId = ext_id
        self.extension_name = self.extensionName = ext_name
        self.author = author
        self.is_system = self.isSystem = is_system
        self.extension_path = self.extensionPath = ext_path
        self.global_storage_path = self.globalStoragePath = storage_path
        self.log_path = self.logPath = log_path
        self.subscriptions: list[Disposable] = []
        self.global_state = self.globalState = GlobalMemento(ext_id, bridge)
        self.secrets = SecretStorage(ext_id, bridge)
        self.l10n = OboxL10n(locale, l10n_bundle)
        self.logger = ExtensionLogger(ext_id, bridge)

    def as_absolute_path(self, relative_path: str) -> str:
        return os.path.normpath(os.path.join(self.extension_path, relative_path))

    asAbsolutePath = as_absolute_path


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

        return Disposable(_cleanup, kind="command", item_id=command)

    def execute_command(self, command: str, *args: Any) -> None:
        self._bridge.record_call(
            "commands.executeCommand",
            {"command": command, "args": list(args)},
        )

    registerCommand = register_command
    executeCommand = execute_command


class WindowAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge

    def show_information_message(self, message: str) -> None:
        self._bridge.record_call("window.showInformationMessage", {"message": str(message)})

    def show_warning_message(self, message: str) -> None:
        self._bridge.record_call("window.showWarningMessage", {"message": str(message)})

    def show_error_message(self, message: str) -> None:
        self._bridge.record_call("window.showErrorMessage", {"message": str(message)})

    def set_status_bar_message(self, item_id: str, text: str, tooltip: str | None = None) -> None:
        self._bridge.record_call(
            "window.upsertStatusBarItem",
            {"id": str(item_id), "text": str(text), "tooltip": tooltip},
        )

    showInformationMessage = show_information_message
    showWarningMessage = show_warning_message
    showErrorMessage = show_error_message
    setStatusBarMessage = set_status_bar_message


class WorkspaceAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge

    def get_configuration(self, key: str | None = None, default: Any = None) -> Any:
        if key is None:
            return dict(self._bridge.settings_data)
        return self._bridge.settings_data.get(key, default)

    def update_configuration(self, key: str, value: Any) -> None:
        self._bridge.settings_data[key] = value
        self._bridge.record_call("workspace.updateConfiguration", {"key": key, "value": value})

    getConfiguration = get_configuration
    updateConfiguration = update_configuration


class EnvAPI:
    def __init__(self, snapshot: dict[str, Any], bridge: _HostBridge):
        self._bridge = bridge
        self.app_name = self.appName = "obox"
        self.language = str(snapshot.get("locale") or "en-US")
        self.platform = str(snapshot.get("platform") or os.name)
        self.arch = str(snapshot.get("arch") or "")
        self.is_electron = self.isElectron = True

    def open_external(self, uri: str) -> None:
        self._bridge.record_call("env.openExternal", {"url": str(uri)})

    def open_path(self, target_path: str) -> None:
        self._bridge.record_call("env.openPath", {"path": str(target_path)})

    def show_item_in_folder(self, target_path: str) -> None:
        self._bridge.record_call("env.showItemInFolder", {"path": str(target_path)})

    openExternal = open_external
    openPath = open_path
    showItemInFolder = show_item_in_folder


class AppsAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge

    def open(self, app_id: str, mode: str | None = None) -> None:
        self._bridge.record_call("apps.open", {"appId": str(app_id), "mode": mode})


class ThemesAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge

    def set_theme(self, theme_id: str) -> None:
        self._bridge.record_call("themes.setTheme", {"themeId": str(theme_id)})

    setTheme = set_theme


class SearchAPI:
    def __init__(self, bridge: _HostBridge):
        self._bridge = bridge

    def register_search_provider(self, provider: dict[str, Any]) -> Disposable:
        provider_id = str(provider.get("id") or "")
        self._bridge.record_call("search.registerSearchProvider", dict(provider))
        return Disposable(kind="searchProvider", item_id=provider_id)

    registerSearchProvider = register_search_provider


class OboxAPI:
    """Top-level OboxAPI matching TypeScript/JavaScript namespaces."""

    def __init__(self, snapshot: dict[str, Any], bridge: _HostBridge):
        self.version = "1.0.0"
        self.commands = CommandsAPI(bridge)
        self.window = WindowAPI(bridge)
        self.workspace = WorkspaceAPI(bridge)
        self.env = EnvAPI(snapshot, bridge)
        self.l10n = OboxL10n(
            str(snapshot.get("locale") or "en-US"),
            dict(snapshot.get("l10nBundle") or {}),
        )
        self.apps = AppsAPI(bridge)
        self.themes = ThemesAPI(bridge)
        self.search = SearchAPI(bridge)
