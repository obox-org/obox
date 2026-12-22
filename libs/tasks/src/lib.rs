use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_CONCURRENT_WORKERS: usize = 2;
const MAX_FINISHED_TASKS: usize = 20;

struct WorkerSemaphore {
    active: Mutex<usize>,
    cv: Condvar,
}

impl WorkerSemaphore {
    fn acquire(&self) {
        if let Ok(mut active) = self.active.lock() {
            while *active >= MAX_CONCURRENT_WORKERS {
                match self.cv.wait(active) {
                    Ok(g) => active = g,
                    Err(_) => return,
                }
            }
            *active += 1;
        }
    }

    fn release(&self) {
        if let Ok(mut active) = self.active.lock() {
            *active = active.saturating_sub(1);
            self.cv.notify_one();
        }
    }
}

static WORKER_SEM: OnceLock<WorkerSemaphore> = OnceLock::new();

fn worker_sem() -> &'static WorkerSemaphore {
    WORKER_SEM.get_or_init(|| WorkerSemaphore {
        active: Mutex::new(0),
        cv: Condvar::new(),
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskSnapshot {
    pub id: String,
    pub kind: String,
    pub status: String, // "queued" | "running" | "completed" | "failed" | "cancelled"
    pub progress: f64,  // 0.0 .. 100.0
    pub message: Option<String>,
    pub created_at_ms: f64,
    pub started_at_ms: Option<f64>,
    pub finished_at_ms: Option<f64>,
    pub result_json: Option<String>,
    pub error: Option<String>,
}

struct ManagedTask {
    snapshot: TaskSnapshot,
    cancelled: Arc<AtomicBool>,
}

struct TaskRegistry {
    seq: AtomicU64,
    tasks: Mutex<HashMap<String, ManagedTask>>,
}

static GLOBAL_REGISTRY: OnceLock<TaskRegistry> = OnceLock::new();

fn registry() -> &'static TaskRegistry {
    GLOBAL_REGISTRY.get_or_init(|| TaskRegistry {
        seq: AtomicU64::new(1),
        tasks: Mutex::new(HashMap::new()),
    })
}

fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

fn update_task(task_id: &str, f: impl FnOnce(&mut TaskSnapshot)) {
    if let Ok(mut guard) = registry().tasks.lock() {
        if let Some(entry) = guard.get_mut(task_id) {
            f(&mut entry.snapshot);
        }
    }
}

fn required_str<'a>(payload: &'a Value, key: &str) -> Result<&'a str, String> {
    payload
        .get(key)
        .and_then(|v| v.as_str())
        .ok_or_else(|| format!("Missing {key}"))
}

fn collect_files_recursive(root: &Path, cancel: &AtomicBool) -> Vec<PathBuf> {
    let mut files = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        let Ok(rd) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in rd.flatten() {
            if cancel.load(Ordering::Relaxed) {
                break;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.is_dir() {
                stack.push(entry.path());
            } else if meta.is_file() {
                files.push(entry.path());
            }
        }
    }
    files
}

fn job_scan_extensions(payload: &Value, task_id: &str, cancel: &AtomicBool) -> Result<Value, String> {
    let target_dir = required_str(payload, "targetDir")?;
    let origin = payload
        .get("defaultOrigin")
        .and_then(|v| v.as_str())
        .unwrap_or("system");
    update_task(task_id, |s| {
        s.progress = 20.0;
        s.message = Some(format!("Scanning {target_dir}"));
    });
    let entries = obox_scanner::scan_extensions_dir(Path::new(target_dir), origin);
    if cancel.load(Ordering::Relaxed) {
        return Err("cancelled".to_string());
    }
    Ok(json!({ "count": entries.len(), "entries": entries }))
}

fn job_install_oix(payload: &Value, task_id: &str) -> Result<Value, String> {
    let user_dir = required_str(payload, "userExtensionsDir")?;
    let file_path = required_str(payload, "oixFilePath")?;
    update_task(task_id, |s| {
        s.progress = 25.0;
        s.message = Some("Extracting .oix archive".to_string());
    });
    let outcome = obox_oix::install_oix_file(Path::new(user_dir), Path::new(file_path));
    if outcome.ok {
        Ok(serde_json::to_value(outcome).unwrap_or(Value::Null))
    } else {
        Err(outcome.error.unwrap_or_else(|| "Failed to install .oix".to_string()))
    }
}

