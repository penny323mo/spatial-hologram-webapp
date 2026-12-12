# DIRECTIVE 06 — Mobile App UX Redesign & MVP Readiness (SPEC)

> Directive 07 (R28 – R37) supersedes the parts listed in `docs/DIRECTIVE_07_SPEC.md` §9 (STEP 4 tap gate, show-entry
> camera check, done-screen result); that file holds those rules now.

Status: SPEC (written and committed BEFORE any product change; acceptance numbers below are fixed here and
are not tuned after implementation). Baseline: `6a90190` (code at `bd49e64`, which only adds tracking
diagnostics on top of it). Scope: the existing PWA only (no native app, no App Store, no engine change, no
large new scene). Phase D and all graphics / tracking-parameter / scene-art / performance tuning are paused.

Authoritative inputs read for this spec: `docs/DIRECTIVE_05_SPEC.md` (U1, U2, S1, T1 lifecycle),
`docs/DIRECTIVE_04_2_SPEC.md` (WP-01 show controls, WP-01.2 immersive, WP-01.3 exit),
`docs/DIRECTIVE_04_2A_SPEC.md` (WP-00 crease line), and the code in `src/ui/*`, `src/setup/*`, `src/app.ts`,
`src/core/geometry/layout.ts`.

---------------------------------------------------------------------------------------------------------

## 1. Audit of the existing flow (baseline `bd49e64`)

Measured on duo-chromium 669 × 951 CSS px (iPhone Duo inner panel), fresh storage, real UI.

| # | Finding | Evidence (code / measurement) | Status |
|---|---|---|---|
| F01 | Home 開始 crosses the fold | `.home` (`src/ui/setup.css`) is `position: fixed; inset: 0; display: grid; place-items: center` — centred in the FULL viewport, no fold input. Measured: fold (estimated) y = 475.5, `start-show` y = 466.1 – 524.7 → the crease runs through the button. | CONFIRMED |
| F02 | First calibration success auto-enters the show | `SetupController.tick()`: `if (step === 'position' && state.ready) { calibration.update({ setupComplete: true }); this.go('show'); }` | CONFIRMED |
| F03 | Recalibration also goes straight to the show | `recalibrate()` → `redoCamera()` → `camera` → `position` → same `tick()` path as F02. | CONFIRMED |
| F04 | The picker is reachable only with a valid calibration, from Home, by pressing 開始 again | `renderHome()`: `onclick: this.ready ? pickerStep('scene') : start()`; `renderPicker` only when `this.ready`. First-time users never see it before the show. | CONFIRMED |
| F05 | The U1 e2e does not cover the first-time flow | `tests/e2e/d05-experience.spec.ts` `consumer()` pre-injects `setupComplete: true`, crease + camera profiles, then `setup.go('home')`. | CONFIRMED |
| F06 | The show bar has ~12 controls | `src/ui/show-controls.ts`: 表演, 場景, 角色, 動作, 舞蹈, 方向, 校準, 設定 (scrolling) + ▮▮, ↺, 隱藏, 返回 (fixed) = 12. Screenshot: labels clipped by the scroller. | CONFIRMED |
| F07 | Engineering items in the consumer scene menu | `show-controls.ts` scene panel: PERCEPTUAL_TESTS (立體感對照), depth-ref presets (深度參考柱), `scene-proof` / `scene-depth` (光球測試), crease redo (摺位). Visible with developer mode OFF. | CONFIRMED |
| F08 | U2 checks only part of the show panel | `d05-experience.spec.ts` U2 compares only `top(show-bar)` / `top(show-panel)` with the lowest projected joint; no horizontal test, no settings sheet, no facing panel, no hints, no download progress. | CONFIRMED |
| F09 | Settings panel nearly opaque, heavy blur, covers the feet | `.sheet` (`src/ui/styles.css`): `background: var(--glass-strong)` = `rgba(10,14,28,.86)`, `backdrop-filter: blur(26px) saturate(1.5)`. Screenshot: the settings sheet (top y ≈ 492) covers both shins and feet. | CONFIRMED |

Further baseline facts used by this spec:

* Steps: `home → device → placement → (side) → (scale) → hinge → (crease) → camera → position → show`
  (`SetupStep`). The setup sheet (`.setup`) is bottom-anchored with `max-height: max(320px, 100vh − fold − …)`
  — the `max(320px, …)` lets it grow ACROSS the fold on short viewports.
* The setup footer `setup-skip` 「略過設定，直接展示」 = `cancelSession(); go('show')` (jumps into the show).
* `app.layout` already provides `mode` (`dual` / `single`), `foldYCss`, `foldSource`
  (`calibrated` / `viewport-segments` / `estimated`), `bendBand`, the two plane rects; `app` re-lays out on
  `resize`, `visualViewport.resize`, `orientationchange`, posture change, visibility return (emits `layout`).
* Lifecycle (T1-A-R05): `home` draws one frame then stops the ONE loop; `setup` / `show` run it (idle-gated).
* Preferences persisted today: character (`spatial-hologram.character`), 一直望住我
  (`spatial-hologram.watch-viewer`), FPS. Scene (garden), motion and eye follow are NOT persisted.
* Synthetic landmark injection (`tracking.injectDetection`) is flagged `synthetic` and can never be READY.

## 2. Consumer journey (target)

```
First launch:   Welcome ─開始設定→ [1/3 擺放裝置: device → placement → (scale)]
                                  → [2/3 調整鏡頭: side → hinge → (crease)]
                                  → [3/3 確認觀看位置: camera (axis · centre · direction) → position]
                                  → 校準完成 ─返回主畫面→ Home
Welcome ─先試模擬模式→ Builder (SIMULATION, labelled)            (AC-UX-09)
Camera denied (camera step) → notice → 用模擬模式繼續 → Builder   (AC-UX-09)
Setup footer 略過 → Builder (SIMULATION)                           (AC-UX-09; replaces 略過設定，直接展示)

Home ─開始體驗→ Builder 1/3 場景 → 2/3 角色及動作 → 3/3 體驗設定 ─開始展示→ Show
Home ─繼續上次展示→ Show (last saved selection; offered only after a show was entered once)
Home ─設定→ Settings sheet (no show needed)                         (AC-UX-13)

Show: 返回 → Home · 更多 → Settings (返回內容設定 → Builder · 重新校準 → calibration → 校準完成 → Home)
```

Cold start: valid calibration → Home (AC-UX-08); otherwise Welcome if the device was never confirmed and
no demo was started, else Home with status 「未校準」.

## 3. Screen / navigation state diagram

`SetupStep` gains `welcome`, `done`, `builder`. A calibration run carries a purpose:
`purpose = 'calibrate'` (first setup, 重新校準) or `'show'` (開始展示 with the camera for a calibrated user,
which keeps the D04 viewing-position readiness gate before the show).

```
                 ┌──────────┐ 開始設定 (purpose=calibrate)
   cold start ──►│ welcome  │──────────────► device ► placement ► (side) ► (scale) ► hinge ► (crease) ► camera ► position
     │           └──────────┘                                                                    │ camera denied     │ READY
     │ calibrated     │ 先試模擬模式                    setup-skip (any setup step) ───────┐       ▼                   │
     ▼                ▼                                                                    ▼   use-sim ──► builder   │
  ┌──────┐  開始體驗  ┌─────────┐ 1/3 scene ⇄ 2/3 character ⇄ 3/3 settings ─開始展示─►┌──────┐                      │
  │ home │──────────►│ builder │◄──────────────── 返回內容設定 ──────────────────────│ show │                      │
  │      │◄──────────│         │  (上一步 on 1/3)                                     │      │                      │
  │      │◄─────────────────────────────── 返回 ──────────────────────────────────────│      │                      │
  │      │◄── 返回主畫面 ── done ◄── purpose=calibrate ◄──────────────────────────────────────────────────────────────┘
  └──────┘                           purpose=show ──► show
```

Lifecycle mapping (T1 policy unchanged): `welcome` / `home` / `done` → `home` (first frame, then the loop
stops; no camera); `builder` → `setup` (one loop, idle-gated: draws while the preview animates, stops when
nothing changes; NO camera); calibration steps → `setup`; `show` → `show`. The camera is opened only by the
camera step and by entering the show with head tracking on; never two streams; leaving the show stops it.

## 4. Wireframes (portrait, dual display; `│` = Hinge Exclusion Zone)

