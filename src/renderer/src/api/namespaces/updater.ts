import type {
  AppUpdateAsset,
  AppUpdateCheckResult,
  AppUpdateDownloadResult,
  UpdateProviderContribution,
} from '../../core/types';
import type {
  AppUpdateRuntimeInfo,
  NetDownloadProgress,
  UpdaterDownloadToStagingOptions,
  UpdaterDownloadToStagingResult,
  UpdaterInstallDownloadedOptions,
  UpdaterInstallDownloadedResult,
} from '../../../../preload/index.d';
import { Disposable } from '../primitives/Disposable';
import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxCommandsAPI, OboxUpdaterAPI } from '../types';

export function createUpdaterNamespace(
  host: OboxHostBridge,
  commands: OboxCommandsAPI,
): { updater: OboxUpdaterAPI } {
  const providers = new Map<string, UpdateProviderContribution>();
  const emitter = new EventEmitter<void>();

  const getMergedProviders = (): UpdateProviderContribution[] => {
    const merged = new Map<string, UpdateProviderContribution>();
    for (const p of host.getManifestUpdateProviders?.() ?? []) {
      if (p?.id) merged.set(p.id, p);
    }
    for (const p of providers.values()) {
      if (p?.id) merged.set(p.id, p);
    }
    return Array.from(merged.values()).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  };

  const getConfiguredProviderId = (): string => {
    const raw = host.getSettings()['updater.providerId'];
    return typeof raw === 'string' ? raw.trim() : '';
  };

  const resolveProvider = (providerId?: string): UpdateProviderContribution | undefined => {
    const targetId = (providerId ?? getConfiguredProviderId()).trim();
    const all = getMergedProviders();
    if (!targetId) return undefined;
    return all.find((p) => p.id === targetId || p.extensionId === targetId);
  };

  const updater: OboxUpdaterAPI = {
    registerProvider(provider: UpdateProviderContribution) {
      if (!provider || !provider.id || !provider.checkCommand || !provider.downloadCommand) {
        return new Disposable(() => {});
      }
      providers.set(provider.id, { ...provider });
      emitter.fire();
      return new Disposable(() => {
        if (providers.delete(provider.id)) {
          emitter.fire();
        }
      });
    },
    getProviders() {
      return getMergedProviders();
    },
    getAppInfo(): Promise<AppUpdateRuntimeInfo> {
      return host.electronBridge.updaterGetAppInfo();
    },
    getConfiguredProviderId,
    setConfiguredProviderId(providerId: string) {
      host.updateSetting('updater.providerId', String(providerId ?? '').trim());
    },
    async checkForUpdates(providerId?: string): Promise<AppUpdateCheckResult> {
      const appInfo = await host.electronBridge.updaterGetAppInfo();
      const provider = resolveProvider(providerId);
      if (!provider) {
        return {
          ok: false,
          currentVersion: appInfo.appVersion,
          latestVersion: appInfo.appVersion,
          hasUpdate: false,
          error: '未配置更新提供扩展，请先在设置中选择用于检查更新的用户扩展。',
        };
      }
      if (provider.extensionId) {
        await host.ensureExtensionActivated?.(provider.extensionId);
      }
      const raw = await commands.executeCommand<unknown>(provider.checkCommand, {
        providerId: provider.id,
        currentVersion: appInfo.appVersion,
        platform: appInfo.platform,
        arch: appInfo.arch,
        isPackaged: appInfo.isPackaged,
        locale: host.getLocale(),
      });
      if (!raw || typeof raw !== 'object') {
        return {
          ok: false,
          providerId: provider.id,
          currentVersion: appInfo.appVersion,
          latestVersion: appInfo.appVersion,
          hasUpdate: false,
          error: '更新扩展返回了无效的检查结果。',
        };
      }
      const res = raw as Partial<AppUpdateCheckResult>;
      return {
        ok: res.ok !== false,
        providerId: res.providerId || provider.id,
        currentVersion: res.currentVersion || appInfo.appVersion,
        latestVersion: res.latestVersion || appInfo.appVersion,
        hasUpdate: Boolean(res.hasUpdate),
        releaseName: res.releaseName,
        releaseNotes: res.releaseNotes,
        publishedAt: res.publishedAt,
        releaseUrl: res.releaseUrl,
        recommendedAsset: res.recommendedAsset,
        assets: Array.isArray(res.assets) ? res.assets : undefined,
        error: res.error,
      };
    },
    downloadToStaging(
      options: UpdaterDownloadToStagingOptions,
    ): Promise<UpdaterDownloadToStagingResult> {
      return host.electronBridge.updaterDownloadToStaging(options);
    },
    async downloadUpdate(options: {
      providerId?: string;
      asset?: AppUpdateAsset;
      version?: string;
    }): Promise<AppUpdateDownloadResult> {
      const appInfo = await host.electronBridge.updaterGetAppInfo();
      const provider = resolveProvider(options.providerId);
      if (!provider) {
        return { ok: false, error: '未配置更新提供扩展。' };
      }
      if (provider.extensionId) {
        await host.ensureExtensionActivated?.(provider.extensionId);
      }
      const raw = await commands.executeCommand<unknown>(provider.downloadCommand, {
        providerId: provider.id,
        asset: options.asset,
        version: options.version,
        currentVersion: appInfo.appVersion,
        platform: appInfo.platform,
        arch: appInfo.arch,
        updatesDir: appInfo.updatesDir,
        locale: host.getLocale(),
      });
      if (!raw || typeof raw !== 'object') {
        return { ok: false, error: '更新扩展返回了无效的下载结果。' };
      }
      const res = raw as AppUpdateDownloadResult;
      return {
        ok: res.ok !== false && Boolean(res.filePath),
        filePath: res.filePath,
        fileName: res.fileName,
        size: res.size,
        sha256: res.sha256,
        verified: res.verified,
        error: res.error,
      };
    },
    installDownloadedUpdate(
      options: UpdaterInstallDownloadedOptions,
    ): Promise<UpdaterInstallDownloadedResult> {
      return host.electronBridge.updaterInstallDownloaded(options);
    },
    onDidChangeProviders: emitter.event,
    onDownloadProgress(listener: (progress: NetDownloadProgress) => void) {
      const unsub = host.electronBridge.onUpdaterDownloadProgress(listener);
      return new Disposable(unsub);
    },
  };

  return { updater };
}
