/**
 * Camera Engine / CameraProvider (WP-UDC). Frames stay in a detached <video> element in local
 * memory; nothing is recorded, stored, or transmitted.
 *
 * Never assumes `facingMode:'user'` is the inner under-display camera: the user identifies each
 * camera after previewing it (assignments persisted per deviceId).
 */
import type { ResolutionProfileId } from '../calibration/calibration';

export type CameraState = 'idle' | 'requesting' | 'active' | 'interrupted' | 'denied' | 'revoked' | 'unavailable' | 'ended' | 'error';

export interface ResolutionProfile {
  id: ResolutionProfileId;
  label: string;
  width: number;
  height: number;
  fps: number;
}

/** Ideal REQUESTS, not guarantees — the actual values come from getSettings(). */
export const RESOLUTION_PROFILES: Record<ResolutionProfileId, ResolutionProfile> = {
  A: { id: 'A', label: 'A · Low power 320×240@30', width: 320, height: 240, fps: 30 },
  B: { id: 'B', label: 'B · Balanced 640×480@30', width: 640, height: 480, fps: 30 },
  C: { id: 'C', label: 'C · High accuracy 1280×720@30', width: 1280, height: 720, fps: 30 },
  D: { id: 'D', label: 'D · High frame rate 640×480@60', width: 640, height: 480, fps: 60 },
};

export interface CameraDevice {
  deviceId: string;
  label: string;
  groupId: string;
}

export interface ActualSettings {
  deviceId: string | null;
  label: string;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  facingMode: string | null;
  zoom: number | null;
  /** names of capabilities the browser reports for this track (e.g. zoom, torch, …) */
  capabilityKeys: string[];
  /** framing-related capabilities if the browser exposes any (never assumed) */
  framingControls: string[];
}

export class CameraEngine {
  readonly video: HTMLVideoElement;
  state: CameraState = 'idle';
  error = '';
  devices: CameraDevice[] = [];
  settings: ActualSettings | null = null;
  requested: { deviceId: string | null; profile: ResolutionProfileId } = { deviceId: null, profile: 'B' };
  interruptions = 0;
  /** D07 R38: incremented each time a NEW stream becomes active (start, retry, restart, resume after hidden) */
  streamSerial = 0;
  /** D07 R43 (spec §13.1): the newest enumeration request — taken synchronously by every refreshDevices() (a devicechange
   *  makes the listed devices stale at once); only this request may publish its result */
  devicesGen = 0;
  /** 'fresh' = `devices` is the newest request's list; 'pending' = it has not settled (or none ran yet); 'failed' = it failed */
  devicesState: 'fresh' | 'pending' | 'failed' = 'pending';
  private stream: MediaStream | null = null;
  private listeners = new Set<(s: CameraState) => void>();
  private deviceListeners = new Set<() => void>();
  private wantActive = false;
  /** generation token: a getUserMedia that resolves after stop()/another start() is discarded */
  private startGen = 0;