```
WELCOME                    CALIBRATION STEP           CALIBRATION COMPLETE       HOME
┌──────────────────┐       ┌──────────────────┐       ┌──────────────────┐       ┌──────────────────┐
│  口袋空間舞台      │       │ 第 2/3 步 · 調整鏡頭│       │      ✓           │       │ 口袋空間舞台        │
│  (cover: real     │       │ ───────────────  │       │   校準完成         │       │ ┌──────────────┐ │
│   character art)  │       │  [illustration]  │       │ 鏡頭：左側 · 115°  │       │ │ cover (last   │ │
│                   │       │                  │       │ 摺痕已對準          │       │ │ character +   │ │
├─ ─ ─ zone ─ ─ ─ ─┤       ├─ ─ ─ zone ─ ─ ─ ─┤       ├─ ─ ─ zone ─ ─ ─ ─┤       ├─ ─ ─ zone ─ ─ ─ ─┤
│ 一句介紹            │       │ short text        │       │ 下一步：揀場景同角色 │       │ ● 已校準 · 左側鏡頭 │
│ [  開始設定  ]     │       │ [ choices ]      │       │ [ 返回主畫面 ]      │       │ [  開始體驗  ]      │
│  先試模擬模式       │       │ 返回    略過      │       │                   │       │ [繼續上次展示] [設定]│
└──────────────────┘       └──────────────────┘       └──────────────────┘       └──────────────────┘

BUILDER 1/3 場景            BUILDER 2/3 角色及動作      BUILDER 3/3 體驗設定        SHOW (immersive)
┌──────────────────┐       ┌──────────────────┐       ┌──────────────────┐       ┌──────────────────┐
│ live 3D preview   │       │ live 3D preview   │       │ live 3D preview   │       │                  │
│ (character head + │       │ (selected char +  │       │                  │       │   character       │
│  body, real scene)│       │  motion preview)  │       │                  │       │   (protected      │
├─ ─ ─ zone ─ ─ ─ ─┤       ├─ ─ ─ zone ─ ─ ─ ─┤       ├─ ─ ─ zone ─ ─ ─ ─┤       ├─ ─ ─ zone ─ ─ ─ ─┤
│  …legs, feet…     │       │  …legs, feet…     │       │  …legs, feet…     │       │   …legs, feet…    │
│ 1/3 揀場景          │       │ 2/3 [char thumbs→]│       │ 頭部追蹤  ( ●)     │       │                  │
│ [thumb][thumb]    │       │ 站立|互動|舞蹈       │       │ 一直望住我 (● )     │       │ ↩  ▶ / ▮▮  ⇄  ⋯  ⌀│
│ 上一步   下一步     │       │ 上一步   下一步     │       │ [  開始展示  ]      │       │返回 播放 切換 更多 隱藏│
└──────────────────┘       └──────────────────┘       └──────────────────┘       └──────────────────┘
```

The builder / show dock always starts BELOW the character's soles (Character Protected Area, §5.2); panels
(切換內容, 更多 / 設定) open inside that dock and scroll when it is short.

Single-screen phone (`layout.mode === 'single'`): no hinge zone; Welcome / Home / Done put visual content in
the top 50 % and actions in the bottom part; builder / show use the same dock-below-the-character rule.

## 5. Safe-area definitions

### 5.1 Hinge Exclusion Zone (HEZ) — AC-UX-01 / 02

Computed by a pure function `foldZones()` (`src/ui/fold-layout.ts`) from `app.layout`, the viewport and the
safe-area insets; applied as CSS variables on `<html>` (`--hez-top`, `--hez-bottom`, `--upper-top`,
`--upper-bottom`, `--lower-top`, `--lower-bottom`, `data-fold="known|estimated|none"`) on EVERY `layout`
event (resize, visualViewport resize = Safari toolbar, orientation, posture, standalone launch, fold
change, calibration change). Nothing uses a fixed `50vh`.

* Only in `dual` mode. Centre `c = layout.foldYCss`.
* Base half-width `B = 32` CSS px.
* Bend band: if `layout.bendBand` exists, `B = max(B, (bendBand.bottom − bendBand.top) / 2 + 8)`.
* Hardware gap (`foldSource = 'viewport-segments'` with an inactive band between the two segments):
  zone = `[upper.bottom − B, lower.top + B]`.
* Estimate error: `foldSource = 'estimated'` (no calibrated crease, no segment API) adds `U = 24` px on each
  side → `±56` px at the default. `calibrated` and `viewport-segments` add 0.
* Upper region = `[safe-top, hezTop]`, lower region = `[hezBottom, H − safe-bottom]`.
* Rule: no primary button, option, input, important text or touch control may intersect `[hezTop, hezBottom]`.
  Exempt: the crease-alignment line itself and the full-screen crease drag surface (it IS the tool). Also
  exempt: decorative, non-interactive backgrounds.

### 5.2 Character Protected Area (CPA) — AC-UX-15 / 16

`src/ui/protected-area.ts`. Whenever the character is on stage (builder, show), the app samples the posed
skeleton at most every 250 ms and projects through the eye onto the display plane each ray crosses (the
same ray/plane mapping as the U2 test):

* Points: head top (`head` joint + 0.13 × character height up), `neck`, `hips`, both hands, both lower legs,
  both feet and toes, soles (`foot` joint − 0.06 × height) and a horizontal ring of 0.06 × height around each foot / toe joint (the shoe outline; on the flat lower display the toe cap toward the viewer is what reaches lowest on screen). Was 0.035 and no ring — the visual review on 2026-12-12 found platform soles touching the panel; this is a stricter protection, not a relaxation.
* Eyes: the current eye AND the viewpoint set `E = {(0,.25,.42), (±.08,.25,.42), (0,.18,.35), (0,.32,.50)} m`
  (centre, left/right, low/high) so a viewpoint change never pushes the character under a control.
* Rect = bounding box of all projected points, padded by 12 CSS px. The rect only GROWS while
  `(character, scene, layout)` stays the same (a union over motions, rotation and time → no UI jitter);
  it resets when one of them changes.
* Exposed as `app`/UI state and CSS variables `--cpa-top`, `--cpa-bottom`, `--cpa-left`, `--cpa-right`.
* Dock: `dockTop = max(hezBottom, cpaBottom + 8)`, `dockBottom = H − safe-bottom − 8`. The show bar, the
  builder panel, every sheet, the facing / switch options, hints, download progress and the restore button
  live inside `[dockTop, dockBottom]` (or, for top toasts, above `cpaTop − 8`).
* When the dock is short: panels get `max-height = dockBottom − dockTop − bar − gap` and scroll; below
  120 px the bar drops its text labels (icon-only, still 48 × 48) and an open panel becomes a single
  horizontally scrolling row. The character and projection are never scaled, moved or distorted to make room.

## 6. Visual design system

* Colour: existing tokens (`--ink`, `--cyan`, `--magenta`, `--lime`, `--amber`, `--danger`). Primary action =
  cyan→violet gradient; secondary = 1 px stroke; destructive = `--danger` text.
* Type: system font; titles 22–28 px / 700; body 15 px; captions 12.5 px. Chinese text only (no raw
  engineering identifiers in consumer screens).
* Translucent panel (`.glass-panel`): background `linear-gradient(rgba(8,12,24,.46), rgba(8,12,24,.38))`
  (alpha within 0.30 – 0.50), `backdrop-filter: blur(10px)` (6 – 12 px), 1 px `rgba(150,210,255,.22)` stroke,
  text-shadow `0 1px 2px rgba(0,0,0,.85)` for readability. Children never carry their own backdrop-filter and
  their own background alpha stays ≤ 0.12 (no stacked translucent layers). Container `opacity` stays 1 when
  open (no whole-container fading to fake translucency).
* Controls: touch targets ≥ 44 × 44 CSS px (buttons 48 px tall); switches (`role="switch"`), segmented
  controls, horizontal thumbnail pickers.
* Motion: panel / screen transitions 220 ms (`opacity`, `transform`), within 180 – 280 ms; `prefers-reduced-motion`
  removes the transform.
* Icons: inline SVG + a short label under each show-bar icon.

## 7. Acceptance criteria (fixed before implementation)

| ID | Criterion | Measurement |
|---|---|---|
| AC-UX-01 | Before any calibration (fresh storage, estimated fold) every primary control on Welcome, the calibration steps, Builder and Home avoids the HEZ | e2e: every visible `button, [role=switch], input, .glass-panel h2/p` rect ∩ `[hezTop, hezBottom]` = ∅ |
| AC-UX-02 | HEZ = §5.1 (±32, bend band, gap, +24 estimate) | unit `fold-layout.test.ts` (numbers) + e2e rect checks on every screen |
| AC-UX-03 | Upper = visual, lower = operations | e2e: all interactive elements of Welcome / steps / Done / Home / Builder / Show have `top ≥ hezBottom` (dual) |
| AC-UX-04 | Re-layout on viewport / orientation / fold / toolbar / standalone / safe-area change; no `50vh` | e2e: resize 951 → 800 → 951 and crease change → CSS vars + rects update, AC-UX-01 still holds; grep: no `50vh` in consumer CSS |
| AC-UX-05 | Single-screen phones have their own layout | e2e on `iphone-webkit` (single): Welcome / Home / Builder / Show usable, all controls on screen, ≥ 44 px |
| AC-UX-06 | First calibration success → 校準完成 → Home; never the show | Journey A |
| AC-UX-07 | Recalibration → 校準完成 → Home; scene, character, motion kept | Journey C |
| AC-UX-08 | Valid calibration → cold start on Home | Journey B |
| AC-UX-09 | Skip / camera denied / demo → Builder in SIMULATION, labelled, never calibrated, never straight to the show | Journey D + unit/e2e on `setup-skip` |
| AC-UX-10 | Builder previews (scene, character, motion change the real stage) but never enters the show early | Journeys A/B: step stays `builder` until 開始展示 |
| AC-UX-11 | 上一步 keeps selections | Journey A: back from 3/3 → 1/3 → forward: scene, character, motion, switches unchanged |
| AC-UX-12 | Every choice (scene, character, motion, facing, eye follow, tracking, controls) can be made before the show | Journey A |
| AC-UX-13 | Settings, scene and character reachable without starting the show | e2e: Home → 設定 sheet opens; Home → 開始體驗 reaches scene + character |
| AC-UX-14 | Panels alpha 0.30–0.50, blur 6–12 px, no stacked translucent layers, opacity 1; blur cost measured | e2e computed styles of every consumer panel; perf probe (blur 10 px vs none) recorded in the report |
| AC-UX-15 | No consumer control (show bar, sheets, switch/facing options, settings, hints, toasts, download progress, restore) intersects the CPA (head, body, shins, feet, soles) | Journey E: every open panel × every character × representative motions × 5 viewpoints × 2 creases × 2 viewport heights: rect ∩ CPA = ∅ |
| AC-UX-16 | CPA from the real projection; when short the UI scrolls / collapses; the character is never rescaled | e2e at 669 × 760: panels scroll, character scale/projection identical to 669 × 951 run (same world transform) |
| AC-UX-17 | With a panel open the preview change stays visible | e2e: open 切換內容, pick another motion → the CPA region (character) is not covered and `charMotion` changed |
| AC-UX-Q1 | Touch targets ≥ 44 × 44 | e2e on every consumer screen |
| AC-UX-Q2 | Transitions 180–280 ms | e2e computed `transition-duration` of panels / screens |
| AC-UX-Q3 | No full rebuild on selection (focus + DOM identity kept), no selection reset, no repeated download | e2e: tapping a motion keeps the same element node for the builder panel root; a re-picked loaded character does not re-download |
| AC-UX-Q4 | Show bar ≤ 5 primary controls; engineering items absent in consumer mode, present in developer mode | e2e |
| AC-UX-Q5 | Recalibrate and clear data are separate controls; clear needs an in-page confirm | e2e |
| AC-UX-P1 | Home does not render continuously; one loop; one camera stream; leaving the show stops the camera | e2e: rAF renders on Home over 2 s ≤ 1; `loopStarts` / getUserMedia counters as in WP-01.3 |

