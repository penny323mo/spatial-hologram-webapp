import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Inject the exact list of built files, their content hashes and the build version into dist/sw.js. */
function precacheManifest(): Plugin {
  let outDir = 'dist';
  return {
    name: 'precache-manifest',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    closeBundle() {
      const files: string[] = [];
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f);
          if (statSync(p).isDirectory()) walk(p);
          else files.push(relative(outDir, p).split('\\').join('/'));
        }
      };
      walk(outDir);
      // optional characters (3 – 5 MB each) are cached on first use by the service worker, not precached
      const list = files.filter((f) => f !== 'sw.js' && !f.endsWith('.map') && f !== '.nojekyll' && !f.startsWith('characters/extra/')).sort();
      const hash = createHash('sha256');
      const hashes: Record<string, string> = {}; // per file: an update re-uses what did not change, and checks what it downloads
      for (const f of list) {
        const body = readFileSync(join(outDir, f));
        hash.update(f).update(body);
        hashes[f] = createHash('sha256').update(body).digest('hex').slice(0, 32);
      }
      hashes['./'] = hashes['index.html'];
      const version = hash.digest('hex').slice(0, 12);
      const swPath = join(outDir, 'sw.js');
      const sw = readFileSync(swPath, 'utf8')
        .replace('__PRECACHE_MANIFEST__', JSON.stringify(['./', ...list]))
        .replace('__PRECACHE_HASHES__', JSON.stringify(hashes))
        .replace('__BUILD_VERSION__', version);
      if (/__(PRECACHE_MANIFEST|PRECACHE_HASHES|BUILD_VERSION)__/.test(sw)) throw new Error('sw.js placeholder injection failed');
      writeFileSync(swPath, sw);
      writeFileSync(join(outDir, 'build-info.json'), JSON.stringify({ version, sha: BUILD_SHA, files: list.length, builtAt: new Date().toISOString() }, null, 2));
      console.log(`[precache] ${list.length} files, version ${version}`);
    },
  };
}

const BUILD_SHA = process.env.GITHUB_SHA ?? (() => {
  try {
    return execSync('git rev-parse HEAD').toString().trim();
  } catch {
    return 'unknown';
  }
})();

export default defineConfig(({ command, isPreview }) => ({
  define: { __BUILD_SHA__: JSON.stringify(BUILD_SHA), __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  base: command === 'build' || isPreview ? (process.env.BASE_PATH ?? '/spatial-hologram-webapp/') : '/',
  build: {
    target: 'es2022',
    // Directive 06: keep BOTH backdrop-filter forms — the es2022-derived CSS target emitted only the -webkit- one,
    // so Chromium-based browsers drew the translucent panels without any blur
    cssTarget: ['chrome111', 'edge111', 'firefox115', 'safari16.4', 'ios16.4'],
    sourcemap: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three';
          if (id.includes('@pixiv/three-vrm')) return 'vrm';
        },
      },
    },
  },
  plugins: [precacheManifest()],
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000, // the solver sweeps take 1 – 2 s here and up to 5 s on a busy CI machine (vitest's default limit)
  },
}));
