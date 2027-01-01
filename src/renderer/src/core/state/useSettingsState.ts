import { useCallback, useEffect, useState } from 'react';
import { SUPPORTED_LOCALES, resolveLocalizedText, translate } from '../i18n';
import { normalizeFontFamilyPreset } from '../themes';
import type { LocaleCode, LocalizedText, WorkbenchSettings } from '../types';

const STORAGE_SETTINGS_KEY = 'obox.settings.v1';

export const DEFAULT_SETTINGS: WorkbenchSettings = {
  'workbench.locale': 'zh-CN',
  'workbench.colorTheme': 'obsidian-slate',
  'workbench.glassTint': 'auto',
  'workbench.fontFamily': 'harmonyos',
  'workbench.fontSize': 14,
  'workbench.statusBar.visible': true,
  'workbench.activityBar.tooltipDelay': 150,
  'apps.defaultLaunchMode': 'window',
  'apps.backdropBlur': true,
  'window.closeAction': 'tray',
  'window.quickLauncher.enabled': true,
  'window.quickLauncher.openOnClose': false,
  'window.hardwareAcceleration.enabled': false,
  'window.hardwareAcceleration.extensions': [],
  'localization.use24HourClock': true,
  'extensions.allowDynamicMicroApps': true,
  'proxy.enabled': false,
  'proxy.url': '',
  'proxy.strictSSL': true,
  'proxy.bypassList': 'localhost,127.0.0.1,::1',
  'ai.provider': 'openai',
  'ai.baseUrl': 'https://api.openai.com/v1',
  'ai.apiKey': '',
  'ai.model': 'gpt-4o-mini',
  'ai.contextLength': 128000,
  'ai.maxTokens': 4096,
  'ai.temperature': 0.7,
  'ai.systemPrompt': '',
  'web.host': '127.0.0.1',
  'web.port': 18080,
  'web.commandApiEnabled': true,
  'updater.providerId': '',
  'updater.autoCheck': false,
};

function loadStoredSettings(): WorkbenchSettings {
  let base: WorkbenchSettings = { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (raw) {
      base = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    }
  } catch {
    base = { ...DEFAULT_SETTINGS };
  }

  base['workbench.fontFamily'] = normalizeFontFamilyPreset(base['workbench.fontFamily']);

  if (typeof window !== 'undefined' && window.location.hash.startsWith('#window?')) {
    const params = new URLSearchParams(window.location.hash.slice('#window?'.length));
    const theme = params.get('theme');
    const glassTint = params.get('glassTint');
    const locale = params.get('locale');
    const fontFamily = params.get('fontFamily');
    const fontSize = Number(params.get('fontSize'));
    if (theme) base['workbench.colorTheme'] = theme;
    if (
      glassTint === 'auto' ||
      glassTint === 'ocean' ||
      glassTint === 'aurora' ||
      glassTint === 'emerald' ||
      glassTint === 'amber' ||
      glassTint === 'rose' ||
      glassTint === 'neutral'
    ) {
      base['workbench.glassTint'] = glassTint;
    }
    if (locale === 'zh-CN' || locale === 'en-US' || locale === 'ja-JP') {
      base['workbench.locale'] = locale;
    }
    if (fontFamily) {
      base['workbench.fontFamily'] = normalizeFontFamilyPreset(fontFamily);
    }
    if (!Number.isNaN(fontSize) && fontSize >= 11 && fontSize <= 22) {
      base['workbench.fontSize'] = fontSize;
    }
  }

  if (!Array.isArray(base['window.hardwareAcceleration.extensions'])) {
    base['window.hardwareAcceleration.extensions'] = [];
  }

  return base;
}

export function useSettingsState() {
  const [settings, setSettings] = useState<WorkbenchSettings>(loadStoredSettings);
  const locale: LocaleCode = settings['workbench.locale'];

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage error
    }
  }, [settings]);

  useEffect(() => {
    const syncFromStorage = () => {
      const fresh = loadStoredSettings();
      setSettings((prev) => (JSON.stringify(prev) === JSON.stringify(fresh) ? prev : fresh));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_SETTINGS_KEY || event.key === null) {
        syncFromStorage();
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', syncFromStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', syncFromStorage);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translate(locale, key, params),
    [locale],
  );

  const rt = useCallback(
    (value: LocalizedText) => resolveLocalizedText(value, locale),
    [locale],
  );

  const updateSetting = useCallback(
    <K extends keyof WorkbenchSettings>(key: K, value: WorkbenchSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const replaceSettings = useCallback((next: WorkbenchSettings) => {
    setSettings({ ...DEFAULT_SETTINGS, ...next });
  }, []);

  const resetSetting = useCallback((key: keyof WorkbenchSettings) => {
    setSettings((prev) => ({ ...prev, [key]: DEFAULT_SETTINGS[key] }));
  }, []);

  const resetAllSettings = useCallback(() => {
    setSettings({ ...DEFAULT_SETTINGS });
  }, []);

  const cycleLocale = useCallback(() => {
    const idx = SUPPORTED_LOCALES.findIndex((l) => l.code === locale);
    const next = SUPPORTED_LOCALES[(idx + 1) % SUPPORTED_LOCALES.length];
    updateSetting('workbench.locale', next.code);
  }, [locale, updateSetting]);

  return {
    settings,
    locale,
    t,
    rt,
    updateSetting,
    replaceSettings,
    resetSetting,
    resetAllSettings,
    cycleLocale,
  };
}
