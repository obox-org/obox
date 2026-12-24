import type { TrayMenuContribution } from '../../core/types';
import { Disposable } from '../primitives/Disposable';
import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxTrayAPI } from '../types';

export function createTrayNamespace() {
  const items = new Map<string, TrayMenuContribution>();
  const changeEmitter = new EventEmitter<void>();

  const registerMenuItem = (item: TrayMenuContribution): Disposable => {
    const id =
      item.id?.trim() ||
      `${item.extensionId ?? 'runtime'}:tray:${item.command}:${items.size + 1}`;
    const normalized: TrayMenuContribution = {
      ...item,
      id,
    };
    items.set(id, normalized);
    changeEmitter.fire();
    return new Disposable(() => {
      if (items.delete(id)) {
        changeEmitter.fire();
      }
    });
  };

  const unregisterMenuItem = (id: string): boolean => {
    const removed = items.delete(id);
    if (removed) changeEmitter.fire();
    return removed;
  };

  const listMenuItems = (): readonly TrayMenuContribution[] => {
    return Array.from(items.values()).sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  };

  const tray: OboxTrayAPI = {
    registerMenuItem,
    unregisterMenuItem,
    listMenuItems,
    onDidChange: changeEmitter.event,
  };

  return {
    tray,
    fireChanged: () => changeEmitter.fire(),
  };
}
