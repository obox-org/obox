mod py_bridge;

use napi::bindgen_prelude::{AsyncTask, Buffer};
use napi::{Env, Error, Result, Task};
use napi_derive::napi;
use std::collections::HashMap;
use std::path::Path;

#[napi(object)]
pub struct NativeAddonInfo {
    pub version: String,
    pub os: String,
    pub arch: String,
    pub crates: Vec<String>,
}

#[napi(object)]
pub struct JsScannedExtensionEntry {
    pub folder_name: String,
    pub extension_dir: String,
    pub manifest_path: String,
    pub manifest_raw: String,
    pub entry_files: HashMap<String, String>,
    #[napi(js_name = "i18nFiles")]
    pub i18n_files: HashMap<String, String>,
    pub origin: String,
    pub error: Option<String>,
}

#[napi(object)]
pub struct JsOixInstallResult {
    pub ok: bool,
    pub installed_dir: Option<String>,
    pub folder_name: Option<String>,
    pub extension_id: Option<String>,
    pub extension_name: Option<String>,
    pub author: Option<String>,
    pub manifest_raw: Option<String>,
    pub entry_files: HashMap<String, String>,
    #[napi(js_name = "i18nFiles")]
    pub i18n_files: HashMap<String, String>,
    pub is_update: bool,
    pub requires_restart: bool,
    pub error: Option<String>,
}

#[napi(object)]
pub struct JsUninstallResult {
    pub ok: bool,
    pub error: Option<String>,
}

#[napi(object)]
pub struct JsFsStatInfo {
    pub is_file: bool,
    pub is_directory: bool,
    pub size: f64,
    pub ctime: f64,
    pub mtime: f64,
}

#[napi(object)]
pub struct JsFsDirEntry {
    pub name: String,
    #[napi(js_name = "type")]
    pub entry_type: String,
}

#[napi(object)]
pub struct JsDirStats {
    pub files: f64,
    pub directories: f64,
    pub total_bytes: f64,
}

#[napi(object)]
pub struct JsTaskSnapshot {
    pub id: String,
    pub kind: String,
    pub status: String,
    pub progress: f64,
    pub message: Option<String>,
    pub created_at_ms: f64,
    pub started_at_ms: Option<f64>,
    pub finished_at_ms: Option<f64>,
    pub result_json: Option<String>,
    pub error: Option<String>,
}

#[napi(object)]
pub struct JsWaveformOptions {
    pub width: u32,
    pub height: u32,
    pub samples: Vec<f64>,
    pub bg_rgba: Option<Vec<u32>>,
    pub line_rgba: Option<Vec<u32>>,
    pub grid_rgba: Option<Vec<u32>>,
    pub show_grid: Option<bool>,
    pub fill_under_curve: Option<bool>,
}

#[napi(object)]
pub struct JsHeatmapOptions {
    pub width: u32,
    pub height: u32,
    pub cols: u32,
    pub rows: u32,
    pub values: Vec<f64>,
    pub colormap: Option<String>,
    pub min_val: Option<f64>,
    pub max_val: Option<f64>,
}

#[napi(object)]
pub struct JsImageFilterOptions {
    pub target_width: Option<u32>,
    pub target_height: Option<u32>,
    pub grayscale: Option<bool>,
    pub invert: Option<bool>,
    pub brightness: Option<f64>,
    pub contrast: Option<f64>,
    pub blur_radius: Option<u32>,
}

#[napi(object)]
pub struct JsOffscreenFrame {
    pub width: u32,
    pub height: u32,
    pub rgba: Buffer,
    pub duration_ms: f64,
    pub renderer: String,
}

#[napi(object)]
pub struct JsNativeHostCall {
    pub method: String,
    pub params_json: String,
}

#[napi(object)]
pub struct JsNativeExtActionOutcome {
    pub ok: bool,
    pub entry_path: Option<String>,
    pub registered_commands: Vec<String>,
    pub host_calls: Vec<JsNativeHostCall>,
    pub result_json: Option<String>,
    pub error: Option<String>,
}

#[napi(object)]
pub struct JsSqliteRunResult {
    pub changes: f64,
    pub last_insert_rowid: f64,
}

fn to_rgba4(input: Option<Vec<u32>>, fallback: [u8; 4]) -> [u8; 4] {
    match input {
        Some(v) if v.len() >= 4 => [
            v[0].min(255) as u8,
            v[1].min(255) as u8,
            v[2].min(255) as u8,
            v[3].min(255) as u8,
        ],
        Some(v) if v.len() == 3 => [
            v[0].min(255) as u8,
            v[1].min(255) as u8,
            v[2].min(255) as u8,
            255,
        ],
        _ => fallback,
    }
}

