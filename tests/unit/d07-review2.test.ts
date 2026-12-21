/**
 * Directive 07 review round 2 (docs/DIRECTIVE_07_SPEC.md §12) — deterministic unit acceptance: R40A STEP 4 sample time
 * semantics + tracking-rate policy (capture time, phase scan, jitter, drops, time-base anomalies), R40B stability is not
 * alignment (hint text), R42 one diagnostic session per formally started show.
 * Production pieces only. New exports are looked up dynamically so the same file runs (and fails) on the Before build
 * (`1ee531b`): there the production push is `vcalTick`'s `{ t: render time, frameTs, eye }` (setup-controller.ts L367).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import * as VC from '../../src/setup/visual-calibration';
import { SpatialRecorder } from '../../src/diagnostics/spatial-report';
import { vcalStatusText } from '../../src/setup/setup-controller';
import { evidenceRoot } from '../evidence-root';

vi.mock('../../src/app', () => ({ mappingKey: () => 'unit-stub' }));

const EV_ROOT = evidenceRoot('D07_PHASE');

const PHASE = process.env.D07_PHASE ?? 'after';
const evidence: Record<string, unknown> = {};
const save = () => { mkdirSync(`${EV_ROOT}/d07/review2`, { recursive: true }); writeFileSync(`${EV_ROOT}/d07/review2/unit-${PHASE}.json`, JSON.stringify(evidence, null, 1)); };
const vc = VC as unknown as Record<string, any>;
type Sample = { t: number; frameTs: number; eye: readonly number[]; seenAt?: number; source?: string };
type Take = { ok: true; frames: number } | { ok: false; reason: string; frames: number };
/** THE production push (vcalTick): Before = render time as the sample time */
const pushOf = (rw: { frameTs: number; source?: string }, eye: readonly number[], now: number): Sample =>
  typeof vc.sightSampleOf === 'function' ? vc.sightSampleOf(rw, eye, now) : { t: now, frameTs: rw.frameTs, eye };
const P = { a: 0.012, k: 0.272 };
const EYE = [0.08, 0.25, 0.42];

/**
 * Camera frames at f Hz (capture phase φ, seeded uniform jitter, drops), each processed `latencyMs` after capture and
 * seen at the next render tick (only the NEWEST frame per tick, like rawWorld); the production push per tick; take() at
 * every ms of 1000 – 3999. `preMs`: the tracker already runs that long before the target appears (STEP 2 – 3).
 */
function scan(trackHz: number, renderHz: number, o: { phase?: number; jitterMs?: number; seed?: number; drop?: (i: number) => boolean; preMs?: number; latencyMs?: number; renderPhase?: number } = {}) {
  const s = new VC.SightSampler();
  let seed = o.seed ?? 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const period = 1000 / trackHz;
  const pre = o.preMs ?? 0;
  const frames: number[] = [];
  for (let i = 0, last = -Infinity; ; i++) {
    let c = -pre + (o.phase ?? 0.37 / period) * period + i * period;
    if (o.jitterMs) c += (rnd() * 2 - 1) * o.jitterMs;
    if (c > 4100) break;
    if (o.drop?.(i)) continue;
    c = Math.max(c, last + 1);
    frames.push(c);
    last = c;
  }
  const lat = o.latencyMs ?? 5;
  const tick = 1000 / renderHz;
  let fi = 0, pushed = -1, nextTick = -pre + (o.renderPhase ?? 0) * tick + tick, ok = 0, restarted = pre === 0;
  if (restarted) s.restart(0);
  const reasons: Record<string, number> = {};
  const refusedAt: number[] = [];
  for (let ms = 1; ms <= 3999; ms++) {
    while (nextTick <= ms) {
      if (!restarted && nextTick >= 0) { s.restart(0); restarted = true; }
      while (fi < frames.length && frames[fi] + lat <= nextTick) fi++;
      if (fi - 1 > pushed) {
        pushed = fi - 1;
        s.push(pushOf({ frameTs: frames[pushed], source: 'captureTime' }, EYE, nextTick) as never);
      }
      nextTick += tick;
    }
    if (ms < 1000) continue;
    const r = (s.take as (n: number, p?: unknown) => Take)(ms, P);
    if (r.ok) ok++;
    else { reasons[r.reason] = (reasons[r.reason] ?? 0) + 1; refusedAt.push(ms); }
  }
  return { ok, of: 3000, reasons, refusedAt };
}

