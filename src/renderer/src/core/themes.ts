import type { ThemeContribution } from './types';

export const FALLBACK_THEME: ThemeContribution = {
  id: 'obsidian-slate',
  label: { 'zh-CN': '黑曜深灰 (Obsidian Slate)', 'en-US': 'Obsidian Slate', 'ja-JP': 'オブシディアン・スレート' },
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

export function applyThemeToDocument(theme: ThemeContribution, fontSize: number): void {
  const root = document.documentElement;
  if (theme.type === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  const isTransparentOverlayWindow =
    root.classList.contains('launcher-window') ||
    root.classList.contains('notification-window') ||
    root.classList.contains('tray-menu-window') ||
    (typeof window !== 'undefined' &&
      (window.location.hash === '#launcher' ||
        window.location.hash === '#notification' ||
        window.location.hash === '#tray-menu'));
  root.style.colorScheme = isTransparentOverlayWindow ? 'normal' : theme.type;

  const t = theme.tokens;
  root.style.setProperty('--wb-bg', t.bg);
  root.style.setProperty('--wb-surface', t.surface);
  root.style.setProperty('--wb-surface-elevated', t.surfaceElevated);
  root.style.setProperty('--wb-surface-hover', t.surfaceHover);
  root.style.setProperty('--wb-titlebar', t.titlebar);
  root.style.setProperty('--wb-activitybar', t.activitybar);
  root.style.setProperty('--wb-sidebar', t.sidebar);
  root.style.setProperty('--wb-statusbar', t.statusbar);
  root.style.setProperty('--wb-statusbar-text', t.statusbarText);
  root.style.setProperty('--wb-border', t.border);
  root.style.setProperty('--wb-border-strong', t.borderStrong);
  root.style.setProperty('--wb-text', t.text);
  root.style.setProperty('--wb-text-secondary', t.textSecondary);
  root.style.setProperty('--wb-text-muted', t.textMuted);
  root.style.setProperty('--wb-accent', t.accent);
  root.style.setProperty('--wb-accent-hover', t.accentHover);
  root.style.setProperty('--wb-accent-fg', t.accentFg);
  root.style.setProperty('--wb-accent-soft', t.accentSoft);
  root.style.setProperty('--wb-input-bg', t.inputBg);
  root.style.setProperty('--wb-font-size', `${fontSize}px`);

  const isGlass = Boolean(theme.glass);
  root.dataset.themeGlass = isGlass ? 'true' : 'false';
  if (isGlass) {
    root.style.setProperty('--wb-glass-blur', t.glassBlur ?? '22px');
    root.style.setProperty('--wb-glass-saturate', t.glassSaturate ?? '185%');
    root.style.setProperty(
      '--wb-glass-specular',
      t.glassSpecular ??
        (theme.type === 'dark' ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.78)'),
    );
    root.style.setProperty(
      '--wb-glass-backdrop',
      t.glassBackdrop ??
        (theme.type === 'dark'
          ? 'radial-gradient(120% 90% at 10% 0%, rgba(56, 130, 246, 0.24) 0%, transparent 52%), radial-gradient(95% 85% at 92% 100%, rgba(129, 140, 248, 0.18) 0%, transparent 55%), linear-gradient(145deg, #0b101b 0%, #101726 52%, #0d1320 100%)'
          : 'radial-gradient(120% 95% at 8% 0%, rgba(56, 189, 248, 0.22) 0%, transparent 55%), radial-gradient(100% 90% at 92% 100%, rgba(167, 139, 250, 0.20) 0%, transparent 55%), linear-gradient(145deg, #e9f1fb 0%, #f3f6fc 50%, #e8eef9 100%)'),
    );
    root.style.setProperty(
      '--wb-glass-shadow',
      t.glassShadow ??
        (theme.type === 'dark'
          ? '0 10px 30px -12px rgba(0, 0, 0, 0.65)'
          : '0 10px 28px -12px rgba(15, 23, 42, 0.16)'),
    );
  } else {
    root.style.removeProperty('--wb-glass-blur');
    root.style.removeProperty('--wb-glass-saturate');
    root.style.removeProperty('--wb-glass-specular');
    root.style.removeProperty('--wb-glass-backdrop');
    root.style.removeProperty('--wb-glass-shadow');
  }
}
