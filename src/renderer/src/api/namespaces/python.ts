import type { PyWebAggResponse } from '../../../../preload/index.d';
import type {
  MplLoadProgress,
  MplRenderPngOptions,
  MplRenderPngResult,
  MplRenderResult,
  MplSubplotParams,
  MplThemeStyle,
  MplToolbarState,
} from '../../core/webaggMplEngine';
import {
  adjustMplSubplots,
  disposeMplFigure,
  exportMplFigurePngBase64,
  getMplToolbarState,
  invokeMplToolbarAction,
  renderMatplotlibPng,
  renderMatplotlibToCanvas,
  sendMplWebAggCommand,
  subscribeMplProgress,
  toggleMplGrid,
} from '../../core/webaggMplEngine';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type {
  OboxPythonAPI,
  PyAnalyzeOixResult,
  PyCallFileOptions,
  PyCallFileResult,
  PyCompileOixOptions,
  PyCompileOixResult,
  PyCompilePydOptions,
  PyCompilePydResult,
  PyExecOptions,
  PyExecResult,
  PyRunFileOptions,
  PyRuntimeInfo,
} from '../types';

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

    async callFile<T = unknown>(options: PyCallFileOptions): Promise<PyCallFileResult<T>> {
      return (await host.electronBridge.pyCallFile(options)) as PyCallFileResult<T>;
    },

    async runFile(filePath: string, options?: PyRunFileOptions): Promise<PyExecResult> {
      return host.electronBridge.pyRunFile({
        filePath,
        globals: options?.globals,
        args: options?.args,
        sysPaths: options?.sysPaths,
        cwd: options?.cwd,
        timeoutMs: options?.timeoutMs,
      });
    },

    async compileToPyd(options: PyCompilePydOptions): Promise<PyCompilePydResult> {
      return host.electronBridge.pyCompileToPyd(options);
    },

    async analyzeOix(oixPath: string): Promise<PyAnalyzeOixResult> {
      return host.electronBridge.pyAnalyzeOix(oixPath);
    },

    async compileOix(options: PyCompileOixOptions): Promise<PyCompileOixResult> {
      return host.electronBridge.pyCompileOix(options);
    },

    listPackages() {
      return host.electronBridge.pyListPackages();
    },

    installPackage(pkgSpec: string) {
      return host.electronBridge.pyInstallPackage(pkgSpec);
    },

    uninstallPackage(pkgName: string) {
      return host.electronBridge.pyUninstallPackage(pkgName);
    },

    matplotlib: {
      webaggCommand(command: Record<string, unknown>): Promise<PyWebAggResponse> {
        return sendMplWebAggCommand(command);
      },
      renderPng(options: MplRenderPngOptions): Promise<MplRenderPngResult> {
        return renderMatplotlibPng(options);
      },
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
      dispose(): Promise<void> {
        return disposeMplFigure();
      },
      onLoadProgress(listener: (p: MplLoadProgress) => void): () => void {
        return subscribeMplProgress(listener);
      },
    },
  };

  return { python };
}
