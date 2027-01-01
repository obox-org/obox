import { FALLBACK_THEME } from '../themes';
import type {
  ActivityBarContribution,
  AppContribution,
  CommandContribution,
  ExtensionManifest,
  ExtensionRecord,
  KeybindingContribution,
  LocalizedText,
  MarketplaceProviderContribution,
  SearchProviderContribution,
  SettingSchemaContribution,
  StatusBarContribution,
  ThemeContribution,
  TrayMenuContribution,
  UpdateProviderContribution,
  ViewContribution,
} from '../types';

export interface PersistedExtFlags {
  [extId: string]: { installed: boolean; enabled: boolean };
}

export interface RegisteredAppItem {
  app: AppContribution;
  extensionId: string;
  extensionName: LocalizedText;
}

export interface RegisteredViewItem extends ViewContribution {
  extensionId: string;
}

export interface AggregatedContributions {
  activityBarItems: ActivityBarContribution[];
  registeredViews: RegisteredViewItem[];
  registeredCommands: CommandContribution[];
  statusBarItems: StatusBarContribution[];
  registeredApps: RegisteredAppItem[];
  registeredThemes: ThemeContribution[];
  extensionSettingSchemas: SettingSchemaContribution[];
  manifestSearchProviders: SearchProviderContribution[];
  manifestMarketplaceProviders: MarketplaceProviderContribution[];
  manifestUpdateProviders: UpdateProviderContribution[];
  manifestKeybindings: KeybindingContribution[];
  manifestTrayMenus: TrayMenuContribution[];
}

export function buildExtensionRecords(
  oixManifests: ExtensionManifest[],
  scannedExtensions: ExtensionManifest[],
  extFlags: PersistedExtFlags,
): ExtensionRecord[] {
  const records: ExtensionRecord[] = [];
  const seen = new Set<string>();

  const pushManifest = (manifest: ExtensionManifest) => {
    if (seen.has(manifest.id)) return;
    seen.add(manifest.id);
    const override = extFlags[manifest.id];
    const installed = manifest.system || manifest.locked ? true : (override?.installed ?? true);
    const enabled = manifest.locked ? true : (override?.enabled ?? true);
    if (installed) {
      records.push({ manifest, installed: true, enabled, installedAt: 1 });
    }
  };

  for (const m of scannedExtensions) pushManifest(m);
  for (const m of oixManifests) pushManifest(m);

  return records.sort((a, b) => {
    if (a.manifest.locked !== b.manifest.locked) return a.manifest.locked ? -1 : 1;
    if (a.manifest.system !== b.manifest.system) return a.manifest.system ? -1 : 1;
    return a.manifest.id.localeCompare(b.manifest.id);
  });
}

export function collectExtensionContributions(
  enabledExtensions: ExtensionRecord[],
): AggregatedContributions {
  const activityBarItems: ActivityBarContribution[] = [];
  const registeredViews: RegisteredViewItem[] = [];
  const registeredCommands: CommandContribution[] = [];
  const statusBarItems: StatusBarContribution[] = [];
  const registeredApps: RegisteredAppItem[] = [];
  const registeredThemes: ThemeContribution[] = [];
  const extensionSettingSchemas: SettingSchemaContribution[] = [];
  const manifestSearchProviders: SearchProviderContribution[] = [];
  const manifestMarketplaceProviders: MarketplaceProviderContribution[] = [];
  const manifestUpdateProviders: UpdateProviderContribution[] = [];
  const manifestKeybindings: KeybindingContribution[] = [];
  const manifestTrayMenus: TrayMenuContribution[] = [];
  const seenThemes = new Set<string>();

  for (const rec of enabledExtensions) {
    const c = rec.manifest?.contributes ?? {};
    const sourceType: 'system' | 'user' = rec.manifest.system ? 'system' : 'user';
    if (c.activityBar) activityBarItems.push(...c.activityBar);
    if (c.commands) registeredCommands.push(...c.commands);
    if (c.statusBar) statusBarItems.push(...c.statusBar);
    if (c.settings) {
      for (const setting of c.settings) {
        extensionSettingSchemas.push({
          ...setting,
          extensionId: rec.manifest.id,
          extensionName: rec.manifest.name,
        });
      }
    }
    if (c.searchProviders) {
      for (const provider of c.searchProviders) {
        manifestSearchProviders.push({ ...provider, extensionId: rec.manifest.id });
      }
    }
    if (c.marketplaceProviders) {
      for (const provider of c.marketplaceProviders) {
        if (!provider?.id || !provider.listCommand || !(provider.downloadCommand || provider.installCommand)) continue;
        manifestMarketplaceProviders.push({ ...provider, extensionId: rec.manifest.id });
      }
    }
    if (c.updateProviders) {
      for (const provider of c.updateProviders) {
        if (!provider?.id || !provider.checkCommand || !provider.downloadCommand) continue;
        manifestUpdateProviders.push({ ...provider, extensionId: rec.manifest.id });
      }
    }
    if (c.keybindings) {
      c.keybindings.forEach((kb, idx) => {
        if (!kb || !kb.command) return;
        manifestKeybindings.push({
          ...kb,
          id: kb.id || `${rec.manifest.id}:${kb.command}:${idx}`,
          scope: kb.scope === 'global' ? 'global' : 'internal',
          extensionId: rec.manifest.id,
          extensionName: rec.manifest.name,
          sourceType,
        });
      });
    }
    if (c.trayMenus) {
      c.trayMenus.forEach((item, idx) => {
        if (!item) return;
        const hasActions = Array.isArray(item.actions) && item.actions.length > 0;
        if (!item.command && !hasActions) return;
        manifestTrayMenus.push({
          ...item,
          id: item.id || `${rec.manifest.id}:tray:${idx}`,
          extensionId: rec.manifest.id,
          extensionName: rec.manifest.name,
        });
      });
    }

    for (const view of c.views ?? []) {
      registeredViews.push({ ...view, extensionId: rec.manifest.id });
    }
    for (const app of c.apps ?? []) {
      registeredApps.push({ app, extensionId: rec.manifest.id, extensionName: rec.manifest.name });
    }
    for (const theme of c.themes ?? []) {
      if (!seenThemes.has(theme.id)) {
        seenThemes.add(theme.id);
        registeredThemes.push(theme);
      }
    }
  }

  activityBarItems.sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  statusBarItems.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  manifestSearchProviders.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  manifestMarketplaceProviders.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  manifestUpdateProviders.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  manifestTrayMenus.sort((a, b) => (a.order ?? 50) - (b.order ?? 50));

  return {
    activityBarItems,
    registeredViews,
    registeredCommands,
    statusBarItems,
    registeredApps,
    registeredThemes: registeredThemes.length > 0 ? registeredThemes : [FALLBACK_THEME],
    extensionSettingSchemas,
    manifestSearchProviders,
    manifestMarketplaceProviders,
    manifestUpdateProviders,
    manifestKeybindings,
    manifestTrayMenus,
  };
}
