import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { getOboxNativeAddon } from '../native/oboxNative';

const nodeRequire = createRequire(import.meta.url);

export type SqliteParam = string | number | boolean | null;

export interface SqliteOpenResult {
  ok: true;
  dbPath: string;
  engine: 'rust-rusqlite' | 'node-sqlite';
}

export interface SqliteRunResult {
  ok: true;
  changes: number;
  lastInsertRowid: number;
  dbPath: string;
}

export interface SqliteQueryResult {
  ok: true;
  rows: Record<string, unknown>[];
  dbPath: string;
}

export interface SqliteGetResult {
  ok: true;
  row: Record<string, unknown> | null;
  dbPath: string;
}

interface NodeSqliteStatement {
  run: (...params: unknown[]) => { changes?: number | bigint; lastInsertRowid?: number | bigint };
  all: (...params: unknown[]) => Record<string, unknown>[];
}

interface NodeSqliteDatabase {
  exec: (sql: string) => void;
  prepare: (sql: string) => NodeSqliteStatement;
  close: () => void;
}

interface NodeSqliteModule {
  DatabaseSync: new (filename: string) => NodeSqliteDatabase;
}

const VALID_EXTENSION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const VALID_DB_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

function sanitizeExtensionId(raw: string): string {
  const id = String(raw || '').trim();
  if (!id || id.includes('..') || !VALID_EXTENSION_ID_RE.test(id)) {
    throw new Error(`Invalid extensionId for local database: "${id}"`);
  }
  return id;
}

function sanitizeDbName(raw?: string): string {
  const base = String(raw || 'data.db').trim() || 'data.db';
  if (base.includes('..') || !VALID_DB_NAME_RE.test(base)) {
    throw new Error(`Invalid SQLite database file name: "${base}"`);
  }
  const lower = base.toLowerCase();
  if (lower.endsWith('.db') || lower.endsWith('.sqlite') || lower.endsWith('.sqlite3')) {
    return base;
  }
  return `${base}.db`;
}

function normalizeSqlParams(params?: unknown[]): SqliteParam[] {
  if (!Array.isArray(params)) return [];
  return params.map((item): SqliteParam => {
    if (item === null || item === undefined) return null;
    if (typeof item === 'boolean') return item ? 1 : 0;
    if (typeof item === 'number') return Number.isFinite(item) ? item : null;
    if (typeof item === 'string') return item;
    return JSON.stringify(item);
  });
}

function isWithinDir(baseDir: string, targetPath: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget !== resolvedBase && resolvedTarget.startsWith(`${resolvedBase}${path.sep}`);
}

let cachedNodeSqliteModule: NodeSqliteModule | null | undefined;

function getNodeSqliteModule(): NodeSqliteModule | null {
  if (cachedNodeSqliteModule !== undefined) return cachedNodeSqliteModule;
  try {
    const mod = nodeRequire('node:sqlite') as NodeSqliteModule;
    cachedNodeSqliteModule = mod && typeof mod.DatabaseSync === 'function' ? mod : null;
  } catch {
    cachedNodeSqliteModule = null;
  }
  return cachedNodeSqliteModule;
}