fn job_batch_hash_dir(payload: &Value, task_id: &str, cancel: &AtomicBool) -> Result<Value, String> {
    let target_dir = required_str(payload, "targetDir")?;
    let root = Path::new(target_dir);
    let files = collect_files_recursive(root, cancel);
    let total = files.len().max(1);
    let done = AtomicU64::new(0);

    let hashes: Vec<Value> = files
        .iter()
        .filter_map(|p| {
            if cancel.load(Ordering::Relaxed) {
                return None;
            }
            let digest = obox_fs::sha256_file(p).ok()?;
            let finished = done.fetch_add(1, Ordering::Relaxed) + 1;
            if finished % 16 == 0 || finished as usize == total {
                let pct = ((finished as f64 / total as f64) * 95.0).min(99.0);
                update_task(task_id, |s| {
                    s.progress = pct;
                    s.message = Some(format!("Hashed {finished}/{total} files"));
                });
            }
            let rel = p
                .strip_prefix(root)
                .unwrap_or(p)
                .to_string_lossy()
                .replace('\\', "/");
            Some(json!({ "file": rel, "sha256": digest }))
        })
        .collect();

    if cancel.load(Ordering::Relaxed) {
        return Err("cancelled".to_string());
    }
    Ok(json!({ "count": hashes.len(), "files": hashes }))
}

fn job_offscreen_waveform_png(payload: &Value) -> Result<Value, String> {
    let opts: obox_render::WaveformRenderOptions = serde_json::from_value(payload.clone())
        .map_err(|e| format!("Invalid waveform render payload: {e}"))?;
    let frame = obox_render::render_waveform_offscreen(&opts)?;
    let png_bytes = obox_render::encode_rgba_to_png(&frame.rgba, frame.width, frame.height)?;
    Ok(json!({
        "width": frame.width,
        "height": frame.height,
        "pngBytesLen": png_bytes.len(),
        "durationMs": frame.duration_ms,
    }))
}

fn execute_job(kind: &str, payload: &Value, task_id: &str, cancel: &AtomicBool) -> Result<Value, String> {
    match kind {
        "scan_extensions" => job_scan_extensions(payload, task_id, cancel),
        "install_oix_file" => job_install_oix(payload, task_id),
        "dir_stats" => {
            let target_path = required_str(payload, "targetPath")?;
            let stats = obox_fs::dir_stats(Path::new(target_path))?;
            Ok(serde_json::to_value(stats).unwrap_or(Value::Null))
        }
        "sha256_file" => {
            let target_path = required_str(payload, "targetPath")?;
            let digest = obox_fs::sha256_file(Path::new(target_path))?;
            Ok(json!({ "path": target_path, "sha256": digest }))
        }
        "batch_hash_dir" => job_batch_hash_dir(payload, task_id, cancel),
        "offscreen_waveform_png" => job_offscreen_waveform_png(payload),
        other => Err(format!("Unsupported background task kind: {other}")),
    }
}

fn run_task_on_pool(task_id: String, kind: String, payload: Value, cancel_flag: Arc<AtomicBool>) {
    if cancel_flag.load(Ordering::Relaxed) {
        update_task(&task_id, |s| {
            s.status = "cancelled".to_string();
            s.finished_at_ms = Some(now_ms());
            s.message = Some("Cancelled before start".to_string());
        });
        return;
    }

    update_task(&task_id, |s| {
        s.status = "running".to_string();
        s.started_at_ms = Some(now_ms());
        s.progress = 5.0;
    });

    match execute_job(&kind, &payload, &task_id, &cancel_flag) {
        Ok(val) => {
            let serialized = serde_json::to_string(&val).ok();
            update_task(&task_id, |s| {
                s.status = "completed".to_string();
                s.progress = 100.0;
                s.finished_at_ms = Some(now_ms());
                s.result_json = serialized;
                s.message = Some("Completed".to_string());
            });
        }
        Err(err) if err == "cancelled" || cancel_flag.load(Ordering::Relaxed) => {
            update_task(&task_id, |s| {
                s.status = "cancelled".to_string();
                s.finished_at_ms = Some(now_ms());
                s.message = Some("Cancelled".to_string());
            });
        }
        Err(err) => {
            update_task(&task_id, |s| {
                s.status = "failed".to_string();
                s.finished_at_ms = Some(now_ms());
                s.error = Some(err);
                s.message = Some("Failed".to_string());
            });
        }
    }
}

