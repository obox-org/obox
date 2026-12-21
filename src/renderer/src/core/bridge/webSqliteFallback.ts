import type {
  DbCloseResponse,
  DbExecResponse,
  DbGetResponse,
  DbOpenResponse,
  DbQueryResponse,
  DbRunResponse,
} from '../../../../preload/index.d';

interface WebTableSchema {
  columns: string[];
  primaryKey?: string;
  autoIncrement?: boolean;
  defaults: Record<string, unknown>;
  nextRowId: number;
  rows: Record<string, unknown>[];
}

interface WebDatabaseState {
  tables: Record<string, WebTableSchema>;
}

const STORAGE_PREFIX = 'obox.sqlite.v1.';

function sanitizeId(raw: string): string {
  const s = String(raw || '').trim();
  if (!s || s.includes('..') || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(s)) {
    throw new Error(`Invalid extensionId: "${s}"`);
  }
  return s;
}

function sanitizeDbName(raw?: string): string {
  const s = String(raw || 'data.db').trim() || 'data.db';
  if (s.includes('..') || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(s)) {
    throw new Error(`Invalid dbName: "${s}"`);
  }
  const lower = s.toLowerCase();
  if (lower.endsWith('.db') || lower.endsWith('.sqlite') || lower.endsWith('.sqlite3')) return s;
  return `${s}.db`;
}

function dbVirtualPath(extensionId: string, dbName?: string): string {
  return `~/obox/extensions/${sanitizeId(extensionId)}/${sanitizeDbName(dbName)}`;
}

function storageKey(extensionId: string, dbName?: string): string {
  return `${STORAGE_PREFIX}${sanitizeId(extensionId)}::${sanitizeDbName(dbName)}`;
}

function loadState(key: string): WebDatabaseState {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as WebDatabaseState;
      if (parsed && typeof parsed === 'object' && parsed.tables) return parsed;
    }
  } catch {
    // Ignore storage read failure
  }
  return { tables: {} };
}

