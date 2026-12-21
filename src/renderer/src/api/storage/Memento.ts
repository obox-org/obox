import type { GlobalMemento, Memento } from '../types';

export function createMemento(storageKey: string): Memento {
  const readStore = (): Record<string, unknown> => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };

  return {
    keys(): readonly string[] {
      return Object.keys(readStore());
    },
    get<T>(key: string, defaultValue?: T): T {
      const store = readStore();
      return (key in store ? store[key] : defaultValue) as T;
    },
    async update(key: string, value: unknown): Promise<void> {
      const store = readStore();
      if (value === undefined) {
        delete store[key];
      } else {
        store[key] = value;
      }
      try {
        localStorage.setItem(storageKey, JSON.stringify(store));
      } catch {
        // Storage quota fallback
      }
    },
  };
}

export function createGlobalMemento(storageKey: string): GlobalMemento {
  const base = createMemento(storageKey);
  const syncKeys = new Set<string>();

  return {
    ...base,
    setKeysForSync(keys: readonly string[]): void {
      syncKeys.clear();
      for (const k of keys) syncKeys.add(k);
    },
  };
}
