import type { UriLike } from '../types';

function normalizePosixPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+/g, '/');
}

/**
 * VS Code-compatible Uri representation for extension paths, storage URIs, and fs operations.
 */
export class Uri implements UriLike {
  readonly scheme: string;
  readonly authority: string;
  readonly path: string;
  readonly query: string;
  readonly fragment: string;

  private constructor(
    scheme: string,
    authority: string,
    path: string,
    query = '',
    fragment = '',
  ) {
    this.scheme = scheme;
    this.authority = authority;
    this.path = path;
    this.query = query;
    this.fragment = fragment;
  }

  get fsPath(): string {
    return this.path;
  }

  static file(filePath: string): Uri {
    const normalized = normalizePosixPath(filePath);
    return new Uri('file', '', normalized);
  }

  static parse(value: string): Uri {
    try {
      const url = new URL(value);
      return new Uri(
        url.protocol.replace(/:$/, ''),
        url.host,
        url.pathname,
        url.search.replace(/^\?/, ''),
        url.hash.replace(/^#/, ''),
      );
    } catch {
      return Uri.file(value);
    }
  }

  static joinPath(base: UriLike, ...pathSegments: string[]): Uri {
    const basePath = base.path.replace(/\/+$/, '');
    const cleanedSegments = pathSegments
      .map((seg) => normalizePosixPath(seg).replace(/^\/+|\/+$/g, ''))
      .filter(Boolean);
    const joined = [basePath, ...cleanedSegments].join('/');
    return new Uri(base.scheme, base.authority, joined || '/', base.query, base.fragment);
  }

  with(change: {
    scheme?: string;
    authority?: string;
    path?: string;
    query?: string;
    fragment?: string;
  }): Uri {
    return new Uri(
      change.scheme ?? this.scheme,
      change.authority ?? this.authority,
      change.path ?? this.path,
      change.query ?? this.query,
      change.fragment ?? this.fragment,
    );
  }

  toString(): string {
    const auth = this.authority ? `//${this.authority}` : this.scheme === 'file' ? '//' : '';
    const query = this.query ? `?${this.query}` : '';
    const fragment = this.fragment ? `#${this.fragment}` : '';
    return `${this.scheme}:${auth}${this.path}${query}${fragment}`;
  }
}
