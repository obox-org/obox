/**
 * Dedicated Renderer Compute Web Worker.
 * Automatically loads compiled Rust WebAssembly (`/wasm/obox_wasm.js`) when available,
 * and seamlessly falls back to identical worker-thread TypeScript implementations so
 * heavy search, downsampling, JSON formatting, and log filtering NEVER block the UI thread.
 */

interface WasmBindings {
  default: (input?: { module_or_path: string | URL | BufferSource } | string | URL) => Promise<unknown>;
  wasm_version: () => string;
  fuzzy_search_json: (query: string, itemsJson: string, limit: number) => string;
  lttb_downsample_f64?: (xs: Float64Array, ys: Float64Array, threshold: number) => Float64Array;
  lttb_downsample_json: (xsJson: string, ysJson: string, threshold: number) => string;
  format_json_pretty: (raw: string, indent: number) => string;
  filter_lines_json: (
    text: string,
    pattern: string,
    caseSensitive: boolean,
    maxMatches: number,
  ) => string;
}

export interface SearchCandidateInput {
  id: string;
  label: string;
  detail?: string;
  group?: string;
}

type WorkerRequest =
  | { id: number; op: 'info' }
  | { id: number; op: 'fuzzySearch'; query: string; items: SearchCandidateInput[]; limit: number }
  | { id: number; op: 'lttbDownsample'; xs: number[]; ys: number[]; threshold: number }
  | { id: number; op: 'formatJson'; raw: string; indent: number }
  | {
      id: number;
      op: 'filterLines';
      text: string;
      pattern: string;
      caseSensitive: boolean;
      maxMatches: number;
    };

let wasmMod: WasmBindings | null = null;
let wasmInitAttempted = false;
let wasmVersion = 'fallback-ts';

function resolveWasmAssetUrl(fileName: string): string {
  const isFileProtocol = self.location.protocol === 'file:';
  const rel = isFileProtocol ? `../wasm/${fileName}` : `/wasm/${fileName}`;
  return new URL(rel, self.location.href).href;
}

async function ensureWasmLoaded(): Promise<WasmBindings | null> {
  if (wasmInitAttempted) return wasmMod;
  wasmInitAttempted = true;
  try {
    const wasmJsUrl = resolveWasmAssetUrl('obox_wasm.js');
    // Dynamic runtime import ignored by Vite static bundler so missing wasm builds never fail Vite bundling
    const loaded = (await import(/* @vite-ignore */ wasmJsUrl)) as WasmBindings;
    if (loaded && typeof loaded.default === 'function') {
      const wasmBinUrl = resolveWasmAssetUrl('obox_wasm_bg.wasm');
      await loaded.default({ module_or_path: wasmBinUrl });
      wasmMod = loaded;
      wasmVersion = typeof loaded.wasm_version === 'function' ? loaded.wasm_version() : '0.1.0';
    }
  } catch {
    wasmMod = null;
  }
  return wasmMod;
}

function scoreFieldTs(query: string, text: string, weight: number): number {
  if (!query) return 1;
  const hay = text.toLowerCase();
  if (!hay) return 0;
  if (hay === query) return 1000 * weight;
  if (hay.startsWith(query)) return 750 * weight - Math.min(hay.length, 120);
  const subIdx = hay.indexOf(query);
  if (subIdx >= 0) return 500 * weight - Math.min(subIdx * 3, 200);

  let qi = 0;
  let score = 0;
  let consecutive = 0;
  for (let i = 0; i < hay.length && qi < query.length; i++) {
    if (hay[i] === query[qi]) {
      score += 14;
      if (i === 0) {
        score += 24;
      } else {
        const prev = hay[i - 1];
        if (prev === ' ' || prev === '-' || prev === '_' || prev === '.' || prev === '/' || prev === ':') {
          score += 18;
        }
      }
      consecutive += 1;
      score += consecutive * 6;
      qi += 1;
    } else {
      consecutive = 0;
    }
  }
  return qi === query.length ? score * weight - Math.min(hay.length, 80) : 0;
}

function fuzzySearchTs(query: string, items: SearchCandidateInput[], limit: number) {
  const q = query.trim().toLowerCase();
  if (!q) {
    const sliced = limit > 0 ? items.slice(0, limit) : items;
    return sliced.map((c) => ({ id: c.id, score: 1 }));
  }
  const scored: Array<{ id: string; score: number }> = [];
  for (const item of items) {
    const best = Math.max(
      scoreFieldTs(q, item.label || '', 3),
      scoreFieldTs(q, item.detail || '', 2),
      scoreFieldTs(q, item.group || '', 1),
    );
    if (best > 0) scored.push({ id: item.id, score: best });
  }
  scored.sort((a, b) => b.score - a.score);
  return limit > 0 ? scored.slice(0, limit) : scored;
}

