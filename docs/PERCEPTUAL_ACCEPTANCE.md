# PERCEPTUAL ACCEPTANCE — GATE-R7 (Owner, real iPhone Duo)

Only the Owner can pass this gate. Status: **DEVICE_VALIDATION_PENDING**. Previous result (v1, 2026-12-10): **FAIL** — kept on record.

## Minimal procedure (≈ 5 minutes)
1. Open the live URL on the inner display (Home-Screen PWA preferred: full screen, exact fold position).
2. Tap **開始空間展示** and follow the prompts (device → placement → angle → camera → position).
3. When "準備好" appears, look naturally with **both eyes** for 30 s, move your head slowly left/right/up/down.
3b. **Then close one eye for 30 s** and repeat. This separates causes (Reviewer D):
   - one eye works, both eyes do not → binocular physics limit (RC-09), not a bug;
   - one eye also fails → tracking / projection / calibration problem → export the report.
4. Scenes → 驗證物件: try **P04 站立人形**, then P01 柱體, P02 立方體, P03 球體.
5. Settings → **匯出空間診斷報告** (records 10 s, numbers only) → send the JSON file.

## Questions (answer each PASS / PARTIAL / FAIL + one line)
| # | Criterion (Directive 02 §16 GATE-R7) |
|---|---|
| 1 | The app recognised the placement or asked once, simply |
| 2 | It guided the fold angle |
| 3 | It guided viewing distance and direction |
| 4 | The off-centre camera seemed compensated (moving left makes the scene respond as if you moved left) |
| 5 | The static object looks like it stands on the lower display |
| 6 | Its upper part has a visible "out of the screen" effect across the fold |
| 7 | When you move your head, the object stays in place in the world |
| 8 | No obvious break at the crease |
| 9 | With BOTH eyes, there is a recognisable spatial illusion |
| 9b | With ONE eye closed, the illusion is (stronger / same / weaker / absent) |
| 10 | No technical knowledge was needed |

Also note: viewing distance used, room lighting, whether Center Stage was on, and anything that broke the effect.

## Expectation management (physics, see RC-09)
A single head-tracked image cannot give each eye its own view. Expected outcome with both eyes: strongest at 45–60 cm with the object near the fold; the effect is mostly motion parallax + shading + contact shadow. Single-camera recordings (like the reference video) look stronger than two-eyed viewing.

## Directive 03 additions (Owner test #3)
1. Run 「重新校準」 once: follow 中間 → 左 → 中間 → 右 → 中間 → 再向左少少. Move the whole head, then stop; there is no time limit.
2. Direction check: move left — does the dot go LEFT? Move right — RIGHT? Answer 方向正確 / 方向相反. (If "相反", the calibration restarts; please note it.)
3. Optional 直線對齊: tap ▲/▼ until the column looks straight at the crease while you move up and down.
4. In 場景 → 背景, switch 原片風格 / 純黑 / 空間點陣 / 混合點陣 without moving; note which gives the strongest depth.
5. In 場景 → 主角, compare 靜止角色 and 跳舞角色. With 靜止角色, walk your head left/right: does it feel like walking around a fixed figure?
6. Export 匯出空間診斷報告 and send it (numbers only).
