import { Disposable } from '../primitives/Disposable';
import type { OboxHostBridge } from '../runtime/hostBridge';
import {
  OBOX_PERMISSIONS,
  type CustomPermissionRegistration,
  type OboxPermissionsAPI,
  type PermissionMode,
  type PermissionRequestOptions,
} from '../types/permissions';

export function createScopedPermissionsApi(
  electronBridge: OboxHostBridge['electronBridge'],
  defaultExtensionId?: string,
): OboxPermissionsAPI {
  const resolveExtId = (explicitId?: string): string => {
    const id = (explicitId ?? defaultExtensionId ?? '').trim();
    if (!id) {
      throw new Error('Extension identity is required for obox.permissions API calls.');
    }
    return id;
  };

  return {
    PERMISSIONS: OBOX_PERMISSIONS,
    registerPermission: (definition: CustomPermissionRegistration, extensionId?: string) =>
      electronBridge.permissionsRegister({
        extensionId: resolveExtId(extensionId),
        definition,
      }),
    checkPermission: (permission: string, extensionId?: string) =>
      electronBridge.permissionsCheck({
        extensionId: resolveExtId(extensionId),
        permission,
      }),
    requestPermission: (
      permission: string,
      options?: PermissionRequestOptions,
      extensionId?: string,
    ) =>
      electronBridge.permissionsRequest({
        extensionId: resolveExtId(extensionId),
        permission,
        rationale: options?.rationale,
        target: options?.target,
      }),
    requestPermissions: (
      permissions: string[],
      options?: { rationale?: string },
      extensionId?: string,
    ) =>
      electronBridge.permissionsRequestMany({
        extensionId: resolveExtId(extensionId),
        permissions,
        rationale: options?.rationale,
      }),
    shouldShowRequestPermissionRationale: (permission: string, extensionId?: string) =>
      electronBridge.permissionsShouldShowRationale({
        extensionId: resolveExtId(extensionId),
        permission,
      }),
    getGrantedPermissions: async (extensionId?: string) => {
      const snap = await electronBridge.permissionsGetExtension(resolveExtId(extensionId));
      return Object.entries(snap.effective ?? {})
        .filter(([, entry]) => entry.status === 'granted')
        .map(([permId]) => permId);
    },
    getExtensionPermissions: (extensionId?: string) =>
      electronBridge.permissionsGetExtension(resolveExtId(extensionId)),
    listDefinitions: () => electronBridge.permissionsListDefinitions(),
    listAll: (knownExtensionIds?: string[]) =>
      electronBridge.permissionsListAll(knownExtensionIds),
    setPermission: (extensionId: string, permission: string, mode: PermissionMode) =>
      electronBridge.permissionsSet({ extensionId, permission, mode }),
    resetPermissions: (extensionId: string) => electronBridge.permissionsReset(extensionId),
    getAuditLog: (extensionId?: string) => electronBridge.permissionsGetAuditLog(extensionId),
    onDidChangePermissions: (listener) => {
      const unsub = electronBridge.onPermissionsChanged(listener);
      return new Disposable(unsub);
    },
  };
}

export function createPermissionsNamespace(host: OboxHostBridge) {
  return {
    permissions: createScopedPermissionsApi(host.electronBridge),
  };
}
