# Directive 04.2 — independent review (fresh-context reviewer, 2026-12-11)

Verdict: **ACCEPT WITH CONDITIONS**. No HIGH findings. The exit / re-entry and pause paths were read and confirmed: a single rAF loop, tracks stopped synchronously, no per-frame work after suspend, object URLs revoked, no upload path.

| # | Sev. | Finding | Resolution |
|---|---|---|---|
| 1 | MEDIUM | Controlled-test overrides (dots hidden, reflection off, test id) leaked into normal use: A → choose a dance → replay jumped back to the static test A; a performance after A ran without dots | `leaveTest()` on every manual choice (motion, performance, refs). Regression e2e "a controlled test does not leak into normal use" |
| 2 | MEDIUM | AC-D42-03 track-stop was vacuous in CI (no camera device) | New Chromium test with a real fake-device stream: every original track `ended` after exit, exactly one live stream after re-entry. Status updated (WebKit: no fake camera) |
| 3 | MEDIUM | Performance light was a child of the sphere: showing/hiding it changed the light count → every lit shader recompiled mid-performance | The light lives on the stage permanently; only intensity/position change |
| 4 | MEDIUM | Every ≥ 0.1° hinge change rebuilt and disposed all dot layers (shader recompiles) | Surface dots updated in place (same buffers, same material); refs keep the 0.5° rebuild |
| 5 | MEDIUM | "Replay identical" unit assertion was vacuous; replay started with a cross-fade from whatever played before | `seek(0)` after build in startPerformance / applyPerceptualTest; vacuous assertion removed; e2e compares bones after replay from Static vs Full Turn |
| 6 | MEDIUM | AC-D42-05 hand clause re-stated by the implementer, threshold close to the measured minimum | Original clause restored as authoritative; restatement marked PENDING ratification; status not claimed as passed |
| 7 | MEDIUM | `trackingHz` was the quality-tier target, P95 was the max of 16 samples, latency not recorded | Fields renamed (`qualityTargetTrackingHz`, `frameMsMax`), `trackingHzMeasured` / `latencyMeasured` = null; AC-D42-11 = PARTIAL |
| L1 | LOW | "In front of the arm" did not prove the arm lies behind | Added `charInDisc ≥ 0.2` |
| L2 | LOW | Double tap in immersive mode restored then re-hid; bounding-box tap area too large | Double tap keeps the restored UI; hit test = ray within 0.12 U of a body bone |
| L3 | LOW | Re-fade started from the raw old motion; paused motion choice stuck at the fade start | Interrupted fade starts from the last blended pose; paused choice applies at once |
| L4 | LOW | Exit left the last performance motion, kept pause, left the settings sheet open; recalibrate / scene switch during a performance | Exit restores the chosen motion, resumes play, closes sheets; recalibrate and 光球測試 stop the performance |
| L5 | LOW | Built-in shown as selected for an imported "Seed-san"; possible double load | Selection from state only; no second load while loading |
| L6 | LOW | Doc referenced `report-dynamic-vrm.json` | TEST_PLAN names the copied file `observer-dynamic-vrm.json` |
