#!/usr/bin/env node
/**
 * Generate a multi-resolution Windows `.ico` file (`build/icon.ico`) from `resources/icon.png`
 * with zero external dependencies (pure Node.js `node:zlib` PNG decode/downsample/encode).
 *
 * Produces standard 256x256, 64x64, 48x48, 32x32, and 16x16 PNG-in-ICO entries required by
 * NSIS (`makensis`), `electron-builder`, and Windows Explorer.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const INPUT_PNG = path.join(ROOT, 'resources', 'icon.png');
const OUTPUT_ICO = path.join(ROOT, 'build', 'icon.ico');
const TARGET_SIZES = [16, 24, 32, 48, 64, 128, 256];

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// Precompute CRC32 table for PNG chunk encoding
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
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
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngToRgba(buffer) {
  if (!buffer.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('Invalid PNG signature');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const recon = Buffer.alloc(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;

    for (let x = 0; x < stride; x++) {
      const val = raw[rowIn + x];
      const a = x >= bpp ? recon[rowOut + x - bpp] : 0;
      const b = y > 0 ? recon[rowOut - stride + x] : 0;
      const c = x >= bpp && y > 0 ? recon[rowOut - stride + x - bpp] : 0;
      let out = val;
      if (filter === 1) out = (val + a) & 0xff;
      else if (filter === 2) out = (val + b) & 0xff;
      else if (filter === 3) out = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) out = (val + paethPredictor(a, b, c)) & 0xff;
      recon[rowOut + x] = out;
    }
  }

  const rgba = Buffer.alloc(width * height * 4);
  if (bpp === 4) {
    recon.copy(rgba);
  } else {
    for (let i = 0, j = 0; i < recon.length; i += 3, j += 4) {
      rgba[j] = recon[i];
      rgba[j + 1] = recon[i + 1];
      rgba[j + 2] = recon[i + 2];
      rgba[j + 3] = 255;
    }
  }
  return { width, height, rgba };
}

function resizeRgbaBox(src, dstSize) {
  const dst = Buffer.alloc(dstSize * dstSize * 4);
  const scaleX = src.width / dstSize;
  const scaleY = src.height / dstSize;

  for (let y = 0; y < dstSize; y++) {
    const y0 = Math.floor(y * scaleY);
    const y1 = Math.max(y0 + 1, Math.min(src.height, Math.ceil((y + 1) * scaleY)));
    for (let x = 0; x < dstSize; x++) {
      const x0 = Math.floor(x * scaleX);
      const x1 = Math.max(x0 + 1, Math.min(src.width, Math.ceil((x + 1) * scaleX)));

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;

      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const idx = (sy * src.width + sx) * 4;
          const alpha = src.rgba[idx + 3];
          r += src.rgba[idx] * alpha;
          g += src.rgba[idx + 1] * alpha;
          b += src.rgba[idx + 2] * alpha;
          a += alpha;
          count++;
        }
      }

      const outIdx = (y * dstSize + x) * 4;
      const avgA = Math.round(a / count);
      dst[outIdx + 3] = avgA;
      if (a > 0) {
        dst[outIdx] = Math.round(r / a);
        dst[outIdx + 1] = Math.round(g / a);
        dst[outIdx + 2] = Math.round(b / a);
      }
    }
  }
  return { width: dstSize, height: dstSize, rgba: dst };
}

function encodeRgbaToPng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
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

function encodeRgbaToBmpDib(width, height, rgba) {
  const header = Buffer.alloc(40);
  const xorSize = width * height * 4;
  const andRowStride = Math.ceil(width / 32) * 4;
  const andSize = andRowStride * height;

  header.writeUInt32LE(40, 0); // biSize (BITMAPINFOHEADER)
  header.writeInt32LE(width, 4); // biWidth
  header.writeInt32LE(height * 2, 8); // biHeight (doubled for XOR + AND mask)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount (32-bit BGRA)
  header.writeUInt32LE(0, 16); // biCompression = BI_RGB
  header.writeUInt32LE(xorSize + andSize, 20); // biSizeImage
  header.writeInt32LE(0, 24);
  header.writeInt32LE(0, 28);
  header.writeUInt32LE(0, 32);
  header.writeUInt32LE(0, 36);

  const xorMask = Buffer.alloc(xorSize);
  const andMask = Buffer.alloc(andSize);

  // ICO DIB rows are stored bottom-up in BGRA byte order
  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y;
    const dstRow = y * width * 4;
    const andRow = y * andRowStride;

    for (let x = 0; x < width; x++) {
      const srcIdx = (srcY * width + x) * 4;
      const dstIdx = dstRow + x * 4;
      const r = rgba[srcIdx];
      const g = rgba[srcIdx + 1];
      const b = rgba[srcIdx + 2];
      const a = rgba[srcIdx + 3];

      xorMask[dstIdx] = b;
      xorMask[dstIdx + 1] = g;
      xorMask[dstIdx + 2] = r;
      xorMask[dstIdx + 3] = a;

      if (a === 0) {
        andMask[andRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }

  return Buffer.concat([header, xorMask, andMask]);
}

function buildIcoFromFrames(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = ICO
  header.writeUInt16LE(frames.length, 4);

  const dirEntries = [];
  let imageOffset = 6 + frames.length * 16;

  for (const frame of frames) {
    const entry = Buffer.alloc(16);
    entry[0] = frame.size >= 256 ? 0 : frame.size; // 0 = 256px in ICO spec
    entry[1] = frame.size >= 256 ? 0 : frame.size;
    entry[2] = 0; // palette count
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(frame.data.length, 8);
    entry.writeUInt32LE(imageOffset, 12);
    dirEntries.push(entry);
    imageOffset += frame.data.length;
  }

  return Buffer.concat([header, ...dirEntries, ...frames.map((f) => f.data)]);
}

function main() {
  if (!fs.existsSync(INPUT_PNG)) {
    console.error(`[obox:ico] Missing source icon: ${INPUT_PNG}`);
    process.exit(1);
  }

  const srcBuf = fs.readFileSync(INPUT_PNG);
  const decoded = decodePngToRgba(srcBuf);
  const frames = TARGET_SIZES.map((size) => {
    const resized =
      decoded.width === size && decoded.height === size ? decoded : resizeRgbaBox(decoded, size);
    // Use classic 32-bit BGRA BMP DIB for <= 128px (required by NSIS & Windows Shell)
    // and PNG compression only for 256x256 (Vista+ standard).
    const data =
      size >= 256
        ? encodeRgbaToPng(resized.width, resized.height, resized.rgba)
        : encodeRgbaToBmpDib(resized.width, resized.height, resized.rgba);
    return { size, data };
  });

  const ico = buildIcoFromFrames(frames);
  fs.mkdirSync(path.dirname(OUTPUT_ICO), { recursive: true });
  fs.writeFileSync(OUTPUT_ICO, ico);
  console.log(
    `[obox:ico] Generated ${path.relative(ROOT, OUTPUT_ICO)} (${(ico.length / 1024).toFixed(1)} KB, DIB sizes: 16..128 + PNG 256)`,
  );
}

main();