function saveState(key: string, state: WebDatabaseState): void {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function splitTopLevelComma(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      current += ch;
    } else if (!inSingle && !inDouble) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        parts.push(current.trim());
        current = '';
        continue;
      }
      current += ch;
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function stripIdentifier(ident: string): string {
  return ident.trim().replace(/^[`"\[]|[`"\]]$/g, '');
}

function parseSqlLiteral(token: string): unknown {
  const trimmed = token.trim();
  if (/^null$/i.test(trimmed)) return null;
  if (/^true$/i.test(trimmed)) return 1;
  if (/^false$/i.test(trimmed)) return 0;
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}

function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    if (ch === ';' && !inSingle && !inDouble) {
      if (current.trim()) statements.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

function evaluateWhere(
  row: Record<string, unknown>,
  whereClause: string | undefined,
  params: unknown[],
  paramStartIdx: number,
): boolean {
  if (!whereClause || !whereClause.trim()) return true;
  let pIdx = paramStartIdx;

  // Bind placeholders first into concrete clauses for this row check
  const nextParam = () => params[pIdx++];
  const orGroups = whereClause.split(/\s+OR\s+/i);
  for (const group of orGroups) {
    const andParts = group.split(/\s+AND\s+/i);
    let groupPass = true;
    for (const rawCond of andParts) {
      const cond = rawCond.trim().replace(/^\(+|\)+$/g, '').trim();
      if (!cond) continue;
      const isNullMatch = /^([a-zA-Z0-9_"`]+)\s+IS\s+(NOT\s+)?NULL$/i.exec(cond);
      if (isNullMatch) {
        const col = stripIdentifier(isNullMatch[1]);
        const isNot = Boolean(isNullMatch[2]);
        const val = row[col];
        const pass = isNot ? val !== null && val !== undefined : val === null || val === undefined;
        if (!pass) groupPass = false;
        continue;
      }

      const opMatch = /^([a-zA-Z0-9_"`]+)\s*(=|!=|<>|>=|<=|>|<|LIKE)\s*(.+)$/i.exec(cond);
      if (!opMatch) continue;
      const col = stripIdentifier(opMatch[1]);
      const op = opMatch[2].toUpperCase();
      const rhsRaw = opMatch[3].trim();
      const rhs = rhsRaw === '?' ? nextParam() : parseSqlLiteral(rhsRaw);
      const lhs = row[col];

      let pass = false;
      if (op === '=') pass = lhs == rhs;
      else if (op === '!=' || op === '<>') pass = lhs != rhs;
      else if (op === '>') pass = Number(lhs) > Number(rhs);
      else if (op === '>=') pass = Number(lhs) >= Number(rhs);
      else if (op === '<') pass = Number(lhs) < Number(rhs);
      else if (op === '<=') pass = Number(lhs) <= Number(rhs);
      else if (op === 'LIKE') {
        const pattern = String(rhs ?? '')
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          .replace(/%/g, '.*')
          .replace(/_/g, '.');
        pass = new RegExp(`^${pattern}$`, 'i').test(String(lhs ?? ''));
      }
      if (!pass) groupPass = false;
    }
    if (groupPass) return true;
  }
  return false;
}

function countPlaceholders(text: string): number {
  let count = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '?' && !inSingle && !inDouble) count++;
  }
  return count;
}

function executeDdlStatement(state: WebDatabaseState, stmt: string): void {
  const clean = stmt.replace(/--[^\n]*/g, '').trim();
  if (!clean) return;
  if (/^(PRAGMA|CREATE\s+(UNIQUE\s+)?INDEX|BEGIN|COMMIT|ROLLBACK)/i.test(clean)) return;

  const createMatch = /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z0-9_"`]+)\s*\(([\s\S]+)\)$/i.exec(
    clean,
  );
  if (createMatch) {
    const tableName = stripIdentifier(createMatch[1]).toLowerCase();
    if (state.tables[tableName]) return;
    const defs = splitTopLevelComma(createMatch[2]);
    const columns: string[] = [];
    const defaults: Record<string, unknown> = {};
    let primaryKey: string | undefined;
    let autoIncrement = false;

    for (const def of defs) {
      if (/^(PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK|CONSTRAINT)\b/i.test(def)) continue;
      const colMatch = /^([a-zA-Z0-9_"`]+)\s*(.*)$/i.exec(def);
      if (!colMatch) continue;
      const colName = stripIdentifier(colMatch[1]);
      const rest = colMatch[2] || '';
      columns.push(colName);
      if (/PRIMARY\s+KEY/i.test(rest)) {
        primaryKey = colName;
        if (/AUTOINCREMENT/i.test(rest) || /\bINTEGER\b/i.test(rest)) {
          autoIncrement = true;
        }
      }
      const defValMatch = /\bDEFAULT\s+('[^']*'|"[^"]*"|-?\d+(?:\.\d+)?|NULL|TRUE|FALSE)/i.exec(rest);
      if (defValMatch) {
        defaults[colName] = parseSqlLiteral(defValMatch[1]);
      }
    }

    state.tables[tableName] = {
      columns,
      primaryKey,
      autoIncrement,
      defaults,
      nextRowId: 1,
      rows: [],
    };
    return;
  }

  const alterMatch =
    /^ALTER\s+TABLE\s+([a-zA-Z0-9_"`]+)\s+ADD\s+(?:COLUMN\s+)?([a-zA-Z0-9_"`]+)\s*(.*)$/i.exec(
      clean,
    );
  if (alterMatch) {
    const tableName = stripIdentifier(alterMatch[1]).toLowerCase();
    const colName = stripIdentifier(alterMatch[2]);
    const rest = alterMatch[3] || '';
    const table = state.tables[tableName];
    if (table && !table.columns.includes(colName)) {
      table.columns.push(colName);
      const defValMatch = /\bDEFAULT\s+('[^']*'|"[^"]*"|-?\d+(?:\.\d+)?|NULL|TRUE|FALSE)/i.exec(rest);
      const defVal = defValMatch ? parseSqlLiteral(defValMatch[1]) : null;
      table.defaults[colName] = defVal;
      for (const row of table.rows) {
        if (!(colName in row)) row[colName] = defVal;
      }
    }
    return;
  }

  const dropMatch = /^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([a-zA-Z0-9_"`]+)$/i.exec(clean);
  if (dropMatch) {
    delete state.tables[stripIdentifier(dropMatch[1]).toLowerCase()];
  }
}

export function createWebSqliteFallback() {
  return {
    dbOpen: async (payload: { extensionId: string; dbName?: string }): Promise<DbOpenResponse> => {
      const dbPath = dbVirtualPath(payload.extensionId, payload.dbName);
      const key = storageKey(payload.extensionId, payload.dbName);
      const state = loadState(key);
      saveState(key, state);
      return { ok: true, dbPath, engine: 'web-localstorage' };
    },

    dbExec: async (payload: {
      extensionId: string;
      sql: string;
      dbName?: string;
    }): Promise<DbExecResponse> => {
      const dbPath = dbVirtualPath(payload.extensionId, payload.dbName);
      const key = storageKey(payload.extensionId, payload.dbName);
      const state = loadState(key);
      for (const stmt of splitStatements(payload.sql)) {
        executeDdlStatement(state, stmt);
      }
      saveState(key, state);
      return { ok: true, dbPath };
    },

    dbRun: async (payload: {
      extensionId: string;
      sql: string;
      params?: unknown[];
      dbName?: string;
    }): Promise<DbRunResponse> => {
      const dbPath = dbVirtualPath(payload.extensionId, payload.dbName);
      const key = storageKey(payload.extensionId, payload.dbName);
      const state = loadState(key);
      const params = Array.isArray(payload.params) ? payload.params : [];
      const clean = String(payload.sql || '').trim().replace(/;+$/, '');

      const insertMatch =
        /^INSERT\s+(?:OR\s+(REPLACE|IGNORE)\s+)?INTO\s+([a-zA-Z0-9_"`]+)\s*\(([^)]+)\)\s*VALUES\s*\(([\s\S]+)\)$/i.exec(
          clean,
        );
      if (insertMatch) {
        const conflictMode = (insertMatch[1] || '').toUpperCase();
        const tableName = stripIdentifier(insertMatch[2]).toLowerCase();
        const table = state.tables[tableName];
        if (!table) throw new Error(`no such table: ${tableName}`);

        const cols = splitTopLevelComma(insertMatch[3]).map(stripIdentifier);
        const valTokens = splitTopLevelComma(insertMatch[4]);
        let pIdx = 0;
        const row: Record<string, unknown> = {};
        for (const col of table.columns) {
          row[col] = col in table.defaults ? table.defaults[col] : null;
        }
        cols.forEach((col, i) => {
          const tok = valTokens[i]?.trim() ?? 'NULL';
          row[col] = tok === '?' ? (params[pIdx++] ?? null) : parseSqlLiteral(tok);
        });

        let lastRowId = table.nextRowId;
        if (table.primaryKey && (row[table.primaryKey] === null || row[table.primaryKey] === undefined)) {
          if (table.autoIncrement) {
            row[table.primaryKey] = table.nextRowId++;
            lastRowId = Number(row[table.primaryKey]);
          }
        } else if (table.primaryKey) {
          const pkVal = row[table.primaryKey];
          const existingIdx = table.rows.findIndex((r) => r[table.primaryKey!] == pkVal);
          if (existingIdx >= 0) {
            if (conflictMode === 'REPLACE') {
              table.rows[existingIdx] = row;
              saveState(key, state);
              return { ok: true, changes: 1, lastInsertRowid: lastRowId, dbPath };
            }
            if (conflictMode === 'IGNORE') {
              return { ok: true, changes: 0, lastInsertRowid: lastRowId, dbPath };
            }
            throw new Error(`UNIQUE constraint failed: ${tableName}.${table.primaryKey}`);
          }
          if (typeof pkVal === 'number' && pkVal >= table.nextRowId) {
            table.nextRowId = pkVal + 1;
            lastRowId = pkVal;
          }
        }

        table.rows.push(row);
        saveState(key, state);
        return { ok: true, changes: 1, lastInsertRowid: lastRowId, dbPath };
      }

      const updateMatch =
        /^UPDATE\s+([a-zA-Z0-9_"`]+)\s+SET\s+([\s\S]+?)(?:\s+WHERE\s+([\s\S]+))?$/i.exec(clean);
      if (updateMatch) {
        const tableName = stripIdentifier(updateMatch[1]).toLowerCase();
        const table = state.tables[tableName];
        if (!table) throw new Error(`no such table: ${tableName}`);
        const setParts = splitTopLevelComma(updateMatch[2]);
        const whereClause = updateMatch[3];
        const setParamCount = countPlaceholders(updateMatch[2]);
        let changes = 0;

        for (const row of table.rows) {
          if (!evaluateWhere(row, whereClause, params, setParamCount)) continue;
          let pIdx = 0;
          for (const part of setParts) {
            const eqIdx = part.indexOf('=');
            if (eqIdx < 0) continue;
            const col = stripIdentifier(part.slice(0, eqIdx));
            const expr = part.slice(eqIdx + 1).trim();
            if (expr === '?') {
              row[col] = params[pIdx++] ?? null;
            } else {
              const incMatch = /^([a-zA-Z0-9_"`]+)\s*\+\s*(\d+)$/.exec(expr);
              if (incMatch) {
                row[col] = Number(row[stripIdentifier(incMatch[1])] ?? 0) + Number(incMatch[2]);
              } else {
                row[col] = parseSqlLiteral(expr);
              }
            }
          }
          changes++;
        }
        saveState(key, state);
        return { ok: true, changes, lastInsertRowid: 0, dbPath };
      }

      const deleteMatch =
        /^DELETE\s+FROM\s+([a-zA-Z0-9_"`]+)(?:\s+WHERE\s+([\s\S]+))?$/i.exec(clean);
      if (deleteMatch) {
        const tableName = stripIdentifier(deleteMatch[1]).toLowerCase();
        const table = state.tables[tableName];
        if (!table) throw new Error(`no such table: ${tableName}`);
        const whereClause = deleteMatch[2];
        const before = table.rows.length;
        table.rows = table.rows.filter((row) => !evaluateWhere(row, whereClause, params, 0));
        const changes = before - table.rows.length;
        saveState(key, state);
        return { ok: true, changes, lastInsertRowid: 0, dbPath };
      }

      executeDdlStatement(state, clean);
      saveState(key, state);
      return { ok: true, changes: 0, lastInsertRowid: 0, dbPath };
    },

    dbQuery: async (payload: {
      extensionId: string;
      sql: string;
      params?: unknown[];
      dbName?: string;
    }): Promise<DbQueryResponse> => {
      const dbPath = dbVirtualPath(payload.extensionId, payload.dbName);
      const key = storageKey(payload.extensionId, payload.dbName);
      const state = loadState(key);
      const params = Array.isArray(payload.params) ? payload.params : [];
      const clean = String(payload.sql || '').trim().replace(/;+$/, '');

      const selectMatch =
        /^SELECT\s+([\s\S]+?)\s+FROM\s+([a-zA-Z0-9_"`]+)(?:\s+WHERE\s+([\s\S]+?))?(?:\s+ORDER\s+BY\s+([\s\S]+?))?(?:\s+LIMIT\s+(\d+))?$/i.exec(
          clean,
        );
      if (!selectMatch) {
        return { ok: true, rows: [], dbPath };
      }

      const selectExpr = selectMatch[1].trim();
      const tableName = stripIdentifier(selectMatch[2]).toLowerCase();
      const whereClause = selectMatch[3];
      const orderByClause = selectMatch[4];
      const limit = selectMatch[5] ? Number.parseInt(selectMatch[5], 10) : undefined;
      const table = state.tables[tableName];
      if (!table) throw new Error(`no such table: ${tableName}`);

      let rows = table.rows
        .filter((row) => evaluateWhere(row, whereClause, params, 0))
        .map((row) => ({ ...row }));

      if (/^COUNT\(\*\)(?:\s+AS\s+([a-zA-Z0-9_"`]+))?$/i.test(selectExpr)) {
        const aliasMatch = /AS\s+([a-zA-Z0-9_"`]+)$/i.exec(selectExpr);
        const alias = aliasMatch ? stripIdentifier(aliasMatch[1]) : 'COUNT(*)';
        return { ok: true, rows: [{ [alias]: rows.length }], dbPath };
      }

      if (orderByClause) {
        const orderSpecs = splitTopLevelComma(orderByClause).map((part) => {
          const tokens = part.trim().split(/\s+/);
          return {
            col: stripIdentifier(tokens[0]),
            desc: tokens[1]?.toUpperCase() === 'DESC',
          };
        });
        rows.sort((a, b) => {
          for (const spec of orderSpecs) {
            const av = a[spec.col];
            const bv = b[spec.col];
            if (av === bv) continue;
            if (av === null || av === undefined) return spec.desc ? 1 : -1;
            if (bv === null || bv === undefined) return spec.desc ? -1 : 1;
            const cmp =
              typeof av === 'number' && typeof bv === 'number'
                ? av - bv
                : String(av).localeCompare(String(bv));
            if (cmp !== 0) return spec.desc ? -cmp : cmp;
          }
          return 0;
        });
      }

      if (limit !== undefined && Number.isFinite(limit)) {
        rows = rows.slice(0, Math.max(0, limit));
      }

      if (selectExpr !== '*') {
        const wantedCols = splitTopLevelComma(selectExpr).map((expr) => {
          const asMatch = /^([a-zA-Z0-9_"`]+)\s+AS\s+([a-zA-Z0-9_"`]+)$/i.exec(expr.trim());
          if (asMatch) {
            return { src: stripIdentifier(asMatch[1]), out: stripIdentifier(asMatch[2]) };
          }
          const col = stripIdentifier(expr);
          return { src: col, out: col };
        });
        rows = rows.map((row) => {
          const projected: Record<string, unknown> = {};
          for (const { src, out } of wantedCols) {
            projected[out] = row[src] ?? null;
          }
          return projected;
        });
      }

      return { ok: true, rows, dbPath };
    },

    dbGet: async (payload: {
      extensionId: string;
      sql: string;
      params?: unknown[];
      dbName?: string;
    }): Promise<DbGetResponse> => {
      const api = createWebSqliteFallback();
      const res = await api.dbQuery(payload);
      return { ok: true, row: res.rows.length > 0 ? res.rows[0] : null, dbPath: res.dbPath };
    },

    dbClose: async (): Promise<DbCloseResponse> => ({ ok: true, closed: true }),
  };
}
