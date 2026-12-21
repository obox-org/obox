use flate2::write::ZlibEncoder;
use flate2::Compression;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::time::Instant;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OffscreenFrame {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
    pub duration_ms: f64,
    pub renderer: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct WaveformRenderOptions {
    pub width: u32,
    pub height: u32,
    pub samples: Vec<f64>,
    #[serde(default = "default_bg_rgba")]
    pub bg_rgba: [u8; 4],
    #[serde(default = "default_line_rgba")]
    pub line_rgba: [u8; 4],
    #[serde(default = "default_grid_rgba")]
    pub grid_rgba: [u8; 4],
    #[serde(default = "default_true")]
    pub show_grid: bool,
    #[serde(default = "default_true")]
    pub fill_under_curve: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct HeatmapRenderOptions {
    pub width: u32,
    pub height: u32,
    pub cols: u32,
    pub rows: u32,
    pub values: Vec<f64>,
    #[serde(default = "default_colormap")]
    pub colormap: String,
    pub min_val: Option<f64>,
    pub max_val: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ImageFilterOptions {
    pub target_width: Option<u32>,
    pub target_height: Option<u32>,
    #[serde(default)]
    pub grayscale: bool,
    #[serde(default)]
    pub invert: bool,
    #[serde(default)]
    pub brightness: f64, // -1.0 .. 1.0
    #[serde(default = "default_one")]
    pub contrast: f64, // 0.0 .. 3.0
    #[serde(default)]
    pub blur_radius: u32, // 0 .. 8
}

struct PlotRect {
    width: u32,
    height: u32,
    pad_x: i32,
    pad_y: i32,
    plot_w: i32,
    plot_h: i32,
}

fn default_bg_rgba() -> [u8; 4] {
    [15, 18, 24, 255]
}
fn default_line_rgba() -> [u8; 4] {
    [59, 130, 246, 255]
}
fn default_grid_rgba() -> [u8; 4] {
    [42, 49, 62, 255]
}
fn default_colormap() -> String {
    "viridis".to_string()
}
fn default_true() -> bool {
    true
}
fn default_one() -> f64 {
    1.0
}

fn clamp_u8(v: f64) -> u8 {
    if v <= 0.0 {
        0
    } else if v >= 255.0 {
        255
    } else {
        v.round() as u8
    }
}

fn blend_pixel(buf: &mut [u8], width: u32, height: u32, x: i32, y: i32, color: [u8; 4], alpha_mul: f32) {
    if x < 0 || y < 0 || x >= width as i32 || y >= height as i32 {
        return;
    }
    let a = ((color[3] as f32) / 255.0) * alpha_mul.clamp(0.0, 1.0);
    if a <= 0.001 {
        return;
    }
    let idx = ((y as u32 * width + x as u32) * 4) as usize;
    let inv = 1.0 - a;
    buf[idx] = ((color[0] as f32) * a + (buf[idx] as f32) * inv) as u8;
    buf[idx + 1] = ((color[1] as f32) * a + (buf[idx + 1] as f32) * inv) as u8;
    buf[idx + 2] = ((color[2] as f32) * a + (buf[idx + 2] as f32) * inv) as u8;
    buf[idx + 3] = 255;
}

fn draw_line_aa(
    buf: &mut [u8],
    width: u32,
    height: u32,
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
    color: [u8; 4],
) {
    let dx = x1 - x0;
    let dy = y1 - y0;
    let steps = dx.abs().max(dy.abs()).max(1.0) as i32;
    let step_x = dx / steps as f32;
    let step_y = dy / steps as f32;
    let mut x = x0;
    let mut y = y0;
    for _ in 0..=steps {
        let ix = x.floor() as i32;
        let iy = y.floor() as i32;
        let fx = x - ix as f32;
        let fy = y - iy as f32;
        blend_pixel(buf, width, height, ix, iy, color, (1.0 - fx) * (1.0 - fy));
        blend_pixel(buf, width, height, ix + 1, iy, color, fx * (1.0 - fy));
        blend_pixel(buf, width, height, ix, iy + 1, color, (1.0 - fx) * fy);
        blend_pixel(buf, width, height, ix + 1, iy + 1, color, fx * fy);
        x += step_x;
        y += step_y;
    }
}

fn fill_background(buf: &mut [u8], width: u32, bg_rgba: [u8; 4]) {
    buf.par_chunks_exact_mut((width as usize) * 4).for_each(|row| {
        for px in row.chunks_exact_mut(4) {
            px.copy_from_slice(&bg_rgba);
        }
    });
}

fn draw_waveform_grid(buf: &mut [u8], rect: &PlotRect, grid_rgba: [u8; 4]) {
    for i in 0..=4 {
        let gy = rect.pad_y + (rect.plot_h * i) / 4;
        for x in rect.pad_x..=(rect.pad_x + rect.plot_w) {
            blend_pixel(buf, rect.width, rect.height, x, gy, grid_rgba, 0.75);
        }
    }
    for i in 0..=6 {
        let gx = rect.pad_x + (rect.plot_w * i) / 6;
        for y in rect.pad_y..=(rect.pad_y + rect.plot_h) {
            blend_pixel(buf, rect.width, rect.height, gx, y, grid_rgba, 0.6);
        }
    }
}

fn compute_finite_bounds(samples: &[f64]) -> (f64, f64) {
    let mut min_v = f64::INFINITY;
    let mut max_v = f64::NEG_INFINITY;
    for &s in samples {
        if s.is_finite() {
            min_v = min_v.min(s);
            max_v = max_v.max(s);
        }
    }
    if !min_v.is_finite() || !max_v.is_finite() {
        return (-1.0, 1.0);
    }
    if (max_v - min_v).abs() < 1e-12 {
        return (min_v - 1.0, max_v + 1.0);
    }
    (min_v, max_v)
}

fn map_sample_y(value: f64, min_v: f64, span: f64, rect: &PlotRect) -> f32 {
    let norm = ((value - min_v) / span).clamp(0.0, 1.0) as f32;
    (rect.pad_y + rect.plot_h) as f32 - norm * (rect.plot_h as f32)
}

fn draw_high_density_envelope(
    buf: &mut [u8],
    rect: &PlotRect,
    opts: &WaveformRenderOptions,
    min_v: f64,
    span: f64,
) {
    let n = opts.samples.len();
    let fill_color = [opts.line_rgba[0], opts.line_rgba[1], opts.line_rgba[2], 42];
    let baseline_y = rect.pad_y + rect.plot_h;

    for col in 0..rect.plot_w {
        let start = ((col as usize) * n) / (rect.plot_w as usize);
        let end = ((((col + 1) as usize) * n) / (rect.plot_w as usize))
            .max(start + 1)
            .min(n);
        let mut cmin = f64::INFINITY;
        let mut cmax = f64::NEG_INFINITY;
        for &s in &opts.samples[start..end] {
            if s.is_finite() {
                cmin = cmin.min(s);
                cmax = cmax.max(s);
            }
        }
        if !cmin.is_finite() {
            continue;
        }
        let x = rect.pad_x + col;
        let y_top = map_sample_y(cmax, min_v, span, rect).round() as i32;
        let y_bot = map_sample_y(cmin, min_v, span, rect).round() as i32;
        if opts.fill_under_curve {
            for y in y_bot..=baseline_y {
                blend_pixel(buf, rect.width, rect.height, x, y, fill_color, 1.0);
            }
        }
        for y in y_top..=y_bot {
            blend_pixel(buf, rect.width, rect.height, x, y, opts.line_rgba, 1.0);
        }
    }
}

fn draw_connected_segments(
    buf: &mut [u8],
    rect: &PlotRect,
    opts: &WaveformRenderOptions,
    min_v: f64,
    span: f64,
) {
    let n = opts.samples.len();
    let fill_color = [opts.line_rgba[0], opts.line_rgba[1], opts.line_rgba[2], 42];
    let baseline_y = rect.pad_y + rect.plot_h;

    for i in 0..(n - 1) {
        let v0 = opts.samples[i];
        let v1 = opts.samples[i + 1];
        if !v0.is_finite() || !v1.is_finite() {
            continue;
        }
        let x0 = rect.pad_x as f32 + (i as f32 / (n - 1) as f32) * rect.plot_w as f32;
        let x1 = rect.pad_x as f32 + ((i + 1) as f32 / (n - 1) as f32) * rect.plot_w as f32;
        let y0 = map_sample_y(v0, min_v, span, rect);
        let y1 = map_sample_y(v1, min_v, span, rect);
        if opts.fill_under_curve {
            let sx = x0.round() as i32;
            let ex = x1.round() as i32;
            for x in sx..=ex {
                let t = if ex > sx { (x - sx) as f32 / (ex - sx) as f32 } else { 0.0 };
                let fy = (y0 + (y1 - y0) * t).round() as i32;
                for y in fy..=baseline_y {
                    blend_pixel(buf, rect.width, rect.height, x, y, fill_color, 1.0);
                }
            }
        }
        draw_line_aa(buf, rect.width, rect.height, x0, y0, x1, y1, opts.line_rgba);
    }
}

/// Renders a high-density 1D scientific waveform (supports 100k+ samples via min/max envelope per pixel column)
/// directly into an RGBA pixel buffer off the UI thread.
pub fn render_waveform_offscreen(opts: &WaveformRenderOptions) -> Result<OffscreenFrame, String> {
    let started = Instant::now();
    let width = opts.width.clamp(64, 4096);
    let height = opts.height.clamp(64, 2160);
    let mut buf = vec![0u8; (width as usize) * (height as usize) * 4];
    fill_background(&mut buf, width, opts.bg_rgba);

    let rect = PlotRect {
        width,
        height,
        pad_x: 18,
        pad_y: 16,
        plot_w: (width as i32 - 36).max(16),
        plot_h: (height as i32 - 32).max(16),
    };

    if opts.show_grid {
        draw_waveform_grid(&mut buf, &rect, opts.grid_rgba);
    }

    if !opts.samples.is_empty() {
        let (min_v, max_v) = compute_finite_bounds(&opts.samples);
        let span = max_v - min_v;
        if opts.samples.len() > (rect.plot_w as usize) * 2 {
            draw_high_density_envelope(&mut buf, &rect, opts, min_v, span);
        } else if opts.samples.len() >= 2 {
            draw_connected_segments(&mut buf, &rect, opts, min_v, span);
        }
    }

    Ok(OffscreenFrame {
        width,
        height,
        rgba: buf,
        duration_ms: started.elapsed().as_secs_f64() * 1000.0,
        renderer: "rust-obox-render".to_string(),
    })
}

fn sample_colormap(name: &str, t: f64) -> [u8; 4] {
    let stops: &[[u8; 3]] = match name.to_lowercase().as_str() {
        "plasma" => &[
            [13, 8, 135],
            [126, 3, 168],
            [204, 71, 120],
            [248, 149, 64],
            [240, 249, 33],
        ],
        "inferno" => &[
            [0, 0, 4],
            [87, 16, 110],
            [188, 55, 84],
            [249, 142, 9],
            [252, 255, 164],
        ],
        "coolwarm" => &[
            [59, 76, 192],
            [124, 159, 249],
            [221, 221, 221],
            [244, 154, 123],
            [180, 4, 38],
        ],
        "grayscale" => &[[0, 0, 0], [128, 128, 128], [255, 255, 255]],
        _ => &[
            [68, 1, 84],
            [59, 82, 139],
            [33, 145, 140],
            [94, 201, 98],
            [253, 231, 37],
        ],
    };
    let scaled = t.clamp(0.0, 1.0) * (stops.len() - 1) as f64;
    let idx = (scaled.floor() as usize).min(stops.len() - 2);
    let frac = scaled - idx as f64;
    let (a, b) = (stops[idx], stops[idx + 1]);
    [
        clamp_u8(a[0] as f64 + (b[0] as f64 - a[0] as f64) * frac),
        clamp_u8(a[1] as f64 + (b[1] as f64 - a[1] as f64) * frac),
        clamp_u8(a[2] as f64 + (b[2] as f64 - a[2] as f64) * frac),
        255,
    ]
}

fn resolve_heatmap_range(values: &[f64], min_opt: Option<f64>, max_opt: Option<f64>) -> (f64, f64) {
    let (min_v, max_v) = match (min_opt, max_opt) {
        (Some(a), Some(b)) => (a, b),
        _ => {
            let mut lo = f64::INFINITY;
            let mut hi = f64::NEG_INFINITY;
            for &v in values {
                if v.is_finite() {
                    lo = lo.min(v);
                    hi = hi.max(v);
                }
            }
            if !lo.is_finite() || !hi.is_finite() {
                (0.0, 1.0)
            } else {
                (min_opt.unwrap_or(lo), max_opt.unwrap_or(hi))
            }
        }
    };
    let span = if (max_v - min_v).abs() < 1e-12 { 1.0 } else { max_v - min_v };
    (min_v, span)
}

fn sample_bilinear_matrix(values: &[f64], cols: usize, rows: usize, gx: f64, gy: f64) -> f64 {
    let r0 = (gy.floor() as usize).min(rows - 1);
    let r1 = (r0 + 1).min(rows - 1);
    let fy = gy - r0 as f64;
    let c0 = (gx.floor() as usize).min(cols - 1);
    let c1 = (c0 + 1).min(cols - 1);
    let fx = gx - c0 as f64;

    let v00 = values[r0 * cols + c0];
    let v10 = values[r0 * cols + c1];
    let v01 = values[r1 * cols + c0];
    let v11 = values[r1 * cols + c1];
    let top = v00 + (v10 - v00) * fx;
    let bot = v01 + (v11 - v01) * fx;
    top + (bot - top) * fy
}

/// Renders a 2D float matrix (`rows x cols`) into a bilinearly interpolated, colormapped RGBA pixel buffer in parallel.
pub fn render_heatmap_offscreen(opts: &HeatmapRenderOptions) -> Result<OffscreenFrame, String> {
    let started = Instant::now();
    let width = opts.width.clamp(16, 4096);
    let height = opts.height.clamp(16, 2160);
    let cols = opts.cols.max(1) as usize;
    let rows = opts.rows.max(1) as usize;
    if opts.values.len() < cols * rows {
        return Err(format!(
            "Heatmap values length ({}) is smaller than cols*rows ({})",
            opts.values.len(),
            cols * rows
        ));
    }

    let (min_v, span) = resolve_heatmap_range(&opts.values[..(cols * rows)], opts.min_val, opts.max_val);
    let mut rgba = vec![0u8; (width as usize) * (height as usize) * 4];
    let colormap = opts.colormap.as_str();
    let values = &opts.values;

    rgba.par_chunks_exact_mut((width as usize) * 4)
        .enumerate()
        .for_each(|(py, row_buf)| {
            let gy = if height > 1 {
                (py as f64 / (height - 1) as f64) * (rows.saturating_sub(1)) as f64
            } else {
                0.0
            };
            for px in 0..(width as usize) {
                let gx = if width > 1 {
                    (px as f64 / (width - 1) as f64) * (cols.saturating_sub(1)) as f64
                } else {
                    0.0
                };
                let v = sample_bilinear_matrix(values, cols, rows, gx, gy);
                let color = sample_colormap(colormap, (v - min_v) / span);
                row_buf[px * 4..px * 4 + 4].copy_from_slice(&color);
            }
        });

    Ok(OffscreenFrame {
        width,
        height,
        rgba,
        duration_ms: started.elapsed().as_secs_f64() * 1000.0,
        renderer: "rust-obox-render".to_string(),
    })
}

fn resize_rgba_bilinear(src: &[u8], src_w: u32, src_h: u32, dst_w: u32, dst_h: u32) -> Vec<u8> {
    let mut resized = vec![0u8; (dst_w as usize) * (dst_h as usize) * 4];
    resized
        .par_chunks_exact_mut((dst_w as usize) * 4)
        .enumerate()
        .for_each(|(y, row_out)| {
            let sy = if dst_h > 1 {
                (y as f64 / (dst_h - 1) as f64) * (src_h.saturating_sub(1)) as f64
            } else {
                0.0
            };
            let y0 = (sy.floor() as u32).min(src_h - 1);
            let y1 = (y0 + 1).min(src_h - 1);
            let fy = sy - y0 as f64;
            for x in 0..dst_w {
                let sx = if dst_w > 1 {
                    (x as f64 / (dst_w - 1) as f64) * (src_w.saturating_sub(1)) as f64
                } else {
                    0.0
                };
                let x0 = (sx.floor() as u32).min(src_w - 1);
                let x1 = (x0 + 1).min(src_w - 1);
                let fx = sx - x0 as f64;

                let (i00, i10) = (((y0 * src_w + x0) * 4) as usize, ((y0 * src_w + x1) * 4) as usize);
                let (i01, i11) = (((y1 * src_w + x0) * 4) as usize, ((y1 * src_w + x1) * 4) as usize);
                let out_idx = (x * 4) as usize;
                for c in 0..4 {
                    let top = src[i00 + c] as f64 + (src[i10 + c] as f64 - src[i00 + c] as f64) * fx;
                    let bot = src[i01 + c] as f64 + (src[i11 + c] as f64 - src[i01 + c] as f64) * fx;
                    row_out[out_idx + c] = clamp_u8(top + (bot - top) * fy);
                }
            }
        });
    resized
}

fn apply_color_adjustments(work: &mut [u8], opts: &ImageFilterOptions) {
    let brightness_offset = opts.brightness.clamp(-1.0, 1.0) * 255.0;
    let contrast = opts.contrast.clamp(0.0, 3.0);

    work.par_chunks_exact_mut(4).for_each(|px| {
        let mut r = ((px[0] as f64 - 128.0) * contrast + 128.0) + brightness_offset;
        let mut g = ((px[1] as f64 - 128.0) * contrast + 128.0) + brightness_offset;
        let mut b = ((px[2] as f64 - 128.0) * contrast + 128.0) + brightness_offset;

        if opts.grayscale {
            let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            (r, g, b) = (luma, luma, luma);
        }
        if opts.invert {
            (r, g, b) = (255.0 - r, 255.0 - g, 255.0 - b);
        }

        px[0] = clamp_u8(r);
        px[1] = clamp_u8(g);
        px[2] = clamp_u8(b);
    });
}

fn apply_box_blur(work: &mut [u8], width: u32, height: u32, radius: i32) {
    let src_copy = work.to_vec();
    let (w, h) = (width as i32, height as i32);

    work.par_chunks_exact_mut((width as usize) * 4)
        .enumerate()
        .for_each(|(y, row_out)| {
            let yi = y as i32;
            for x in 0..w {
                let mut sum = [0u32; 4];
                let mut count = 0u32;
                for dy in -radius..=radius {
                    let ny = (yi + dy).clamp(0, h - 1);
                    for dx in -radius..=radius {
                        let nx = (x + dx).clamp(0, w - 1);
                        let idx = ((ny * w + nx) * 4) as usize;
                        for c in 0..4 {
                            sum[c] += src_copy[idx + c] as u32;
                        }
                        count += 1;
                    }
                }
                let out_idx = (x * 4) as usize;
                for c in 0..4 {
                    row_out[out_idx + c] = (sum[c] / count) as u8;
                }
            }
        });
}

/// Applies native multi-threaded RGBA offscreen image processing (bilinear resize, brightness/contrast, grayscale, invert, box blur).
pub fn process_rgba_offscreen(
    src_rgba: &[u8],
    src_w: u32,
    src_h: u32,
    opts: &ImageFilterOptions,
) -> Result<OffscreenFrame, String> {
    let started = Instant::now();
    let expected = (src_w as usize) * (src_h as usize) * 4;
    if src_w == 0 || src_h == 0 || src_rgba.len() < expected {
        return Err(format!(
            "Invalid RGBA buffer: expected at least {expected} bytes for {src_w}x{src_h}"
        ));
    }

    let dst_w = opts.target_width.unwrap_or(src_w).clamp(1, 4096);
    let dst_h = opts.target_height.unwrap_or(src_h).clamp(1, 4096);

    let mut work = if dst_w == src_w && dst_h == src_h {
        src_rgba[..expected].to_vec()
    } else {
        resize_rgba_bilinear(src_rgba, src_w, src_h, dst_w, dst_h)
    };

    apply_color_adjustments(&mut work, opts);

    let radius = opts.blur_radius.min(8) as i32;
    if radius > 0 {
        apply_box_blur(&mut work, dst_w, dst_h, radius);
    }

    Ok(OffscreenFrame {
        width: dst_w,
        height: dst_h,
        rgba: work,
        duration_ms: started.elapsed().as_secs_f64() * 1000.0,
        renderer: "rust-obox-render".to_string(),
    })
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xffffffff;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            crc = if (crc & 1) != 0 {
                (crc >> 1) ^ 0xedb88320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn append_png_chunk(out: &mut Vec<u8>, chunk_type: &[u8; 4], payload: &[u8]) {
    out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(payload);
    let mut crc_input = Vec::with_capacity(4 + payload.len());
    crc_input.extend_from_slice(chunk_type);
    crc_input.extend_from_slice(payload);
    out.extend_from_slice(&crc32(&crc_input).to_be_bytes());
}

/// Pure-Rust PNG encoder converting an RGBA framebuffer into PNG bytes off the UI thread.
pub fn encode_rgba_to_png(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    let expected = (width as usize) * (height as usize) * 4;
    if width == 0 || height == 0 || rgba.len() < expected {
        return Err(format!("Invalid RGBA buffer size for {width}x{height} PNG"));
    }

    let stride = (width as usize) * 4;
    let mut raw = Vec::with_capacity((stride + 1) * (height as usize));
    for y in 0..(height as usize) {
        raw.push(0u8);
        raw.extend_from_slice(&rgba[y * stride..(y + 1) * stride]);
    }

    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
    encoder
        .write_all(&raw)
        .map_err(|e| format!("PNG zlib compression failed: {e}"))?;
    let compressed = encoder
        .finish()
        .map_err(|e| format!("PNG zlib finish failed: {e}"))?;

    let mut png = Vec::with_capacity(64 + compressed.len());
    png.extend_from_slice(&[137, 80, 78, 71, 13, 10, 26, 10]);

    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&width.to_be_bytes());
    ihdr[4..8].copy_from_slice(&height.to_be_bytes());
    ihdr[8] = 8;
    ihdr[9] = 6;
    append_png_chunk(&mut png, b"IHDR", &ihdr);
    append_png_chunk(&mut png, b"IDAT", &compressed);
    append_png_chunk(&mut png, b"IEND", &[]);
    Ok(png)
}
