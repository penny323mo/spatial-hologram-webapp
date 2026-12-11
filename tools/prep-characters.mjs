#!/usr/bin/env node
/**
 * Directive 05 — built-in character preparation (reproducible, no extra dependencies).
 *
 *   node tools/prep-characters.mjs <dir with the original .vrm files>
 *
 * For every entry of CAST: reads the original VRM 0.x (GLB), then
 *  - scales every texture down to at most MAX px (the miniature character is ~6 cm tall on the phone;
 *    2048 px textures only cost download size and GPU memory),
 *  - optionally recolours named materials (hue shift, e.g. the twin-tail idol's teal hair),
 *  - shrinks the embedded thumbnail,
 *  - keeps meshes, skins, morph targets, spring bones and the VRM extension unchanged,
 * and writes public/characters/extra/<id>.vrm. Image processing runs in the bundled Playwright
 * Chromium (canvas), so nothing is installed. Licences: docs/ASSETS.md.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public/characters/extra');
const MAX = 1024;

/** recolour: materials whose name matches → their main / shade / emission textures and colour factors */
const CAST = [
  { id: 'sendagaya-shino', src: 'Sendagaya_Shino.vrm' },
  { id: 'vivi', src: 'Vivi.vrm' },
  { id: 'vita', src: 'Vita.vrm' },
  { id: 'darkness-shibu', src: 'Darkness_Shibu.vrm' },
  {
    // original twin-tail idol: AvatarSample_B with teal hair and eyes (modification is allowed by the
    // VRoid sample-model conditions; the result is not presented as the original sample or as any
    // existing character)
    id: 'mint',
    src: 'AvatarSample_B.vrm',
    title: 'Mint (modified AvatarSample_B)',
    recolor: [
      { match: /_HAIR_/, hue: 174, sat: 1.25, light: 0.0 },
      { match: /EyeIris/, hue: 178, sat: 1.15, light: 0.0 },
    ],
  },
];

function readGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binStart);
  const bin = buf.subarray(binStart + 8, binStart + 8 + binLen);
  return { json, bin };
}

