/* tslint:disable */
/* eslint-disable */

/**
 * Filters large multi-line text/logs off the renderer main thread.
 */
export function filter_lines_json(text: string, pattern: string, case_sensitive: boolean, max_matches: number): string;

/**
 * Validates, analyzes, and pretty-prints large JSON payloads off the renderer main thread.
 */
export function format_json_pretty(raw: string, indent: number): string;

/**
 * Fuzzy-matches and ranks candidates for Command Palette, Quick Launcher, or large lists.
 */
export function fuzzy_search_json(query: string, items_json: string, limit: number): string;

/**
 * Zero-JSON LTTB downsampling accepting typed Float64Array slices directly.
 * Returns a flat Float64Array laid out as `[x0, ..., xk-1, y0, ..., yk-1]`.
 */
export function lttb_downsample_f64(xs: Float64Array | number[], ys: Float64Array | number[], threshold: number): Float64Array;

/**
 * JSON wrapper around LTTB downsampling preserved for legacy callers.
 */
export function lttb_downsample_json(xs_json: string, ys_json: string, threshold: number): string;

export function wasm_version(): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly filter_lines_json: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly format_json_pretty: (a: number, b: number, c: number) => [number, number];
    readonly fuzzy_search_json: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly lttb_downsample_f64: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly lttb_downsample_json: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly wasm_version: () => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
