/**
 * Camera Engine — front-camera lifecycle. Frames stay in a detached <video> element in
 * local memory; nothing is recorded, stored, or transmitted.
 */
export type CameraState = 'idle' | 'requesting' | 'active' | 'denied' | 'unavailable' | 'ended' | 'error';

export class CameraEngine {
  readonly video: HTMLVideoElement;
  state: CameraState = 'idle';
  error = '';
  private stream: MediaStream | null = null;
  private listeners = new Set<(s: CameraState) => void>();
  private wantActive = false;

  constructor() {
    this.video = document.createElement('video');
    this.video.setAttribute('playsinline', '');
    this.video.muted = true;
    this.video.autoplay = true;
    // Resume after iOS suspends capture in the background.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.wantActive && this.state !== 'active') void this.start();
    });
  }

  onChange(cb: (s: CameraState) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private set(s: CameraState, err = ''): void {
    this.state = s;
    this.error = err;
    this.listeners.forEach((l) => l(s));
  }

  get frameSize(): { w: number; h: number } {
    return { w: this.video.videoWidth, h: this.video.videoHeight };
  }

  async start(): Promise<CameraState> {
    this.wantActive = true;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.set('unavailable', 'getUserMedia is not available (requires HTTPS and a supporting browser).');
      return this.state;
    }
    this.set('requesting');
    try {
      this.stopTracks();
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } },
      });
      for (const t of this.stream.getVideoTracks()) {
        t.addEventListener('ended', () => {
          if (this.state === 'active') this.set('ended', 'Camera stopped (another app, system interruption, or device change).');
        });
      }
      this.video.srcObject = this.stream;
      await this.video.play();
      this.set('active');
    } catch (e) {
      const name = (e as DOMException)?.name ?? '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        this.wantActive = false;
        this.set('denied', 'Camera permission was denied. Tracking falls back to Simulation / Static view.');
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        this.set('unavailable', 'No front camera found.');
      } else {
        this.set('error', `${name || 'Error'}: ${(e as Error)?.message ?? e}`);
      }
    }
    return this.state;
  }

  stop(): void {
    this.wantActive = false;
    this.stopTracks();
    this.set('idle');
  }

  private stopTracks(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
