import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface SystemFontsListResult {
  ok: boolean;
  platform: string;
  fonts: string[];
  error?: string;
}

let cachedResult: SystemFontsListResult | null = null;
let inflightPromise: Promise<SystemFontsListResult> | null = null;

function cleanAndSortFontNames(rawNames: string[]): string[] {
  const seen = new Map<string, string>();
  for (const raw of rawNames) {
    const trimmed = String(raw ?? '')
      .replace(/[\r\n\t]+/g, ' ')
      .trim();
    if (!trimmed) continue;
    // Skip Windows vertical writing font aliases (`@SimSun`, `@Microsoft YaHei`, etc.)
    // and macOS hidden internal system font names starting with `.`
    if (trimmed.startsWith('@') || trimmed.startsWith('.')) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }),
  );
}

async function listWindowsFontsViaPowerShell(): Promise<string[]> {
  const script = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Drawing',
    '$col = New-Object System.Drawing.Text.InstalledFontCollection',
    '$col.Families | ForEach-Object { $_.Name }',
  ].join('; ');

  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    {
      windowsHide: true,
      timeout: 8000,
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  return cleanAndSortFontNames(stdout.split(/\r?\n/));
}

async function listWindowsFontsViaRegistry(): Promise<string[]> {
  const keys = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
    'HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
  ];
  const collected: string[] = [];
  for (const regKey of keys) {
    try {
      const { stdout } = await execFileAsync('reg.exe', ['query', regKey], {
        windowsHide: true,
        timeout: 5000,
        maxBuffer: 4 * 1024 * 1024,
      });
      for (const line of stdout.split(/\r?\n/)) {
        const match = /^\s+(.+?)\s+REG_SZ\s+/i.exec(line);
        if (!match) continue;
        const rawLabel = match[1]
          .replace(/\s*\((?:TrueType|OpenType|All res|VGA res|8514 res)\)\s*$/i, '')
          .trim();
        for (const part of rawLabel.split('&')) {
          const cleaned = part
            .replace(/\s+(?:Bold|Italic|Light|Semilight|Semibold|Medium|Regular|Black|ExtraLight|ExtraBold|Thin|Condensed|Narrow|Oblique)+$/i, '')
            .trim();
          if (cleaned) collected.push(cleaned);
        }
      }
    } catch {
      // Ignore missing HKCU key or query error
    }
  }
  return cleanAndSortFontNames(collected);
}

async function listMacOsFonts(): Promise<string[]> {
  try {
    const jxa =
      'ObjC.import("AppKit"); $.NSFontManager.sharedFontManager.availableFontFamilies.js.map(function(f){ return ObjC.unwrap(f); }).join("\\n");';
    const { stdout } = await execFileAsync('osascript', ['-l', 'JavaScript', '-e', jxa], {
      timeout: 8000,
      maxBuffer: 8 * 1024 * 1024,
    });
    const fonts = cleanAndSortFontNames(stdout.split(/\r?\n/));
    if (fonts.length > 0) return fonts;
  } catch {
    // Fall back to system_profiler below
  }

  const { stdout } = await execFileAsync('system_profiler', ['SPFontsDataType', '-json'], {
    timeout: 12000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout) as {
    SPFontsDataType?: Array<{ typefaces?: Array<{ family?: string }> }>;
  };
  const names: string[] = [];
  for (const font of parsed.SPFontsDataType ?? []) {
    for (const face of font.typefaces ?? []) {
      if (face.family) names.push(face.family);
    }
  }
  return cleanAndSortFontNames(names);
}

async function listLinuxFonts(): Promise<string[]> {
  const { stdout } = await execFileAsync('fc-list', [':', 'family'], {
    timeout: 8000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const names: string[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    for (const part of line.split(',')) {
      const trimmed = part.trim();
      if (trimmed) names.push(trimmed);
    }
  }
  return cleanAndSortFontNames(names);
}

async function queryInstalledSystemFonts(): Promise<SystemFontsListResult> {
  const platform = process.platform;
  try {
    let fonts: string[] = [];
    if (platform === 'win32') {
      try {
        fonts = await listWindowsFontsViaPowerShell();
      } catch {
        fonts = await listWindowsFontsViaRegistry();
      }
      if (fonts.length === 0) {
        fonts = await listWindowsFontsViaRegistry();
      }
    } else if (platform === 'darwin') {
      fonts = await listMacOsFonts();
    } else {
      fonts = await listLinuxFonts();
    }
    return { ok: true, platform, fonts };
  } catch (err) {
    return {
      ok: false,
      platform,
      fonts: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Lists font families actually installed on the current operating system.
 * Cached in memory for the current Electron session so Settings opens instantaneously.
 */
export async function listInstalledSystemFonts(forceRefresh = false): Promise<SystemFontsListResult> {
  if (!forceRefresh && cachedResult && cachedResult.ok && cachedResult.fonts.length > 0) {
    return cachedResult;
  }
  if (!forceRefresh && inflightPromise) {
    return inflightPromise;
  }
  const promise = queryInstalledSystemFonts().then((result) => {
    if (result.ok && result.fonts.length > 0) {
      cachedResult = result;
    }
    inflightPromise = null;
    return result;
  });
  inflightPromise = promise;
  return promise;
}
