/**
 * obox — iOS / Android-Style Runtime Permission Manager
 *
 * Security model:
 *   - Implicitly permitted WITHOUT prompting:
 *       1. Extension's own installation directory (`<extDir>`, including `storage/` & `data/`)
 *       2. Extension's own dedicated storage directory (`<oboxHome>/storage/<extensionId>`)
 *   - Every sensitive capability outside that boundary requires an explicit permission grant:
 *       - `'allow_always'`      : Persisted across sessions in `<oboxHome>/permissions.json`
 *       - `'allow_while_using'` : Granted for the current app session only (cleared on restart)
 *       - `'allow_once'`        : Granted for a single invocation only (never cached)
 *       - `'ask'`               : Prompts the user interactively on demand (default for third-party extensions)
 *       - `'deny'`              : Explicitly denied until changed in Settings → Permissions
 *   - Android-style dynamic registration: extensions may declare permissions in `manifest.json`
 *     AND register custom permissions at runtime via `obox.permissions.registerPermission(...)`.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { ElectronBrowserWindow, ElectronModule } from '../types';

export type PermissionMode =
  | 'allow_always'
  | 'allow_while_using'
  | 'allow_once'
  | 'ask'
  | 'deny';

export type PermissionGrantStatus = 'granted' | 'denied' | 'prompt';

export type PermissionRiskLevel = 'low' | 'medium' | 'high' | 'critical';

export type PermissionGroup =
  | 'filesystem'
  | 'network'
  | 'compute'
  | 'system'
  | 'window'
  | 'custom';

export interface PermissionDefinition {
  id: string;
  name: string;
  nameZh: string;
  description: string;
  descriptionZh: string;
  group: PermissionGroup;
  risk: PermissionRiskLevel;
  defaultMode: PermissionMode;
  builtIn: boolean;
  ownerExtensionId?: string;
}

export interface PermissionCheckResult {
  permission: string;
  status: PermissionGrantStatus;
  mode: PermissionMode;
  granted: boolean;
  implicit?: boolean;
  rationale?: string;
}

export interface PermissionRequestResult extends PermissionCheckResult {
  prompted: boolean;
  decision?: 'allow_always' | 'allow_while_using' | 'allow_once' | 'deny';
}

export interface ExtensionPermissionRecord {
  extensionId: string;
  extensionName?: string;
  runtime?: 'js' | 'rust' | 'python' | 'theme';
  isSystem: boolean;
  declaredPermissions: string[];
  /** Persistent user-configured modes (`allow_always`, `ask`, `deny`) */
  persistedModes: Record<string, PermissionMode>;
  /** Session-only `allow_while_using` grants */
  sessionModes: Record<string, PermissionMode>;
  /** Effective computed state per known/declared permission */
  effective: Record<
    string,
    {
      mode: PermissionMode;
      status: PermissionGrantStatus;
      declared: boolean;
      lastRequestedAt?: number;
      lastTarget?: string;
      deniedCount: number;
    }
  >;
}

export interface PermissionAuditEntry {
  id: string;
  timestamp: number;
  extensionId: string;
  permission: string;
  action: 'check' | 'request' | 'enforce' | 'set' | 'reset' | 'register';
  allowed: boolean;
  mode: PermissionMode;
  prompted?: boolean;
  target?: string;
  reason?: string;
}

export interface PermissionManagerDeps {
  dialog: ElectronModule['dialog'];
  getMainWindow: () => ElectronBrowserWindow | null;
  getOboxHomeDir: () => string;
  onPermissionsChanged?: (payload: { extensionId?: string; permission?: string }) => void;
}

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