function writeGlb(json, views) {
  // rebuild the single binary buffer: every bufferView in order, 4-byte aligned
  const parts = [];
  let off = 0;
  json.bufferViews.forEach((bv, i) => {
    const data = views[i];
    const pad = (4 - (off % 4)) % 4;
    if (pad) parts.push(Buffer.alloc(pad)), (off += pad);
    bv.byteOffset = off;
    bv.byteLength = data.length;
    parts.push(data);
    off += data.length;
  });
  const binPad = (4 - (off % 4)) % 4;
  if (binPad) parts.push(Buffer.alloc(binPad)), (off += binPad);
  json.buffers = [{ byteLength: off }];
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  const jsPad = (4 - (js.length % 4)) % 4;
  js = Buffer.concat([js, Buffer.alloc(jsPad, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + js.length + 8 + off, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(js.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(off, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jh, js, bh, ...parts]);
}

const hueShiftRgb = (rgb, hue, sat) => {
  // colour factors: same HSL shift as the textures
  const [r, g, b] = rgb;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  let s = mx === mn ? 0 : l > 0.5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
  s = Math.min(1, s * sat);
  const h = hue / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
};

async function main() {
  const srcDir = process.argv[2];
  if (!srcDir) throw new Error('usage: node tools/prep-characters.mjs <dir with original .vrm files>');
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<canvas></canvas>');
  const report = [];
  for (const c of CAST) {
    const raw = readFileSync(join(srcDir, c.src));
    const { json, bin } = readGlb(raw);
    const views = json.bufferViews.map((bv) => Buffer.from(bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength)));
    const vrm = json.extensions?.VRM;
    if (!vrm) throw new Error(`${c.src}: not VRM 0.x`);
    // which images get recoloured (main / shade / emission textures of matching materials; never normals)
    const recolorOf = new Map();
    for (const rc of c.recolor ?? []) {
      for (const mp of vrm.materialProperties) {
        if (!rc.match.test(mp.name)) continue;
        for (const key of ['_MainTex', '_ShadeTexture', '_EmissionMap']) {
          const t = mp.textureProperties?.[key];
          if (t === undefined) continue;
          const img = json.textures[t].source;
          if (!/_nml|Shader_None/.test(json.images[img].name ?? '')) recolorOf.set(img, rc);
        }
        for (const key of ['_Color', '_ShadeColor']) {
          const v = mp.vectorProperties?.[key];
          if (v && (v[0] !== v[1] || v[1] !== v[2])) mp.vectorProperties[key] = [...hueShiftRgb(v, rc.hue, rc.sat), v[3]];
        }
      }
    }
    const thumbImg = vrm.meta?.texture >= 0 ? json.textures[vrm.meta.texture]?.source : -1;
    let texBytesIn = 0, texBytesOut = 0, maxIn = 0;
    for (let i = 0; i < json.images.length; i++) {
      const im = json.images[i];
      const bvI = im.bufferView;
      const data = views[bvI];
      texBytesIn += data.length;
      const rc = recolorOf.get(i) ?? null;
      const limit = i === thumbImg ? 256 : MAX;
      const res = await page.evaluate(async ({ b64, mime, limit, rc }) => {
        const blob = await (await fetch(`data:${mime};base64,${b64}`)).blob();
        const bmp = await createImageBitmap(blob);
        const k = Math.min(1, limit / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
        if (k === 1 && !rc) return { w0: bmp.width, keep: true };
        const cv = new OffscreenCanvas(w, h);
        const ctx = cv.getContext('2d', { colorSpace: 'srgb' });
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bmp, 0, 0, w, h);
        if (rc) {
          const d = ctx.getImageData(0, 0, w, h);
          const a = d.data;
          const H = rc.hue / 360;
          for (let p = 0; p < a.length; p += 4) {
            const r = a[p] / 255, g = a[p + 1] / 255, bb = a[p + 2] / 255;
            const mx = Math.max(r, g, bb), mn = Math.min(r, g, bb);
            const l = Math.min(1, (mx + mn) / 2 + rc.light);
            let s = mx === mn ? 0 : (mx + mn) / 2 > 0.5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
            s = Math.min(1, s * rc.sat);
            const q = l < 0.5 ? l * (1 + s) : l + s - l * s, pp = 2 * l - q;
            const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? pp + (q - pp) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? pp + (q - pp) * (2 / 3 - t) * 6 : pp; };
            a[p] = f(H + 1 / 3) * 255;
            a[p + 1] = f(H) * 255;
            a[p + 2] = f(H - 1 / 3) * 255;
          }
          ctx.putImageData(d, 0, 0);
        }
        const out = await cv.convertToBlob({ type: 'image/png' });
        const buf = new Uint8Array(await out.arrayBuffer());
        let s = '';
        for (let o = 0; o < buf.length; o += 0x8000) s += String.fromCharCode(...buf.subarray(o, o + 0x8000));
        return { w0: bmp.width, w, b64: btoa(s) };
      }, { b64: data.toString('base64'), mime: im.mimeType, limit, rc });
      maxIn = Math.max(maxIn, res.w0);
      if (!res.keep) {
        views[bvI] = Buffer.from(res.b64, 'base64');
        im.mimeType = 'image/png';
      }
      texBytesOut += views[bvI].length;
    }
    if (c.title) vrm.meta.title = c.title;
    json.asset.generator = `${json.asset.generator ?? ''} + spatial-hologram tools/prep-characters.mjs`.trim();
    const out = writeGlb(json, views);
    writeFileSync(join(OUT, `${c.id}.vrm`), out);
    const tris = json.meshes.reduce((n, m) => n + m.primitives.reduce((k, p) => k + (p.indices !== undefined ? json.accessors[p.indices].count / 3 : 0), 0), 0);
    report.push({
      id: c.id, src: c.src, srcSha256: createHash('sha256').update(raw).digest('hex').slice(0, 16),
      bytesIn: raw.length, bytesOut: out.length, triangles: tris, materials: json.materials.length,
      images: json.images.length, maxTextureIn: maxIn, maxTextureOut: Math.min(maxIn, MAX),
      textureBytesIn: texBytesIn, textureBytesOut: texBytesOut, licence: vrm.meta.licenseName,
    });
    console.log(`${c.id}: ${(raw.length / 1e6).toFixed(1)} MB → ${(out.length / 1e6).toFixed(1)} MB, ${tris} tris, ${json.materials.length} materials`);
  }
  await browser.close();
  writeFileSync(join(ROOT, 'docs/evidence/d05/characters.json'), JSON.stringify(report, null, 2) + '\n');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
