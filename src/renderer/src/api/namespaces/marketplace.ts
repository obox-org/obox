import type {
  MarketplaceExtensionItem,
  MarketplaceInstallResponse,
  MarketplaceListResponse,
  MarketplaceProviderContribution,
} from '../../core/types';
import { Disposable } from '../primitives/Disposable';
import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxCommandsAPI, OboxMarketplaceAPI } from '../types';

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
      }
      if (item.readmeUrl && /^https?:\/\//i.test(item.readmeUrl)) {
        const res = await host.electronBridge.netFetch(item.readmeUrl, {
          method: 'GET',
          timeoutMs: 15_000,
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
      const raw = await commands.executeCommand<unknown>(execCmd, {
        providerId: provider.id,
        id: item.id,
        item,
        platform: runtime.platform,
        arch: runtime.arch,
        locale: host.getLocale(),
      });
      if (!raw || typeof raw !== 'object') {
        return { ok: false, error: 'Marketplace provider returned an invalid download payload.' };
      }
      const payload = raw as {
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
      };
      if (payload.ok === false) {
        return { ok: false, error: payload.error || 'Marketplace install failed.' };
      }
      if (payload.installed) {
        await host.rescanExtensions();
        return {
          ok: true,
          extensionId: payload.extensionId || item.id,
          isUpdate: payload.isUpdate,
          requiresRestart: payload.requiresRestart,
        };
      }
      if (typeof payload.filePath === 'string' && payload.filePath.trim()) {
        const res = await host.electronBridge.installOixFromPath(payload.filePath.trim());
        if (res.ok) await host.rescanExtensions();
        return {
          ok: res.ok,
          extensionId: res.extensionId || item.id,
          isUpdate: res.isUpdate,
          requiresRestart: res.requiresRestart,
          error: res.error,
        };
      }
      if (typeof payload.bytesBase64 === 'string' && payload.bytesBase64.trim()) {
        const bytes = decodeBase64ToUint8Array(payload.bytesBase64.trim());
        const hashCheck = await verifySha256IfProvided(
          bytes,
          payload.expectedSha256 || item.expectedSha256,
        );
        if (!hashCheck.ok) {
          return { ok: false, error: hashCheck.error };
        }
        const fileName = payload.fileName || item.fileName || `${item.id}-${item.version}.oix`;
        const res = await host.electronBridge.installOixBuffer(fileName, bytes);
        if (res.ok) await host.rescanExtensions();
        return {
          ok: res.ok,
          extensionId: res.extensionId || item.id,
          isUpdate: res.isUpdate,
          requiresRestart: res.requiresRestart,
          error: res.error,
        };
      }
      const dlUrl = payload.downloadUrl || item.downloadUrl;
      if (typeof dlUrl === 'string' && /^https?:\/\//i.test(dlUrl)) {
        const fetched = await host.electronBridge.netFetch(dlUrl, {
          method: 'GET',
          responseType: 'base64',
          timeoutMs: 120_000,
          extensionId: provider.extensionId,
        });
        if (!fetched.ok) {
          return { ok: false, error: fetched.error || `HTTP ${fetched.status}` };
        }
        const bytes = decodeBase64ToUint8Array(fetched.body);
        const hashCheck = await verifySha256IfProvided(
          bytes,
          payload.expectedSha256 || item.expectedSha256,
        );
        if (!hashCheck.ok) {
          return { ok: false, error: hashCheck.error };
        }
        const fileName = payload.fileName || item.fileName || `${item.id}-${item.version}.oix`;
        const res = await host.electronBridge.installOixBuffer(fileName, bytes);
        if (res.ok) await host.rescanExtensions();
        return {
          ok: res.ok,
          extensionId: res.extensionId || item.id,
          isUpdate: res.isUpdate,
          requiresRestart: res.requiresRestart,
          error: res.error,
        };
      }
      return {
        ok: false,
        error: 'Provider did not return an .oix package path, buffer, or download URL.',
      };
    },
    onDidChangeProviders: emitter.event,
  };

  return { marketplace };
}
