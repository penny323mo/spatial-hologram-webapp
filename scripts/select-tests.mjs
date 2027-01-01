#!/usr/bin/env node
/**
 * G1 (revised) — changed-file test selection. docs/TEST_PLAN.md § G1 holds the table this mirrors.
 *
 *   node scripts/select-tests.mjs --base origin/main          # plan for the diff base...HEAD (dry run)
 *   node scripts/select-tests.mjs --files src/ui/app-ui.ts …  # plan for an explicit list (dry run)
 *   add --exec to run the plan (CI); the plan is also written to $GITHUB_STEP_SUMMARY when set
 *
 * Never selects the full suite: Full Regression is a separate, manual, Owner-requested workflow input.
 * Thresholds live in the tests and are not touched here.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const CHROMIUM = ['--project=duo-chromium'];
const BOTH = ['--project=duo-chromium', '--project=duo-webkit'];
const SMOKE = { name: 'smoke', args: ['tests/e2e/boot.spec.ts', 'tests/e2e/d05-experience.spec.ts', ...CHROMIUM, '--grep', 'boots, renders|manifest and service worker|U1:'] };
const OBS = (grep) => ({ name: `observer: ${grep}`, args: ['tests/e2e/virtual-observer.spec.ts', ...CHROMIUM, '--grep', grep] });
const OBS_GEOMETRY = OBS('reconstruction matches|fault injection: every|decorated consumer stage');
/** D07 R37: the deterministic consumer regression (cold start, camera identity, valid calibration, actual tracking
 *  mode, back to Home; R29 – R36) — Chromium + fake camera, no GPU (the D06-C GPU journeys stay local evidence runs) */
const CONSUMER = 'tests/e2e/d07-consumer.spec.ts';
/** review 2026-12-22: the stored calibration, the shared character, recovery and the service worker (one version at a time,
 *  offline start, updates) through the built app — Chromium. pwa-upgrade.spec.ts is not selected: it needs the build of a
 *  previous release, so on CI it is always skipped, and a run with nothing but skipped tests counts as INCOMPLETE */
const INTEGRITY = 'tests/e2e/review-2026-12-22.spec.ts';
/** every consumer screen: an ordinary single-screen phone, readable text, touch targets, a plain stage for the calibration */
const SCREENS = 'tests/e2e/consumer-screens.spec.ts';
/** full camera flows (fake camera, software GL): Chromium, one at a time — two at once starve the tracking rate they check */
const LAYOUT = 'tests/e2e/d06-layout.spec.ts';
const CAMERA_FLOW = /^tests\/e2e\/(d07-consumer|d07-review\d*|review-2026-12-22|consumer-screens)\.spec\.ts$/;