fn map_scanned_entry(entry: obox_scanner::ScannedExtensionEntry) -> JsScannedExtensionEntry {
    JsScannedExtensionEntry {
        folder_name: entry.folder_name,
        extension_dir: entry.extension_dir,
        manifest_path: entry.manifest_path,
        manifest_raw: entry.manifest_raw,
        entry_files: entry.entry_files,
        i18n_files: entry.i18n_files,
        origin: entry.origin,
        error: entry.error,
    }
}

fn map_oix_outcome(outcome: obox_oix::OixInstallOutcome) -> JsOixInstallResult {
    JsOixInstallResult {
        ok: outcome.ok,
        installed_dir: outcome.installed_dir,
        folder_name: outcome.folder_name,
        extension_id: outcome.extension_id,
        extension_name: outcome.extension_name,
        author: outcome.author,
        manifest_raw: outcome.manifest_raw,
        entry_files: outcome.entry_files,
        i18n_files: outcome.i18n_files,
        is_update: outcome.is_update,
        requires_restart: outcome.requires_restart,
        error: outcome.error,
    }
}

fn map_task_snapshot(snap: obox_tasks::TaskSnapshot) -> JsTaskSnapshot {
    JsTaskSnapshot {
        id: snap.id,
        kind: snap.kind,
        status: snap.status,
        progress: snap.progress,
        message: snap.message,
        created_at_ms: snap.created_at_ms,
        started_at_ms: snap.started_at_ms,
        finished_at_ms: snap.finished_at_ms,
        result_json: snap.result_json,
        error: snap.error,
    }
}

fn map_offscreen_frame(frame: obox_render::OffscreenFrame) -> JsOffscreenFrame {
    JsOffscreenFrame {
        width: frame.width,
        height: frame.height,
        rgba: Buffer::from(frame.rgba),
        duration_ms: frame.duration_ms,
        renderer: frame.renderer,
    }
}

fn map_native_ext_outcome(out: obox_ext_host::NativeExtActionOutcome) -> JsNativeExtActionOutcome {
    JsNativeExtActionOutcome {
        ok: out.ok,
        entry_path: out.entry_path,
        registered_commands: out.registered_commands,
        host_calls: out
            .host_calls
            .into_iter()
            .map(|c| JsNativeHostCall {
                method: c.method,
                params_json: c.params_json,
            })
            .collect(),
        result_json: out.result_json,
        error: out.error,
    }
}

// ============================================================================
// Metadata & Synchronous APIs (preserved for backward compatibility)
// ============================================================================

#[napi]
pub fn native_info() -> NativeAddonInfo {
    NativeAddonInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        crates: vec![
            "obox-oix".to_string(),
            "obox-scanner".to_string(),
            "obox-ext-host".to_string(),
            "obox-fs".to_string(),
            "obox-render".to_string(),
            "obox-sqlite".to_string(),
            "obox-tasks".to_string(),
        ],
    }
}

#[napi]
pub fn scan_extensions_dir(
    target_dir: String,
    default_origin: Option<String>,
) -> Vec<JsScannedExtensionEntry> {
    let origin = default_origin.as_deref().unwrap_or("system");
    obox_scanner::scan_extensions_dir(Path::new(&target_dir), origin)
        .into_iter()
        .map(map_scanned_entry)
        .collect()
}

#[napi]
pub fn install_oix_buffer(
    user_extensions_dir: String,
    file_name: String,
    buffer: Buffer,
) -> JsOixInstallResult {
    let outcome =
        obox_oix::install_oix_bytes(Path::new(&user_extensions_dir), &file_name, buffer.as_ref());
    map_oix_outcome(outcome)
}

#[napi]
pub fn install_oix_file(user_extensions_dir: String, oix_file_path: String) -> JsOixInstallResult {
    let outcome =
        obox_oix::install_oix_file(Path::new(&user_extensions_dir), Path::new(&oix_file_path));
    map_oix_outcome(outcome)
}

#[napi]
pub fn uninstall_user_extension(
    user_extensions_dir: String,
    extension_id_or_folder: String,
) -> JsUninstallResult {
    match obox_oix::uninstall_user_extension(
        Path::new(&user_extensions_dir),
        &extension_id_or_folder,
    ) {
        Ok(()) => JsUninstallResult {
            ok: true,
            error: None,
        },
        Err(err) => JsUninstallResult {
            ok: false,
            error: Some(err),
        },
    }
}

#[napi]
pub fn sanitize_segment(segment: String) -> String {
    obox_oix::sanitize_segment(&segment)
}

