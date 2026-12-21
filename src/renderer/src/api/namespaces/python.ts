import type {
  MplLoadProgress,
  MplRenderResult,
  MplSubplotParams,
  MplThemeStyle,
  MplToolbarState,
} from '../../core/webaggMplEngine';
import {
  adjustMplSubplots,
  exportMplFigurePngBase64,
  getMplToolbarState,
  invokeMplToolbarAction,
  renderMatplotlibToCanvas,
  subscribeMplProgress,
  toggleMplGrid,
} from '../../core/webaggMplEngine';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxPythonAPI, PyExecOptions, PyExecResult, PyRuntimeInfo } from '../types';

export function detectMatplotlibUsage(code: string): boolean {
  const lower = code.toLowerCase();
  return (
    lower.includes('import matplotlib') ||
    lower.includes('from matplotlib') ||
    lower.includes('matplotlib.pyplot') ||
    lower.includes('plt.') ||
    lower.includes('mpl_toolkits')
  );
}

export function createPythonNamespace(host: OboxHostBridge): { python: OboxPythonAPI } {
  const python: OboxPythonAPI = {
    usesMatplotlib: detectMatplotlibUsage,

    async getRuntimeInfo(): Promise<PyRuntimeInfo> {
      return host.electronBridge.pyGetRuntimeInfo();
    },

    async exec(code: string, options?: PyExecOptions): Promise<PyExecResult> {
      return host.electronBridge.pyExec({
        code,
        globals: options?.globals,
        timeoutMs: options?.timeoutMs,
        forceNative: options?.forceNative,
      });
    },

    matplotlib: {
      renderToCanvas(options: {
        code: string;
        container: HTMLElement;
        theme?: MplThemeStyle | { classic: true };
        onCoordinatesChange?: (coords: string) => void;
        onToolbarStateChange?: (state: MplToolbarState) => void;
      }): Promise<MplRenderResult> {
        return renderMatplotlibToCanvas(options);
      },
      toolbarAction(action: 'home' | 'back' | 'forward' | 'pan' | 'zoom'): Promise<MplToolbarState> {
        return invokeMplToolbarAction(action);
      },
      getToolbarState(): Promise<MplToolbarState> {
        return getMplToolbarState();
      },
      adjustSubplots(params: MplSubplotParams): Promise<MplToolbarState> {
        return adjustMplSubplots(params);
      },
      toggleGrid(enabled: boolean): Promise<void> {
        return toggleMplGrid(enabled);
      },
      exportPngBase64(dpi?: number): Promise<string> {
        return exportMplFigurePngBase64(dpi);
      },
      onLoadProgress(listener: (p: MplLoadProgress) => void): () => void {
        return subscribeMplProgress(listener);
      },
    },
  };

  return { python };
}
