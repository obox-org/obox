import type {
  CustomPermissionRegisterPayload,
  ExtensionPermissionSnapshot,
  PermissionAuditLogItem,
  PermissionCheckOutcome,
  PermissionDefinitionItem,
  PermissionGroupValue,
  PermissionModeValue,
  PermissionRequestOutcome,
  PermissionRiskValue,
} from '../../../../preload/index.d';
import type { DisposableLike } from './common';

export const OBOX_PERMISSIONS = {
  FS_READ: 'obox.permission.FS_READ',
  FS_WRITE: 'obox.permission.FS_WRITE',
  NET_ACCESS: 'obox.permission.NET_ACCESS',
  NET_LOCAL: 'obox.permission.NET_LOCAL',
  SSH_SFTP: 'obox.permission.SSH_SFTP',
  AI_CHAT: 'obox.permission.AI_CHAT',
  PYTHON_EXEC: 'obox.permission.PYTHON_EXEC',
  PYTHON_PIP: 'obox.permission.PYTHON_PIP',
  NATIVE_EXEC: 'obox.permission.NATIVE_EXEC',
  CLIPBOARD_READ: 'obox.permission.CLIPBOARD_READ',
  CLIPBOARD_WRITE: 'obox.permission.CLIPBOARD_WRITE',
  SCREEN_CAPTURE: 'obox.permission.SCREEN_CAPTURE',
  SHELL_OPEN: 'obox.permission.SHELL_OPEN',
  WINDOW_CUSTOMIZE: 'obox.permission.WINDOW_CUSTOMIZE',
  NOTIFICATIONS: 'obox.permission.NOTIFICATIONS',
} as const;

export type BuiltInPermissionId = (typeof OBOX_PERMISSIONS)[keyof typeof OBOX_PERMISSIONS];
export type PermissionMode = PermissionModeValue;
export type PermissionRiskLevel = PermissionRiskValue;
export type PermissionGroup = PermissionGroupValue;
export type PermissionDefinition = PermissionDefinitionItem;
export type CustomPermissionRegistration = CustomPermissionRegisterPayload;
export type PermissionCheckResult = PermissionCheckOutcome;
export type PermissionRequestResult = PermissionRequestOutcome;
export type PermissionAuditEntry = PermissionAuditLogItem;
export type { ExtensionPermissionSnapshot };

export interface PermissionRequestOptions {
  rationale?: string;
  target?: string;
}

export interface OboxPermissionsAPI {
  readonly PERMISSIONS: typeof OBOX_PERMISSIONS;
  registerPermission(
    definition: CustomPermissionRegistration,
    extensionId?: string,
  ): Promise<{ ok: boolean; definition?: PermissionDefinition; error?: string }>;
  checkPermission(permission: string, extensionId?: string): Promise<PermissionCheckResult>;
  requestPermission(
    permission: string,
    options?: PermissionRequestOptions,
    extensionId?: string,
  ): Promise<PermissionRequestResult>;
  requestPermissions(
    permissions: string[],
    options?: { rationale?: string },
    extensionId?: string,
  ): Promise<Record<string, PermissionRequestResult>>;
  shouldShowRequestPermissionRationale(permission: string, extensionId?: string): Promise<boolean>;
  getGrantedPermissions(extensionId?: string): Promise<string[]>;
  getExtensionPermissions(extensionId?: string): Promise<ExtensionPermissionSnapshot>;
  listDefinitions(): Promise<PermissionDefinition[]>;
  listAll(knownExtensionIds?: string[]): Promise<ExtensionPermissionSnapshot[]>;
  setPermission(
    extensionId: string,
    permission: string,
    mode: PermissionMode,
  ): Promise<ExtensionPermissionSnapshot | null>;
  resetPermissions(extensionId: string): Promise<ExtensionPermissionSnapshot | null>;
  getAuditLog(extensionId?: string): Promise<PermissionAuditEntry[]>;
  onDidChangePermissions(
    listener: (payload: { extensionId?: string; permission?: string }) => void,
  ): DisposableLike;
}
