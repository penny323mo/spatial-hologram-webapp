/**
 * D08 review 1 (docs/DIRECTIVE_08_SPEC.md §7.4) — the PRODUCTION SetupController driven through the quick calibration
 * STEP 4 in node, deterministically.
 * SEAMS (labelled): a minimal app object instead of App / TrackingManager / CameraEngine — the production
 * CalibrationStore, the app layout (computeLayout of the stored calibration), a tracking object whose identity / stream
 * generation / epoch / status / rawWorld the harness sets, and the tracked eye = the viewer-sim camera (an independent
 * TRUE camera, optional true HFOV) → the production estimator → cameraToWorld → the production OneEuro3 (1.2 / 0.04),
 * once per camera frame (30 Hz, delivered 20 ms after capture). Renders tick at 60 Hz on a manual clock
 * (performance.now). The caller's test file must `vi.mock('../../src/app', …)` (setup-controller imports mappingKey).
 */
import { vi } from 'vitest';
import { calFor, estimate, rng, type Truth, type V } from './viewer-sim';
import { computeLayout, type SpatialLayout } from '../../../src/core/geometry/layout';
import { sightPlane, sightTargetFor, straightX } from '../../../src/setup/visual-calibration';

export const CAL_KEY = 'spatial-hologram.calibration';
export const VCAL_KEY = 'spatial-hologram.visual-calibration';
export const SUMMARY_KEY = 'spatial-hologram.visual-calibration-summary';
export type Side = 'centre' | 'left' | 'right';

/** noisePx / seed: landmark pixel noise (deterministic); sway: a natural head sway added to the true eye (m) */
export interface RigOpts { truth?: Truth; trueHfovDeg?: number; frameHz?: number; renderHz?: number; latencyMs?: number; mem?: Map<string, string>; stored?: Record<string, unknown> | null; noisePx?: number; seed?: number; sway?: (t: number) => V }

