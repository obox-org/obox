/**
 * Shared `obox://` custom protocol URL parser & validator.
 *
 * Format:
 *   obox://{extensionId}/{command}[?key=value&...]
 *
 * Examples:
 *   obox://word-memory.chenzhi/study
 *   obox://word-memory.chenzhi/lexicon?q=abandon
 *   obox://word-memory.chenzhi/errors
 */

export interface ParsedOboxProtocolUrl {
  /** Normalized original URL string (trimmed) */
  rawUrl: string;
  /** Target extension identifier, typically `{extensionName}.{author}` */
  extensionId: string;
  /** Extension-registered command name/id */
  command: string;
  /** Safe key-value query parameters (plain null-prototype-free object) */
  params: Record<string, string>;
}

const MAX_PROTOCOL_URL_LENGTH = 2048;
const MAX_QUERY_PARAM_COUNT = 32;
const MAX_QUERY_KEY_LENGTH = 64;
const MAX_QUERY_VALUE_LENGTH = 512;

const EXTENSION_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const COMMAND_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/;

const BLOCKED_PARAM_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Strictly parses and validates an `obox://` deep-link URL.
 * Returns `null` if the URL is malformed, oversized, uses another scheme, or contains unsafe segments.
 */
export function parseOboxProtocolUrl(input: unknown): ParsedOboxProtocolUrl | null {
  if (typeof input !== 'string') return null;

  let trimmed = input.trim();
  // Strip optional surrounding quotes passed by Windows shell registration
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }

  if (!trimmed || trimmed.length > MAX_PROTOCOL_URL_LENGTH) return null;
  if (CONTROL_CHAR_PATTERN.test(trimmed)) return null;
  if (!/^obox:\/\//i.test(trimmed)) return null;

  const withoutScheme = trimmed.slice('obox://'.length);
  // Drop optional fragment (#...)
  const hashIdx = withoutScheme.indexOf('#');
  const beforeHash = hashIdx >= 0 ? withoutScheme.slice(0, hashIdx) : withoutScheme;

  // Separate authority/path from query (?...)
  const queryIdx = beforeHash.indexOf('?');
  const authorityAndPath = queryIdx >= 0 ? beforeHash.slice(0, queryIdx) : beforeHash;
  const queryPart = queryIdx >= 0 ? beforeHash.slice(queryIdx + 1) : '';

  const slashIdx = authorityAndPath.indexOf('/');
  if (slashIdx <= 0) return null;

  const rawExtensionId = authorityAndPath.slice(0, slashIdx).trim();
  const rawPath = authorityAndPath.slice(slashIdx + 1).replace(/^\/+|\/+$/g, '');
  if (!rawExtensionId || !rawPath) return null;

  // Reject userinfo (`user:pass@ext`) or ports in authority segment
  if (rawExtensionId.includes('@') || rawExtensionId.includes(':')) return null;

  let extensionId: string;
  let command: string;
  try {
    extensionId = decodeURIComponent(rawExtensionId).trim();
    command = decodeURIComponent(rawPath).trim();
  } catch {
    return null;
  }

  if (!EXTENSION_ID_PATTERN.test(extensionId) || extensionId.includes('..')) {
    return null;
  }
  if (!COMMAND_ID_PATTERN.test(command) || command.includes('..')) {
    return null;
  }

  const params: Record<string, string> = {};
  if (queryPart) {
    const search = new URLSearchParams(queryPart);
    let count = 0;
    for (const [k, v] of search.entries()) {
      if (count >= MAX_QUERY_PARAM_COUNT) break;
      const key = k.trim();
      if (!key || key.length > MAX_QUERY_KEY_LENGTH || BLOCKED_PARAM_KEYS.has(key)) {
        continue;
      }
      if (CONTROL_CHAR_PATTERN.test(key) || CONTROL_CHAR_PATTERN.test(v)) {
        continue;
      }
      params[key] = v.length > MAX_QUERY_VALUE_LENGTH ? v.slice(0, MAX_QUERY_VALUE_LENGTH) : v;
      count += 1;
    }
  }

  return {
    rawUrl: trimmed,
    extensionId,
    command,
    params,
  };
}

/**
 * Extracts the first valid `obox://` URL from a process `argv` list
 * (Windows/Linux cold start or `second-instance` commandLine).
 */
export function extractOboxProtocolUrlFromArgv(argv: readonly unknown[]): string | null {
  if (!Array.isArray(argv)) return null;
  for (const arg of argv) {
    if (typeof arg !== 'string') continue;
    const parsed = parseOboxProtocolUrl(arg);
    if (parsed) return parsed.rawUrl;
  }
  return null;
}
