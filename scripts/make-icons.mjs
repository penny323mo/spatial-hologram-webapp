// Generates the PWA icons procedurally (no third-party art). Pure Node: zlib + PNG chunks.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
function png(size, maskable) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const u = x / size - 0.5, v = y / size - 0.5;
      const s = maskable ? 0.72 : 1;
      // background
      let r = 4 + 20 * (1 - Math.hypot(u, v)), g = 6 + 26 * (1 - Math.hypot(u, v)), b = 18 + 50 * (1 - Math.hypot(u, v));
      // fold: upper plane (tilted) + lower plane (floor), neon lines
      const fy = 0.1 * s, X = u / s, Y = v / s;
      const floor = Y > 0.1 && Y < 0.32 && Math.abs(X) < 0.36 - (Y - 0.1) * -0.4;
      const upper = Y < 0.1 && Y > -0.36 && Math.abs(X) < 0.36;
      if (upper) { r += 10; g += 30; b += 55; }
      if (floor) { r += 8; g += 40; b += 60; }
      const ring = Math.abs(Math.hypot(X / 1.0, (Y - 0.2) * 2.6) - 0.22);
      const glow = Math.exp(-ring * ring / 0.0004);
      r += 50 * glow; g += 220 * glow; b += 255 * glow;
      const fig = Math.hypot(X, (Y + 0.04) * 0.55) < 0.07 || Math.hypot(X, Y + 0.2) < 0.05;
      if (fig) { r = 255; g = 120; b = 230; }
      const line = Math.abs(Y - fy / s) < 0.006 && Math.abs(X) < 0.36;
      if (line) { r = 140; g = 255; b = 110; }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = Math.min(255, r); raw[o + 1] = Math.min(255, g); raw[o + 2] = Math.min(255, b); raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', png(192, false));
writeFileSync('public/icons/icon-512.png', png(512, false));
writeFileSync('public/icons/icon-512-maskable.png', png(512, true));
writeFileSync('public/icons/apple-touch-icon.png', png(180, false));
console.log('icons written');
