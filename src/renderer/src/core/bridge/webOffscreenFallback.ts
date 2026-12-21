import type {
  OffscreenHeatmapOptions,
  OffscreenRenderFrame,
  OffscreenWaveformOptions,
} from '../../../../preload/index.d';

function findFiniteMinMax(values: number[]): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : { min: 0, max: 1 };
}

export async function renderWaveformWebFallback(
  options: OffscreenWaveformOptions,
): Promise<OffscreenRenderFrame> {
  const started = performance.now();
  const width = Math.max(64, Math.min(4096, Math.round(options.width)));
  const height = Math.max(64, Math.min(2160, Math.round(options.height)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const bg = options.bgRgba ?? [15, 18, 24, 255];
  const line = options.lineRgba ?? [59, 130, 246, 255];

  ctx.fillStyle = `rgba(${bg[0]},${bg[1]},${bg[2]},${bg[3] / 255})`;
  ctx.fillRect(0, 0, width, height);

  if (options.samples.length > 1) {
    const { min, max } = findFiniteMinMax(options.samples);
    const span = max - min || 1;
    const padX = 18;
    const padY = 16;
    const plotW = width - padX * 2;
    const plotH = height - padY * 2;
    ctx.strokeStyle = `rgba(${line[0]},${line[1]},${line[2]},${line[3] / 255})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const step = Math.max(1, Math.floor(options.samples.length / plotW));
    for (let i = 0; i < options.samples.length; i += step) {
      const x = padX + (i / (options.samples.length - 1)) * plotW;
      const y = padY + plotH - ((options.samples[i] - min) / span) * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const imgData = ctx.getImageData(0, 0, width, height);
  return {
    width,
    height,
    rgba: new Uint8Array(imgData.data.buffer),
    durationMs: Number((performance.now() - started).toFixed(2)),
    renderer: 'web-canvas2d-fallback',
  };
}

export async function renderHeatmapWebFallback(
  options: OffscreenHeatmapOptions,
): Promise<OffscreenRenderFrame> {
  const started = performance.now();
  const width = Math.max(16, Math.min(4096, Math.round(options.width)));
  const height = Math.max(16, Math.min(2160, Math.round(options.height)));
  const cols = Math.max(1, options.cols);
  const rows = Math.max(1, options.rows);
  const rgba = new Uint8Array(width * height * 4);
  const range =
    options.minVal !== undefined && options.maxVal !== undefined
      ? { min: options.minVal, max: options.maxVal }
      : findFiniteMinMax(options.values);
  const span = range.max - range.min || 1;

  for (let py = 0; py < height; py++) {
    const r = Math.min(rows - 1, Math.floor((py / height) * rows));
    for (let px = 0; px < width; px++) {
      const c = Math.min(cols - 1, Math.floor((px / width) * cols));
      const t = Math.max(0, Math.min(1, (options.values[r * cols + c] - range.min) / span));
      const idx = (py * width + px) * 4;
      rgba[idx] = Math.round(68 + t * 185);
      rgba[idx + 1] = Math.round(20 + Math.sin(t * Math.PI) * 190);
      rgba[idx + 2] = Math.round(140 * (1 - t) + 37);
      rgba[idx + 3] = 255;
    }
  }

  return {
    width,
    height,
    rgba,
    durationMs: Number((performance.now() - started).toFixed(2)),
    renderer: 'web-js-fallback',
  };
}

export async function encodeRgbaToPngWebFallback(
  rgba: Uint8Array,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const clamped = new Uint8ClampedArray(rgba.length);
  clamped.set(rgba);
  ctx.putImageData(new ImageData(clamped, width, height), 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array();
}
