/**
 * PWA & Offline Engine. "OFFLINE READY" is shown ONLY after the active service worker has
 * verified that every precache entry is present in its versioned cache.
 */
export type OfflineState =
  | { kind: 'unsupported' }
  | { kind: 'dev' }
  | { kind: 'installing'; done?: number; total?: number }
  | { kind: 'ready'; version: string; total: number }
  | { kind: 'incomplete'; version: string; missing: string[] }
  | { kind: 'error'; message: string };

export class OfflineEngine {
  state: OfflineState = { kind: 'installing' };
  updateAvailable = false;
  /** this page still runs the old version while another tab already switched to the new one */
  replaced = false;
  private applying = false;
  persisted: boolean | null = null;
  private listeners = new Set<() => void>();
  private reg: ServiceWorkerRegistration | null = null;
  /** a home-screen app can stay open for days: look for a new version when it comes back, at most this often */
  static readonly CHECK_EVERY_MS = 60 * 60_000;
  private checkedAt = 0;

  onChange(cb: () => void): void {
    this.listeners.add(cb);
  }
  private set(s: OfflineState): void {
    this.state = s;
    this.listeners.forEach((l) => l());
  }

  async init(): Promise<void> {
    if (!('serviceWorker' in navigator)) return this.set({ kind: 'unsupported' });
    if (import.meta.env.DEV) return this.set({ kind: 'dev' });
    // Native wrapper bundles all assets locally — no service worker needed (or wanted) there.
    if ((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) return this.set({ kind: 'unsupported' });
    // another tab took the update: its worker serves this page too and the old files are gone → load the new version.
    // Not for the first install; a page being looked at is asked, not interrupted
    let had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!had) return void (had = true);
      if (this.applying) return;
      if (document.visibilityState === 'hidden') return location.reload();
      this.replaced = this.updateAvailable = true;
      this.listeners.forEach((l) => l());
    });
    try {
      const base = import.meta.env.BASE_URL;
      this.reg = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
      this.checkedAt = Date.now(); // opening the page made the browser check
      const offer = () => {
        if (!navigator.serviceWorker.controller) return; // the first install is not an update
        this.updateAvailable = true;
        this.listeners.forEach((l) => l());
      };
      const follow = (w: ServiceWorker | null) => {
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed') offer();
          if (w.state === 'activated') void this.check();
          if (w.state === 'redundant' && !navigator.serviceWorker.controller)
            this.set({ kind: 'error', message: 'Service worker install failed (a precache file could not be downloaded).' });
        });
      };
      this.reg.addEventListener('updatefound', () => follow(this.reg!.installing));
      follow(this.reg.installing); // already being installed when this page started to listen
      if (this.reg.waiting) offer(); // installed earlier and not taken yet (a reload keeps the old version running)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void this.lookForUpdate();
      });
      await navigator.serviceWorker.ready;
      await this.check();
      try {
        this.persisted = (await navigator.storage?.persist?.()) ?? null;
      } catch {
        this.persisted = null;
      }
    } catch (e) {
      this.set({ kind: 'error', message: (e as Error).message });
    }
  }

  private async lookForUpdate(): Promise<void> {
    if (Date.now() - this.checkedAt < OfflineEngine.CHECK_EVERY_MS) return;
    try {
      await this.reg?.update();
      this.checkedAt = Date.now();
    } catch { /* offline: the next return tries again */ }
  }

  async check(): Promise<OfflineState> {
    const sw = this.reg?.active;
    if (!sw) return this.state;
    const res = await new Promise<{ version: string; total: number; missing: string[]; ready: boolean }>((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => resolve(e.data);
      sw.postMessage({ type: 'STATUS' }, [ch.port2]);
    });
    this.set(res.ready ? { kind: 'ready', version: res.version, total: res.total } : { kind: 'incomplete', version: res.version, missing: res.missing });
    return this.state;
  }

  applyUpdate(): void {
    const w = this.reg?.waiting;
    if (!w) return location.reload();
    this.applying = true;
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    w.postMessage({ type: 'SKIP_WAITING' });
  }

  label(): string {
    switch (this.state.kind) {
      case 'ready':
        return 'OFFLINE READY';
      case 'installing':
        return 'Caching for offline…';
      case 'incomplete':
        return `Offline cache incomplete (${this.state.missing.length} missing)`;
      case 'dev':
        return 'Dev server — no offline cache';
      case 'unsupported':
        return 'Offline unsupported';
      case 'error':
        return 'Offline cache error';
    }
  }
}
