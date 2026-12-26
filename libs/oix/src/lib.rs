use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::fs;
use std::io::{Cursor, Read};
use std::path::{Component, Path, PathBuf};
use zip::ZipArchive;

const MAX_OIX_SIZE_BYTES: usize = 50 * 1024 * 1024; // 50 MB safety limit

#[derive(Debug, Clone, Serialize)]
pub struct OixInstallOutcome {
    pub ok: bool,
    pub installed_dir: Option<String>,
    pub folder_name: Option<String>,
    pub extension_id: Option<String>,
    pub extension_name: Option<String>,
    pub author: Option<String>,
    pub manifest_raw: Option<String>,
    pub entry_files: HashMap<String, String>,
    pub i18n_files: HashMap<String, String>,
    pub is_update: bool,
    pub requires_restart: bool,
    pub error: Option<String>,
}

impl OixInstallOutcome {
    fn fail(msg: impl Into<String>) -> Self {
        Self {
            ok: false,
            installed_dir: None,
            folder_name: None,
            extension_id: None,
            extension_name: None,
            author: None,
            manifest_raw: None,
            entry_files: HashMap::new(),
            i18n_files: HashMap::new(),
            is_update: false,
            requires_restart: false,
            error: Some(msg.into()),
        }
    }
}

pub fn sanitize_segment(segment: &str) -> String {
    segment
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        .collect()
}

fn is_valid_identifier(s: &str) -> bool {
    let mut chars = s.chars();
    match chars.next() {
        Some(first) if first.is_ascii_alphanumeric() => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
}

fn normalize_archive_path(raw: &str) -> Option<String> {
    let replaced = raw.replace('\\', "/");
    let trimmed = replaced.strip_prefix("./").unwrap_or(&replaced);
    if trimmed.is_empty() || trimmed.ends_with('/') || trimmed.starts_with('/') {
        return None;
    }
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return None;
    }
    let parts: Vec<&str> = trimmed.split('/').collect();
    if parts.iter().any(|p| p.is_empty() || *p == "." || *p == "..") {
        return None;
    }
    if parts.first().copied() == Some("__MACOSX") {
        return None;
    }
    Some(trimmed.to_string())
}

struct ValidatedManifest {
    extension_id: String,
    extension_name: String,
    author: String,
    installed_folder_name: String,
    runtime: String,
    manifest_requires_restart: bool,
}

fn is_forbidden_system_manifest(obj: &Map<String, Value>, raw_id: &str, raw_author: &str) -> bool {
    let is_system_flag = obj.get("system").and_then(|v| v.as_bool()).unwrap_or(false);
    let is_locked_flag = obj.get("locked").and_then(|v| v.as_bool()).unwrap_or(false);
    let source_str = obj
        .get("source")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_lowercase();

    raw_author.eq_ignore_ascii_case("obox")
        || raw_id.to_lowercase().ends_with(".obox")
        || is_system_flag
        || is_locked_flag
        || source_str == "system"
}

fn normalize_native_target(raw: &str) -> Result<String, String> {
    let lower = raw.trim().to_lowercase();
    match lower.as_str() {
        "win32-x64" | "windows-x64" | "win-x64" => Ok("win32-x64".to_string()),
        "win32-arm64" | "windows-arm64" | "win-arm64" => Ok("win32-arm64".to_string()),
        "win" | "win32" | "windows" => Err(
            "Windows 平台的 Rust/Python 扩展必须明确声明架构：win32-x64 或 win32-arm64（不允许仅写 windows）。"
                .to_string(),
        ),
        "linux" => Ok("linux".to_string()),
        "linux-x64" => Ok("linux-x64".to_string()),
        "linux-arm64" => Ok("linux-arm64".to_string()),
        "macos" | "darwin" => Ok("darwin".to_string()),
        "macos-x64" | "darwin-x64" => Ok("darwin-x64".to_string()),
        "macos-arm64" | "darwin-arm64" => Ok("darwin-arm64".to_string()),
        _ => Err(format!(
            "不支持的目标平台声明 \"{raw}\"。请使用 win32-x64、win32-arm64、linux、linux-x64、linux-arm64、macos、darwin-x64 或 darwin-arm64。"
        )),
    }
}

fn current_host_platform_arch() -> (&'static str, &'static str) {
    let os = match std::env::consts::OS {
        "windows" => "win32",
        "macos" => "darwin",
        "linux" => "linux",
        other => other,
    };
    let arch = match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        other => other,
    };
    (os, arch)
}

