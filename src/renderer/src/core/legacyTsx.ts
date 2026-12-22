// Compatibility for source-only OIX packages shipped before the split.
// Only exact sources previously compiled into obox (e1cdc6c) are trusted.
import * as React from 'react';
import { transform } from 'sucrase';
import * as api from '../api';
import {
  AlertCircle, ArrowLeft, ArrowRight, Check, Clock, Code2, Copy, Download, Eraser,
  Grid3x3, Hand, Home, Loader2, Minimize2, Palette, Pause, Play, RefreshCw, RotateCcw,
  SlidersHorizontal, Sparkles, Terminal, Timer, ZoomIn,
} from 'lucide-react';

const icons = {
  AlertCircle, ArrowLeft, ArrowRight, Check, Clock, Code2, Copy, Download, Eraser,
  Grid3x3, Hand, Home, Loader2, Minimize2, Palette, Pause, Play, RefreshCw, RotateCcw,
  SlidersHorizontal, Sparkles, Terminal, Timer, ZoomIn,
};

export async function loadLegacyModule(
  entry: string, files: Record<string, string>, hashes: Record<string, string>,
) {
  const verified = new Map<string, string>();
  for (const [path, expected] of Object.entries(hashes)) {
    const source = files[path]?.replace(/\r\n/g, '\n');
    if (!source) throw new Error('Missing ' + path);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
    const actual = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    if (actual !== expected) throw new Error('Unsupported extension source: ' + path);
    verified.set(path, source);
  }

  function evaluate(path: string): Record<string, unknown> {
    const source = verified.get(path);
    if (!source) throw new Error('Unverified module');
    const { code } = transform(source, {
      transforms: ['typescript', 'jsx', 'imports'], jsxRuntime: 'classic', production: true,
      filePath: path,
    });
    const exports = {};
    const resolve = (specifier: string) => {
      switch (specifier) {
        case 'react': return React;
        case '@obox/api': return api;
        case 'lucide-react': return icons;
        case './chartPresets': return evaluate('src/chartPresets.ts');
        case './MatplotlibToolbar': return evaluate('src/MatplotlibToolbar.tsx');
        default: throw new Error('Unsupported import');
      }
    };
    new Function('React', 'exports', 'require', code)(React, exports, resolve);
    return exports;
  }
  return evaluate(entry);
}
