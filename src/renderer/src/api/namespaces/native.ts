import { getElectronBridge } from '../../core/electronBridge';
import { getRenderComputeClient } from '../../core/workers/renderComputeClient';
import type {
  BackgroundTaskKind,
  BackgroundTaskSnapshot,
  BackgroundTaskWaitOptions,
  OboxNativeAPI,
  OffscreenRenderFrame,
} from '../types/native';

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled']);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function drawFrameToCanvas(canvas: HTMLCanvasElement, frame: OffscreenRenderFrame): boolean {
  if (!canvas || !frame || frame.width <= 0 || frame.height <= 0) {
    return false;
  }
  if (canvas.width !== frame.width) {
    canvas.width = frame.width;
  }
  if (canvas.height !== frame.height) {
    canvas.height = frame.height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const pixels =
    frame.rgba instanceof Uint8ClampedArray
      ? frame.rgba
      : new Uint8ClampedArray(frame.rgba.buffer, frame.rgba.byteOffset, frame.rgba.byteLength);
  const clamped = new Uint8ClampedArray(pixels.length);
  clamped.set(pixels);
  ctx.putImageData(new ImageData(clamped, frame.width, frame.height), 0, 0);
  return true;
}

export function createNativeNamespace(): { native: OboxNativeAPI } {
  const bridge = () => getElectronBridge();
  const computeClient = () => getRenderComputeClient();

  const native: OboxNativeAPI = {
    getInfo() {
      return bridge().getNativeInfo();
    },

    tasks: {
      submit(kind: BackgroundTaskKind, payload?: unknown) {
        return bridge().submitBackgroundTask(kind, payload);
      },
      get(taskId: string) {
        return bridge().getBackgroundTask(taskId);
      },
      list() {
        return bridge().listBackgroundTasks();
      },
      cancel(taskId: string) {
        return bridge().cancelBackgroundTask(taskId);
      },
      clearFinished() {
        return bridge().clearFinishedBackgroundTasks();
      },
      async waitFor(
        taskId: string,
        options?: BackgroundTaskWaitOptions,
      ): Promise<BackgroundTaskSnapshot> {
        const pollMs = Math.max(30, options?.pollIntervalMs ?? 120);
        const timeoutMs = Math.max(500, options?.timeoutMs ?? 60_000);
        const deadline = Date.now() + timeoutMs;

        while (Date.now() <= deadline) {
          const snapshot = await bridge().getBackgroundTask(taskId);
          if (!snapshot) {
            throw new Error(`Background task not found: ${taskId}`);
          }
          options?.onProgress?.(snapshot);
          if (TERMINAL_STATUSES.has(snapshot.status)) {
            return snapshot;
          }
          await sleep(pollMs);
        }

        throw new Error(`Timed out waiting for background task ${taskId} after ${timeoutMs}ms`);
      },
    },

    render: {
      waveform(options) {
        return bridge().renderWaveformOffscreen(options);
      },
      heatmap(options) {
        return bridge().renderHeatmapOffscreen(options);
      },
      processRgba(rgba, width, height, options) {
        return bridge().processRgbaOffscreen(rgba, width, height, options);
      },
      encodePng(rgba, width, height) {
        return bridge().encodeRgbaToPng(rgba, width, height);
      },
      drawFrameToCanvas,
    },

    compute: {
      getBackendInfo() {
        return computeClient().getBackendInfo();
      },
      fuzzySearch(query, items, limit) {
        return computeClient().fuzzySearch(query, items, limit);
      },
      lttbDownsample(xs, ys, threshold) {
        return computeClient().lttbDownsample(xs, ys, threshold);
      },
      formatJson(raw, indent) {
        return computeClient().formatJson(raw, indent);
      },
      filterTextLines(text, pattern, options) {
        return computeClient().filterTextLines(text, pattern, options);
      },
    },
  };

  return { native };
}
