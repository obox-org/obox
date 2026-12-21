import { EventEmitter } from '../primitives/EventEmitter';
import type { SecretStorage } from '../types';
import { createMemento } from './Memento';

export function createSecretStorage(extensionId: string): SecretStorage {
  const keyPrefix = `obox.secrets.${extensionId}`;
  const emitter = new EventEmitter<{ key: string }>();
  const memento = createMemento(keyPrefix);

  return {
    async get(key: string): Promise<string | undefined> {
      const val = memento.get<string>(key);
      return typeof val === 'string' ? val : undefined;
    },
    async store(key: string, value: string): Promise<void> {
      await memento.update(key, value);
      emitter.fire({ key });
    },
    async delete(key: string): Promise<void> {
      await memento.update(key, undefined);
      emitter.fire({ key });
    },
    onDidChange: emitter.event,
  };
}
