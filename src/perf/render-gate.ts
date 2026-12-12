/**
 * T1-A-R08 render gate: WHY a frame is drawn, causes kept apart (docs/DIRECTIVE_05_SPEC.md § T1-A-R08).
 *  - continuous: playing, an easing still converging (direction buttons, 一直望住我 body turn), geometry view
 *    → every capped frame;
 *  - UI dirty / geometry change → a 2 s settle window (UI-started effects finish);
 *  - eye update only → THAT frame is drawn (parallax on the next render frame) — no settle window, so a
 *    viewer's tiny occasional movement while paused does not restart 2 s of full-rate drawing.
 */
export interface GateInput {
  /** tests / probes / external callers: always draw */
  force: boolean;
  animating: boolean;
  geometryChanged: boolean;
  dirty: boolean;
  eyeChanged: boolean;
}

export class RenderGate {
  static readonly SETTLE_MS = 2000;
  private settleUntil = -Infinity;

  /** true → draw this frame */
  decide(now: number, s: GateInput): boolean {
    if (s.geometryChanged || s.dirty) this.settleUntil = now + RenderGate.SETTLE_MS;
    return s.force || s.animating || s.eyeChanged || now <= this.settleUntil;
  }
}
