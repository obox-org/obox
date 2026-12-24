/**
 * Canonical keyboard shortcut normalization, matching, and display helpers.
 * Canonical format: `Ctrl+Alt+Shift+Meta+<Key>` (e.g. `Ctrl+Shift+A`, `Alt+Space`, `F12`, `Ctrl+,`).
 */

const MODIFIER_ORDER = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const;

const MODIFIER_ALIASES: Record<string, (typeof MODIFIER_ORDER)[number]> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  cmdorctrl: 'Ctrl',
  commandorcontrol: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  opt: 'Alt',
  shift: 'Shift',
  meta: 'Meta',
  cmd: 'Meta',
  command: 'Meta',
  super: 'Meta',
  win: 'Meta',
  windows: 'Meta',
};

const KEY_ALIASES: Record<string, string> = {
  ' ': 'Space',
  space: 'Space',
  spacebar: 'Space',
  esc: 'Escape',
  escape: 'Escape',
  return: 'Enter',
  enter: 'Enter',
  del: 'Delete',
  delete: 'Delete',
  backspace: 'Backspace',
  bs: 'Backspace',
  tab: 'Tab',
  up: 'Up',
  arrowup: 'Up',
  down: 'Down',
  arrowdown: 'Down',
  left: 'Left',
  arrowleft: 'Left',
  right: 'Right',
  arrowright: 'Right',
  plus: 'Plus',
  '+': 'Plus',
  comma: ',',
  period: '.',
  minus: '-',
  slash: '/',
  backslash: '\\',
  backquote: '`',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  home: 'Home',
  end: 'End',
  insert: 'Insert',
  printscreen: 'PrintScreen',
};

const MODIFIER_ONLY_KEYS = new Set([
  'control',
  'ctrl',
  'shift',
  'alt',
  'meta',
  'os',
  'command',
  'super',
  'altgraph',
]);

export function isModifierOnlyKey(key: string): boolean {
  return MODIFIER_ONLY_KEYS.has(key.trim().toLowerCase());
}

export function normalizeSingleKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const low = trimmed.toLowerCase();
  if (KEY_ALIASES[low]) return KEY_ALIASES[low];
  if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (trimmed.length === 1) {
    return /[a-z]/i.test(trimmed) ? trimmed.toUpperCase() : trimmed;
  }
  return trimmed[0].toUpperCase() + trimmed.slice(1);
}

/**
 * Normalizes a shortcut string into canonical modifier order `Ctrl+Alt+Shift+Meta+<Key>`.
 * Returns `''` if empty or invalid (modifiers only).
 */
export function normalizeKeybinding(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim();
  if (!cleaned) return '';

  // Handle trailing `+` as the Plus key (e.g. `Ctrl++`)
  const sentinel = cleaned.replace(/\+\+$/, '+Plus');
  const tokens = sentinel
    .split('+')
    .map((t) => t.trim())
    .filter(Boolean);

  const mods = new Set<(typeof MODIFIER_ORDER)[number]>();
  let mainKey = '';

  for (const tok of tokens) {
    const low = tok.toLowerCase();
    const mappedMod = MODIFIER_ALIASES[low];
    if (mappedMod) {
      mods.add(mappedMod);
    } else {
      mainKey = normalizeSingleKey(tok);
    }
  }

  if (!mainKey) return '';
  const parts: string[] = [];
  for (const m of MODIFIER_ORDER) {
    if (mods.has(m)) parts.push(m);
  }
  parts.push(mainKey);
  return parts.join('+');
}

/**
 * Converts a browser KeyboardEvent into a canonical shortcut string, or `''` if modifier-only.
 */
export function keyEventToAccelerator(ev: KeyboardEvent): string {
  if (!ev.key || isModifierOnlyKey(ev.key)) return '';

  let mainKey = '';
  if (ev.code && /^Key([A-Z])$/.test(ev.code)) {
    mainKey = ev.code.slice(3);
  } else if (ev.code && /^Digit([0-9])$/.test(ev.code)) {
    mainKey = ev.code.slice(5);
  } else if (ev.code && /^F([1-9]|1[0-9]|2[0-4])$/.test(ev.code)) {
    mainKey = ev.code;
  } else if (ev.code === 'Space') {
    mainKey = 'Space';
  } else if (ev.code === 'Comma') {
    mainKey = ',';
  } else if (ev.code === 'Period') {
    mainKey = '.';
  } else if (ev.code === 'Slash') {
    mainKey = '/';
  } else if (ev.code === 'Backslash') {
    mainKey = '\\';
  } else if (ev.code === 'Minus') {
    mainKey = '-';
  } else if (ev.code === 'Equal') {
    mainKey = '=';
  } else if (ev.code === 'Backquote') {
    mainKey = '`';
  } else if (ev.code === 'BracketLeft') {
    mainKey = '[';
  } else if (ev.code === 'BracketRight') {
    mainKey = ']';
  } else if (ev.code === 'Semicolon') {
    mainKey = ';';
  } else if (ev.code === 'Quote') {
    mainKey = "'";
  } else {
    mainKey = normalizeSingleKey(ev.key);
  }

  if (!mainKey) return '';
  const parts: string[] = [];
  if (ev.ctrlKey) parts.push('Ctrl');
  if (ev.altKey) parts.push('Alt');
  if (ev.shiftKey) parts.push('Shift');
  if (ev.metaKey) parts.push('Meta');
  parts.push(mainKey);
  return parts.join('+');
}

export function formatKeybindingParts(key: string, platform?: string): string[] {
  const normalized = normalizeKeybinding(key);
  if (!normalized) return [];
  const isMac = (platform || '').toLowerCase() === 'darwin';
  return normalized.split('+').map((part) => {
    if (isMac) {
      if (part === 'Meta') return '⌘';
      if (part === 'Alt') return '⌥';
      if (part === 'Shift') return '⇧';
      if (part === 'Ctrl') return '⌃';
    }
    return part;
  });
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}
