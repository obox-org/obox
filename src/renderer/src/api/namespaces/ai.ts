import type {
  AiChatRequest,
  AiChatResponse,
  AiListModelsResponse,
  AiPublicConfig,
} from '../../../../preload/index.d';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxAiAPI } from '../types';

export function createAiNamespace(host: OboxHostBridge): { ai: OboxAiAPI } {
  const ai: OboxAiAPI = {
    chat(request: AiChatRequest): Promise<AiChatResponse> {
      return host.electronBridge.aiChat(request);
    },
    getConfig(): Promise<AiPublicConfig> {
      return host.electronBridge.getAiConfig();
    },
    listModels(): Promise<AiListModelsResponse> {
      return host.electronBridge.aiListModels();
    },
  };

  return { ai };
}
