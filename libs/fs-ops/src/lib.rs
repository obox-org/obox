use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{BufReader, Read, Write};
use std::path::Path;
use std::time::UNIX_EPOCH;

#[derive(Debug, Clone, Serialize)]
pub struct FsStatInfo {
    pub is_file: bool,
    pub is_directory: bool,
    pub size: u64,
    pub ctime_ms: f64,
    pub mtime_ms: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct FsDirEntry {
    pub name: String,
    pub entry_type: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DirStats {
    pub files: u64,
    pub directories: u64,
    pub total_bytes: u64,
}

fn format_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

pub fn sha256_bytes(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    let digest = hasher.finalize();
    format_hex(&digest)
}

pub fn sha256_file(path: &Path) -> Result<String, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open {}: {e}", path.display()))?;
    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    Ok(format_hex(&digest))
}

pub fn stat_path(path: &Path) -> Result<FsStatInfo, String> {
    let meta = fs::metadata(path).map_err(|e| format!("stat failed for {}: {e}", path.display()))?;
    let ctime_ms = meta
        .created()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0);
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0);

    Ok(FsStatInfo {
        is_file: meta.is_file(),
        is_directory: meta.is_dir(),
        size: meta.len(),
        ctime_ms,
        mtime_ms,
    })
}

pub fn read_dir_entries(path: &Path) -> Result<Vec<FsDirEntry>, String> {
    let rd = fs::read_dir(path)
        .map_err(|e| format!("read_dir failed for {}: {e}", path.display()))?;
    let mut entries = Vec::new();
    for item in rd {
        let item = match item {
            Ok(v) => v,
            Err(_) => continue,
        };
        let name = item.file_name().to_string_lossy().to_string();
        let entry_type = match item.file_type() {
            Ok(ft) if ft.is_dir() => "directory",
            Ok(ft) if ft.is_symlink() => "symlink",
            _ => "file",
        };
        entries.push(FsDirEntry {
            name,
            entry_type: entry_type.to_string(),
        });
    }
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(entries)
}

pub fn dir_stats(root: &Path) -> Result<DirStats, String> {
    if !root.exists() {
        return Err(format!("Path does not exist: {}", root.display()));
    }
    let mut stats = DirStats {
        files: 0,
        directories: 0,
        total_bytes: 0,
    };
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let rd = match fs::read_dir(&dir) {
            Ok(r) => r,
            Err(_) => continue,
        };
        for entry in rd.flatten() {
            let meta = match entry.metadata() {
                Ok(m) => m,
                Err(_) => continue,
            };
            if meta.is_dir() {
                stats.directories += 1;
                stack.push(entry.path());
            } else if meta.is_file() {
                stats.files += 1;
                stats.total_bytes += meta.len();
            }
        }
    }
    Ok(stats)
}

/// Atomically writes bytes to `target` by creating a sibling temp file, flushing, and renaming.
pub fn write_file_atomic(target: &Path, content: &[u8]) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory {}: {e}", parent.display()))?;
    }
    let tmp_name = format!(
        ".{}.obox-tmp-{}",
        target
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "file".to_string()),
        std::process::id()
    );
    let tmp_path = target.with_file_name(tmp_name);

    {
        let mut f = File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp file {}: {e}", tmp_path.display()))?;
        f.write_all(content)
            .map_err(|e| format!("Failed to write temp file {}: {e}", tmp_path.display()))?;
        let _ = f.sync_all();
    }

    if let Err(rename_err) = fs::rename(&tmp_path, target) {
        // On Windows, replacing an existing file via rename can fail if target exists; remove & retry.
        if target.exists() {
            let _ = fs::remove_file(target);
            if let Err(retry_err) = fs::rename(&tmp_path, target) {
                let _ = fs::remove_file(&tmp_path);
                return Err(format!(
                    "Failed to move temp file into {}: {retry_err}",
                    target.display()
                ));
            }
        } else {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!(
                "Failed to move temp file into {}: {rename_err}",
                target.display()
            ));
        }
    }

    Ok(())
}
