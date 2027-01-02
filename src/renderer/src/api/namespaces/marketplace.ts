import type {
  MarketplaceBatchUpdateResponse,
  MarketplaceCheckUpdatesResponse,
  MarketplaceExtensionItem,
  MarketplaceExtensionUpdateInfo,
  MarketplaceInstallResponse,
  MarketplaceListResponse,
  MarketplaceProviderContribution,
} from '../../core/types';
import { Disposable } from '../primitives/Disposable';
import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxCommandsAPI, OboxMarketplaceAPI, OixInstallResponse } from '../types';

function decodeBase64ToUint8Array(raw: string): Uint8Array {
  const cleaned =
    raw.includes(',') && raw.startsWith('data:') ? raw.slice(raw.indexOf(',') + 1) : raw;
  const bin = atob(cleaned);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function verifySha256IfProvided(
  bytes: Uint8Array,
  expectedSha256?: string,
): Promise<{ ok: boolean; error?: string }> {
  const expected = String(expectedSha256 || '').trim().toLowerCase();
  if (!expected) return { ok: true };
  if (typeof crypto === 'undefined' || !crypto.subtle) return { ok: true };
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const actual = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (actual !== expected) {
    return {
      ok: false,
      error: `SHA-256 checksum mismatch (expected ${expected.slice(0, 12)}..., got ${actual.slice(0, 12)}...).`,
    };
  }
  return { ok: true };
}

function compareSemver(a: string, b: string): number {
  const parse = (v: string) => {
    const cleaned = String(v || '')
      .trim()
      .replace(/^v/i, '')
      .split('+')[0];
    const [core, pre] = cleaned.split('-', 2);
    const nums = core.split('.').map((n) => {
      const parsed = Number.parseInt(n, 10);
      return Number.isFinite(parsed) ? parsed : 0;
    });
    return { nums, pre: pre || '' };
  };
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.nums.length, pb.nums.length, 3);
  for (let i = 0; i < len; i++) {
    const na = pa.nums[i] ?? 0;
    const nb = pb.nums[i] ?? 0;
    if (na !== nb) return na > nb ? 1 : -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre);
}

function normalizeMarketplaceItem(
  item: MarketplaceExtensionItem,
  providerId: string,
): MarketplaceExtensionItem {
  const isTheme = Boolean(item.isTheme || item.category === 'themes');
  return {
    ...item,
    isTheme,
    category: item.category ?? (isTheme ? 'themes' : 'custom'),
    providerId: item.providerId || providerId,
  };
}

function isUpdateInfoTarget(
  target: string | MarketplaceExtensionItem | MarketplaceExtensionUpdateInfo,
): target is MarketplaceExtensionUpdateInfo {
  return (
    typeof target === 'object' &&
    target !== null &&
    'latestVersion' in target &&
    'currentVersion' in target
  );
}

interface ProviderDownloadPayload {
  ok?: boolean;
  installed?: boolean;
  extensionId?: string;
  isUpdate?: boolean;
  requiresRestart?: boolean;
  filePath?: string;
  bytesBase64?: string;
  fileName?: string;
  downloadUrl?: string;
  expectedSha256?: string;
  error?: string;
}

