/**
 * Face Tracking Engine — MediaPipe Face Landmarker (WASM, on-device). All runtime files
 * (WASM + .task model) are served same-origin from GitHub Pages and cached for offline use.
 * The library is code-split and loaded only when LIVE CAMERA is first enabled.
 */
import type { FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision';

export type Delegate = 'CPU' | 'GPU';

export interface DetectResult {
  faces: { x: number; y: number }[][];
  matrices: (ArrayLike<number> | undefined)[];
  inferenceMs: number;
}

export class FaceTracker {
  private lm: FaceLandmarker | null = null;
  delegate: Delegate = 'CPU';
  loading: Promise<void> | null = null;
  loadError = '';

  get ready(): boolean {
    return this.lm !== null;
  }

  load(delegate: Delegate = 'CPU'): Promise<void> {
    if (this.loading && this.delegate === delegate) return this.loading;
    this.delegate = delegate;
    this.loading = (async () => {
      const base = import.meta.env.BASE_URL;
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = {
        wasmLoaderPath: `${base}mediapipe/vision_wasm_internal.js`,
        wasmBinaryPath: `${base}mediapipe/vision_wasm_internal.wasm`,
      };
      const make = (d: Delegate) =>
        vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: `${base}models/face_landmarker.task`, delegate: d },
          runningMode: 'VIDEO',
          numFaces: 3,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
          outputFaceBlendshapes: false,
          outputFacialTransformationMatrixes: true,
        });
      this.lm?.close();
      try {
        this.lm = await make(delegate);
      } catch (e) {
        if (delegate === 'GPU') {
          // GPU delegate is unreliable on some WebKit builds → fall back to CPU.
          this.delegate = 'CPU';
          this.lm = await make('CPU');
        } else {
          this.loadError = (e as Error).message;
          throw e;
        }
      }
    })();
    this.loading.catch((e) => {
      this.loadError = (e as Error)?.message ?? String(e);
      this.loading = null;
    });
    return this.loading;
  }

  detect(video: HTMLVideoElement, timestampMs: number): DetectResult | null {
    if (!this.lm || video.readyState < 2 || video.videoWidth === 0) return null;
    const t0 = performance.now();
    const r: FaceLandmarkerResult = this.lm.detectForVideo(video, timestampMs);
    const inferenceMs = performance.now() - t0;
    return {
      faces: r.faceLandmarks ?? [],
      matrices: (r.faceLandmarks ?? []).map((_, i) => r.facialTransformationMatrixes?.[i]?.data),
      inferenceMs,
    };
  }

  dispose(): void {
    this.lm?.close();
    this.lm = null;
    this.loading = null;
  }
}