#[napi]
pub fn stat_path(target_path: String) -> Result<JsFsStatInfo> {
    let info = obox_fs::stat_path(Path::new(&target_path)).map_err(Error::from_reason)?;
    Ok(JsFsStatInfo {
        is_file: info.is_file,
        is_directory: info.is_directory,
        size: info.size as f64,
        ctime: info.ctime_ms,
        mtime: info.mtime_ms,
    })
}

#[napi]
pub fn read_dir_entries(target_path: String) -> Result<Vec<JsFsDirEntry>> {
    let entries = obox_fs::read_dir_entries(Path::new(&target_path)).map_err(Error::from_reason)?;
    Ok(entries
        .into_iter()
        .map(|e| JsFsDirEntry {
            name: e.name,
            entry_type: e.entry_type,
        })
        .collect())
}

#[napi]
pub fn dir_stats(target_path: String) -> Result<JsDirStats> {
    let stats = obox_fs::dir_stats(Path::new(&target_path)).map_err(Error::from_reason)?;
    Ok(JsDirStats {
        files: stats.files as f64,
        directories: stats.directories as f64,
        total_bytes: stats.total_bytes as f64,
    })
}

#[napi]
pub fn sha256_file(target_path: String) -> Result<String> {
    obox_fs::sha256_file(Path::new(&target_path)).map_err(Error::from_reason)
}

#[napi]
pub fn sha256_buffer(data: Buffer) -> String {
    obox_fs::sha256_bytes(data.as_ref())
}

#[napi]
pub fn write_file_atomic(target_path: String, content: String) -> Result<bool> {
    obox_fs::write_file_atomic(Path::new(&target_path), content.as_bytes())
        .map_err(Error::from_reason)?;
    Ok(true)
}

// ============================================================================
// Non-Blocking AsyncTask APIs (offloaded to native worker threads, returns Promise)
// ============================================================================

pub struct ScanExtensionsTask {
    target_dir: String,
    default_origin: String,
}

impl Task for ScanExtensionsTask {
    type Output = Vec<obox_scanner::ScannedExtensionEntry>;
    type JsValue = Vec<JsScannedExtensionEntry>;

    fn compute(&mut self) -> Result<Self::Output> {
        Ok(obox_scanner::scan_extensions_dir(
            Path::new(&self.target_dir),
            &self.default_origin,
        ))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output.into_iter().map(map_scanned_entry).collect())
    }
}

#[napi]
pub fn scan_extensions_dir_async(
    target_dir: String,
    default_origin: Option<String>,
) -> AsyncTask<ScanExtensionsTask> {
    AsyncTask::new(ScanExtensionsTask {
        target_dir,
        default_origin: default_origin.unwrap_or_else(|| "system".to_string()),
    })
}

pub struct InstallOixBufferTask {
    user_extensions_dir: String,
    file_name: String,
    bytes: Vec<u8>,
}

impl Task for InstallOixBufferTask {
    type Output = obox_oix::OixInstallOutcome;
    type JsValue = JsOixInstallResult;

    fn compute(&mut self) -> Result<Self::Output> {
        Ok(obox_oix::install_oix_bytes(
            Path::new(&self.user_extensions_dir),
            &self.file_name,
            &self.bytes,
        ))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(map_oix_outcome(output))
    }
}

#[napi]
pub fn install_oix_buffer_async(
    user_extensions_dir: String,
    file_name: String,
    buffer: Buffer,
) -> AsyncTask<InstallOixBufferTask> {
    AsyncTask::new(InstallOixBufferTask {
        user_extensions_dir,
        file_name,
        bytes: buffer.as_ref().to_vec(),
    })
}

pub struct InstallOixFileTask {
    user_extensions_dir: String,
    oix_file_path: String,
}

impl Task for InstallOixFileTask {
    type Output = obox_oix::OixInstallOutcome;
    type JsValue = JsOixInstallResult;

    fn compute(&mut self) -> Result<Self::Output> {
        Ok(obox_oix::install_oix_file(
            Path::new(&self.user_extensions_dir),
            Path::new(&self.oix_file_path),
        ))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(map_oix_outcome(output))
    }
}

#[napi]
pub fn install_oix_file_async(
    user_extensions_dir: String,
    oix_file_path: String,
) -> AsyncTask<InstallOixFileTask> {
    AsyncTask::new(InstallOixFileTask {
        user_extensions_dir,
        oix_file_path,
    })
}

pub struct DirStatsTask {
    target_path: String,
}

impl Task for DirStatsTask {
    type Output = obox_fs::DirStats;
    type JsValue = JsDirStats;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_fs::dir_stats(Path::new(&self.target_path)).map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(JsDirStats {
            files: output.files as f64,
            directories: output.directories as f64,
            total_bytes: output.total_bytes as f64,
        })
    }
}

#[napi]
pub fn dir_stats_async(target_path: String) -> AsyncTask<DirStatsTask> {
    AsyncTask::new(DirStatsTask { target_path })
}

