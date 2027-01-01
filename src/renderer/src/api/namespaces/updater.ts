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

function normalizeVersion(raw: string | undefined): string {
  return String(raw ?? '')
    .trim()
    .replace(/^v/i, '');
}

function parseSemver(raw: string): { major: number; minor: number; patch: number; pre: string } {
  const cleaned = normalizeVersion(raw);
  const [mainPart, prePart = ''] = cleaned.split('-', 2);
  const nums = mainPart.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  while (nums.length < 3) nums.push(0);
  return { major: nums[0], minor: nums[1], patch: nums[2], pre: prePart };
}

function compareSemver(a: string, b: string): number {
  const va = parseSemver(a);
  const vb = parseSemver(b);
  if (va.major !== vb.major) return va.major > vb.major ? 1 : -1;
  if (va.minor !== vb.minor) return va.minor > vb.minor ? 1 : -1;
  if (va.patch !== vb.patch) return va.patch > vb.patch ? 1 : -1;
  if (!va.pre && !vb.pre) return 0;
  if (!va.pre && vb.pre) return 1;
  if (va.pre && !vb.pre) return -1;
  return va.pre.localeCompare(vb.pre);
}

function normalizePlatform(raw: string | undefined): 'win32' | 'darwin' | 'linux' {
  const p = String(raw ?? '').toLowerCase();
  if (p.includes('win')) return 'win32';
  if (p.includes('mac') || p.includes('darwin')) return 'darwin';
  return 'linux';
}

function normalizeArch(raw: string | undefined): string {
  const a = String(raw ?? '').toLowerCase().trim();
  if (a === 'arm64' || a === 'aarch64') return 'arm64';
  if (a === 'x64' || a === 'x86_64' || a === 'amd64') return 'x64';
  if (a === 'ia32' || a === 'x86' || a === '386') return 'ia32';
  if (a === 'universal') return 'universal';
  return a;
}

function inferPlatformFromName(name: string): 'win32' | 'darwin' | 'linux' | undefined {
  const lower = name.toLowerCase();
  if (
    lower.endsWith('.exe') ||
    lower.endsWith('.msi') ||
    /(^|[-_.])(win|win32|windows)([-_.]|$)/.test(lower)
  ) {
    return 'win32';
  }
  if (
    lower.endsWith('.dmg') ||
    lower.endsWith('.pkg') ||
    /(^|[-_.])(mac|macos|darwin|osx)([-_.]|$)/.test(lower)
  ) {
    return 'darwin';
  }
  if (
    lower.endsWith('.appimage') ||
    lower.endsWith('.deb') ||
    lower.endsWith('.rpm') ||
    /(^|[-_.])linux([-_.]|$)/.test(lower)
  ) {
    return 'linux';
  }
  return undefined;
}

function inferArchFromName(name: string): string | undefined {
  const lower = name.toLowerCase();
  if (/(^|[-_.])(arm64|aarch64)([-_.]|$)/.test(lower)) return 'arm64';
  if (/(^|[-_.])(x64|x86_64|amd64)([-_.]|$)/.test(lower)) return 'x64';
  if (/(^|[-_.])(ia32|x86|386)([-_.]|$)/.test(lower)) return 'ia32';
  if (/(^|[-_.])universal([-_.]|$)/.test(lower)) return 'universal';
  return undefined;
}

function isAssetCompatibleWithHost(
  asset: AppUpdateAsset,
  hostPlatform: 'win32' | 'darwin' | 'linux',
  hostArch: string,
): boolean {
  const name = String(asset?.name ?? '').trim();
  if (!name || !asset.downloadUrl) return false;
  const assetPlatform = asset.platform
    ? normalizePlatform(asset.platform)
    : inferPlatformFromName(name);
  if (assetPlatform && assetPlatform !== hostPlatform) {
    return false;
  }
  const assetArch = asset.arch ? normalizeArch(asset.arch) : inferArchFromName(name);
  if (assetArch && hostArch && assetArch !== hostArch && assetArch !== 'universal') {
    return false;
  }
  return true;
}

function scoreCompatibleAsset(
  asset: AppUpdateAsset,
  hostPlatform: 'win32' | 'darwin' | 'linux',
  hostArch: string,
): number {
  const lower = asset.name.toLowerCase();
  const assetArch = asset.arch ? normalizeArch(asset.arch) : inferArchFromName(asset.name);
  let score = 0;
  if (assetArch === hostArch) score += 60;
  else if (assetArch === 'universal') score += 40;
  else score += 10;

  if (hostPlatform === 'win32') {
    if (lower.endsWith('.exe')) score += 30;
    if (lower.includes('setup')) score += 10;
    else if (lower.endsWith('.msi')) score += 20;
    else if (lower.endsWith('.zip')) score += 5;
  } else if (hostPlatform === 'darwin') {
    if (lower.endsWith('.dmg')) score += 30;
    else if (lower.endsWith('.pkg')) score += 20;
    else if (lower.endsWith('.zip')) score += 5;
  } else {
    if (lower.endsWith('.appimage')) score += 30;
    else if (lower.endsWith('.deb')) score += 20;
    else if (lower.endsWith('.rpm')) score += 10;
  }

  if (asset.sha256) score += 5;
  return score;
}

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
      const currentVersion = normalizeVersion(res.currentVersion || appInfo.appVersion);
      const latestVersion = normalizeVersion(res.latestVersion || currentVersion);
      const hostPlatform = normalizePlatform(appInfo.platform);
      const hostArch = normalizeArch(appInfo.arch);

      const candidateMap = new Map<string, AppUpdateAsset>();
      if (res.recommendedAsset && res.recommendedAsset.name && res.recommendedAsset.downloadUrl) {
        candidateMap.set(res.recommendedAsset.name, res.recommendedAsset);
      }
      if (Array.isArray(res.assets)) {
        for (const a of res.assets) {
          if (a && a.name && a.downloadUrl && !candidateMap.has(a.name)) {
            candidateMap.set(a.name, a);
          }
        }
      }
      const allCandidates = Array.from(candidateMap.values());
      const compatibleAssets = allCandidates
        .filter((a) => isAssetCompatibleWithHost(a, hostPlatform, hostArch))
        .sort(
          (a, b) =>
            scoreCompatibleAsset(b, hostPlatform, hostArch) -
            scoreCompatibleAsset(a, hostPlatform, hostArch),
        );
      const matchedAsset = compatibleAssets[0];

      // Strictly require latestVersion > currentVersion (never update if equal or local is higher)
      const versionIsNewer = compareSemver(latestVersion, currentVersion) > 0;
      const ok = res.ok !== false;
      const noCompatibleAsset = ok && versionIsNewer && !matchedAsset;
      const hasUpdate = ok && versionIsNewer && Boolean(matchedAsset);

      return {
        ok,
        providerId: res.providerId || provider.id,
        currentVersion,
        latestVersion,
        hasUpdate,
        versionIsNewer,
        noCompatibleAsset,
        platform: hostPlatform,
        arch: hostArch,
        releaseName: res.releaseName,
        releaseNotes: res.releaseNotes,
        publishedAt: res.publishedAt,
        releaseUrl: res.releaseUrl,
        recommendedAsset: matchedAsset,
        assets: compatibleAssets,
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
