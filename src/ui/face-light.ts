/**
 * Display-assisted face illumination (Addendum B7) + under-display-camera keep-out patch.
 * NOTE: a web page cannot change iPhone system brightness; this only renders brighter pixels
 * at the display edges. Whether that helps tracking must be measured (A/B) on the device.
 */
import type { FaceLightMode } from '../calibration/calibration';

export const FACE_LIGHT_LEVEL = { off: 0, low: 0.28, medium: 0.5 } as const;
export const FACE_LIGHT_MAX = 0.55;

/** AUTO controller with confidence threshold, hysteresis, dwell time and minimum change interval. */
export class FaceLightController {
  level = 0;
  private lastChange = -Infinity;
  private badSince: number | null = null;
  private goodSince: number | null = null;
  constructor(
    public onBelow = 0.5,
    public offAbove = 0.75,
    public dwellOnMs = 1500,
    public dwellOffMs = 4000,
    public minIntervalMs = 3000,
  ) {}

  /**
   * Inputs are LIGHTING-related signals only (not the combined tracking confidence, which also
   * contains camera-identity / calibration / framing penalties that light cannot fix):
   * @param detectionRate recent face-detection success rate 0..1
   * @param lowLight      frame luminance below threshold
   * @param active        live camera running
   * @returns target level 0..FACE_LIGHT_MAX
   */
  update(now: number, mode: FaceLightMode, detectionRate: number, lowLight: boolean, active: boolean): number {
    if (mode !== 'auto') {
      this.level = FACE_LIGHT_LEVEL[mode];
      return this.level;
    }
    const bad = active && (lowLight || detectionRate < this.onBelow);
    const good = active && !lowLight && detectionRate > this.offAbove;
    this.badSince = bad ? (this.badSince ?? now) : null;
    this.goodSince = good ? (this.goodSince ?? now) : null;
    if (now - this.lastChange < this.minIntervalMs) return this.level;
    let next = this.level;
    if (this.badSince !== null && now - this.badSince >= this.dwellOnMs) next = Math.min(FACE_LIGHT_MAX, this.level + 0.2);
    else if (this.goodSince !== null && now - this.goodSince >= this.dwellOffMs) next = Math.max(0, this.level - 0.2);
    if (Math.abs(next - this.level) > 1e-6) {
      this.level = +next.toFixed(3);
      this.lastChange = now;
      this.badSince = null;
      this.goodSince = null;
    }
    return this.level;
  }
}

/** DOM overlay: soft warm-white glow along the LOWER display's outer edges (stage stays dark). */
export class FaceLightOverlay {
  readonly el: HTMLDivElement;
  readonly keepOut: HTMLDivElement;
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'face-light';
    this.el.setAttribute('aria-hidden', 'true');
    this.keepOut = document.createElement('div');
    this.keepOut.className = 'keep-out';
    this.keepOut.setAttribute('aria-hidden', 'true');
  }
  setLevel(level: number, region: { top: number; height: number }): void {
    this.el.style.top = `${region.top}px`;
    this.el.style.height = `${region.height}px`;
    this.el.style.opacity = String(Math.min(FACE_LIGHT_MAX, level));
  }
  setKeepOut(mode: 'none' | 'black' | 'dim', cssX: number, cssY: number, radiusPx: number): void {
    this.keepOut.style.display = mode === 'none' ? 'none' : 'block';
    this.keepOut.style.left = `${cssX - radiusPx}px`;
    this.keepOut.style.top = `${cssY - radiusPx}px`;
    this.keepOut.style.width = this.keepOut.style.height = `${radiusPx * 2}px`;
    this.keepOut.style.background = mode === 'black' ? '#000' : 'rgba(0,0,0,.6)';
  }
}
