use serde::{Deserialize, Serialize};
use serde_json::Value;
use wasm_bindgen::prelude::*;

#[derive(Deserialize)]
struct SearchCandidate {
    id: String,
    label: String,
    #[serde(default)]
    detail: String,
    #[serde(default)]
    group: String,
}

#[derive(Serialize)]
struct SearchMatch {
    id: String,
    score: i32,
}

#[derive(Serialize)]
struct LttbOutput {
    xs: Vec<f64>,
    ys: Vec<f64>,
}

#[derive(Serialize)]
struct JsonFormatOutput {
    ok: bool,
    formatted: Option<String>,
    keys: usize,
    depth: usize,
    error: Option<String>,
}

#[derive(Serialize)]
struct LineMatch {
    #[serde(rename = "lineNumber")]
    line_number: usize,
    text: String,
}

#[derive(Serialize)]
struct LineFilterOutput {
    #[serde(rename = "totalLines")]
    total_lines: usize,
    #[serde(rename = "matchedCount")]
    matched_count: usize,
    matches: Vec<LineMatch>,
}

fn score_field(query_chars: &[char], text: &str, weight: i32) -> i32 {
    if query_chars.is_empty() {
        return 1;
    }
    let hay: Vec<char> = text.to_lowercase().chars().collect();
    if hay.is_empty() {
        return 0;
    }

    let query_str: String = query_chars.iter().collect();
    let hay_str: String = hay.iter().collect();

    if hay_str == query_str {
        return 1000 * weight;
    }
    if hay_str.starts_with(&query_str) {
        return 750 * weight - (hay.len() as i32).min(120);
    }
    if let Some(pos) = hay_str.find(&query_str) {
        return 500 * weight - (pos as i32 * 3).min(200);
    }

    let mut qi = 0usize;
    let mut score = 0i32;
    let mut consecutive = 0i32;
    for (idx, &ch) in hay.iter().enumerate() {
        if qi < query_chars.len() && ch == query_chars[qi] {
            score += 14;
            if idx == 0 {
                score += 24;
            } else if matches!(hay[idx - 1], ' ' | '-' | '_' | '.' | '/' | ':') {
                score += 18;
            }
            consecutive += 1;
            score += consecutive * 6;
            qi += 1;
        } else {
            consecutive = 0;
        }
    }

    if qi == query_chars.len() {
        (score * weight) - (hay.len() as i32).min(80)
    } else {
        0
    }
}

fn lttb_downsample_core(xs: &[f64], ys: &[f64], threshold: usize) -> (Vec<f64>, Vec<f64>) {
    let n = xs.len().min(ys.len());
    if threshold < 3 || n <= threshold {
        return (xs[..n].to_vec(), ys[..n].to_vec());
    }

    let mut out_x = Vec::with_capacity(threshold);
    let mut out_y = Vec::with_capacity(threshold);
    let bucket_size = (n - 2) as f64 / (threshold - 2) as f64;
    let mut a: usize = 0;
    out_x.push(xs[0]);
    out_y.push(ys[0]);

    for i in 0..(threshold - 2) {
        let next_start = (((i + 1) as f64) * bucket_size).floor() as usize + 1;
        let next_end = ((((i + 2) as f64) * bucket_size).floor() as usize + 1).min(n);

        let mut avg_x = 0.0;
        let mut avg_y = 0.0;
        let next_len = next_end.saturating_sub(next_start).max(1);
        for j in next_start..next_end {
            avg_x += xs[j];
            avg_y += ys[j];
        }
        avg_x /= next_len as f64;
        avg_y /= next_len as f64;

        let range_offs = ((i as f64) * bucket_size).floor() as usize + 1;
        let range_to = ((((i + 1) as f64) * bucket_size).floor() as usize + 1).min(n - 1);
        let (point_a_x, point_a_y) = (xs[a], ys[a]);

        let mut max_area = -1.0f64;
        let mut best_idx = range_offs;
        for j in range_offs..range_to {
            let area = ((point_a_x - avg_x) * (ys[j] - point_a_y)
                - (point_a_x - xs[j]) * (avg_y - point_a_y))
                .abs()
                * 0.5;
            if area > max_area {
                max_area = area;
                best_idx = j;
            }
        }

        out_x.push(xs[best_idx]);
        out_y.push(ys[best_idx]);
        a = best_idx;
    }

    out_x.push(xs[n - 1]);
    out_y.push(ys[n - 1]);
    (out_x, out_y)
}

