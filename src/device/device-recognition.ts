/**
 * DeviceRecognitionEngine — multi-signal, confidence-scored detection.
 *
 * Root cause RC-01: the old guess used `screen.width/height` + a narrow aspect window. On iPhone
 * Duo Safari, `screen.width` is reported to keep the FOLDED value (466) after unfolding (third-party
 * measurement), so the device fell back to "generic-phone" → single-plane window mode. This engine
 * never relies on one signal, reports what is missing, and NEVER overrides a user's confirmed choice.
 */
import { DUO_INNER_CSS } from './duo-model';

export interface RecognitionSignals {
  innerWidth: number;
  innerHeight: number;
  screenWidth: number;
  screenHeight: number;
  visualViewportW: number | null;
  visualViewportH: number | null;
  dpr: number;
  maxTouchPoints: number;
  segments: number; // window.viewport.segments length (0 if unavailable)
  posture: 'folded' | 'continuous' | 'unavailable';
  standalone: boolean;
  userAgent: string;
  orientationType: string | null;
}

export type DetectedDevice = 'iphone-duo-inner' | 'iphone-duo-outer' | 'generic-phone' | 'tablet' | 'desktop';

export interface Recognition {
  device: DetectedDevice;
  confidence: number; // 0..1
  reasons: string[];
  missing: string[];
  /** true when the result should be confirmed once by the user */
  needsConfirmation: boolean;
}

const near = (v: number, target: number, tol: number) => Math.abs(v - target) <= tol;

export function recognizeDevice(s: RecognitionSignals): Recognition {
  const reasons: string[] = [];
  const missing: string[] = [];
  const isApple = /iPhone|iPad|Macintosh/.test(s.userAgent);
  const touch = s.maxTouchPoints > 0;
  if (s.segments === 0) missing.push('viewport segments (Safari feature flag off or unsupported)');
  if (s.posture === 'unavailable') missing.push('device posture (flag off or unsupported)');
  missing.push('exact device model (not exposed to web pages)');

  // Strong signal: two segments from the Viewport Segments API
  if (s.segments === 2) {
    reasons.push('viewport reports 2 display segments');
    return { device: 'iphone-duo-inner', confidence: 0.95, reasons, missing, needsConfirmation: false };
  }
  if (!touch) {
    reasons.push('no touch input');
    return { device: 'desktop', confidence: 0.85, reasons, missing, needsConfirmation: false };
  }
  // Layout-viewport dimensions (robust to stale screen.* values). The inner panel is 669 × 951 CSS;
  // Safari toolbars reduce the long side (observed 825–902). Either orientation.
  const vw = s.visualViewportW ?? s.innerWidth;
  const vh = s.visualViewportH ?? s.innerHeight;
  const short = Math.min(s.innerWidth, s.innerHeight, Math.round(Math.min(vw, vh)) || Infinity);
  const long = Math.max(s.innerWidth, s.innerHeight);
  let score = 0;
  // toolbars only shorten the vertical axis: portrait keeps width 669, landscape keeps width 951
  if (near(short, DUO_INNER_CSS.short, 6) || (s.innerWidth > s.innerHeight && near(s.innerWidth, DUO_INNER_CSS.long, 6))) {
    score += 0.45;
    reasons.push(`width ${s.innerWidth} matches the inner panel (669 portrait / 951 landscape)`);
  } else if (near(short, 626, 6)) {
    score += 0.25;
    reasons.push(`short side ${short} ≈ 626 (older spec-derived estimate)`);
  }
  if ((long >= 780 && long <= DUO_INNER_CSS.long + 4) || (s.innerWidth > s.innerHeight && short >= 520 && short <= DUO_INNER_CSS.short + 4)) {
    score += 0.2;
    reasons.push(`other side ${s.innerWidth > s.innerHeight ? short : long} consistent with toolbars on the inner panel`);
  }
  if (near(s.dpr, 3, 0.05)) {
    score += 0.1;
    reasons.push('devicePixelRatio 3');
  }
  if (isApple) score += 0.1;
  if (s.posture !== 'unavailable') {
    score += 0.1;
    reasons.push(`device posture API present (${s.posture})`);
  }
  // Outer display of a Duo (382 × 580–618) looks like a normal phone → treated as such
  if (score >= 0.65) return { device: 'iphone-duo-inner', confidence: Math.min(0.9, score), reasons, missing, needsConfirmation: score < 0.85 };
  if (Math.min(s.innerWidth, s.innerHeight) >= 740) {
    reasons.push('large touch screen');
    return { device: 'tablet', confidence: 0.6, reasons, missing, needsConfirmation: true };
  }
  reasons.push('no foldable signature found');
  // A phone-sized viewport could still be a Duo inner display in split view → confirm once
  return { device: 'generic-phone', confidence: 0.5, reasons, missing, needsConfirmation: isApple };
}

export function readSignals(segments: number, posture: RecognitionSignals['posture'], standalone: boolean): RecognitionSignals {
  return {
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    screenWidth: screen.width,
    screenHeight: screen.height,
    visualViewportW: window.visualViewport?.width ?? null,
    visualViewportH: window.visualViewport?.height ?? null,
    dpr: window.devicePixelRatio || 1,
    maxTouchPoints: navigator.maxTouchPoints || 0,
    segments,
    posture,
    standalone,
    userAgent: navigator.userAgent,
    orientationType: (() => {
      try {
        return screen.orientation?.type ?? null;
      } catch {
        return null;
      }
    })(),
  };
}
