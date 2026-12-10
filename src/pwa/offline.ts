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
  persisted: boolean | null = null;
  private listeners = new Set<() => void>();
  private reg: ServiceWorkerRegistration | null = null;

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
    try {
      const base = import.meta.env.BASE_URL;
      this.reg = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
      this.reg.addEventListener('updatefound', () => {
        const w = this.reg!.installing;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) {
            this.updateAvailable = true;
            this.listeners.forEach((l) => l());
          }
          if (w.state === 'activated') void this.check();
          if (w.state === 'redundant' && !navigator.serviceWorker.controller)
            this.set({ kind: 'error', message: 'Service worker install failed (a precache file could not be downloaded).' });
        });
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
