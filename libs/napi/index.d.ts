export interface NativeAddonInfo {
  version: string;
  os: string;
  arch: string;
  crates: string[];
}

export interface NativeScannedExtensionEntry {
  folderName: string;
  extensionDir: string;
  manifestPath: string;
  manifestRaw: string;
  entryFiles: Record<string, string>;
  i18nFiles: Record<string, string>;
  origin: 'system' | 'user';
  error?: string;
}

export interface NativeOixInstallResult {
  ok: boolean;
  installedDir?: string;
  folderName?: string;
  extensionId?: string;
  extensionName?: string;
  author?: string;
  manifestRaw?: string;
  entryFiles: Record<string, string>;
  i18nFiles: Record<string, string>;
  isUpdate?: boolean;
  requiresRestart?: boolean;
  error?: string;
}

export interface NativeUninstallResult {
  ok: boolean;
  error?: string;
}

export interface NativeFsStatInfo {
  isFile: boolean;
  isDirectory: boolean;
  size: number;
  ctime: number;
  mtime: number;
}

export interface NativeFsDirEntry {
  name: string;
  type: 'file' | 'directory' | 'symlink';
}

export interface NativeDirStats {
  files: number;
  directories: number;
  totalBytes: number;
}

export type NativeBackgroundTaskStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface NativeBackgroundTaskSnapshot {
  id: string;
  kind: string;
  status: NativeBackgroundTaskStatus;
  progress: number;
  message?: string;
  createdAtMs: number;
  startedAtMs?: number;
  finishedAtMs?: number;
  resultJson?: string;
  error?: string;
}

export interface NativeWaveformRenderOptions {
  width: number;
  height: number;
  samples: number[];
  bgRgba?: [number, number, number, number];
  lineRgba?: [number, number, number, number];
  gridRgba?: [number, number, number, number];
  showGrid?: boolean;
  fillUnderCurve?: boolean;
}

export interface NativeHeatmapRenderOptions {
  width: number;
  height: number;
  cols: number;
  rows: number;
  values: number[];
  colormap?: 'viridis' | 'plasma' | 'inferno' | 'coolwarm' | 'grayscale';
  minVal?: number;
  maxVal?: number;
}

export interface NativeImageFilterOptions {
  targetWidth?: number;
  targetHeight?: number;
  grayscale?: boolean;
  invert?: boolean;
  brightness?: number;
  contrast?: number;
  blurRadius?: number;
}

export interface NativeOffscreenFrame {
  width: number;
  height: number;
  rgba: Buffer | Uint8Array;
  durationMs: number;
  renderer: string;
}

export interface NativeHostCall {
  method: string;
  paramsJson: string;
}

export interface NativeExtActionOutcome {
  ok: boolean;
  entryPath?: string;
  registeredCommands: string[];
  hostCalls: NativeHostCall[];
  resultJson?: string;
  error?: string;
}

export interface NativeSqliteRunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface OboxNativeAddon {
  nativeInfo(): NativeAddonInfo;

  // Synchronous APIs
  scanExtensionsDir(
    targetDir: string,
    defaultOrigin?: 'system' | 'user',
  ): NativeScannedExtensionEntry[];
  installOixBuffer(
    userExtensionsDir: string,
    fileName: string,
    buffer: Buffer | Uint8Array,
  ): NativeOixInstallResult;
  installOixFile(userExtensionsDir: string, oixFilePath: string): NativeOixInstallResult;
  uninstallUserExtension(
    userExtensionsDir: string,
    extensionIdOrFolder: string,
  ): NativeUninstallResult;
  sanitizeSegment(segment: string): string;
  statPath(targetPath: string): NativeFsStatInfo;
  readDirEntries(targetPath: string): NativeFsDirEntry[];
  dirStats(targetPath: string): NativeDirStats;
  sha256File(targetPath: string): string;
  sha256Buffer(data: Buffer | Uint8Array): string;
  writeFileAtomic(targetPath: string, content: string): boolean;

