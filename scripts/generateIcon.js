'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const WIDTH = 128;
const HEIGHT = 128;

// Build CRC32 table for PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function generateIcon() {
  const stride = WIDTH * 4 + 1;
  const raw = Buffer.alloc(stride * HEIGHT);

  // Pulse waveform points inside 128x128 canvas
  const pts = [
    [18, 66],
    [40, 66],
    [50, 42],
    [62, 92],
    [75, 28],
    [87, 78],
    [96, 66],
    [110, 66]
  ];

  for (let y = 0; y < HEIGHT; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0

    for (let x = 0; x < WIDTH; x += 1) {
      const idx = rowStart + 1 + x * 4;

      // Rounded rectangle mask (radius 24)
      const pad = 6;
      const r = 22;
      const cx = Math.max(pad + r, Math.min(WIDTH - 1 - pad - r, x));
      const cy = Math.max(pad + r, Math.min(HEIGHT - 1 - pad - r, y));
      const edgeDist = Math.hypot(x - cx, y - cy);

      if (edgeDist > r) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Background gradient (#0f172a -> #132238)
      let cr = 15 + Math.round((y / HEIGHT) * 8);
      let cg = 23 + Math.round((y / HEIGHT) * 14);
      let cb = 42 + Math.round((y / HEIGHT) * 18);

      // Subtle border highlight
      if (edgeDist > r - 2.2) {
        cr = 46;
        cg = 160;
        cb = 67;
      }

      // Pulse waveform distance
      let minD = 999;
      for (let i = 0; i < pts.length - 1; i += 1) {
        const d = distToSegment(x, y, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
        if (d < minD) minD = d;
      }

      if (minD < 3.6) {
        // Crisp emerald pulse stroke (#2ea043 -> #3fb950)
        cr = 63;
        cg = 205;
        cb = 96;
      } else if (minD < 7.5) {
        const glow = (7.5 - minD) / 4.0;
        cr = Math.min(255, Math.round(cr + glow * 20));
        cg = Math.min(255, Math.round(cg + glow * 90));
        cb = Math.min(255, Math.round(cb + glow * 40));
      }

      // Accent dot at peak (75, 28)
      if (Math.hypot(x - 75, y - 28) < 4.8) {
        cr = 180;
        cg = 255;
        cb = 200;
      }

      raw[idx] = cr;
      raw[idx + 1] = cg;
      raw[idx + 2] = cb;
      raw[idx + 3] = 255;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(WIDTH, 0);
  ihdr.writeUInt32BE(HEIGHT, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw);
  const png = Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);

  const outPath = path.join(__dirname, '..', 'assets', 'icon.png');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${png.length} bytes)`);
}

generateIcon();