export function createExtensionSqliteManager(deps: {
  systemExtensionsDir: string;
  getUserExtensionsDir: () => string;
}) {
  const nodeDbPool = new Map<string, NodeSqliteDatabase>();

  const resolveExtensionDbPath = (extensionIdRaw: string, dbNameRaw?: string): string => {
    const extensionId = sanitizeExtensionId(extensionIdRaw);
    const dbName = sanitizeDbName(dbNameRaw);
    const userBase = path.resolve(deps.getUserExtensionsDir());
    const systemBase = path.resolve(deps.systemExtensionsDir);

    const userCandidateDir = path.resolve(userBase, extensionId);
    if (!isWithinDir(userBase, userCandidateDir)) {
      throw new Error('Blocked database path outside user extensions directory.');
    }

    let targetExtDir = userCandidateDir;
    let confiningBase = userBase;

    if (fs.existsSync(userCandidateDir)) {
      targetExtDir = userCandidateDir;
      confiningBase = userBase;
    } else {
      const systemExactDir = path.resolve(systemBase, extensionId);
      const shortName = extensionId.includes('.') ? extensionId.split('.')[0] : extensionId;
      const systemShortDir = path.resolve(systemBase, shortName);

      if (isWithinDir(systemBase, systemExactDir) && fs.existsSync(systemExactDir)) {
        targetExtDir = systemExactDir;
        confiningBase = systemBase;
      } else if (isWithinDir(systemBase, systemShortDir) && fs.existsSync(systemShortDir)) {
        targetExtDir = systemShortDir;
        confiningBase = systemBase;
      }
    }

    const dataDir = path.resolve(targetExtDir, 'data');
    if (!isWithinDir(targetExtDir, dataDir) || !isWithinDir(confiningBase, dataDir)) {
      throw new Error('Blocked database data directory escaping extension directory.');
    }
    fs.mkdirSync(dataDir, { recursive: true });

    const dbPath = path.resolve(dataDir, dbName);
    if (!isWithinDir(dataDir, dbPath) || !isWithinDir(confiningBase, dbPath)) {
      throw new Error('Blocked database file path escaping extension data directory.');
    }

    // Auto-migrate legacy `<extensionDir>/<dbName>` into `<extensionDir>/data/<dbName>` once
    const legacyDbPath = path.resolve(targetExtDir, dbName);
    if (
      isWithinDir(targetExtDir, legacyDbPath) &&
      fs.existsSync(legacyDbPath) &&
      !fs.existsSync(dbPath)
    ) {
      try {
        fs.renameSync(legacyDbPath, dbPath);
        for (const suffix of ['-wal', '-shm']) {
          const legacySidecar = `${legacyDbPath}${suffix}`;
          const nextSidecar = `${dbPath}${suffix}`;
          if (fs.existsSync(legacySidecar) && !fs.existsSync(nextSidecar)) {
            try {
              fs.renameSync(legacySidecar, nextSidecar);
            } catch {
              // Ignore sidecar migration errors
            }
          }
        }
      } catch {
        // Ignore migration failure if file is locked; next open will use dataDir
      }
    }

    return dbPath;
  };

  const getNativeSqlite = () => {
    const native = getOboxNativeAddon();
    if (
      native &&
      typeof native.sqliteOpen === 'function' &&
      typeof native.sqliteExec === 'function' &&
      typeof native.sqliteRun === 'function' &&
      typeof native.sqliteQuery === 'function'
    ) {
      return native;
    }
    return null;
  };

  const getOrOpenNodeDb = (dbPath: string): NodeSqliteDatabase => {
    const existing = nodeDbPool.get(dbPath);
    if (existing) return existing;

    const sqliteMod = getNodeSqliteModule();
    if (!sqliteMod) {
      throw new Error(
        'SQLite3 engine unavailable: neither bundled obox-sqlite NAPI addon nor node:sqlite is present.',
      );
    }
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new sqliteMod.DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    nodeDbPool.set(dbPath, db);
    return db;
  };

  return {
    getDbPath(extensionId: string, dbName?: string): string {
      return resolveExtensionDbPath(extensionId, dbName);
    },

    open(extensionId: string, dbName?: string): SqliteOpenResult {
      const dbPath = resolveExtensionDbPath(extensionId, dbName);
      const native = getNativeSqlite();
      if (native?.sqliteOpen) {
        const openedPath = native.sqliteOpen(dbPath);
        return { ok: true, dbPath: openedPath || dbPath, engine: 'rust-rusqlite' };
      }
      getOrOpenNodeDb(dbPath);
      return { ok: true, dbPath, engine: 'node-sqlite' };
    },

    exec(extensionId: string, sql: string, dbName?: string): { ok: true; dbPath: string } {
      const sqlText = String(sql || '').trim();
      if (!sqlText) throw new Error('SQL statement must not be empty.');
      const dbPath = resolveExtensionDbPath(extensionId, dbName);
      const native = getNativeSqlite();
      if (native?.sqliteExec) {
        native.sqliteExec(dbPath, sqlText);
        return { ok: true, dbPath };
      }
      const db = getOrOpenNodeDb(dbPath);
      db.exec(sqlText);
      return { ok: true, dbPath };
    },

    run(
      extensionId: string,
      sql: string,
      params?: unknown[],
      dbName?: string,
    ): SqliteRunResult {
      const sqlText = String(sql || '').trim();
      if (!sqlText) throw new Error('SQL statement must not be empty.');
      const dbPath = resolveExtensionDbPath(extensionId, dbName);
      const normalized = normalizeSqlParams(params);
      const native = getNativeSqlite();
      if (native?.sqliteRun) {
        const res = native.sqliteRun(dbPath, sqlText, JSON.stringify(normalized));
        return {
          ok: true,
          changes: Number(res.changes ?? 0),
          lastInsertRowid: Number(res.lastInsertRowid ?? 0),
          dbPath,
        };
      }
      const db = getOrOpenNodeDb(dbPath);
      const stmt = db.prepare(sqlText);
      const res = stmt.run(...normalized);
      return {
        ok: true,
        changes: Number(res?.changes ?? 0),
        lastInsertRowid: Number(res?.lastInsertRowid ?? 0),
        dbPath,
      };
    },

    query(
      extensionId: string,
      sql: string,
      params?: unknown[],
      dbName?: string,
    ): SqliteQueryResult {
      const sqlText = String(sql || '').trim();
      if (!sqlText) throw new Error('SQL query must not be empty.');
      const dbPath = resolveExtensionDbPath(extensionId, dbName);
      const normalized = normalizeSqlParams(params);
      const native = getNativeSqlite();
      if (native?.sqliteQuery) {
        const rawJson = native.sqliteQuery(dbPath, sqlText, JSON.stringify(normalized));
        const parsed = JSON.parse(rawJson || '[]') as Record<string, unknown>[];
        return { ok: true, rows: Array.isArray(parsed) ? parsed : [], dbPath };
      }
      const db = getOrOpenNodeDb(dbPath);
      const stmt = db.prepare(sqlText);
      const rows = stmt.all(...normalized);
      return {
        ok: true,
        rows: Array.isArray(rows) ? rows.map((r) => ({ ...r })) : [],
        dbPath,
      };
    },

    get(
      extensionId: string,
      sql: string,
      params?: unknown[],
      dbName?: string,
    ): SqliteGetResult {
      const res = this.query(extensionId, sql, params, dbName);
      return {
        ok: true,
        row: res.rows.length > 0 ? res.rows[0] : null,
        dbPath: res.dbPath,
      };
    },

    close(extensionId: string, dbName?: string): { ok: true; closed: boolean } {
      const dbPath = resolveExtensionDbPath(extensionId, dbName);
      const native = getNativeSqlite();
      if (native?.sqliteClose) {
        const closed = native.sqliteClose(dbPath);
        return { ok: true, closed };
      }
      const existing = nodeDbPool.get(dbPath);
      if (existing) {
        try {
          existing.close();
        } catch {
          // Ignore close error
        }
        nodeDbPool.delete(dbPath);
        return { ok: true, closed: true };
      }
      return { ok: true, closed: false };
    },

    closeExtension(extensionIdOrFolder: string): number {
      const id = String(extensionIdOrFolder || '').trim();
      if (!id || id.includes('..')) return 0;
      const userBase = path.resolve(deps.getUserExtensionsDir());
      const extDir = path.resolve(userBase, id);
      if (!isWithinDir(userBase, extDir)) return 0;
      const prefix = `${extDir}${path.sep}`.toLowerCase();
      let closedCount = 0;

      // Close any node:sqlite handles inside this extension directory
      for (const [dbPath, db] of Array.from(nodeDbPool.entries())) {
        if (path.resolve(dbPath).toLowerCase().startsWith(prefix)) {
          try {
            db.close();
            closedCount += 1;
          } catch {
            // Ignore close error
          }
          nodeDbPool.delete(dbPath);
        }
      }

      // Close any Rust rusqlite handles for .db/.sqlite/.sqlite3 files inside <extDir>/data and <extDir>
      const native = getNativeSqlite();
      if (native?.sqliteClose) {
        const dirsToScan = [path.join(extDir, 'data'), extDir];
        for (const dir of dirsToScan) {
          if (!fs.existsSync(dir)) continue;
          try {
            for (const entry of fs.readdirSync(dir)) {
              const lower = entry.toLowerCase();
              if (lower.endsWith('.db') || lower.endsWith('.sqlite') || lower.endsWith('.sqlite3')) {
                const candidate = path.resolve(dir, entry);
                try {
                  if (native.sqliteClose(candidate)) closedCount += 1;
                } catch {
                  // Ignore close error
                }
              }
            }
          } catch {
            // Ignore directory scan error
          }
        }
      }
      return closedCount;
    },

    dispose(): void {
      const native = getNativeSqlite();
      if (native?.sqliteCloseAll) {
        try {
          native.sqliteCloseAll();
        } catch {
          // Ignore shutdown error
        }
      }
      for (const db of nodeDbPool.values()) {
        try {
          db.close();
        } catch {
          // Ignore close error
        }
      }
      nodeDbPool.clear();
    },
  };
}

export type ExtensionSqliteManager = ReturnType<typeof createExtensionSqliteManager>;
