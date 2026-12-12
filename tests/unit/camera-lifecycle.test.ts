import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** T1-A-R02: deterministic camera lifecycle races (deferred promises, no timers) */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
class FakeTrack {
  readyState: 'live' | 'ended' = 'live';
  label = 'front';
  private on: Record<string, (() => void)[]> = {};
  stop() { this.readyState = 'ended'; } // like a real track: stop() does NOT fire 'ended'
  addEventListener(ev: string, cb: () => void) { (this.on[ev] ??= []).push(cb); }
  /** the system ends the track (device lost / taken) */
  end() { this.readyState = 'ended'; (this.on.ended ?? []).forEach((cb) => cb()); }
  getSettings() { return { deviceId: 'd1', width: 640, height: 480, frameRate: 30 }; }
  getCapabilities() { return {}; }
}
const stream = () => { const t = new FakeTrack(); return { track: t, getTracks: () => [t], getVideoTracks: () => [t] }; };

let gum: ReturnType<typeof deferred<any>>[] = [];
let enumerate: ReturnType<typeof deferred<any[]>>[] = [];
let play: ReturnType<typeof deferred<void>>[] = [];
let visibility = 'visible';
const visListeners: (() => void)[] = [];
let autoResolve = false;
let playReject: Error | null = null;
const perm: { state: string; onchange: null | (() => void) } = { state: 'granted', onchange: null };

beforeEach(() => {
  gum = []; enumerate = []; play = []; visibility = 'visible'; visListeners.length = 0; autoResolve = false; playReject = null;
  perm.state = 'granted'; perm.onchange = null;
  vi.stubGlobal('document', {
    get visibilityState() { return visibility; },
    createElement: () => ({ setAttribute() {}, muted: false, autoplay: false, srcObject: null, videoWidth: 640, videoHeight: 480,
      play: () => { if (playReject) return Promise.reject(playReject); if (autoResolve) return Promise.resolve(); const d = deferred<void>(); play.push(d); return d.promise; } }),
    addEventListener: (ev: string, cb: () => void) => { if (ev === 'visibilitychange') visListeners.push(cb); },
  });
  vi.stubGlobal('navigator', { permissions: { query: () => Promise.resolve(perm) }, mediaDevices: {
    addEventListener() {},
    getUserMedia: () => { const d = deferred<any>(); gum.push(d); if (autoResolve) d.resolve(stream()); return d.promise; },
    enumerateDevices: () => { if (autoResolve) return Promise.resolve([]); const d = deferred<any[]>(); enumerate.push(d); return d.promise; },
  } });
});
afterEach(() => vi.unstubAllGlobals());
const flush = () => new Promise((r) => setTimeout(r, 0));
const setVisible = (v: boolean) => { visibility = v ? 'visible' : 'hidden'; visListeners.forEach((l) => l()); };

describe('T1-A-R02 camera lifecycle races', async () => {
  const { CameraEngine } = await import('../../src/camera/camera-engine');

  it('A: getUserMedia pending → hidden release → resolves → no active stream while hidden; visible → ONE stream', async () => {
    const cam = new CameraEngine();
    const p = cam.start(null, 'B');
    setVisible(false);
    cam.release(); // the 3 s deadline fires before the permission / device start returns
    const s = stream();
    gum[0].resolve(s);
    await p;
    await flush();
    expect(s.track.readyState).toBe('ended'); // the stale stream was stopped at once
    expect(cam.state).not.toBe('active');
    expect(cam.liveTracks).toBe(0);
    // intent kept: visible again → exactly one new start
    autoResolve = true;
    setVisible(true);
    await flush(); await flush();
    expect(gum.length).toBe(2);
    expect(cam.state).toBe('active');
    expect(cam.liveTracks).toBe(1);
  });

  it('B: play done, device refresh pending → release → refresh resolves → never "active" with 0 tracks', async () => {
    const cam = new CameraEngine();
    const p = cam.start(null, 'B');
    gum[0].resolve(stream());
    await flush();
    play[0].resolve();
    await flush();
    expect(enumerate.length).toBe(1); // start() is now waiting for the device list
    setVisible(false);
    cam.release();
    enumerate[0].resolve([]);
    await p;
    expect(cam.liveTracks).toBe(0);
    expect(cam.state).not.toBe('active');
    autoResolve = true;
    setVisible(true);
    await flush(); await flush();
    expect(cam.state).toBe('active');
    expect(cam.liveTracks).toBe(1);
  });

  it('state agrees with the tracks after release / play-pending release; repeated visible events start once', async () => {
    const cam = new CameraEngine();
    const p = cam.start(null, 'B');
    gum[0].resolve(stream());
    await flush();
    cam.release(); // while video.play() is pending
    play[0].resolve();
    await p;
    expect(cam.state).not.toBe('active');
    expect(cam.liveTracks).toBe(0);
    autoResolve = true;
    setVisible(true); setVisible(true); setVisible(true);
    await flush(); await flush();
    expect(gum.length).toBe(2); // one new request, not three
    expect(cam.liveTracks).toBe(1);
  });

  it('stop() (user turned the camera off) is never undone by visibility', async () => {
    autoResolve = true;
    const cam = new CameraEngine();
    await cam.start(null, 'B');
    cam.stop();
    setVisible(true);
    await flush();
    expect(gum.length).toBe(1);
    expect(cam.state).toBe('idle');
  });
});