fn target_matches_host(target: &str, host_os: &str, host_arch: &str) -> bool {
    if target == format!("{host_os}-{host_arch}") {
        return true;
    }
    (target == "linux" && host_os == "linux") || (target == "darwin" && host_os == "darwin")
}

fn validate_native_runtime_targets(obj: &Map<String, Value>) -> Result<(), String> {
    let runtime = obj
        .get("runtime")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_else(|| "js".to_string());

    if runtime != "rust" && runtime != "python" {
        return Ok(());
    }

    let mut raw_targets: Vec<String> = Vec::new();
    if let Some(t) = obj.get("target").and_then(|v| v.as_str()) {
        if !t.trim().is_empty() {
            raw_targets.push(t.trim().to_string());
        }
    }
    if let Some(arr) = obj.get("targets").and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(s) = item.as_str() {
                if !s.trim().is_empty() {
                    raw_targets.push(s.trim().to_string());
                }
            }
        }
    }

    if raw_targets.is_empty() {
        return Err(format!(
            "无效的 .oix 包：{runtime} 扩展必须在 manifest.json 中声明目标平台 target 或 targets（如 win32-x64、win32-arm64、linux、macos）。"
        ));
    }

    let mut normalized = Vec::with_capacity(raw_targets.len());
    for raw in &raw_targets {
        normalized.push(normalize_native_target(raw)?);
    }

    let (host_os, host_arch) = current_host_platform_arch();
    if !normalized
        .iter()
        .any(|t| target_matches_host(t, host_os, host_arch))
    {
        return Err(format!(
            "平台不兼容：该 {runtime} 扩展目标平台为 [{}]，无法安装到当前设备 ({host_os}-{host_arch})。",
            normalized.join(", ")
        ));
    }

    Ok(())
}

fn validate_declared_platforms(obj: &Map<String, Value>) -> Result<(), String> {
    let mut declared: Vec<String> = Vec::new();
    for key in ["platforms", "os"] {
        if let Some(arr) = obj.get(key).and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(s) = item.as_str() {
                    let trimmed = s.trim().to_lowercase();
                    if !trimmed.is_empty() {
                        declared.push(trimmed);
                    }
                }
            }
        }
    }
    if declared.is_empty() {
        return Ok(());
    }
    let (host_os, _) = current_host_platform_arch();
    let matched = declared.iter().any(|p| match p.as_str() {
        "win" | "win32" | "windows" => host_os == "win32",
        "mac" | "macos" | "darwin" => host_os == "darwin",
        "linux" => host_os == "linux",
        _ => false,
    });
    if !matched {
        return Err(format!(
            "平台不兼容：该扩展仅支持 [{}]，当前操作系统为 {host_os}。",
            declared.join(", ")
        ));
    }
    Ok(())
}

fn validate_user_manifest(manifest_raw: &str) -> Result<ValidatedManifest, String> {
    let value: Value = serde_json::from_str(manifest_raw)
        .map_err(|_| "无效的 .oix 包：manifest.json JSON 解析失败。".to_string())?;
    let obj = value
        .as_object()
        .ok_or_else(|| "无效的 .oix 包：manifest.json 必须是合法的 JSON 对象。".to_string())?;

    let raw_id = obj.get("id").and_then(|v| v.as_str()).map(str::trim).unwrap_or("");
    if raw_id.is_empty() {
        return Err("无效的 .oix 包：manifest.json 缺少必填字段 \"id\"。".to_string());
    }
    match obj.get("name") {
        Some(Value::String(s)) if !s.trim().is_empty() => {}
        Some(Value::Object(_)) => {}
        _ => return Err("无效的 .oix 包：manifest.json 缺少必填字段 \"name\"。".to_string()),
    }
    let raw_author = obj.get("author").and_then(|v| v.as_str()).map(str::trim).unwrap_or("");
    if raw_author.is_empty() {
        return Err("无效的 .oix 包：manifest.json 缺少必填字段 \"author\"。".to_string());
    }
    if is_forbidden_system_manifest(obj, raw_id, raw_author) {
        return Err(
            "禁止安装系统扩展：author 为 \"obox\" 或声明为系统扩展的 .oix 包不允许安装，仅允许安装用户扩展。"
                .to_string(),
        );
    }

    validate_declared_platforms(obj)?;
    validate_native_runtime_targets(obj)?;

    let author = sanitize_segment(raw_author);
    let author_suffix = format!(".{}", raw_author.to_lowercase());
    let raw_ext_name = if raw_id.to_lowercase().ends_with(&author_suffix) {
        &raw_id[..raw_id.len() - author_suffix.len()]
    } else {
        raw_id.split('.').next().unwrap_or("")
    };
    let extension_name = sanitize_segment(raw_ext_name);
    if !is_valid_identifier(&extension_name) || !is_valid_identifier(&author) {
        return Err(format!(
            "无效的扩展名称或作者标识（仅支持字母、数字、中划线与下划线）：{raw_ext_name}.{raw_author}"
        ));
    }

    let runtime = obj
        .get("runtime")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_else(|| "js".to_string());
    let manifest_requires_restart = obj
        .get("requiresRestart")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let installed_folder_name = format!("{extension_name}.{author}");
    Ok(ValidatedManifest {
        extension_id: installed_folder_name.clone(),
        extension_name,
        author,
        installed_folder_name,
        runtime,
        manifest_requires_restart,
    })
}

