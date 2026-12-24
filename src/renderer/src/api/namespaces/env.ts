import type { LocaleCode } from '../../core/types';
import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxHostBridge } from '../runtime/hostBridge';
import type { OboxEnvAPI } from '../types';

const SESSION_ID = `obox-session-${Date.now().toString(36)}`;

function getMachineId(): string {
  const key = 'obox.env.machineId';
  try {
    let existing = localStorage.getItem(key);
    if (!existing) {
      existing = `obox-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
      localStorage.setItem(key, existing);
    }
    return existing;
  } catch {
    return 'obox-ephemeral';
  }
}

export function createEnvNamespace(host: OboxHostBridge) {
  const langEmitter = new EventEmitter<LocaleCode>();

  const env: OboxEnvAPI = {
    appName: 'obox',
    get language() {
      return host.getLocale();
    },
    get platform() {
      return host.electronBridge.platform;
    },
    get isElectron() {
      return host.electronBridge.isElectron;
    },
    machineId: getMachineId(),
    sessionId: SESSION_ID,
    clipboard: {
      readText: () => host.electronBridge.readClipboardText(),
      writeText: (value: string) => host.electronBridge.writeClipboardText(value),
      writeImage: async (dataUrl: string) => ({
        ok: await host.electronBridge.writeClipboardImage(dataUrl),
      }),
    },
    listCaptureSources: (options) =>
      host.electronBridge.listCaptureSources(
        options
          ? {
              includeWindows: options.includeWindows,
              thumbWidth: options.thumbnailWidth,
              thumbHeight: options.thumbnailHeight,
            }
          : undefined,
      ),
    captureScreen: (options) => host.electronBridge.captureScreen(options),
    selectScreenRegion: (options) => host.electronBridge.selectScreenRegion(options),
    setRecordingIndicator: (options) => host.electronBridge.setRecordingIndicator(options),
    saveBase64File: async (filePath: string, base64Data: string) => ({
      ok: await host.electronBridge.fsWriteBase64File(filePath, base64Data),
    }),
    openExternal: (uri: string) => host.electronBridge.openExternal(uri),
    openPath: (targetPath: string) => host.electronBridge.openPath(targetPath),
    showItemInFolder: (targetPath: string) => host.electronBridge.showItemInFolder(targetPath),
    launchMstsc: (options) => host.electronBridge.launchMstsc(options),
    onDidChangeLanguage: langEmitter.event,
  };

  return {
    env,
    fireLanguageChanged: (locale: LocaleCode) => langEmitter.fire(locale),
  };
}