fn prune_finished_tasks_locked(guard: &mut HashMap<String, ManagedTask>) {
    let mut finished: Vec<(String, f64)> = guard
        .iter()
        .filter(|(_, v)| !matches!(v.snapshot.status.as_str(), "queued" | "running"))
        .map(|(k, v)| (k.clone(), v.snapshot.created_at_ms))
        .collect();
    if finished.len() <= MAX_FINISHED_TASKS {
        return;
    }
    finished.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
    let excess = finished.len() - MAX_FINISHED_TASKS;
    for (old_id, _) in finished.into_iter().take(excess) {
        guard.remove(&old_id);
    }
}

/// Submits a background job onto a bounded on-demand OS worker thread (max 2 concurrent)
/// so zero idle threads or stacks stay resident in memory.
pub fn submit_task(kind: String, payload_json: Option<String>) -> Result<TaskSnapshot, String> {
    let payload: Value = match payload_json {
        Some(raw) if !raw.trim().is_empty() => {
            serde_json::from_str(&raw).map_err(|e| format!("Invalid task payload JSON: {e}"))?
        }
        _ => json!({}),
    };

    let reg = registry();
    let seq = reg.seq.fetch_add(1, Ordering::Relaxed);
    let task_id = format!("rust-task-{seq}");
    let cancel_flag = Arc::new(AtomicBool::new(false));
    let initial = TaskSnapshot {
        id: task_id.clone(),
        kind: kind.clone(),
        status: "queued".to_string(),
        progress: 0.0,
        message: Some("Queued on Rust worker".to_string()),
        created_at_ms: now_ms(),
        started_at_ms: None,
        finished_at_ms: None,
        result_json: None,
        error: None,
    };

    {
        let mut guard = reg
            .tasks
            .lock()
            .map_err(|_| "Task registry lock poisoned".to_string())?;
        prune_finished_tasks_locked(&mut guard);
        guard.insert(
            task_id.clone(),
            ManagedTask {
                snapshot: initial.clone(),
                cancelled: Arc::clone(&cancel_flag),
            },
        );
    }

    let _ = std::thread::Builder::new()
        .name(format!("obox-task-{seq}"))
        .stack_size(512 * 1024)
        .spawn(move || {
            worker_sem().acquire();
            run_task_on_pool(task_id, kind, payload, cancel_flag);
            worker_sem().release();
            if let Ok(mut guard) = registry().tasks.lock() {
                prune_finished_tasks_locked(&mut guard);
            }
        });
    Ok(initial)
}

pub fn get_task(task_id: &str) -> Option<TaskSnapshot> {
    let guard = registry().tasks.lock().ok()?;
    guard.get(task_id).map(|m| m.snapshot.clone())
}

pub fn list_tasks() -> Vec<TaskSnapshot> {
    let Ok(guard) = registry().tasks.lock() else {
        return Vec::new();
    };
    let mut list: Vec<TaskSnapshot> = guard.values().map(|m| m.snapshot.clone()).collect();
    list.sort_by(|a, b| {
        b.created_at_ms
            .partial_cmp(&a.created_at_ms)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    list
}

pub fn cancel_task(task_id: &str) -> bool {
    let Ok(mut guard) = registry().tasks.lock() else {
        return false;
    };
    if let Some(entry) = guard.get_mut(task_id) {
        entry.cancelled.store(true, Ordering::Relaxed);
        if entry.snapshot.status == "queued" {
            entry.snapshot.status = "cancelled".to_string();
            entry.snapshot.finished_at_ms = Some(now_ms());
        }
        return true;
    }
    false
}

pub fn clear_finished_tasks() -> u32 {
    let Ok(mut guard) = registry().tasks.lock() else {
        return 0;
    };
    let before = guard.len();
    guard.retain(|_, v| matches!(v.snapshot.status.as_str(), "queued" | "running"));
    (before - guard.len()) as u32
}
