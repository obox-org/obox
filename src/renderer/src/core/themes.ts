import type {
  FontFamilyPreset,
  GlassTintPreset,
  LocalizedText,
  ThemeContribution,
  ThemeTokens,
} from './types';

export const HARMONYOS_FONT_STACK =
  "'HarmonyOS Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";

export const SYSTEM_FONT_STACK =
  "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif";

export interface FontFamilyPresetInfo {
  id: FontFamilyPreset;
  css: string;
}

export const FONT_FAMILY_PRESETS: FontFamilyPresetInfo[] = [
  { id: 'harmonyos', css: HARMONYOS_FONT_STACK },
  { id: 'system', css: SYSTEM_FONT_STACK },
];

export function normalizeFontFamilyPreset(raw: unknown): FontFamilyPreset {
  if (typeof raw !== 'string') return 'harmonyos';
  const cleaned = raw
    .replace(/[\r\n\t;{}<>"]/g, '')
    .trim()
    .slice(0, 120);
  if (!cleaned || cleaned === 'harmonyos') return 'harmonyos';
  if (cleaned === 'system') return 'system';
  return cleaned;
}

export function resolveFontFamilyCss(preset?: FontFamilyPreset): string {
  const normalized = normalizeFontFamilyPreset(preset);
  if (normalized === 'harmonyos') return HARMONYOS_FONT_STACK;
  if (normalized === 'system') return SYSTEM_FONT_STACK;
  const escaped = normalized.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return `'${escaped}', system-ui, -apple-system, BlinkMacSystemFont, sans-serif`;
}

export const FALLBACK_THEME: ThemeContribution = {
  id: 'obsidian-slate',
  label: { 'zh-CN': '黑曜深灰', 'en-US': 'Obsidian Slate', 'ja-JP': 'オブシディアン・スレート' },
  type: 'dark',
  tokens: {
    bg: '#121417',
    surface: '#181b20',
    surfaceElevated: '#20242b',
    surfaceHover: '#262b33',
    titlebar: '#0f1114',
    activitybar: '#14171b',
    sidebar: '#16191e',
    statusbar: '#0f1114',
    statusbarText: '#a1a9b8',
    border: '#262b34',
    borderStrong: '#363d49',
    text: '#eef1f6',
    textSecondary: '#a8b0be',
    textMuted: '#727b8a',
    accent: '#3b82f6',
    accentHover: '#2563eb',
    accentFg: '#ffffff',
    accentSoft: 'rgba(59, 130, 246, 0.15)',
    inputBg: '#111418',
  },
};

export interface GlassTintPresetInfo {
  id: GlassTintPreset;
  label: LocalizedText;
  swatch: string;
}

export const GLASS_TINT_PRESETS: GlassTintPresetInfo[] = [
  {
    id: 'auto',
    label: { 'zh-CN': '环境自适应', 'en-US': 'Ambient Auto', 'ja-JP': '環境自動適応' },
    swatch: 'linear-gradient(135deg, #38bdf8 0%, #818cf8 55%, #f472b6 100%)',
  },
  {
    id: 'ocean',
    label: { 'zh-CN': '深海蔚蓝', 'en-US': 'Ocean', 'ja-JP': 'オーシャン' },
    swatch: 'linear-gradient(135deg, #0ea5e9 0%, #2563eb 100%)',
  },
  {
    id: 'aurora',
    label: { 'zh-CN': '极光幻紫', 'en-US': 'Aurora', 'ja-JP': 'オーロラ' },
    swatch: 'linear-gradient(135deg, #8b5cf6 0%, #38bdf8 100%)',
  },
  {
    id: 'emerald',
    label: { 'zh-CN': '翠影清岚', 'en-US': 'Emerald', 'ja-JP': 'エメラルド' },
    swatch: 'linear-gradient(135deg, #10b981 0%, #06b6d4 100%)',
  },
  {
    id: 'amber',
    label: { 'zh-CN': '琥珀暖光', 'en-US': 'Amber', 'ja-JP': 'アンバー' },
    swatch: 'linear-gradient(135deg, #f59e0b 0%, #fb7185 100%)',
  },
  {
    id: 'rose',
    label: { 'zh-CN': '霞光玫瑰', 'en-US': 'Rose', 'ja-JP': 'ローズ' },
    swatch: 'linear-gradient(135deg, #f43f5e 0%, #c084fc 100%)',
  },
  {
    id: 'neutral',
    label: { 'zh-CN': '纯净霜晶', 'en-US': 'Crystal', 'ja-JP': 'クリスタル' },
    swatch: 'linear-gradient(135deg, #cbd5e1 0%, #64748b 100%)',
  },
];

interface GlassChromaticProfile {
  tintLight: string;
  tintDark: string;
  causticLight: string;
  causticDark: string;
  backdropLight: string;
  backdropDark: string;
  accentLight?: string;
  accentDark?: string;
}

const GLASS_PROFILES: Record<Exclude<GlassTintPreset, 'auto'>, GlassChromaticProfile> = {
  ocean: {
    tintLight: 'rgba(14, 165, 233, 0.11)',
    tintDark: 'rgba(56, 189, 248, 0.12)',
    causticLight: 'rgba(56, 189, 248, 0.34)',
    causticDark: 'rgba(56, 189, 248, 0.28)',
    backdropLight:
      'radial-gradient(110% 85% at 10% 4%, rgba(56, 189, 248, 0.30) 0%, transparent 56%), radial-gradient(95% 85% at 92% 96%, rgba(59, 130, 246, 0.26) 0%, transparent 58%), radial-gradient(70% 60% at 62% 28%, rgba(186, 230, 253, 0.40) 0%, transparent 62%), linear-gradient(148deg, #e2eefc 0%, #eef5fe 48%, #ddeafb 100%)',
    backdropDark:
      'radial-gradient(110% 85% at 12% 4%, rgba(14, 165, 233, 0.28) 0%, transparent 54%), radial-gradient(95% 85% at 90% 96%, rgba(37, 99, 235, 0.26) 0%, transparent 56%), radial-gradient(70% 55% at 65% 24%, rgba(56, 189, 248, 0.14) 0%, transparent 60%), linear-gradient(148deg, #070d18 0%, #0c1728 52%, #08101e 100%)',
    accentLight: '#007aff',
    accentDark: '#38bdf8',
  },
  aurora: {
    tintLight: 'rgba(139, 92, 246, 0.10)',
    tintDark: 'rgba(167, 139, 250, 0.13)',
    causticLight: 'rgba(167, 139, 250, 0.34)',
    causticDark: 'rgba(167, 139, 250, 0.30)',
    backdropLight:
      'radial-gradient(115% 85% at 8% 4%, rgba(139, 92, 246, 0.26) 0%, transparent 56%), radial-gradient(95% 85% at 92% 96%, rgba(56, 189, 248, 0.26) 0%, transparent 56%), radial-gradient(70% 55% at 62% 22%, rgba(232, 121, 249, 0.20) 0%, transparent 60%), linear-gradient(145deg, #ece8fb 0%, #f1f2fd 50%, #e5effc 100%)',
    backdropDark:
      'radial-gradient(115% 85% at 10% 4%, rgba(139, 92, 246, 0.28) 0%, transparent 54%), radial-gradient(95% 85% at 90% 96%, rgba(56, 189, 248, 0.22) 0%, transparent 56%), radial-gradient(70% 55% at 66% 24%, rgba(217, 70, 239, 0.14) 0%, transparent 60%), linear-gradient(148deg, #0c0a1a 0%, #121229 52%, #0a1222 100%)',
    accentLight: '#7c3aed',
    accentDark: '#a78bfa',
  },
  emerald: {
    tintLight: 'rgba(16, 185, 129, 0.10)',
    tintDark: 'rgba(52, 211, 153, 0.12)',
    causticLight: 'rgba(52, 211, 153, 0.32)',
    causticDark: 'rgba(45, 212, 191, 0.28)',
    backdropLight:
      'radial-gradient(115% 85% at 10% 4%, rgba(16, 185, 129, 0.24) 0%, transparent 56%), radial-gradient(95% 85% at 92% 96%, rgba(6, 182, 212, 0.24) 0%, transparent 56%), radial-gradient(65% 55% at 65% 24%, rgba(167, 243, 208, 0.36) 0%, transparent 60%), linear-gradient(148deg, #e2f5ef 0%, #edf8f6 50%, #e0f1f5 100%)',
    backdropDark:
      'radial-gradient(115% 85% at 10% 4%, rgba(16, 185, 129, 0.24) 0%, transparent 54%), radial-gradient(95% 85% at 90% 96%, rgba(6, 182, 212, 0.22) 0%, transparent 56%), radial-gradient(65% 55% at 65% 24%, rgba(45, 212, 191, 0.13) 0%, transparent 60%), linear-gradient(148deg, #071412 0%, #0b1e1c 52%, #08161a 100%)',
    accentLight: '#059669',
    accentDark: '#34d399',
  },
  amber: {
    tintLight: 'rgba(245, 158, 11, 0.10)',
    tintDark: 'rgba(251, 191, 36, 0.11)',
    causticLight: 'rgba(251, 191, 36, 0.34)',
    causticDark: 'rgba(251, 146, 60, 0.26)',
    backdropLight:
      'radial-gradient(115% 85% at 10% 4%, rgba(251, 191, 36, 0.28) 0%, transparent 56%), radial-gradient(95% 85% at 92% 96%, rgba(251, 113, 133, 0.24) 0%, transparent 56%), radial-gradient(65% 55% at 62% 24%, rgba(254, 243, 199, 0.44) 0%, transparent 60%), linear-gradient(148deg, #fbf0e1 0%, #fcf6ed 50%, #faeae6 100%)',
    backdropDark:
      'radial-gradient(115% 85% at 10% 4%, rgba(245, 158, 11, 0.24) 0%, transparent 54%), radial-gradient(95% 85% at 90% 96%, rgba(244, 63, 94, 0.20) 0%, transparent 56%), radial-gradient(65% 55% at 65% 24%, rgba(251, 146, 60, 0.13) 0%, transparent 60%), linear-gradient(148deg, #171009 0%, #20150e 52%, #180f12 100%)',
    accentLight: '#d97706',
    accentDark: '#fbbf24',
  },
  rose: {
    tintLight: 'rgba(244, 63, 94, 0.10)',
    tintDark: 'rgba(251, 113, 133, 0.12)',
    causticLight: 'rgba(251, 113, 133, 0.32)',
    causticDark: 'rgba(244, 114, 182, 0.28)',
    backdropLight:
      'radial-gradient(115% 85% at 10% 4%, rgba(244, 114, 182, 0.28) 0%, transparent 56%), radial-gradient(95% 85% at 92% 96%, rgba(192, 132, 252, 0.26) 0%, transparent 56%), radial-gradient(65% 55% at 62% 24%, rgba(255, 228, 230, 0.45) 0%, transparent 60%), linear-gradient(148deg, #fbe8f0 0%, #fbf1f7 50%, #f2e8fb 100%)',
    backdropDark:
      'radial-gradient(115% 85% at 10% 4%, rgba(244, 63, 94, 0.24) 0%, transparent 54%), radial-gradient(95% 85% at 90% 96%, rgba(168, 85, 247, 0.24) 0%, transparent 56%), radial-gradient(65% 55% at 65% 24%, rgba(244, 114, 182, 0.14) 0%, transparent 60%), linear-gradient(148deg, #180b13 0%, #21101d 52%, #160e20 100%)',
    accentLight: '#e11d48',
    accentDark: '#fb7185',
  },
  neutral: {
    tintLight: 'rgba(255, 255, 255, 0.14)',
    tintDark: 'rgba(226, 232, 240, 0.06)',
    causticLight: 'rgba(255, 255, 255, 0.55)',
    causticDark: 'rgba(226, 232, 240, 0.20)',
    backdropLight:
      'radial-gradient(115% 85% at 12% 4%, rgba(226, 232, 240, 0.55) 0%, transparent 58%), radial-gradient(95% 85% at 88% 96%, rgba(203, 213, 225, 0.42) 0%, transparent 58%), linear-gradient(148deg, #edf0f5 0%, #f5f7fa 50%, #e7ebf2 100%)',
    backdropDark:
      'radial-gradient(115% 85% at 12% 4%, rgba(148, 163, 184, 0.16) 0%, transparent 56%), radial-gradient(95% 85% at 88% 96%, rgba(100, 116, 139, 0.16) 0%, transparent 56%), linear-gradient(148deg, #0b0d12 0%, #11151d 52%, #0c0f15 100%)',
  },
};

function resolveAmbientAutoPreset(): Exclude<GlassTintPreset, 'auto'> {
  const hour = new Date().getHours();
  if (hour >= 6 && hour < 11) return 'emerald';
  if (hour >= 11 && hour < 17) return 'ocean';
  if (hour >= 17 && hour < 20) return 'amber';
  return 'aurora';
}

export interface ApplyThemeOptions {
  glassTint?: GlassTintPreset;
  prefersDark?: boolean;
  fontFamily?: FontFamilyPreset;
}

export function resolveEffectiveTheme(
  theme: ThemeContribution,
  prefersDark?: boolean,
): { type: 'dark' | 'light'; tokens: ThemeTokens } {
  const effectiveType: 'dark' | 'light' =
    theme.glassAdaptive && typeof prefersDark === 'boolean'
      ? prefersDark
        ? 'dark'
        : 'light'
      : theme.type;

  const override = theme.glassAdaptive ? theme.adaptiveTokens?.[effectiveType] : undefined;
  return {
    type: effectiveType,
    tokens: override ? { ...theme.tokens, ...override } : theme.tokens,
  };
}

export interface ResolvedThemePayload {
  themeId: string;
  themeType: 'dark' | 'light';
  glass: boolean;
  glassDynamic: boolean;
  glassAdaptive: boolean;
  glassTint: GlassTintPreset;
  tokens: Record<string, string>;
}

export function buildResolvedThemePayload(
  theme: ThemeContribution,
  options?: ApplyThemeOptions,
): ResolvedThemePayload {
  const resolved = resolveEffectiveTheme(theme, options?.prefersDark);
  const effectiveType = resolved.type;
  const t = resolved.tokens;
  const isGlass = Boolean(theme.glass);
  const tintSetting: GlassTintPreset = options?.glassTint ?? 'auto';
  const resolvedPresetKey: Exclude<GlassTintPreset, 'auto'> =
    tintSetting === 'auto' ? resolveAmbientAutoPreset() : tintSetting;
  const chromatic = GLASS_PROFILES[resolvedPresetKey];

  const effectiveAccent =
    isGlass && tintSetting !== 'auto'
      ? (effectiveType === 'dark' ? chromatic.accentDark : chromatic.accentLight) ?? t.accent
      : t.accent;

  const tokens: Record<string, string> = {
    bg: t.bg,
    surface: t.surface,
    surfaceElevated: t.surfaceElevated,
    surfaceHover: t.surfaceHover,
    titlebar: t.titlebar,
    activitybar: t.activitybar,
    sidebar: t.sidebar,
    statusbar: t.statusbar,
    statusbarText: t.statusbarText,
    border: t.border,
    borderStrong: t.borderStrong,
    text: t.text,
    textSecondary: t.textSecondary,
    textMuted: t.textMuted,
    accent: effectiveAccent,
    accentHover: t.accentHover,
    accentFg: t.accentFg,
    accentSoft: t.accentSoft,
    inputBg: t.inputBg,
  };

  if (isGlass) {
    const useCustomTint = tintSetting !== 'auto';
    tokens.glassBlur = t.glassBlur ?? '24px';
    tokens.glassSaturate = t.glassSaturate ?? '195%';
    tokens.glassSpecular =
      t.glassSpecular ??
      (effectiveType === 'dark' ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.88)');
    tokens.glassRim =
      t.glassRim ??
      (effectiveType === 'dark' ? 'rgba(255, 255, 255, 0.11)' : 'rgba(255, 255, 255, 0.62)');
    tokens.glassTint = useCustomTint
      ? effectiveType === 'dark'
        ? chromatic.tintDark
        : chromatic.tintLight
      : t.glassTint ?? (effectiveType === 'dark' ? chromatic.tintDark : chromatic.tintLight);
    tokens.glassCaustic = useCustomTint
      ? effectiveType === 'dark'
        ? chromatic.causticDark
        : chromatic.causticLight
      : t.glassCaustic ??
        (effectiveType === 'dark' ? chromatic.causticDark : chromatic.causticLight);
    tokens.glassBackdrop = useCustomTint
      ? effectiveType === 'dark'
        ? chromatic.backdropDark
        : chromatic.backdropLight
      : t.glassBackdrop ??
        (effectiveType === 'dark' ? chromatic.backdropDark : chromatic.backdropLight);
    tokens.glassShadow =
      t.glassShadow ??
      (effectiveType === 'dark'
        ? '0 14px 36px -14px rgba(0, 0, 0, 0.72)'
        : '0 12px 32px -14px rgba(15, 23, 42, 0.18)');
  }

  return {
    themeId: theme.id,
    themeType: effectiveType,
    glass: isGlass,
    glassDynamic: isGlass && theme.glassDynamic !== false,
    glassAdaptive: isGlass && Boolean(theme.glassAdaptive),
    glassTint: tintSetting,
    tokens,
  };
}

let themeSwitchRaf1 = 0;
let themeSwitchRaf2 = 0;

function setRootStyleIfChanged(root: HTMLElement, prop: string, value: string): void {
  if (root.style.getPropertyValue(prop) !== value) {
    root.style.setProperty(prop, value);
  }
}

function removeRootStyleIfPresent(root: HTMLElement, prop: string): void {
  if (root.style.getPropertyValue(prop) !== '') {
    root.style.removeProperty(prop);
  }
}

function suppressTransitionsForThemeSwitch(root: HTMLElement): void {
  if (typeof window === 'undefined') return;
  if (themeSwitchRaf1) {
    window.cancelAnimationFrame(themeSwitchRaf1);
    themeSwitchRaf1 = 0;
  }
  if (themeSwitchRaf2) {
    window.cancelAnimationFrame(themeSwitchRaf2);
    themeSwitchRaf2 = 0;
  }
  root.classList.add('theme-switching');
  themeSwitchRaf1 = window.requestAnimationFrame(() => {
    themeSwitchRaf1 = 0;
    themeSwitchRaf2 = window.requestAnimationFrame(() => {
      themeSwitchRaf2 = 0;
      root.classList.remove('theme-switching');
    });
  });
}

export function applyResolvedThemeToDocument(
  payload: Omit<ResolvedThemePayload, 'glassTint'> & { glassTint?: string },
  fontSize: number,
  fontFamily?: FontFamilyPreset,
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const effectiveType = payload.themeType;
  const t = payload.tokens;

  const isThemeChanging =
    root.dataset.themeId !== undefined && root.dataset.themeId !== payload.themeId;
  if (isThemeChanging) {
    suppressTransitionsForThemeSwitch(root);
  }
  if (root.dataset.themeId !== payload.themeId) {
    root.dataset.themeId = payload.themeId;
  }

  const wantsDark = effectiveType === 'dark';
  if (root.classList.contains('dark') !== wantsDark) {
    root.classList.toggle('dark', wantsDark);
  }

  const isTransparentOverlayWindow =
    root.classList.contains('launcher-window') ||
    root.classList.contains('notification-window') ||
    root.classList.contains('tray-menu-window') ||
    root.classList.contains('screen-overlay-window') ||
    root.classList.contains('transparent-child-window') ||
    (typeof window !== 'undefined' &&
      (window.location.hash === '#launcher' ||
        window.location.hash === '#notification' ||
        window.location.hash === '#tray-menu' ||
        window.location.hash === '#screen-overlay' ||
        window.location.hash.startsWith('#screen-overlay?') ||
        (window.location.hash.startsWith('#window?') &&
          window.location.hash.includes('transparent=1'))));
  const nextColorScheme = isTransparentOverlayWindow ? 'normal' : effectiveType;
  if (root.style.colorScheme !== nextColorScheme) {
    root.style.colorScheme = nextColorScheme;
  }

  setRootStyleIfChanged(root, '--wb-bg', t.bg);
  setRootStyleIfChanged(root, '--wb-surface', t.surface);
  setRootStyleIfChanged(root, '--wb-surface-elevated', t.surfaceElevated);
  setRootStyleIfChanged(root, '--wb-surface-hover', t.surfaceHover);
  setRootStyleIfChanged(root, '--wb-titlebar', t.titlebar);
  setRootStyleIfChanged(root, '--wb-activitybar', t.activitybar);
  setRootStyleIfChanged(root, '--wb-sidebar', t.sidebar);
  setRootStyleIfChanged(root, '--wb-statusbar', t.statusbar);
  setRootStyleIfChanged(root, '--wb-statusbar-text', t.statusbarText);
  setRootStyleIfChanged(root, '--wb-border', t.border);
  setRootStyleIfChanged(root, '--wb-border-strong', t.borderStrong);
  setRootStyleIfChanged(root, '--wb-text', t.text);
  setRootStyleIfChanged(root, '--wb-text-secondary', t.textSecondary);
  setRootStyleIfChanged(root, '--wb-text-muted', t.textMuted);
  setRootStyleIfChanged(root, '--wb-accent', t.accent);
  setRootStyleIfChanged(root, '--wb-accent-hover', t.accentHover);
  setRootStyleIfChanged(root, '--wb-accent-fg', t.accentFg);
  setRootStyleIfChanged(root, '--wb-accent-soft', t.accentSoft);
  setRootStyleIfChanged(root, '--wb-input-bg', t.inputBg);

  const fontSizeVal = `${fontSize}px`;
  setRootStyleIfChanged(root, '--wb-font-size', fontSizeVal);
  const fontPreset = normalizeFontFamilyPreset(fontFamily);
  if (root.dataset.fontFamily !== fontPreset) {
    setRootStyleIfChanged(root, '--wb-font-family', resolveFontFamilyCss(fontPreset));
    root.dataset.fontFamily = fontPreset;
  }

  const nextGlass = payload.glass ? 'true' : 'false';
  const nextGlassDynamic = payload.glassDynamic ? 'true' : 'false';
  const nextGlassAdaptive = payload.glassAdaptive ? 'true' : 'false';
  if (root.dataset.themeGlass !== nextGlass) root.dataset.themeGlass = nextGlass;
  if (root.dataset.themeGlassDynamic !== nextGlassDynamic) {
    root.dataset.themeGlassDynamic = nextGlassDynamic;
  }
  if (root.dataset.themeGlassAdaptive !== nextGlassAdaptive) {
    root.dataset.themeGlassAdaptive = nextGlassAdaptive;
  }

  if (payload.glass) {
    setRootStyleIfChanged(root, '--wb-glass-blur', t.glassBlur ?? '24px');
    setRootStyleIfChanged(root, '--wb-glass-saturate', t.glassSaturate ?? '195%');
    setRootStyleIfChanged(root, '--wb-glass-specular', t.glassSpecular ?? '');
    setRootStyleIfChanged(root, '--wb-glass-rim', t.glassRim ?? '');
    setRootStyleIfChanged(root, '--wb-glass-tint', t.glassTint ?? '');
    setRootStyleIfChanged(root, '--wb-glass-caustic', t.glassCaustic ?? '');
    setRootStyleIfChanged(root, '--wb-glass-backdrop', t.glassBackdrop ?? '');
    setRootStyleIfChanged(root, '--wb-glass-shadow', t.glassShadow ?? '');
    if (!root.style.getPropertyValue('--wb-glass-mx')) {
      root.style.setProperty('--wb-glass-mx', '50%');
      root.style.setProperty('--wb-glass-my', '20%');
      root.style.setProperty('--wb-glass-angle', '135deg');
      root.style.setProperty('--wb-glass-glow-opacity', '0.65');
    }
  } else {
    removeRootStyleIfPresent(root, '--wb-glass-blur');
    removeRootStyleIfPresent(root, '--wb-glass-saturate');
    removeRootStyleIfPresent(root, '--wb-glass-specular');
    removeRootStyleIfPresent(root, '--wb-glass-rim');
    removeRootStyleIfPresent(root, '--wb-glass-tint');
    removeRootStyleIfPresent(root, '--wb-glass-caustic');
    removeRootStyleIfPresent(root, '--wb-glass-backdrop');
    removeRootStyleIfPresent(root, '--wb-glass-shadow');
    removeRootStyleIfPresent(root, '--wb-glass-mx');
    removeRootStyleIfPresent(root, '--wb-glass-my');
    removeRootStyleIfPresent(root, '--wb-glass-angle');
    removeRootStyleIfPresent(root, '--wb-glass-glow-opacity');
  }
}

export function applyThemeToDocument(
  theme: ThemeContribution,
  fontSize: number,
  options?: ApplyThemeOptions,
): void {
  const payload = buildResolvedThemePayload(theme, options);
  applyResolvedThemeToDocument(payload, fontSize, options?.fontFamily);
}

/**
 * Drives rAF-throttled optical light tracking (`--wb-glass-mx`, `--wb-glass-my`, `--wb-glass-angle`)
 * for Liquid Glass themes without triggering React re-renders.
 * Disabled automatically under software rendering (`data-hw-accel="false"`) to avoid CPU full-page repaints.
 */
export function attachLiquidGlassMotion(enabled: boolean): () => void {
  if (!enabled || typeof window === 'undefined') return () => {};
  const root = document.documentElement;
  if (root.dataset.hwAccel === 'false') {
    return () => {};
  }
  if (
    root.classList.contains('launcher-window') ||
    root.classList.contains('notification-window') ||
    root.classList.contains('tray-menu-window') ||
    root.classList.contains('screen-overlay-window')
  ) {
    return () => {};
  }
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return () => {};
  }

  let rafId = 0;
  let pendingX = 0.5;
  let pendingY = 0.2;
  let pendingActive = 0.65;

  const commitFrame = () => {
    rafId = 0;
    const xPct = (pendingX * 100).toFixed(1);
    const yPct = (pendingY * 100).toFixed(1);
    const dx = pendingX - 0.5;
    const dy = pendingY - 0.5;
    const angle = Math.round(135 + dx * 48 - dy * 28);
    root.style.setProperty('--wb-glass-mx', `${xPct}%`);
    root.style.setProperty('--wb-glass-my', `${yPct}%`);
    root.style.setProperty('--wb-glass-angle', `${angle}deg`);
    root.style.setProperty('--wb-glass-glow-opacity', pendingActive.toFixed(2));
  };

  const schedule = () => {
    if (!rafId) {
      rafId = window.requestAnimationFrame(commitFrame);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    pendingX = Math.max(0, Math.min(1, e.clientX / w));
    pendingY = Math.max(0, Math.min(1, e.clientY / h));
    pendingActive = 1;
    schedule();
  };

  const onPointerLeave = () => {
    pendingX = 0.5;
    pendingY = 0.2;
    pendingActive = 0.65;
    schedule();
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerleave', onPointerLeave, { passive: true });

  return () => {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerleave', onPointerLeave);
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };
}
