use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{params_from_iter, Connection};
use serde::Serialize;
use serde_json::{Map, Number, Value as JsonValue};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone, Serialize)]
pub struct SqliteRunResult {
    pub changes: u64,
    pub last_insert_rowid: i64,
}

static DB_POOL: OnceLock<Mutex<HashMap<String, Connection>>> = OnceLock::new();

fn pool() -> &'static Mutex<HashMap<String, Connection>> {
    DB_POOL.get_or_init(|| Mutex::new(HashMap::new()))
}

fn normalize_db_key(db_path: &Path) -> String {
    db_path.to_string_lossy().into_owned()
}

fn open_connection_internal(db_path: &Path) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create SQLite directory: {e}"))?;
        }
    }
    let conn = Connection::open(db_path)
        .map_err(|e| format!("Failed to open SQLite database '{}': {e}", db_path.display()))?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;\
         PRAGMA foreign_keys = ON;\
         PRAGMA busy_timeout = 5000;\
         PRAGMA cache_size = -1024;\
         PRAGMA mmap_size = 0;\
         PRAGMA temp_store = FILE;\
         PRAGMA journal_size_limit = 4194304;",
    )
    .map_err(|e| format!("Failed to configure SQLite PRAGMAs: {e}"))?;
    Ok(conn)
}

fn parse_params(params_json: Option<&str>) -> Result<Vec<SqlValue>, String> {
    let Some(raw) = params_json else {
        return Ok(Vec::new());
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "null" {
        return Ok(Vec::new());
    }
    let parsed: JsonValue =
        serde_json::from_str(trimmed).map_err(|e| format!("Invalid SQL params JSON: {e}"))?;
    let Some(arr) = parsed.as_array() else {
        return Err("SQL params JSON must be an array.".to_string());
    };

    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let sql_val = match item {
            JsonValue::Null => SqlValue::Null,
            JsonValue::Bool(b) => SqlValue::Integer(if *b { 1 } else { 0 }),
            JsonValue::Number(n) => {
                if let Some(i) = n.as_i64() {
                    SqlValue::Integer(i)
                } else if let Some(u) = n.as_u64() {
                    SqlValue::Integer(u as i64)
                } else if let Some(f) = n.as_f64() {
                    SqlValue::Real(f)
                } else {
                    SqlValue::Null
                }
            }
            JsonValue::String(s) => SqlValue::Text(s.clone()),
            JsonValue::Array(_) | JsonValue::Object(_) => SqlValue::Text(item.to_string()),
        };
        out.push(sql_val);
    }
    Ok(out)
}

fn value_ref_to_json(val: ValueRef<'_>) -> JsonValue {
    match val {
        ValueRef::Null => JsonValue::Null,
        ValueRef::Integer(i) => JsonValue::Number(Number::from(i)),
        ValueRef::Real(f) => Number::from_f64(f)
            .map(JsonValue::Number)
            .unwrap_or(JsonValue::Null),
        ValueRef::Text(bytes) => JsonValue::String(String::from_utf8_lossy(bytes).into_owned()),
        ValueRef::Blob(bytes) => {
            JsonValue::Array(bytes.iter().map(|b| JsonValue::from(*b)).collect())
        }
    }
}

fn with_connection<T, F>(db_path: &Path, op: F) -> Result<T, String>
where
    F: FnOnce(&mut Connection) -> Result<T, String>,
{
    let key = normalize_db_key(db_path);
    let mut guard = pool()
        .lock()
        .map_err(|_| "SQLite connection pool lock poisoned".to_string())?;
    if !guard.contains_key(&key) {
        let conn = open_connection_internal(db_path)?;
        guard.insert(key.clone(), conn);
    }
    let conn = guard
        .get_mut(&key)
        .ok_or_else(|| "SQLite connection missing from pool".to_string())?;
    op(conn)
}

pub fn sqlite_open(db_path: &Path) -> Result<String, String> {
    with_connection(db_path, |_| Ok(()))?;
    Ok(normalize_db_key(db_path))
}

pub fn sqlite_exec(db_path: &Path, sql: &str) -> Result<bool, String> {
    with_connection(db_path, |conn| {
        conn.execute_batch(sql)
            .map_err(|e| format!("SQLite exec error: {e}"))?;
        let _ = conn.execute_batch("PRAGMA shrink_memory;");
        Ok(true)
    })
}

pub fn sqlite_run(
    db_path: &Path,
    sql: &str,
    params_json: Option<&str>,
) -> Result<SqliteRunResult, String> {
    let params = parse_params(params_json)?;
    with_connection(db_path, |conn| {
        let changes = conn
            .execute(sql, params_from_iter(params.iter()))
            .map_err(|e| format!("SQLite run error: {e}"))?;
        let last_insert_rowid = conn.last_insert_rowid();
        let _ = conn.execute_batch("PRAGMA shrink_memory;");
        Ok(SqliteRunResult {
            changes: changes as u64,
            last_insert_rowid,
        })
    })
}

pub fn sqlite_query(
    db_path: &Path,
    sql: &str,
    params_json: Option<&str>,
) -> Result<String, String> {
    let params = parse_params(params_json)?;
    with_connection(db_path, |conn| {
        let serialized = {
            let mut stmt = conn
                .prepare(sql)
                .map_err(|e| format!("SQLite prepare error: {e}"))?;
            let col_names: Vec<String> = stmt
                .column_names()
                .iter()
                .map(|name| (*name).to_string())
                .collect();
            let mut rows = stmt
                .query(params_from_iter(params.iter()))
                .map_err(|e| format!("SQLite query error: {e}"))?;
            let mut results: Vec<JsonValue> = Vec::new();
            while let Some(row) = rows
                .next()
                .map_err(|e| format!("SQLite row read error: {e}"))?
            {
                let mut obj = Map::with_capacity(col_names.len());
                for (idx, col_name) in col_names.iter().enumerate() {
                    let raw_val = row
                        .get_ref(idx)
                        .map_err(|e| format!("SQLite column '{col_name}' error: {e}"))?;
                    obj.insert(col_name.clone(), value_ref_to_json(raw_val));
                }
                results.push(JsonValue::Object(obj));
            }
            serde_json::to_string(&results)
                .map_err(|e| format!("SQLite JSON serialize error: {e}"))?
        };
        let _ = conn.execute_batch("PRAGMA shrink_memory;");
        Ok(serialized)
    })
}

pub fn sqlite_shrink_memory() -> u32 {
    let Ok(mut guard) = pool().lock() else {
        return 0;
    };
    let mut count = 0u32;
    for conn in guard.values_mut() {
        let _ = conn.execute_batch("PRAGMA wal_checkpoint(PASSIVE); PRAGMA shrink_memory;");
        count += 1;
    }
    count
}

pub fn sqlite_close(db_path: &Path) -> Result<bool, String> {
    let key = normalize_db_key(db_path);
    let mut guard = pool()
        .lock()
        .map_err(|_| "SQLite connection pool lock poisoned".to_string())?;
    if let Some(conn) = guard.remove(&key) {
        let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA shrink_memory;");
        drop(conn);
        return Ok(true);
    }
    Ok(false)
}

pub fn sqlite_close_all() -> u32 {
    let Ok(mut guard) = pool().lock() else {
        return 0;
    };
    let count = guard.len() as u32;
    for (_, conn) in guard.drain() {
        let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA shrink_memory;");
    }
    count
}
