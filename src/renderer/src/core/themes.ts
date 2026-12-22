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
  const isTransparentLauncher =
    root.classList.contains('launcher-window') ||
    (typeof window !== 'undefined' && window.location.hash === '#launcher');
  root.style.colorScheme = isTransparentLauncher ? 'normal' : theme.type;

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
}
