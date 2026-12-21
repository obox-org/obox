import type { AppLaunchMode } from '../../core/types';
import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxAppsAPI } from '../types';

export function createAppsNamespace(host: OboxHostBridge) {
  const appsEmitter = new EventEmitter<void>();

  const apps: OboxAppsAPI = {
    getAll: () => host.getRegisteredApps(),
    open: async (appId: string, mode?: AppLaunchMode) => {
      host.openApp(appId, mode);
    },
    pin: (appId: string) => host.pinApp(appId),
    unpin: (appId: string) => host.unpinApp(appId),
    onDidChangeApps: appsEmitter.event,
  };

  return {
    apps,
    fireAppsChanged: () => appsEmitter.fire(),
  };
}