## 8. Mandatory journeys (real clicks / touches)

Rules: real `click` / `touchscreen.tap` on visible elements only. The tests never write `setupComplete`,
never call `setup.go(...)` / `app.setLifecycle(...)`. Where camera hardware is missing, CONTROLLED SENSOR
INPUT is allowed and is always labelled as such in evidence: Chromium's fake camera device
(`--use-fake-device-for-media-stream`, a real MediaStream) plus a controlled face-landmarker stub
(`app.tracking.tracker.detect` returns landmarks of a simulated viewer that follows the on-screen prompts —
the same physical camera model as `screen-centred-setup.spec.ts`). Everything after the landmarker (estimator,
fusion, filter, readiness, frame identity) is the real code. Runs locally on Chromium with the Metal GPU
(`--use-angle=metal`; SwiftShader cannot reach the 24 fps readiness floor).

* **A** fresh storage → Welcome → 開始設定 → device (Duo) → placement → left camera → hinge → crease →
  camera (enable camera, axis test, centre, direction) → position READY → 校準完成 → 返回主畫面 → Home →
  開始體驗 → 蝴蝶花園 → 下一步 → Mint → 舞蹈 → a dance → 下一步 → facing (一直望住我) → 開始展示 → 暫停 →
  切換內容 → another motion → 返回 → Home.
* **B** reload (calibrated) → Home (no Welcome, no calibration) → 開始體驗 → 花園舞台 → Vivi → 開始展示 → 返回.
* **C** show → 更多 → 重新校準 → calibration → 校準完成 → Home; scene / character / motion unchanged →
  開始體驗 → 開始展示.
* **D** camera permission denied → clear notice → 用模擬模式繼續 → Builder (「模擬模式」 label) → scene →
  開始展示 → show is SIMULATION, `setupComplete` false.
* **E** fold & panels: default crease and an off-centre crease (+40 px); 669 × 951 and 669 × 800; standalone
  (`display-mode: standalone` emulation) and Safari; known (calibrated) and unknown (estimated) fold; every
  consumer panel open; all 6 characters; motions Idle / Wave / Step / Reach / Dance: Groove / Dance: Full Turn;
  5 viewpoints. Checks AC-UX-01/02/03/15.

## 9. Targeted test plan (G1)

New:
* `tests/unit/fold-layout.test.ts` — HEZ numbers (estimated / calibrated / segments / bend band / single mode),
  dock computation, short-dock collapse thresholds.
* `tests/unit/protected-area.test.ts` — ray/plane projection, union growth/reset, padding.
* `tests/unit/setup-flow.test.ts` — controller: `purpose` routing (calibrate → `done`, show → `show`), skip →
  `builder`, initial step selection (welcome / home).
* `tests/e2e/d06-journeys.spec.ts` — Journeys A–D (Chromium + GPU + fake camera + controlled landmarker),
  screenshots 01–12, one video (Journey A).
* `tests/e2e/d06-layout.spec.ts` — Journey E + AC-UX-01/02/03/04/05/14/15/16/17/Q1/Q2/Q4/Q5/P1.

Directly affected existing tests (updated to the new consumer controls, then re-run): `show-controls.spec.ts`
(lifecycle / exit / camera stop), `d05-experience.spec.ts` (U1/U2 → superseded, see §10), `t1-phase-c.spec.ts`
(R17 export via 更多), `t1-thermal.spec.ts` (covered state via 更多), `screen-centred-setup.spec.ts`,
`crease-calibration.spec.ts`, `butterfly-garden.spec.ts`, `character-motion.spec.ts`, `pwa-upgrade.spec.ts`,
`ui-layout.spec.ts`, `setup-hud.spec.ts` (setup-skip). Evidence generators of past directives
(`d042-evidence`, `d05-evidence`) reproduce the superseded UI for their historical reports: they are neither
modified nor re-run (their consumer selectors are expected to fail on the D06 UI). Plus `npm run build`
(typecheck + build) and the unit suite. NOT run: full regression, full Virtual Observer, unrelated graphics.

## 10. Superseded UI behaviour

| Old | Source | D06 replacement |
|---|---|---|
| `position` READY → `setupComplete` + show | D04 F2 path in `tick()` | READY → `done` (purpose calibrate) → Home; purpose show keeps → show |
| Home `開始` (centred in full viewport), `open-dev` link on Home | D04 / D05 | Welcome / Home in the lower region; developer mode only in Settings → 進階 |
| U1 picker after Home, only when calibrated (`pick-*`, `preview-go`) | D05 U1 | Builder for everyone (`scene-card-*`, `char-card-*`, `motion-*`, `opt-*`, `builder-go`) |
| U2 "bar / strip below the lowest joint" check | D05 U2 | AC-UX-15 full-rect CPA check on every consumer control |
| 12-control show bar + option strip (`show-*`) in consumer mode | D04.2 WP-01.1, D05.1 U2 | ≤ 5 controls (`bar-back`, `bar-play`, `bar-switch`, `bar-more`, `bar-hide`); the old engineering bar remains in DEVELOPER mode only |
| 立體感對照 / 深度參考柱 / 光球測試 / 摺位 tools in the consumer scene menu | D04.2 / D05 | developer mode only |
| `setup-skip` 「略過設定，直接展示」 | D04 WP-04 | 「略過，用模擬模式」 → Builder (never the show) |
| Settings sheet 86 % / blur 26 px over the stage | D04 | translucent consumer settings sheet inside the dock (§5.2, §6); the old sheet remains for developer mode |
| 重新校準 on the show bar and on the Home picker | D04.2 WP-01.1 / D05 U1 | Settings (更多) → 重新校準, separate from 清除本機資料 |

Unchanged: tracking, calibration and projection math; the calibration step contents (device, placement,
side, scale, hinge, crease, camera, position) other than their placement and progress header; WP-01.2
immersive restore (tap empty space, restore button ≥ 44 px); WP-01.3 exit (tracks stopped, one loop);
T1 lifecycle; one-finger drag rotates the character.

## 11. Definition of Done mapping

IMPLEMENTED (code merged) · TARGETED_TESTED (G1 runs above) · VISUALLY_REVIEWED (screenshots 01–12 + video
read by hand, CPA / HEZ overlays) · LIVE_VERIFIED (deploy + verify-live + journeys against the live URL) ·
MVP_READY_FOR_OWNER_REVIEW (all 11 DoD items) · DEVICE_VALIDATION_PENDING (real iPhone Duo hardware: fold
position, Safari toolbar, camera, blur cost on device — not claimable from desktop runs).

---------------------------------------------------------------------------------------------------------

# D06-S — Spatial Continuity & Perceptual Calibration (Supplement, P0)

