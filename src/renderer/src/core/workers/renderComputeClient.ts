import type { SearchCandidateInput } from './renderCompute.worker';

export type ComputeBackendKind = 'rust-wasm' | 'worker-ts';

export interface FuzzySearchMatch {
  id: string;
  score: number;
}

export interface LttbDownsampleResult {
  xs: number[];
  ys: number[];
  backend: ComputeBackendKind;
  durationMs: number;
}

export interface JsonFormatResult {
  ok: boolean;
  formatted?: string;
  keys: number;
  depth: number;
  error?: string;
  backend: ComputeBackendKind;
  durationMs: number;
}

export interface LineFilterResult {
  totalLines: number;
  matchedCount: number;
  matches: Array<{ lineNumber: number; text: string }>;
  backend: ComputeBackendKind;
  durationMs: number;
}

export interface ComputeBackendInfo {
  backend: ComputeBackendKind;
  version: string;
}

interface PendingCall {
  resolve: (value: { data: unknown; backend: ComputeBackendKind; durationMs: number }) => void;
  reject: (reason?: unknown) => void;
}

const WORKER_IDLE_TERMINATE_MS = 30_000;

class RenderComputeWorkerClient {
  private worker: Worker | null = null;
  private reqId = 1;
  private pending = new Map<number, PendingCall>();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleTerminate(): void {
    this.clearIdleTimer();
    if (this.pending.size > 0 || !this.worker) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.pending.size === 0) {
        this.dispose();
      }
    }, WORKER_IDLE_TERMINATE_MS);
  }

  dispose(): void {
    this.clearIdleTimer();
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.terminate();
      this.worker = null;
    }
    if (this.pending.size > 0) {
      const err = new Error('Render compute worker disposed');
      for (const [, entry] of this.pending) {
        entry.reject(err);
      }
      this.pending.clear();
    }
  }

  private getWorker(): Worker {
    this.clearIdleTimer();
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./renderCompute.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data as {
        id: number;
        ok: boolean;
        data?: unknown;
        backend?: ComputeBackendKind;
        durationMs?: number;
        error?: string;
      };
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve({
          data: msg.data,
          backend: msg.backend ?? 'worker-ts',
          durationMs: msg.durationMs ?? 0,
        });
      } else {
        entry.reject(new Error(msg.error ?? 'Render compute worker error'));
      }
      this.scheduleIdleTerminate();
    };
    worker.onerror = (err) => {
      for (const [, entry] of this.pending) {
        entry.reject(err);
      }
      this.pending.clear();
      this.dispose();
    };
    this.worker = worker;
    return worker;
  }

  private call<T>(payload: Record<string, unknown>): Promise<{
    data: T;
    backend: ComputeBackendKind;
    durationMs: number;
  }> {
    const id = this.reqId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as PendingCall['resolve'],
        reject,
      });
      this.getWorker().postMessage({ id, ...payload });
    });
  }

  async getBackendInfo(): Promise<ComputeBackendInfo> {
    const res = await this.call<ComputeBackendInfo>({ op: 'info' });
    return res.data;
  }

  async fuzzySearch(
    query: string,
    items: SearchCandidateInput[],
    limit = 100,
  ): Promise<{ matches: FuzzySearchMatch[]; backend: ComputeBackendKind; durationMs: number }> {
    const res = await this.call<FuzzySearchMatch[]>({
      op: 'fuzzySearch',
      query,
      items,
      limit,
    });
    return { matches: res.data, backend: res.backend, durationMs: res.durationMs };
  }

  async lttbDownsample(
    xs: number[],
    ys: number[],
    threshold: number,
  ): Promise<LttbDownsampleResult> {
    const res = await this.call<{ xs: number[]; ys: number[] }>({
      op: 'lttbDownsample',
      xs,
      ys,
      threshold,
    });
    return {
      xs: res.data.xs,
      ys: res.data.ys,
      backend: res.backend,
      durationMs: res.durationMs,
    };
  }

  async formatJson(raw: string, indent = 2): Promise<JsonFormatResult> {
    const res = await this.call<{
      ok: boolean;
      formatted?: string;
      keys: number;
      depth: number;
      error?: string;
    }>({
      op: 'formatJson',
      raw,
      indent,
    });
    return { ...res.data, backend: res.backend, durationMs: res.durationMs };
  }

  async filterTextLines(
    text: string,
    pattern: string,
    options?: { caseSensitive?: boolean; maxMatches?: number },
  ): Promise<LineFilterResult> {
    const res = await this.call<{
      totalLines: number;
      matchedCount: number;
      matches: Array<{ lineNumber: number; text: string }>;
    }>({
      op: 'filterLines',
      text,
      pattern,
      caseSensitive: Boolean(options?.caseSensitive),
      maxMatches: options?.maxMatches ?? 500,
    });
    return { ...res.data, backend: res.backend, durationMs: res.durationMs };
  }
}

let singletonClient: RenderComputeWorkerClient | null = null;

export function getRenderComputeClient(): RenderComputeWorkerClient {
  if (!singletonClient) {
    singletonClient = new RenderComputeWorkerClient();
  }
  return singletonClient;
}
