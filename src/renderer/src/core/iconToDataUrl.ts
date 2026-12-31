import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { resolveWorkbenchIconComponent } from './iconRegistry';

const ICON_PNG_CACHE = new Map<string, string>();
const MAX_ICON_CACHE = 64;

function putIconCache(key: string, value: string): string {
  if (ICON_PNG_CACHE.size >= MAX_ICON_CACHE) {
    const oldest = ICON_PNG_CACHE.keys().next().value;
    if (oldest !== undefined) ICON_PNG_CACHE.delete(oldest);
  }
  ICON_PNG_CACHE.set(key, value);
  return value;
}

function getCurrentAccentColor(): string {
  if (typeof document === 'undefined') return '#3b82f6';
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--wb-accent')
    .trim();
  return raw || '#3b82f6';
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawBadgeBackground(ctx: CanvasRenderingContext2D, size: number, accent: string) {
  const pad = 2;
  const box = size - pad * 2;
  drawRoundedRect(ctx, pad, pad, box, box, Math.round(size * 0.24));
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, accent);
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.stroke();
}

function isImageIconSpec(name: string): boolean {
  if (!name || /^https?:\/\//i.test(name) || name.startsWith('//')) return false;
  return (
    name.startsWith('data:image/') ||
    name.startsWith('obox-asset://') ||
    name.startsWith('./') ||
    name.startsWith('../') ||
    name.startsWith('/')
  );
}

/**
 * Renders any obox extension/app icon (Lucide icon name, local PNG/SVG/data URL, or emoji)
 * into a cached 64x64 PNG data URL suitable for Electron BrowserWindow native OS / taskbar icons.
 */
export async function renderIconToPngDataUrl(
  iconName: string | undefined,
  options?: { accentColor?: string; size?: number },
): Promise<string | undefined> {
  if (typeof document === 'undefined' || !iconName || !iconName.trim()) return undefined;
  const trimmed = iconName.trim();
  const accent = options?.accentColor || getCurrentAccentColor();
  const size = options?.size ?? 64;
  const cacheKey = `${trimmed}|${accent}|${size}`;
  const cached = ICON_PNG_CACHE.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    if (isImageIconSpec(trimmed)) {
      const img = await loadImage(trimmed);
      if (img) {
        ctx.clearRect(0, 0, size, size);
        const pad = 4;
        const maxDim = size - pad * 2;
        const scale = Math.min(maxDim / (img.naturalWidth || maxDim), maxDim / (img.naturalHeight || maxDim));
        const dw = Math.round((img.naturalWidth || maxDim) * scale);
        const dh = Math.round((img.naturalHeight || maxDim) * scale);
        ctx.drawImage(img, Math.round((size - dw) / 2), Math.round((size - dh) / 2), dw, dh);
        return putIconCache(cacheKey, canvas.toDataURL('image/png'));
      }
    }

    drawBadgeBackground(ctx, size, accent);

    const IconComp = resolveWorkbenchIconComponent(trimmed);
    if (IconComp) {
      const host = document.createElement('div');
      const root = createRoot(host);
      try {
        flushSync(() => {
          root.render(
            createElement(IconComp, {
              width: Math.round(size * 0.56),
              height: Math.round(size * 0.56),
              color: '#ffffff',
              strokeWidth: 2,
            }),
          );
        });
        const svgEl = host.querySelector('svg');
        if (svgEl) {
          if (!svgEl.getAttribute('xmlns')) {
            svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          }
          const svgStr = new XMLSerializer().serializeToString(svgEl);
          const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`;
          const img = await loadImage(svgUrl);
          if (img) {
            const iconDim = Math.round(size * 0.56);
            const offset = Math.round((size - iconDim) / 2);
            ctx.drawImage(img, offset, offset, iconDim, iconDim);
            return putIconCache(cacheKey, canvas.toDataURL('image/png'));
          }
        }
      } finally {
        root.unmount();
      }
    }

    // Emoji or short glyph fallback
    const glyph = trimmed.length <= 4 ? trimmed : trimmed.slice(0, 2).toUpperCase();
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(size * 0.44)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(glyph, size / 2, size / 2 + 1);
    return putIconCache(cacheKey, canvas.toDataURL('image/png'));
  } catch {
    return undefined;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
