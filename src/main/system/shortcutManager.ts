import type { ElectronModule } from '../types';

export interface GlobalShortcutRegistration {
  id: string;
  accelerator: string;
  command: string;
  args?: unknown[];
}

export interface GlobalShortcutSyncResult {
  registered: string[];
  failed: Record<string, string>;
}

/**
 * Normalizes a human-readable keybinding string (e.g. `Ctrl+Shift+A`, `Alt+Space`,
 * `Cmd+Shift+S`, `Ctrl+,`) into a valid Electron Accelerator string.
 */
export function toElectronAccelerator(raw: string): string {
  const parts = String(raw || '')
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';

  const mapped: string[] = [];
  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === 'ctrl' || low === 'control') mapped.push('Control');
    else if (low === 'cmd' || low === 'command' || low === 'meta' || low === 'super' || low === 'win') {
      mapped.push('Super');
    } else if (low === 'cmdorctrl' || low === 'commandorcontrol' || low === 'mod') {
      mapped.push('CommandOrControl');
    } else if (low === 'alt' || low === 'option') mapped.push('Alt');
    else if (low === 'shift') mapped.push('Shift');
    else if (low === 'space' || low === 'spacebar' || part === ' ') mapped.push('Space');
    else if (low === 'esc' || low === 'escape') mapped.push('Escape');
    else if (low === 'enter' || low === 'return') mapped.push('Return');
    else if (low === 'tab') mapped.push('Tab');
    else if (low === 'backspace') mapped.push('Backspace');
    else if (low === 'delete' || low === 'del') mapped.push('Delete');
    else if (low === 'insert' || low === 'ins') mapped.push('Insert');
    else if (low === 'home') mapped.push('Home');
    else if (low === 'end') mapped.push('End');
    else if (low === 'pageup' || low === 'pgup') mapped.push('PageUp');
    else if (low === 'pagedown' || low === 'pgdn') mapped.push('PageDown');
    else if (low === 'arrowup' || low === 'up') mapped.push('Up');
    else if (low === 'arrowdown' || low === 'down') mapped.push('Down');
    else if (low === 'arrowleft' || low === 'left') mapped.push('Left');
    else if (low === 'arrowright' || low === 'right') mapped.push('Right');
    else if (low === 'comma' || part === ',') mapped.push(',');
    else if (low === 'period' || part === '.') mapped.push('.');
    else if (low === 'slash' || part === '/') mapped.push('/');
    else if (low === 'backslash' || part === '\\') mapped.push('\\');
    else if (low === 'minus' || part === '-') mapped.push('-');
    else if (low === 'equal' || part === '=') mapped.push('=');
    else if (low === 'plus') mapped.push('Plus');
    else if (low === 'printscreen' || low === 'prtsc') mapped.push('PrintScreen');
    else if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(part)) mapped.push(part.toUpperCase());
    else if (part.length === 1) mapped.push(part.toUpperCase());
    else mapped.push(part);
  }
  return mapped.join('+');
}

export function createGlobalShortcutManager(deps: {
  globalShortcut?: ElectronModule['globalShortcut'];
  onTrigger: (reg: GlobalShortcutRegistration) => void;
}) {
  const activeAccelerators = new Map<string, GlobalShortcutRegistration>();

  const unregisterAllOwned = () => {
    if (!deps.globalShortcut) {
      activeAccelerators.clear();
      return;
    }
    for (const accel of activeAccelerators.keys()) {
      try {
        deps.globalShortcut.unregister(accel);
      } catch {
        // Ignore individual unregister failure
      }
    }
    activeAccelerators.clear();
  };

  const sync = (registrations: GlobalShortcutRegistration[]): GlobalShortcutSyncResult => {
    unregisterAllOwned();
    const registered: string[] = [];
    const failed: Record<string, string> = {};

    if (!deps.globalShortcut) {
      return { registered, failed };
    }

    for (const reg of registrations) {
      if (!reg || !reg.id || !reg.accelerator || !reg.command) continue;
      const accel = toElectronAccelerator(reg.accelerator);
      if (!accel) {
        failed[reg.id] = 'Invalid accelerator syntax';
        continue;
      }
      if (activeAccelerators.has(accel)) {
        failed[reg.id] = `Conflicts with ${activeAccelerators.get(accel)?.id ?? 'earlier shortcut'}`;
        continue;
      }
      try {
        const ok = deps.globalShortcut.register(accel, () => {
          deps.onTrigger(reg);
        });
        if (ok) {
          activeAccelerators.set(accel, reg);
          registered.push(reg.id);
        } else {
          failed[reg.id] = 'Occupied by another system application or invalid key combination';
        }
      } catch (err) {
        failed[reg.id] = err instanceof Error ? err.message : String(err);
      }
    }

    return { registered, failed };
  };

  const dispose = () => {
    unregisterAllOwned();
  };

  return { sync, dispose };
}