Merged from the two supplements ("Spatial Continuity & Perceptual Calibration" and "Ground Continuity,
Calibration Visibility & Natural Depth References", Owner screenshot IMG_0750). Does NOT replace or delay
the consumer UX above. Written before any product change; thresholds below are fixed here.

## S1. Target effect

From the normal viewing position (and while moving ±100 mm), the viewer sees ONE continuous, flat virtual
stage that runs from the lower display, across the crease, into the space behind the upper display; the
character stands still on it (no sliding feet, no drift against the ring). The two displays must not read
as two pictures. Engineering numbers never replace the Owner's perceptual acceptance.

## S2. Verified findings (baseline `bd49e64`)

| ID | Finding | Verification | Status |
|---|---|---|---|
| SC-01 | Meadow = two terraces: front `soil(…, groundY + 0.002)`, back `soil(…, floorY)` with `floorY = groundY − FLOOR_SINK_U` (0.3 U); each `soil()` call draws its own relief (`rnd()`), its own colour phases `ph`, and grass / stones / flowers are placed per terrace (`back ? floorY : groundY`). | `src/world/garden.ts` L238–L366, `src/scenes/proof-scene.ts` L69, L766–L782. Height step in mm measured in the browser (S8 evidence). | CONFIRMED (code) |
| SC-02 | No single regular coplanar lattice across the crease. `surface`: one grid per PHYSICAL panel, each centred on its own panel (`quadGrid` offsets `ou/ov`); `world` / `hybrid`: jittered (`seeded()`), sunk to `−0.3 U`, plus wall / mid / dust layers. | Reproduced (`tests/unit/sc-repro.test.ts`, eye [0, .25, .42], 110°, 669 × 951): surface pitch near the fold lower 0.273°, upper 0.520°, across the fold 0.237°; one horizontal plane y = 0: 0.270° (0.264° just behind the fold). The directive quoted 0.200° across the fold; this model gives 0.237° (hinge gap + per-panel centring). | CONFIRMED |
| SC-03 | `Character.applyGroundLock()` corrects Y only; X/Z sliding (Idle hips sway, `watchViewer` body yaw about the root, Turn) is not constrained. | Code read; measured in S8 (A–F). | TO MEASURE |
| SC-04 | Meadow colour test samples colours at the crease only; Virtual Observer validates the character silhouette with decor as black occluders — neither proves ground continuity or a planted character. | `tests/e2e/butterfly-garden.spec.ts`, `src/verify/virtual-observer.ts` | CONFIRMED |
| SC-05 | Engineering posts (3 posts with coloured caps = `depth-refs` 'spread') reach the consumer show: perceptual test E/F sets `depthRefsOn = true`; leaving it (`leaveTest`, `setGarden(true)`, `setBackdrop`) never resets it, and the garden backdrop ≠ 'black' makes them visible. `developerMode` is persisted in the calibration (a single tap on Home 開發者模式 or `?dev=1` keeps every later launch in engineering presentation). | Code read: `proof-scene.ts` L414, L471, L607, L1440–L1461, `app.ts` L273/L286; state-flow e2e (S8-F). | CONFIRMED (code) |
| SC-06 | Fold-offset alignment (直線對齊): the setup sheet covers most of the vertical rod (sheet up to `max(320px, …)` over the lower display); `beginFoldAlign()` swaps the hero to a geometry column and is only restored by `confirmFold()`. | Code read; measured in S8-E. | CONFIRMED (code) |

D04.2A O-2 (sunken back meadow, two ground levels, jittered sunk dot floor) is SUPERSEDED by S3.

## S3. Reference geometry (independent of the scene code)

* World frame: the projection chain's (x right, y up, z toward the viewer), metres; the lower display surface
  is y = 0; the stage anchor `A = layout.stageAnchor` (y = 0) is the ring centre and the character root.
* Ground plane G: y = 0 everywhere — in front of AND behind the crease (it is the plane of the lower display,
  continued behind the hinge, seen through the upper display).
* Lattice Λ: points `(A.x + i·p, 0, A.z + j·p)`, i, j integers, pitch **p = 5.0 mm**, one origin (A), no jitter,
  no per-panel origin, x within ±0.6·W of the panel width, z from the near edge to `fold − 0.45 m`; dot size
  in metres (perspective); brightness falls off with distance (a fixed function of world position only).
* Both displays render the SAME world buffers with the two off-axis cameras from the SAME eye snapshot (already
  so: `DualPlaneRenderer.render`). No background images, no CSS transforms, no 2D warp.
* Ground truth for observer tests (S6) is built from the TRUE physical geometry and Λ formulas in the test,
  never from the scene's dot buffer or the production calibration.

## S4. Products

* **點陣舞台 (Reference Stage)** — a consumer scene AND the engineering baseline: black background, Λ (pale
  blue-white), one soft glowing ring at A, the character, a contact shadow, sparse world-space light motes
  (deterministic, static positions, natural parallax). No grass, lanterns, stones, posts, walls, curtains.
* **Continuous meadow** (after the Reference Stage passes S6): ONE ground mesh spanning front and back with a
  single height function `h(x, z)` (gentle relief, `h ≡ 0` at the stage disc so the feet / ring / shadow sit
  on y = 0), a single world-space colour function `c(x, z)`, one blade scatter over the whole ground from one
  seeded sequence (density a function of world position only), shared lights / material. Default height step
  front ↔ back: 0. Phase B LOD order kept (far blades thinned first, by distance not by "behind the fold").
* **Natural depth cues only** in consumer scenes: meadow — flowers, stones, butterflies, distant plants; dot
  stage — lattice, ring, contact shadow, light motes. Engineering posts / coloured test balls / 光球測試 only
  in developer mode with the explicit diagnostic switch.

## S5. Perceptual calibration (Stage B + C), integrated into D06 step 3/3

Parameter study first (S6 unit test `perceptual-sensitivity`): for each candidate, the observer-visible
effect per unit error at the centre eye. Offered only if (a) it is observable on the lattice (≥ 0.1° kink /
offset per adjustment step) and (b) safe (bounded range, one physical meaning, never changes the character
scale):

| Control | Physical parameter | Range / step | Observable as |
|---|---|---|---|
| 前後傾斜 | hinge angle trim on top of the confirmed angle | ±10°, 1° | the back half of the lattice tilts up / down: front-to-back lattice lines kink at the crease |
| 摺痕對位 | crease position `foldYCss` | ±24 px, 1 px | lattice rows step at the crease |
| 水平偏差 | camera lateral correction `xCorrectionMm` | ±10 mm, 1 mm | lattice columns kink sideways at the crease |
| 回復自動估算 | restore the automatic values | — | — |

Only the controls the study shows observable AND safe ship; the others are documented and omitted. One
parameter changes per tap; nothing is fitted jointly.

**Study result (`tests/unit/perceptual-sensitivity.test.ts`, centre eye, 110°, left camera):**

| Candidate | one step at the centre | at x ±100 mm | Ships? |
|---|---|---|---|
| hinge trim 1° / 2° | 0.042° / 0.087° (kink) | 0.15° / 0.31° | NO (below 0.1° at the centre) — a hinge error shows when moving; Stage C 「唔一致」 sends the user back to the hinge-angle step |
| crease 1 px / 3 px | 0.019° / 0.058° | same | NO — the crease keeps its own direct physical alignment step (WP-00) |
| lateral 1 mm (`xCorrectionMm`) | 0.219° (kink) | 0.21° | YES: ◀ / ▶ 1 mm, ±10 mm around the automatic value |

Guide lines of Stage B run from `A.z + 30 mm` to `fold − 120 mm` (they end before the bottom bar and before the
instruction card at the top of the upper display); concentric rings 10 / 20 / 30 mm at A; the character is
hidden during Stage B / C. The fold-offset alignment (直線對齊) uses the same layout: instruction on the upper
display, a compact control row at the bottom, a 隱藏介面 toggle.

Stage B screen: black, Λ, three long front-to-back lines crossing the crease (centre, left, right), a
concentric ring set at A; instruction 「請望住上下屏幕嘅點陣，調整至睇落係同一塊平坦舞台。」; controls in a
compact translucent bar in the lower display's free band (below the lattice's reference lines' screen
extent is impossible — they cross the whole display — so the bar sits at the bottom edge, ≤ 64 px tall, and
a 隱藏介面 toggle hides it; tap anywhere to bring it back).
Stage C: 「請慢慢向左、再向右移動，然後返回中央。」 with live tracking; confirm 「平面保持一致」 / 「唔一致」
(→ back to Stage B). Skipping is allowed and recorded as `perceptual: 'skipped'` (never as validated).
Stored `perceptual = { version: 1, status: 'confirmed' | 'skipped', hingeTrimDeg, foldDeltaPx, xDeltaMm,
key }` with `key` = device profile · viewport W×H · orientation · camera role · hinge angle source; invalid
(ignored, status shown as 需要重新確認) when the key changes.

## S6. Acceptance criteria (fixed)

Observer reconstruction (math, `tests/unit/observer-continuity.test.ts`): production renders world point W
to a screen pixel with the PRODUCTION layout and eye; the observer at the TRUE eye sees that pixel at its TRUE
physical position; error = angle(true eye → that pixel, true eye → W_true). Coverage: eyes centre, x ±100 mm,
y 0.18 / 0.32 m, z 0.35 / 0.50 m; hinge 90° / 110° / 135°; camera left / right; static, moving (100 mm/s),
reversal, stop (dynamic cases use the real One-Euro filter + render-lag model of R09).

