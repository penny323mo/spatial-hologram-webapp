# DIRECTIVE 06 — Mobile App UX Redesign & MVP Readiness (SPEC)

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
  both feet and toes, soles (`foot` joint − 0.035 × height).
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
(`d042-evidence`, `d05-evidence`) get the testid mapping but are not re-run. Plus `npm run build`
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
