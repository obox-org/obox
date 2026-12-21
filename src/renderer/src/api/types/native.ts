import type {
  BackgroundTaskSnapshot,
  BackgroundTaskStatus,
  NativeRuntimeStatus,
  OffscreenHeatmapOptions,
  OffscreenImageFilterOptions,
  OffscreenRenderFrame,
  OffscreenWaveformOptions,
} from '../../../../preload/index.d';
import type { SearchCandidateInput } from '../../core/workers/renderCompute.worker';
import type {
  ComputeBackendInfo,
  ComputeBackendKind,
  FuzzySearchMatch,
  JsonFormatResult,
  LineFilterResult,
  LttbDownsampleResult,
} from '../../core/workers/renderComputeClient';

export type {
  BackgroundTaskSnapshot,
  BackgroundTaskStatus,
  ComputeBackendInfo,
  ComputeBackendKind,
  FuzzySearchMatch,
  JsonFormatResult,
  LineFilterResult,
  LttbDownsampleResult,
  NativeRuntimeStatus,
  OffscreenHeatmapOptions,
  OffscreenImageFilterOptions,
  OffscreenRenderFrame,
  OffscreenWaveformOptions,
  SearchCandidateInput,
};

export type BackgroundTaskKind =
  | 'scan_extensions'
  | 'install_oix_file'
  | 'dir_stats'
  | 'sha256_file'
  | 'batch_hash_dir'
  | 'offscreen_waveform_png'
  | (string & {});

export interface BackgroundTaskWaitOptions {
  /** Poll interval in milliseconds (default: 120) */
  pollIntervalMs?: number;
  /** Timeout in milliseconds (default: 60000) */
  timeoutMs?: number;
  /** Optional progress listener */
  onProgress?: (snapshot: BackgroundTaskSnapshot) => void;
}

export interface OboxNativeTasksAPI {
  submit(kind: BackgroundTaskKind, payload?: unknown): Promise<BackgroundTaskSnapshot>;
  get(taskId: string): Promise<BackgroundTaskSnapshot | null>;
  list(): Promise<BackgroundTaskSnapshot[]>;
  cancel(taskId: string): Promise<boolean>;
  clearFinished(): Promise<number>;
  waitFor(taskId: string, options?: BackgroundTaskWaitOptions): Promise<BackgroundTaskSnapshot>;
}

export interface OboxNativeRenderAPI {
  waveform(options: OffscreenWaveformOptions): Promise<OffscreenRenderFrame>;
  heatmap(options: OffscreenHeatmapOptions): Promise<OffscreenRenderFrame>;
  processRgba(
    rgba: Uint8Array,
    width: number,
    height: number,
    options: OffscreenImageFilterOptions,
  ): Promise<OffscreenRenderFrame>;
  encodePng(rgba: Uint8Array, width: number, height: number): Promise<Uint8Array>;
  /** Blit an offscreen RGBA frame directly onto a Canvas 2D context */
  drawFrameToCanvas(canvas: HTMLCanvasElement, frame: OffscreenRenderFrame): boolean;
}

export interface OboxNativeComputeAPI {
  getBackendInfo(): Promise<ComputeBackendInfo>;
  fuzzySearch(
    query: string,
    items: SearchCandidateInput[],
    limit?: number,
  ): Promise<{ matches: FuzzySearchMatch[]; backend: ComputeBackendKind; durationMs: number }>;
  lttbDownsample(xs: number[], ys: number[], threshold: number): Promise<LttbDownsampleResult>;
  formatJson(raw: string, indent?: number): Promise<JsonFormatResult>;
  filterTextLines(
    text: string,
    pattern: string,
    options?: { caseSensitive?: boolean; maxMatches?: number },
  ): Promise<LineFilterResult>;
}

export interface OboxNativeAPI {
  getInfo(): Promise<NativeRuntimeStatus>;
  readonly tasks: OboxNativeTasksAPI;
  readonly render: OboxNativeRenderAPI;
  readonly compute: OboxNativeComputeAPI;
}
