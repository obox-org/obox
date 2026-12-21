import type {
  ExtensionScanResponse,
  InstallUserExtensionPayload,
  NativeChildWindowOptions,
  NativeExtActionOutcome,
  NativeHostCall,
  OboxElectronAPI,
  OixInstallResponse,
  PyExecPayload,
  PyExecResponse,
  PyRuntimeInfoResponse,
  RawExtensionScanEntry,
} from '../../../preload/index.d';
import { createWebElectronBridge } from './bridge/webBridgeFallback';

export type {
  ExtensionScanResponse,
  InstallUserExtensionPayload,
  NativeChildWindowOptions,
  NativeExtActionOutcome,
  NativeHostCall,
  OboxElectronAPI,
  OixInstallResponse,
  PyExecPayload,
  PyExecResponse,
  PyRuntimeInfoResponse,
  RawExtensionScanEntry,
};

let cachedWebBridge: OboxElectronAPI | null = null;

export function getElectronBridge(): OboxElectronAPI {
  if (typeof window !== 'undefined' && window.electronAPI) {
    return window.electronAPI;
  }
  if (!cachedWebBridge) {
    cachedWebBridge = createWebElectronBridge();
  }
  return cachedWebBridge;
}