export function createMarketplaceNamespace(
  host: OboxHostBridge,
  commands: OboxCommandsAPI,
): { marketplace: OboxMarketplaceAPI } {
  const providers = new Map<string, MarketplaceProviderContribution>();
  const emitter = new EventEmitter<void>();
  let cachedRuntimePromise: Promise<{ platform: string; arch: string }> | null = null;

  const getRuntimePlatformArch = (): Promise<{ platform: string; arch: string }> => {
    if (!cachedRuntimePromise) {
      cachedRuntimePromise = (async () => {
        try {
          const info = await host.electronBridge.updaterGetAppInfo();
          if (info && info.platform) {
            return {
              platform: info.platform,
              arch: info.arch || '',
            };
          }
        } catch {
          // fallback below
        }
        return {
          platform: host.electronBridge.platform || 'web',
          arch: '',
        };
      })();
    }
    return cachedRuntimePromise;
  };

  const getMergedProviders = (): MarketplaceProviderContribution[] => {
    const merged = new Map<string, MarketplaceProviderContribution>();
    for (const p of host.getManifestMarketplaceProviders?.() ?? []) {
      if (p?.id) merged.set(p.id, p);
    }
    for (const p of providers.values()) {
      if (p?.id) merged.set(p.id, p);
    }
    return Array.from(merged.values()).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  };

  const resolveProvider = (providerId?: string): MarketplaceProviderContribution | undefined => {
    const all = getMergedProviders();
    if (!providerId) return all[0];
    return all.find((p) => p.id === providerId || p.extensionId === providerId);
  };

  const finalizeInstallResult = async (
    res: OixInstallResponse,
    fallbackExtId: string,
    forceIsUpdate = false,
  ): Promise<MarketplaceInstallResponse> => {
    if (res.ok) {
      if (res.manifestRaw) {
        host.onOixInstalled?.({
          folderName: res.folderName,
          manifestRaw: res.manifestRaw,
          entryFiles: res.entryFiles,
          i18nFiles: res.i18nFiles,
          isUpdate: forceIsUpdate ? (res.isUpdate ?? true) : res.isUpdate,
          requiresRestart: res.requiresRestart,
        });
      }
      await host.rescanExtensions(true);
    }
    return {
      ok: res.ok,
      extensionId: res.extensionId || fallbackExtId,
      isUpdate: forceIsUpdate ? (res.isUpdate ?? true) : res.isUpdate,
      requiresRestart: res.requiresRestart,
      error: res.error,
    };
  };

  const downloadAndInstallUrl = async (
    provider: MarketplaceProviderContribution | undefined,
    dlUrl: string,
    fileName: string,
    expectedSha256: string | undefined,
    fallbackExtId: string,
    forceIsUpdate = false,
  ): Promise<MarketplaceInstallResponse> => {
    if (
      host.electronBridge.isElectron &&
      typeof host.electronBridge.downloadAndInstallOix === 'function'
    ) {
      const res = await host.electronBridge.downloadAndInstallOix({
        url: dlUrl,
        fileName,
        expectedSha256,
        extensionId: provider?.extensionId,
      });
      return finalizeInstallResult(res, fallbackExtId, forceIsUpdate);
    }

    const fetched = await host.electronBridge.netFetch(dlUrl, {
      method: 'GET',
      responseType: 'base64',
      timeoutMs: 120_000,
      headers: { 'User-Agent': 'obox-marketplace/1.0' },
      extensionId: provider?.extensionId,
    });
    if (!fetched.ok) {
      return { ok: false, error: fetched.error || `HTTP ${fetched.status}` };
    }
    const bytes = decodeBase64ToUint8Array(fetched.body);
    const hashCheck = await verifySha256IfProvided(bytes, expectedSha256);
    if (!hashCheck.ok) {
      return { ok: false, error: hashCheck.error };
    }
    const res = await host.electronBridge.installOixBuffer(fileName, bytes);
    return finalizeInstallResult(res, fallbackExtId, forceIsUpdate);
  };

  const installFromDownloadPayload = async (
    provider: MarketplaceProviderContribution,
    meta: {
      id: string;
      version?: string;
      downloadUrl?: string;
      fileName?: string;
      expectedSha256?: string;
    },
    raw: unknown,
    forceIsUpdate = false,
  ): Promise<MarketplaceInstallResponse> => {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: 'Marketplace provider returned an invalid download payload.' };
    }
    const payload = raw as ProviderDownloadPayload;
    if (payload.ok === false) {
      return { ok: false, error: payload.error || 'Marketplace install failed.' };
    }
    if (payload.installed) {
      await host.rescanExtensions(true);
      return {
        ok: true,
        extensionId: payload.extensionId || meta.id,
        isUpdate: forceIsUpdate ? (payload.isUpdate ?? true) : payload.isUpdate,
        requiresRestart: payload.requiresRestart,
      };
    }

    const dlUrl = payload.downloadUrl || meta.downloadUrl;
    const expectedSha256 = payload.expectedSha256 || meta.expectedSha256;
    const fileName =
      payload.fileName || meta.fileName || `${meta.id}-${meta.version || 'latest'}.oix`;

    if (typeof payload.filePath === 'string' && payload.filePath.trim()) {
      const res = await host.electronBridge.installOixFromPath(payload.filePath.trim());
      if (res.ok) {
        return finalizeInstallResult(res, meta.id, forceIsUpdate);
      }
      if (typeof dlUrl === 'string' && /^https?:\/\//i.test(dlUrl)) {
        return downloadAndInstallUrl(
          provider,
          dlUrl,
          fileName,
          expectedSha256,
          meta.id,
          forceIsUpdate,
        );
      }
      return {
        ok: false,
        extensionId: res.extensionId || meta.id,
        error: res.error || 'Failed to install downloaded .oix package.',
      };
    }

    if (typeof payload.bytesBase64 === 'string' && payload.bytesBase64.trim()) {
      const bytes = decodeBase64ToUint8Array(payload.bytesBase64.trim());
      const hashCheck = await verifySha256IfProvided(bytes, expectedSha256);
      if (!hashCheck.ok) {
        return { ok: false, error: hashCheck.error };
      }
      const res = await host.electronBridge.installOixBuffer(fileName, bytes);
      return finalizeInstallResult(res, meta.id, forceIsUpdate);
    }

    if (typeof dlUrl === 'string' && /^https?:\/\//i.test(dlUrl)) {
      return downloadAndInstallUrl(
        provider,
        dlUrl,
        fileName,
        expectedSha256,
        meta.id,
        forceIsUpdate,
      );
    }

    return {
      ok: false,
      error: 'Provider did not return an .oix package path, buffer, or download URL.',
    };
  };

  const getInstalledUserExtensions = (filterIds?: string[]) => {
    const filterSet =
      Array.isArray(filterIds) && filterIds.length > 0
        ? new Set(filterIds.map((id) => String(id || '').trim().toLowerCase()).filter(Boolean))
        : null;
    const all = host.getExtensionsInfo();
    return all
      .filter((ext) => !ext.isSystem && ext.packageJSON && !ext.packageJSON.locked)
      .filter((ext) => {
        if (!filterSet) return true;
        const idLower = ext.id.toLowerCase();
        const altLower = `${ext.extensionName}.${ext.author}`.toLowerCase();
        return filterSet.has(idLower) || filterSet.has(altLower);
      })
      .map((ext) => ({
        id: ext.id,
        extensionName: ext.extensionName,
        author: ext.author,
        version: ext.packageJSON.version || '0.0.0',
        name: ext.packageJSON.name,
        runtime: ext.packageJSON.runtime,
      }));
  };

  const marketplace: OboxMarketplaceAPI = {
    registerProvider(provider: MarketplaceProviderContribution) {
      const dlCmd = provider?.downloadCommand || provider?.installCommand;
      if (!provider || !provider.id || !provider.listCommand || !dlCmd) {
        return new Disposable(() => {});
      }
      providers.set(provider.id, {
        ...provider,
        downloadCommand: dlCmd,
        installCommand: provider.installCommand || dlCmd,
      });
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
    async listExtensions(
      providerId?: string,
      query?: { search?: string; category?: string; forceRefresh?: boolean },
    ): Promise<MarketplaceListResponse> {
      const provider = resolveProvider(providerId);
      if (!provider) {
        return { ok: false, items: [], error: 'No marketplace provider registered.' };
      }
      if (provider.extensionId) {
        await host.ensureExtensionActivated?.(provider.extensionId);
      }
      const runtime = await getRuntimePlatformArch();
      try {
        const raw = await commands.executeCommand<unknown>(provider.listCommand, {
          providerId: provider.id,
          search: query?.search ?? '',
          category: query?.category ?? 'all',
          forceRefresh: Boolean(query?.forceRefresh),
          platform: runtime.platform,
          arch: runtime.arch,
          locale: host.getLocale(),
        });
        if (Array.isArray(raw)) {
          const items = raw.map((item) =>
            normalizeMarketplaceItem(item as MarketplaceExtensionItem, provider.id),
          );
          return {
            ok: true,
            items,
            total: items.length,
          };
        }
        if (raw && typeof raw === 'object') {
          const obj = raw as Partial<MarketplaceListResponse>;
          const items = Array.isArray(obj.items)
            ? obj.items.map((item) => normalizeMarketplaceItem(item, provider.id))
            : [];
          return {
            ok: obj.ok !== false,
            items,
            total: typeof obj.total === 'number' ? obj.total : items.length,
            error: obj.error,
          };
        }
        return { ok: false, items: [], error: 'Marketplace provider returned an invalid response.' };
      } catch (err) {
        return {
          ok: false,
          items: [],
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    async getDetail(
      item: MarketplaceExtensionItem,
      providerId?: string,
    ): Promise<{ ok: boolean; item: MarketplaceExtensionItem; readme: string; error?: string }> {
      const provider = resolveProvider(providerId || item.providerId);
      let mergedItem: MarketplaceExtensionItem = normalizeMarketplaceItem(
        item,
        provider?.id || item.providerId || '',
      );
      let readme = typeof item.readme === 'string' ? item.readme : '';

      if (provider?.detailCommand) {
        if (provider.extensionId) {
          await host.ensureExtensionActivated?.(provider.extensionId);
        }
        const runtime = await getRuntimePlatformArch();
        try {
          const raw = await commands.executeCommand<unknown>(provider.detailCommand, {
            providerId: provider.id,
            id: item.id,
            item: mergedItem,
            platform: runtime.platform,
            arch: runtime.arch,
            locale: host.getLocale(),
          });
          if (raw && typeof raw === 'object') {
            const rec = raw as {
              ok?: boolean;
              item?: Partial<MarketplaceExtensionItem>;
              detail?: Partial<MarketplaceExtensionItem>;
              readme?: string;
              content?: string;
              error?: string;
            } & Partial<MarketplaceExtensionItem>;

            if (rec.ok === false) {
              return {
                ok: false,
                item: mergedItem,
                readme: '',
                error: rec.error || 'Failed to load extension details.',
              };
            }
            const detailPatch =
              rec.item && typeof rec.item === 'object'
                ? rec.item
                : rec.detail && typeof rec.detail === 'object'
                  ? rec.detail
                  : rec;
            mergedItem = normalizeMarketplaceItem(
              { ...mergedItem, ...detailPatch, id: mergedItem.id },
              provider.id,
            );
            if (typeof rec.readme === 'string' && rec.readme.trim()) {
              readme = rec.readme;
            } else if (typeof rec.content === 'string' && rec.content.trim()) {
              readme = rec.content;
            } else if (typeof mergedItem.readme === 'string' && mergedItem.readme.trim()) {
              readme = mergedItem.readme;
            }
          }
        } catch (err) {
          return {
            ok: false,
            item: mergedItem,
            readme: '',
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }

      if (!readme.trim()) {
        const readmeRes = await marketplace.getReadme(mergedItem, provider?.id || providerId);
        if (readmeRes.ok && readmeRes.content) {
          readme = readmeRes.content;
        } else if (!readmeRes.ok && readmeRes.error) {
          return { ok: true, item: mergedItem, readme: '', error: readmeRes.error };
        }
      }

      return { ok: true, item: mergedItem, readme };
    },
    async getReadme(
      item: MarketplaceExtensionItem,
      providerId?: string,
    ): Promise<{ ok: boolean; content: string; error?: string }> {
      if (typeof item.readme === 'string' && item.readme.trim()) {
        return { ok: true, content: item.readme };
      }
      const provider = resolveProvider(providerId || item.providerId);
      if (provider?.readmeCommand) {
        if (provider.extensionId) {
          await host.ensureExtensionActivated?.(provider.extensionId);
        }
        try {
          const raw = await commands.executeCommand<unknown>(provider.readmeCommand, {
            providerId: provider.id,
            id: item.id,
            item,
            locale: host.getLocale(),
          });
          if (typeof raw === 'string') {
            return { ok: true, content: raw };
          }
          if (raw && typeof raw === 'object') {
            const rec = raw as { ok?: boolean; content?: string; readme?: string; error?: string };
            const text =
              typeof rec.content === 'string'
                ? rec.content
                : typeof rec.readme === 'string'
                  ? rec.readme
                  : '';
            return { ok: rec.ok !== false, content: text, error: rec.error };
          }
        } catch (err) {
          return {
            ok: false,
            content: '',
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }
      if (item.readmeUrl && /^https?:\/\//i.test(item.readmeUrl)) {
        const res = await host.electronBridge.netFetch(item.readmeUrl, {
          method: 'GET',
          timeoutMs: 15_000,
          headers: { 'User-Agent': 'obox-marketplace/1.0' },
        });
        if (res.ok) {
          return { ok: true, content: res.body };
        }
        return { ok: false, content: '', error: res.error || `HTTP ${res.status}` };
      }
      return { ok: true, content: '' };
    },
    async installExtension(
      item: MarketplaceExtensionItem,
      providerId?: string,
    ): Promise<MarketplaceInstallResponse> {
      const provider = resolveProvider(providerId || item.providerId);
      const execCmd = provider?.downloadCommand || provider?.installCommand;
      if (!provider || !execCmd) {
        return { ok: false, error: 'No marketplace provider registered.' };
      }
      if (provider.extensionId) {
        await host.ensureExtensionActivated?.(provider.extensionId);
      }
      const runtime = await getRuntimePlatformArch();
      try {
        const raw = await commands.executeCommand<unknown>(execCmd, {
          providerId: provider.id,
          id: item.id,
          item,
          platform: runtime.platform,
          arch: runtime.arch,
          locale: host.getLocale(),
        });
        return await installFromDownloadPayload(provider, item, raw, false);
      } catch (err) {
        if (typeof item.downloadUrl === 'string' && /^https?:\/\//i.test(item.downloadUrl)) {
          const fileName = item.fileName || `${item.id}-${item.version || 'latest'}.oix`;
          return downloadAndInstallUrl(
            provider,
            item.downloadUrl,
            fileName,
            item.expectedSha256,
            item.id,
            false,
          );
        }
        return {
          ok: false,
          extensionId: item.id,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    async checkUpdates(
      providerId?: string,
      options?: { forceRefresh?: boolean; extensionIds?: string[] },
    ): Promise<MarketplaceCheckUpdatesResponse> {
      const targetProviders = providerId
        ? (() => {
            const p = resolveProvider(providerId);
            return p ? [p] : [];
          })()
        : getMergedProviders();

      if (targetProviders.length === 0) {
        return {
          ok: false,
          updates: [],
          checkedCount: 0,
          providerId,
          error: 'No marketplace provider registered.',
        };
      }

      const installed = getInstalledUserExtensions(options?.extensionIds);
      if (installed.length === 0) {
        return {
          ok: true,
          updates: [],
          checkedCount: 0,
          providerId: providerId || targetProviders[0]?.id,
        };
      }

      const installedByKey = new Map<string, (typeof installed)[number]>();
      for (const ext of installed) {
        installedByKey.set(ext.id.toLowerCase(), ext);
        if (ext.extensionName && ext.author) {
          installedByKey.set(`${ext.extensionName}.${ext.author}`.toLowerCase(), ext);
        }
      }

      const runtime = await getRuntimePlatformArch();
      const updatesById = new Map<string, MarketplaceExtensionUpdateInfo>();
      const errors: string[] = [];

      const recordCandidate = (candidate: MarketplaceExtensionUpdateInfo) => {
        const key = candidate.id.toLowerCase();
        const local = installedByKey.get(key);
        const currentVersion = candidate.currentVersion || local?.version || '0.0.0';
        const latestVersion = candidate.latestVersion || candidate.item?.version || '';
        if (!latestVersion || compareSemver(latestVersion, currentVersion) <= 0) return;

        const normalized: MarketplaceExtensionUpdateInfo = {
          ...candidate,
          id: local?.id || candidate.id,
          currentVersion,
          latestVersion,
          name: candidate.name || candidate.item?.name || local?.name,
        };

        const existing = updatesById.get(normalized.id.toLowerCase());
        if (!existing || compareSemver(normalized.latestVersion, existing.latestVersion) > 0) {
          updatesById.set(normalized.id.toLowerCase(), normalized);
        }
      };

      for (const provider of targetProviders) {
        if (provider.extensionId) {
          await host.ensureExtensionActivated?.(provider.extensionId);
        }

        if (provider.checkUpdatesCommand) {
          try {
            const raw = await commands.executeCommand<unknown>(provider.checkUpdatesCommand, {
              providerId: provider.id,
              extensions: installed.map((ext) => ({
                id: ext.id,
                extensionName: ext.extensionName,
                author: ext.author,
                version: ext.version,
                runtime: ext.runtime,
              })),
              forceRefresh: Boolean(options?.forceRefresh),
              platform: runtime.platform,
              arch: runtime.arch,
              locale: host.getLocale(),
            });

            if (Array.isArray(raw)) {
              for (const entry of raw) {
                if (!entry || typeof entry !== 'object') continue;
                const rec = entry as Partial<MarketplaceExtensionUpdateInfo>;
                if (!rec.id || !rec.latestVersion) continue;
                recordCandidate({
                  id: String(rec.id),
                  currentVersion: String(rec.currentVersion || ''),
                  latestVersion: String(rec.latestVersion),
                  providerId: rec.providerId || provider.id,
                  name: rec.name,
                  downloadUrl: rec.downloadUrl,
                  fileName: rec.fileName,
                  expectedSha256: rec.expectedSha256,
                  size: rec.size,
                  releaseNotes: rec.releaseNotes,
                  updatedAt: rec.updatedAt,
                  item: rec.item
                    ? normalizeMarketplaceItem(rec.item, provider.id)
                    : undefined,
                });
              }
              continue;
            }

            if (raw && typeof raw === 'object') {
              const obj = raw as Partial<MarketplaceCheckUpdatesResponse>;
              if (obj.ok === false && obj.error) {
                errors.push(obj.error);
              }
              if (Array.isArray(obj.updates)) {
                for (const rec of obj.updates) {
                  if (!rec || !rec.id || !rec.latestVersion) continue;
                  recordCandidate({
                    ...rec,
                    providerId: rec.providerId || provider.id,
                    item: rec.item
                      ? normalizeMarketplaceItem(rec.item, provider.id)
                      : undefined,
                  });
                }
              }
              continue;
            }
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err));
          }
        }

        // Fallback: derive available updates from listExtensions()
        const listed = await marketplace.listExtensions(provider.id, {
          forceRefresh: Boolean(options?.forceRefresh),
        });
        if (!listed.ok && listed.error) {
          errors.push(listed.error);
          continue;
        }
        for (const item of listed.items) {
          const match = installedByKey.get(item.id.toLowerCase());
          if (!match) continue;
          if (compareSemver(item.version, match.version) > 0) {
            recordCandidate({
              id: match.id,
              currentVersion: match.version,
              latestVersion: item.version,
              providerId: item.providerId || provider.id,
              name: item.name || match.name,
              downloadUrl: item.downloadUrl,
              fileName: item.fileName,
              expectedSha256: item.expectedSha256,
              size: item.size,
              updatedAt: item.updatedAt,
              item,
            });
          }
        }
      }

      const updates = Array.from(updatesById.values());
      return {
        ok: updates.length > 0 || errors.length === 0,
        updates,
        checkedCount: installed.length,
        providerId: providerId || targetProviders[0]?.id,
        error: updates.length === 0 && errors.length > 0 ? errors.join('; ') : undefined,
      };
    },
    async updateExtension(
      target: string | MarketplaceExtensionItem | MarketplaceExtensionUpdateInfo,
      providerId?: string,
    ): Promise<MarketplaceInstallResponse> {
      const targetId = typeof target === 'string' ? target.trim() : String(target?.id || '').trim();
      if (!targetId) {
        return { ok: false, error: 'Missing extension ID to update.' };
      }

      const targetProviderId =
        providerId || (typeof target === 'object' && target ? target.providerId : undefined);
      const provider = resolveProvider(targetProviderId);
      if (!provider) {
        return { ok: false, extensionId: targetId, error: 'No marketplace provider registered.' };
      }

      if (provider.extensionId) {
        await host.ensureExtensionActivated?.(provider.extensionId);
      }

      const installed = getInstalledUserExtensions([targetId])[0];
      const currentVersion =
        (isUpdateInfoTarget(target) ? target.currentVersion : undefined) ||
        installed?.version ||
        '';
      let item: MarketplaceExtensionItem | undefined =
        typeof target === 'string'
          ? undefined
          : isUpdateInfoTarget(target)
            ? target.item
            : target;
      const targetVersion =
        typeof target === 'string'
          ? undefined
          : isUpdateInfoTarget(target)
            ? target.latestVersion
            : target.version;
      const directDownloadUrl =
        typeof target === 'object' && target
          ? target.downloadUrl || (isUpdateInfoTarget(target) ? target.item?.downloadUrl : undefined)
          : undefined;
      const directFileName =
        typeof target === 'object' && target
          ? target.fileName || (isUpdateInfoTarget(target) ? target.item?.fileName : undefined)
          : undefined;
      const directSha256 =
        typeof target === 'object' && target
          ? target.expectedSha256 ||
            (isUpdateInfoTarget(target) ? target.item?.expectedSha256 : undefined)
          : undefined;

      const runtime = await getRuntimePlatformArch();

      // 1. Prefer dedicated provider updateCommand if declared
      if (provider.updateCommand) {
        try {
          const raw = await commands.executeCommand<unknown>(provider.updateCommand, {
            providerId: provider.id,
            id: targetId,
            currentVersion,
            targetVersion,
            item,
            platform: runtime.platform,
            arch: runtime.arch,
            locale: host.getLocale(),
          });
          return await installFromDownloadPayload(
            provider,
            {
              id: targetId,
              version: targetVersion,
              downloadUrl: directDownloadUrl,
              fileName: directFileName,
              expectedSha256: directSha256,
            },
            raw,
            true,
          );
        } catch (err) {
          if (typeof directDownloadUrl === 'string' && /^https?:\/\//i.test(directDownloadUrl)) {
            const fileName = directFileName || `${targetId}-${targetVersion || 'latest'}.oix`;
            return downloadAndInstallUrl(
              provider,
              directDownloadUrl,
              fileName,
              directSha256,
              targetId,
              true,
            );
          }
          return {
            ok: false,
            extensionId: targetId,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }

      // 2. Fallback to downloadCommand / installCommand
      if (!item) {
        const listed = await marketplace.listExtensions(provider.id, { forceRefresh: false });
        if (listed.ok) {
          item = listed.items.find((entry) => entry.id.toLowerCase() === targetId.toLowerCase());
        }
      }

      const execCmd = provider.downloadCommand || provider.installCommand;
      if (execCmd) {
        const resolvedItem: MarketplaceExtensionItem = item || {
          id: targetId,
          name: (isUpdateInfoTarget(target) ? target.name : undefined) || installed?.name || targetId,
          author: installed?.author || targetId.split('.').slice(1).join('.') || 'community',
          version: targetVersion || 'latest',
          description: '',
          downloadUrl: directDownloadUrl,
          fileName: directFileName,
          expectedSha256: directSha256,
          providerId: provider.id,
        };
        try {
          const raw = await commands.executeCommand<unknown>(execCmd, {
            providerId: provider.id,
            id: targetId,
            currentVersion,
            targetVersion: resolvedItem.version,
            item: resolvedItem,
            isUpdate: true,
            platform: runtime.platform,
            arch: runtime.arch,
            locale: host.getLocale(),
          });
          return await installFromDownloadPayload(provider, resolvedItem, raw, true);
        } catch (err) {
          if (typeof resolvedItem.downloadUrl === 'string' && /^https?:\/\//i.test(resolvedItem.downloadUrl)) {
            const fileName =
              resolvedItem.fileName || `${targetId}-${resolvedItem.version || 'latest'}.oix`;
            return downloadAndInstallUrl(
              provider,
              resolvedItem.downloadUrl,
              fileName,
              resolvedItem.expectedSha256,
              targetId,
              true,
            );
          }
          return {
            ok: false,
            extensionId: targetId,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }

      if (typeof directDownloadUrl === 'string' && /^https?:\/\//i.test(directDownloadUrl)) {
        const fileName = directFileName || `${targetId}-${targetVersion || 'latest'}.oix`;
        return downloadAndInstallUrl(
          provider,
          directDownloadUrl,
          fileName,
          directSha256,
          targetId,
          true,
        );
      }

      return {
        ok: false,
        extensionId: targetId,
        error: 'Marketplace provider does not support updating this extension.',
      };
    },
    async updateAllExtensions(
      providerId?: string,
      options?: { forceRefresh?: boolean; extensionIds?: string[] },
    ): Promise<MarketplaceBatchUpdateResponse> {
      const checkRes = await marketplace.checkUpdates(providerId, options);
      if (!checkRes.ok && checkRes.updates.length === 0) {
        return {
          ok: false,
          updated: [],
          failed: [],
          requiresRestart: false,
          results: [],
          error: checkRes.error || 'Failed to check extension updates.',
        };
      }

      const updated: string[] = [];
      const failed: Array<{ id: string; error: string }> = [];
      const results: MarketplaceBatchUpdateResponse['results'] = [];
      let requiresRestart = false;

      for (const upd of checkRes.updates) {
        const res = await marketplace.updateExtension(upd, upd.providerId || providerId);
        if (res.ok) {
          updated.push(upd.id);
          if (res.requiresRestart) requiresRestart = true;
          results.push({
            id: upd.id,
            ok: true,
            fromVersion: upd.currentVersion,
            toVersion: upd.latestVersion,
            requiresRestart: res.requiresRestart,
          });
        } else {
          const errMsg = res.error || 'Update failed.';
          failed.push({ id: upd.id, error: errMsg });
          results.push({
            id: upd.id,
            ok: false,
            fromVersion: upd.currentVersion,
            toVersion: upd.latestVersion,
            error: errMsg,
          });
        }
      }

      return {
        ok: failed.length === 0,
        updated,
        failed,
        requiresRestart,
        results,
        error: failed.length > 0 ? failed.map((f) => `${f.id}: ${f.error}`).join('; ') : undefined,
      };
    },
    onDidChangeProviders: emitter.event,
  };

  return { marketplace };
}