  // Non-blocking AsyncTask APIs (libuv / Rayon threadpool)
  scanExtensionsDirAsync(
    targetDir: string,
    defaultOrigin?: 'system' | 'user',
  ): Promise<NativeScannedExtensionEntry[]>;
  installOixBufferAsync(
    userExtensionsDir: string,
    fileName: string,
    buffer: Buffer | Uint8Array,
  ): Promise<NativeOixInstallResult>;
  installOixFileAsync(
    userExtensionsDir: string,
    oixFilePath: string,
  ): Promise<NativeOixInstallResult>;
  dirStatsAsync(targetPath: string): Promise<NativeDirStats>;
  sha256FileAsync(targetPath: string): Promise<string>;
  canonicalizePathWithTail?(targetPath: string): string;
  readFileUtf8Async?(targetPath: string, maxBytes?: number): Promise<string>;
  readFileBytesAsync?(targetPath: string, maxBytes?: number): Promise<Buffer>;
  writeFileAtomicAsync?(targetPath: string, content: string): Promise<boolean>;
  writeBytesAtomicAsync?(targetPath: string, data: Buffer | Uint8Array): Promise<boolean>;
  statPathAsync?(targetPath: string): Promise<NativeFsStatInfo>;
  readDirEntriesAsync?(targetPath: string): Promise<NativeFsDirEntry[]>;
  createDirAllAsync?(targetPath: string): Promise<boolean>;
  removePathAsync?(targetPath: string, recursive: boolean): Promise<boolean>;
  copyPathAsync?(srcPath: string, dstPath: string): Promise<number>;
  movePathAsync?(srcPath: string, dstPath: string): Promise<boolean>;

  // Managed Rust Background Task Queue (`obox-tasks`)
  submitBackgroundTask(kind: string, payloadJson?: string): NativeBackgroundTaskSnapshot;
  getBackgroundTask(taskId: string): NativeBackgroundTaskSnapshot | null;
  listBackgroundTasks(): NativeBackgroundTaskSnapshot[];
  cancelBackgroundTask(taskId: string): boolean;
  clearFinishedBackgroundTasks(): number;

  // Native Offscreen Rendering AsyncTasks (`obox-render`)
  renderWaveformOffscreenAsync(
    options: NativeWaveformRenderOptions,
  ): Promise<NativeOffscreenFrame>;
  renderHeatmapOffscreenAsync(
    options: NativeHeatmapRenderOptions,
  ): Promise<NativeOffscreenFrame>;
  processRgbaOffscreenAsync(
    rgba: Buffer | Uint8Array,
    width: number,
    height: number,
    options: NativeImageFilterOptions,
  ): Promise<NativeOffscreenFrame>;
  encodeRgbaToPngAsync(
    rgba: Buffer | Uint8Array,
    width: number,
    height: number,
  ): Promise<Buffer>;

  // Native Rust Extension Host (`obox-ext-host`)
  activateRustExtension(
    extensionId: string,
    extensionDir: string,
    entryRel: string | undefined,
    contextJson: string,
  ): NativeExtActionOutcome;
  activateRustExtensionAsync?(
    extensionId: string,
    extensionDir: string,
    entryRel: string | undefined,
    contextJson: string,
  ): Promise<NativeExtActionOutcome>;
  invokeRustExtensionCommand(
    extensionId: string,
    commandId: string,
    argsJson: string,
    contextJson?: string,
  ): NativeExtActionOutcome;
  invokeRustExtensionCommandAsync?(
    extensionId: string,
    commandId: string,
    argsJson: string,
    contextJson?: string,
  ): Promise<NativeExtActionOutcome>;
  deactivateRustExtension(extensionId: string): NativeExtActionOutcome;
  deactivateRustExtensionAsync?(extensionId: string): Promise<NativeExtActionOutcome>;
  listLoadedRustExtensions(): string[];

  // Bundled Local SQLite3 Database (`obox-sqlite`)
  sqliteOpen?(dbPath: string): string;
  sqliteExec?(dbPath: string, sql: string): boolean;
  sqliteRun?(dbPath: string, sql: string, paramsJson?: string): NativeSqliteRunResult;
  sqliteQuery?(dbPath: string, sql: string, paramsJson?: string): string;
  sqliteClose?(dbPath: string): boolean;
  sqliteCloseAll?(): number;

  // Rust Middleware -> Embedded Python 3.14t (`obox_py.pyd` / `obox_py.so` + Matplotlib WebAgg)
  configureRustExtPyBridge?(embedDir: string, pydPath: string): boolean;
  pyExecPydAsync?(
    embedDir: string,
    pydPath: string,
    code: string,
    globalsJson?: string,
  ): Promise<string>;
  pyRuntimeInfoPydAsync?(embedDir: string, pydPath: string): Promise<string>;
  pyWebaggPydAsync?(embedDir: string, pydPath: string, cmdJson: string): Promise<string>;

  // OS Working-Set & SQLite Memory Reclamation (Windows / Linux / macOS)
  trimProcessMemory?(pids?: number[]): number;

  // Rust Fast-Path Replacements (static confinement, dir signature, HTML asset rewriter)
  resolveConfinedStaticFile?(
    baseRoot: string,
    folderName: string,
    relSegments: string[],
  ): {
    status: number;
    realPath?: string;
    contentType: string;
    isHtml: boolean;
    size: number;
  };
  computeExtensionsDirSignature?(dir: string): string;
  rewriteViteHtmlAssets?(html: string): string;
}