fn safe_join_within(base: &Path, rel: &str) -> Option<PathBuf> {
    let mut joined = base.to_path_buf();
    for comp in Path::new(rel).components() {
        match comp {
            Component::Normal(part) => joined.push(part),
            _ => return None,
        }
    }
    if joined == base || !joined.starts_with(base) {
        return None;
    }
    Some(joined)
}

fn read_normalized_archive(bytes: &[u8]) -> Result<HashMap<String, Vec<u8>>, String> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|_| {
        "无法解压 .oix 文件：请确认该文件是有效的 .oix (ZIP) 扩展包。".to_string()
    })?;
    let mut files = HashMap::with_capacity(archive.len());
    for i in 0..archive.len() {
        let mut file = archive
            .by_index(i)
            .map_err(|_| "无法读取 .oix 压缩包条目。".to_string())?;
        if file.is_dir() {
            continue;
        }
        let Some(safe_path) = normalize_archive_path(file.name()) else {
            continue;
        };
        let mut content = Vec::with_capacity(file.size().min(4 * 1024 * 1024) as usize);
        file.read_to_end(&mut content)
            .map_err(|_| format!("解压条目失败：{safe_path}"))?;
        files.insert(safe_path, content);
    }
    Ok(files)
}

fn locate_manifest(files: &HashMap<String, Vec<u8>>) -> Option<(String, &[u8])> {
    if let Some(bytes) = files.get("manifest.json") {
        return Some((String::new(), bytes.as_slice()));
    }
    let candidates: Vec<&String> = files
        .keys()
        .filter(|k| k.split('/').count() == 2 && k.ends_with("/manifest.json"))
        .collect();
    if candidates.len() == 1 {
        let key = candidates[0];
        let prefix = key[..key.len() - "manifest.json".len()].to_string();
        return files.get(key).map(|bytes| (prefix, bytes.as_slice()));
    }
    None
}

fn is_preserved_data_rel_path(rel_path: &str) -> bool {
    let first = rel_path.split('/').next().unwrap_or("");
    first.eq_ignore_ascii_case("data") || first.eq_ignore_ascii_case("storage")
}

fn cleanup_trash_dir(target_dir: &Path) {
    let trash_dir = target_dir.join("data").join(".trash");
    if !trash_dir.exists() {
        return;
    }
    if let Ok(entries) = fs::read_dir(&trash_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let _ = fs::remove_dir_all(&p);
            } else {
                let _ = fs::remove_file(&p);
            }
        }
    }
    if let Ok(mut remaining) = fs::read_dir(&trash_dir) {
        if remaining.next().is_none() {
            let _ = fs::remove_dir(&trash_dir);
        }
    }
}

fn move_locked_path_aside(target_dir: &Path, locked_path: &Path) -> bool {
    let trash_dir = target_dir.join("data").join(".trash");
    if fs::create_dir_all(&trash_dir).is_err() {
        return false;
    }
    let base_name = locked_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "locked".to_string());
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    for attempt in 0..8u32 {
        let dest = trash_dir.join(format!("{base_name}.{stamp}.{attempt}.old"));
        if !dest.exists() {
            if fs::rename(locked_path, &dest).is_ok() {
                return true;
            }
            break;
        }
    }
    false
}

fn write_file_replacing_locked(
    target_dir: &Path,
    dest_path: &Path,
    file_bytes: &[u8],
) -> Result<(), String> {
    match fs::write(dest_path, file_bytes) {
        Ok(()) => Ok(()),
        Err(first_err) => {
            // On Windows, a loaded .pyd/.dll returns os error 32 on write/delete,
            // but NTFS permits renaming the active image aside before creating the new file.
            if dest_path.exists() && move_locked_path_aside(target_dir, dest_path) {
                fs::write(dest_path, file_bytes).map_err(|e| format!("写入文件失败：{e}"))
            } else {
                Err(format!("写入文件失败：{first_err}"))
            }
        }
    }
}