pub struct Sha256FileTask {
    target_path: String,
}

impl Task for Sha256FileTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_fs::sha256_file(Path::new(&self.target_path)).map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
pub fn canonicalize_path_with_tail(target_path: String) -> Result<String> {
    obox_fs::canonicalize_with_tail(Path::new(&target_path)).map_err(Error::from_reason)
}

pub struct ReadFileUtf8Task {
    target_path: String,
    max_bytes: usize,
}

impl Task for ReadFileUtf8Task {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_fs::read_file_utf8(Path::new(&self.target_path), self.max_bytes)
            .map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
pub fn read_file_utf8_async(
    target_path: String,
    max_bytes: Option<u32>,
) -> AsyncTask<ReadFileUtf8Task> {
    let limit = max_bytes.map(|v| v as usize).unwrap_or(64 * 1024 * 1024);
    AsyncTask::new(ReadFileUtf8Task {
        target_path,
        max_bytes: limit,
    })
}

pub struct ReadFileBytesTask {
    target_path: String,
    max_bytes: usize,
}

impl Task for ReadFileBytesTask {
    type Output = Vec<u8>;
    type JsValue = Buffer;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_fs::read_file_bytes(Path::new(&self.target_path), self.max_bytes)
            .map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(Buffer::from(output))
    }
}

#[napi]
pub fn read_file_bytes_async(
    target_path: String,
    max_bytes: Option<u32>,
) -> AsyncTask<ReadFileBytesTask> {
    let limit = max_bytes.map(|v| v as usize).unwrap_or(64 * 1024 * 1024);
    AsyncTask::new(ReadFileBytesTask {
        target_path,
        max_bytes: limit,
    })
}

pub struct WriteBytesAtomicTask {
    target_path: String,
    bytes: Vec<u8>,
}

impl Task for WriteBytesAtomicTask {
    type Output = bool;
    type JsValue = bool;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_fs::write_file_atomic(Path::new(&self.target_path), &self.bytes)
            .map_err(Error::from_reason)?;
        Ok(true)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
pub fn write_file_atomic_async(
    target_path: String,
    content: String,
) -> AsyncTask<WriteBytesAtomicTask> {
    AsyncTask::new(WriteBytesAtomicTask {
        target_path,
        bytes: content.into_bytes(),
    })
}

#[napi]
pub fn write_bytes_atomic_async(
    target_path: String,
    data: Buffer,
) -> AsyncTask<WriteBytesAtomicTask> {
    AsyncTask::new(WriteBytesAtomicTask {
        target_path,
        bytes: data.as_ref().to_vec(),
    })
}

pub struct StatPathTask {
    target_path: String,
}

impl Task for StatPathTask {
    type Output = obox_fs::FsStatInfo;
    type JsValue = JsFsStatInfo;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_fs::stat_path(Path::new(&self.target_path)).map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, info: Self::Output) -> Result<Self::JsValue> {
        Ok(JsFsStatInfo {
            is_file: info.is_file,
            is_directory: info.is_directory,
            size: info.size as f64,
            ctime: info.ctime_ms,
            mtime: info.mtime_ms,
        })
    }
}

#[napi]
pub fn stat_path_async(target_path: String) -> AsyncTask<StatPathTask> {
    AsyncTask::new(StatPathTask { target_path })
}

pub struct ReadDirEntriesTask {
    target_path: String,
}

impl Task for ReadDirEntriesTask {
    type Output = Vec<obox_fs::FsDirEntry>;
    type JsValue = Vec<JsFsDirEntry>;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_fs::read_dir_entries(Path::new(&self.target_path)).map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, entries: Self::Output) -> Result<Self::JsValue> {
        Ok(entries
            .into_iter()
            .map(|e| JsFsDirEntry {
                name: e.name,
                entry_type: e.entry_type,
            })
            .collect())
    }
}

#[napi]
pub fn read_dir_entries_async(target_path: String) -> AsyncTask<ReadDirEntriesTask> {
    AsyncTask::new(ReadDirEntriesTask { target_path })
}

pub struct CreateDirAllTask {
    target_path: String,
}