  constructor() {
    this.video = document.createElement('video');
    this.video.setAttribute('playsinline', '');
    this.video.muted = true;
    this.video.autoplay = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.resumeIfWanted();
    });
    // D07 R43: the new request is issued inside the event (the list is stale from now on); the listeners hear it at once
    // and again when the request settles
    navigator.mediaDevices?.addEventListener?.('devicechange', () => {
      const settled = this.refreshDevices();
      this.deviceListeners.forEach((l) => l());
      void settled.then(() => this.deviceListeners.forEach((l) => l()));
    });
    // permission revoked while running (where the Permissions API supports 'camera')
    void navigator.permissions
      ?.query({ name: 'camera' as PermissionName })
      .then((st) => {
        st.onchange = () => {
          if (st.state === 'denied' && (this.state === 'active' || this.state === 'interrupted' || this.state === 'requesting')) {
            // T1-A-R06: also voids a start in progress (it re-checks the generation before "active")
            this.startGen++;
            this.wantActive = false;
            this.stopTracks();
            this.set('revoked', 'Camera permission was revoked.');
          }
        };
      })
      .catch(() => {});
  }

  onChange(cb: (s: CameraState) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  onDevicesChanged(cb: () => void): () => void {
    this.deviceListeners.add(cb);
    return () => this.deviceListeners.delete(cb);
  }

  private set(s: CameraState, err = ''): void {
    this.state = s;
    this.error = err;
    this.listeners.forEach((l) => l(s));
  }

  get frameSize(): { w: number; h: number } {
    return { w: this.video.videoWidth, h: this.video.videoHeight };
  }

  /** Labels are only exposed after permission; never invent names for unlabeled devices. */
  async refreshDevices(): Promise<CameraDevice[]> {
    const gen = ++this.devicesGen;
    this.devicesState = 'pending';
    let list: CameraDevice[] | null;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      list = all.filter((d) => d.kind === 'videoinput').map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1} (unlabeled)`, groupId: d.groupId }));
    } catch {
      list = null;
    }
    // D07 R43: a newer request owns the list — an older one that settles late is never published
    if (gen !== this.devicesGen) return this.devices;
    this.devices = list ?? [];
    this.devicesState = list ? 'fresh' : 'failed';
    return this.devices;
  }

  async start(deviceId: string | null = null, profile: ResolutionProfileId = 'B'): Promise<CameraState> {
    this.wantActive = true;
    const gen = ++this.startGen;
    this.requested = { deviceId, profile };
    if (!navigator.mediaDevices?.getUserMedia) {
      this.set('unavailable', 'getUserMedia is not available (requires HTTPS and a supporting browser).');
      return this.state;
    }
    this.set('requesting');
    const rp = RESOLUTION_PROFILES[profile];
    let acquired: MediaStream | null = null;
    try {
      this.stopTracks();
      const video: MediaTrackConstraints = {
        width: { ideal: rp.width },
        height: { ideal: rp.height },
        frameRate: { ideal: rp.fps, max: rp.fps },
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
      };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video });
      // T1-A-R02: re-check after EVERY async boundary — superseded, stopped or released (page hidden)
      acquired = stream;
      if (this.stale(gen)) {
        // superseded or stopped while the permission prompt / device start was pending:
        // release the camera immediately (privacy: never leave a camera running unused)
        stream.getTracks().forEach((t) => t.stop());
        return this.state;
      }
      this.stream = stream;
      const track = this.stream.getVideoTracks()[0];
      // T1-A-R06: events of a track this engine no longer owns (an old start) never touch a newer stream
      const owns = () => this.stream === stream;
      track.addEventListener('ended', () => {
        if (owns() && (this.state === 'active' || this.state === 'interrupted')) this.set('ended', 'Camera stopped (another app, system interruption, or device change).');
      });
      // iOS mutes the track while another app/call holds the camera, then unmutes it
      track.addEventListener('mute', () => {
        if (owns() && this.state === 'active') {
          this.interruptions++;
          this.set('interrupted', 'Camera interrupted (in use elsewhere or suspended by the system).');
        }
      });
      track.addEventListener('unmute', () => {
        if (owns() && this.state === 'interrupted') this.set('active');
      });
      this.video.srcObject = this.stream;
      await this.video.play();
      if (this.stale(gen)) return this.dropStale(stream);
      this.readSettings();
      await this.refreshDevices();
      if (this.stale(gen)) return this.dropStale(stream);
      // T1-A-R06: the track may have ended while starting (device lost / taken) → never "active" with 0 tracks
      if (track.readyState !== 'live') {
        this.dropStale(stream);
        this.set('ended', 'Camera stopped while starting (another app, system interruption, or device change).');
        return this.state;
      }
      this.streamSerial++; // D07 R38: a camera check is bound to ONE stream
      this.set('active');
    } catch (e) {
      // T1-A-R06: a failed start releases the stream IT acquired (never a newer one)
      if (acquired) this.dropStale(acquired);
      if (this.stale(gen)) return this.state; // a newer start / a release owns the state now
      const name = (e as DOMException)?.name ?? '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        this.wantActive = false;
        this.set('denied', 'Camera permission was denied. Tracking falls back to Simulation / Static view.');
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        this.set('unavailable', deviceId ? 'Selected camera is not available.' : 'No front camera found.');
      } else if (name === 'NotReadableError' || name === 'AbortError') {
        this.set('error', 'Camera is occupied by another app or failed to start.');
      } else {
        this.set('error', `${name || 'Error'}: ${(e as Error)?.message ?? e}`);
      }
    }
    return this.state;
  }

  /** Re-read actual track settings (call after posture/orientation changes). Returns true if the device changed. */
  readSettings(): boolean {
    const track = this.stream?.getVideoTracks()[0];
    if (!track) return false;
    const prev = this.settings?.deviceId ?? null;
    const st = track.getSettings?.() ?? {};
    let caps: Record<string, unknown> = {};
    try {
      caps = (track.getCapabilities?.() ?? {}) as Record<string, unknown>;
    } catch {
      caps = {};
    }
    const keys = Object.keys(caps);
    this.settings = {
      deviceId: st.deviceId ?? null,
      label: track.label,
      width: st.width ?? null,
      height: st.height ?? null,
      frameRate: st.frameRate ?? null,
      facingMode: (st.facingMode as string) ?? null,
      zoom: typeof (st as Record<string, unknown>).zoom === 'number' ? ((st as Record<string, unknown>).zoom as number) : null,
      capabilityKeys: keys,
      framingControls: keys.filter((k) => /framing|center|stage|zoom|^pan$|^tilt$/i.test(k)),
    };
    return prev !== null && prev !== this.settings.deviceId;
  }

  /** a start that a newer start / stop() / release() has replaced */
  private stale(gen: number): boolean {
    return gen !== this.startGen || !this.wantActive;
  }
  /** a stale start that already owns a stream: stop it (privacy + T1-7), never leave state "active" */
  private dropStale(stream: MediaStream): CameraState {
    stream.getTracks().forEach((t) => t.stop());
    if (this.stream === stream) {
      this.stream = null;
      this.video.srcObject = null;
    }
    return this.state;
  }
  /**
   * T1-7 / T1-A-R02: page hidden past the grace period → release the camera but keep the intent (re-acquired
   * when visible). Also cancels a start that is still pending (no stream yet): it is discarded when it resolves.
   */
  release(): void {
    const pending = this.state === 'requesting';
    if (!this.stream && !pending) return;
    this.startGen++;
    this.stopTracks();
    this.releases++;
    this.set('idle');
  }
  releases = 0;
  /** visible again: one stream, only if the app still wants the camera and none is live or starting */
  resumeIfWanted(): Promise<CameraState> | void {
    if (!this.wantActive || this.state === 'active' || this.state === 'requesting' || document.visibilityState !== 'visible') return;
    return this.start(this.requested.deviceId, this.requested.profile);
  }
  /** live video tracks right now (T1-7: never more than one) */
  get liveTracks(): number {
    return this.stream?.getVideoTracks().filter((t) => t.readyState === 'live').length ?? 0;
  }
  stop(): void {
    this.wantActive = false;
    this.startGen++;
    this.stopTracks();
    this.settings = null;
    this.set('idle');
  }

  private stopTracks(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