fn clean_extension_dir_preserving_data(target_dir: &Path) -> Result<(), String> {
    cleanup_trash_dir(target_dir);
    let entries = fs::read_dir(target_dir)
        .map_err(|e| format!("无法读取已有扩展目录：{e}"))?;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.eq_ignore_ascii_case("data") || name_str.eq_ignore_ascii_case("storage") {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            if fs::remove_dir_all(&path).is_err() {
                let _ = move_locked_path_aside(target_dir, &path);
            }
        } else if fs::remove_file(&path).is_err() {
            let _ = move_locked_path_aside(target_dir, &path);
        }
    }
    Ok(())
}

fn extract_files_to_dir(
    target_dir: &Path,
    files: &HashMap<String, Vec<u8>>,
    root_prefix: &str,
) -> Result<(HashMap<String, String>, HashMap<String, String>), String> {
    let mut entry_files = HashMap::new();
    let mut i18n_files = HashMap::new();

    for (archive_path, file_bytes) in files {
        if !root_prefix.is_empty() && !archive_path.starts_with(root_prefix) {
            continue;
        }
        let rel_path = &archive_path[root_prefix.len()..];
        if rel_path.is_empty() {
            continue;
        }
        // Never allow an archive to overwrite or touch the persistent extension data/ directory
        if is_preserved_data_rel_path(rel_path) {
            continue;
        }

        let Some(dest_path) = safe_join_within(target_dir, rel_path) else {
            return Err(format!("检测到不安全的压缩包路径（{rel_path}），已中止安装。"));
        };
        if let Some(parent) = dest_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("写入目录失败：{e}"))?;
        }
        write_file_replacing_locked(target_dir, &dest_path, file_bytes)?;

        if rel_path.ends_with(".html")
            || rel_path.ends_with(".htm")
            || rel_path.ends_with(".js")
            || rel_path.ends_with(".cjs")
            || rel_path.ends_with(".mjs")
        {
            entry_files.insert(rel_path.to_string(), String::from_utf8_lossy(file_bytes).into_owned());
        } else if rel_path.starts_with("i18n/")
            && rel_path.ends_with(".json")
            && rel_path.split('/').count() == 2
        {
            let locale_key = &rel_path["i18n/".len()..rel_path.len() - ".json".len()];
            i18n_files.insert(locale_key.to_string(), String::from_utf8_lossy(file_bytes).into_owned());
        }
    }

    Ok((entry_files, i18n_files))
}

/// Validates and extracts a `.oix` (ZIP) archive buffer directly into `user_extensions_dir/{name}.{author}`.
pub fn install_oix_bytes(
    user_extensions_dir: &Path,
    file_name: &str,
    bytes: &[u8],
) -> OixInstallOutcome {
    if !file_name.to_lowercase().ends_with(".oix") {
        return OixInstallOutcome::fail("仅支持从 .oix 扩展包文件进行安装。");
    }
    if bytes.is_empty() || bytes.len() > MAX_OIX_SIZE_BYTES {
        return OixInstallOutcome::fail(".oix 文件为空或超出大小限制（最大 50MB）。");
    }

    let normalized_files = match read_normalized_archive(bytes) {
        Ok(f) => f,
        Err(msg) => return OixInstallOutcome::fail(msg),
    };
    let Some((root_prefix, manifest_data)) = locate_manifest(&normalized_files) else {
        return OixInstallOutcome::fail("无效的 .oix 包：压缩包根目录未找到 manifest.json。");
    };

    let manifest_raw = String::from_utf8_lossy(manifest_data).into_owned();
    let validated = match validate_user_manifest(&manifest_raw) {
        Ok(v) => v,
        Err(msg) => return OixInstallOutcome::fail(msg),
    };

    if let Err(e) = fs::create_dir_all(user_extensions_dir) {
        return OixInstallOutcome::fail(format!("无法创建用户扩展目录：{e}"));
    }
    let resolved_base = fs::canonicalize(user_extensions_dir)
        .unwrap_or_else(|_| user_extensions_dir.to_path_buf());
    let Some(target_dir) = safe_join_within(&resolved_base, &validated.installed_folder_name) else {
        return OixInstallOutcome::fail("非法安装路径，已拒绝写入。");
    };

    let is_update = target_dir.exists();
    if is_update {
        if let Err(e) = clean_extension_dir_preserving_data(&target_dir) {
            return OixInstallOutcome::fail(e);
        }
    }
    if let Err(e) = fs::create_dir_all(&target_dir) {
        return OixInstallOutcome::fail(format!("无法创建目标扩展目录：{e}"));
    }
    if let Err(e) = fs::create_dir_all(target_dir.join("data")) {
        return OixInstallOutcome::fail(format!("无法创建扩展数据目录：{e}"));
    }

    let (entry_files, i18n_files) = match extract_files_to_dir(&target_dir, &normalized_files, &root_prefix) {
        Ok(extracted) => extracted,
        Err(msg) => {
            if !is_update {
                let _ = fs::remove_dir_all(&target_dir);
            }
            return OixInstallOutcome::fail(msg);
        }
    };

    let requires_restart = validated.manifest_requires_restart
        || (is_update && (validated.runtime == "rust" || validated.runtime == "python"));

    OixInstallOutcome {
        ok: true,
        installed_dir: Some(target_dir.to_string_lossy().into_owned()),
        folder_name: Some(validated.installed_folder_name),
        extension_id: Some(validated.extension_id),
        extension_name: Some(validated.extension_name),
        author: Some(validated.author),
        manifest_raw: Some(manifest_raw),
        entry_files,
        i18n_files,
        is_update,
        requires_restart,
        error: None,
    }
}