| ID | Metric | Pass |
|---|---|---|
| AC-SC-01 | every dot of the reference stage is on Λ (|i − round(i)|, |j − round(j)| ≤ 1e-6, y = 0 exactly), from ONE buffer | unit |
| AC-SC-02 | ring centre = A; character root XZ = A (static hero); contact shadow centre within 1.0 mm of the feet midpoint; both cameras from the same snapshot | unit + e2e |
| AC-SC-03a | static cases: dot position error max ≤ 0.05°, p95 ≤ 0.02°; cross-crease line kink ≤ 0.05°; adjacent angular pitch across the crease within 5 % of the G-plane value | unit |
| AC-SC-03b | dynamic cases: max and p95 of position error, stage-centre drift — RECORDED with the frame and time of every excursion > 0.2° (no means only) | unit (recorded; limits are R09's) |
| AC-SC-03c | negative controls each FAIL AC-SC-03a: upper lattice shifted ½ pitch; back ground lowered 19 mm; hinge 110° rendered for a true 120°; 100 ms tracking delay at 100 mm/s; character sliding 2 mm | unit |
| AC-SC-04 | static hero, eye moving ±100 mm: character root + feet world XZ change ≤ 0.1 mm | e2e |
| AC-SC-05 | Idle / Wave / Greeting over 10 s: each foot's sole contact point XZ range ≤ 1.0 mm, Y range ≤ 1.0 mm | e2e |
| AC-SC-06 | dances: per foot, during contact phases (sole ≤ 1.5 mm above its minimum), XZ slide ≤ 1.5 mm per phase; swing phases free | e2e |
| AC-SC-07 | 一直望住我 with the eye sweeping ±100 mm: feet XZ slide ≤ 1.0 mm (head / eyes / upper body take the turn first) | e2e |
| AC-SC-08 | ring / stage world position constant to 1e-6 m over every case; shadow follows the feet (AC-SC-02) | e2e |
| AC-SC-09 | meadow: one ground mesh across the crease; every ground vertex y = h(x, z); front/back default step 0; colour c(x, z) continuous (no term depending on front / back) | unit + e2e (scene graph) |
| AC-SC-10 | meadow rendered at the centre eye (and ±100 mm, quality levels 0 / max): median colour of the 12 px bands above / below the crease ΔE76 ≤ 6 (baseline measured first); gradient-energy ratio of the bands 0.6 – 1.6 | e2e (before / after) |
| AC-SC-10 note | **Clarification made AFTER the first run (2026-12-12), thresholds unchanged, disclosed for Owner review:** the first run put the character's prop arm and flower stems inside the right 12 px band (full-scene gradient ratio 0.78 – 3.78, varying run to run with the idle sway); the BEFORE build showed the same effect (up to 2.6). The colour limit (ΔE ≤ 6) stays asserted on the full scene; the texture limit (0.6 – 1.6) is asserted on the GROUND layer (ground + grass; character, its shadow and decor hidden), because objects crossing the band are not ground texture. Full-scene ratios are recorded in the evidence JSON. | e2e |
| AC-SC-11 | consumer mode (developerMode off) after first calibration, recalibration, scene switch, reload, developer on → off, every former perceptual test: `refs.visible = false`, no depth-test scene / balls; developer mode, when on, shows a visible badge with one-tap off | e2e |
| AC-SC-12 | calibration references (直線對齊 column; Stage B lattice lines) — projected screen extent ∩ any visible UI rect = ∅ except the bottom ≤ 64 px bar of Stage B, which the 隱藏介面 toggle removes; the crease column is fully visible top → bottom | e2e |

Evidence (S8): same conditions before / after (same eye path, hinge, character, motion, aspect): 1 black
lattice fixed view, 2 lattice moving view, 3 continuous meadow, 4 static character + ring, 5 Idle + ring,
6 dance + moving observer, 7 sudden left/right reversal + stop — product frames AND observer-reconstructed
frames (Virtual Observer of a folded device), each reviewed by hand. Recorded states:
GEOMETRY_VALIDATED · SPATIAL_CONTINUITY_VALIDATED · FOOT_CONTACT_VALIDATED · OBSERVER_RECONSTRUCTION_VALIDATED ·
CONSUMER_UX_VALIDATED · DEVICE_VALIDATION_PENDING · OWNER_PERCEPTUAL_ACCEPTANCE_PENDING.

Order: Reference Stage + S6 math first; meadow only after it passes; if the new stage shows no measurable
improvement, stop and report the root cause.

## S9. D06-S targeted tests (G1)

`tests/unit/sc-repro.test.ts` (SC-02 reproduction) · `tests/unit/observer-continuity.test.ts` (AC-SC-03a/b/c) ·
`tests/unit/perceptual-sensitivity.test.ts` (S5 study) · `tests/e2e/d06s-continuity.spec.ts` (AC-SC-01/09/10,
before / after) · `tests/e2e/d06s-feet.spec.ts` (AC-SC-02/04–08) · `tests/e2e/d06-layout.spec.ts` (AC-SC-11 + D06
Journey E / ACs) · `tests/e2e/d06-journeys.spec.ts` (Stage B / C walked by taps in Journeys A / C) ·
`tests/e2e/d06s-evidence.spec.ts` (S8 frames, before / after).

## S10. Finding during implementation: translucency never blurred on Chromium (pre-existing)

The production CSS carried only `-webkit-backdrop-filter`: the minifier merged the two hand-written forms and kept
the prefixed one, so Chromium-based browsers drew every glass surface without blur (Safari / iOS were not
affected). Fixed by writing the standard property only (the build adds the prefix) and pinning `build.cssTarget`;
AC-UX-14 measures the computed `backdrop-filter` of every consumer panel.

## S11. AC-UX-14b — blur fallback on software compositors (added after the first Linux CI run, disclosed)

Measured (Chromium, `--disable-gpu --disable-gpu-compositing`, 626 × 860): with the 設定 sheet open, 25 frames in 4 s
(p95 1.4 s) at blur 10 px vs 75 frames at blur 0; with GPU compositing no measurable difference (rAF p50 / p95
16.7 ms both). Before D06 Chromium had no blur at all (S10), which is why the earlier CI never paid this cost.
Rule: if a glass panel is shown and two consecutive 2 s windows are each under 7.5 fps or contain a > 400 ms stall
(a single stall — e.g. a character download — spoils one window only), the session switches the blur off; a software WebGL renderer (SwiftShader / llvmpipe — no GPU raster for the compositor either)
switches it off from the start (second Linux CI run: the slow-frame watch alone left the always-visible chips and bar
blurring); the fallback covers every glass surface of the page
(`data-blur="fallback"`, reported in `consumer.state.blurFallback`); alpha, stroke and text shadow stay. AC-UX-14's
6–12 px applies where the compositor sustains it; the fallback is reported, never hidden. Device behaviour on the
iPhone (GPU compositing) stays DEVICE_VALIDATION_PENDING.

---------------------------------------------------------------------------------------------------------

# D06-C — Interactive Visual Calibration & Consumer Calibration UX (Addendum, P0)

Written before any change for this addendum; every decision rule below is fixed here and the numbers that
fill the tables come from the tests named in C8.

## C1. Research basis (what was read)

* Ponto, Gleicher, Radwin, Shin, *Perceptual Calibration for Immersive Display Environments*, IEEE TVCG 2013
  (PMC3671588) — read (page partly truncated). Transferable: one aligned feature cannot separate two coupled
  parameters (their eye-offset / disparity line); a second, motion-based judgement picks the point on it; a fit
  quality gate (R²) decides whether a calibration is trusted. Not transferable: CAVE walls, shutter-glasses stereo.
* *Interactive Visual Calibration of Volumetric Head-Tracked 3D Displays*, CHI 2017 (DOI 10.1145/3025453.3025685)
  — **full text not accessible** (ACM 403; thesis PDF 403). Only the abstract was read: viewpoint calibration by
  visually aligning rendered patterns, more accurate than manual tuning, within about one degree; patterns and
  display shapes compared. Used only as the principle "two features at different depths coincide along one line
  of sight — a geometric reference independent of the tracker". No numbers from it are relied on.
* Neither study used a folded two-plane phone with a monocular face tracker; nothing is assumed to carry over.

## C2. Parameter inventory and identifiability (method fixed here)

Parameters: camera side · camera orientation / mirror · eye position X Y Z · viewing distance · horizontal FOV ·
physical screen scale · hinge (crease) position · hinge angle · camera offset (inset / distance from the fold /
lateral correction) · tracking gain · projection alignment.

Injected reference errors: hinge 5° · crease 3 px · screen scale 2 % · camera inset 5 mm · camera fold distance
5 mm · HFOV 5° · IPD 5 mm (distance scale) · lateral tracking gain 10 % · lateral eye correction 5 mm · mirror
flip · side swap. Production eyes come from the REAL estimator path (`viewer-sim.estimate`) for tracking errors
and from the faulty layout for display errors.

Patterns (all on the true world geometry): **A** centre line (front→back across the crease) · **B** side lines
x = ±20 mm · **C** diagonals · **D** ring r = 30 mm + cross at the stage centre · **E** full lattice · **F** star –
ring depth pair (star 40 mm above the ground 60 mm behind the crease, ring on the lower glass).
Viewpoints: centre (0, 0.25, 0.42) · x ±100 mm · y 0.18 / 0.32 · z 0.35 / 0.50.
Metric per (error, pattern, viewpoint): max perceived angular displacement of the pattern's points and the
cross-crease kink of its lines (observer reconstruction, D06-S §S6).

Decision rules:
* **visible** at a viewpoint: metric ≥ 0.1° for the reference error (same rule as S5).
* **single-view**: visible at the centre with at least one pattern.
* **multi-view**: not visible at the centre, visible at x ±100 mm.
* **estimate only**: visible nowhere.
* **confounded pair (a, b)**: correcting b alone (best scalar fit) removes ≥ 70 % of a's displacement field at
  EVERY viewpoint → they cannot be told apart and only their combined effect is calibrated.
* **automatic**: obtained without user judgement (sensor / profile / estimator) — listed separately.
A single centre view may never be reported as calibrating multi-view parameters.

## C3. Consumer flow (normal mode — 快速視覺校準)

1. **自然觀看位置** — sit at the screen centre, look at the stage; the eye position and distance are estimated
   automatically; camera side confirmed (picture choice, never "sit in front of the camera").
2. **視覺直線對齊** — lattice + centre / side / diagonal lines + ring + cross; an eye-test style A / B / C choice
   between candidates of the single-view parameter(s) (C4), then live fine adjust, 復原, 自動估算, 確認.
3. **虛擬地面確認** — lattice ground, glowing ring, a real 3-D sphere with contact shadow, a few reference lines;
   answers 地面平坦 / 摺位向上凸起 / 摺位向下凹陷 / 左右高低不一致 / 未能判斷 map only to parameters C2 marks as
   correctable that way; corrections bounded, previewed live; circles are never forced round.
4. **多視點驗證** — 「試吓由左邊望過去，令星星落入圓環中央」 and the same from the right (C6); replaces the
   axis test + RETURN_TO_CENTRE + direction check in normal mode when its checks pass.
5. **完成** — store settings with a confidence level, a short completion view, back to Home (never the show).

**Advanced mode** (進階校準 / 故障排除) keeps the full AxisCalibrator, direction check, fold alignment and fine
controls; entered only on insufficient data, unknown direction, a failed check, a user request or visible
distortion. Estimated / skipped states are labelled as such and never stored as precise.

## C4. STEP 2 candidates

Candidates are REAL parameter values rendered through the projection with the same eye and the same scene (never a
warped image). Round 1: three candidates spaced s around the automatic value; the pick becomes the centre of round 2
with s/2; three rounds. Then ◀ / ▶ fine steps, 復原 (previous), 自動估算 (automatic value), 確認. Which parameter(s)
STEP 2 offers is decided by C2 (single-view and correctable).

## C5. STEP 3 answers

Each answer maps to the multi- or single-view parameter C2 shows produces that appearance (bulge / dip ↔ the
parameter whose error tilts the back lattice; left-right height ↔ the one that rolls it). Bounded steps, live
preview, at most three rounds; 未能判斷 keeps the estimate and lowers the confidence.

## C6. STEP 4 star – ring alignment (independent geometric reference)

The ring R is drawn ON the lower glass (zero parallax: its screen position does not depend on any eye estimate);
the star S is a world point at depth. They coincide for the viewer exactly when the TRUE eye lies on the line S–R
(through the true display geometry). At the user's confirmation the app records: raw face landmarks summary (eye
pixel positions only, no image), the filtered eye, the expected geometric line, the confirmed tracked eye, the
projection residual (angle between the true line and the rendered star), and the motion direction / ratio since
the start. Two lines (left, right) give a least-squares solve for lateral offset and lateral gain; the sign of the
motion checks mirror / side. Rules: the star position, the ring and the line are computed from the display geometry
only (no tracking quantity), so the target cannot be "made" by the parameters being estimated.

