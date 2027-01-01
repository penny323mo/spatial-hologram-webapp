#!/usr/bin/env node
/**
 * Upgrade U1 — smaller character downloads (reproducible, no extra dependencies).
 *
 *   node tools/compress-character-textures.mjs          # after tools/prep-characters.mjs; WebP images are left alone
 *
 * Re-encodes the PNG textures inside public/characters/**.vrm as WebP (glTF EXT_texture_webp, read by three.js itself):
 *  - opaque colour textures: lossy, at the first quality of QUALITIES that reaches MIN_DB, else lossless;
 *  - normal maps, masks, outline / shift maps and everything with transparency: lossless, kept only when every decoded
 *    RGBA value is identical (also under alpha 0), else the PNG stays;
 *  - whatever is not smaller stays PNG. Same pixel size, same image and texture numbers.
 * Meshes, skins, morph targets, spring bones and the VRM data are copied: the tool stops if one byte of them changes.
 * Encoding runs in the bundled Playwright Chromium (canvas). Licences: docs/ASSETS.md.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPORT = join(ROOT, 'docs/evidence/u1/characters.json');
const FILES = ['seed-san', 'extra/mint', 'extra/sendagaya-shino', 'extra/vivi', 'extra/vita', 'extra/darkness-shibu'];
const QUALITIES = [0.95, 0.97, 0.99];
const MIN_DB = 40; // PSNR over RGB
const DATA_MAP = /normal|bump|outline|shift|mask/i; // numbers, not colours
const EXT = 'EXT_texture_webp';

const readGlb = (buf) => {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  const n = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + n).toString('utf8'));
  const bin = buf.subarray(28 + n, 28 + n + buf.readUInt32LE(20 + n));
  return { json, views: json.bufferViews.map((v) => Buffer.from(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength))) };
};
const pad4 = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
const chunk = (type, body) => {
  const h = Buffer.alloc(8);
  h.writeUInt32LE(body.length, 0);
  h.writeUInt32LE(type, 4);
  return Buffer.concat([h, body]);
};
const writeGlb = (json, views) => {
  let off = 0;
  const bin = Buffer.concat(views.map((v, i) => {
    json.bufferViews[i].byteOffset = off;
    json.bufferViews[i].byteLength = v.length;
    const p = pad4(v, 0);
    off += p.length;
    return p;
  }));
  json.buffers = [{ byteLength: off }];
  const body = Buffer.concat([chunk(0x4e4f534a, pad4(Buffer.from(JSON.stringify(json), 'utf8'), 0x20)), chunk(0x004e4942, bin)]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([head, body]);
};
/** the picture chunk alone: no colour profile, so every browser hands over the same stored values */
const plainWebp = (b) => {
  for (let o = 12; o < b.length; ) {
    const type = b.toString('latin1', o, o + 4), n = b.readUInt32LE(o + 4), end = o + 8 + n + (n % 2);
    if (type === 'VP8 ' || type === 'VP8L') {
      const head = Buffer.from('RIFF0000WEBP', 'latin1');
      head.writeUInt32LE(4 + end - o, 4);
      return Buffer.concat([head, b.subarray(o, end)]);
    }
    if (type === 'ALPH') throw new Error('separate alpha plane: not expected here');
    o = end;
  }
  throw new Error('no picture in the WebP file');
};
/** everything that is not an image: geometry, skins, morphs … and the glTF / VRM description without the image plumbing */
const restHash = ({ json, views }) => {
  const img = new Set(json.images.map((i) => i.bufferView));
  const h = createHash('sha256');
  views.forEach((v, i) => img.has(i) || h.update(`${i}:`).update(v));
  const j = structuredClone(json);
  for (const k of ['images', 'textures', 'buffers', 'bufferViews', 'extensionsUsed', 'extensionsRequired', 'asset']) delete j[k];
  return h.update(JSON.stringify(j)).digest('hex').slice(0, 16);
};
/** image number → how the materials use it */
const uses = (json) => {
  const out = json.images.map(() => new Set());
  const add = (t, key) => {
    const x = json.textures[t];
    const i = x?.extensions?.[EXT]?.source ?? x?.source;
    if (i !== undefined) out[i].add(key);
  };
  const walk = (o) => {
    for (const [k, v] of Object.entries(o ?? {})) {
      if (!v || typeof v !== 'object') continue;
      if (k.endsWith('Texture') && 'index' in v) add(v.index, k);
      else walk(v);
    }
  };
  json.materials.forEach(walk);
  for (const m of json.extensions?.VRM?.materialProperties ?? []) for (const [k, t] of Object.entries(m.textureProperties ?? {})) add(t, k);
  return out;
};

