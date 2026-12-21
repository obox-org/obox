import type {
  DbCloseResponse,
  DbExecResponse,
  DbGetResponse,
  DbOpenResponse,
  DbQueryResponse,
  DbRunResponse,
  MstscLaunchOptions,
  MstscLaunchResult,
} from '../../../../preload/index.d';

export type {
  DbCloseResponse,
  DbExecResponse,
  DbGetResponse,
  DbOpenResponse,
  DbQueryResponse,
  DbRunResponse,
  MstscLaunchOptions,
  MstscLaunchResult,
};

export interface OboxDatabaseHandle {
  readonly extensionId: string;
  readonly dbName: string;
  readonly dbPath: string;
  readonly engine: DbOpenResponse['engine'];
  exec(sql: string): Promise<DbExecResponse>;
  run(sql: string, params?: unknown[]): Promise<DbRunResponse>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  close(): Promise<DbCloseResponse>;
}

/**
 * Local SQLite3 database API for obox extensions (`obox.db`).
 * Automatically creates and stores the SQLite3 `.db` file inside the extension's directory.
 */
export interface OboxDbAPI {
  open(extensionId: string, dbName?: string): Promise<OboxDatabaseHandle>;
  exec(extensionId: string, sql: string, dbName?: string): Promise<DbExecResponse>;
  run(
    extensionId: string,
    sql: string,
    params?: unknown[],
    dbName?: string,
  ): Promise<DbRunResponse>;
  query<T = Record<string, unknown>>(
    extensionId: string,
    sql: string,
    params?: unknown[],
    dbName?: string,
  ): Promise<T[]>;
  get<T = Record<string, unknown>>(
    extensionId: string,
    sql: string,
    params?: unknown[],
    dbName?: string,
  ): Promise<T | null>;
  close(extensionId: string, dbName?: string): Promise<DbCloseResponse>;
}