## C7. Acceptance (fixed)

| ID | Rule |
|---|---|
| AC-VC-1 … 3 | the C2 table is produced from injected hinge, crease, scale, camera offset, FOV, eye / distance and gain errors, with the classification above |
| AC-VC-4 | a pattern × error detection matrix (visible / not, per viewpoint) |
| AC-VC-5 | after the STEP 4 solve on injected lateral offset (±10 mm) and gain (±20 %): recovered within 1.0 mm / 3 %; the max error over centre and x ±100 mm drops ≥ 50 % and no viewpoint gets worse by > 0.01° |
| AC-VC-6 | a correction that would improve the centre but worsen any side viewpoint by > 0.02° is rejected by the solver guard |
| AC-VC-7 | a new calibration replaces a stored valid one only if its residual on the same alignment data is ≤ the stored one's; otherwise the stored one is kept and the user is told |
| AC-VC-8 | mirror flip → detected by STEP 4 (motion against the expected side) → advanced mode; tracking lost during STEP 4 → nothing recorded, retry; camera switch → calibration marked stale |
| AC-VC-9 | flow metrics (old vs new): head movements required, taps, time to complete — measured with the simulated viewer through the real UI |
| AC-VC-10 | UI: one question per screen, progress shown, controls in the lower safe band, never across the crease, never over a calibration pattern (projected extents vs UI rects = ∅), all adjustments live |

## C8. Tests (G1)

`tests/unit/calibration-identifiability.test.ts` (C2 table, AC-VC-1…4) · `tests/unit/star-ring-solver.test.ts`
(AC-VC-5…8) · `tests/e2e/d06c-calibration.spec.ts` (journey through the new flow, AC-VC-9 / 10, screenshots,
recording). Reported: old vs new flow comparison, head moves, taps, time, per-step screenshots, first-use recording,
before / after geometric errors per viewpoint, parameters that remain estimates.

## C9. Results — identifiability (`tests/unit/calibration-identifiability.test.ts`, `docs/evidence/d06c/identifiability.json`)

Reference error → class (centre max / side max of the most sensitive pattern, observer reconstruction):

| Parameter (reference error) | Class | Centre | x ±100 mm | Patterns that show it at the centre |
|---|---|---|---|---|
| hinge angle (5°) | single-view | 3.14° | 3.40° | A, B, C, E, F (the camera rides the upper panel, so a hinge error also moves the eye estimate) |
| crease position (3 px) | multi-view | 0.087° | 0.14° | none at the centre; B, C from the sides |
| screen scale (2 %) | single-view | 0.34° | 0.39° | A, B, C, E, F |
| camera inset (5 mm) | single-view | 1.11° | 1.03° | A, B, C |
| camera distance from the fold (5 mm) | single-view (weak) | 0.37° | 0.41° | C only (diagonals) |
| HFOV (5°) | single-view | 0.74° | 1.52° | B, C (side lines / diagonals) |
| IPD / distance scale (5 mm) | single-view | 1.09° | 1.11° | A, B, C |
| lateral tracking gain (10 %) | single-view at the centre (camera is off-centre), separable from offset only with ≥ 2 viewpoints | 1.09° | 2.96° | A, B, C |
| lateral eye correction (5 mm) | single-view | 1.11° | 1.03° | A, B, C |
| mirror flip | **multi-view** | 0.064° | 41° | none at the centre |
| camera side swap | single-view (gross) | 21° | 21° | all |

Confounded (one correction removes ≥ 70 % of the other everywhere): camera inset ⇄ lateral eye correction
(identical, k = −1.00) · hinge angle ⇄ camera distance from the fold (5° ≈ 38 mm) · camera side swap ⇄ ~99 mm of
lateral offset (a gross error the side step / motion sign must catch; the fine lateral range cannot).

Consequences for the flow:
* **automatic / estimate**: eye position (estimator), screen scale (device profile; ruler in advanced), IPD (population
  63 mm — estimate only, it scales distance), HFOV (profile; estimate), camera distance from the fold (profile — not
  separable from the hinge angle by eye), crease (segments or the crease step).
* **STEP 2 (single view)**: the combined lateral offset (inset ⇄ lateral correction) — lines A / B / C show it at the
  centre (≈ 0.22°/mm).
* **STEP 3 (single view)**: hinge angle — the back lattice tilts (bulge / dip).
* **STEP 4 (two viewpoints)**: lateral gain separated from the offset; mirror flip (invisible at the centre) and the
  tracking direction.

## C10. STEP 4 design history (exposed by the tests, rules unchanged)

1. Star floating above a ring, both drawn on the lower glass for the TRACKED eye — **circular**: two images on one
   physical plane coincide whenever the tracker says so; no head position reveals anything (all AC-VC-5 cases failed).
2. Ring centred on the crease, drawn for a fixed viewpoint N — non-circular but **insensitive**: 0.018 mm of break on
   the ground per mm of eye offset.
3. **Adopted**: a gun-sight ground line (ring on the lower glass near the viewer → star 100 mm behind the crease, seen
   through the upper display) drawn for a fixed N. It looks straight only from N's lateral line of sight: 0.134 mm of
   bend per mm, AC-VC-5 recovers offset ±10 mm and gain 0.8–1.2 exactly (after: 0.000° at centre and ±100 mm; with a
   ±2 mm aim error 0.03°), AC-VC-6 rejects a centre-only fix that worsens a side, AC-VC-8 flags a mirror (gain −1).

## C11. Independent review R18 – R24 (registered before any fix; rules fixed here, before re-measurement)

