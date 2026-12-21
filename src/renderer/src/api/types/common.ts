export interface DisposableLike {
  dispose(): void;
}

export type Event<T> = (listener: (e: T) => unknown) => DisposableLike;

export interface CancellationToken {
  readonly isCancellationRequested: boolean;
  readonly onCancellationRequested: Event<void>;
}

export enum StatusBarAlignment {
  Left = 1,
  Right = 2,
}

export enum ColorThemeKind {
  Light = 1,
  Dark = 2,
}

export enum ProgressLocation {
  Window = 10,
  Notification = 15,
}

export enum ExtensionMode {
  Production = 1,
  Development = 2,
  Test = 3,
}

export enum ViewColumn {
  Active = -1,
  Beside = -2,
  One = 1,
  Two = 2,
}

export enum ConfigurationTarget {
  Global = 1,
}

export enum LogLevel {
  Off = 0,
  Trace = 1,
  Debug = 2,
  Info = 3,
  Warning = 4,
  Error = 5,
}

export interface UriLike {
  readonly scheme: string;
  readonly authority: string;
  readonly path: string;
  readonly query: string;
  readonly fragment: string;
  readonly fsPath: string;
  toString(skipEncoding?: boolean): string;
}
