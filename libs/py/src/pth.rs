use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

/// Parsed representation of CPython's embeddable `python314t._pth` / `python314._pth` file.
///
/// A `._pth` file is NOT a binary or script; it is CPython's plain-text path isolation config:
/// - Each non-comment line adds an entry (resolved relative to the `.pth` directory) to `sys.path`.
/// - `import site` enables `site.py` so `Lib/site-packages` (numpy/pandas/matplotlib) is loaded.
/// - Its presence forces CPython into isolated mode so system Python / PYTHONPATH / Registry are ignored.
#[derive(Debug, Clone, Serialize)]
pub struct PthConfig {
    pub pth_file: PathBuf,
    pub embed_dir: PathBuf,
    pub search_paths: Vec<PathBuf>,
    pub import_site: bool,
}

impl PthConfig {
    /// Finds and parses `python314t._pth` (or `python314._pth`) inside `embed_dir` (`python/3.14t`).
    pub fn load_from_embed_dir(embed_dir: &Path) -> Result<Self, String> {
        let canonical_dir = embed_dir
            .canonicalize()
            .unwrap_or_else(|_| embed_dir.to_path_buf());

        let candidates = [
            canonical_dir.join("python314t._pth"),
            canonical_dir.join("python314._pth"),
        ];

        let pth_file = candidates
            .into_iter()
            .find(|p| p.exists())
            .ok_or_else(|| {
                format!(
                    "No python314t._pth or python314._pth found in {}",
                    canonical_dir.display()
                )
            })?;

        let raw = fs::read_to_string(&pth_file)
            .map_err(|e| format!("Failed to read {}: {e}", pth_file.display()))?;

        let mut search_paths = Vec::new();
        let mut import_site = false;

        for line in raw.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            if trimmed == "import site" {
                import_site = true;
                continue;
            }
            let resolved = if Path::new(trimmed).is_absolute() {
                PathBuf::from(trimmed)
            } else {
                canonical_dir.join(trimmed)
            };
            search_paths.push(resolved);
        }

        Ok(Self {
            pth_file,
            embed_dir: canonical_dir,
            search_paths,
            import_site,
        })
    }
}