impl Task for CreateDirAllTask {
    type Output = bool;
    type JsValue = bool;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_fs::create_dir_all(Path::new(&self.target_path)).map_err(Error::from_reason)?;
        Ok(true)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
pub fn create_dir_all_async(target_path: String) -> AsyncTask<CreateDirAllTask> {
    AsyncTask::new(CreateDirAllTask { target_path })
}

pub struct RemovePathTask {
    target_path: String,
    recursive: bool,
}

impl Task for RemovePathTask {
    type Output = bool;
    type JsValue = bool;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_fs::remove_path(Path::new(&self.target_path), self.recursive)
            .map_err(Error::from_reason)?;
        Ok(true)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
pub fn remove_path_async(target_path: String, recursive: bool) -> AsyncTask<RemovePathTask> {
    AsyncTask::new(RemovePathTask {
        target_path,
        recursive,
    })
}

pub struct CopyPathTask {
    src_path: String,
    dst_path: String,
}

impl Task for CopyPathTask {
    type Output = u64;
    type JsValue = f64;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_fs::copy_path(Path::new(&self.src_path), Path::new(&self.dst_path))
            .map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output as f64)
    }
}

#[napi]
pub fn copy_path_async(src_path: String, dst_path: String) -> AsyncTask<CopyPathTask> {
    AsyncTask::new(CopyPathTask { src_path, dst_path })
}

pub struct MovePathTask {
    src_path: String,
    dst_path: String,
}

impl Task for MovePathTask {
    type Output = bool;
    type JsValue = bool;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_fs::move_path(Path::new(&self.src_path), Path::new(&self.dst_path))
            .map_err(Error::from_reason)?;
        Ok(true)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
pub fn move_path_async(src_path: String, dst_path: String) -> AsyncTask<MovePathTask> {
    AsyncTask::new(MovePathTask { src_path, dst_path })
}

#[napi]
pub fn sha256_file_async(target_path: String) -> AsyncTask<Sha256FileTask> {
    AsyncTask::new(Sha256FileTask { target_path })
}

// ============================================================================
// Managed Rust Background Task Queue (`obox-tasks`)
// ============================================================================

#[napi]
pub fn submit_background_task(
    kind: String,
    payload_json: Option<String>,
) -> Result<JsTaskSnapshot> {
    let snap = obox_tasks::submit_task(kind, payload_json).map_err(Error::from_reason)?;
    Ok(map_task_snapshot(snap))
}

#[napi]
pub fn get_background_task(task_id: String) -> Option<JsTaskSnapshot> {
    obox_tasks::get_task(&task_id).map(map_task_snapshot)
}

#[napi]
pub fn list_background_tasks() -> Vec<JsTaskSnapshot> {
    obox_tasks::list_tasks()
        .into_iter()
        .map(map_task_snapshot)
        .collect()
}

#[napi]
pub fn cancel_background_task(task_id: String) -> bool {
    obox_tasks::cancel_task(&task_id)
}

#[napi]
pub fn clear_finished_background_tasks() -> u32 {
    obox_tasks::clear_finished_tasks()
}

// ============================================================================
// Native Offscreen Rendering AsyncTasks (`obox-render`)
// ============================================================================

pub struct RenderWaveformTask {
    options: obox_render::WaveformRenderOptions,
}

impl Task for RenderWaveformTask {
    type Output = obox_render::OffscreenFrame;
    type JsValue = JsOffscreenFrame;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_render::render_waveform_offscreen(&self.options).map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(map_offscreen_frame(output))
    }
}

#[napi]
pub fn render_waveform_offscreen_async(
    options: JsWaveformOptions,
) -> AsyncTask<RenderWaveformTask> {
    AsyncTask::new(RenderWaveformTask {
        options: obox_render::WaveformRenderOptions {
            width: options.width,
            height: options.height,
            samples: options.samples,
            bg_rgba: to_rgba4(options.bg_rgba, [15, 18, 24, 255]),
            line_rgba: to_rgba4(options.line_rgba, [59, 130, 246, 255]),
            grid_rgba: to_rgba4(options.grid_rgba, [42, 49, 62, 255]),
            show_grid: options.show_grid.unwrap_or(true),
            fill_under_curve: options.fill_under_curve.unwrap_or(true),
        },
    })
}

pub struct RenderHeatmapTask {
    options: obox_render::HeatmapRenderOptions,
}

impl Task for RenderHeatmapTask {
    type Output = obox_render::OffscreenFrame;
    type JsValue = JsOffscreenFrame;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_render::render_heatmap_offscreen(&self.options).map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(map_offscreen_frame(output))
    }
}

#[napi]
pub fn render_heatmap_offscreen_async(options: JsHeatmapOptions) -> AsyncTask<RenderHeatmapTask> {
    AsyncTask::new(RenderHeatmapTask {
        options: obox_render::HeatmapRenderOptions {
            width: options.width,
            height: options.height,
            cols: options.cols,
            rows: options.rows,
            values: options.values,
            colormap: options.colormap.unwrap_or_else(|| "viridis".to_string()),
            min_val: options.min_val,
            max_val: options.max_val,
        },
    })
}

pub struct ProcessRgbaTask {
    rgba: Vec<u8>,
    width: u32,
    height: u32,
    options: obox_render::ImageFilterOptions,
}

