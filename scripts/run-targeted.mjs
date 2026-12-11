#!/usr/bin/env node
/**
 * G1 — fail-closed runner for the manual `targeted` CI mode (docs/TEST_PLAN.md § G1).
 *
 *   node scripts/run-targeted.mjs '<playwright arguments>' [--dry-run]
 *
 * Refuses (exit 2) — never falls back to the whole suite:
 *   · empty / missing arguments, unbalanced quotes
 *   · no filter: needs ≥ 1 existing spec file (tests/e2e/x.spec.ts[:line]) or a non-empty --grep
 *   · a positional that is not an existing spec file (Playwright would treat it as a path regex)
 *   · an option outside the allow-list (e.g. --config, --shard, --pass-with-no-tests)
 *   · a selection that lists 0 tests, or as many tests as the whole suite for the same projects
 * Quoted arguments keep their spaces: --grep "AC-07: eye contact" is ONE argument, passed without a shell.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export function shellWords(s) {
  const out = [];
  let cur = '';
  let quote = '';
  let any = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = '';
      else if (c === '\\' && quote === '"' && i + 1 < s.length) cur += s[++i];
      else cur += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      any = true;
    } else if (c === '\\' && i + 1 < s.length) {
      cur += s[++i];
      any = true;
    } else if (/\s/.test(c)) {
      if (any || cur) out.push(cur);
      cur = '';
      any = false;
    } else {
      cur += c;
      any = true;
    }
  }
  if (quote) throw new Error('unbalanced quote');
  if (any || cur) out.push(cur);
  return out;
}

const WITH_VALUE = new Set(['--project', '--grep', '-g', '--grep-invert', '--workers', '-j', '--retries', '--repeat-each', '--reporter', '--max-failures', '--timeout']);
const FLAGS = new Set(['-x', '--headed', '--trace=on']);

/** @returns {{ args: string[], projects: string[] }} — throws with the reason when refused */
export function validate(raw) {
  if (!raw || !raw.trim()) throw new Error('no test arguments given (targeted mode never runs the whole suite)');
  const words = shellWords(raw);
  const args = [];
  const projects = [];
  let specs = 0;
  let grep = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.startsWith('-')) {
      const [name, inline] = w.includes('=') ? [w.slice(0, w.indexOf('=')), w.slice(w.indexOf('=') + 1)] : [w, undefined];
      if (FLAGS.has(w)) { args.push(w); continue; }
      if (!WITH_VALUE.has(name)) throw new Error(`option not allowed in targeted mode: ${name}`);
      const v = inline ?? words[++i];
      if (v === undefined || v === '' || (inline === undefined && v.startsWith('-'))) throw new Error(`${name} needs a value`);
      if (name === '--grep' || name === '-g') grep++;
      if (name === '--project') projects.push(v);
      args.push(`${name}=${v}`);
    } else {
      const file = w.replace(/:\d+(:\d+)?$/, '');
      if (!/^tests\/e2e\/[\w.-]+\.spec\.ts$/.test(file) || !existsSync(file)) throw new Error(`not an existing spec file: ${w}`);
      specs++;
      args.push(w);
    }
  }
  if (!specs && !grep) throw new Error('no test filter: name ≥ 1 spec file or a --grep (targeted mode never runs the whole suite)');
  return { args, projects };
}

function listed(args) {
  const r = spawnSync('npx', ['playwright', 'test', ...args, '--list'], { encoding: 'utf8' });
  const m = /Total: (\d+) tests? in/.exec(r.stdout ?? '');
  return m ? Number(m[1]) : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dry = process.argv.includes('--dry-run');
  const raw = process.argv.slice(2).filter((a) => a !== '--dry-run')[0] ?? '';
  let v;
  try {
    v = validate(raw);
  } catch (e) {
    console.error(`REFUSED: ${e.message}`);
    process.exit(2);
  }
  const n = listed(v.args);
  const all = listed(v.projects.map((p) => `--project=${p}`));
  console.log(`targeted: npx playwright test ${JSON.stringify(v.args)} → ${n} test(s) of ${all} for the same projects`);
  if (n === 0) { console.error('REFUSED: the selection lists no tests'); process.exit(2); }
  if (n >= all) { console.error('REFUSED: the selection is the whole suite — Full Regression is release-full only'); process.exit(2); }
  if (dry) process.exit(0);
  const r = spawnSync('npx', ['playwright', 'test', ...v.args], { stdio: 'inherit', env: { ...process.env, CI: '1' } });
  process.exit(r.status ?? 1);
}
