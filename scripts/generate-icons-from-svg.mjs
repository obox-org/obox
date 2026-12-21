#!/usr/bin/env node
/**
 * Zero-dependency pure Node.js SVG -> PNG rasterizer for `resources/icon.svg`.
 *
 * Parses `<path d="..." fill="#RRGGBB" />` commands (M/m/L/l/H/h/V/v/C/c/S/s/Z/z),
 * flattens cubic Beziers, applies nonzero winding scanline rasterization with 4x4 supersampling,
 * and writes crisp anti-aliased PNG assets for Electron window icon, system tray icon, and ICO packaging:
 *   - `resources/icon.png`              (512x512)
 *   - `resources/tray-icon.png`         (64x64, downsampled cleanly by Electron Tray for 1x/2x HiDPI)
 *   - `src/assets/images/obox_icon.png` (512x512)
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const INPUT_SVG = path.join(ROOT, 'resources', 'icon.svg');
const OUT_ICON_PNG = path.join(ROOT, 'resources', 'icon.png');
const OUT_TRAY_PNG = path.join(ROOT, 'resources', 'tray-icon.png');
const OUT_RENDERER_PNG = path.join(ROOT, 'src', 'assets', 'images', 'obox_icon.png');

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaToPng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function parseHexColor(hex) {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
      255,
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
    clean.length >= 8 ? parseInt(clean.slice(6, 8), 16) : 255,
  ];
}

function flattenCubic(x0, y0, x1, y1, x2, y2, x3, y3, steps = 28) {
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    const x = mt2 * mt * x0 + 3 * mt2 * t * x1 + 3 * mt * t2 * x2 + t2 * t * x3;
    const y = mt2 * mt * y0 + 3 * mt2 * t * y1 + 3 * mt * t2 * y2 + t2 * t * y3;
    pts.push([x, y]);
  }
  return pts;
}

/**
 * Parses an SVG path `d` attribute into closed polygon subpaths.
 */
function parsePathToPolygons(d) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
  const polygons = [];
  let current = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrlX = 0;
  let lastCtrlY = 0;
  let lastCmd = '';
  let idx = 0;

  const nextNum = () => parseFloat(tokens[idx++]);
  const hasNum = () => idx < tokens.length && !/^[a-zA-Z]$/.test(tokens[idx]);

  const flushSubpath = () => {
    if (current.length >= 3) {
      polygons.push(current);
    }
    current = [];
  };

  let cmd = '';
  while (idx < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[idx])) {
      cmd = tokens[idx++];
    } else if (!cmd) {
      break;
    }

    switch (cmd) {
      case 'M':
      case 'm': {
        flushSubpath();
        const isRel = cmd === 'm';
        const nx = nextNum() + (isRel ? cx : 0);
        const ny = nextNum() + (isRel ? cy : 0);
        cx = sx = nx;
        cy = sy = ny;
        current = [[cx, cy]];
        lastCmd = cmd;
        // Subsequent coordinate pairs after M/m are implicit L/l
        cmd = isRel ? 'l' : 'L';
        break;
      }
      case 'L':
      case 'l': {
        const isRel = cmd === 'l';
        while (hasNum()) {
          cx = nextNum() + (isRel ? cx : 0);
          cy = nextNum() + (isRel ? cy : 0);
          current.push([cx, cy]);
        }
        lastCmd = cmd;
        break;
      }
      case 'H':
      case 'h': {
        const isRel = cmd === 'h';
        while (hasNum()) {
          cx = nextNum() + (isRel ? cx : 0);
          current.push([cx, cy]);
        }
        lastCmd = cmd;
        break;
      }
      case 'V':
      case 'v': {
        const isRel = cmd === 'v';
        while (hasNum()) {
          cy = nextNum() + (isRel ? cy : 0);
          current.push([cx, cy]);
        }
        lastCmd = cmd;
        break;
      }
      case 'C':
      case 'c': {
        const isRel = cmd === 'c';
        while (hasNum()) {
          const x1 = nextNum() + (isRel ? cx : 0);
          const y1 = nextNum() + (isRel ? cy : 0);
          const x2 = nextNum() + (isRel ? cx : 0);
          const y2 = nextNum() + (isRel ? cy : 0);
          const x3 = nextNum() + (isRel ? cx : 0);
          const y3 = nextNum() + (isRel ? cy : 0);
          current.push(...flattenCubic(cx, cy, x1, y1, x2, y2, x3, y3));
          lastCtrlX = x2;
          lastCtrlY = y2;
          cx = x3;
          cy = y3;
          lastCmd = cmd;
        }
        break;
      }
      case 'S':
      case 's': {
        const isRel = cmd === 's';
        while (hasNum()) {
          const reflect = /[CcSs]/.test(lastCmd);
          const x1 = reflect ? 2 * cx - lastCtrlX : cx;
          const y1 = reflect ? 2 * cy - lastCtrlY : cy;
          const x2 = nextNum() + (isRel ? cx : 0);
          const y2 = nextNum() + (isRel ? cy : 0);
          const x3 = nextNum() + (isRel ? cx : 0);
          const y3 = nextNum() + (isRel ? cy : 0);
          current.push(...flattenCubic(cx, cy, x1, y1, x2, y2, x3, y3));
          lastCtrlX = x2;
          lastCtrlY = y2;
          cx = x3;
          cy = y3;
          lastCmd = cmd;
        }
        break;
      }
      case 'Z':
      case 'z': {
        cx = sx;
        cy = sy;
        flushSubpath();
        lastCmd = cmd;
        cmd = '';
        break;
      }
      default:
        cmd = '';
        break;
    }
  }
  flushSubpath();
  return polygons;
}

