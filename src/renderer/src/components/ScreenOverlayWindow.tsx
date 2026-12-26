import {
  ArrowUpRight,
  Camera,
  Check,
  Circle,
  Copy,
  Download,
  Droplets,
  Eraser,
  EyeOff,
  Grid2x2,
  Highlighter,
  Languages,
  Maximize2,
  Minus,
  Monitor,
  Move,
  Pencil,
  Pin,
  Redo2,
  RotateCcw,
  ScrollText,
  Square,
  Trash2,
  Type,
  Undo2,
  Video,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  RecordingAnnotationOverlayItem,
  RecordingIndicatorUpdateEvent,
  RecordingMaskOverlayItem,
  ScreenOverlayEffectRegion,
} from '../../../preload/index.d';
import { useWorkbench } from '../core/ExtensionHost';

interface OverlayRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type DragHandle = 'create' | 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

type OverlayMode = 'capture' | 'record' | 'scroll' | 'ocr' | 'mask' | 'rec-annotate';

type OverlayAnnotTool =
  | 'rect'
  | 'roundRect'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'pen'
  | 'highlighter'
  | 'blur'
  | 'mosaic'
  | 'cover'
  | 'step'
  | 'text'
  | 'eraser'
  | 'select';

interface OverlayAnnotation {
  id: string;
  type: Exclude<OverlayAnnotTool, 'select'>;
  color: string;
  strokeWidth: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  points?: Array<{ x: number; y: number }>;
  text?: string;
  label?: string;
  stepSize?: number;
  fontSize?: number;
  fontFamily?: string;
  textBgColor?: string;
  textBgOpacity?: number;
  fillColor?: string;
  fillOpacity?: number;
  strength?: number;
}

interface InlineEditorState {
  mode: 'new-text' | 'edit-text' | 'edit-step';
  targetId?: string;
  x: number;
  y: number;
  value: string;
}

const STROKE_SIZES = [2, 4, 7] as const;
const TEXT_FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 60, 72] as const;
const TEXT_FONT_FAMILIES = [
  { labelZh: '系统默认', labelEn: 'System Sans', value: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif' },
  { labelZh: '微软雅黑', labelEn: 'YaHei / PingFang', value: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif' },
  { labelZh: '衬线宋体', labelEn: 'Serif / Song', value: 'Georgia, "Songti SC", "SimSun", serif' },
  { labelZh: '楷体', labelEn: 'KaiTi', value: '"KaiTi", "STKaiti", "Kaiti SC", serif' },
  { labelZh: '等宽代码', labelEn: 'Monospace', value: 'ui-monospace, SFMono-Regular, Consolas, "Courier New", monospace' },
] as const;
const DEFAULT_FONT_FAMILY = TEXT_FONT_FAMILIES[0].value;

function parseOverlayParams() {
  if (typeof window === 'undefined') {
    return {
      sessionId: '',
      displayId: '0',
      idx: 1,
      total: 1,
      dx: 0,
      dy: 0,
      dw: 1920,
      dh: 1080,
      sf: 1,
      mode: 'capture' as OverlayMode,
      maskKind: 'blur' as 'blur' | 'cover' | 'mosaic',
      defaultColor: '#ef4444',
      defaultStrokeWidth: 3,
      defaultAction: 'copy',
      maskOpacity: 0.4,
      blurStrength: 14,
      mosaicBlockSize: 14,
      coverColor: '#0f172a',
      locale: 'zh-CN',
      initialSelection: null as OverlayRect | null,
    };
  }
  const hash = window.location.hash || '';
  const qIdx = hash.indexOf('?');
  const params = new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : '');
  const rawMode = params.get('mode');
  const mode: OverlayMode =
    rawMode === 'record' ||
    rawMode === 'scroll' ||
    rawMode === 'ocr' ||
    rawMode === 'mask' ||
    rawMode === 'rec-annotate'
      ? rawMode
      : 'capture';
  const rawMaskKind = params.get('maskKind');
  const maskKind: 'blur' | 'cover' | 'mosaic' =
    rawMaskKind === 'cover' || rawMaskKind === 'mosaic' ? rawMaskKind : 'blur';

  const parsedOpacity = Number(params.get('maskOpacity'));
  const parsedStroke = Number(params.get('defaultStrokeWidth'));
  const parsedBlur = Number(params.get('blurStrength'));
  const parsedMosaic = Number(params.get('mosaicBlockSize'));

  const initX = Number(params.get('initX'));
  const initY = Number(params.get('initY'));
  const initW = Number(params.get('initW'));
  const initH = Number(params.get('initH'));
  const initialSelection: OverlayRect | null =
    params.has('initW') &&
    Number.isFinite(initX) &&
    Number.isFinite(initY) &&
    Number.isFinite(initW) &&
    Number.isFinite(initH) &&
    initW >= 16 &&
    initH >= 16
      ? { x: Math.max(0, initX), y: Math.max(0, initY), w: initW, h: initH }
      : null;

  return {
    sessionId: params.get('sessionId') || '',
    displayId: params.get('displayId') || '0',
    idx: Math.max(1, Number(params.get('idx') || '1')),
    total: Math.max(1, Number(params.get('total') || '1')),
    dx: Number(params.get('dx') || '0'),
    dy: Number(params.get('dy') || '0'),
    dw: Math.max(1, Number(params.get('dw') || String(window.innerWidth || 1920))),
    dh: Math.max(1, Number(params.get('dh') || String(window.innerHeight || 1080))),
    sf: Math.max(0.5, Number(params.get('sf') || String(window.devicePixelRatio || 1))),
    mode,
    maskKind,
    defaultColor: params.get('defaultColor') || '#ef4444',
    defaultStrokeWidth: Number.isFinite(parsedStroke) && parsedStroke > 0 ? Math.min(12, Math.max(1, parsedStroke)) : 3,
    defaultAction: params.get('defaultAction') || 'copy',
    maskOpacity: Number.isFinite(parsedOpacity) && parsedOpacity > 0 ? Math.min(0.75, Math.max(0.1, parsedOpacity)) : 0.4,
    blurStrength: Number.isFinite(parsedBlur) && parsedBlur > 0 ? Math.min(36, Math.max(4, parsedBlur)) : 14,
    mosaicBlockSize: Number.isFinite(parsedMosaic) && parsedMosaic > 0 ? Math.min(36, Math.max(6, parsedMosaic)) : 14,
    coverColor: params.get('coverColor') || '#0f172a',
    locale: params.get('locale') || 'zh-CN',
    initialSelection,
  };
}

function normalizeRect(x0: number, y0: number, x1: number, y1: number): OverlayRect {
  const x = Math.min(x0, x1);
  const y = Math.min(y0, y1);
  return { x, y, w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
}

function hitTestHandle(px: number, py: number, r: OverlayRect): DragHandle | null {
  const tol = 9;
  const nearL = Math.abs(px - r.x) <= tol;
  const nearR = Math.abs(px - (r.x + r.w)) <= tol;
  const nearT = Math.abs(py - r.y) <= tol;
  const nearB = Math.abs(py - (r.y + r.h)) <= tol;
  const inX = px >= r.x - tol && px <= r.x + r.w + tol;
  const inY = py >= r.y - tol && py <= r.y + r.h + tol;

  if (nearL && nearT) return 'nw';
  if (nearR && nearT) return 'ne';
  if (nearR && nearB) return 'se';
  if (nearL && nearB) return 'sw';
  if (nearT && inX) return 'n';
  if (nearB && inX) return 's';
  if (nearL && inY) return 'w';
  if (nearR && inY) return 'e';
  if (px > r.x && px < r.x + r.w && py > r.y && py < r.y + r.h) return 'move';
  return null;
}

function hitTestResizeHandleOnly(px: number, py: number, r: OverlayRect): DragHandle | null {
  const hit = hitTestHandle(px, py, r);
  return hit && hit !== 'move' ? hit : null;
}

function cursorForHandle(handle: DragHandle | null): string {
  switch (handle) {
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
    case 'move':
      return 'move';
    default:
      return 'crosshair';
  }
}

function advanceStepLabel(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    return String(Number(trimmed) + 1);
  }
  if (/^[A-Y]$/.test(trimmed) || /^[a-y]$/.test(trimmed)) {
    return String.fromCharCode(trimmed.charCodeAt(0) + 1);
  }
  return trimmed || '1';
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  const rx = w < 0 ? x + w : x;
  const ry = h < 0 ? y + h : y;
  const rw = Math.abs(w);
  const rh = Math.abs(h);
  const r = Math.max(0, Math.min(radius, rw / 2, rh / 2));
  ctx.beginPath();
  ctx.moveTo(rx + r, ry);
  ctx.lineTo(rx + rw - r, ry);
  ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + r);
  ctx.lineTo(rx + rw, ry + rh - r);
  ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - r, ry + rh);
  ctx.lineTo(rx + r, ry + rh);
  ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - r);
  ctx.lineTo(rx, ry + r);
  ctx.quadraticCurveTo(rx, ry, rx + r, ry);
  ctx.closePath();
}

function stepBadgeMetrics(ctx: CanvasRenderingContext2D | null, ann: OverlayAnnotation) {
  const label = ann.label || '1';
  const diameter = Math.max(18, Math.min(96, Math.round(ann.stepSize || Math.max(28, ann.strokeWidth * 6 + 14))));
  const radius = diameter / 2;
  const fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  let fontSize = Math.max(9, Math.round(diameter * 0.52));
  const maxInnerW = diameter * 0.74;
  let textW = label.length * fontSize * 0.62;
  if (ctx) {
    ctx.save();
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    textW = ctx.measureText(label).width;
    if (textW > maxInnerW && label.length > 0) {
      const scaled = Math.floor(fontSize * (maxInnerW / Math.max(1, textW)));
      fontSize = Math.max(9, Math.min(fontSize, scaled));
      ctx.font = `700 ${fontSize}px ${fontFamily}`;
      textW = ctx.measureText(label).width;
    }
    ctx.restore();
  }
  const pillW = textW > maxInnerW ? Math.ceil(textW + diameter * 0.44) : diameter;
  return { label, radius, diameter, fontSize, fontFamily, pillW, pillH: diameter };
}

function textAnnotationMetrics(ctx: CanvasRenderingContext2D | null, ann: OverlayAnnotation) {
  const fontSize = ann.fontSize || Math.max(16, ann.strokeWidth * 4 + 10);
  const fontFamily = ann.fontFamily || DEFAULT_FONT_FAMILY;
  const content = ann.text || '';
  const padX = Math.max(6, Math.round(fontSize * 0.3));
  const padY = Math.max(4, Math.round(fontSize * 0.2));
  let tw = Math.max(24, (content.length || 1) * fontSize * 0.65);
  let ascent = fontSize * 0.74;
  let descent = fontSize * 0.18;
  if (ctx) {
    ctx.save();
    ctx.font = `600 ${fontSize}px ${fontFamily}`;
    const tm = ctx.measureText(content || 'Ag');
    tw = Math.max(content ? 10 : 24, ctx.measureText(content).width);
    if (typeof tm.actualBoundingBoxAscent === 'number' && tm.actualBoundingBoxAscent > 0) {
      ascent = tm.actualBoundingBoxAscent;
      descent = Math.max(0, tm.actualBoundingBoxDescent || 0);
    }
    ctx.restore();
  }
  const glyphH = Math.max(fontSize * 0.85, ascent + descent);
  const boxH = Math.max(fontSize * 1.25, glyphH + padY * 2);
  const boxW = tw + padX * 2;
  const boxX = ann.x1 - padX;
  const boxY = ann.y1 - boxH / 2;
  const baselineY = ann.y1 + (ascent - descent) / 2;
  return { fontSize, fontFamily, content, tw, padX, padY, boxX, boxY, boxW, boxH, baselineY };
}

function drawOverlayAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: OverlayAnnotation,
  opts?: { forExport?: boolean },
) {
  const forExport = Boolean(opts?.forExport);

  // `blur` and `mosaic` are applied natively by Rust directly on the captured desktop pixels
  // via `effectRegions`, so we only draw their preview indicator on the live overlay canvas.
  if (forExport && (ann.type === 'blur' || ann.type === 'mosaic')) {
    return;
  }

  ctx.save();
  ctx.strokeStyle = ann.color;
  ctx.fillStyle = ann.color;
  ctx.lineWidth = ann.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (ann.type === 'eraser') {
    const pts = ann.points || [];
    if (pts.length > 0) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.fillStyle = 'rgba(0,0,0,1)';
      ctx.lineWidth = Math.max(4, ann.strokeWidth);
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, Math.max(2, ann.strokeWidth / 2), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  if (ann.type === 'rect') {
    const w = ann.x2 - ann.x1;
    const h = ann.y2 - ann.y1;
    if ((ann.fillOpacity ?? 0) > 0 && ann.fillColor) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, ann.fillOpacity ?? 0));
      ctx.fillStyle = ann.fillColor;
      ctx.fillRect(ann.x1, ann.y1, w, h);
      ctx.restore();
    }
    ctx.strokeRect(ann.x1, ann.y1, w, h);
  } else if (ann.type === 'roundRect') {
    const w = ann.x2 - ann.x1;
    const h = ann.y2 - ann.y1;
    const r = Math.min(20, Math.max(8, Math.min(Math.abs(w), Math.abs(h)) * 0.22));
    drawRoundedRectPath(ctx, ann.x1, ann.y1, w, h, r);
    if ((ann.fillOpacity ?? 0) > 0 && ann.fillColor) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, ann.fillOpacity ?? 0));
      ctx.fillStyle = ann.fillColor;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
  } else if (ann.type === 'ellipse') {
    const cx = (ann.x1 + ann.x2) / 2;
    const cy = (ann.y1 + ann.y2) / 2;
    const rx = Math.abs(ann.x2 - ann.x1) / 2;
    const ry = Math.abs(ann.y2 - ann.y1) / 2;
    if (rx >= 0.5 && ry >= 0.5) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      if ((ann.fillOpacity ?? 0) > 0 && ann.fillColor) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, ann.fillOpacity ?? 0));
        ctx.fillStyle = ann.fillColor;
        ctx.fill();
        ctx.restore();
      }
      ctx.stroke();
    }
  } else if (ann.type === 'line') {
    ctx.beginPath();
    ctx.moveTo(ann.x1, ann.y1);
    ctx.lineTo(ann.x2, ann.y2);
    ctx.stroke();
  } else if (ann.type === 'arrow') {
    const headLen = Math.max(13, ann.strokeWidth * 4.2);
    const angle = Math.atan2(ann.y2 - ann.y1, ann.x2 - ann.x1);
    const shaftEndX = ann.x2 - headLen * 0.65 * Math.cos(angle);
    const shaftEndY = ann.y2 - headLen * 0.65 * Math.sin(angle);
    ctx.beginPath();
    ctx.moveTo(ann.x1, ann.y1);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ann.x2, ann.y2);
    ctx.lineTo(
      ann.x2 - headLen * Math.cos(angle - Math.PI / 6.5),
      ann.y2 - headLen * Math.sin(angle - Math.PI / 6.5),
    );
    ctx.lineTo(
      ann.x2 - headLen * Math.cos(angle + Math.PI / 6.5),
      ann.y2 - headLen * Math.sin(angle + Math.PI / 6.5),
    );
    ctx.closePath();
    ctx.fill();
  } else if (ann.type === 'pen' || ann.type === 'highlighter') {
    const pts = ann.points || [];
    if (pts.length > 1) {
      if (ann.type === 'highlighter') {
        ctx.globalAlpha = 0.36;
        ctx.lineWidth = Math.max(12, ann.strokeWidth * 3.8);
      }
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();
    }
  } else if (ann.type === 'cover') {
    const rx = Math.min(ann.x1, ann.x2);
    const ry = Math.min(ann.y1, ann.y2);
    const rw = Math.abs(ann.x2 - ann.x1);
    const rh = Math.abs(ann.y2 - ann.y1);
    ctx.fillStyle = ann.color;
    ctx.fillRect(rx, ry, rw, rh);
    if (!forExport) {
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(rx + 0.5, ry + 0.5, Math.max(0, rw - 1), Math.max(0, rh - 1));
      ctx.setLineDash([]);
    }
  } else if (ann.type === 'blur' || ann.type === 'mosaic') {
    const rx = Math.min(ann.x1, ann.x2);
    const ry = Math.min(ann.y1, ann.y2);
    const rw = Math.abs(ann.x2 - ann.x1);
    const rh = Math.abs(ann.y2 - ann.y1);
    if (rw >= 2 && rh >= 2) {
      if (ann.type === 'mosaic') {
        const block = Math.max(8, Math.min(20, Math.round(ann.strength || 12)));
        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.clip();
        for (let yy = ry; yy < ry + rh; yy += block) {
          for (let xx = rx; xx < rx + rw; xx += block) {
            const odd = (Math.floor((xx - rx) / block) + Math.floor((yy - ry) / block)) % 2 === 0;
            ctx.fillStyle = odd ? 'rgba(15, 23, 42, 0.52)' : 'rgba(148, 163, 184, 0.42)';
            ctx.fillRect(xx, yy, block, block);
          }
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
      } else {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
      }
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(rx + 0.5, ry + 0.5, Math.max(0, rw - 1), Math.max(0, rh - 1));
      ctx.setLineDash([]);
    }
  } else if (ann.type === 'step') {
    const { label, radius, fontSize, fontFamily, pillW, pillH } = stepBadgeMetrics(ctx, ann);
    const isLightFill = ann.color.toLowerCase() === '#ffffff' || ann.color.toLowerCase() === '#facc15';
    ctx.shadowColor = 'rgba(0,0,0,0.32)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 1.5;
    if (pillW <= pillH + 0.5) {
      ctx.beginPath();
      ctx.arc(ann.x1, ann.y1, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = Math.max(1.5, Math.min(3, radius * 0.12));
      ctx.strokeStyle = isLightFill ? '#0f172a' : '#ffffff';
      ctx.stroke();
    } else {
      drawRoundedRectPath(ctx, ann.x1 - pillW / 2, ann.y1 - radius, pillW, pillH, radius);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = Math.max(1.5, Math.min(3, radius * 0.12));
      ctx.strokeStyle = isLightFill ? '#0f172a' : '#ffffff';
      ctx.stroke();
    }
    ctx.fillStyle = isLightFill ? '#0f172a' : '#ffffff';
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const tm = ctx.measureText(label);
    const ascent = typeof tm.actualBoundingBoxAscent === 'number' && tm.actualBoundingBoxAscent > 0 ? tm.actualBoundingBoxAscent : fontSize * 0.72;
    const descent = typeof tm.actualBoundingBoxDescent === 'number' ? Math.max(0, tm.actualBoundingBoxDescent) : fontSize * 0.16;
    ctx.fillText(label, ann.x1, ann.y1 + (ascent - descent) / 2);
  } else if (ann.type === 'text') {
    const m = textAnnotationMetrics(ctx, ann);
    ctx.font = `600 ${m.fontSize}px ${m.fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    if ((ann.textBgOpacity ?? 0) > 0 && ann.textBgColor && m.content) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, ann.textBgOpacity ?? 0));
      ctx.fillStyle = ann.textBgColor;
      drawRoundedRectPath(ctx, m.boxX, m.boxY, m.boxW, m.boxH, 5);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = ann.color;
    ctx.shadowColor = (ann.textBgOpacity ?? 0) > 0.35 ? 'transparent' : 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = (ann.textBgOpacity ?? 0) > 0.35 ? 0 : 4;
    ctx.fillText(m.content, ann.x1, m.baselineY);
  }

  ctx.restore();
}

function drawAnnotationSelectionBox(ctx: CanvasRenderingContext2D, ann: OverlayAnnotation) {
  if (ann.type === 'eraser') return;
  ctx.save();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  if (ann.type === 'step') {
    const { radius, pillW, pillH } = stepBadgeMetrics(ctx, ann);
    ctx.strokeRect(ann.x1 - pillW / 2 - 4, ann.y1 - radius - 4, pillW + 8, pillH + 8);
  } else if (ann.type === 'text') {
    const m = textAnnotationMetrics(ctx, ann);
    ctx.strokeRect(m.boxX - 2, m.boxY - 2, m.boxW + 4, m.boxH + 4);
  } else if ((ann.type === 'pen' || ann.type === 'highlighter') && ann.points && ann.points.length) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of ann.points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    ctx.strokeRect(minX - 5, minY - 5, maxX - minX + 10, maxY - minY + 10);
  } else {
    const bx = Math.min(ann.x1, ann.x2);
    const by = Math.min(ann.y1, ann.y2);
    const bw = Math.abs(ann.x2 - ann.x1);
    const bh = Math.abs(ann.y2 - ann.y1);
    ctx.strokeRect(bx - 4, by - 4, bw + 8, bh + 8);
  }
  ctx.setLineDash([]);
  ctx.restore();
}

function hitTestOverlayAnnotation(
  ctx: CanvasRenderingContext2D | null,
  ann: OverlayAnnotation,
  px: number,
  py: number,
): boolean {
  if (ann.type === 'eraser') return false;
  if (ann.type === 'step') {
    const { radius, pillW } = stepBadgeMetrics(ctx, ann);
    return Math.abs(px - ann.x1) <= pillW / 2 + 5 && Math.abs(py - ann.y1) <= radius + 5;
  }
  if (ann.type === 'text') {
    const m = textAnnotationMetrics(ctx, ann);
    return px >= m.boxX - 4 && px <= m.boxX + m.boxW + 4 && py >= m.boxY - 4 && py <= m.boxY + m.boxH + 4;
  }
  if (ann.type === 'pen' || ann.type === 'highlighter') {
    return (ann.points || []).some((p) => Math.hypot(px - p.x, py - p.y) <= Math.max(10, ann.strokeWidth + 6));
  }
  const xMin = Math.min(ann.x1, ann.x2) - 8;
  const xMax = Math.max(ann.x1, ann.x2) + 8;
  const yMin = Math.min(ann.y1, ann.y2) - 8;
  const yMax = Math.max(ann.y1, ann.y2) + 8;
  return px >= xMin && px <= xMax && py >= yMin && py <= yMax;
}

function translateOverlayAnnotation(ann: OverlayAnnotation, dx: number, dy: number): OverlayAnnotation {
  if ((ann.type === 'pen' || ann.type === 'highlighter' || ann.type === 'eraser') && ann.points) {
    return {
      ...ann,
      points: ann.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
    };
  }
  return {
    ...ann,
    x1: ann.x1 + dx,
    y1: ann.y1 + dy,
    x2: ann.x2 + dx,
    y2: ann.y2 + dy,
  };
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

/**
 * Full-screen transparent mask overlay rendered on EVERY connected monitor (`#screen-overlay`).
 * Lets the user drag, move, resize, and draw full PixPin-style annotations (shapes, arrows, text,
 * auto-incrementing editable numbered badges, highlighter, blur, mosaic, solid cover) directly
 * over the live desktop without leaving the mask.
 */
export function ScreenOverlayWindow() {
  const { electronBridge } = useWorkbench();
  const cfg = useMemo(() => parseOverlayParams(), []);
  const isZh = cfg.locale === 'zh-CN';
  const canAnnotate = cfg.mode === 'capture' || cfg.mode === 'rec-annotate';

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const annotLayerRef = useRef<HTMLCanvasElement | null>(null);
  const inlineInputRef = useRef<HTMLInputElement | null>(null);

  const [selection, setSelection] = useState<OverlayRect | null>(() => cfg.initialSelection);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string>('crosshair');
  const [dragging, setDragging] = useState(false);

  // Live PixPin annotation state (available directly on the mask in capture & rec-annotate modes)
  const [activeTool, setActiveTool] = useState<OverlayAnnotTool | null>(() =>
    cfg.mode === 'rec-annotate' ? 'arrow' : null,
  );
  const [color, setColor] = useState<string>(cfg.defaultColor);
  const [coverColor, setCoverColor] = useState<string>(cfg.coverColor);
  const [shapeFillColor, setShapeFillColor] = useState<string>('#38bdf8');
  const [shapeFillOpacity, setShapeFillOpacity] = useState<number>(0);
  const [textFontFamily, setTextFontFamily] = useState<string>(DEFAULT_FONT_FAMILY);
  const [textFontSize, setTextFontSize] = useState<number>(20);
  const [textBgColor, setTextBgColor] = useState<string>('#0f172a');
  const [textBgOpacity, setTextBgOpacity] = useState<number>(0);
  const [eraserSize, setEraserSize] = useState<number>(22);
  const [stepSize, setStepSize] = useState<number>(32);
  const [clearConfirmOpen, setClearConfirmOpen] = useState<boolean>(false);
  const [strokeWidth, setStrokeWidth] = useState<number>(cfg.defaultStrokeWidth);
  const [effectStrength, setEffectStrength] = useState<number>(cfg.blurStrength);
  const [stepValue, setStepValue] = useState<string>('1');
  const [annotations, setAnnotations] = useState<OverlayAnnotation[]>([]);
  const [redoStack, setRedoStack] = useState<OverlayAnnotation[][]>([]);
  const [draftAnn, setDraftAnn] = useState<OverlayAnnotation | null>(null);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [inlineEditor, setInlineEditor] = useState<InlineEditorState | null>(null);

  const dragRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    originRect: OverlayRect | null;
  } | null>(null);

  const annotDragRef = useRef<
    | {
        kind: 'draw';
        draft: OverlayAnnotation;
      }
    | {
        kind: 'move';
        targetId: string;
        lastX: number;
        lastY: number;
        moved: boolean;
      }
    | null
  >(null);

  // Enforce 100% transparent document background for frameless overlay window
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const rootEl = document.getElementById('root');
    html.classList.add('screen-overlay-window');
    html.style.background = 'transparent';
    html.style.backgroundColor = 'rgba(0,0,0,0)';
    body.style.background = 'transparent';
    body.style.backgroundColor = 'rgba(0,0,0,0)';
    if (rootEl) {
      rootEl.style.background = 'transparent';
      rootEl.style.backgroundColor = 'rgba(0,0,0,0)';
    }
    return () => {
      html.classList.remove('screen-overlay-window');
      html.style.background = '';
      html.style.backgroundColor = '';
      body.style.background = '';
      body.style.backgroundColor = '';
      if (rootEl) {
        rootEl.style.background = '';
        rootEl.style.backgroundColor = '';
      }
    };
  }, []);

  // Auto-focus inline text/badge input when opened
  useEffect(() => {
    if (inlineEditor) {
      const id = requestAnimationFrame(() => {
        inlineInputRef.current?.focus();
        if (inlineEditor.mode !== 'new-text') {
          inlineInputRef.current?.select();
        }
      });
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [inlineEditor]);

  const commitInlineEditor = useCallback(() => {
    setInlineEditor((current) => {
      if (!current) return null;
      const val = current.value.trim();
      if (current.mode === 'new-text') {
        if (val) {
          const newAnn: OverlayAnnotation = {
            id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            type: 'text',
            color,
            strokeWidth,
            x1: current.x,
            y1: current.y,
            x2: current.x,
            y2: current.y,
            text: val,
            fontSize: textFontSize,
            fontFamily: textFontFamily,
            textBgColor,
            textBgOpacity,
          };
          setAnnotations((prev) => [...prev, newAnn]);
          setRedoStack([]);
          setSelectedAnnId(newAnn.id);
        }
      } else if (current.mode === 'edit-text' && current.targetId) {
        if (val) {
          setAnnotations((prev) =>
            prev.map((a) => (a.id === current.targetId ? { ...a, text: val } : a)),
          );
          setRedoStack([]);
        }
      } else if (current.mode === 'edit-step' && current.targetId) {
        if (val) {
          setAnnotations((prev) =>
            prev.map((a) => (a.id === current.targetId ? { ...a, label: val } : a)),
          );
          setRedoStack([]);
        }
      }
      return null;
    });
  }, [color, strokeWidth, textBgColor, textBgOpacity, textFontFamily, textFontSize]);

  const handleUndo = useCallback(() => {
    setAnnotations((prev) => {
      if (prev.length === 0) return prev;
      setRedoStack((rs) => [...rs, prev]);
      return prev.slice(0, -1);
    });
    setSelectedAnnId(null);
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((rs) => {
      if (rs.length === 0) return rs;
      const next = rs[rs.length - 1];
      setAnnotations(next);
      return rs.slice(0, -1);
    });
  }, []);

  const handleClearAnnotations = useCallback(() => {
    if (annotations.length === 0) return;
    setRedoStack((rs) => [...rs, annotations]);
    setAnnotations([]);
    setSelectedAnnId(null);
    setStepValue('1');
  }, [annotations]);

  const handleCancel = useCallback(() => {
    void electronBridge.cancelScreenRegionSelection(cfg.sessionId);
  }, [cfg.sessionId, electronBridge]);

  const exportOverlayArtifacts = useCallback(
    (localBounds: { x: number; y: number; width: number; height: number }, items: OverlayAnnotation[]) => {
      if (items.length === 0) {
        return { overlayDataUrl: undefined as string | undefined, effectRegions: undefined as ScreenOverlayEffectRegion[] | undefined };
      }

      const effectRegions: ScreenOverlayEffectRegion[] = [];
      let hasRasterAnnotations = false;

      for (const ann of items) {
        if (ann.type === 'blur' || ann.type === 'mosaic') {
          const rx = Math.min(ann.x1, ann.x2) - localBounds.x;
          const ry = Math.min(ann.y1, ann.y2) - localBounds.y;
          const rw = Math.abs(ann.x2 - ann.x1);
          const rh = Math.abs(ann.y2 - ann.y1);
          const nx = Math.max(0, Math.min(1, rx / Math.max(1, localBounds.width)));
          const ny = Math.max(0, Math.min(1, ry / Math.max(1, localBounds.height)));
          const nw = Math.max(0, Math.min(1 - nx, rw / Math.max(1, localBounds.width)));
          const nh = Math.max(0, Math.min(1 - ny, rh / Math.max(1, localBounds.height)));
          if (nw > 0.002 && nh > 0.002) {
            effectRegions.push({
              kind: ann.type,
              x: nx,
              y: ny,
              width: nw,
              height: nh,
              strength: ann.strength || (ann.type === 'blur' ? cfg.blurStrength : cfg.mosaicBlockSize),
            });
          }
        } else if (ann.type !== 'eraser') {
          hasRasterAnnotations = true;
        }
      }

      let overlayDataUrl: string | undefined;
      if (hasRasterAnnotations) {
        const outW = Math.max(2, Math.round(localBounds.width * cfg.sf));
        const outH = Math.max(2, Math.round(localBounds.height * cfg.sf));
        const off = document.createElement('canvas');
        off.width = outW;
        off.height = outH;
        const octx = off.getContext('2d');
        if (octx) {
          octx.save();
          octx.scale(outW / localBounds.width, outH / localBounds.height);
          octx.translate(-localBounds.x, -localBounds.y);
          for (const ann of items) {
            drawOverlayAnnotation(octx, ann, { forExport: true });
          }
          octx.restore();
          overlayDataUrl = off.toDataURL('image/png');
        }
      }

      return {
        overlayDataUrl,
        effectRegions: effectRegions.length > 0 ? effectRegions : undefined,
      };
    },
    [cfg.blurStrength, cfg.mosaicBlockSize, cfg.sf],
  );

  const handleConfirm = useCallback(
    (action: string, options?: { fullScreen?: boolean; allMonitors?: boolean; overrideRect?: OverlayRect }) => {
      // Flush any open inline editor immediately before exporting
      let finalAnnotations = annotations;
      if (inlineEditor) {
        const val = inlineEditor.value.trim();
        if (inlineEditor.mode === 'new-text' && val) {
          finalAnnotations = [
            ...annotations,
            {
              id: `ann-${Date.now()}`,
              type: 'text',
              color,
              strokeWidth,
              x1: inlineEditor.x,
              y1: inlineEditor.y,
              x2: inlineEditor.x,
              y2: inlineEditor.y,
              text: val,
              fontSize: textFontSize,
              fontFamily: textFontFamily,
              textBgColor,
              textBgOpacity,
            },
          ];
        } else if (inlineEditor.mode === 'edit-text' && inlineEditor.targetId && val) {
          finalAnnotations = annotations.map((a) =>
            a.id === inlineEditor.targetId ? { ...a, text: val } : a,
          );
        } else if (inlineEditor.mode === 'edit-step' && inlineEditor.targetId && val) {
          finalAnnotations = annotations.map((a) =>
            a.id === inlineEditor.targetId ? { ...a, label: val } : a,
          );
        }
        setInlineEditor(null);
      }

      const vw = window.innerWidth || cfg.dw;
      const vh = window.innerHeight || cfg.dh;
      const targetSel = options?.overrideRect ?? selection;
      const localBounds = options?.fullScreen
        ? { x: 0, y: 0, width: vw, height: vh }
        : targetSel && targetSel.w >= 4 && targetSel.h >= 4
          ? {
              x: Math.round(targetSel.x),
              y: Math.round(targetSel.y),
              width: Math.round(targetSel.w),
              height: Math.round(targetSel.h),
            }
          : { x: 0, y: 0, width: vw, height: vh };

      const { overlayDataUrl, effectRegions } =
        !options?.allMonitors && finalAnnotations.length > 0
          ? exportOverlayArtifacts(localBounds, finalAnnotations)
          : { overlayDataUrl: undefined, effectRegions: undefined };

      void electronBridge.completeScreenRegionSelection({
        sessionId: cfg.sessionId,
        action,
        displayId: cfg.displayId,
        localBounds,
        allMonitors: Boolean(options?.allMonitors),
        overlayDataUrl,
        effectRegions,
      });
    },
    [
      annotations,
      cfg.dh,
      cfg.displayId,
      cfg.dw,
      cfg.sessionId,
      color,
      electronBridge,
      exportOverlayArtifacts,
      inlineEditor,
      selection,
      strokeWidth,
      textBgColor,
      textBgOpacity,
      textFontFamily,
      textFontSize,
    ],
  );

  // Keyboard shortcuts: Esc, Enter, Ctrl+C, Ctrl+Z, Ctrl+Y, Delete
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target)) {
        if (e.key === 'Escape' && inlineEditor) {
          e.preventDefault();
          setInlineEditor(null);
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (clearConfirmOpen) {
          setClearConfirmOpen(false);
        } else if (inlineEditor) {
          setInlineEditor(null);
        } else if (activeTool) {
          setActiveTool(null);
          setSelectedAnnId(null);
        } else {
          handleCancel();
        }
        return;
      }

      if (clearConfirmOpen) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && canAnnotate) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && canAnnotate) {
        e.preventDefault();
        handleRedo();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnId && canAnnotate) {
        e.preventDefault();
        setAnnotations((prev) => {
          setRedoStack((rs) => [...rs, prev]);
          return prev.filter((a) => a.id !== selectedAnnId);
        });
        setSelectedAnnId(null);
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        const defaultAction =
          cfg.mode === 'rec-annotate'
            ? 'rec-annotate'
            : cfg.mode === 'record'
              ? 'record'
              : cfg.mode === 'scroll'
                ? 'scroll'
                : cfg.mode === 'ocr'
                  ? 'ocr'
                  : cfg.mode === 'mask'
                    ? 'mask'
                    : annotations.length > 0
                      ? 'copy'
                      : cfg.defaultAction || 'copy';
        handleConfirm(defaultAction);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && cfg.mode === 'capture') {
        e.preventDefault();
        handleConfirm('copy');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTool,
    annotations.length,
    cfg.defaultAction,
    cfg.mode,
    clearConfirmOpen,
    handleCancel,
    handleConfirm,
    handleRedo,
    handleUndo,
    inlineEditor,
    selectedAnnId,
  ]);

  // Repaint dimmed mask, clear selection hole, live annotations (with partial-erase raster layer), crosshairs, and resize handles
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const vw = window.innerWidth || cfg.dw;
    const vh = window.innerHeight || cfg.dh;
    const targetW = Math.round(vw * dpr);
    const targetH = Math.round(vh * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, vw, vh);

    // Dim live desktop slightly
    ctx.fillStyle = `rgba(9, 11, 16, ${cfg.mode === 'mask' ? 0.28 : cfg.maskOpacity})`;
    ctx.fillRect(0, 0, vw, vh);

    const accent =
      cfg.mode === 'record'
        ? '#ef4444'
        : cfg.mode === 'mask'
          ? cfg.maskKind === 'cover'
            ? '#f59e0b'
            : cfg.maskKind === 'mosaic'
              ? '#eab308'
              : '#38bdf8'
          : '#38bdf8';

    if (selection && selection.w >= 2 && selection.h >= 2) {
      const rx = Math.round(selection.x);
      const ry = Math.round(selection.y);
      const rw = Math.round(selection.w);
      const rh = Math.round(selection.h);

      // Cut a crisp transparent hole revealing the live desktop underneath
      ctx.clearRect(rx, ry, rw, rh);

      if (cfg.mode === 'mask') {
        ctx.fillStyle =
          cfg.maskKind === 'cover'
            ? 'rgba(15, 23, 42, 0.78)'
            : cfg.maskKind === 'mosaic'
              ? 'rgba(234, 179, 8, 0.25)'
              : 'rgba(56, 189, 248, 0.24)';
        ctx.fillRect(rx, ry, rw, rh);
      }

      // Draw live annotations clipped neatly inside the selected region.
      // Raster annotations + eraser strokes render onto an offscreen layer so partial erasing
      // (`destination-out`) cleanly carves shapes/strokes without punching through the selection UI.
      if (annotations.length > 0 || draftAnn) {
        const allItems = draftAnn ? [...annotations, draftAnn] : annotations;

        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.clip();

        // 1. Effect previews (blur / mosaic)
        for (const ann of allItems) {
          if (ann.type === 'blur' || ann.type === 'mosaic') {
            drawOverlayAnnotation(ctx, ann, { forExport: false });
          }
        }

        // 2. Raster annotations + partial eraser strokes on dedicated offscreen layer
        let layer = annotLayerRef.current;
        if (!layer) {
          layer = document.createElement('canvas');
          annotLayerRef.current = layer;
        }
        if (layer.width !== targetW || layer.height !== targetH) {
          layer.width = targetW;
          layer.height = targetH;
        }
        const lctx = layer.getContext('2d');
        if (lctx) {
          lctx.save();
          lctx.setTransform(1, 0, 0, 1, 0, 0);
          lctx.clearRect(0, 0, targetW, targetH);
          lctx.scale(dpr, dpr);
          for (const ann of allItems) {
            if (ann.type !== 'blur' && ann.type !== 'mosaic') {
              drawOverlayAnnotation(lctx, ann, { forExport: false });
            }
          }
          lctx.restore();
          ctx.drawImage(layer, 0, 0, targetW, targetH, 0, 0, vw, vh);
        }

        // 3. Selection highlight outline
        if (activeTool === 'select' && selectedAnnId) {
          const selItem = annotations.find((a) => a.id === selectedAnnId);
          if (selItem) {
            drawAnnotationSelectionBox(ctx, selItem);
          }
        }

        // 4. Live circular eraser cursor preview
        if (
          activeTool === 'eraser' &&
          cursor &&
          cursor.x >= rx &&
          cursor.x <= rx + rw &&
          cursor.y >= ry &&
          cursor.y <= ry + rh
        ) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cursor.x, cursor.y, Math.max(3, eraserSize / 2), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.16)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.lineWidth = 1.25;
          ctx.stroke();
          ctx.restore();
        }

        ctx.restore();
      } else if (
        activeTool === 'eraser' &&
        cursor &&
        cursor.x >= rx &&
        cursor.x <= rx + rw &&
        cursor.y >= ry &&
        cursor.y <= ry + rh
      ) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cursor.x, cursor.y, Math.max(3, eraserSize / 2), 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.restore();
      }

      // Crisp selection border
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      if (cfg.mode === 'record' || cfg.mode === 'mask') {
        ctx.setLineDash([6, 4]);
      }
      ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
      ctx.setLineDash([]);

      // 8 resize handles
      const handles = [
        [rx, ry],
        [rx + rw / 2, ry],
        [rx + rw, ry],
        [rx + rw, ry + rh / 2],
        [rx + rw, ry + rh],
        [rx + rw / 2, ry + rh],
        [rx, ry + rh],
        [rx, ry + rh / 2],
      ];
      for (const [hx, hy] of handles) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.5;
        ctx.fillRect(Math.round(hx) - 3.5, Math.round(hy) - 3.5, 7, 7);
        ctx.strokeRect(Math.round(hx) - 3.5, Math.round(hy) - 3.5, 7, 7);
      }
    } else if (cursor) {
      // Precision full-screen crosshair guides before drag
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, Math.round(cursor.y) + 0.5);
      ctx.lineTo(vw, Math.round(cursor.y) + 0.5);
      ctx.moveTo(Math.round(cursor.x) + 0.5, 0);
      ctx.lineTo(Math.round(cursor.x) + 0.5, vh);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }, [activeTool, annotations, cfg.dh, cfg.dw, cfg.maskKind, cfg.maskOpacity, cfg.mode, cursor, draftAnn, eraserSize, selectedAnnId, selection]);

  const onMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button === 2) {
      e.preventDefault();
      if (inlineEditor) {
        setInlineEditor(null);
      } else if (activeTool) {
        setActiveTool(null);
        setSelectedAnnId(null);
      } else if (cfg.mode === 'rec-annotate') {
        handleCancel();
      } else if (selection) {
        setSelection(null);
        setAnnotations([]);
        setRedoStack([]);
        setStepValue('1');
      } else {
        handleCancel();
      }
      return;
    }
    if (e.button !== 0) return;

    if (inlineEditor) {
      commitInlineEditor();
    }

    const px = e.clientX;
    const py = e.clientY;

    // If an annotation tool is active in capture or rec-annotate mode and we have a selection:
    if (canAnnotate && activeTool && selection && selection.w >= 8 && selection.h >= 8) {
      // Allow resizing via the 8 handles in capture mode (locked to recording bounds in rec-annotate)
      if (cfg.mode !== 'rec-annotate') {
        const resizeHit = hitTestResizeHandleOnly(px, py, selection);
        if (resizeHit) {
          dragRef.current = {
            handle: resizeHit,
            startX: px,
            startY: py,
            originRect: { ...selection },
          };
          setDragging(true);
          return;
        }
      }

      const insideSelection =
        px >= selection.x &&
        px <= selection.x + selection.w &&
        py >= selection.y &&
        py <= selection.y + selection.h;

      if (insideSelection) {
        const ctx = canvasRef.current?.getContext('2d') ?? null;

        if (activeTool === 'select') {
          let hitAnn: OverlayAnnotation | null = null;
          for (let i = annotations.length - 1; i >= 0; i--) {
            if (hitTestOverlayAnnotation(ctx, annotations[i], px, py)) {
              hitAnn = annotations[i];
              break;
            }
          }
          if (hitAnn) {
            setSelectedAnnId(hitAnn.id);
            annotDragRef.current = {
              kind: 'move',
              targetId: hitAnn.id,
              lastX: px,
              lastY: py,
              moved: false,
            };
          } else {
            setSelectedAnnId(null);
          }
          return;
        }

        if (activeTool === 'step') {
          const label = stepValue.trim() || '1';
          const newAnn: OverlayAnnotation = {
            id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            type: 'step',
            color,
            strokeWidth,
            stepSize,
            x1: px,
            y1: py,
            x2: px,
            y2: py,
            label,
          };
          setAnnotations((prev) => [...prev, newAnn]);
          setRedoStack([]);
          setSelectedAnnId(newAnn.id);
          setStepValue(advanceStepLabel(label));
          return;
        }

        if (activeTool === 'text') {
          setInlineEditor({
            mode: 'new-text',
            x: px,
            y: Math.max(selection.y + 8, Math.min(selection.y + selection.h - 8, py)),
            value: '',
          });
          return;
        }

        // Shape / Arrow / Line / Pen / Highlighter / Eraser / Blur / Mosaic / Cover drag-to-draw
        const isShapeTool = activeTool === 'rect' || activeTool === 'roundRect' || activeTool === 'ellipse';
        const isFreehand = activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'eraser';
        const newDraft: OverlayAnnotation = {
          id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: activeTool,
          color: activeTool === 'cover' ? coverColor : color,
          strokeWidth: activeTool === 'eraser' ? eraserSize : strokeWidth,
          x1: px,
          y1: py,
          x2: px,
          y2: py,
          points: isFreehand ? [{ x: px, y: py }] : undefined,
          fillColor: isShapeTool ? shapeFillColor : undefined,
          fillOpacity: isShapeTool ? shapeFillOpacity : undefined,
          strength:
            activeTool === 'blur'
              ? effectStrength
              : activeTool === 'mosaic'
                ? Math.max(6, Math.round(effectStrength))
                : undefined,
        };
        annotDragRef.current = { kind: 'draw', draft: newDraft };
        setDraftAnn(newDraft);
        return;
      }
      // Clicking outside selection while a tool is active does not destroy existing annotations
      return;
    }

    if (cfg.mode === 'rec-annotate') {
      return;
    }

    const hit = selection ? hitTestHandle(px, py, selection) : null;

    if (hit && selection) {
      dragRef.current = {
        handle: hit,
        startX: px,
        startY: py,
        originRect: { ...selection },
      };
    } else {
      dragRef.current = {
        handle: 'create',
        startX: px,
        startY: py,
        originRect: null,
      };
      setSelection({ x: px, y: py, w: 0, h: 0 });
      setAnnotations([]);
      setRedoStack([]);
      setSelectedAnnId(null);
      setActiveTool(null);
      setStepValue('1');
    }
    setDragging(true);
  };

  const onMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const px = e.clientX;
    const py = e.clientY;
    setCursor({ x: px, y: py });

    // Active annotation drawing / moving
    const ad = annotDragRef.current;
    if (ad) {
      if (ad.kind === 'move') {
        const dx = px - ad.lastX;
        const dy = py - ad.lastY;
        if (dx !== 0 || dy !== 0) {
          ad.lastX = px;
          ad.lastY = py;
          ad.moved = true;
          setAnnotations((prev) =>
            prev.map((a) => (a.id === ad.targetId ? translateOverlayAnnotation(a, dx, dy) : a)),
          );
        }
        return;
      }
      if (ad.kind === 'draw') {
        const cur = ad.draft;
        let nx = px;
        let ny = py;
        // Hold Shift for perfect circle / square / 45° snapped line
        if (e.shiftKey) {
          const dx = px - cur.x1;
          const dy = py - cur.y1;
          if (cur.type === 'rect' || cur.type === 'roundRect' || cur.type === 'ellipse') {
            const side = Math.max(Math.abs(dx), Math.abs(dy));
            nx = cur.x1 + Math.sign(dx || 1) * side;
            ny = cur.y1 + Math.sign(dy || 1) * side;
          } else if (cur.type === 'line' || cur.type === 'arrow') {
            const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
            const dist = Math.hypot(dx, dy);
            nx = cur.x1 + Math.cos(angle) * dist;
            ny = cur.y1 + Math.sin(angle) * dist;
          }
        }
        if (cur.type === 'pen' || cur.type === 'highlighter' || cur.type === 'eraser') {
          const pts = cur.points ? [...cur.points, { x: px, y: py }] : [{ x: px, y: py }];
          const updated = { ...cur, points: pts };
          ad.draft = updated;
          setDraftAnn(updated);
        } else {
          const updated = { ...cur, x2: nx, y2: ny };
          ad.draft = updated;
          setDraftAnn(updated);
        }
        return;
      }
    }

    const d = dragRef.current;
    if (!d) {
      if (selection && activeTool) {
        const resizeHit = hitTestResizeHandleOnly(px, py, selection);
        if (resizeHit) {
          setHoverCursor(cursorForHandle(resizeHit));
        } else if (activeTool === 'select') {
          setHoverCursor('move');
        } else if (activeTool === 'text') {
          setHoverCursor('text');
        } else if (activeTool === 'eraser') {
          setHoverCursor('none');
        } else {
          setHoverCursor('crosshair');
        }
      } else {
        setHoverCursor(selection ? cursorForHandle(hitTestHandle(px, py, selection)) : 'crosshair');
      }
      return;
    }

    const vw = window.innerWidth || cfg.dw;
    const vh = window.innerHeight || cfg.dh;

    if (d.handle === 'create') {
      setSelection(normalizeRect(d.startX, d.startY, px, py));
      return;
    }

    const orig = d.originRect;
    if (!orig) return;
    const dx = px - d.startX;
    const dy = py - d.startY;

    if (d.handle === 'move') {
      const nx = Math.max(0, Math.min(vw - orig.w, orig.x + dx));
      const ny = Math.max(0, Math.min(vh - orig.h, orig.y + dy));
      const shiftX = nx - (selection?.x ?? orig.x);
      const shiftY = ny - (selection?.y ?? orig.y);
      setSelection({ x: nx, y: ny, w: orig.w, h: orig.h });
      if ((shiftX !== 0 || shiftY !== 0) && annotations.length > 0) {
        setAnnotations((prev) => prev.map((a) => translateOverlayAnnotation(a, shiftX, shiftY)));
      }
      return;
    }

    let left = orig.x;
    let top = orig.y;
    let right = orig.x + orig.w;
    let bottom = orig.y + orig.h;

    if (d.handle.includes('w')) left = Math.max(0, Math.min(right - 12, orig.x + dx));
    if (d.handle.includes('e')) right = Math.min(vw, Math.max(left + 12, orig.x + orig.w + dx));
    if (d.handle.includes('n')) top = Math.max(0, Math.min(bottom - 12, orig.y + dy));
    if (d.handle.includes('s')) bottom = Math.min(vh, Math.max(top + 12, orig.y + orig.h + dy));

    setSelection({ x: left, y: top, w: right - left, h: bottom - top });
  };

  const onMouseUp = () => {
    const ad = annotDragRef.current;
    if (ad) {
      annotDragRef.current = null;
      if (ad.kind === 'draw') {
        const cur = ad.draft;
        setDraftAnn(null);
        const valid =
          cur.type === 'eraser'
            ? (cur.points?.length || 0) >= 1
            : cur.type === 'pen' || cur.type === 'highlighter'
              ? (cur.points?.length || 0) >= 2
              : Math.hypot(cur.x2 - cur.x1, cur.y2 - cur.y1) >= 4;
        if (valid) {
          setAnnotations((prev) => [...prev, cur]);
          setRedoStack([]);
          if (cur.type !== 'eraser') {
            setSelectedAnnId(cur.id);
          }
        }
      }
      return;
    }

    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    setDragging(false);

    // In `mask` mode (picking a live blur/cover/mosaic patch for recording), 1-drag confirms immediately!
    if (cfg.mode === 'mask' && d.handle === 'create' && selection && selection.w >= 10 && selection.h >= 10) {
      handleConfirm('mask', { overrideRect: selection });
      return;
    }

    setSelection((prev) => (prev && prev.w >= 6 && prev.h >= 6 ? prev : null));
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!selection || selection.w < 8 || selection.h < 8) return;
    const px = e.clientX;
    const py = e.clientY;

    // Double-click any placed numbered badge or text annotation to edit its text manually
    if (canAnnotate && annotations.length > 0) {
      const ctx = canvasRef.current?.getContext('2d') ?? null;
      for (let i = annotations.length - 1; i >= 0; i--) {
        const ann = annotations[i];
        if ((ann.type === 'step' || ann.type === 'text') && hitTestOverlayAnnotation(ctx, ann, px, py)) {
          setInlineEditor({
            mode: ann.type === 'step' ? 'edit-step' : 'edit-text',
            targetId: ann.id,
            x: ann.x1,
            y: ann.y1,
            value: ann.type === 'step' ? ann.label || '1' : ann.text || '',
          });
          return;
        }
      }
    }

    if (!activeTool) {
      handleConfirm(
        cfg.mode === 'rec-annotate'
          ? 'rec-annotate'
          : cfg.mode === 'record'
            ? 'record'
            : cfg.mode === 'scroll'
              ? 'scroll'
              : cfg.mode === 'ocr'
                ? 'ocr'
                : cfg.mode === 'mask'
                  ? 'mask'
                  : annotations.length > 0
                    ? 'copy'
                    : cfg.defaultAction || 'copy',
      );
    }
  };

  const toggleTool = (tool: OverlayAnnotTool) => {
    if (inlineEditor) commitInlineEditor();
    if (tool === 'blur') setEffectStrength(cfg.blurStrength);
    if (tool === 'mosaic') setEffectStrength(cfg.mosaicBlockSize);
    setActiveTool((prev) => (prev === tool ? null : tool));
    if (tool !== 'select') setSelectedAnnId(null);
  };

  const vw = typeof window !== 'undefined' ? window.innerWidth || cfg.dw : cfg.dw;
  const vh = typeof window !== 'undefined' ? window.innerHeight || cfg.dh : cfg.dh;

  // Compute toolbar anchor cleanly inside viewport bounds
  const showToolbar = Boolean(selection && selection.w >= 8 && selection.h >= 8 && !dragging);
  const showStyleBar = canAnnotate;
  const toolbarWidth = cfg.mode === 'capture' ? 910 : cfg.mode === 'rec-annotate' ? 680 : cfg.mode === 'record' ? 344 : 260;
  const toolbarEstHeight = showStyleBar ? 92 : 44;
  const toolbarLeft = selection
    ? Math.max(
        10,
        Math.min(vw - Math.min(toolbarWidth, vw - 20) - 10, Math.round(selection.x + selection.w - toolbarWidth)),
      )
    : 10;
  const toolbarTop = selection
    ? selection.y + selection.h + toolbarEstHeight + 12 < vh
      ? Math.round(selection.y + selection.h + 10)
      : selection.y > toolbarEstHeight + 16
        ? Math.round(selection.y - toolbarEstHeight - 10)
        : Math.max(10, Math.round(selection.y + selection.h - toolbarEstHeight - 8))
    : 10;

  const badgeTop = selection
    ? selection.y > 32
      ? Math.round(selection.y - 28)
      : Math.round(selection.y + 8)
    : 12;
  const badgeLeft = selection ? Math.max(10, Math.min(vw - 200, Math.round(selection.x))) : 10;

  const physW = selection ? Math.round(selection.w * cfg.sf) : Math.round(vw * cfg.sf);
  const physH = selection ? Math.round(selection.h * cfg.sf) : Math.round(vh * cfg.sf);

  const toolBtnClass = (tool: OverlayAnnotTool) =>
    `inline-flex items-center justify-center w-7 h-7 rounded-md cursor-pointer transition-colors ${
      activeTool === tool
        ? 'bg-sky-500 text-slate-950 shadow-sm'
        : 'text-slate-200 hover:bg-white/12 hover:text-white'
    }`;

  const maskKindLabel =
    cfg.maskKind === 'cover' ? '遮挡' : cfg.maskKind === 'mosaic' ? '马赛克' : '模糊';

  return (
    <div
      className="fixed inset-0 w-screen h-screen overflow-hidden select-none bg-transparent"
      onContextMenu={(e) => {
        e.preventDefault();
        if (inlineEditor) setInlineEditor(null);
        else if (activeTool) {
          setActiveTool(null);
          setSelectedAnnId(null);
        } else if (cfg.mode === 'rec-annotate') {
          handleCancel();
        } else if (selection) {
          setSelection(null);
          setAnnotations([]);
          setRedoStack([]);
          setStepValue('1');
        } else {
          handleCancel();
        }
      }}
    >
      <canvas
        ref={canvasRef}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onDoubleClick={onDoubleClick}
        style={{ cursor: hoverCursor }}
        className="block w-full h-full"
      />

      {/* Top-center compact display & instruction HUD */}
      {!dragging && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3.5 py-1.5 rounded-lg border border-white/15 bg-[#12151c]/90 text-white text-xs shadow-2xl backdrop-blur-md">
          <Monitor className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="font-medium">
            {isZh ? `显示器 ${cfg.idx}/${cfg.total}` : `Display ${cfg.idx}/${cfg.total}`}
          </span>
          <span className="font-mono text-[11px] text-slate-300">
            {Math.round(cfg.dw * cfg.sf)}×{Math.round(cfg.dh * cfg.sf)}
          </span>
          <span className="text-slate-500">·</span>
          <span className="text-slate-200">
            {cfg.mode === 'rec-annotate'
              ? isZh
                ? '在录制区域内绘制实时标注，点击「确认添加标注」叠加到录屏画面（录屏结束自动清除）'
                : 'Draw live annotations inside the recording region, then confirm'
              : cfg.mode === 'record'
                ? isZh
                  ? '拖拽框选录制区域（确认后倒计时 3 秒开始录制）'
                  : 'Drag to select recording region'
                : cfg.mode === 'mask'
                  ? isZh
                    ? `拖拽框选要添加「${maskKindLabel}」的区域 · 松开即生效 · Esc 取消`
                    : `Drag to add ${cfg.maskKind} mask · Release to confirm · Esc cancel`
                  : cfg.mode === 'scroll'
                    ? isZh
                      ? '拖拽框选滚动长图区域（确认后倒计时 3 秒开始自动滚动）'
                      : 'Drag to select scroll region'
                    : isZh
                      ? '拖拽框选后可直接在蒙版工具栏标注（图形/标数字/文本/模糊/遮挡）· 右键退回'
                      : 'Drag region then annotate directly on the mask · Right-click reset · Esc cancel'}
          </span>
          {cfg.mode !== 'mask' && cfg.mode !== 'rec-annotate' && (
            <>
              <button
                type="button"
                onClick={() =>
                  handleConfirm(
                    cfg.mode === 'record' ? 'record' : cfg.mode === 'ocr' ? 'ocr' : cfg.defaultAction || 'copy',
                    { fullScreen: true },
                  )
                }
                className="ml-1 px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 text-sky-300 border border-sky-400/30 text-[11px] font-medium cursor-pointer transition-colors"
              >
                {isZh ? '此整屏' : 'This Screen'}
              </button>
              {cfg.total > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    handleConfirm(
                      cfg.mode === 'record' ? 'record' : cfg.mode === 'ocr' ? 'ocr' : cfg.defaultAction || 'copy',
                      { allMonitors: true },
                    )
                  }
                  className="px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300 border border-indigo-400/30 text-[11px] font-medium cursor-pointer transition-colors"
                >
                  {isZh ? '全部屏幕' : 'All Screens'}
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={handleCancel}
            className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            title={isZh ? '取消 (Esc)' : 'Cancel (Esc)'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Selection pixel dimensions badge */}
      {selection && selection.w >= 4 && selection.h >= 4 && (
        <div
          style={{ left: `${badgeLeft}px`, top: `${badgeTop}px` }}
          className="fixed z-20 pointer-events-none px-2 py-0.5 rounded bg-[#0f131a]/92 border border-white/15 text-[11px] font-mono text-white shadow-lg flex items-center gap-1.5"
        >
          <span>
            {physW} × {physH}
          </span>
          {cfg.sf !== 1 && (
            <span className="text-slate-400">@{Math.round(cfg.sf * 100)}%</span>
          )}
          {annotations.length > 0 && (
            <span className="text-sky-300">· {annotations.length} 项标注</span>
          )}
        </div>
      )}

      {/* Inline floating editor for placing new text or editing existing text/numbered badge */}
      {inlineEditor && (
        <div
          style={{
            left: `${Math.max(8, Math.min(vw - 260, Math.round(inlineEditor.x - 6)))}px`,
            top: `${Math.max(24, Math.min(vh - 28, Math.round(inlineEditor.y)))}px`,
            transform: 'translateY(-50%)',
          }}
          className="fixed z-40 flex items-center gap-1 px-1.5 py-1 rounded-lg border border-sky-400/70 bg-[#11151e]/95 shadow-2xl backdrop-blur-md"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <input
            ref={inlineInputRef}
            type="text"
            value={inlineEditor.value}
            onChange={(e) =>
              setInlineEditor((prev) => (prev ? { ...prev, value: e.target.value } : null))
            }
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                commitInlineEditor();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setInlineEditor(null);
              }
            }}
            placeholder={
              inlineEditor.mode === 'edit-step'
                ? isZh
                  ? '输入标号或文字'
                  : 'Number or label'
                : isZh
                  ? '输入标注文字，回车确认'
                  : 'Type text, Enter to confirm'
            }
            style={{
              color: inlineEditor.mode === 'edit-step' ? '#ffffff' : color,
              fontFamily: inlineEditor.mode === 'edit-step' ? undefined : textFontFamily,
              fontSize: inlineEditor.mode === 'edit-step' ? undefined : `${Math.min(28, Math.max(12, textFontSize))}px`,
              lineHeight: 1.25,
              backgroundColor:
                inlineEditor.mode === 'edit-step' || textBgOpacity <= 0
                  ? 'transparent'
                  : textBgColor,
            }}
            className="w-52 rounded text-sm font-semibold outline-none placeholder:text-slate-400 placeholder:font-normal px-1.5 py-0.5 align-middle"
          />
          <button
            type="button"
            onClick={commitInlineEditor}
            className="p-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer"
            title={isZh ? '确认 (Enter)' : 'Confirm'}
          >
            <Check className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setInlineEditor(null)}
            className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
            title={isZh ? '取消 (Esc)' : 'Cancel'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Floating PixPin annotation + action toolbar right next to the selected region */}
      {showToolbar && (
        <div
          style={{ left: `${toolbarLeft}px`, top: `${toolbarTop}px`, maxWidth: `${vw - 20}px` }}
          className="fixed z-30 flex flex-col gap-1.5"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="flex flex-wrap items-center gap-0.5 px-1.5 py-1 rounded-lg border border-white/15 bg-[#151922]/95 text-white shadow-2xl backdrop-blur-md">
            {canAnnotate && (
              <>
                {/* Shapes, Arrow, Line, Pen, Highlighter, Blur, Mosaic, Cover, Number Badge, Text, Move */}
                <button
                  type="button"
                  onClick={() => toggleTool('rect')}
                  className={toolBtnClass('rect')}
                  title={isZh ? '矩形 (按住 Shift 正方形)' : 'Rectangle (Shift: Square)'}
                >
                  <Square className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleTool('roundRect')}
                  className={toolBtnClass('roundRect')}
                  title={isZh ? '圆弧矩形 (圆角矩形)' : 'Rounded Rectangle'}
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <rect x="2" y="3" width="12" height="10" rx="3.5" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => toggleTool('ellipse')}
                  className={toolBtnClass('ellipse')}
                  title={isZh ? '圆形 / 椭圆 (按住 Shift 正圆)' : 'Circle / Ellipse (Shift: Circle)'}
                >
                  <Circle className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleTool('arrow')}
                  className={toolBtnClass('arrow')}
                  title={isZh ? '箭头' : 'Arrow'}
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleTool('line')}
                  className={toolBtnClass('line')}
                  title={isZh ? '直线' : 'Line'}
                >
                  <Minus className="w-3.5 h-3.5 -rotate-45" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleTool('pen')}
                  className={toolBtnClass('pen')}
                  title={isZh ? '画笔' : 'Pen'}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleTool('highlighter')}
                  className={toolBtnClass('highlighter')}
                  title={isZh ? '荧光笔' : 'Highlighter'}
                >
                  <Highlighter className="w-3.5 h-3.5" />
                </button>
                {cfg.mode === 'capture' && (
                  <>
                    <button
                      type="button"
                      onClick={() => toggleTool('blur')}
                      className={toolBtnClass('blur')}
                      title={isZh ? '模糊隐私打码' : 'Blur Privacy Mask'}
                    >
                      <Droplets className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleTool('mosaic')}
                      className={toolBtnClass('mosaic')}
                      title={isZh ? '马赛克打码' : 'Mosaic'}
                    >
                      <Grid2x2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => toggleTool('cover')}
                  className={toolBtnClass('cover')}
                  title={isZh ? '纯色遮挡块' : 'Solid Cover Block'}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleTool('step')}
                  className={toolBtnClass('step')}
                  title={
                    isZh
                      ? '标数字（可调尺寸，自动递增，双击圆圈可改字）'
                      : 'Numbered Badge (resizable, auto 1,2,3...)'
                  }
                >
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full border-[1.6px] border-current text-[10px] font-bold leading-none">
                    {stepValue.length <= 2 ? stepValue : '#'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleTool('text')}
                  className={toolBtnClass('text')}
                  title={isZh ? '文本标注（垂直居中，双击可修改）' : 'Text'}
                >
                  <Type className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleTool('eraser')}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (annotations.length > 0) {
                      setClearConfirmOpen(true);
                    }
                  }}
                  className={toolBtnClass('eraser')}
                  title={isZh ? '橡皮擦（支持局部擦除形状/笔画；双击清空所有标注）' : 'Eraser (partial erase; double-click to clear all)'}
                >
                  <Eraser className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleTool('select')}
                  className={toolBtnClass('select')}
                  title={isZh ? '移动 / 选中标注（Delete 删除）' : 'Move / Select'}
                >
                  <Move className="w-3.5 h-3.5" />
                </button>

                <div className="w-px h-4 bg-white/15 mx-1" />

                {/* Undo / Redo / Clear */}
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={annotations.length === 0}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-200 hover:bg-white/12 disabled:opacity-35 disabled:pointer-events-none cursor-pointer transition-colors"
                  title={isZh ? '撤销 (Ctrl+Z)' : 'Undo (Ctrl+Z)'}
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={redoStack.length === 0}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-200 hover:bg-white/12 disabled:opacity-35 disabled:pointer-events-none cursor-pointer transition-colors"
                  title={isZh ? '重做 (Ctrl+Y)' : 'Redo (Ctrl+Y)'}
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (annotations.length > 0) setClearConfirmOpen(true);
                  }}
                  disabled={annotations.length === 0}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-200 hover:bg-red-500/20 hover:text-red-300 disabled:opacity-35 disabled:pointer-events-none cursor-pointer transition-colors"
                  title={isZh ? '清空标注' : 'Clear Annotations'}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>

                <div className="w-px h-4 bg-white/15 mx-1" />

                {cfg.mode === 'rec-annotate' ? (
                  <button
                    type="button"
                    onClick={() => handleConfirm('rec-annotate')}
                    disabled={annotations.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 text-xs font-semibold cursor-pointer transition-colors"
                    title={isZh ? '将当前标注叠加到录屏画面 (Enter)' : 'Apply live annotation to recording'}
                  >
                    <Check className="w-3.5 h-3.5" />
                    {isZh ? '确认添加标注' : 'Apply Annotation'}
                  </button>
                ) : (
                  <>
                    {/* Capture actions */}
                    <button
                      type="button"
                      onClick={() => handleConfirm('pin')}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
                      title={isZh ? '置顶贴图' : 'Pin to Screen'}
                    >
                      <Pin className="w-3.5 h-3.5 text-amber-400" />
                      {isZh ? '贴图' : 'Pin'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirm('ocr')}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
                      title={isZh ? 'AI OCR 翻译' : 'AI OCR Translate'}
                    >
                      <Languages className="w-3.5 h-3.5 text-violet-400" />
                      OCR
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirm('save')}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
                      title={isZh ? '保存截图到本地' : 'Save Screenshot'}
                    >
                      <Download className="w-3.5 h-3.5 text-sky-300" />
                      {isZh ? '保存' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirm('annotate')}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
                      title={isZh ? '打开工作台继续编辑' : 'Open in Studio'}
                    >
                      <Camera className="w-3.5 h-3.5 text-sky-400" />
                      {isZh ? '工作台' : 'Studio'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirm('copy')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer transition-colors"
                      title={isZh ? '完成并复制到剪贴板 (Ctrl+C)' : 'Copy (Ctrl+C)'}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {isZh ? '完成复制' : 'Copy'}
                    </button>
                  </>
                )}
              </>
            )}

            {cfg.mode === 'record' && (
              <>
                <button
                  type="button"
                  onClick={() => handleConfirm('record')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-500 hover:bg-red-400 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Video className="w-3.5 h-3.5" />
                  {isZh ? '开始录制此区域' : 'Record Region'}
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirm('record', { fullScreen: true })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-sky-300" />
                  {isZh ? '录制整屏' : 'Full Screen'}
                </button>
              </>
            )}

            {cfg.mode === 'mask' && (
              <button
                type="button"
                onClick={() => handleConfirm('mask')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                {isZh ? `确认添加${maskKindLabel}区域` : `Confirm ${cfg.maskKind} Mask`}
              </button>
            )}

            {cfg.mode === 'scroll' && (
              <button
                type="button"
                onClick={() => handleConfirm('scroll')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer transition-colors"
              >
                <ScrollText className="w-3.5 h-3.5" />
                {isZh ? '确认滚动截图区域' : 'Confirm Scroll Region'}
              </button>
            )}

            {cfg.mode === 'ocr' && (
              <>
                <button
                  type="button"
                  onClick={() => handleConfirm('ocr')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-violet-500 hover:bg-violet-400 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Languages className="w-3.5 h-3.5" />
                  {isZh ? '立即 OCR 翻译' : 'OCR & Translate'}
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirm('copy')}
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-white/10 text-xs text-slate-200 cursor-pointer transition-colors"
                >
                  <Camera className="w-3.5 h-3.5 text-emerald-400" />
                  {isZh ? '仅复制' : 'Copy'}
                </button>
              </>
            )}

            <div className="w-px h-4 bg-white/15 mx-0.5" />
            <button
              type="button"
              onClick={handleCancel}
              className="p-1.5 rounded-md hover:bg-red-500/20 text-slate-300 hover:text-red-300 cursor-pointer transition-colors"
              title={isZh ? '取消 (Esc)' : 'Cancel (Esc)'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Style sub-bar: color pickers, shape fill+opacity, text font/size/bg, eraser size */}
          {showStyleBar && (
            <div className="self-start flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-lg border border-white/15 bg-[#151922]/95 text-white text-xs shadow-xl backdrop-blur-md">
              {/* Stroke Width (hidden for text, eraser, and step where dedicated size controls apply) */}
              {activeTool !== 'text' && activeTool !== 'eraser' && activeTool !== 'step' && (
                <>
                  <div className="flex items-center gap-1">
                    {STROKE_SIZES.map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setStrokeWidth(sz)}
                        className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer transition-colors ${
                          strokeWidth === sz ? 'bg-sky-500/30 ring-1 ring-sky-400' : 'hover:bg-white/10'
                        }`}
                        title={isZh ? `线宽 / 大小 ${sz}` : `Size ${sz}`}
                      >
                        <span
                          className="rounded-full bg-white block"
                          style={{ width: `${sz + 4}px`, height: `${sz + 4}px` }}
                        />
                      </button>
                    ))}
                  </div>
                  <div className="w-px h-4 bg-white/15" />
                </>
              )}

              {/* Main Color Picker (border / stroke / text / badge / cover) */}
              {activeTool !== 'blur' && activeTool !== 'mosaic' && activeTool !== 'eraser' && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <span className="text-[11px] text-slate-300">
                    {activeTool === 'cover'
                      ? isZh ? '遮挡色' : 'Cover'
                      : activeTool === 'text'
                        ? isZh ? '文字色' : 'Color'
                        : isZh ? '颜色' : 'Color'}
                  </span>
                  <span
                    className="relative w-5 h-5 rounded border border-white/30 overflow-hidden inline-block shrink-0"
                    style={{ backgroundColor: activeTool === 'cover' ? coverColor : color }}
                  >
                    <input
                      type="color"
                      value={activeTool === 'cover' ? coverColor : color}
                      onChange={(e) => {
                        if (activeTool === 'cover') setCoverColor(e.target.value);
                        else setColor(e.target.value);
                      }}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </span>
                </label>
              )}

              {/* Shape Fill Background & Opacity (rect, roundRect, ellipse) */}
              {(activeTool === 'rect' || activeTool === 'roundRect' || activeTool === 'ellipse') && (
                <>
                  <div className="w-px h-4 bg-white/15" />
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <span className="text-[11px] text-slate-300">{isZh ? '背景色' : 'Fill'}</span>
                    <span
                      className="relative w-5 h-5 rounded border border-white/30 overflow-hidden inline-block shrink-0"
                      style={{ backgroundColor: shapeFillColor }}
                    >
                      <input
                        type="color"
                        value={shapeFillColor}
                        onChange={(e) => {
                          setShapeFillColor(e.target.value);
                          if (shapeFillOpacity === 0) setShapeFillOpacity(0.35);
                        }}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                    </span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-300">{isZh ? '透明度' : 'Opacity'}</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(shapeFillOpacity * 100)}
                      onChange={(e) => setShapeFillOpacity(Number(e.target.value) / 100)}
                      className="w-20 accent-sky-400 cursor-pointer"
                    />
                    <span className="font-mono text-[11px] text-sky-300 w-8">
                      {Math.round(shapeFillOpacity * 100)}%
                    </span>
                  </div>
                </>
              )}

              {/* Text Controls: Font Family, Font Size, Background Color & Opacity */}
              {activeTool === 'text' && (
                <>
                  <div className="w-px h-4 bg-white/15" />
                  <select
                    value={textFontFamily}
                    onChange={(e) => setTextFontFamily(e.target.value)}
                    className="h-6 px-1.5 rounded bg-black/45 border border-white/20 text-[11px] text-white outline-none cursor-pointer"
                    title={isZh ? '字体' : 'Font Family'}
                  >
                    {TEXT_FONT_FAMILIES.map((f) => (
                      <option key={f.value} value={f.value} className="bg-[#151922] text-white">
                        {isZh ? f.labelZh : f.labelEn}
                      </option>
                    ))}
                  </select>
                  <select
                    value={textFontSize}
                    onChange={(e) => setTextFontSize(Number(e.target.value))}
                    className="h-6 px-1.5 rounded bg-black/45 border border-white/20 text-[11px] text-white font-mono outline-none cursor-pointer"
                    title={isZh ? '字号' : 'Font Size'}
                  >
                    {TEXT_FONT_SIZES.map((sz) => (
                      <option key={sz} value={sz} className="bg-[#151922] text-white">
                        {sz}px
                      </option>
                    ))}
                  </select>
                  <div className="w-px h-4 bg-white/15" />
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <span className="text-[11px] text-slate-300">{isZh ? '背景色' : 'Bg'}</span>
                    <span
                      className="relative w-5 h-5 rounded border border-white/30 overflow-hidden inline-block shrink-0"
                      style={{ backgroundColor: textBgColor }}
                    >
                      <input
                        type="color"
                        value={textBgColor}
                        onChange={(e) => {
                          setTextBgColor(e.target.value);
                          if (textBgOpacity === 0) setTextBgOpacity(0.75);
                        }}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                    </span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-300">{isZh ? '透明' : 'Alpha'}</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(textBgOpacity * 100)}
                      onChange={(e) => setTextBgOpacity(Number(e.target.value) / 100)}
                      className="w-16 accent-sky-400 cursor-pointer"
                    />
                    <span className="font-mono text-[11px] text-sky-300 w-8">
                      {Math.round(textBgOpacity * 100)}%
                    </span>
                  </div>
                </>
              )}

              {/* Eraser Size & Double-Click Clear Hint */}
              {activeTool === 'eraser' && (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-300">{isZh ? '橡皮大小' : 'Eraser Size'}</span>
                  <input
                    type="range"
                    min={8}
                    max={64}
                    value={eraserSize}
                    onChange={(e) => setEraserSize(Number(e.target.value))}
                    className="w-24 accent-sky-400 cursor-pointer"
                  />
                  <span className="font-mono text-[11px] text-sky-300 w-8">{eraserSize}px</span>
                  <span className="text-[11px] text-slate-400">
                    {isZh ? '· 双击橡皮擦可一键清空所有标注' : '· Double-click eraser to clear all'}
                  </span>
                </div>
              )}

              {/* Blur / Mosaic strength */}
              {(activeTool === 'blur' || activeTool === 'mosaic') && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-300">
                    {activeTool === 'blur' ? (isZh ? '模糊度' : 'Blur') : isZh ? '块大小' : 'Block'}
                  </span>
                  <input
                    type="range"
                    min={6}
                    max={32}
                    value={effectStrength}
                    onChange={(e) => setEffectStrength(Number(e.target.value))}
                    className="w-20 accent-sky-400 cursor-pointer"
                  />
                  <span className="font-mono text-[11px] text-sky-300 w-6">{effectStrength}</span>
                </div>
              )}

              {activeTool === 'step' && (
                <>
                  <div className="w-px h-4 bg-white/15" />
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-300">
                      {isZh ? '尺寸' : 'Size'}
                    </span>
                    <input
                      type="range"
                      min={20}
                      max={80}
                      value={stepSize}
                      onChange={(e) => {
                        const nextSz = Number(e.target.value);
                        setStepSize(nextSz);
                        if (selectedAnnId) {
                          setAnnotations((prev) =>
                            prev.map((a) =>
                              a.id === selectedAnnId && a.type === 'step'
                                ? { ...a, stepSize: nextSz }
                                : a,
                            ),
                          );
                        }
                      }}
                      className="w-20 accent-sky-400 cursor-pointer"
                    />
                    <span className="font-mono text-[11px] text-sky-300 w-8">{stepSize}px</span>
                  </div>
                  <div className="w-px h-4 bg-white/15" />
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-300">
                      {isZh ? '当前标号' : 'Next'}
                    </span>
                    <input
                      type="text"
                      value={stepValue}
                      onChange={(e) => setStepValue(e.target.value)}
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="1"
                      maxLength={12}
                      className="w-16 h-6 px-1.5 rounded bg-black/40 border border-white/20 focus:border-sky-400 text-center text-xs font-semibold text-white outline-none"
                      title={
                        isZh
                          ? '自动从 1 累加，也可直接手输数字或新文本'
                          : 'Auto-increments from 1; type custom number or text'
                      }
                    />
                    <button
                      type="button"
                      onClick={() => setStepValue('1')}
                      className="inline-flex items-center gap-1 px-1.5 h-6 rounded bg-white/10 hover:bg-white/20 text-[11px] text-slate-200 cursor-pointer transition-colors"
                      title={isZh ? '重置标号为 1' : 'Reset to 1'}
                    >
                      <RotateCcw className="w-3 h-3" />
                      1
                    </button>
                    <span className="text-[10px] text-slate-400 hidden sm:inline">
                      {isZh ? '双击已标圆圈可改字' : 'Double-click badge to edit'}
                    </span>
                  </div>
                </>
              )}

              {!activeTool && (
                <>
                  <div className="w-px h-4 bg-white/15" />
                  <span className="text-[11px] text-slate-400">
                    {isZh ? '点击上方工具可直接在蒙版内标注，或拖拽边缘调整选区' : 'Pick a tool above to annotate directly on the mask'}
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* In-app Confirmation Modal for Clearing All Annotations (double-click Eraser / Clear button) */}
      {clearConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px]"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="w-[320px] rounded-xl border border-white/15 bg-[#161a24] p-4 text-white shadow-2xl">
            <div className="text-sm font-semibold text-white">
              {isZh ? '确认清空所有标注？' : 'Clear all annotations?'}
            </div>
            <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
              {isZh
                ? `当前共有 ${annotations.length} 项标注，清空后可通过 Ctrl+Z 撤销恢复。`
                : `This will clear ${annotations.length} annotations. You can undo with Ctrl+Z.`}
            </p>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearConfirmOpen(false)}
                className="px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15 text-xs text-slate-200 cursor-pointer transition-colors"
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  handleClearAnnotations();
                  setClearConfirmOpen(false);
                }}
                className="px-3 py-1.5 rounded-md bg-red-500 hover:bg-red-400 text-xs font-semibold text-white cursor-pointer transition-colors"
              >
                {isZh ? '确认清空' : 'Clear All'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Click-through transparent recording / scroll-capture border (`#record-frame`) outlining the
 * live desktop region. Displays:
 * - An outer-edge status bar strictly outside the captured bounds (`录制中` / `录制暂停` / `滚动截屏中 · 按 Esc 退出`)
 * - A cinema film-leader 3-second countdown (`3 → 2 → 1`) centered in the region before capture starts
 * - Live Blur / Cover / Mosaic masks and live recording annotation overlays
 */
export function RecordingFrameWindow() {
  const { electronBridge } = useWorkbench();
  const initial = useMemo(() => {
    if (typeof window === 'undefined') {
      return {
        paused: false,
        label: '',
        status: 'recording' as 'countdown' | 'recording' | 'paused' | 'scroll-countdown' | 'scrolling',
        countdown: 0,
        escHint: '',
        borderColor: '',
        edgePos: 'top' as 'top' | 'bottom',
        stripH: 28,
      };
    }
    const hash = window.location.hash || '';
    const qIdx = hash.indexOf('?');
    const params = new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : '');
    const rawStatus = params.get('status');
    const paused = params.get('paused') === '1';
    const status =
      rawStatus === 'countdown' ||
      rawStatus === 'recording' ||
      rawStatus === 'paused' ||
      rawStatus === 'scroll-countdown' ||
      rawStatus === 'scrolling'
        ? rawStatus
        : paused
          ? 'paused'
          : 'recording';
    const cd = Math.max(0, Math.min(10, Number(params.get('countdown') || '0') || 0));
    const edgePos: 'top' | 'bottom' = params.get('edgePos') === 'bottom' ? 'bottom' : 'top';
    const stripH = Math.max(20, Math.min(48, Number(params.get('stripH') || '28') || 28));
    return {
      paused,
      label: params.get('label') || '',
      status,
      countdown: cd,
      escHint: params.get('escHint') || '',
      borderColor: params.get('borderColor') || '',
      edgePos,
      stripH,
    };
  }, []);

  const [paused, setPaused] = useState<boolean>(initial.paused);
  const [label, setLabel] = useState<string>(initial.label);
  const [status, setStatus] = useState<
    'countdown' | 'recording' | 'paused' | 'scroll-countdown' | 'scrolling'
  >(initial.status);
  const [escHint, setEscHint] = useState<string>(initial.escHint);
  const [borderColor, setBorderColor] = useState<string>(initial.borderColor);
  const [edgePos, setEdgePos] = useState<'top' | 'bottom'>(initial.edgePos);
  const [stripH, setStripH] = useState<number>(initial.stripH);
  const [masks, setMasks] = useState<RecordingMaskOverlayItem[]>([]);
  const [annotations, setAnnotations] = useState<RecordingAnnotationOverlayItem[]>([]);

  // Smooth 60fps local cinema countdown state (`3 -> 2 -> 1 -> 0`) synced to wall-clock countdownEndMs
  const [countdownEndMs, setCountdownEndMs] = useState<number>(() =>
    initial.countdown > 0 ? Date.now() + initial.countdown * 1000 : 0,
  );
  const [countdownDigit, setCountdownDigit] = useState<number>(initial.countdown);
  const [countdownFrac, setCountdownFrac] = useState<number>(0);

  const scrollFinishTriggeredRef = useRef<boolean>(false);
  const recordStopTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const rootEl = document.getElementById('root');
    html.classList.add('screen-overlay-window');
    html.style.background = 'transparent';
    html.style.backgroundColor = 'rgba(0,0,0,0)';
    body.style.background = 'transparent';
    body.style.backgroundColor = 'rgba(0,0,0,0)';
    if (rootEl) {
      rootEl.style.background = 'transparent';
      rootEl.style.backgroundColor = 'rgba(0,0,0,0)';
    }
    return () => {
      html.classList.remove('screen-overlay-window');
    };
  }, []);

  useEffect(() => {
    if (!electronBridge.onRecordingIndicatorUpdate) return undefined;
    return electronBridge.onRecordingIndicatorUpdate((payload: RecordingIndicatorUpdateEvent) => {
      if (typeof payload.paused === 'boolean') setPaused(payload.paused);
      if (typeof payload.label === 'string') setLabel(payload.label);
      if (payload.status) {
        setStatus(payload.status);
        if (payload.status === 'scroll-countdown' || payload.status === 'scrolling') {
          scrollFinishTriggeredRef.current = false;
        }
        if (payload.status === 'countdown' || payload.status === 'recording') {
          recordStopTriggeredRef.current = false;
        }
        if (payload.status === 'scrolling' || payload.status === 'recording') {
          setCountdownEndMs(0);
          setCountdownDigit(0);
          setCountdownFrac(0);
        }
      }
      if (typeof payload.escHint === 'string') setEscHint(payload.escHint);
      if (typeof payload.borderColor === 'string') setBorderColor(payload.borderColor);
      if (payload.edgePos === 'top' || payload.edgePos === 'bottom') setEdgePos(payload.edgePos);
      if (typeof payload.stripH === 'number' && payload.stripH >= 20) setStripH(payload.stripH);
      if (Array.isArray(payload.masks)) setMasks(payload.masks);
      if (Array.isArray(payload.annotations)) setAnnotations(payload.annotations);

      if (
        payload.countdown === null ||
        payload.countdown === 0 ||
        payload.countdownEndMs === null ||
        payload.countdownEndMs === 0
      ) {
        setCountdownEndMs(0);
        setCountdownDigit(0);
        setCountdownFrac(0);
      } else if (typeof payload.countdownEndMs === 'number' && payload.countdownEndMs > 0) {
        const remainingMs = payload.countdownEndMs - Date.now();
        if (remainingMs <= 0) {
          setCountdownEndMs(0);
          setCountdownDigit(0);
          setCountdownFrac(0);
        } else {
          setCountdownEndMs(payload.countdownEndMs);
          setCountdownDigit(Math.max(1, Math.ceil(remainingMs / 1000)));
        }
      } else if (typeof payload.countdown === 'number' && payload.countdown > 0) {
        // Only initialize from raw seconds if no authoritative wall-clock end timestamp exists yet
        setCountdownEndMs((prev) => {
          if (prev > Date.now()) return prev;
          const nextEnd = Date.now() + payload.countdown! * 1000;
          setCountdownDigit(payload.countdown!);
          setCountdownFrac(0);
          return nextEnd;
        });
      }
    });
  }, [electronBridge]);

  // Listen for main-process temporary recording hotkeys (Esc to exit, Ctrl+1 to pause/resume)
  useEffect(() => {
    if (!electronBridge.onRecordingIndicatorHotkey) return undefined;
    return electronBridge.onRecordingIndicatorHotkey((payload) => {
      if (status === 'scrolling' || status === 'scroll-countdown') return;
      if (payload?.action === 'escape') {
        if (recordStopTriggeredRef.current) return;
        recordStopTriggeredRef.current = true;
        void electronBridge.executeHostCommand('screenshots.stopRecording');
      } else if (payload?.action === 'toggle-pause') {
        void electronBridge
          .executeHostCommand('screenshots.togglePauseRecording')
          .then((res) => {
            const data = res as { paused?: boolean } | null;
            if (data && typeof data.paused === 'boolean') {
              setPaused(data.paused);
              setStatus(data.paused ? 'paused' : 'recording');
            }
          })
          .catch(() => {});
      }
    });
  }, [electronBridge, status]);

  // Drive smooth 60fps cinema leader radar sweep during countdown strictly from wall-clock countdownEndMs
  useEffect(() => {
    if (countdownEndMs <= 0) return undefined;
    let rafId = 0;
    const tick = () => {
      const remainingMs = countdownEndMs - Date.now();
      if (remainingMs <= 0) {
        setCountdownDigit(0);
        setCountdownEndMs(0);
        setCountdownFrac(0);
        setStatus((prev) => {
          if (prev === 'countdown') return 'recording';
          if (prev === 'scroll-countdown') return 'scrolling';
          return prev;
        });
        return;
      }
      const remainingDigit = Math.max(1, Math.ceil(remainingMs / 1000));
      const elapsedInSec = (1000 - (remainingMs % 1000)) % 1000;
      setCountdownDigit(remainingDigit);
      setCountdownFrac(elapsedInSec / 1000);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [countdownEndMs]);

  // Poll scroll-capture status so pressing Esc or reaching page bottom automatically opens the scaled annotation window
  useEffect(() => {
    if (status !== 'scrolling' && status !== 'scroll-countdown') return undefined;
    const timer = window.setInterval(() => {
      if (scrollFinishTriggeredRef.current) return;
      void electronBridge
        .executeHostCommand('screenshots.scrollStatus')
        .then((res) => {
          const data = res as {
            running?: boolean;
            pendingFinish?: boolean;
            canceledDuringCountdown?: boolean;
          } | null;
          if (!data || data.running !== false || scrollFinishTriggeredRef.current) return;
          if (data.pendingFinish) {
            scrollFinishTriggeredRef.current = true;
            void electronBridge.executeHostCommand('screenshots.finishScrollAndAnnotate');
          } else if (data.canceledDuringCountdown) {
            scrollFinishTriggeredRef.current = true;
            void electronBridge.executeHostCommand('screenshots.stopAutoScroll');
          }
        })
        .catch(() => {
          // Ignore transient poll errors
        });
    }, 220);
    return () => window.clearInterval(timer);
  }, [electronBridge, status]);

  // Poll native recording status so OS-level Esc / Ctrl+1 detection (e.g. Windows GetAsyncKeyState)
  // stays in sync with the border badge and triggers clean stop/save on Esc.
  useEffect(() => {
    if (status !== 'recording' && status !== 'paused' && status !== 'countdown') return undefined;
    const timer = window.setInterval(() => {
      void electronBridge
        .executeHostCommand('screenshots.recordingStatus')
        .then((res) => {
          const data = res as {
            recording?: boolean;
            paused?: boolean;
            escRequested?: boolean;
          } | null;
          if (!data) return;
          if (data.escRequested && !recordStopTriggeredRef.current) {
            recordStopTriggeredRef.current = true;
            void electronBridge.executeHostCommand('screenshots.stopRecording');
            return;
          }
          if (data.recording && typeof data.paused === 'boolean') {
            setPaused(data.paused);
            setStatus((prev) => {
              if (prev === 'countdown') return prev;
              return data.paused ? 'paused' : 'recording';
            });
          }
        })
        .catch(() => {
          // Ignore transient poll errors
        });
    }, 180);
    return () => window.clearInterval(timer);
  }, [electronBridge, status]);

  const isScrollMode = status === 'scrolling' || status === 'scroll-countdown';
  const isPaused = !isScrollMode && (paused || status === 'paused');
  const resolvedBorderColor =
    borderColor || (isScrollMode ? '#38bdf8' : isPaused ? '#fbbf24' : '#ef4444');
  const showCountdown = countdownDigit > 0;
  const sweepDeg = Math.round(countdownFrac * 360);

  return (
    <div
      className={`fixed inset-0 w-screen h-screen pointer-events-none bg-transparent flex ${
        edgePos === 'bottom' ? 'flex-col-reverse' : 'flex-col'
      }`}
    >
      {/* Outer-edge status strip — strictly OUTSIDE the captured region bounds */}
      <div
        style={{ height: `${stripH}px` }}
        className="w-full shrink-0 flex items-center justify-between px-1.5"
      >
        <div
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold tracking-wide text-white shadow-lg border border-white/15 backdrop-blur-md ${
            isScrollMode
              ? 'bg-sky-600/92'
              : isPaused
                ? 'bg-amber-500/95 text-slate-950'
                : 'bg-red-600/92'
          }`}
        >
          {isScrollMode ? (
            <>
              <span className="inline-block w-2 h-2 rounded-full bg-white animate-pulse" />
              <span>
                {showCountdown
                  ? `准备滚动截屏 (${countdownDigit}s)`
                  : '滚动截屏中'}
              </span>
            </>
          ) : isPaused ? (
            <>
              <span className="font-bold leading-none">❚❚</span>
              <span>录制暂停{label ? ` · ${label}` : ''}</span>
            </>
          ) : (
            <>
              <span className="inline-block w-2 h-2 rounded-full bg-white animate-pulse" />
              <span>
                {showCountdown
                  ? `准备录制 (${countdownDigit}s)`
                  : `录制中${label ? ` · ${label}` : ''}`}
              </span>
            </>
          )}
        </div>

        {(isScrollMode || escHint) && (
          <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold text-white bg-slate-900/90 border border-white/20 shadow-lg backdrop-blur-md">
            <span>{escHint || '按 Esc 退出'}</span>
          </div>
        )}
      </div>

      {/* Inner dashed frame exactly hugging the captured region */}
      <div className="flex-1 w-full p-[2px] min-h-0">
        <div
          style={{ borderColor: resolvedBorderColor }}
          className="relative w-full h-full border-2 border-dashed rounded-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.55)] overflow-hidden"
        >
          {/* Cinema film-leader 3-second countdown centered inside the region */}
          {showCountdown && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/15">
              <div className="relative w-32 h-32 rounded-full flex items-center justify-center shadow-[0_0_40px_rgba(0,0,0,0.65)]">
                {/* Rotating film-leader radar sweep */}
                <div
                  style={{
                    background: `conic-gradient(from 0deg, ${
                      isScrollMode ? 'rgba(56,189,248,0.42)' : 'rgba(239,68,68,0.42)'
                    } 0deg ${sweepDeg}deg, rgba(15,23,42,0.78) ${sweepDeg}deg 360deg)`,
                  }}
                  className="absolute inset-0 rounded-full border-2 border-white/75"
                />
                {/* Concentric film leader rings & crosshairs */}
                <svg
                  className="absolute inset-0 w-full h-full"
                  viewBox="0 0 128 128"
                  fill="none"
                >
                  <circle cx="64" cy="64" r="52" stroke="rgba(255,255,255,0.55)" strokeWidth="1.5" />
                  <circle
                    cx="64"
                    cy="64"
                    r="42"
                    stroke="rgba(255,255,255,0.28)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                  <line x1="64" y1="4" x2="64" y2="124" stroke="rgba(255,255,255,0.38)" strokeWidth="1" />
                  <line x1="4" y1="64" x2="124" y2="64" stroke="rgba(255,255,255,0.38)" strokeWidth="1" />
                  {/* Rotating leader hand */}
                  <line
                    x1="64"
                    y1="64"
                    x2="64"
                    y2="8"
                    stroke="#ffffff"
                    strokeWidth="2"
                    strokeLinecap="round"
                    transform={`rotate(${sweepDeg} 64 64)`}
                  />
                </svg>
                {/* Bold cinema countdown numeral */}
                <span
                  style={{ textShadow: '0 2px 14px rgba(0,0,0,0.85)' }}
                  className="relative z-10 text-6xl font-black text-white leading-none tracking-tight font-mono select-none"
                >
                  {countdownDigit}
                </span>
              </div>
            </div>
          )}

          {/* Real-time live privacy masks (blur / cover / mosaic) inside the recording frame */}
          {masks.map((m) => {
            const left = `${Math.max(0, Math.min(100, m.x * 100))}%`;
            const top = `${Math.max(0, Math.min(100, m.y * 100))}%`;
            const width = `${Math.max(0.5, Math.min(100, m.width * 100))}%`;
            const height = `${Math.max(0.5, Math.min(100, m.height * 100))}%`;
            if (m.kind === 'cover') {
              return (
                <div
                  key={m.id}
                  style={{ left, top, width, height, backgroundColor: m.color || '#0f172a' }}
                  className="absolute border border-white/25 flex items-center justify-center"
                >
                  <span className="text-[10px] font-medium text-white/75 select-none">
                    {m.label || '遮挡'}
                  </span>
                </div>
              );
            }
            if (m.kind === 'mosaic') {
              return (
                <div
                  key={m.id}
                  style={{
                    left,
                    top,
                    width,
                    height,
                    backgroundImage:
                      'repeating-conic-gradient(rgba(15,23,42,0.55) 0% 25%, rgba(148,163,184,0.45) 0% 50%)',
                    backgroundSize: `${Math.max(8, Math.min(24, m.strength || 14))}px ${Math.max(8, Math.min(24, m.strength || 14))}px`,
                  }}
                  className="absolute border border-dashed border-amber-300/85"
                />
              );
            }
            return (
              <div
                key={m.id}
                style={{
                  left,
                  top,
                  width,
                  height,
                  backgroundColor: 'rgba(15, 23, 42, 0.24)',
                  backdropFilter: `blur(${Math.max(4, Math.min(28, m.strength || 14))}px)`,
                }}
                className="absolute border border-dashed border-sky-300/85"
              />
            );
          })}

          {/* Real-time live recording annotation layers */}
          {annotations.map((ann) => (
            <img
              key={ann.id}
              src={ann.dataUrl}
              alt=""
              className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
            />
          ))}
        </div>
      </div>
    </div>
  );
}
