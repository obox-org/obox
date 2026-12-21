import { asRecord, type RegisterIpcDeps } from './types';

interface DbPayload {
  extensionId?: string;
  dbName?: string;
  sql?: string;
  params?: unknown[];
}

export function registerDbIpcHandlers(deps: RegisterIpcDeps): void {
  const { ipcMain, sqliteManager } = deps;

  ipcMain.handle('db:open', (_event, rawPayload) => {
    const p = asRecord<DbPayload>(rawPayload);
    return sqliteManager.open(String(p.extensionId ?? ''), p.dbName ? String(p.dbName) : undefined);
  });

  ipcMain.handle('db:exec', (_event, rawPayload) => {
    const p = asRecord<DbPayload>(rawPayload);
    return sqliteManager.exec(
      String(p.extensionId ?? ''),
      String(p.sql ?? ''),
      p.dbName ? String(p.dbName) : undefined,
    );
  });

  ipcMain.handle('db:run', (_event, rawPayload) => {
    const p = asRecord<DbPayload>(rawPayload);
    return sqliteManager.run(
      String(p.extensionId ?? ''),
      String(p.sql ?? ''),
      Array.isArray(p.params) ? p.params : [],
      p.dbName ? String(p.dbName) : undefined,
    );
  });

  ipcMain.handle('db:query', (_event, rawPayload) => {
    const p = asRecord<DbPayload>(rawPayload);
    return sqliteManager.query(
      String(p.extensionId ?? ''),
      String(p.sql ?? ''),
      Array.isArray(p.params) ? p.params : [],
      p.dbName ? String(p.dbName) : undefined,
    );
  });

  ipcMain.handle('db:get', (_event, rawPayload) => {
    const p = asRecord<DbPayload>(rawPayload);
    return sqliteManager.get(
      String(p.extensionId ?? ''),
      String(p.sql ?? ''),
      Array.isArray(p.params) ? p.params : [],
      p.dbName ? String(p.dbName) : undefined,
    );
  });

  ipcMain.handle('db:close', (_event, rawPayload) => {
    const p = asRecord<DbPayload>(rawPayload);
    return sqliteManager.close(
      String(p.extensionId ?? ''),
      p.dbName ? String(p.dbName) : undefined,
    );
  });
}