// ------------------------------------------------------------------------------------------------ R40A
describe('R40A — STEP 4 sample time = capture time; tracking-rate policy (spec §12.4)', () => {
  const table: Record<string, unknown> = {};
  const rec = (k: string, v: ReturnType<typeof scan>) => { table[k] = { ok: v.ok, of: v.of, reasons: v.reasons }; evidence.R40A = table; save(); return v; };
  it('7 Hz → 0/3000 at render 30 / 60 / 120 Hz, every refusal names the rate (registered AC-R40, kept)', () => {
    const got = [30, 60, 120].map((r) => rec(`7 Hz @${r}`, scan(7, r)));
    expect(got.map((c) => c.ok)).toEqual([0, 0, 0]);
    for (const c of got) expect(Object.keys(c.reasons)).toEqual(['rate']);
  });
  it('sustained 8 and 9 Hz (below the 10 Hz minimum) → 0/3000, refused for the rate', () => {
    const got: Record<string, number> = {};
    for (const f of [8, 9]) for (const r of [30, 60, 120]) {
      const c = rec(`${f} Hz @${r}`, scan(f, r));
      got[`${f}@${r}`] = c.ok;
      expect(Object.keys(c.reasons).every((k) => k === 'rate' || k === 'short'), JSON.stringify(c.reasons)).toBe(true);
    }
    expect(Object.values(got).every((v) => v === 0), JSON.stringify(got)).toBe(true);
  });
  it('10 – 30 Hz at render 30 / 60 / 120 Hz and capture phases 0, ¼, ½, ¾ → 3000/3000 each', () => {
    const bad: Record<string, number> = {};
    for (const f of [10, 11, 12, 13, 14, 15, 20, 30]) for (const r of [30, 60, 120]) for (const ph of [0, 0.25, 0.5, 0.75]) {
      const c = rec(`${f} Hz @${r} φ${ph}`, scan(f, r, { phase: ph }));
      if (c.ok !== 3000) bad[`${f}@${r}φ${ph}`] = c.ok;
    }
    expect(bad).toEqual({});
  });
  it('the tracker already running before the target (STEP 2 – 3): 8 / 9 Hz 0/3000, 10 / 15 / 30 Hz 3000/3000', () => {
    const got = Object.fromEntries([8, 9, 10, 15, 30].map((f) => [f, rec(`${f} Hz @30 pre 2 s`, scan(f, 30, { preMs: 2000 })).ok]));
    expect(got).toEqual({ 8: 0, 9: 0, 10: 3000, 15: 3000, 30: 3000 });
  });
  it('jitter ±20 ms (seeded) at 10 and 15 Hz, render 30 / 60 Hz → 3000/3000', () => {
    const got = [[10, 7], [10, 99], [15, 11]].flatMap(([f, seed]) => [30, 60].map((r) => rec(`${f} Hz ±20 ms seed ${seed} @${r}`, scan(f, r, { jitterMs: 20, seed })).ok));
    expect(got).toEqual(new Array(6).fill(3000));
  });
  it('dropped frames: 15 Hz every 7th → 3000/3000; 10 Hz one drop → refused at most 400 ms after it', () => {
    const a = rec('15 Hz drop 1/7 @30', scan(15, 30, { drop: (i) => i % 7 === 6 }));
    const b = rec('10 Hz one drop @30', scan(10, 30, { drop: (i) => i === 20 }));
    expect(a.ok).toBe(3000);
    expect(b.refusedAt.filter((ms) => ms < 2000 || ms > 2000 + 400 + 34)).toEqual([]);
  });
  // ---- time-base anomalies: a steady 15 Hz run (frames i·200/3 ms, seen 8 ms later) → ok; then ONE anomalous sample ----
  const LAST = 24 * (200 / 3); // the newest frame of the run (1600 ms)
  const takeAt = (s: VC.SightSampler, now: number) => (s.take as (n: number, p?: unknown) => Take)(now, P);
  const other = [0.2, 0.25, 0.42]; // far off the plane: if it were used, the hold would say `moving`
  const cases: [string, { frameTs: number; seenAt: number; source: string; eye: number[]; at: number }, (r: Take, base: Take) => boolean][] = [
    ['duplicate frame → ignored', { frameTs: LAST, seenAt: 1612, source: 'captureTime', eye: other, at: 1612 }, (r, b) => r.ok && r.frames === b.frames],
    ['out-of-order (50 ms back) → ignored', { frameTs: LAST - 50, seenAt: 1612, source: 'captureTime', eye: other, at: 1612 }, (r, b) => r.ok && r.frames === b.frames],
    ['time-base reset (1 s back) → the run restarts', { frameTs: LAST - 1000, seenAt: 1612, source: 'captureTime', eye: EYE, at: 1612 }, (r) => !r.ok],
    ['capture-time source change → the run restarts', { frameTs: LAST + 3, seenAt: 1612, source: 'presentationTime', eye: EYE, at: 1612 }, (r) => !r.ok],
    ['late sample (seen 350 ms after capture) → not used', { frameTs: LAST + 30, seenAt: LAST + 380, source: 'captureTime', eye: EYE, at: LAST + 380 }, (r) => !r.ok && r.reason === 'stale'],
    ['capture later than arrival → not used', { frameTs: LAST + 20, seenAt: 1612, source: 'captureTime', eye: other, at: 1612 }, (r, b) => r.ok && r.frames === b.frames],
  ];
  it.each(cases)('%s', (name, a, pass) => {
    const s = new VC.SightSampler();
    s.restart(0);
    for (let i = 0; i <= 24; i++) s.push(pushOf({ frameTs: i * (200 / 3), source: 'captureTime' }, EYE, i * (200 / 3) + 8) as never);
    const base = takeAt(s, 1612);
    s.push(pushOf({ frameTs: a.frameTs, source: a.source }, a.eye, a.seenAt) as never);
    const r = takeAt(s, a.at);
    (evidence.R40A_time ??= {} as Record<string, unknown>);
    (evidence.R40A_time as Record<string, unknown>)[name] = { base, after: r };
    save();
    expect(base.ok).toBe(true);
    expect(pass(r, base), JSON.stringify({ base, r })).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------ R40B
describe('R40B — a stable hold is not an alignment (spec §12.5)', () => {
  it('x = +80 / 0 / −80 mm (residual 0 / −80 / −160 mm) all pass the stability gate; the hint never claims 已對準', () => {
    const out: Record<string, unknown> = {};
    for (const x of [0.08, 0, -0.08]) {
      const s = new VC.SightSampler();
      s.restart(0);
      for (let c = 0; c <= 1500; c += 100) s.push(pushOf({ frameTs: c, source: 'captureTime' }, [x, 0.25, 0.42], c + 8) as never);
      const r = (s.take as (n: number, p?: unknown) => Take)(1510, P);
      out[`x ${x * 1000} mm`] = { ok: r.ok, residualMm: Math.round((x - (P.a + P.k * 0.25)) * 1000) };
    }
    // the two lines a person reads then: the target's prompt and the status (D08 §2.1)
    const hint = vcalStatusText('stable', 'centre', true, 1, null);
    evidence.R40B = { verdicts: out, hintOk: hint, prompt: VC.SIGHT_PROMPT };
    save();
    expect(Object.values(out).every((v) => (v as { ok: boolean }).ok)).toBe(true);
    for (const t of [hint, ...Object.values(VC.SIGHT_PROMPT)]) expect(t).not.toMatch(/已對準|對準咗|對位成功/);
    expect(hint).toContain('追蹤穩定');
    for (const t of Object.values(VC.SIGHT_PROMPT)) expect(t).toContain('直線');
  });
});

// ------------------------------------------------------------------------------------------------ R42
describe('R42 — one diagnostic session per formally started show (spec §12.7), production SpatialRecorder', () => {
  let now = 0;
  beforeEach(() => { now = 1000; vi.spyOn(performance, 'now').mockImplementation(() => now); });
  const app = (x: number) => ({ eye: [x, 0.25, 0.42], angle: { angleDegrees: 120, source: 'FIXED_ANGLE' }, tracking: { stats: { confidence: 1, hz: 15, status: 'tracking' } }, perf: { fps: 60 } }) as never;
  const setup = (step: string, showSession: number) => ({ step, state: null, showSession }) as never;
  const frames = (r: SpatialRecorder, n: number, x: number, step: string, sess: number) => { for (let i = 0; i < n; i++) { now += 100; r.tick(app(x), setup(step, sess)); } };
  it('dots show → 返回內容設定 (builder) → meadow 開始展示 → Home: the export holds the meadow show only', () => {
    const r = new SpatialRecorder();
    frames(r, 10, 0.011, 'show', 1); // dots
    frames(r, 8, 0.099, 'builder', 1); // 更多 → 返回內容設定: the builder preview (no show frames)
    frames(r, 10, 0.022, 'show', 2); // meadow: a new confirmed 開始展示
    frames(r, 1, 0, 'home', 2);
    r.useHistory();
    const out = { source: r.source, samples: r.samples.length, fromDots: r.samples.filter((s) => s.eye[0] === 0.011).length, fromBuilder: r.samples.filter((s) => s.eye[0] === 0.099).length, session: r.session };
    evidence.R42 = { builderPath: out };
    save();
    expect(out).toMatchObject({ source: 'last-show', samples: 10, fromDots: 0, fromBuilder: 0 });
  });
  it('a builder preview / cancel after the show keeps the last show history; pause and sheets keep one session', () => {
    const r = new SpatialRecorder();
    frames(r, 5, 0.033, 'show', 1);
    now += 4000; // paused / sheet / background: the step stays show
    frames(r, 5, 0.033, 'show', 1);
    frames(r, 1, 0, 'home', 1);
    frames(r, 6, 0.099, 'builder', 1); // Home → builder preview → cancel
    frames(r, 1, 0, 'home', 1);
    r.useHistory();
    const out = { source: r.source, samples: r.samples.length, session: r.session };
    evidence.R42 = { ...(evidence.R42 as object), previewKeeps: out };
    save();
    expect(out).toMatchObject({ source: 'last-show', samples: 10, session: 1 });
  });
});
