import type {
  NetDownloadOptions,
  NetDownloadProgress,
  NetDownloadResult,
  NetFetchOptions,
  NetFetchResponse,
  ProxyConfig,
} from '../../../../preload/index.d';
import { Disposable } from '../primitives/Disposable';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxNetAPI } from '../types';

export function createNetNamespace(host: OboxHostBridge): { net: OboxNetAPI } {
  const net: OboxNetAPI = {
    fetch(url: string, options?: NetFetchOptions): Promise<NetFetchResponse> {
      return host.electronBridge.netFetch(url, options);
    },
    downloadFile(
      url: string,
      destPath: string,
      options?: NetDownloadOptions,
    ): Promise<NetDownloadResult> {
      return host.electronBridge.netDownloadFile(url, destPath, options);
    },
    onDownloadProgress(listener: (progress: NetDownloadProgress) => void) {
      const unsub = host.electronBridge.onNetDownloadProgress(listener);
      return new Disposable(unsub);
    },
    getProxyConfig(): Promise<ProxyConfig> {
      return host.electronBridge.getProxyConfig();
    },
  };

  return { net };
}