impl Task for ProcessRgbaTask {
    type Output = obox_render::OffscreenFrame;
    type JsValue = JsOffscreenFrame;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_render::process_rgba_offscreen(&self.rgba, self.width, self.height, &self.options)
            .map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(map_offscreen_frame(output))
    }
}

#[napi]
pub fn process_rgba_offscreen_async(
    rgba: Buffer,
    width: u32,
    height: u32,
    options: JsImageFilterOptions,
) -> AsyncTask<ProcessRgbaTask> {
    AsyncTask::new(ProcessRgbaTask {
        rgba: rgba.as_ref().to_vec(),
        width,
        height,
        options: obox_render::ImageFilterOptions {
            target_width: options.target_width,
            target_height: options.target_height,
            grayscale: options.grayscale.unwrap_or(false),
            invert: options.invert.unwrap_or(false),
            brightness: options.brightness.unwrap_or(0.0),
            contrast: options.contrast.unwrap_or(1.0),
            blur_radius: options.blur_radius.unwrap_or(0),
        },
    })
}

pub struct EncodePngTask {
    rgba: Vec<u8>,
    width: u32,
    height: u32,
}

impl Task for EncodePngTask {
    type Output = Vec<u8>;
    type JsValue = Buffer;

    fn compute(&mut self) -> Result<Self::Output> {
        obox_render::encode_rgba_to_png(&self.rgba, self.width, self.height)
            .map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(Buffer::from(output))
    }
}

#[napi]
pub fn encode_rgba_to_png_async(
    rgba: Buffer,
    width: u32,
    height: u32,
) -> AsyncTask<EncodePngTask> {
    AsyncTask::new(EncodePngTask {
        rgba: rgba.as_ref().to_vec(),
        width,
        height,
    })
}

// ============================================================================
// Native Rust Extension Host (`obox-ext-host`: index.dll / index.so / index.dylib)
// ============================================================================

pub struct ActivateRustExtensionTask {
    extension_id: String,
    extension_dir: String,
    entry_rel: Option<String>,
    context_json: String,
}

impl Task for ActivateRustExtensionTask {
    type Output = obox_ext_host::NativeExtActionOutcome;
    type JsValue = JsNativeExtActionOutcome;

    fn compute(&mut self) -> Result<Self::Output> {
        Ok(obox_ext_host::activate_rust_extension(
            &self.extension_id,
            Path::new(&self.extension_dir),
            self.entry_rel.as_deref(),
            &self.context_json,
        ))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(map_native_ext_outcome(output))
    }
}

pub struct InvokeRustExtensionCommandTask {
    extension_id: String,
    command_id: String,
    args_json: String,
    context_json: Option<String>,
}

impl Task for InvokeRustExtensionCommandTask {
    type Output = obox_ext_host::NativeExtActionOutcome;
    type JsValue = JsNativeExtActionOutcome;

    fn compute(&mut self) -> Result<Self::Output> {
        Ok(obox_ext_host::invoke_rust_extension_command(
            &self.extension_id,
            &self.command_id,
            &self.args_json,
            self.context_json.as_deref(),
        ))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(map_native_ext_outcome(output))
    }
}

pub struct DeactivateRustExtensionTask {
    extension_id: String,
}

impl Task for DeactivateRustExtensionTask {
    type Output = obox_ext_host::NativeExtActionOutcome;
    type JsValue = JsNativeExtActionOutcome;

    fn compute(&mut self) -> Result<Self::Output> {
        Ok(obox_ext_host::deactivate_rust_extension(&self.extension_id))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(map_native_ext_outcome(output))
    }
}

#[napi]
pub fn activate_rust_extension(
    extension_id: String,
    extension_dir: String,
    entry_rel: Option<String>,
    context_json: String,
) -> JsNativeExtActionOutcome {
    map_native_ext_outcome(obox_ext_host::activate_rust_extension(
        &extension_id,
        Path::new(&extension_dir),
        entry_rel.as_deref(),
        &context_json,
    ))
}

#[napi]
pub fn activate_rust_extension_async(
    extension_id: String,
    extension_dir: String,
    entry_rel: Option<String>,
    context_json: String,
) -> AsyncTask<ActivateRustExtensionTask> {
    AsyncTask::new(ActivateRustExtensionTask {
        extension_id,
        extension_dir,
        entry_rel,
        context_json,
    })
}

#[napi]
pub fn invoke_rust_extension_command(
    extension_id: String,
    command_id: String,
    args_json: String,
    context_json: Option<String>,
) -> JsNativeExtActionOutcome {
    map_native_ext_outcome(obox_ext_host::invoke_rust_extension_command(
        &extension_id,
        &command_id,
        &args_json,
        context_json.as_deref(),
    ))
}