/** first matching rule wins per file. level 1 = daily, 2 = core (cross-browser + Observer cases) */
const RULES = [
  { re: /^(docs\/|.*\.md$)/, level: 0, why: 'documentation' },
  { re: /^tests\/unit\//, level: 1, why: 'unit test changed', unitSelf: true },
  { re: /^tests\/evidence-root\.ts$/, level: 1, why: 'where tests write their evidence', unitSelf: true, specs: [] },
  { re: /^tests\/e2e\/fixtures\//, level: 1, why: 'stored-user fixture', specs: [], chromium: [CONSUMER, INTEGRITY] },
  { re: /^tests\/e2e\/helpers\.ts$/, level: 1, why: 'e2e helper', specs: ['tests/e2e/boot.spec.ts'], risk: 'shared e2e helper — every spec imports it; smoke only, extend by hand if the helper logic changed' },
  { re: /^tests\/e2e\/(.+\.spec\.ts)$/, level: 1, why: 'changed spec runs itself', self: true },
  // ── core (Level 2) ──
  { re: /^src\/(core|render)\//, level: 2, why: 'projection / rendering pipeline', specs: ['tests/e2e/projection.spec.ts', 'tests/e2e/viewport-scale.spec.ts', 'tests/e2e/reference-stage.spec.ts'], chromium: [SCREENS], obs: [OBS_GEOMETRY] },
  { re: /^src\/(hinge|fusion)\//, level: 2, why: 'hinge geometry', specs: ['tests/e2e/hinge-camera.spec.ts', 'tests/e2e/projection.spec.ts'], obs: [OBS('reconstruction matches|fault injection: every')] },
  { re: /^src\/(tracking|camera)\//, level: 2, why: 'camera tracking', specs: ['tests/e2e/hinge-camera.spec.ts', 'tests/e2e/robustness.spec.ts'], chromium: [CONSUMER, INTEGRITY], obs: [OBS('viewing path')] },
  { re: /^src\/(calibration|setup)\//, level: 2, why: 'calibration / setup', specs: ['tests/e2e/screen-centred-setup.spec.ts', 'tests/e2e/crease-calibration.spec.ts', 'tests/e2e/setup-hud.spec.ts'], chromium: [CONSUMER, INTEGRITY, SCREENS] },
  { re: /^src\/device\//, level: 2, why: 'device geometry / physical scale', specs: ['tests/e2e/viewport-scale.spec.ts', 'tests/e2e/ui-layout.spec.ts'], obs: [OBS('reconstruction matches')] },
  { re: /^src\/verify\//, level: 2, why: 'Virtual Observer itself', specs: [], obs: [OBS_GEOMETRY] },
  // ── daily (Level 1) ──
  { re: /^src\/world\//, level: 1, why: 'light stage / meadow / butterflies', specs: ['tests/e2e/u2-light-stage.spec.ts', 'tests/e2e/butterfly-garden.spec.ts'], chromium: [SCREENS], grep: { 'tests/e2e/d05-experience.spec.ts': 'meadow' } },
  { re: /^src\/(character\/|scenes\/(character-scenes|performance)\.ts)/, level: 1, why: 'character / motion', specs: ['tests/e2e/u1-lighter.spec.ts', 'tests/e2e/character-motion.spec.ts', 'tests/e2e/scenes.spec.ts', 'tests/e2e/perceptual-tests.spec.ts'], chromium: [CONSUMER, INTEGRITY], grep: { 'tests/e2e/d05-experience.spec.ts': 'AC-|library|一直望住我|S1' } },
  { re: /^src\/scenes\/proof-scene\.ts$/, level: 1, why: 'show stage (character, decor, rotation)', specs: ['tests/e2e/u1-lighter.spec.ts', 'tests/e2e/u2-light-stage.spec.ts', 'tests/e2e/d05-experience.spec.ts', 'tests/e2e/depth-refs.spec.ts', 'tests/e2e/butterfly-garden.spec.ts'], chromium: [SCREENS] },
  { re: /^src\/scenes\/depth-/, level: 1, why: 'depth references', specs: ['tests/e2e/depth-refs.spec.ts', 'tests/e2e/depth-scene.spec.ts', 'tests/e2e/perceptual-tests.spec.ts'] },
  { re: /^src\/scenes\//, level: 1, why: 'scenes', specs: ['tests/e2e/scenes.spec.ts', 'tests/e2e/reference-stage.spec.ts'] },
  { re: /^src\/ui\/(setup-ui|calibration-panel|onboarding)/, level: 1, why: 'setup UI', specs: ['tests/e2e/setup-hud.spec.ts', 'tests/e2e/ui-layout.spec.ts'], chromium: [CONSUMER] },
  { re: /^src\/ui\/turn-zone/, level: 1, why: 'where a finger turns the character', specs: ['tests/e2e/u2-light-stage.spec.ts'], grep: { 'tests/e2e/d05-experience.spec.ts': 'AC-0' } },
  { re: /^src\/ui\/show-controls/, level: 1, why: 'show bar', specs: ['tests/e2e/show-controls.spec.ts'], chromium: [CONSUMER], grep: { 'tests/e2e/d05-experience.spec.ts': 'U2|一直望住我' } },
  { re: /^src\/ui\//, level: 1, why: 'UI', specs: ['tests/e2e/ui-layout.spec.ts', 'tests/e2e/show-controls.spec.ts', 'tests/e2e/u2-light-stage.spec.ts'], chromium: [CONSUMER, INTEGRITY, SCREENS], grep: { 'tests/e2e/d05-experience.spec.ts': 'U2' } },
  { re: /^public\/characters\/.*\.vrm$/, level: 1, why: 'character file', specs: ['tests/e2e/u1-lighter.spec.ts', 'tests/e2e/character-motion.spec.ts'], chromium: [INTEGRITY], units: ['tests/unit/u01-lighter-characters.test.ts'] },
  { re: /^(src\/pwa\/|public\/|index\.html$)/, level: 1, why: 'PWA / shell', specs: [], chromium: [INTEGRITY] },
  { re: /^src\/diagnostics\//, level: 1, why: 'diagnostics', specs: ['tests/e2e/d042-evidence.spec.ts'], chromium: [CONSUMER] },
  { re: /^src\/perf\//, level: 1, why: 'adaptive quality', specs: [], grep: { 'tests/e2e/d05-experience.spec.ts': 'S1' } },
  { re: /^src\/(app|main)\.ts$/, level: 1, why: 'app orchestration', specs: [], chromium: [CONSUMER, INTEGRITY], grep: { 'tests/e2e/d05-experience.spec.ts': 'S1|AC-01' }, risk: 'app.ts wires every subsystem — selection covers the consumer flow only; name affected specs by hand (manual run, suite=targeted) when the change reaches projection / tracking' },
  { re: /^vite\.config\./, level: 1, why: 'build: chunks, precache list and content hashes', specs: [], chromium: [INTEGRITY] },
  { re: /^(package(-lock)?\.json|vite\.config\.|tsconfig|playwright\.config\.)/, level: 1, why: 'build / tooling', specs: [], risk: 'dependency or tooling change — build + smoke only; a library upgrade (three.js, three-vrm, MediaPipe) is a release-acceptance candidate (Owner decides)' },
  { re: /^\.github\//, level: 1, why: 'CI workflow', specs: [] },
  { re: /^(scripts|tools)\//, level: 1, why: 'repo scripts', specs: [] },
];

export function plan(files) {
  const level = { n: 0 };
  const why = new Set();
  const risks = new Set();
  const specs = { 1: new Set(), 2: new Set() };
  const greps = new Map(); // spec → Set of title patterns
  const obs = new Map();
  const chromiumOnly = new Set();
  const unit = new Set();
  let unitAll = false;
  let layout = false;
  for (const f of files) {
    const r = RULES.find((x) => x.re.test(f));
    if (!r) {
      level.n = Math.max(level.n, 1);
      risks.add(`unmapped file ${f}: build + smoke only — name affected specs by hand if it changes behaviour`);
      continue;
    }
    level.n = Math.max(level.n, r.level);
    if (r.level === 0) continue;
    why.add(`${r.why} (${f})`);
    if (r.risk) risks.add(r.risk);
    if (r.unitSelf) unit.add(f);
    else if (f.startsWith('src/')) unit.add(f);
    if (f === 'package.json' || f === 'package-lock.json' || f.startsWith('vite.config') || f.startsWith('tsconfig')) unitAll = true;
    if (f === LAYOUT) {
      layout = true;
      risks.add('d06-layout "Journey E" (character pixels under the controls, > 15 min each on software GL): NOT RUN here — run it locally');
    } else if (r.self) (CAMERA_FLOW.test(f) ? chromiumOnly : specs[1]).add(f);
    for (const u of r.units ?? []) unit.add(u);
    for (const s of r.specs ?? []) specs[r.level].add(s);
    for (const s of r.chromium ?? []) chromiumOnly.add(s);
    for (const [s, g] of Object.entries(r.grep ?? {})) (greps.get(s) ?? greps.set(s, new Set()).get(s)).add(g);
    for (const o of r.obs ?? []) obs.set(o.name, o);
  }
  if (level.n === 0) return { level: 0, why: ['documentation only'], risks: [], runs: [], unit: 'none' };
  const runs = [SMOKE];
  const whole = new Set([...specs[1], ...specs[2]]);
  if (specs[1].size) runs.push({ name: 'affected specs (L1)', args: [...specs[1], ...(level.n === 2 ? BOTH : CHROMIUM)] });
  if (specs[2].size) runs.push({ name: 'affected core specs (L2, both engines)', args: [...[...specs[2]].filter((s) => !specs[1].has(s)), ...BOTH] });
  const chrome = [...chromiumOnly].filter((s) => !whole.has(s));
  if (chrome.length) runs.push({ name: 'consumer regression (chromium, fake camera, one worker)', args: [...chrome, ...CHROMIUM, '--workers=1'] }); // full camera flows under software GL: one at a time (no CPU starvation of the tracking rate)
  for (const [s, g] of greps) if (!whole.has(s)) runs.push({ name: `affected cases in ${s.split('/').pop()}`, args: [s, ...(level.n === 2 ? BOTH : CHROMIUM), '--grep', [...g].join('|')] });
  if (layout) runs.push({ name: 'd06-layout without Journey E', args: [LAYOUT, ...CHROMIUM, '--grep-invert', 'Journey E'] });
  // one Virtual Observer run with every named case once (the groups overlap)
  const cases = new Set([...obs.values()].flatMap((o) => o.args[o.args.indexOf('--grep') + 1].split('|')));
  if (cases.size) runs.push({ name: `observer: ${[...cases].join(', ')}`, args: ['tests/e2e/virtual-observer.spec.ts', ...CHROMIUM, '--workers=1', '--grep', [...cases].join('|')] });
  return { level: level.n, why: [...why], risks: [...risks], runs: runs
    .map((r) => ({ ...r, args: r.args.filter((a) => !a.endsWith('.spec.ts') || existsSync(a)) })) // a spec not on this branch yet
    .filter((r) => r.args.some((a) => a.endsWith('.spec.ts'))), unit: unitAll ? 'all' : [...unit] };
}

/**
 * D07 R37 — skipped is not passed: every run must exit 0 AND (Playwright) have executed at least one test
 * (`stats.expected > 0` in the JSON report). results: [{ status, stats: { expected, skipped, unexpected } | null, unit? }]
 */
export function verdict(results) {
  if (results.some((r) => r.status !== 0)) return 'TARGETED_TESTS_FAILED';
  if (results.some((r) => !r.unit && !(r.stats && r.stats.expected > 0))) return 'TARGETED_TESTS_INCOMPLETE';
  return 'TARGETED_TESTS_PASSED';
}
const readStats = () => {
  try {
    return JSON.parse(readFileSync('test-results/results.json', 'utf8')).stats ?? null;
  } catch {
    return null;
  }
};

function changedSince(base) {
  return execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { encoding: 'utf8' }).split('\n').filter(Boolean);
}

const argv = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}`) {
  const exec = argv.includes('--exec');
  const bi = argv.indexOf('--base');
  const fi = argv.indexOf('--files');
  const files = fi >= 0 ? argv.slice(fi + 1).filter((a) => !a.startsWith('--')) : changedSince(bi >= 0 ? argv[bi + 1] : 'origin/main');
  const p = plan(files);
  const md = [
    `### G1 test selection — Level ${p.level}`,
    `changed files: ${files.length}`,
    ...p.why.map((w) => `- ${w}`),
    `unit: ${p.unit === 'all' ? 'all' : p.unit === 'none' || !p.unit.length ? 'none affected' : `related to ${p.unit.length} file(s)`}`,
    ...p.runs.map((r) => `- e2e **${r.name}**: \`npx playwright test ${r.args.map((a) => (a.includes(' ') || a.includes('|') ? `"${a}"` : a)).join(' ')}\``),
    ...p.risks.map((r) => `- ⚠️ ${r}`),
    'FULL_REGRESSION_NOT_RUN (G1 — Full Regression is a manual, Owner-requested release acceptance only)',
  ].join('\n');
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
  if (exec) {
    const results = [];
    const run = (cmd, args, unit = false) => {
      const t = Date.now();
      const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, CI: '1' } });
      const stats = unit ? null : readStats();
      const ran = unit ? '' : stats ? ` · ${stats.expected} passed, ${stats.skipped} skipped, ${stats.unexpected} failed` : ' · no test report';
      const line = `${r.status === 0 ? (unit || (stats && stats.expected > 0) ? 'PASS' : 'INCOMPLETE') : 'FAIL'} ${((Date.now() - t) / 1000).toFixed(0)} s${ran} — ${cmd} ${args.join(' ')}`;
      console.log(line);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
      results.push({ status: r.status, stats, unit });
    };
    if (p.unit === 'all') run('npx', ['vitest', 'run'], true);
    else if (p.unit.length) run('npx', ['vitest', 'related', '--run', ...p.unit], true);
    for (const r of p.runs) run('npx', ['playwright', 'test', ...r.args]);
    const v = verdict(results);
    console.log(v);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `**${v}** · FULL_REGRESSION_NOT_RUN\n`);
    process.exit(v === 'TARGETED_TESTS_PASSED' ? 0 : 1);
  }
}