const browser = await chromium.launch();
const page = await browser.newPage();
await page.addScriptTag({ content: `
  const bitmap = async (b64, mime) => createImageBitmap(await (await fetch('data:' + mime + ';base64,' + b64)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const b64 = async (blob) => { const u = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let o = 0; o < u.length; o += 32768) s += String.fromCharCode(...u.subarray(o, o + 32768)); return btoa(s); };
  /** a WebGL canvas keeps colours that are not multiplied by alpha (a 2-D canvas loses them) */
  const upload = async (data, mime) => {
    const bmp = await bitmap(data, mime), c = new OffscreenCanvas(bmp.width, bmp.height);
    const g = c.getContext('webgl2', { premultipliedAlpha: false, alpha: true, antialias: false, preserveDrawingBuffer: true });
    g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL, g.NONE);
    g.bindTexture(g.TEXTURE_2D, g.createTexture());
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, bmp);
    g.bindFramebuffer(g.READ_FRAMEBUFFER, g.createFramebuffer());
    g.framebufferTexture2D(g.READ_FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, g.getParameter(g.TEXTURE_BINDING_2D), 0);
    const px = new Uint8Array(bmp.width * bmp.height * 4);
    g.readPixels(0, 0, bmp.width, bmp.height, g.RGBA, g.UNSIGNED_BYTE, px);
    g.blitFramebuffer(0, 0, bmp.width, bmp.height, 0, bmp.height, bmp.width, 0, g.COLOR_BUFFER_BIT, g.NEAREST);
    return { c, g, px, w: bmp.width, h: bmp.height };
  };
  const free = (u) => u.g.getExtension('WEBGL_lose_context').loseContext();
  window.encode = async (data, mime, q) => { const u = await upload(data, mime); const r = await b64(await u.c.convertToBlob({ type: 'image/webp', quality: q })); let opaque = true; for (let i = 3; i < u.px.length && opaque; i += 4) opaque = u.px[i] === 255; free(u); return { data: r, opaque, w: u.w, h: u.h }; };
  window.compare = async (a, am, b, bm) => { const x = await upload(a, am), y = await upload(b, bm); let differ = x.px.length === y.px.length ? 0 : -1, sum = 0; for (let i = 0; i < x.px.length; i++) { const d = x.px[i] - y.px[i]; if (d) { differ++; sum += d * d; } } free(x); free(y); return { differ, db: sum ? 10 * Math.log10(65025 * x.px.length * 0.75 / sum) : null }; };
` });
const encode = async (src, mime, q) => {
  const r = await page.evaluate(([d, m, k]) => window.encode(d, m, k), [src.toString('base64'), mime, q]);
  const body = plainWebp(Buffer.from(r.data, 'base64'));
  const c = await page.evaluate(([a, am, b]) => window.compare(a, am, b, 'image/webp'), [src.toString('base64'), mime, body.toString('base64')]);
  return { ...r, body, ...c, q };
};

const report = [];
for (const id of FILES) {
  const path = join(ROOT, 'public/characters', `${id}.vrm`);
  const raw = readFileSync(path);
  const glb = readGlb(raw);
  const { json, views } = glb;
  const before = restHash(glb);
  const use = uses(json);
  const images = [];
  for (let i = 0; i < json.images.length; i++) {
    const im = json.images[i];
    if (im.mimeType !== 'image/png') continue;
    const src = views[im.bufferView];
    const exact = await encode(src, 'image/png', 1); // quality 1 = lossless in Chromium
    const colour = exact.opaque && ![...use[i]].some((u) => DATA_MAP.test(u));
    let best = null;
    if (colour) for (const q of QUALITIES) if (!best) {
      const e = await encode(src, 'image/png', q);
      if (e.db === null || e.db >= MIN_DB) best = e;
    }
    if (exact.differ === 0 && (!best || exact.body.length < best.body.length)) best = exact;
    const kept = !best || best.body.length >= src.length;
    images.push({ image: i, size: `${exact.w}x${exact.h}`, use: [...use[i]].sort(), bytesIn: src.length, bytesOut: kept ? src.length : best.body.length, how: kept ? 'png kept' : best.differ === 0 ? 'webp, identical pixels' : `webp q${best.q}, ${best.db.toFixed(1)} dB` });
    if (kept) continue;
    views[im.bufferView] = best.body;
    im.mimeType = 'image/webp';
    for (const t of json.textures) if (t.source === i) {
      delete t.source;
      t.extensions = { ...t.extensions, [EXT]: { source: i } };
    }
  }
  if (!images.some((x) => x.how !== 'png kept')) {
    console.log(`${id}: nothing to do`);
    continue;
  }
  for (const k of ['extensionsUsed', 'extensionsRequired']) json[k] = [...new Set([...(json[k] ?? []), EXT])];
  const out = writeGlb(json, views);
  const after = restHash(readGlb(out));
  if (after !== before) throw new Error(`${id}: something other than a texture changed (${before} → ${after})`);
  writeFileSync(path, out);
  const mb = (b) => +(gzipSync(b).length / 1e6).toFixed(1);
  report.push({ id, bytesIn: raw.length, bytesOut: out.length, downloadMbIn: mb(raw), downloadMbOut: mb(out), restSha256: after, images });
  console.log(`${id}: file ${raw.length} → ${out.length}, download ${mb(raw)} → ${mb(out)} MB, everything else identical (${after})`);
}
await browser.close();
if (report.length) {
  mkdirSync(dirname(REPORT), { recursive: true });
  const old = existsSync(REPORT) ? JSON.parse(readFileSync(REPORT, 'utf8')) : []; // the other characters keep their record
  const all = [...old.map((o) => report.find((r) => r.id === o.id) ?? o), ...report.filter((r) => !old.some((o) => o.id === r.id))];
  writeFileSync(REPORT, `${JSON.stringify(all, null, 1)}\n`);
}
