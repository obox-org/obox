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

/// Reads an entire UTF-8 text file using buffered I/O with a safety size guard (default 64 MiB).
pub fn read_file_utf8(path: &Path, max_bytes: usize) -> Result<String, String> {
    let meta = fs::metadata(path)
        .map_err(|e| format!("Failed to stat {}: {e}", path.display()))?;
    if meta.len() as usize > max_bytes {
        return Err(format!(
            "File {} exceeds maximum allowed size ({} > {} bytes)",
            path.display(),
            meta.len(),
            max_bytes
        ));
    }
    let bytes = read_file_bytes(path, max_bytes)?;
    String::from_utf8(bytes)
        .map_err(|e| format!("File {} is not valid UTF-8: {e}", path.display()))
}

/// Reads raw bytes from a file using a pre-allocated buffer sized from metadata.
pub fn read_file_bytes(path: &Path, max_bytes: usize) -> Result<Vec<u8>, String> {
    let file = File::open(path)
        .map_err(|e| format!("Failed to open {}: {e}", path.display()))?;
    let initial_cap = file
        .metadata()
        .map(|m| (m.len() as usize).min(max_bytes))
        .unwrap_or(0);
    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut out = Vec::with_capacity(initial_cap);
    let mut chunk = [0u8; 64 * 1024];
    loop {
        let n = reader
            .read(&mut chunk)
            .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        if out.len().saturating_add(n) > max_bytes {
            return Err(format!(
                "File {} exceeds maximum allowed size ({} bytes)",
                path.display(),
                max_bytes
            ));
        }
        out.extend_from_slice(&chunk[..n]);
    }
    Ok(out)
}

pub fn create_dir_all(path: &Path) -> Result<(), String> {
    fs::create_dir_all(path)
        .map_err(|e| format!("Failed to create directory {}: {e}", path.display()))
}

pub fn remove_path(path: &Path, recursive: bool) -> Result<(), String> {
    if !path.exists() && fs::symlink_metadata(path).is_err() {
        return Ok(());
    }
    let meta = fs::symlink_metadata(path)
        .map_err(|e| format!("Failed to inspect {}: {e}", path.display()))?;
    if meta.is_dir() && !meta.file_type().is_symlink() {
        if recursive {
            fs::remove_dir_all(path)
                .map_err(|e| format!("Failed to remove directory {}: {e}", path.display()))
        } else {
            fs::remove_dir(path)
                .map_err(|e| format!("Failed to remove empty directory {}: {e}", path.display()))
        }
    } else {
        fs::remove_file(path)
            .map_err(|e| format!("Failed to remove file {}: {e}", path.display()))
    }
}

pub fn copy_path(src: &Path, dst: &Path) -> Result<u64, String> {
    let meta = fs::metadata(src)
        .map_err(|e| format!("Failed to stat source {}: {e}", src.display()))?;
    if meta.is_file() {
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create parent dir {}: {e}", parent.display()))?;
        }
        return fs::copy(src, dst).map_err(|e| {
            format!(
                "Failed to copy {} to {}: {e}",
                src.display(),
                dst.display()
            )
        });
    }
    if meta.is_dir() {
        fs::create_dir_all(dst)
            .map_err(|e| format!("Failed to create dir {}: {e}", dst.display()))?;
        let mut total_bytes: u64 = 0;
        let mut stack = vec![(src.to_path_buf(), dst.to_path_buf())];
        while let Some((cur_src, cur_dst)) = stack.pop() {
            fs::create_dir_all(&cur_dst)
                .map_err(|e| format!("Failed to create dir {}: {e}", cur_dst.display()))?;
            let rd = fs::read_dir(&cur_src)
                .map_err(|e| format!("Failed to read dir {}: {e}", cur_src.display()))?;
            for entry in rd.flatten() {
                let src_child = entry.path();
                let dst_child = cur_dst.join(entry.file_name());
                let ft = match entry.file_type() {
                    Ok(t) => t,
                    Err(_) => continue,
                };
                if ft.is_dir() {
                    stack.push((src_child, dst_child));
                } else if ft.is_file() {
                    total_bytes += fs::copy(&src_child, &dst_child).map_err(|e| {
                        format!(
                            "Failed to copy {} to {}: {e}",
                            src_child.display(),
                            dst_child.display()
                        )
                    })?;
                }
            }
        }
        return Ok(total_bytes);
    }
    Err(format!("Unsupported source type: {}", src.display()))
}

pub fn move_path(src: &Path, dst: &Path) -> Result<(), String> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create parent dir {}: {e}", parent.display()))?;
    }
    match fs::rename(src, dst) {
        Ok(()) => Ok(()),
        Err(_) => {
            // Cross-device fallback: copy + remove
            copy_path(src, dst)?;
            remove_path(src, true)
        }
    }
}

/// Resolves the deepest existing ancestor via `fs::canonicalize` (defeating symlink escapes)
/// and re-attaches any non-existent trailing path segments.
pub fn canonicalize_with_tail(raw_path: &Path) -> Result<String, String> {
    let mut cursor = if raw_path.is_absolute() {
        raw_path.to_path_buf()
    } else {
        std::env::current_dir()
            .map_err(|e| format!("Failed to resolve current_dir: {e}"))?
            .join(raw_path)
    };
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    loop {
        if let Ok(real) = fs::canonicalize(&cursor) {
            let mut out = real;
            for seg in tail.into_iter().rev() {
                out.push(seg);
            }
            let s = out.to_string_lossy().to_string();
            // Strip Windows extended-length verbatim prefix `\\?\` for Node path parity
            #[cfg(windows)]
            if let Some(stripped) = s.strip_prefix(r"\\?\") {
                return Ok(stripped.to_string());
            }
            return Ok(s);
        }
        match (cursor.file_name().map(|n| n.to_os_string()), cursor.parent()) {
            (Some(name), Some(parent)) if parent != cursor => {
                tail.push(name);
                cursor = parent.to_path_buf();
            }
            _ => {
                let mut out = cursor;
                for seg in tail.into_iter().rev() {
                    out.push(seg);
                }
                return Ok(out.to_string_lossy().to_string());
            }
        }
    }
}