export const BUILT_IN_PERMISSIONS: readonly PermissionDefinition[] = [
  {
    id: OBOX_PERMISSIONS.FS_READ,
    name: 'Read External Files',
    nameZh: '读取扩展外部文件',
    description:
      'Read files and folders outside the extension directory and its storage folder.',
    descriptionZh: '读取扩展自身安装目录和存储目录以外的本地文件或文件夹。',
    group: 'filesystem',
    risk: 'high',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.FS_WRITE,
    name: 'Modify External Files',
    nameZh: '修改扩展外部文件',
    description:
      'Create, edit, or delete files and folders outside the extension directory and its storage folder.',
    descriptionZh: '在扩展自身目录和存储目录以外创建、写入或删除本地文件与目录。',
    group: 'filesystem',
    risk: 'critical',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.NET_ACCESS,
    name: 'Outbound Network Access',
    nameZh: '访问外部网络',
    description: 'Send HTTP/HTTPS requests to external servers via the obox network proxy.',
    descriptionZh: '通过 obox 代理层向外部服务器发起 HTTP/HTTPS 网络请求。',
    group: 'network',
    risk: 'medium',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.NET_LOCAL,
    name: 'Local & LAN Network Access',
    nameZh: '访问本机及局域网地址',
    description:
      'Connect to localhost or private LAN addresses (excluding obox internal bridge ports).',
    descriptionZh: '访问本机回环或内网/局域网服务（obox 内部通信端口始终强制隔离禁止）。',
    group: 'network',
    risk: 'high',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.SSH_SFTP,
    name: 'SSH / SFTP Remote Access',
    nameZh: 'SSH / SFTP 远程文件访问',
    description: 'Connect to remote servers over SSH/SFTP and browse or select remote files.',
    descriptionZh: '通过 SSH/SFTP 连接远程主机并浏览、选择远程文件或目录。',
    group: 'network',
    risk: 'high',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.AI_CHAT,
    name: 'AI Model Invocation',
    nameZh: '调用全局 AI 模型',
    description: 'Send single-turn prompts to the configured AI provider via the host proxy.',
    descriptionZh: '通过宿主代理调用全局配置的 AI 模型（扩展不会获取真实 API Key）。',
    group: 'compute',
    risk: 'medium',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.PYTHON_EXEC,
    name: 'Python 3.14t Runtime',
    nameZh: '执行内置 Python 代码',
    description: 'Execute Python scripts or compiled .pyd/.so modules inside the sandboxed runtime.',
    descriptionZh: '在受审计钩子约束的内置 Python 3.14t 运行时中执行脚本或模块。',
    group: 'compute',
    risk: 'high',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.PYTHON_PIP,
    name: 'Python Package Management',
    nameZh: '管理 Python 依赖包 (pip)',
    description: 'Install or uninstall Python packages in the embedded Python 3.14t environment.',
    descriptionZh: '向内置 Python 3.14t 环境安装或卸载第三方 pip 依赖包。',
    group: 'compute',
    risk: 'critical',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.NATIVE_EXEC,
    name: 'Native Rust N-API Compute & Render',
    nameZh: '调用 Rust N-API 原生能力',
    description: 'Invoke Rust background tasks, offscreen rendering, and native compute bridges.',
    descriptionZh: '调用宿主 Rust N-API 后台任务队列与离屏渲染加速能力。',
    group: 'compute',
    risk: 'medium',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.CLIPBOARD_READ,
    name: 'Read Clipboard',
    nameZh: '读取系统剪贴板',
    description: 'Read text currently stored in the system clipboard.',
    descriptionZh: '读取当前系统剪贴板中的文本内容。',
    group: 'system',
    risk: 'medium',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.CLIPBOARD_WRITE,
    name: 'Write Clipboard',
    nameZh: '写入系统剪贴板',
    description: 'Copy text or images into the system clipboard.',
    descriptionZh: '将文本或图片写入系统剪贴板。',
    group: 'system',
    risk: 'low',
    defaultMode: 'allow_while_using',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.SCREEN_CAPTURE,
    name: 'Screen Capture & Overlay',
    nameZh: '屏幕捕获与区域录制',
    description: 'Capture desktop windows/monitors or open full-screen region selection overlays.',
    descriptionZh: '获取桌面屏幕/窗口画面或打开全屏区域选取浮层。',
    group: 'system',
    risk: 'high',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.SHELL_OPEN,
    name: 'Open External Apps & Links',
    nameZh: '打开外部链接与本机程序',
    description: 'Launch external URLs, open local files with OS default apps, or launch RDP.',
    descriptionZh: '调用系统默认程序打开外部链接、本地文件或远程桌面。',
    group: 'system',
    risk: 'high',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.WINDOW_CUSTOMIZE,
    name: 'Advanced Window Customization',
    nameZh: '窗口高级个性化控制',
    description:
      'Customize window transparency, always-on-top level, click-through, content protection, or open native windows.',
    descriptionZh: '设置窗口透明度、置顶层级、鼠标穿透、防截屏保护或打开独立系统窗口。',
    group: 'window',
    risk: 'medium',
    defaultMode: 'ask',
    builtIn: true,
  },
  {
    id: OBOX_PERMISSIONS.NOTIFICATIONS,
    name: 'Desktop Notifications',
    nameZh: '发送桌面右下角提醒',
    description: 'Display floating desktop reminder cards in the bottom-right corner.',
    descriptionZh: '在桌面右下角弹出提醒通知卡片。',
    group: 'window',
    risk: 'low',
    defaultMode: 'allow_always',
    builtIn: true,
  },
];