Reviewed head: `5a0ff6b` (PR #25). The reviewer's findings are taken as defects to reproduce with the unmodified
production code first. Rules below are fixed before the fixes are written and before any after-measurement.

### C11.1 Findings

| ID | Finding (reviewer) | Suspected cause (to be confirmed by a failing test) |
|---|---|---|
| R18 | First use: STEP 2 candidates [−6, 0, 6] / [−3, 0, 3] / [−1.5, 0, 1.5] and ◀ ▶ all render the same picture (`xCorrectionMm` stays 0) | `sanitizeCamera` (calibration.ts:241) keeps `xCorrectionMm` only for `axisVersion === AXIS_CAL_VERSION`; a fresh profile has `axisVersion = 0`, and every `update()` re-sanitizes. The e2e tapped A / C / B but never checked that they differ |
| R19 | Correct calibration, human aim ±1 / ±2 mm short at targets ±80 mm (669 × 951, hinge 120°, left camera, IPD 63 / 63, eye y 250 z 420) → IPD 67.13 / 71.83 mm, centre 3-D eye error 32.03 / 68.54 mm, confidence HIGH | two alignments solve two unknowns (s, b) exactly — the residual on the same samples is always 0, so `rms ≤ rmsBefore` always passes; the scale lever (separation of the two sight planes at the camera's height) is small, so 1 – 2 mm of aim error becomes a large scale error |
| R20 | `vcalFinish` "kept" branch still writes `axisCalibrated / directionConfirmed / centreCalibrated / setupComplete = true` — also on first use with no valid previous setting | branch copies the applied branch's flags |
| R21 | `redoCamera()` clears the stored setting at the START of a recalibration (valid 4 mm → 0); cancel / failure / reload lose it | profiles reset and persisted before anything is measured |
| R22 | `scaleOffsetUpdate` offset: `xCorrection − b` | model `tracked = C + s·(true − C) + b` with the app's camera `C = C_true + δ` gives `b = s·δ` ⇒ the mount correction is `δ = b / s`; tests applied the fit in memory (`trueFrom`) and never wrote / reloaded the profile |
| R22b | AC-VC-6 / 7 tested `acceptFit`, production `vcalFinish` used other logic | — |
| R23 | Normal mode forces all three A / B / C rounds (24 taps on the whole journey) | — |
| R24 | No back / retry / cancel / continue-with-estimate during the visual calibration (the dock is hidden) | — |

### C11.2 Fixes (design)

* **R18**: the visual calibration writes its corrections in the current method's coordinates: entering STEP 1 marks
  the (draft) profile `axisVersion = AXIS_CAL_VERSION` with `axisCalibrated / directionConfirmed / centreCalibrated`
  unchanged (false on first use) — no calibrated state is claimed. The load-time rule (an older-method correction is
  dropped) is unchanged.
* **R21 — draft calibration**: `CalibrationStore.beginDraft / commitDraft / rollbackDraft`. While a draft is open every
  change is live in memory and NOT written to storage, so a reload restores the committed setting. A recalibration
  (normal or advanced) opens a draft and does not reset anything persistent; success commits; cancel / skip / leaving
  setup without success / a rejected result roll back.
* **R19 — STEP 4 solve with human tolerance and an independent check** (`solveVisual`, the ONE function production
  calls and the tests call):
  * human aim tolerance σh = **2 mm** lateral per alignment (assumption; device value 未確認);
  * order: centre → left → right. Left / right are the fit; the **centre alignment is held out** (never used in the fit);
  * significance: from the design matrix, SD(s) and SD(b) at σh; a parameter changes only if |change| > **2 SD** and it
    is plausible (s 0.75 – 1.3, |b| ≤ 25 mm). If s is not significant it stays 1 (IPD unchanged, recorded as an
    estimate) and b is refitted with s = 1; if b is not significant it stays 0;
  * independent validation: the held-out centre residual under the chosen model must be ≤ **5 mm** (2.5 σh) and not
    worse than under the current setting by more than σh. Fail → nothing is applied, the previous valid setting is
    kept (R20 / R21), the user gets 重試 / 進階校準 / keep-or-estimate;
  * confidence HIGH only if the validation passed and STEP 2 and STEP 3 were confirmed; MEDIUM if only the validation
    passed; otherwise ESTIMATED. IPD is reported separately as measured (significant) or estimate.
* **R20**: kept / rejected with a valid previous setting → roll back to it; on first use (no valid previous setting) →
  never mark axis / direction / centre calibrated and never `setupComplete`; the user may continue with the estimate
  (recorded `estimated`, Home shows not calibrated).
* **R22**: `xCorrection ← xCorrection − (b / s)·1000`, `ipd ← ipd / s`.
* **R23**: STEP 2 first shows the automatic value and asks once: 「直嘅」 → STEP 3 (one tap); 「唔直，幫我揀」 → the A / B / C
  rounds, which can be confirmed after any round.
* **R24**: every visual-calibration screen has 返回 (previous step; STEP 1 → 取消) and 取消 (roll back, Home); STEP 2 – 4
  have 重試 (restart that step); on first use STEP 3 – 4 and the failure screen offer 用估算值繼續.

### C11.3 Acceptance (fixed)

| ID | Rule |
|---|---|
| AC-R18 | fresh user (new browser context, no stored state, nothing pre-set), real taps: for every round the three candidates give `xCorrectionMm` = the shown candidate (±0.01), `layout.camera.position[0]` moves by the candidate difference (±0.01 mm), and the projected reference points of A and C differ (max ≥ 0.5 CSS px); ◀ / ▶ change `xCorrectionMm` by ∓1 / ±1 |
| AC-R19a | correct calibration, aim errors eL, eR ∈ {−2, −1, 0, 1, 2} mm (25 cases), centre aim error 0: after write + reload, the 3-D eye error at x = −80 / 0 / +80 mm (y 250, z 420) ≤ 5 mm in every case |
| AC-R19b | the reviewer's ±79 / ±78 cases are reported before (old code) and after; after must satisfy AC-R19a |
| AC-R19c | faults (inset +5 mm; IPD 69 mm; both) with eL, eR ∈ {−2, 0, 2} mm: after write + reload, no viewpoint's 3-D error exceeds its before-value by > 1 mm; inset-only: centre 3-D error after ≤ 3 mm |
| AC-R19d | the held-out centre alignment 6 mm off (beyond 5 mm) → nothing applied, the stored setting is unchanged byte-for-byte |
| AC-R19e | n = 2, two unknowns: the old residual test (`rms ≤ rmsBefore`) passes for every aim error (documented as the defect) |
| AC-R20 | first use + rejected / kept → `axisCalibrated`, `directionConfirmed`, `centreCalibrated`, `setupComplete` all false, confidence 估算 |
| AC-R21 | stored valid setting (4 mm, calibrated) → recalibrate → (a) reload mid-flow, (b) 取消, (c) rejected result + keep → 4 mm and the flags unchanged; (d) success → the new value is stored and survives a reload |
| AC-R22 | exact alignments (no aim error) under IPD +6 mm and inset −5 mm, ungated update: after write + reload ≤ 1 mm at the three viewpoints with `−b/s`; the old `−b` result is reported |
| AC-R22b | AC-VC-6 / 7 / R19 / R20 tests call `solveVisual` — the function `vcalFinish` calls |
| AC-R23 | normal mode, automatic value correct: taps from entering the visual calibration to Home ≤ 12 |
| AC-R24 | each stage shows 返回 and 取消; 取消 restores the stored setting and opens Home; 返回 goes one step back; 重試 restarts the step; 用估算值繼續 only without a valid previous setting |

Tests: `tests/unit/vcal-review.test.ts` (R19 – R22, production `solveVisual` + `CalibrationStore` write / reload),
`tests/e2e/d06c-calibration.spec.ts` (R18, R20, R21, R23, R24 through the real UI, local GPU). Linux CI keeps unit,
typecheck, build and light UI smoke; heavy GPU journeys stay local (Owner decision, C11 period).

### C11.4 Findings during the fix (disclosed; the C11.3 acceptance rules were NOT changed)

1. **The scale gate was not enough → STEP 4 never writes the IPD.** As first written (§C11.2), s could change when
   |s − 1| > 2 SD. AC-R19c then failed on the real product path: viewer IPD 69 mm with aim +2 / −2 mm → s = 0.80 judged
   significant, the held-out centre check passed, and the 3-D eye error went 43.6 → 69.6 mm. Cause: a scale error's main
   effect is the viewing DISTANCE, and every sight target is distance-independent by design (§C6), so no alignment —
   including the held-out one — can check a scale change. The design lever is 32.5 mm (the two sight planes at the
   camera's height), SD(s) = 0.087 at σh = 2 mm: an IPD change of ≈ 13 mm would be needed to be significant. Fix: s
   stays 1, IPD is always reported as an estimate (the done screen shows 觀看距離：估算). Product made stricter; the
   AC-R19c rule is unchanged.
2. **`straightX` exact-root bug** (production, used by `sightPlane`): a bisection midpoint with break exactly 0 moved
   the bracket the wrong way. The side targets never hit it; the new centre target (N directly above its line) does
   on the first midpoint → plane a = 0.2 m. Fixed (an exact zero is returned).
3. **Camera identity before the camera starts**: after a reload the role is a default until the stream starts, so
   "valid previous setting" and the automatic lateral value must be read at STEP 1 → 2 (camera live), not on entry.
4. **Regressions of `5a0ff6b` found by the targeted runs** (control run on the 5a0ff6b build fails identically):
   `ui-layout` first launch / Round-2 N1, `screen-centred-setup` F1/F3 and F2/F5, D06 Journeys A / C / D expected the
   camera step; since D06-C a normal-mode calibration goes to the quick visual steps. The tests now say which mode they
   test (advanced keeps every original assertion; normal mode asserts 'vcal'). Journey D exposed a product defect of
   5a0ff6b: STEP 1 had no 「鏡頭權限被拒絕」 notice (AC-UX-09) — restored with the camera step's wording.
5. AC-VC-6 / 7 on the production path: covered by AC-R19c (no viewpoint worse, 3 faults × 9 aim cases) and AC-R19d
   (a failed check leaves the stored setting byte-identical); the `acceptFit` helper tests stay as helper tests only.

## C12. Independent review R25 – R27 (registered before any fix; rules fixed here, before re-measurement)

Review target: PR #25 HEAD `88fad57`. Verdict REQUEST CHANGES. R18 – R24 results are kept; this round fixes only
R25 – R27 and the necessary regressions. Unchanged constraints: STEP 4 never changes the IPD (§C11.4-1), the viewing
distance stays an estimate, no extra calibration step for the normal user, PR stays Draft.

### C12.1 Findings (reproduced on `88fad57` before any fix)

| ID | Sev | Finding | Reproduction (production code, before) |
|---|---|---|---|
| R25 | HIGH | a wrong left / right alignment gets HIGH and can overwrite a valid setting: `solveVisual` only checks the order of left / right, then averages the two per-alignment offsets, so opposite errors cancel; the centre hold-out cannot see a wrong span | 669 × 951, hinge 120°, left camera, tracked eye (y 250, z 420), x mm centre / left / right: [0, −1, 1], [0, −5, 5], [0, −40, 40], [0, −150, 150], [0, −5, 7] → `unchanged` (HIGH); stored valid 4 mm + [2, −10, 20] → `applied`, 4 → −1 mm, −1 mm after reload |
| R26 | HIGH | STEP 4 samples of different cameras / tracking sessions are mixed: the role is read at finish time, nothing binds the samples to the camera, the stream or the projection geometry they were taken with | centre + left on `inner`, right on `outer`, [0, −80, 80] → done, HIGH, `outer.axisCalibrated = true` |
| R27 | MED | the advanced recalibration (`redoCamera('camera')`) resets ALL camera profiles; `commitDraft()` then stores that | inner 4 mm valid + outer 9 mm valid → inner advanced recalibration succeeds → outer 0 mm, invalid |
| UX-5 | — | R23 tap count: the angle fallback in `d06c-calibration.spec.ts` used `.click()` (not counted) | — |
| UX-6 | — | the report said "localStorage unchanged" for a rejected run: true for the calibration profile (`spatial-hologram.calibration`); the diagnostic record `spatial-hologram.visual-calibration` IS written (`result: 'rejected'`) | — |

### C12.2 Fix design

**R25 — every alignment must agree with the geometry on its own (no cancelling).** With s = 1 (§C11.4-1), alignment
i says b_i = tracked_i.x − (a_i + k_i · tracked_i.y): its expected position comes from the target's own sight plane at
the tracked eye height (true geometry from the app layout — no ±80 mm constant). Model: b_i = δ + e_i + (1 − s)·c_i,
δ = the common mount offset, e_i = aim error (σ = `AIM_SIGMA_M` = 2 mm), (1 − s)·c_i = the bias of an unknown IPD
(c_i = cam.x − a_i − k_i · cam.y, |1 − s| ≤ `IPD_REL_TOL` = 0.15, the ±15 % IPD span already stated in `ScaleFit`).

- **Left / right consistency** (the cancelling defect): b_L − b_R = e_L − e_R + (1 − s)(c_L − c_R) ⇒
  T_LR = `SIGNIFICANCE_K` · σ · √2 + `IPD_REL_TOL` · |c_L − c_R| (K = 2, the existing significance constant). Reject
  when |b_L − b_R| > T_LR. Reported per side as the residual r_L = −r_R = (b_L − b_R)/2 against ±T_LR/2. Reviewer
  geometry: |c_L − c_R| = 32.5 mm → T_LR = 5.66 + 4.87 = 10.5 mm. Computed per run (other heights, distances, hinge
  angles, camera sides give other c_i).
- **Span**: the tracked left → right span vs the span the geometry expects at the tracked heights; under s = 1 their
  difference is b_R − b_L (the same test), reported in mm. A span ≤ −½ · expected is a mirror (→ advanced); any other
  span that fails T_LR is rejected (not called a mirror: a person who did not move is not a mirrored camera).
- **Target plausibility**: every alignment's tracked eye is finite and in front of the display (z > 0); |b̂| ≤
  `B_MAX_M` (existing) with every |b_i| then within B_MAX + T_LR / 2 of its own expected position.
- **Centre** (held out, unchanged rule): |r_C| ≤ `VALIDATE_TOL_M` and |r_C| ≤ |r_C(current)| + σ.
- Each rejection carries a **reason code** → its own message: `span` 「左右觀看位置未能確認，請重新對準。」,
  `centre` 「中間位置同左右唔一致，請重新對準。」, `offset` 「鏡頭位置偏差太大…建議用進階校準。」, `mirrored`
  (existing), `session` (R26). Retry / cancel always; a valid previous setting is kept; first use may continue with
  the estimate, labelled 未校準 (R20 rules unchanged).

**R25-D — fresh, valid, stable samples (no frozen / repeated / reused sample).** An alignment is not a single
read of `trackedEye` at the tap: the controller collects one sample per NEW camera frame (unique `frameTs`, current
epoch, status `tracking`) while a STEP 4 target is shown. A tap is accepted only when
- the newest sample is ≤ `FRESH_MS` = 300 ms old (the existing "fresh" rule of the per-frame tick) — a frozen tracker
  delivers no new frames;
- the hold window = the samples of the last `HOLD_MS` = 400 ms, all captured AFTER the target appeared and after the
  last tracking loss (no held / re-acquisition-blended eye), holds ≥ `HOLD_MIN_FRAMES` = 4 frames (≥ 10 Hz) — this
  also refuses rapid repeated taps (a tap < 400 ms after the target appeared cannot be accepted);
- the window's lateral peak-to-peak ≤ `SIGNIFICANCE_K` · σ = 4 mm (a head moving more than the aim tolerance during
  the hold is not one alignment);
- no frame is used by two alignments (the window starts after the previous target's accepted frames).
The alignment's value is the window mean. A refused tap changes nothing and says why (「請對準之後停一停再撳」 /
「追蹤中斷咗，請望住手機再試」).

**R26 — the run is bound to one camera session.** At STEP 1 → 2 (camera live) the run binds {camera role, deviceId,
stream generation}. Entering the STEP 4 centre target binds {tracking epoch, projection geometry: the three targets'
straight positions at 250 mm height and the camera position}. Checked every frame and again at each tap and before
the commit:
- role or deviceId changed → the previous camera's profile is restored to its committed value inside the draft,
  every sample is dropped and the run restarts at STEP 2 for the new camera (「轉咗鏡頭…」);
- stream generation (a camera restart, same camera) or epoch (a mapping change) changed during STEP 4 → the STEP 4
  samples are dropped, back to the centre target (「鏡頭重新啟動咗…」);
- geometry: a change that moves any target's straight position or the camera by > σ / 2 = 1 mm → samples dropped,
  back to the centre target; smaller changes (sensor jitter) do not reset (no endless resets);
- the flow's own draft writes (STEP 2 lateral, STEP 3 hinge, R18 axisVersion) happen before the STEP 4 binding, so
  they never reset it; going back to STEP 2 / 3 drops STEP 4 samples anyway (§C11);
- a face loss alone (same camera, stream, epoch, geometry) does not change the mapping: earlier alignments stay; the
  next tap needs a complete hold window after the re-acquisition.
- the write uses the BOUND role; writeVisual refuses when the live role differs.

**R27 — a single-camera recalibration changes only that camera's profile.** `redoCamera('camera')` resets only the
profile of the camera in use (inside the draft); every commit of a calibration run (`commitRun(role)`: quick visual
success, 用估算值繼續, advanced READY) restores every OTHER camera profile to its committed value. The one documented
shared dependency: a change of the physical camera side (`cameraSideWhenUp`) or the physical scale (`mmPerCssPx`,
`scaleMode`, `rulerMmPerCssPx`, `fullPanelConfirmed`, `deviceProfile`) moves every camera's lens model, and
`invalidateCentre` (Directive 04 H-1) already invalidates every profile's lateral correction for it — in that case the
other profiles keep the invalidated draft state. Nothing else clears another profile.

**UX.** STEP 1 adds one short line 「用雙眼自然觀看就得。」; the done screen adds 「提示：閉上一隻眼睇，有時更容易感受到
空間效果。」 (a hint only: no monocular mode, nothing written — never half the IPD into the camera offset). Rejection
reasons get their own messages (above). Every tap in the e2e journeys goes through the counted `tap()`.

### C12.3 Acceptance (fixed)

| ID | Rule |
|---|---|
| AC-R25a | reviewer geometry, production `solveVisual` + `writeVisual` + reload: [0, −1, 1], [0, −5, 5], [0, −40, 40], [0, −150, 150], [0, −5, 7] → not `applied` / `unchanged` (no HIGH), profile + flags unchanged; [0, −80, 80] → `unchanged` |
| AC-R25b | stored valid 4 mm + [2, −10, 20] → rejected; after reload xCorrection 4 mm and flags unchanged (profile key byte-identical) |
| AC-R25c | AC-R19a (25 cases), AC-R19c (inset +5 → centre ≤ 3 mm, no view worse) still pass unchanged |
| AC-R25d | eye height 200 / 250 / 300 mm × distance 350 / 420 / 550 mm × hinge 100 / 120 / 140° × camera left / right: the correct alignment (aim ∈ {−2, 0, 2} mm) completes (`applied` / `unchanged`, 3-D error ≤ 5 mm at −80 / 0 / +80 after reload); the reviewer's wrong patterns scaled to each geometry's own expected positions are all rejected |
| AC-R25e | sample gate (unit, production `SightSampler`): rapid repeated tap (< 400 ms), frozen tracker (no new frame), tracking loss inside the window, a moving head (> 4 mm), reuse of the previous alignment's frames → refused; a still head ≥ 400 ms → accepted with the window mean |
| AC-R25f | in-app (real UI, simulated viewer): a wrong left / right alignment → review screen with the left / right message, nothing calibrated, a valid setting kept after reload; rapid taps do not complete STEP 4 |
| AC-R26 | real UI: inner → outer, outer → inner during STEP 4, same role + stream restart, tracking loss between left and right, geometry change before the finish → no sample mixed (records all from one binding), no profile of another camera written, valid profiles unchanged after reload; normal STEP 2 tweaks + STEP 4 still complete |
| AC-R27 | real UI: inner 4 mm valid + outer 9 mm valid (labelled set-up), inner advanced recalibration: cancel, failure (abort), reload, success → outer stays 9 mm valid in every case (live and after reload); unit: `commitRun` keeps other profiles, the shared-side dependency invalidates them |
| AC-UX-C12 | STEP 1 shows the both-eyes line; done screen the one-eye hint; different rejection reasons → different messages; R23 taps (all counted) ≤ 12 |

Tests: `tests/unit/vcal-r25-r27.test.ts` (new), `tests/unit/vcal-review.test.ts` (unchanged rules),
`tests/e2e/d06c-calibration.spec.ts` (R25f, R26, R27, R23 re-count; local GPU). Typecheck + build. No full regression.

### C12.4 Findings during the fix (disclosed; the C12.3 acceptance rules were NOT changed)

1. **`redoCamera('camera')` must not guess the camera.** First fix: reset the profile of the current identity. The
   R27 journey then showed that after a reload the identity is a default until the stream starts, so the reset hit
   the wrong profile and the camera actually used still looked calibrated (no axis test offered). Fix: when the camera
   is not live the redo is PENDING and is applied, once, inside the draft, to the camera that becomes live; a run that
   ends first clears it. The commit (`commitDraft(role)`) restores every other profile in any case.
2. **A tap while tracking is lost cannot happen through the UI**: 「已經係直線」 is already disabled while not tracking
   (existing guard). The journey checks the disabled button and that centre + left are kept; a frozen tracker that
   still reports `tracking` is covered by the sample gate (unit: `stale`).
3. **Test harness**: Chromium's fake camera gets a new deviceId on every page load, so an assignment by its id does
   not survive a reload. The camera-switch and R27 journeys pin labelled simulated ids (`dev-inner-sim`,
   `dev-outer-sim`) through the camera's `readSettings` seam and use the app's real devicechange re-check path.
4. **Report correction (UX-6)**: the R19d / §9 statement "storage byte-identical" holds for the calibration profile
   (`spatial-hologram.calibration`); a rejected run DOES write the diagnostic record
   (`spatial-hologram.visual-calibration`, `result: 'rejected'`, numbers only). Reported separately from now on.
5. **`screen-centred-setup` F2/F5 regression from finding 1**: the test presents the stream as live by assigning
   `camera.state` and read the profile in the same instant; the pending redo applies on the next frame. The test now
   polls (≤ 2 s) for the SAME expected values (axis / direction / centre false, correction 0) — no rule changed.