/**
 * Rasterizes parsed SVG paths into an RGBA Buffer of `size x size` using 4x4 supersampling
 * and exact nonzero winding rule scanline coverage.
 */
function rasterizeSvg(svgText, size) {
  const vbMatch = svgText.match(/viewBox="([^"]+)"/);
  const [vbX, vbY, vbW, vbH] = vbMatch
    ? vbMatch[1].trim().split(/[\s,]+/).map(Number)
    : [0, 0, 1024, 1024];

  const pathRegex = /<path\b[^>]*>/g;
  const shapes = [];
  let match;
  while ((match = pathRegex.exec(svgText)) !== null) {
    const tag = match[0];
    const dMatch = tag.match(/\bd="([^"]+)"/);
    const fillMatch = tag.match(/\bfill="([^"]+)"/);
    if (!dMatch || !fillMatch || fillMatch[1] === 'none') continue;
    const color = parseHexColor(fillMatch[1]);
    const polygons = parsePathToPolygons(dMatch[1]);
    shapes.push({ color, polygons });
  }

  const ss = 4;
  const hiSize = size * ss;
  const scaleX = hiSize / vbW;
  const scaleY = hiSize / vbH;

  // Pre-build scaled edges per shape
  const shapeEdges = shapes.map((shape) => {
    const edges = [];
    for (const poly of shape.polygons) {
      const n = poly.length;
      for (let i = 0; i < n; i++) {
        const p0 = poly[i];
        const p1 = poly[(i + 1) % n];
        const x0 = (p0[0] - vbX) * scaleX;
        const y0 = (p0[1] - vbY) * scaleY;
        const x1 = (p1[0] - vbX) * scaleX;
        const y1 = (p1[1] - vbY) * scaleY;
        if (Math.abs(y1 - y0) < 1e-6) continue;
        const dir = y1 > y0 ? 1 : -1;
        const yMin = dir > 0 ? y0 : y1;
        const yMax = dir > 0 ? y1 : y0;
        const xStart = dir > 0 ? x0 : x1;
        const invSlope = (x1 - x0) / (y1 - y0);
        edges.push({ yMin, yMax, xStart, invSlope, dir });
      }
    }
    return { color: shape.color, edges };
  });

  // High-res RGBA framebuffer (premultiplied-friendly standard RGBA)
  const hi = new Uint8Array(hiSize * hiSize * 4);

  for (const { color, edges } of shapeEdges) {
    const [sr, sg, sb, sa] = color;
    const alphaF = sa / 255;

    for (let y = 0; y < hiSize; y++) {
      const scanY = y + 0.5;
      const crossings = [];
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        if (scanY >= e.yMin && scanY < e.yMax) {
          const x = e.xStart + (scanY - e.yMin) * e.invSlope;
          crossings.push({ x, dir: e.dir });
        }
      }
      if (crossings.length === 0) continue;
      crossings.sort((a, b) => a.x - b.x);

      let winding = 0;
      const rowOffset = y * hiSize * 4;
      for (let i = 0; i < crossings.length - 1; i++) {
        winding += crossings[i].dir;
        if (winding !== 0) {
          const xStart = Math.max(0, Math.floor(crossings[i].x + 0.5));
          const xEnd = Math.min(hiSize, Math.floor(crossings[i + 1].x + 0.5));
          for (let x = xStart; x < xEnd; x++) {
            const idx = rowOffset + x * 4;
            if (sa === 255) {
              hi[idx] = sr;
              hi[idx + 1] = sg;
              hi[idx + 2] = sb;
              hi[idx + 3] = 255;
            } else {
              const da = hi[idx + 3] / 255;
              const outA = alphaF + da * (1 - alphaF);
              if (outA > 0) {
                hi[idx] = Math.round((sr * alphaF + hi[idx] * da * (1 - alphaF)) / outA);
                hi[idx + 1] = Math.round((sg * alphaF + hi[idx + 1] * da * (1 - alphaF)) / outA);
                hi[idx + 2] = Math.round((sb * alphaF + hi[idx + 2] * da * (1 - alphaF)) / outA);
                hi[idx + 3] = Math.round(outA * 255);
              }
            }
          }
        }
      }
    }
  }

  // Downsample 4x4 supersampled grid to `size x size` with premultiplied alpha averaging
  const out = Buffer.alloc(size * size * 4);
  const samples = ss * ss;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let dy = 0; dy < ss; dy++) {
        const sy = y * ss + dy;
        for (let dx = 0; dx < ss; dx++) {
          const sx = x * ss + dx;
          const idx = (sy * hiSize + sx) * 4;
          const pa = hi[idx + 3];
          r += hi[idx] * pa;
          g += hi[idx + 1] * pa;
          b += hi[idx + 2] * pa;
          a += pa;
        }
      }
      const outIdx = (y * size + x) * 4;
      const avgA = Math.round(a / samples);
      out[outIdx + 3] = avgA;
      if (a > 0) {
        out[outIdx] = Math.round(r / a);
        out[outIdx + 1] = Math.round(g / a);
        out[outIdx + 2] = Math.round(b / a);
      }
    }
  }

  return out;
}

function main() {
  if (!fs.existsSync(INPUT_SVG)) {
    console.error(`[obox:icons] Missing source SVG: ${INPUT_SVG}`);
    process.exit(1);
  }

  const svgText = fs.readFileSync(INPUT_SVG, 'utf-8');

  const rgba512 = rasterizeSvg(svgText, 512);
  const png512 = encodeRgbaToPng(512, 512, rgba512);

  const rgba64 = rasterizeSvg(svgText, 64);
  const png64 = encodeRgbaToPng(64, 64, rgba64);

  fs.mkdirSync(path.dirname(OUT_ICON_PNG), { recursive: true });
  fs.mkdirSync(path.dirname(OUT_RENDERER_PNG), { recursive: true });

  fs.writeFileSync(OUT_ICON_PNG, png512);
  fs.writeFileSync(OUT_RENDERER_PNG, png512);
  fs.writeFileSync(OUT_TRAY_PNG, png64);

  console.log(
    `[obox:icons] Rasterized resources/icon.svg -> resources/icon.png (${(png512.length / 1024).toFixed(1)} KB), resources/tray-icon.png (${(png64.length / 1024).toFixed(1)} KB), src/assets/images/obox_icon.png`,
  );
}

main();