#[napi]
pub fn invoke_rust_extension_command_async(
    extension_id: String,
    command_id: String,
    args_json: String,
    context_json: Option<String>,
) -> AsyncTask<InvokeRustExtensionCommandTask> {
    AsyncTask::new(InvokeRustExtensionCommandTask {
        extension_id,
        command_id,
        args_json,
        context_json,
    })
}

#[napi]
pub fn deactivate_rust_extension(extension_id: String) -> JsNativeExtActionOutcome {
    map_native_ext_outcome(obox_ext_host::deactivate_rust_extension(&extension_id))
}

#[napi]
pub fn deactivate_rust_extension_async(
    extension_id: String,
) -> AsyncTask<DeactivateRustExtensionTask> {
    AsyncTask::new(DeactivateRustExtensionTask { extension_id })
}

#[napi]
pub fn list_loaded_rust_extensions() -> Vec<String> {
    obox_ext_host::list_loaded_rust_extensions()
}

// ============================================================================
// Bundled Local SQLite3 Database (`obox-sqlite`)
// ============================================================================

#[napi]
pub fn sqlite_open(db_path: String) -> Result<String> {
    obox_sqlite::sqlite_open(Path::new(&db_path)).map_err(Error::from_reason)
}

#[napi]
pub fn sqlite_exec(db_path: String, sql: String) -> Result<bool> {
    obox_sqlite::sqlite_exec(Path::new(&db_path), &sql).map_err(Error::from_reason)
}

#[napi]
pub fn sqlite_run(
    db_path: String,
    sql: String,
    params_json: Option<String>,
) -> Result<JsSqliteRunResult> {
    let res = obox_sqlite::sqlite_run(Path::new(&db_path), &sql, params_json.as_deref())
        .map_err(Error::from_reason)?;
    Ok(JsSqliteRunResult {
        changes: res.changes as f64,
        last_insert_rowid: res.last_insert_rowid as f64,
    })
}

#[napi]
pub fn sqlite_query(
    db_path: String,
    sql: String,
    params_json: Option<String>,
) -> Result<String> {
    obox_sqlite::sqlite_query(Path::new(&db_path), &sql, params_json.as_deref())
        .map_err(Error::from_reason)
}

#[napi]
pub fn sqlite_close(db_path: String) -> Result<bool> {
    obox_sqlite::sqlite_close(Path::new(&db_path)).map_err(Error::from_reason)
}

#[napi]
pub fn sqlite_close_all() -> u32 {
    obox_sqlite::sqlite_close_all()
}

// ============================================================================
// Rust Middleware -> Embedded Python 3.14t (`obox_py.pyd` / `obox_py.so` + WebAgg)
// ============================================================================

pub struct PyExecPydTask {
    embed_dir: String,
    pyd_path: String,
    code: String,
    globals_json: Option<String>,
}

impl Task for PyExecPydTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<Self::Output> {
        py_bridge::exec_via_pyd(
            &self.embed_dir,
            &self.pyd_path,
            &self.code,
            self.globals_json.as_deref(),
        )
        .map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
pub fn configure_rust_ext_py_bridge(embed_dir: String, pyd_path: String) -> bool {
    if embed_dir.trim().is_empty() || pyd_path.trim().is_empty() {
        return false;
    }
    obox_ext_host::configure_py_bridge(
        embed_dir,
        pyd_path,
        py_bridge::exec_via_pyd,
        py_bridge::runtime_info_via_pyd,
        py_bridge::webagg_via_pyd,
    );
    true
}

#[napi]
pub fn py_exec_pyd_async(
    embed_dir: String,
    pyd_path: String,
    code: String,
    globals_json: Option<String>,
) -> AsyncTask<PyExecPydTask> {
    obox_ext_host::configure_py_bridge(
        embed_dir.clone(),
        pyd_path.clone(),
        py_bridge::exec_via_pyd,
        py_bridge::runtime_info_via_pyd,
        py_bridge::webagg_via_pyd,
    );
    AsyncTask::new(PyExecPydTask {
        embed_dir,
        pyd_path,
        code,
        globals_json,
    })
}

pub struct PyRuntimeInfoPydTask {
    embed_dir: String,
    pyd_path: String,
}

impl Task for PyRuntimeInfoPydTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<Self::Output> {
        py_bridge::runtime_info_via_pyd(&self.embed_dir, &self.pyd_path).map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
pub fn py_runtime_info_pyd_async(
    embed_dir: String,
    pyd_path: String,
) -> AsyncTask<PyRuntimeInfoPydTask> {
    obox_ext_host::configure_py_bridge(
        embed_dir.clone(),
        pyd_path.clone(),
        py_bridge::exec_via_pyd,
        py_bridge::runtime_info_via_pyd,
        py_bridge::webagg_via_pyd,
    );
    AsyncTask::new(PyRuntimeInfoPydTask {
        embed_dir,
        pyd_path,
    })
}

pub struct PyWebaggPydTask {
    embed_dir: String,
    pyd_path: String,
    cmd_json: String,
}

impl Task for PyWebaggPydTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<Self::Output> {
        py_bridge::webagg_via_pyd(&self.embed_dir, &self.pyd_path, &self.cmd_json)
            .map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
pub fn py_webagg_pyd_async(
    embed_dir: String,
    pyd_path: String,
    cmd_json: String,
) -> AsyncTask<PyWebaggPydTask> {
    obox_ext_host::configure_py_bridge(
        embed_dir.clone(),
        pyd_path.clone(),
        py_bridge::exec_via_pyd,
        py_bridge::runtime_info_via_pyd,
        py_bridge::webagg_via_pyd,
    );
    AsyncTask::new(PyWebaggPydTask {
        embed_dir,
        pyd_path,
        cmd_json,
    })
}

// ============================================================================
// OS Working-Set & Heap Memory Reclamation (`trim_process_memory`)
// ============================================================================

#[cfg(windows)]
mod win_mem {
    use std::ffi::c_void;

