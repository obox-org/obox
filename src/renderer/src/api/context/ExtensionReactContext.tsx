import { createContext, useContext, type ReactNode } from 'react';
import type { ExtensionContext } from '../types';

const ExtensionReactContext = createContext<ExtensionContext | null>(null);

export function ExtensionContextProvider({
  value,
  children,
}: {
  value: ExtensionContext | null;
  children: ReactNode;
}) {
  return <ExtensionReactContext.Provider value={value}>{children}</ExtensionReactContext.Provider>;
}

/**
 * React hook allowing micro-app & view extensions to access their VS Code-style
 * `ExtensionContext` (globalState, secrets, subscriptions, l10n, extensionUri, logger, etc.).
 */
export function useExtensionContext(): ExtensionContext {
  const ctx = useContext(ExtensionReactContext);
  if (!ctx) {
    throw new Error(
      'useExtensionContext() must be called inside a mounted obox extension view or micro-app.',
    );
  }
  return ctx;
}
