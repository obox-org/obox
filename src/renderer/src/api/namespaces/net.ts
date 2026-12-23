import type { NetFetchOptions, NetFetchResponse, ProxyConfig } from '../../../../preload/index.d';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxNetAPI } from '../types';

export function createNetNamespace(host: OboxHostBridge): { net: OboxNetAPI } {
  const net: OboxNetAPI = {
    fetch(url: string, options?: NetFetchOptions): Promise<NetFetchResponse> {
      return host.electronBridge.netFetch(url, options);
    },
    getProxyConfig(): Promise<ProxyConfig> {
      return host.electronBridge.getProxyConfig();
    },
  };

  return { net };
}
