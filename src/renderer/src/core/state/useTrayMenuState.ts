import { useEffect, useMemo, useState } from 'react';
import type { TrayMenuItemIpcPayload } from '../../../../preload/index.d';
import type { OboxAPI } from '../../api/types';
import type { OboxElectronAPI } from '../electronBridge';
import type { ResolvedThemePayload } from '../themes';
import type {
  FontFamilyPreset,
  LocaleCode,
  LocalizedText,
  ResolvedKeybinding,
  TrayMenuContribution,
} from '../types';

function isMainWorkbenchWindow(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hash || '';
  return (
    h !== '#launcher' &&
    h !== '#notification' &&
    h !== '#tray-menu' &&
    h !== '#record-frame' &&
    !h.startsWith('#screen-overlay') &&
    !h.startsWith('#window?')
  );
}

export function useTrayMenuState(deps: {
  oboxApi: OboxAPI;
  electronBridge: OboxElectronAPI;
  manifestTrayMenus: TrayMenuContribution[];
  resolvedKeybindings: ResolvedKeybinding[];
  locale: LocaleCode;
  activeThemeId: string;
  resolvedTheme: ResolvedThemePayload;
  fontSize: number;
  fontFamily: FontFamilyPreset;
  rt: (value: LocalizedText) => string;
}) {
  const {
    oboxApi,
    electronBridge,
    manifestTrayMenus,
    resolvedKeybindings,
    locale,
    activeThemeId,
    resolvedTheme,
    fontSize,
    fontFamily,
    rt,
  } = deps;

  const [runtimeVersion, setRuntimeVersion] = useState(0);

  useEffect(() => {
    const disp = oboxApi.tray.onDidChange(() => {
      setRuntimeVersion((v) => v + 1);
    });
    return () => disp.dispose();
  }, [oboxApi]);

  const shortcutByCommand = useMemo(() => {
    const map = new Map<string, string>();
    for (const kb of resolvedKeybindings) {
      if (kb.effective && kb.key && !map.has(kb.command)) {
        map.set(kb.command, kb.key);
      }
    }
    return map;
  }, [resolvedKeybindings]);

  const registeredTrayMenuItems = useMemo<TrayMenuItemIpcPayload[]>(() => {
    void runtimeVersion;
    const merged = new Map<string, TrayMenuContribution>();
    for (const item of manifestTrayMenus) {
      merged.set(item.id, item);
    }
    for (const item of oboxApi.tray.listMenuItems()) {
      const existing = merged.get(item.id);
      merged.set(item.id, existing ? { ...existing, ...item } : item);
    }
    return Array.from(merged.values())
      .sort((a, b) => (a.order ?? 50) - (b.order ?? 50))
      .map((item) => ({
        id: item.id,
        extensionId: item.extensionId,
        label: rt(item.label),
        icon: item.icon,
        shortcut:
          (item.command ? shortcutByCommand.get(item.command) : undefined) ||
          item.shortcut ||
          undefined,
        command: item.command,
        args: item.args,
        order: item.order ?? 50,
        separatorBefore: item.separatorBefore,
        separatorAfter: item.separatorAfter,
        danger: item.danger,
        customHtml: item.customHtml,
        height: item.height,
        actions: Array.isArray(item.actions)
          ? item.actions
              .filter((a) => Boolean(a && a.id && a.command))
              .map((a) => ({
                id: a.id,
                label: rt(a.label),
                icon: a.icon,
                shortcut: shortcutByCommand.get(a.command) || a.shortcut || undefined,
                command: a.command,
                args: a.args,
                danger: a.danger,
              }))
          : undefined,
      }));
  }, [manifestTrayMenus, oboxApi, rt, runtimeVersion, shortcutByCommand]);

  const itemsSignature = useMemo(
    () => JSON.stringify(registeredTrayMenuItems),
    [registeredTrayMenuItems],
  );

  useEffect(() => {
    if (!isMainWorkbenchWindow()) return;
    void electronBridge.syncTrayMenuItems(registeredTrayMenuItems).catch(() => {});
  }, [electronBridge, itemsSignature, registeredTrayMenuItems]);

  useEffect(() => {
    if (!isMainWorkbenchWindow()) return;
    void electronBridge
      .syncTrayMenuAppearance({
        locale,
        themeId: activeThemeId,
        resolvedTheme,
        fontSize,
        fontFamily,
      })
      .catch(() => {});
  }, [activeThemeId, electronBridge, fontFamily, fontSize, locale, resolvedTheme]);

  useEffect(() => {
    if (!isMainWorkbenchWindow()) return;
    const unsub = electronBridge.onTrayMenuCommand((event) => {
      if (!event?.command) return;
      void oboxApi.commands.executeCommand(event.command, ...(event.args ?? []));
    });
    return () => unsub();
  }, [electronBridge, oboxApi]);

  return {
    registeredTrayMenuItems,
  };
}
