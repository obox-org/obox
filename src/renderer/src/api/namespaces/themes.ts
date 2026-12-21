import type { ThemeContribution } from '../../core/types';
import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxThemesAPI } from '../types';

export function createThemesNamespace(host: OboxHostBridge) {
  const rawThemeEmitter = new EventEmitter<ThemeContribution>();

  const themes: OboxThemesAPI = {
    getAll: () => host.getRegisteredThemes(),
    getActiveTheme: () => host.getActiveTheme(),
    setTheme: (themeId: string) => host.setTheme(themeId),
    onDidChangeTheme: rawThemeEmitter.event,
  };

  return {
    themes,
    fireThemeChanged: (theme: ThemeContribution) => rawThemeEmitter.fire(theme),
  };
}
