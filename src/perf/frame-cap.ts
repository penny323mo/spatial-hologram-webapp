/**
 * T1-A-R03 frame cap: a due-time scheduler that keeps the time remainder, so the average render rate
 * never exceeds the target on refresh rates that are not a multiple of it (75 / 80 / 90 / 100 Hz, ProMotion
 * changing its rate). Called once per rAF — no timers, no busy waiting.
 *
 *  - render when `now ≥ due − tolerance` (tolerance = half a display period: rAF timestamps jitter);
 *  - then `due += budget` (the remainder is kept → long-run rate ≤ 1 / budget);
 *  - more than one budget behind (a stall, idle, hidden, the first frame) → `due = now`: no catch-up burst.
 */
export class FrameCap {
  private due = -Infinity;

  /** forget the schedule (resume after suspend / hidden): the next call renders */
  reset(): void {
    this.due = -Infinity;
  }

  /** true → render this rAF. `displayMs` = the current display period estimate */
  shouldRender(now: number, budgetMs: number, displayMs: number): boolean {
    const tol = Math.min(displayMs, budgetMs) / 2;
    if (now < this.due - tol) return false;
    // behind by more than one budget → start a fresh schedule from now (never a burst of catch-up frames)
    this.due = now - this.due > budgetMs ? now + budgetMs : this.due + budgetMs;
    return true;
  }
}
