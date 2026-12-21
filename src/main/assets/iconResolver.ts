import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ElectronModule, ElectronNativeImage } from '../types';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export interface ResolvedAppIcons {
  appIconPath: string | null;
  trayIconPath: string | null;
  appIconImage: ElectronNativeImage | null;
  trayIconImage: ElectronNativeImage | null;
}

function findExistingFile(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveAppIcons(electron: ElectronModule): ResolvedAppIcons {
  const electronProcess = process as NodeJS.Process & { resourcesPath?: string };
  const resourcesBaseDirs = [
    ...(electronProcess.resourcesPath
      ? [
          path.join(electronProcess.resourcesPath, 'resources'),
          electronProcess.resourcesPath,
        ]
      : []),
    path.resolve(currentDir, '../../resources'),
    path.resolve(process.cwd(), 'resources'),
  ];

  const appIconPath = findExistingFile(resourcesBaseDirs.map((d) => path.join(d, 'icon.png')));
  const trayIconPath =
    findExistingFile(resourcesBaseDirs.map((d) => path.join(d, 'tray-icon.png'))) ?? appIconPath;

  const appIconImage = appIconPath ? electron.nativeImage.createFromPath(appIconPath) : null;
  const rawTrayImage = trayIconPath ? electron.nativeImage.createFromPath(trayIconPath) : appIconImage;
  const traySize = process.platform === 'darwin' ? 18 : process.platform === 'win32' ? 32 : 24;
  const trayIconImage =
    rawTrayImage && !rawTrayImage.isEmpty()
      ? rawTrayImage.resize({ width: traySize, height: traySize, quality: 'best' })
      : null;

  return {
    appIconPath,
    trayIconPath,
    appIconImage: appIconImage && !appIconImage.isEmpty() ? appIconImage : null,
    trayIconImage,
  };
}