const VALID_PERM_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,127}$/;
const VALID_EXT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const MAX_AUDIT_ENTRIES = 200;

interface PersistedPermissionStore {
  version: 1;
  customDefinitions: PermissionDefinition[];
  extensions: Record<
    string,
    {
      extensionName?: string;
      runtime?: 'js' | 'rust' | 'python' | 'theme';
      declaredPermissions?: string[];
      modes: Record<string, PermissionMode>;
    }
  >;
}

function isSystemExtensionId(extensionId: string): boolean {
  const lower = extensionId.trim().toLowerCase();
  return (
    lower === 'obox' ||
    lower === 'host' ||
    lower.startsWith('obox.') ||
    lower.endsWith('.obox')
  );
}

function sanitizePermissionId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !VALID_PERM_ID_RE.test(trimmed)) return null;
  return trimmed;
}

function sanitizeExtensionId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('..') || !VALID_EXT_ID_RE.test(trimmed)) return null;
  return trimmed;
}

function normalizeMode(raw: unknown): PermissionMode {
  if (
    raw === 'allow_always' ||
    raw === 'allow_while_using' ||
    raw === 'allow_once' ||
    raw === 'ask' ||
    raw === 'deny'
  ) {
    return raw;
  }
  return 'ask';
}

export function createPermissionManager(deps: PermissionManagerDeps) {
  const definitions = new Map<string, PermissionDefinition>();
  for (const def of BUILT_IN_PERMISSIONS) {
    definitions.set(def.id, { ...def });
  }

  const persistedModesByExt = new Map<string, Map<string, PermissionMode>>();
  const sessionModesByExt = new Map<string, Map<string, PermissionMode>>();
  const declaredByExt = new Map<string, Set<string>>();
  const extMeta = new Map<
    string,
    { extensionName?: string; runtime?: 'js' | 'rust' | 'python' | 'theme' }
  >();
  const requestStats = new Map<
    string,
    { lastRequestedAt?: number; lastTarget?: string; deniedCount: number }
  >();
  const auditLog: PermissionAuditEntry[] = [];
  let promptChain: Promise<unknown> = Promise.resolve();
  let loadedStorePath: string | null = null;

  const getStorePath = (): string => {
    const home = deps.getOboxHomeDir();
    return path.join(path.resolve(home), 'permissions.json');
  };

  const recordAudit = (entry: Omit<PermissionAuditEntry, 'id' | 'timestamp'>) => {
    auditLog.unshift({
      ...entry,
      id: `perm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
    });
    if (auditLog.length > MAX_AUDIT_ENTRIES) {
      auditLog.length = MAX_AUDIT_ENTRIES;
    }
  };

  const ensureLoaded = () => {
    const storePath = getStorePath();
    if (loadedStorePath === storePath) return;
    loadedStorePath = storePath;
    try {
      if (!fs.existsSync(storePath)) return;
      const raw = fs.readFileSync(storePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedPermissionStore>;
      if (Array.isArray(parsed.customDefinitions)) {
        for (const item of parsed.customDefinitions) {
          const permId = sanitizePermissionId(item?.id);
          if (!permId || definitions.has(permId)) continue;
          definitions.set(permId, {
            id: permId,
            name: String(item.name || permId),
            nameZh: String(item.nameZh || item.name || permId),
            description: String(item.description || ''),
            descriptionZh: String(item.descriptionZh || item.description || ''),
            group: item.group === 'filesystem' || item.group === 'network' || item.group === 'compute' || item.group === 'system' || item.group === 'window' ? item.group : 'custom',
            risk: item.risk === 'low' || item.risk === 'medium' || item.risk === 'high' || item.risk === 'critical' ? item.risk : 'medium',
            defaultMode: normalizeMode(item.defaultMode),
            builtIn: false,
            ownerExtensionId: sanitizeExtensionId(item.ownerExtensionId) ?? undefined,
          });
        }
      }
      if (parsed.extensions && typeof parsed.extensions === 'object') {
        for (const [extId, data] of Object.entries(parsed.extensions)) {
          const safeExtId = sanitizeExtensionId(extId);
          if (!safeExtId || !data || typeof data !== 'object') continue;
          extMeta.set(safeExtId, {
            extensionName: typeof data.extensionName === 'string' ? data.extensionName : undefined,
            runtime:
              data.runtime === 'js' ||
              data.runtime === 'rust' ||
              data.runtime === 'python' ||
              data.runtime === 'theme'
                ? data.runtime
                : undefined,
          });
          if (Array.isArray(data.declaredPermissions)) {
            const set = declaredByExt.get(safeExtId) ?? new Set<string>();
            for (const p of data.declaredPermissions) {
              const sp = sanitizePermissionId(p);
              if (sp) set.add(sp);
            }
            declaredByExt.set(safeExtId, set);
          }
          if (data.modes && typeof data.modes === 'object') {
            const map = persistedModesByExt.get(safeExtId) ?? new Map<string, PermissionMode>();
            for (const [permId, mode] of Object.entries(data.modes)) {
              const sp = sanitizePermissionId(permId);
              if (!sp) continue;
              const norm = normalizeMode(mode);
              // Never persist transient allow_once or session-only allow_while_using
              if (norm === 'allow_always' || norm === 'ask' || norm === 'deny') {
                map.set(sp, norm);
              }
            }
            persistedModesByExt.set(safeExtId, map);
          }
        }
      }
    } catch {
      // Ignore corrupt permissions store; start fresh safely
    }
  };

  const persistStore = () => {
    try {
      const storePath = getStorePath();
      fs.mkdirSync(path.dirname(storePath), { recursive: true });
      const customDefinitions = Array.from(definitions.values()).filter((d) => !d.builtIn);
      const extensionsObj: PersistedPermissionStore['extensions'] = {};
      const allExtIds = new Set<string>([
        ...persistedModesByExt.keys(),
        ...declaredByExt.keys(),
        ...extMeta.keys(),
      ]);
      for (const extId of allExtIds) {
        const modesMap = persistedModesByExt.get(extId);
        const modes: Record<string, PermissionMode> = {};
        if (modesMap) {
          for (const [permId, mode] of modesMap.entries()) {
            if (mode === 'allow_always' || mode === 'ask' || mode === 'deny') {
              modes[permId] = mode;
            }
          }
        }
        const meta = extMeta.get(extId);
        const declared = Array.from(declaredByExt.get(extId) ?? []);
        extensionsObj[extId] = {
          ...(meta?.extensionName ? { extensionName: meta.extensionName } : {}),
          ...(meta?.runtime ? { runtime: meta.runtime } : {}),
          ...(declared.length > 0 ? { declaredPermissions: declared } : {}),
          modes,
        };
      }
      const payload: PersistedPermissionStore = {
        version: 1,
        customDefinitions,
        extensions: extensionsObj,
      };
      const tmpPath = `${storePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
      fs.renameSync(tmpPath, storePath);
    } catch {
      // Ignore write failures in read-only environments
    }
  };

  const getEffectiveMode = (extensionId: string, permissionId: string): PermissionMode => {
    ensureLoaded();
    const persisted = persistedModesByExt.get(extensionId)?.get(permissionId);
    if (persisted) return persisted;
    const session = sessionModesByExt.get(extensionId)?.get(permissionId);
    if (session) return session;
    if (isSystemExtensionId(extensionId)) {
      return 'allow_always';
    }
    const def = definitions.get(permissionId);
    return def?.defaultMode ?? 'ask';
  };

  const modeToStatus = (mode: PermissionMode): PermissionGrantStatus => {
    if (mode === 'allow_always' || mode === 'allow_while_using') return 'granted';
    if (mode === 'deny') return 'denied';
    return 'prompt';
  };

  const registerPermission = (
    extensionId: string,
    def: {
      id: string;
      name: string;
      nameZh?: string;
      description?: string;
      descriptionZh?: string;
      group?: PermissionGroup;
      risk?: PermissionRiskLevel;
      defaultMode?: PermissionMode;
    },
  ): PermissionDefinition => {
    ensureLoaded();
    const safeExtId = sanitizeExtensionId(extensionId);
    if (!safeExtId) {
      throw new Error('Invalid extensionId for registerPermission');
    }
    const safePermId = sanitizePermissionId(def?.id);
    if (!safePermId) {
      throw new Error('Invalid permission id (must match /^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,127}$/)');
    }
    const existing = definitions.get(safePermId);
    if (existing?.builtIn) {
      // Built-in permissions cannot be overwritten; automatically declare it for the extension
      const set = declaredByExt.get(safeExtId) ?? new Set<string>();
      set.add(safePermId);
      declaredByExt.set(safeExtId, set);
      persistStore();
      return existing;
    }
    // Enforce namespace isolation for custom permissions owned by another extension
    if (existing && existing.ownerExtensionId && existing.ownerExtensionId !== safeExtId) {
      throw new Error(
        `Permission "${safePermId}" is already registered by extension "${existing.ownerExtensionId}"`,
      );
    }
    const record: PermissionDefinition = {
      id: safePermId,
      name: String(def.name || safePermId).slice(0, 80),
      nameZh: String(def.nameZh || def.name || safePermId).slice(0, 80),
      description: String(def.description || '').slice(0, 320),
      descriptionZh: String(def.descriptionZh || def.description || '').slice(0, 320),
      group: def.group ?? 'custom',
      risk: def.risk ?? 'medium',
      // Custom permissions default safely to 'ask' unless low-risk explicitly declared
      defaultMode:
        def.defaultMode === 'deny' || def.defaultMode === 'ask'
          ? def.defaultMode
          : 'ask',
      builtIn: false,
      ownerExtensionId: safeExtId,
    };
    definitions.set(safePermId, record);
    const set = declaredByExt.get(safeExtId) ?? new Set<string>();
    set.add(safePermId);
    declaredByExt.set(safeExtId, set);
    persistStore();
    recordAudit({
      extensionId: safeExtId,
      permission: safePermId,
      action: 'register',
      allowed: true,
      mode: record.defaultMode,
    });
    deps.onPermissionsChanged?.({ extensionId: safeExtId, permission: safePermId });
    return record;
  };

  const syncExtensionManifestPermissions = (payload: {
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
  }): void => {
    ensureLoaded();
    const safeExtId = sanitizeExtensionId(payload.extensionId);
    if (!safeExtId) return;
    extMeta.set(safeExtId, {
      extensionName: payload.extensionName || extMeta.get(safeExtId)?.extensionName,
      runtime: payload.runtime || extMeta.get(safeExtId)?.runtime,
    });
    const set = declaredByExt.get(safeExtId) ?? new Set<string>();
    if (Array.isArray(payload.permissions)) {
      for (const raw of payload.permissions) {
        const sp = sanitizePermissionId(raw);
        if (sp) set.add(sp);
      }
    }
    if (Array.isArray(payload.customPermissions)) {
      for (const cp of payload.customPermissions) {
        try {
          const registered = registerPermission(safeExtId, cp);
          set.add(registered.id);
        } catch {
          // Ignore malformed custom permission entry in manifest
        }
      }
    }
    declaredByExt.set(safeExtId, set);
    persistStore();
  };

  const checkPermission = (
    extensionId: string,
    permissionId: string,
  ): PermissionCheckResult => {
    ensureLoaded();
    const safeExtId = sanitizeExtensionId(extensionId);
    const safePermId = sanitizePermissionId(permissionId);
    if (!safeExtId || !safePermId) {
      return {
        permission: String(permissionId ?? ''),
        status: 'denied',
        mode: 'deny',
        granted: false,
      };
    }
    const mode = getEffectiveMode(safeExtId, safePermId);
    const status = modeToStatus(mode);
    return {
      permission: safePermId,
      status,
      mode,
      granted: status === 'granted',
      implicit: isSystemExtensionId(safeExtId) && !persistedModesByExt.get(safeExtId)?.has(safePermId),
    };
  };

  const shouldShowRequestPermissionRationale = (
    extensionId: string,
    permissionId: string,
  ): boolean => {
    ensureLoaded();
    const safeExtId = sanitizeExtensionId(extensionId);
    const safePermId = sanitizePermissionId(permissionId);
    if (!safeExtId || !safePermId) return false;
    const mode = getEffectiveMode(safeExtId, safePermId);
    if (mode === 'allow_always' || mode === 'allow_while_using') return false;
    const stat = requestStats.get(`${safeExtId}::${safePermId}`);
    return Boolean(stat && stat.deniedCount > 0);
  };

  const promptUserForPermission = async (params: {
    extensionId: string;
    permissionId: string;
    rationale?: string;
    target?: string;
    alwaysAskEveryTime?: boolean;
  }): Promise<'allow_always' | 'allow_while_using' | 'allow_once' | 'deny'> => {
    if (typeof deps.dialog.showMessageBox !== 'function') {
      return 'deny';
    }
    const def = definitions.get(params.permissionId);
    const extDisplay = extMeta.get(params.extensionId)?.extensionName
      ? `${extMeta.get(params.extensionId)?.extensionName} (${params.extensionId})`
      : params.extensionId;
    const permLabel = def ? `${def.nameZh} (${def.id})` : params.permissionId;
    const riskZh =
      def?.risk === 'critical'
        ? '极高风险'
        : def?.risk === 'high'
          ? '高风险'
          : def?.risk === 'medium'
            ? '中风险'
            : '低风险';

    const detailLines = [
      `申请扩展：${extDisplay}`,
      `申请权限：${permLabel}`,
      `风险级别：${riskZh}`,
    ];
    if (def?.descriptionZh) {
      detailLines.push(`权限说明：${def.descriptionZh}`);
    }
    if (params.target) {
      detailLines.push(`操作目标：${params.target}`);
    }
    if (params.rationale) {
      detailLines.push(`申请理由：${params.rationale}`);
    }
    detailLines.push('');
    detailLines.push(
      '注：扩展仅在访问自身安装目录和存储目录时免授权；其余权限可随时在「设置 → 安全与权限」中按扩展单独修改或撤回。',
    );

    const buttons = params.alwaysAskEveryTime
      ? ['拒绝', '仅本次允许']
      : ['拒绝', '仅本次允许', '使用期间允许', '始终允许'];

    const parentWindow = deps.getMainWindow();
    const safeParent = parentWindow && !parentWindow.isDestroyed() ? parentWindow : undefined;
    const options: Record<string, unknown> = {
      type: def?.risk === 'critical' || def?.risk === 'high' ? 'warning' : 'question',
      title: 'obox 扩展权限申请',
      message: `扩展「${extDisplay}」请求「${def?.nameZh || params.permissionId}」权限`,
      detail: detailLines.join('\n'),
      buttons,
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    };

    const result = safeParent
      ? await deps.dialog.showMessageBox(safeParent, options)
      : await deps.dialog.showMessageBox(options);
    const idx = result?.response ?? 0;
    if (idx === 1) return 'allow_once';
    if (!params.alwaysAskEveryTime && idx === 2) return 'allow_while_using';
    if (!params.alwaysAskEveryTime && idx === 3) return 'allow_always';
    return 'deny';
  };

  const requestPermission = async (
    extensionId: string,
    permissionId: string,
    options?: {
      rationale?: string;
      target?: string;
      alwaysAskEveryTime?: boolean;
    },
  ): Promise<PermissionRequestResult> => {
    ensureLoaded();
    const safeExtId = sanitizeExtensionId(extensionId);
    const safePermId = sanitizePermissionId(permissionId);
    if (!safeExtId || !safePermId) {
      return {
        permission: String(permissionId ?? ''),
        status: 'denied',
        mode: 'deny',
        granted: false,
        prompted: false,
        decision: 'deny',
      };
    }

    // Track declaration automatically so it surfaces in Settings → Permissions
    const declSet = declaredByExt.get(safeExtId) ?? new Set<string>();
    declSet.add(safePermId);
    declaredByExt.set(safeExtId, declSet);

    const currentMode = getEffectiveMode(safeExtId, safePermId);
    const statKey = `${safeExtId}::${safePermId}`;
    const prevStat = requestStats.get(statKey) ?? { deniedCount: 0 };
    prevStat.lastRequestedAt = Date.now();
    if (options?.target) prevStat.lastTarget = options.target;
    requestStats.set(statKey, prevStat);

    if (currentMode === 'deny') {
      prevStat.deniedCount += 1;
      recordAudit({
        extensionId: safeExtId,
        permission: safePermId,
        action: 'request',
        allowed: false,
        mode: 'deny',
        prompted: false,
        target: options?.target,
        reason: 'Explicitly denied in permission policy',
      });
      return {
        permission: safePermId,
        status: 'denied',
        mode: 'deny',
        granted: false,
        prompted: false,
        decision: 'deny',
      };
    }

    if (
      !options?.alwaysAskEveryTime &&
      (currentMode === 'allow_always' || currentMode === 'allow_while_using')
    ) {
      recordAudit({
        extensionId: safeExtId,
        permission: safePermId,
        action: 'request',
        allowed: true,
        mode: currentMode,
        prompted: false,
        target: options?.target,
      });
      return {
        permission: safePermId,
        status: 'granted',
        mode: currentMode,
        granted: true,
        prompted: false,
        decision: currentMode,
      };
    }

    // Serialize interactive dialogs so multiple simultaneous requests never overlap
    type PromptDecision = 'allow_always' | 'allow_while_using' | 'allow_once' | 'deny';
    const runPrompt = async (): Promise<PromptDecision> => {
      // Re-check effective mode inside the queue in case an earlier queued prompt already granted it
      const recheckMode = getEffectiveMode(safeExtId, safePermId);
      if (
        !options?.alwaysAskEveryTime &&
        (recheckMode === 'allow_always' || recheckMode === 'allow_while_using')
      ) {
        return recheckMode;
      }
      if (recheckMode === 'deny') {
        return 'deny';
      }
      return promptUserForPermission({
        extensionId: safeExtId,
        permissionId: safePermId,
        rationale: options?.rationale,
        target: options?.target,
        alwaysAskEveryTime: options?.alwaysAskEveryTime,
      });
    };
    const next = promptChain.then(runPrompt, runPrompt);
    promptChain = next.then(
      () => {},
      () => {},
    );
    const decision: PromptDecision = await next;

    if (decision === 'allow_always') {
      const map = persistedModesByExt.get(safeExtId) ?? new Map<string, PermissionMode>();
      map.set(safePermId, 'allow_always');
      persistedModesByExt.set(safeExtId, map);
      persistStore();
      deps.onPermissionsChanged?.({ extensionId: safeExtId, permission: safePermId });
    } else if (decision === 'allow_while_using') {
      const map = sessionModesByExt.get(safeExtId) ?? new Map<string, PermissionMode>();
      map.set(safePermId, 'allow_while_using');
      sessionModesByExt.set(safeExtId, map);
      deps.onPermissionsChanged?.({ extensionId: safeExtId, permission: safePermId });
    } else if (decision === 'deny') {
      prevStat.deniedCount += 1;
    }

    const granted = decision !== 'deny';
    recordAudit({
      extensionId: safeExtId,
      permission: safePermId,
      action: 'request',
      allowed: granted,
      mode: decision,
      prompted: true,
      target: options?.target,
      reason: options?.rationale,
    });

    return {
      permission: safePermId,
      status: granted ? 'granted' : 'denied',
      mode: decision === 'allow_once' ? 'ask' : decision,
      granted,
      prompted: true,
      decision,
      rationale: options?.rationale,
    };
  };

  const requestPermissions = async (
    extensionId: string,
    permissions: string[],
    options?: { rationale?: string },
  ): Promise<Record<string, PermissionRequestResult>> => {
    const out: Record<string, PermissionRequestResult> = {};
    for (const perm of permissions) {
      out[perm] = await requestPermission(extensionId, perm, options);
    }
    return out;
  };

  const enforcePermission = async (
    extensionId: string | undefined,
    permissionId: string,
    options?: {
      rationale?: string;
      target?: string;
      alwaysAskEveryTime?: boolean;
    },
  ): Promise<void> => {
    const safeExtId = sanitizeExtensionId(extensionId);
    // Calls originating directly from obox host UI (no extensionId) are host-initiated
    if (!safeExtId || isSystemExtensionId(safeExtId)) {
      const mode = safeExtId ? getEffectiveMode(safeExtId, permissionId) : 'allow_always';
      if (mode === 'deny') {
        throw new Error(`Permission denied (${permissionId}) for "${safeExtId}"`);
      }
      return;
    }
    const result = await requestPermission(safeExtId, permissionId, options);
    if (!result.granted) {
      throw new Error(
        `Permission denied: extension "${safeExtId}" lacks "${permissionId}"${options?.target ? ` (${options.target})` : ''}`,
      );
    }
  };

  const setExtensionPermission = (
    extensionId: string,
    permissionId: string,
    mode: PermissionMode,
  ): ExtensionPermissionRecord | null => {
    ensureLoaded();
    const safeExtId = sanitizeExtensionId(extensionId);
    const safePermId = sanitizePermissionId(permissionId);
    if (!safeExtId || !safePermId) return null;
    const norm = normalizeMode(mode);

    const persistedMap = persistedModesByExt.get(safeExtId) ?? new Map<string, PermissionMode>();
    const sessionMap = sessionModesByExt.get(safeExtId) ?? new Map<string, PermissionMode>();

    if (norm === 'allow_while_using') {
      persistedMap.delete(safePermId);
      sessionMap.set(safePermId, 'allow_while_using');
    } else if (norm === 'allow_once') {
      persistedMap.set(safePermId, 'ask');
      sessionMap.delete(safePermId);
    } else {
      sessionMap.delete(safePermId);
      persistedMap.set(safePermId, norm);
    }
    persistedModesByExt.set(safeExtId, persistedMap);
    sessionModesByExt.set(safeExtId, sessionMap);

    const declSet = declaredByExt.get(safeExtId) ?? new Set<string>();
    declSet.add(safePermId);
    declaredByExt.set(safeExtId, declSet);

    persistStore();
    recordAudit({
      extensionId: safeExtId,
      permission: safePermId,
      action: 'set',
      allowed: norm === 'allow_always' || norm === 'allow_while_using',
      mode: norm,
    });
    deps.onPermissionsChanged?.({ extensionId: safeExtId, permission: safePermId });
    return getExtensionPermissions(safeExtId);
  };

  const resetExtensionPermissions = (extensionId: string): ExtensionPermissionRecord | null => {
    ensureLoaded();
    const safeExtId = sanitizeExtensionId(extensionId);
    if (!safeExtId) return null;
    persistedModesByExt.delete(safeExtId);
    sessionModesByExt.delete(safeExtId);
    persistStore();
    recordAudit({
      extensionId: safeExtId,
      permission: '*',
      action: 'reset',
      allowed: true,
      mode: 'ask',
    });
    deps.onPermissionsChanged?.({ extensionId: safeExtId });
    return getExtensionPermissions(safeExtId);
  };

  const getExtensionPermissions = (extensionId: string): ExtensionPermissionRecord => {
    ensureLoaded();
    const safeExtId = sanitizeExtensionId(extensionId) ?? extensionId;
    const isSystem = isSystemExtensionId(safeExtId);
    const meta = extMeta.get(safeExtId);
    const declaredSet = declaredByExt.get(safeExtId) ?? new Set<string>();
    const persistedMap = persistedModesByExt.get(safeExtId) ?? new Map<string, PermissionMode>();
    const sessionMap = sessionModesByExt.get(safeExtId) ?? new Map<string, PermissionMode>();

    const allPermIds = new Set<string>([
      ...definitions.keys(),
      ...declaredSet,
      ...persistedMap.keys(),
      ...sessionMap.keys(),
    ]);

    const effective: ExtensionPermissionRecord['effective'] = {};
    for (const permId of allPermIds) {
      const mode = getEffectiveMode(safeExtId, permId);
      const stat = requestStats.get(`${safeExtId}::${permId}`);
      effective[permId] = {
        mode,
        status: modeToStatus(mode),
        declared: declaredSet.has(permId),
        lastRequestedAt: stat?.lastRequestedAt,
        lastTarget: stat?.lastTarget,
        deniedCount: stat?.deniedCount ?? 0,
      };
    }

    return {
      extensionId: safeExtId,
      extensionName: meta?.extensionName,
      runtime: meta?.runtime,
      isSystem,
      declaredPermissions: Array.from(declaredSet),
      persistedModes: Object.fromEntries(persistedMap.entries()),
      sessionModes: Object.fromEntries(sessionMap.entries()),
      effective,
    };
  };

  const listAllExtensionPermissions = (knownExtensionIds?: string[]): ExtensionPermissionRecord[] => {
    ensureLoaded();
    const ids = new Set<string>([
      ...(knownExtensionIds ?? []).map((id) => sanitizeExtensionId(id)).filter((v): v is string => Boolean(v)),
      ...persistedModesByExt.keys(),
      ...sessionModesByExt.keys(),
      ...declaredByExt.keys(),
      ...extMeta.keys(),
    ]);
    return Array.from(ids)
      .sort((a, b) => a.localeCompare(b))
      .map((id) => getExtensionPermissions(id));
  };

  return {
    listPermissionDefinitions: (): PermissionDefinition[] => {
      ensureLoaded();
      return Array.from(definitions.values());
    },
    registerPermission,
    syncExtensionManifestPermissions,
    checkPermission,
    requestPermission,
    requestPermissions,
    shouldShowRequestPermissionRationale,
    enforcePermission,
    setExtensionPermission,
    resetExtensionPermissions,
    getExtensionPermissions,
    getGrantedPermissions: (extensionId: string): string[] => {
      const snap = getExtensionPermissions(extensionId);
      return Object.entries(snap.effective)
        .filter(([, rec]) => rec.status === 'granted')
        .map(([permId]) => permId);
    },
    listAllExtensionPermissions,
    getAuditLog: (extensionId?: string): PermissionAuditEntry[] => {
      if (!extensionId) return [...auditLog];
      const safeExtId = sanitizeExtensionId(extensionId);
      if (!safeExtId) return [];
      return auditLog.filter((item) => item.extensionId === safeExtId);
    },
  };
}

export type PermissionManager = ReturnType<typeof createPermissionManager>;
