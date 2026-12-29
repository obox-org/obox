import type { WorkbenchSettings } from '../../core/types';
import type { Event, UriLike } from './common';

export interface WorkspaceConfiguration {
  get<T>(section: string): T | undefined;
  get<T>(section: string, defaultValue: T): T;
  has(section: string): boolean;
  inspect<T>(section: string): {
    key: string;
    defaultValue?: T;
    globalValue?: T;
  };
  update(section: string, value: unknown): Promise<void>;
}

export interface ConfigurationChangeEvent {
  affectsConfiguration(section: string): boolean;
}

export interface FileStat {
  isFile: boolean;
  isDirectory: boolean;
  size: number;
  ctime: number;
  mtime: number;
}

export type PathInput = string | UriLike;

export interface WorkspaceFileSystem {
  readFile(filePath: PathInput): Promise<string>;
  writeFile(filePath: PathInput, content: string): Promise<void>;
  stat(filePath: PathInput): Promise<FileStat>;
  readDirectory(
    dirPath: PathInput,
  ): Promise<Array<{ name: string; type: 'file' | 'directory' | 'symlink' }>>;
  createDirectory(dirPath: PathInput): Promise<void>;
  delete(targetPath: PathInput, options?: { recursive?: boolean }): Promise<void>;
  copy(sourcePath: PathInput, destinationPath: PathInput): Promise<void>;
  move(sourcePath: PathInput, destinationPath: PathInput): Promise<void>;
}

export interface OboxWorkspaceAPI {
  getConfiguration(section?: string): WorkspaceConfiguration;
  readonly onDidChangeConfiguration: Event<ConfigurationChangeEvent>;
  readonly fs: WorkspaceFileSystem;
  readonly extensionsPath: string;
  readonly userExtensionsPath: string;
}

export type WorkbenchSettingsSnapshot = WorkbenchSettings;
