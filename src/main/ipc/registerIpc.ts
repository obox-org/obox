import { registerDbIpcHandlers } from './dbIpc';
import { registerExtensionsIpcHandlers } from './extensionsIpc';
import { registerNativeIpcHandlers } from './nativeIpc';
import { registerSecurityIpcHandlers } from './securityIpc';
import { registerShortcutsAndTrayIpcHandlers } from './shortcutsTrayIpc';
import { registerSystemIpcHandlers } from './systemIpc';
import type { RegisterIpcDeps } from './types';
import { registerWebServerIpcHandlers } from './webServerIpc';
import { registerWindowIpcHandlers } from './windowIpc';

export type { ExtensionScanBundle, RegisterIpcDeps } from './types';

export function registerAllIpcHandlers(deps: RegisterIpcDeps): void {
  registerWindowIpcHandlers(deps);
  registerSystemIpcHandlers(deps);
  registerExtensionsIpcHandlers(deps);
  registerNativeIpcHandlers(deps);
  registerDbIpcHandlers(deps);
  registerWebServerIpcHandlers(deps);
  registerShortcutsAndTrayIpcHandlers(deps);
  registerSecurityIpcHandlers(deps);
}