export async function vcalRig(o: RigOpts = {}) {
  const truth: Truth = o.truth ?? { side: 'left', hingeDeg: 120 };
  const mem = o.mem ?? new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) });
  vi.stubGlobal('window', { innerWidth: 669, innerHeight: 951, devicePixelRatio: 1, matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('screen', { width: 669, height: 951, orientation: { type: 'portrait-primary' } });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener() {} });
  vi.stubGlobal('navigator', { userAgent: 'unit', maxTouchPoints: 1 });
  const clock = { now: 10_000 };
  vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
  if (o.stored !== null && !mem.has(CAL_KEY)) mem.set(CAL_KEY, JSON.stringify(o.stored ?? { ...calFor(truth), deviceConfirmed: true, hingeAngleDeg: truth.hingeDeg }));
  const { SetupController } = await import('../../../src/setup/setup-controller');
  const { CalibrationStore } = await import('../../../src/calibration/calibration');
  const { OneEuro3 } = await import('../../../src/tracking/one-euro');
  const store = new CalibrationStore('iphone-duo-inner');
  const layoutOf = (hinge = truth.hingeDeg): SpatialLayout => computeLayout(store.value, { viewportW: 669, viewportH: 951, segments: [], estimatedFoldY: 475.5, hingeAngleDeg: hinge, cameraRole: 'inner' });
  const tracking: any = {
    camera: { onChange() {}, settings: { deviceId: 'dev-1', label: 'Front Camera' }, state: 'active', devicesState: 'fresh', devicesGen: 0, devices: [] },
    identity: { role: 'inner', deviceId: 'dev-1' }, streamGeneration: 1, epoch: 1, mode: 'LIVE CAMERA', synthetic: false,
    stats: { status: 'tracking', hz: 30 }, rawWorld: null, rawFace: null, profileGate: null, onGateBreak: null,
    onChange() {}, liveBinding: () => ({ role: tracking.identity.role, deviceId: tracking.identity.deviceId, label: 'Front Camera', stream: tracking.streamGeneration, state: tracking.camera.state }),
  };
  const app: any = {
    tracking, calibration: store, get cal() { return store.value; }, layout: layoutOf(), viewport: { w: 669, h: 951 }, scale: { status: 'PASS', layoutW: 669, layoutH: 951 }, trackedEye: null,
    scenes: { proof: { setCalibView() {}, setMotion() {}, setHero() {} } }, eyeOverride: null, markDirty() {}, cancelCharacterLoad() {},
  };
  const setup: any = new SetupController(app);
  const filter = new OneEuro3();
  filter.configure(1.2, 0.04);
  const frameDt = 1000 / (o.frameHz ?? 30), renderDt = 1000 / (o.renderHz ?? 60), lat = o.latencyMs ?? 20;
  let nextCapture = clock.now;
  const gauss = o.noisePx ? rng(o.seed ?? 1) : undefined;
  let frozen = false, noFace = false;
  /** the person's TRUE eye over time (m) */
  let eyeAt: (t: number) => V = () => [0, 0.25, 0.42];
  const st = { lastArrival: 0, lastCapture: 0 };
  const L = () => app.layout as SpatialLayout;
  const straight = (side: Side, y = 0.25, z = 0.42) => straightX(sightTargetFor(L(), side), y, z, L().planes)!;
  const plane = (side: Side) => sightPlane(sightTargetFor(L(), side), L().planes)!;
  /** advance the clock to `until` (ms): camera frames (30 Hz) through estimator + OneEuro3, renders (60 Hz) → setup.tick */
  function run(until: number) {
    while (clock.now < until - 1e-9) {
      clock.now = Math.min(until, clock.now + renderDt);
      while (nextCapture + lat <= clock.now) {
        if (!frozen) {
          if (noFace) { tracking.stats.status = 'lost'; tracking.rawWorld = null; app.trackedEye = null; }
          else {
            const e0 = eyeAt(nextCapture), sw = o.sway ? o.sway(nextCapture) : [0, 0, 0];
            const e: V = [e0[0] + sw[0], e0[1] + sw[1], e0[2] + sw[2]];
            const w = estimate(L(), e, truth, {}, { trueHfovDeg: o.trueHfovDeg, useYaw: false, noisePx: o.noisePx, gauss });
            const f = filter.filter(w, nextCapture / 1000);
            tracking.stats.status = 'tracking';
            tracking.rawWorld = { world: w, camera: [0, 0, 0], uprightCx: 0, frameTs: nextCapture, epoch: tracking.epoch, source: 'captureTime' };
            app.trackedEye = f;
            st.lastCapture = nextCapture;
            st.lastArrival = clock.now;
          }
        }
        nextCapture += frameDt;
      }
      setup.tick(clock.now);
    }
  }
  /** STEP 1 – 3 → the centre target (the quick calibration of a first use) */
  function toStep4() {
    setup.purpose = 'calibrate';
    setup.mode = 'normal';
    setup.go('vcal');
    run(clock.now + 600);
    setup.vcalNext();
    setup.vcalConfirmLines();
    setup.vcalGround('flat');
  }
  /** move the true eye linearly to (x, y, z) over `ms`, starting now */
  function moveTo(x: number, y = 0.25, z = 0.42, ms = 700) {
    const from = eyeAt(clock.now), t0 = clock.now;
    eyeAt = (t) => { const u = Math.min(1, Math.max(0, (t - t0) / ms)); return [from[0] + (x - from[0]) * u, from[1] + (y - from[1]) * u, from[2] + (z - from[2]) * u]; };
  }
  /** look down: the eye drops `dyMm` and comes `dzMm` closer over 250 ms, and stays there */
  function lookDown(dyMm = 25, dzMm = 15, ms = 250) {
    const from = eyeAt(clock.now);
    moveTo(from[0], from[1] - dyMm / 1000, from[2] - dzMm / 1000, ms);
  }
  const stage = () => setup.vcal?.stage as string | undefined;
  const status = () => setup.vcalStatus as { kind: string; confirm: boolean; text: string; progress: number; stuck: boolean } | null;
  /** wait (≤ maxMs) until the shown target is confirmable */
  function untilConfirmable(maxMs = 6000) {
    const end = clock.now + maxMs;
    while (clock.now < end && !status()?.confirm) run(clock.now + renderDt);
    return !!status()?.confirm;
  }
  /** a person at a target: move to its straight position (+ aim error, mm), wait until confirmable, tap the button */
  function alignAndTap(side: Side, aimMm = 0, y = 0.25, z = 0.42) {
    moveTo(straight(side, y, z) + aimMm / 1000, y, z);
    run(clock.now + 1200);
    untilConfirmable();
    setup.vcalAligned();
  }
  const record = (side: Side) => (setup.vcal?.records ?? []).find((r: { side: string }) => r.side === side) ?? null;
  return { truth, mem, clock, store, app, setup, tracking, run, toStep4, moveTo, lookDown, stage, status, untilConfirmable, alignAndTap, record, straight, plane, layoutOf, eye: (t?: number) => eyeAt(t ?? clock.now), setEye: (f: (t: number) => V) => { eyeAt = f; }, freeze: (on = true) => { frozen = on; }, face: (on: boolean) => { noFace = !on; }, st, renderDt };
}
export type Rig = Awaited<ReturnType<typeof vcalRig>>;
