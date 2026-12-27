use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
pub struct ScannedExtensionEntry {
    pub folder_name: String,
    pub extension_dir: String,
    pub manifest_path: String,
    pub manifest_raw: String,
    pub entry_files: HashMap<String, String>,
    pub i18n_files: HashMap<String, String>,
    pub origin: String,
    pub error: Option<String>,
}

impl ScannedExtensionEntry {
    fn with_error(
        folder_name: String,
        extension_dir: String,
        manifest_path: String,
        default_origin: &str,
        error: String,
    ) -> Self {
        Self {
            folder_name,
            extension_dir,
            manifest_path,
            manifest_raw: String::new(),
            entry_files: HashMap::new(),
            i18n_files: HashMap::new(),
            origin: default_origin.to_string(),
            error: Some(error),
        }
    }
}

fn safe_resolve_child(base: &Path, rel: &str) -> Option<PathBuf> {
    let cleaned = rel.replace('\\', "/");
    let stripped = cleaned.strip_prefix("./").unwrap_or(&cleaned);
    let mut path = base.to_path_buf();
    for comp in Path::new(stripped).components() {
        match comp {
            Component::Normal(p) => path.push(p),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if !path.starts_with(base) {
        return None;
    }
    Some(path)
}

fn resolve_extension_origin(parsed: &Value, default_origin: &str) -> String {
    let author = parsed
        .get("author")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_default();

    if author == "obox" {
        "system".to_string()
    } else if !author.is_empty() {
        "user".to_string()
    } else {
        default_origin.to_string()
    }
}

fn is_js_lifecycle_path(rel: &str) -> bool {
    let lower = rel.trim().to_lowercase();
    lower.ends_with(".js") || lower.ends_with(".cjs") || lower.ends_with(".mjs")
}

fn load_html_entries(extension_dir: &Path, parsed: &Value) -> HashMap<String, String> {
    let mut entry_files = HashMap::new();
    if let Some(apps) = parsed
        .get("contributes")
        .and_then(|c| c.get("apps"))
        .and_then(|a| a.as_array())
    {
        for app_def in apps {
            let Some(entry_rel) = app_def.get("entry").and_then(|e| e.as_str()) else {
                continue;
            };
            let entry_base = entry_rel
                .trim()
                .split(['?', '#'])
                .next()
                .unwrap_or("");
            let trimmed = entry_base.trim_start_matches("./").trim_end_matches('/');
            if trimmed.is_empty() {
                continue;
            }
            if let Some(resolved_entry) = safe_resolve_child(extension_dir, trimmed) {
                if resolved_entry.is_file() {
                    if let Ok(content) = fs::read_to_string(&resolved_entry) {
                        entry_files.insert(trimmed.to_string(), content);
                    }
                } else if resolved_entry.is_dir() {
                    let dir_index = resolved_entry.join("index.html");
                    if dir_index.is_file() {
                        if let Ok(content) = fs::read_to_string(&dir_index) {
                            entry_files.insert(format!("{trimmed}/index.html"), content);
                        }
                    }
                }
            }
        }
    }

    if !entry_files.contains_key("dist/index.html") {
        let default_dist_index = extension_dir.join("dist").join("index.html");
        if default_dist_index.is_file() {
            if let Ok(content) = fs::read_to_string(&default_dist_index) {
                entry_files.insert("dist/index.html".to_string(), content);
            }
        }
    }

    if !entry_files.contains_key("index.html") {
        let default_index = extension_dir.join("index.html");
        if default_index.is_file() {
            if let Ok(content) = fs::read_to_string(&default_index) {
                entry_files.insert("index.html".to_string(), content);
            }
        }
    }

    let runtime = parsed
        .get("runtime")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_default();

    // Load VS Code-style JS lifecycle entrypoint only for JS/TS extensions;
    // Rust/Python extensions export `activate` and `deactivate` directly inside index.dll/.so/.dylib/.rlib/.pyd.
    if runtime != "rust" && runtime != "python" {
        if let Some(main_rel) = parsed.get("main").and_then(|v| v.as_str()) {
            let trimmed = main_rel.trim().trim_start_matches("./");
            if !trimmed.is_empty() && is_js_lifecycle_path(trimmed) {
                if let Some(resolved_main) = safe_resolve_child(extension_dir, trimmed) {
                    if resolved_main.is_file() {
                        if let Ok(content) = fs::read_to_string(&resolved_main) {
                            entry_files.insert(trimmed.to_string(), content);
                        }
                    }
                }
            }
        }
        for candidate in ["extensions.js", "extension.js"] {
            if !entry_files.contains_key(candidate) {
                let p = extension_dir.join(candidate);
                if p.is_file() {
                    if let Ok(content) = fs::read_to_string(&p) {
                        entry_files.insert(candidate.to_string(), content);
                    }
                }
            }
        }
    }

    entry_files
}

fn load_i18n_files(extension_dir: &Path) -> HashMap<String, String> {
    let mut i18n_files = HashMap::new();
    let i18n_dir = extension_dir.join("i18n");
    let Ok(rd) = fs::read_dir(&i18n_dir) else {
        return i18n_files;
    };
    for item in rd.flatten() {
        let file_name = item.file_name().to_string_lossy().into_owned();
        if file_name.to_lowercase().ends_with(".json") && item.path().is_file() {
            let locale_key = file_name[..file_name.len() - 5].to_string();
            if let Ok(content) = fs::read_to_string(item.path()) {
                i18n_files.insert(locale_key, content);
            }
        }
    }
    i18n_files
}

fn scan_single_folder(
    folder_name: String,
    extension_dir: PathBuf,
    default_origin: &str,
) -> Option<ScannedExtensionEntry> {
    let manifest_path = ["manifest.json", "extension.json"]
        .iter()
        .map(|name| extension_dir.join(name))
        .find(|p| p.exists())?;

    let extension_dir_str = extension_dir.to_string_lossy().into_owned();
    let manifest_path_str = manifest_path.to_string_lossy().into_owned();

    let manifest_raw = match fs::read_to_string(&manifest_path) {
        Ok(raw) => raw,
        Err(err) => {
            return Some(ScannedExtensionEntry::with_error(
                folder_name,
                extension_dir_str,
                manifest_path_str,
                default_origin,
                err.to_string(),
            ));
        }
    };

    let parsed: Value = match serde_json::from_str(&manifest_raw) {
        Ok(v) => v,
        Err(err) => {
            return Some(ScannedExtensionEntry::with_error(
                folder_name,
                extension_dir_str,
                manifest_path_str,
                default_origin,
                err.to_string(),
            ));
        }
    };

    Some(ScannedExtensionEntry {
        folder_name,
        extension_dir: extension_dir_str,
        manifest_path: manifest_path_str,
        manifest_raw,
        entry_files: load_html_entries(&extension_dir, &parsed),
        i18n_files: load_i18n_files(&extension_dir),
        origin: resolve_extension_origin(&parsed, default_origin),
        error: None,
    })
}

/// Scans an extension directory sequentially without spawning an idle thread pool.
/// Creates the directory if it does not yet exist.
pub fn scan_extensions_dir(target_dir: &Path, default_origin: &str) -> Vec<ScannedExtensionEntry> {
    if !target_dir.exists() {
        let _ = fs::create_dir_all(target_dir);
        return Vec::new();
    }

    let subdirs: Vec<(String, PathBuf)> = match fs::read_dir(target_dir) {
        Ok(rd) => rd
            .flatten()
            .filter_map(|entry| {
                let ft = entry.file_type().ok()?;
                if !ft.is_dir() {
                    return None;
                }
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with('.') {
                    return None;
                }
                Some((name, entry.path()))
            })
            .collect(),
        Err(_) => return Vec::new(),
    };

    let mut results: Vec<ScannedExtensionEntry> = subdirs
        .into_iter()
        .filter_map(|(name, path)| scan_single_folder(name, path, default_origin))
        .collect();

    results.sort_by(|a, b| a.folder_name.cmp(&b.folder_name));
    results
}