    const PROCESS_SET_QUOTA: u32 = 0x0100;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> *mut c_void;
        fn GetProcessHeap() -> *mut c_void;
        fn HeapCompact(h_heap: *mut c_void, dw_flags: u32) -> usize;
        fn SetProcessWorkingSetSize(
            h_process: *mut c_void,
            dw_minimum_working_set_size: usize,
            dw_maximum_working_set_size: usize,
        ) -> i32;
        fn OpenProcess(
            dw_desired_access: u32,
            b_inherit_handle: i32,
            dw_process_id: u32,
        ) -> *mut c_void;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    pub fn trim_current_and_children(pids: &[u32]) -> u32 {
        let mut trimmed = 0u32;
        let current_pid = std::process::id();
        unsafe {
            let heap = GetProcessHeap();
            if !heap.is_null() {
                let _ = HeapCompact(heap, 0);
            }
            if SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX) != 0 {
                trimmed += 1;
            }
            for &pid in pids {
                if pid == 0 || pid == current_pid {
                    continue;
                }
                let h = OpenProcess(
                    PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION,
                    0,
                    pid,
                );
                if !h.is_null() {
                    if SetProcessWorkingSetSize(h, usize::MAX, usize::MAX) != 0 {
                        trimmed += 1;
                    }
                    let _ = CloseHandle(h);
                }
            }
        }
        trimmed
    }
}

#[napi(object)]
pub struct JsResolvedStaticFile {
    pub status: u32,
    pub real_path: Option<String>,
    pub content_type: String,
    pub is_html: bool,
    pub size: f64,
}

#[napi]
pub fn resolve_confined_static_file(
    base_root: String,
    folder_name: String,
    rel_segments: Vec<String>,
) -> JsResolvedStaticFile {
    let res = obox_fs::resolve_confined_static_file(
        Path::new(&base_root),
        &folder_name,
        &rel_segments,
    );
    JsResolvedStaticFile {
        status: res.status as u32,
        real_path: res.real_path,
        content_type: res.content_type,
        is_html: res.is_html,
        size: res.size as f64,
    }
}

#[napi]
pub fn compute_extensions_dir_signature(dir: String) -> String {
    obox_fs::compute_extensions_dir_signature(Path::new(&dir))
}

#[napi]
pub fn rewrite_vite_html_assets(html: String) -> String {
    obox_fs::rewrite_vite_html_assets(&html)
}

#[napi]
pub fn trim_process_memory(pids: Option<Vec<u32>>) -> u32 {
    let _ = obox_sqlite::sqlite_shrink_memory();
    #[cfg(windows)]
    {
        let list = pids.unwrap_or_default();
        return win_mem::trim_current_and_children(&list);
    }
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    {
        let _ = pids;
        unsafe {
            extern "C" {
                fn malloc_trim(pad: usize) -> i32;
            }
            return if malloc_trim(0) != 0 { 1 } else { 0 };
        }
    }
    #[cfg(target_os = "macos")]
    {
        let _ = pids;
        unsafe {
            extern "C" {
                fn malloc_zone_pressure_relief(zone: *mut std::ffi::c_void, goal: usize) -> usize;
            }
            let _ = malloc_zone_pressure_relief(std::ptr::null_mut(), 0);
        }
        return 1;
    }
    #[cfg(not(any(
        windows,
        all(target_os = "linux", target_env = "gnu"),
        target_os = "macos"
    )))]
    {
        let _ = pids;
        0
    }
}