describe('T1-A-R06 camera start exceptional paths', async () => {
  const { CameraEngine } = await import('../../src/camera/camera-engine');
  /** start until the device refresh is pending (stream acquired, video playing) */
  async function toRefreshPending(cam: InstanceType<typeof CameraEngine>) {
    const s = stream();
    const p = cam.start(null, 'B');
    gum[gum.length - 1].resolve(s);
    await flush();
    play[play.length - 1].resolve();
    await flush();
    expect(enumerate.length).toBeGreaterThan(0);
    return { s, p };
  }

  it('A: the track ends while the device refresh is pending → never "active"; 0 live tracks', async () => {
    const cam = new CameraEngine();
    await flush();
    const states: string[] = [];
    cam.onChange((st) => states.push(st));
    const { s, p } = await toRefreshPending(cam);
    s.track.end();
    enumerate[0].resolve([]);
    await p;
    expect(cam.state).not.toBe('active');
    expect(states).not.toContain('active');
    expect(cam.liveTracks).toBe(0);
  });

  it('B: permission revoked while the device refresh is pending → "revoked", the start is void (never "active")', async () => {
    const cam = new CameraEngine();
    await flush(); // the Permissions API listener is attached
    const states: string[] = [];
    cam.onChange((st) => states.push(st));
    const { s, p } = await toRefreshPending(cam);
    perm.state = 'denied';
    perm.onchange!();
    enumerate[0].resolve([]);
    await p;
    expect(cam.state).toBe('revoked');
    expect(states.slice(states.indexOf('revoked'))).not.toContain('active');
    expect(s.track.readyState).toBe('ended');
    expect(cam.liveTracks).toBe(0);
    // a revoked permission is not resumed by visibility
    autoResolve = true;
    setVisible(true);
    await flush();
    expect(gum.length).toBe(1);
  });

  it('C: getUserMedia ok but video.play() rejects → error state, the acquired stream stopped and detached', async () => {
    const cam = new CameraEngine();
    await flush();
    const err = Object.assign(new Error('play() not allowed'), { name: 'NotAllowedError' });
    playReject = err;
    const s = stream();
    const p = cam.start(null, 'B');
    gum[0].resolve(s);
    await p;
    expect(['denied', 'error']).toContain(cam.state);
    expect(s.track.readyState).toBe('ended');
    expect(cam.liveTracks).toBe(0);
    expect(cam.video.srcObject).toBeNull();
  });

  it('D: an OLD start failing / its old track ending never touches the newer valid stream', async () => {
    const cam = new CameraEngine();
    await flush();
    const s1 = stream();
    const p1 = cam.start(null, 'B');
    gum[0].resolve(s1);
    await flush(); // start 1 now waits on play()
    const s2 = stream();
    const p2 = cam.start(null, 'B'); // superseded: start 2 owns the camera
    gum[1].resolve(s2);
    await flush();
    play[1].resolve();
    await flush();
    enumerate[0].resolve([]);
    await p2;
    expect(cam.state).toBe('active');
    // the old start fails late, and its (old) track reports ended
    s1.track.readyState = 'live';
    play[0].resolve(); // old play resolves late
    s1.track.end();
    await p1;
    await flush();
    expect(cam.state).toBe('active');
    expect(s2.track.readyState).toBe('live');
    expect(cam.liveTracks).toBe(1);
    expect(cam.video.srcObject).toBe(s2);
  });
});
