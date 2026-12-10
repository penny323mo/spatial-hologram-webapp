/**
 * Runtime feature detection. "DETECTED" only means the API object exists in this browser
 * session — it is NOT proof the feature works on a given physical device.
 */
import type { CssRect } from '../core/geometry/layout';

export type ApiStatus = 'DETECTED' | 'NOT_DETECTED';

interface ViewportSegmentsHost {
  viewport?: { segments?: ReadonlyArray<DOMRectReadOnly> | null };
}
interface DevicePostureHost {
  devicePosture?: { type: 'continuous' | 'folded'; addEventListener: (t: 'change', cb: () => void) => void };
}

export function readSegments(): CssRect[] {
  try {
    const segs = (window as unknown as ViewportSegmentsHost).viewport?.segments;
    if (!segs || segs.length < 2) return [];
    return Array.from(segs, (r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }));
  } catch {
    return [];
  }
}

export function readPosture(): 'continuous' | 'folded' | 'unavailable' {
  const p = (navigator as unknown as DevicePostureHost).devicePosture;
  return p?.type ?? 'unavailable';
}

export function onPostureChange(cb: () => void): void {
  const p = (navigator as unknown as DevicePostureHost).devicePosture;
  p?.addEventListener('change', cb);
}

export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function detectCapabilities(): Record<string, ApiStatus> {
  const d = (b: boolean): ApiStatus => (b ? 'DETECTED' : 'NOT_DETECTED');
  let webgl2 = false;
  try {
    webgl2 = !!document.createElement('canvas').getContext('webgl2');
  } catch {
    webgl2 = false;
  }
  return {
    getUserMedia: d(!!navigator.mediaDevices?.getUserMedia),
    'WebGL 2': d(webgl2),
    WebAssembly: d(typeof WebAssembly === 'object'),
    'Device Posture API': d(!!(navigator as unknown as DevicePostureHost).devicePosture),
    'Viewport Segments API': d('viewport' in window && !!(window as unknown as ViewportSegmentsHost).viewport),
    'Device Orientation': d('DeviceOrientationEvent' in window),
    'Screen Wake Lock': d('wakeLock' in navigator),
    'Element Fullscreen': d(!!document.documentElement.requestFullscreen),
    'Service Worker': d('serviceWorker' in navigator),
    'requestVideoFrameCallback': d('requestVideoFrameCallback' in HTMLVideoElement.prototype),
    'Storage persist()': d(!!navigator.storage?.persist),
  };
}