#[wasm_bindgen]
pub fn wasm_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Fuzzy-matches and ranks candidates for Command Palette, Quick Launcher, or large lists.
#[wasm_bindgen]
pub fn fuzzy_search_json(query: &str, items_json: &str, limit: usize) -> String {
    let items: Vec<SearchCandidate> = match serde_json::from_str(items_json) {
        Ok(v) => v,
        Err(_) => return "[]".to_string(),
    };

    let trimmed = query.trim().to_lowercase();
    if trimmed.is_empty() {
        let out: Vec<SearchMatch> = items
            .into_iter()
            .take(if limit == 0 { usize::MAX } else { limit })
            .map(|c| SearchMatch { id: c.id, score: 1 })
            .collect();
        return serde_json::to_string(&out).unwrap_or_else(|_| "[]".to_string());
    }

    let q_chars: Vec<char> = trimmed.chars().collect();
    let mut matches: Vec<SearchMatch> = items
        .into_iter()
        .filter_map(|item| {
            let best = score_field(&q_chars, &item.label, 3)
                .max(score_field(&q_chars, &item.detail, 2))
                .max(score_field(&q_chars, &item.group, 1));
            (best > 0).then_some(SearchMatch { id: item.id, score: best })
        })
        .collect();

    matches.sort_by(|a, b| b.score.cmp(&a.score));
    if limit > 0 && matches.len() > limit {
        matches.truncate(limit);
    }

    serde_json::to_string(&matches).unwrap_or_else(|_| "[]".to_string())
}

/// Zero-JSON LTTB downsampling accepting typed Float64Array slices directly.
/// Returns a flat Float64Array laid out as `[x0, ..., xk-1, y0, ..., yk-1]`.
#[wasm_bindgen]
pub fn lttb_downsample_f64(xs: &[f64], ys: &[f64], threshold: usize) -> Vec<f64> {
    let (mut out_x, mut out_y) = lttb_downsample_core(xs, ys, threshold);
    out_x.append(&mut out_y);
    out_x
}

/// JSON wrapper around LTTB downsampling preserved for legacy callers.
#[wasm_bindgen]
pub fn lttb_downsample_json(xs_json: &str, ys_json: &str, threshold: usize) -> String {
    let xs: Vec<f64> = serde_json::from_str(xs_json).unwrap_or_default();
    let ys: Vec<f64> = serde_json::from_str(ys_json).unwrap_or_default();
    let (out_x, out_y) = lttb_downsample_core(&xs, &ys, threshold);
    serde_json::to_string(&LttbOutput {
        xs: out_x,
        ys: out_y,
    })
    .unwrap_or_else(|_| r#"{"xs":[],"ys":[]}"#.to_string())
}

fn measure_json(val: &Value, depth: usize, keys: &mut usize, max_depth: &mut usize) {
    if depth > *max_depth {
        *max_depth = depth;
    }
    match val {
        Value::Object(map) => {
            *keys += map.len();
            for v in map.values() {
                measure_json(v, depth + 1, keys, max_depth);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                measure_json(v, depth + 1, keys, max_depth);
            }
        }
        _ => {}
    }
}

/// Validates, analyzes, and pretty-prints large JSON payloads off the renderer main thread.
#[wasm_bindgen]
pub fn format_json_pretty(raw: &str, indent: usize) -> String {
    match serde_json::from_str::<Value>(raw) {
        Ok(val) => {
            let mut keys = 0usize;
            let mut depth = 0usize;
            measure_json(&val, 1, &mut keys, &mut depth);

            let formatted = if indent == 0 {
                serde_json::to_string(&val).ok()
            } else {
                let indent_bytes = vec![b' '; indent.min(8)];
                let formatter = serde_json::ser::PrettyFormatter::with_indent(&indent_bytes);
                let mut buf = Vec::new();
                let mut ser = serde_json::Serializer::with_formatter(&mut buf, formatter);
                if serde::Serialize::serialize(&val, &mut ser).is_ok() {
                    String::from_utf8(buf).ok()
                } else {
                    serde_json::to_string_pretty(&val).ok()
                }
            };

            serde_json::to_string(&JsonFormatOutput {
                ok: true,
                formatted,
                keys,
                depth,
                error: None,
            })
            .unwrap_or_else(|_| r#"{"ok":false}"#.to_string())
        }
        Err(err) => serde_json::to_string(&JsonFormatOutput {
            ok: false,
            formatted: None,
            keys: 0,
            depth: 0,
            error: Some(err.to_string()),
        })
        .unwrap_or_else(|_| r#"{"ok":false}"#.to_string()),
    }
}

/// Filters large multi-line text/logs off the renderer main thread.
#[wasm_bindgen]
pub fn filter_lines_json(
    text: &str,
    pattern: &str,
    case_sensitive: bool,
    max_matches: usize,
) -> String {
    let needle = if case_sensitive {
        pattern.to_string()
    } else {
        pattern.to_lowercase()
    };

    let mut total_lines = 0usize;
    let mut matched_count = 0usize;
    let mut matches = Vec::new();
    let cap = if max_matches == 0 { 1000 } else { max_matches };

    for (idx, line) in text.lines().enumerate() {
        total_lines += 1;
        let hit = if needle.is_empty() {
            true
        } else if case_sensitive {
            line.contains(&needle)
        } else {
            line.to_lowercase().contains(&needle)
        };
        if hit {
            matched_count += 1;
            if matches.len() < cap {
                matches.push(LineMatch {
                    line_number: idx + 1,
                    text: line.to_string(),
                });
            }
        }
    }

    serde_json::to_string(&LineFilterOutput {
        total_lines,
        matched_count,
        matches,
    })
    .unwrap_or_else(|_| r#"{"totalLines":0,"matchedCount":0,"matches":[]}"#.to_string())
}
