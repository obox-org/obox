/**
 * obox — Security, Permissions & Node Extension Sandbox IPC Handlers
 */

import type { RegisterIpcDeps } from './types';
import { asRecord } from './types';
import type {
  PermissionGroup,
  PermissionMode,
  PermissionRiskLevel,
} from '../system/permissionManager';
import type { NodeSandboxActivatePayload } from '../sandbox/nodeExtensionSandbox';

export function registerSecurityIpcHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain, permissionManager, nodeSandbox } = deps;

  if (permissionManager) {
    ipcMain.handle('permissions:list-definitions', () =>
      permissionManager.listPermissionDefinitions(),
    );

    ipcMain.handle('permissions:list-all', (_event, knownExtensionIds) =>
      permissionManager.listAllExtensionPermissions(
        Array.isArray(knownExtensionIds) ? (knownExtensionIds as string[]) : undefined,
      ),
    );

    ipcMain.handle('permissions:get-extension', (_event, extensionId) =>
      permissionManager.getExtensionPermissions(String(extensionId ?? '')),
    );

    ipcMain.handle('permissions:set', (_event, rawPayload) => {
      const payload = asRecord<{
        extensionId: string;
        permission: string;
        mode: PermissionMode;
      }>(rawPayload);
      return permissionManager.setExtensionPermission(
        String(payload.extensionId ?? ''),
        String(payload.permission ?? ''),
        payload.mode ?? 'ask',
      );
    });

    ipcMain.handle('permissions:reset', (_event, extensionId) =>
      permissionManager.resetExtensionPermissions(String(extensionId ?? '')),
    );

    ipcMain.handle('permissions:register', (_event, rawPayload) => {
      const payload = asRecord<{
        extensionId: string;
        definition: {
          id: string;
          name: string;
          nameZh?: string;
          description?: string;
          descriptionZh?: string;
          group?: PermissionGroup;
          risk?: PermissionRiskLevel;
          defaultMode?: PermissionMode;
        };
      }>(rawPayload);
      return permissionManager.registerPermission(
        String(payload.extensionId ?? ''),
        payload.definition ?? { id: '', name: '' },
      );
    });

    ipcMain.handle('permissions:sync-manifest', (_event, rawPayload) => {
      const payload = asRecord<{
        extensionId: string;
        extensionName?: string;
        runtime?: 'js' | 'rust' | 'python' | 'theme';
        permissions?: string[];
        customPermissions?: Array<{
          id: string;
          name: string;
          nameZh?: string;
          description?: string;
          descriptionZh?: string;
          risk?: PermissionRiskLevel;
        }>;
      }>(rawPayload);
      permissionManager.syncExtensionManifestPermissions({
        extensionId: String(payload.extensionId ?? ''),
        extensionName: payload.extensionName,
        runtime: payload.runtime,
        permissions: payload.permissions,
        customPermissions: payload.customPermissions,
      });
      return true;
    });

    ipcMain.handle('permissions:check', (_event, rawPayload) => {
      const payload = asRecord<{ extensionId: string; permission: string }>(rawPayload);
      return permissionManager.checkPermission(
        String(payload.extensionId ?? ''),
        String(payload.permission ?? ''),
      );
    });

    ipcMain.handle('permissions:request', (_event, rawPayload) => {
      const payload = asRecord<{
        extensionId: string;
        permission: string;
        rationale?: string;
        target?: string;
      }>(rawPayload);
      return permissionManager.requestPermission(
        String(payload.extensionId ?? ''),
        String(payload.permission ?? ''),
        {
          rationale: payload.rationale,
          target: payload.target,
        },
      );
    });

    ipcMain.handle('permissions:request-many', (_event, rawPayload) => {
      const payload = asRecord<{
        extensionId: string;
        permissions: string[];
        rationale?: string;
      }>(rawPayload);
      return permissionManager.requestPermissions(
        String(payload.extensionId ?? ''),
        Array.isArray(payload.permissions) ? payload.permissions : [],
        { rationale: payload.rationale },
      );
    });

    ipcMain.handle('permissions:should-show-rationale', (_event, rawPayload) => {
      const payload = asRecord<{ extensionId: string; permission: string }>(rawPayload);
      return permissionManager.shouldShowRequestPermissionRationale(
        String(payload.extensionId ?? ''),
        String(payload.permission ?? ''),
      );
    });

    ipcMain.handle('permissions:get-audit-log', (_event, extensionId) =>
      permissionManager.getAuditLog(typeof extensionId === 'string' ? extensionId : undefined),
    );
  }

  if (nodeSandbox) {
    ipcMain.handle('sandbox-ext:activate', (_event, rawPayload) =>
      nodeSandbox.activate(asRecord<NodeSandboxActivatePayload>(rawPayload) as NodeSandboxActivatePayload),
    );

    ipcMain.handle('sandbox-ext:invoke-command', (_event, rawPayload) => {
      const payload = asRecord<{
        extensionId: string;
        commandId: string;
        args?: unknown[];
        settings?: Record<string, unknown>;
      }>(rawPayload);
      return nodeSandbox.invokeCommand(
        String(payload.extensionId ?? ''),
        String(payload.commandId ?? ''),
        Array.isArray(payload.args) ? payload.args : [],
        payload.settings && typeof payload.settings === 'object' ? payload.settings : undefined,
      );
    });

    ipcMain.handle('sandbox-ext:deactivate', (_event, extensionId) =>
      nodeSandbox.deactivate(String(extensionId ?? '')).then(() => true),
    );

    ipcMain.handle('sandbox-ext:list', () => nodeSandbox.listActive());
  }
}
