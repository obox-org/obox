import { Disposable } from '../primitives/Disposable';
import type { OboxCommandsAPI } from '../types';

export function createCommandsNamespace(): OboxCommandsAPI {
  const commandsMap = new Map<string, (...args: unknown[]) => unknown>();

  return {
    registerCommand(command, callback) {
      commandsMap.set(command, callback);
      return new Disposable(() => {
        if (commandsMap.get(command) === callback) {
          commandsMap.delete(command);
        }
      });
    },
    async executeCommand<T = unknown>(command: string, ...args: unknown[]): Promise<T | undefined> {
      const handler = commandsMap.get(command);
      if (!handler) return undefined;
      return (await handler(...args)) as T;
    },
    async getCommands(filterInternal = false): Promise<string[]> {
      const list = Array.from(commandsMap.keys());
      return filterInternal ? list.filter((c) => !c.startsWith('_')) : list;
    },
  };
}
