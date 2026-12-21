import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxDatabaseHandle, OboxDbAPI } from '../types/db';

export function createDbNamespace(host: OboxHostBridge): { db: OboxDbAPI } {
  const bridge = () => host.electronBridge;

  const db: OboxDbAPI = {
    async open(extensionId: string, dbName = 'data.db'): Promise<OboxDatabaseHandle> {
      const opened = await bridge().dbOpen({ extensionId, dbName });
      return {
        extensionId,
        dbName,
        dbPath: opened.dbPath,
        engine: opened.engine,
        exec: (sql: string) => bridge().dbExec({ extensionId, sql, dbName }),
        run: (sql: string, params?: unknown[]) =>
          bridge().dbRun({ extensionId, sql, params, dbName }),
        async query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> {
          const res = await bridge().dbQuery({ extensionId, sql, params, dbName });
          return (res.rows ?? []) as T[];
        },
        async get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null> {
          const res = await bridge().dbGet({ extensionId, sql, params, dbName });
          return (res.row ?? null) as T | null;
        },
        close: () => bridge().dbClose({ extensionId, dbName }),
      };
    },

    exec(extensionId: string, sql: string, dbName?: string) {
      return bridge().dbExec({ extensionId, sql, dbName });
    },

    run(extensionId: string, sql: string, params?: unknown[], dbName?: string) {
      return bridge().dbRun({ extensionId, sql, params, dbName });
    },

    async query<T = Record<string, unknown>>(
      extensionId: string,
      sql: string,
      params?: unknown[],
      dbName?: string,
    ): Promise<T[]> {
      const res = await bridge().dbQuery({ extensionId, sql, params, dbName });
      return (res.rows ?? []) as T[];
    },

    async get<T = Record<string, unknown>>(
      extensionId: string,
      sql: string,
      params?: unknown[],
      dbName?: string,
    ): Promise<T | null> {
      const res = await bridge().dbGet({ extensionId, sql, params, dbName });
      return (res.row ?? null) as T | null;
    },

    close(extensionId: string, dbName?: string) {
      return bridge().dbClose({ extensionId, dbName });
    },
  };

  return { db };
}