pub fn install_oix_file(user_extensions_dir: &Path, oix_file_path: &Path) -> OixInstallOutcome {
    let file_name = oix_file_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    if !file_name.to_lowercase().ends_with(".oix") {
        return OixInstallOutcome::fail("仅支持安装 .oix 后缀的扩展包文件。");
    }
    if !oix_file_path.exists() {
        return OixInstallOutcome::fail(format!("找不到 .oix 文件：{}", oix_file_path.display()));
    }
    match fs::read(oix_file_path) {
        Ok(bytes) => install_oix_bytes(user_extensions_dir, &file_name, &bytes),
        Err(e) => OixInstallOutcome::fail(format!("读取 .oix 文件失败：{e}")),
    }
}

fn cleanup_user_root_trash(resolved_base: &Path) {
    let trash_dir = resolved_base.join(".trash");
    if !trash_dir.exists() {
        return;
    }
    if let Ok(entries) = fs::read_dir(&trash_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let _ = fs::remove_dir_all(&p);
            } else {
                let _ = fs::remove_file(&p);
            }
        }
    }
    if let Ok(mut remaining) = fs::read_dir(&trash_dir) {
        if remaining.next().is_none() {
            let _ = fs::remove_dir(&trash_dir);
        }
    }
}

fn move_uninstalled_dir_to_trash(resolved_base: &Path, safe_folder: &str, target_dir: &Path) -> bool {
    let trash_dir = resolved_base.join(".trash");
    if fs::create_dir_all(&trash_dir).is_err() {
        return false;
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    for attempt in 0..8u32 {
        let dest = trash_dir.join(format!("{safe_folder}.{stamp}.{attempt}.removed"));
        if !dest.exists() {
            if fs::rename(target_dir, &dest).is_ok() {
                let _ = fs::remove_dir_all(&dest);
                return true;
            }
            break;
        }
    }
    false
}

pub fn uninstall_user_extension(
    user_extensions_dir: &Path,
    extension_id_or_folder: &str,
) -> Result<(), String> {
    let safe_folder = sanitize_segment(extension_id_or_folder);
    if safe_folder.is_empty() || safe_folder.to_lowercase().ends_with(".obox") {
        return Err("禁止卸载系统扩展。".to_string());
    }
    if !user_extensions_dir.exists() {
        return Ok(());
    }
    let resolved_base = fs::canonicalize(user_extensions_dir)
        .unwrap_or_else(|_| user_extensions_dir.to_path_buf());
    cleanup_user_root_trash(&resolved_base);
    let Some(target_dir) = safe_join_within(&resolved_base, &safe_folder) else {
        return Err("非法的卸载路径。".to_string());
    };
    if target_dir.exists() {
        let mut last_err: Option<std::io::Error> = None;
        for attempt in 0..5u32 {
            match fs::remove_dir_all(&target_dir) {
                Ok(()) => return Ok(()),
                Err(e) => {
                    last_err = Some(e);
                    if attempt < 4 {
                        std::thread::sleep(std::time::Duration::from_millis(80));
                    }
                }
            }
        }
        // On Windows, if a native binary (.dll/.pyd) is still mapped in-process, NTFS still permits
        // renaming the folder into hidden `.trash` (skipped by extension scanners) so uninstall takes effect immediately.
        if move_uninstalled_dir_to_trash(&resolved_base, &safe_folder, &target_dir) {
            return Ok(());
        }
        if let Some(e) = last_err {
            return Err(format!("卸载扩展目录失败：{e}"));
        }
    }
    Ok(())
}
