/** Upgrade U1 (docs/UPGRADE_U1_SPEC.md): lighter character files, and a download percentage that is true. */
import { readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../../src/app';
import { downloadProgress } from '../../src/character/character';

const file = (url: string) => `public/${url}`;
interface Gltf {
  images: { mimeType: string; bufferView: number }[];
  textures: { source?: number; extensions?: { EXT_texture_webp?: { source: number } } }[];
  extensionsUsed?: string[];
  extensionsRequired?: string[];
}
const gltf = (url: string): Gltf => {
  const b = readFileSync(file(url));
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
};

describe('U1 download percentage', () => {
  it('a compressed answer (its length counts compressed bytes) never passes 100 %', () => {
    // measured on the live site 2026-12-23: Content-Length 6 333 091 for 9 953 000 decoded bytes → the app showed 157 %
    const decoded = 9_953_000, sent = 6_333_091;
    expect(downloadProgress(decoded / 2, sent, decoded)).toBeCloseTo(0.5, 5);
    expect(downloadProgress(decoded, sent, decoded)).toBeLessThanOrEqual(1);
  });
  it('without a known size the server length is used, still at most 100 %; nothing known → 0', () => {
    expect(downloadProgress(50, 200)).toBe(0.25);
    expect(downloadProgress(300, 200)).toBeLessThanOrEqual(1);
    expect(downloadProgress(300, 0)).toBe(0);
  });
});

describe('U1 character files', () => {
  it.each(CHARACTERS.map((c) => [c.id, c] as const))('%s: the recorded sizes are those of the shipped file', (_id, c) => {
    expect(c.bytes).toBe(statSync(file(c.url)).size);
    expect(Math.abs(c.mb - gzipSync(readFileSync(file(c.url))).length / 1e6)).toBeLessThan(0.1); // what the phone downloads
  });
  it.each(CHARACTERS.map((c) => [c.id, c] as const))('%s: at most 5 MB to download', (_id, c) => {
    expect(gzipSync(readFileSync(file(c.url))).length).toBeLessThan(5e6);
  });
  it.each(CHARACTERS.map((c) => [c.id, c] as const))('%s: WebP textures are declared the way glTF asks', (_id, c) => {
    const j = gltf(c.url);
    const webp = (i: number) => j.images[i].mimeType === 'image/webp';
    expect(j.images.some((_, i) => webp(i))).toBe(true);
    expect(j.extensionsRequired).toContain('EXT_texture_webp');
    for (const t of j.textures) {
      const w = t.extensions?.EXT_texture_webp?.source;
      if (w === undefined) expect(webp(t.source!)).toBe(false);
      else {
        expect(webp(w)).toBe(true);
        expect(t.source).toBeUndefined();
      }
    }
  });
});
