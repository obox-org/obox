import type { KeybindingContribution, ResolvedKeybinding } from '../../core/types';
import { Disposable } from '../primitives/Disposable';
import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxKeybindingsAPI } from '../types';

export function createKeybindingsNamespace(host: OboxHostBridge) {
  const registry = new Map<string, KeybindingContribution>();
  const changeEmitter = new EventEmitter<void>();

  const register = (binding: KeybindingContribution): Disposable => {
    const id =
      binding.id?.trim() ||
      `${binding.extensionId ?? 'runtime'}:${binding.command}:${registry.size + 1}`;
    const normalized: KeybindingContribution = {
      ...binding,
      id,
      scope: binding.scope === 'global' ? 'global' : 'internal',
    };
    registry.set(id, normalized);
    changeEmitter.fire();
    return new Disposable(() => {
      if (registry.delete(id)) {
        changeEmitter.fire();
      }
    });
  };

  const unregister = (id: string): boolean => {
    const removed = registry.delete(id);
    if (removed) changeEmitter.fire();
    return removed;
  };

  const getRegistered = (): readonly KeybindingContribution[] => {
    return Array.from(registry.values());
  };

  const list = (): readonly ResolvedKeybinding[] => {
    return host.getResolvedKeybindings ? host.getResolvedKeybindings() : [];
  };

  const getConflicts = (): readonly ResolvedKeybinding[] => {
    return list().filter((kb) => kb.conflicted || Boolean(kb.osConflict));
  };

  const keybindings: OboxKeybindingsAPI = {
    register,
    unregister,
    list,
    getRegistered,
    getConflicts,
    onDidChange: changeEmitter.event,
  };

  return {
    keybindings,
    fireChanged: () => changeEmitter.fire(),
  };
}
