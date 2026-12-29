import type { ExtensionActivationModule, ExtensionContext, OboxAPI } from '../api/types';

/**
 * Normalizes simple ES module syntax (`export function activate`, `export async function activate`,
 * `export function deactivate`, `export default { ... }`) to CommonJS assignments so both
 * `module.exports = { activate, deactivate }` and ESM-style `extensions.js` files work seamlessly.
 */
function normalizeLifecycleSource(rawSource: string): string {
  let code = rawSource;
  code = code.replace(
    /^\s*export\s+(async\s+)?function\s+(activate|deactivate)\s*\(/gm,
    (_, asyncKw: string | undefined, fnName: string) =>
      `exports.${fnName} = ${asyncKw ?? ''}function ${fnName}(`,
  );
  code = code.replace(
    /^\s*export\s+(?:const|let|var)\s+(activate|deactivate)\s*=/gm,
    (_, fnName: string) => `exports.${fnName} =`,
  );
  code = code.replace(/^\s*export\s+default\s+/gm, 'module.exports = ');
  return code;
}

/**
 * Loads a VS Code-style `extensions.js` lifecycle module (`activate(context, obox)` / `deactivate()`).
 *
 * Supported module shapes:
 * - `module.exports = { activate, deactivate }`
 * - `exports.activate = ...; exports.deactivate = ...;`
 * - `export function activate(context, obox) {}` / `export function deactivate() {}`
 * - `const obox = require('@obox/api')` or `require('obox')`
 */
export function loadExtensionLifecycleScript(
  extensionId: string,
  scriptPath: string,
  source: string,
  oboxApi: OboxAPI,
  context: ExtensionContext,
): ExtensionActivationModule {
  const moduleObj: { exports: Record<string, unknown> } = { exports: {} };
  const scopedRequire = (specifier: string): unknown => {
    const id = String(specifier || '').trim();
    if (id === '@obox/api' || id === 'obox') {
      return oboxApi;
    }
    throw new Error(
      `Extension "${extensionId}" (${scriptPath}) cannot require "${id}". Only "@obox/api" / "obox" is exposed.`,
    );
  };

  const normalized = normalizeLifecycleSource(source);
  const wrapped = `"use strict";\n${normalized}\n//# sourceURL=obox-extension://${encodeURIComponent(extensionId)}/${scriptPath}`;
  const isSystemExt = extensionId.endsWith('.obox');

  if (isSystemExt) {
    const factory = new Function(
      'exports',
      'require',
      'module',
      'obox',
      'context',
      wrapped,
    ) as (
      exports: Record<string, unknown>,
      require: (id: string) => unknown,
      module: { exports: Record<string, unknown> },
      obox: OboxAPI,
      context: ExtensionContext,
    ) => void;

    factory(moduleObj.exports, scopedRequire, moduleObj, oboxApi, context);
  } else {
    // Hardened fallback for browser preview when Electron Main's node:vm sandbox is unavailable:
    // shadow host DOM, storage, IPC bridge, and raw network globals so untrusted scripts must use obox APIs.
    const safeFactory = new Function(
      'exports',
      'require',
      'module',
      'obox',
      'context',
      'window',
      'document',
      'globalThis',
      'self',
      'parent',
      'top',
      'electronAPI',
      'localStorage',
      'sessionStorage',
      'indexedDB',
      'fetch',
      'XMLHttpRequest',
      'WebSocket',
      'Function',
      'eval',
      wrapped,
    ) as (...args: unknown[]) => void;

    safeFactory(
      moduleObj.exports,
      scopedRequire,
      moduleObj,
      oboxApi,
      context,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    );
  }

  const exported = (moduleObj.exports ?? {}) as Partial<ExtensionActivationModule> & {
    default?: Partial<ExtensionActivationModule>;
  };
  const resolved = exported.default && typeof exported.default === 'object' ? exported.default : exported;

  return {
    activate: typeof resolved.activate === 'function' ? resolved.activate : undefined,
    deactivate: typeof resolved.deactivate === 'function' ? resolved.deactivate : undefined,
  };
}
