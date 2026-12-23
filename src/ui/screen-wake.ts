/**
 * Keeps the screen on during hands-free steps (the phone stands on the table and is only looked at). Best effort: without
 * the Screen Wake Lock API, or when the system refuses (e.g. low power mode), the phone's own auto-lock applies.
 * The system releases the lock whenever the page is hidden → it is asked for again when the page comes back.
 */
export class ScreenWake {
  private wanted = false;
  private pending = false;
  private lock: WakeLockSentinel | null = null;

  constructor() {
    document.addEventListener('visibilitychange', () => void this.sync());
  }
  set(on: boolean): void {
    if (on === this.wanted) return;
    this.wanted = on;
    void this.sync();
  }
  private async sync(): Promise<void> {
    if (!this.wanted) {
      const l = this.lock;
      this.lock = null;
      await l?.release().catch(() => {});
      return;
    }
    if (this.pending || document.visibilityState !== 'visible' || (this.lock && !this.lock.released)) return;
    this.pending = true;
    try {
      this.lock = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch {
      this.lock = null;
    } finally {
      this.pending = false;
    }
    if (!this.wanted) void this.sync(); // no longer wanted while the request was pending
  }
}
