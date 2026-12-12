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
  stop() { this.readyState = 'ended'; }
  addEventListener() {}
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

beforeEach(() => {
  gum = []; enumerate = []; play = []; visibility = 'visible'; visListeners.length = 0; autoResolve = false;
  vi.stubGlobal('document', {
    get visibilityState() { return visibility; },
    createElement: () => ({ setAttribute() {}, muted: false, autoplay: false, srcObject: null, videoWidth: 640, videoHeight: 480,
      play: () => { if (autoResolve) return Promise.resolve(); const d = deferred<void>(); play.push(d); return d.promise; } }),
    addEventListener: (ev: string, cb: () => void) => { if (ev === 'visibilitychange') visListeners.push(cb); },
  });
  vi.stubGlobal('navigator', { mediaDevices: {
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