function lttbDownsampleTs(xs: number[], ys: number[], threshold: number) {
  const n = Math.min(xs.length, ys.length);
  if (threshold < 3 || n <= threshold) {
    return { xs: xs.slice(0, n), ys: ys.slice(0, n) };
  }
  const outX: number[] = [xs[0]];
  const outY: number[] = [ys[0]];
  const bucketSize = (n - 2) / (threshold - 2);
  let a = 0;

  for (let i = 0; i < threshold - 2; i++) {
    const nextStart = Math.floor((i + 1) * bucketSize) + 1;
    const nextEnd = Math.min(Math.floor((i + 2) * bucketSize) + 1, n);
    let avgX = 0;
    let avgY = 0;
    const nextLen = Math.max(1, nextEnd - nextStart);
    for (let j = nextStart; j < nextEnd; j++) {
      avgX += xs[j];
      avgY += ys[j];
    }
    avgX /= nextLen;
    avgY /= nextLen;

    const rangeOffs = Math.floor(i * bucketSize) + 1;
    const rangeTo = Math.min(Math.floor((i + 1) * bucketSize) + 1, n - 1);
    const pointAX = xs[a];
    const pointAY = ys[a];

    let maxArea = -1;
    let bestIdx = rangeOffs;
    for (let j = rangeOffs; j < rangeTo; j++) {
      const area =
        Math.abs((pointAX - avgX) * (ys[j] - pointAY) - (pointAX - xs[j]) * (avgY - pointAY)) * 0.5;
      if (area > maxArea) {
        maxArea = area;
        bestIdx = j;
      }
    }
    outX.push(xs[bestIdx]);
    outY.push(ys[bestIdx]);
    a = bestIdx;
  }

  outX.push(xs[n - 1]);
  outY.push(ys[n - 1]);
  return { xs: outX, ys: outY };
}

function lttbDownsampleWasm(wasm: WasmBindings, xs: number[], ys: number[], threshold: number) {
  if (typeof wasm.lttb_downsample_f64 === 'function') {
    const packed = wasm.lttb_downsample_f64(Float64Array.from(xs), Float64Array.from(ys), threshold);
    const half = Math.floor(packed.length / 2);
    return {
      xs: Array.from(packed.subarray(0, half)),
      ys: Array.from(packed.subarray(half)),
    };
  }
  return JSON.parse(wasm.lttb_downsample_json(JSON.stringify(xs), JSON.stringify(ys), threshold));
}

function measureJsonTs(val: unknown, depth: number): { keys: number; depth: number } {
  if (!val || typeof val !== 'object') return { keys: 0, depth };
  const children = Array.isArray(val) ? val : Object.values(val as Record<string, unknown>);
  let keys = Array.isArray(val) ? 0 : children.length;
  let maxDepth = depth;
  for (const child of children) {
    const sub = measureJsonTs(child, depth + 1);
    keys += sub.keys;
    if (sub.depth > maxDepth) maxDepth = sub.depth;
  }
  return { keys, depth: maxDepth };
}

function formatJsonTs(raw: string, indent: number) {
  try {
    const parsed = JSON.parse(raw) as unknown;
    const stats = measureJsonTs(parsed, 1);
    return {
      ok: true,
      formatted: JSON.stringify(parsed, null, Math.max(0, Math.min(8, indent))),
      keys: stats.keys,
      depth: stats.depth,
    };
  } catch (err) {
    return {
      ok: false,
      keys: 0,
      depth: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function filterLinesTs(
  text: string,
  pattern: string,
  caseSensitive: boolean,
  maxMatches: number,
) {
  const lines = text.split(/\r?\n/);
  const needle = caseSensitive ? pattern : pattern.toLowerCase();
  const cap = maxMatches > 0 ? maxMatches : 1000;
  let matchedCount = 0;
  const matches: Array<{ lineNumber: number; text: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const hit = !needle || (caseSensitive ? line.includes(needle) : line.toLowerCase().includes(needle));
    if (hit) {
      matchedCount++;
      if (matches.length < cap) {
        matches.push({ lineNumber: i + 1, text: line });
      }
    }
  }
  return { totalLines: lines.length, matchedCount, matches };
}

function dispatchWorkerOp(req: WorkerRequest, wasm: WasmBindings | null): unknown {
  switch (req.op) {
    case 'info':
      return {
        backend: wasm ? 'rust-wasm' : 'worker-ts',
        version: wasm ? wasmVersion : 'ts-fallback',
      };
    case 'fuzzySearch':
      return wasm
        ? JSON.parse(wasm.fuzzy_search_json(req.query, JSON.stringify(req.items), req.limit))
        : fuzzySearchTs(req.query, req.items, req.limit);
    case 'lttbDownsample':
      return wasm
        ? lttbDownsampleWasm(wasm, req.xs, req.ys, req.threshold)
        : lttbDownsampleTs(req.xs, req.ys, req.threshold);
    case 'formatJson':
      return wasm
        ? JSON.parse(wasm.format_json_pretty(req.raw, req.indent))
        : formatJsonTs(req.raw, req.indent);
    case 'filterLines':
      return wasm
        ? JSON.parse(wasm.filter_lines_json(req.text, req.pattern, req.caseSensitive, req.maxMatches))
        : filterLinesTs(req.text, req.pattern, req.caseSensitive, req.maxMatches);
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  const started = performance.now();
  try {
    const wasm = await ensureWasmLoaded();
    const data = dispatchWorkerOp(req, wasm);
    self.postMessage({
      id: req.id,
      ok: true,
      backend: wasm ? 'rust-wasm' : 'worker-ts',
      durationMs: Number((performance.now() - started).toFixed(2)),
      data,
    });
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
