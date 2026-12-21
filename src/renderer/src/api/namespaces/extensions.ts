import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { ExtensionInfo, OboxExtensionsAPI } from '../types';

export function createExtensionsNamespace(host: OboxHostBridge) {
  const extEmitter = new EventEmitter<void>();

  const extensions: OboxExtensionsAPI = {
    get all() {
      return host.getExtensionsInfo();
    },
    getExtension<T = unknown>(extensionId: string): ExtensionInfo<T> | undefined {
      return host.getExtensionsInfo().find((e) => e.id === extensionId) as
        | ExtensionInfo<T>
        | undefined;
    },
    onDidChange: extEmitter.event,
    rescan: () => host.rescanExtensions(),
  };

  return {
    extensions,
    fireExtensionsChanged: () => extEmitter.fire(),
  };
}
