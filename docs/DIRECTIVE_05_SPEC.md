# Directive 05 — Visual Experience Upgrade (scope-corrected) — SDD

Supersedes the earlier, over-extended Directive 05 plan. Web App / PWA architecture unchanged; dual-plane
projection, head tracking and calibration unchanged. Success = ONE high-quality scene (湖畔花火).
Out of scope (backlog): App Store, native iOS, Metal / RealityKit / Unity / Godot, monetisation, asset
platform, mass scene production, forest / river / sea / clouds / waterfall scenes, butterfly-garden art pass,
puppy, cat, character–animal interaction. Existing features stay.

Owner device feedback (2026-12-11): calibration basically satisfactory; perspective / head tracking good;
one-eye viewing gives a depth illusion; ≈ 70 % of the expectation; gaps = character, scene, art, interaction.
GATE-R7 stays DEVICE_VALIDATION_PENDING; final art quality, depth and appeal are judged by the Owner on device.

## Order
1. Open fixes + deployment verification — **done**: `b642b2e` LIVE_VERIFIED (37/37).
2. Phase 05.1 basic experience.
3. Phase 05.2 flagship 湖畔花火.

## Phase 05.1 — basic experience

| ID | Requirement | Acceptance (automated unless marked Owner) |
|---|---|---|
| U1 | Flow: calibration done → home → 開始 → choose scene → choose character + motion → settings → 開始預覽 | e2e walks the flow by taps; a valid calibration is reused (no re-calibration asked) |
| U2 | Show controls in the lowest band of the lower display; panels never cover the character or its feet | e2e: projected character bbox (head → feet, every motion) ∩ every control / panel rect = ∅ on duo viewports |
| U3 | Hide UI, back, pause, replay | e2e per control |
| C1 | 2–3 refined Japanese VRM characters, licence verified, redistributable | `docs/ASSETS.md` ledger (source, author, licence from the file's own meta, faces, textures) |
| C2 | Faces the viewer by default; eye contact; blink; breathing; smile; head follows the viewer | e2e: rest yaw toward the viewer; lookAt target = eye; blink / breath vary over time; head yaw follows a moved eye |
| C3 | Motions and dances kept | existing motion e2e on every character |
| S1 | Show mode hides the three thin posts, coloured spheres and artificial dots by default; engineering (developer) mode keeps them | e2e both modes |
| S2 | Natural depth cues instead: flowers, grass, stones, a stone lantern, branches — real 3-D, at several depths | e2e: objects at ≥ 3 depths incl. behind the fold; none lying on the glass except grounded objects |

Character assets (verified 2026-12-11 by reading the license meta inside each file): Seed-san (VRM 1.0,
VRM Public License 1.0, redistribution allowed, credit required — existing D-008) and the VRoid Studio
CC0 sample models (VRM 0.x, `licenseName: CC0`): Sendagaya Shino, Sendagaya Shibu, Sakurada Fumiriya,
Victoria Rubin, Vita, Vivi. AvatarSample_A/B/C ("Other", conditions page not readable) are not used.
Engineering found while evaluating them (fixed): VRM 0.x normalized x / z axes are mirrored; spring-bone
forces and MToon world outlines are absolute metres and must scale with the miniature character.
Gap: no CC0 / redistributable **yukata** VRM was found. Proposal for 05.2: the Owner creates one in VRoid
Studio (free; the Owner owns the export) — otherwise the 05.2 character is a non-yukata CC0 model (listed
as a gap, not hidden).

## Phase 05.2 — 湖畔花火 (plan; detailed design before implementation)
Japanese summer night: wooden lakeside viewing deck (foreground, lower display), railing and lanterns,
trees with falling petals (mid-ground), animated lake with fireworks reflections, far-shore buildings,
mountains and stars (background, behind the upper display). Two modes: scenery only; character watching
(looks up, turns back, smiles, waves). Every layer has real world coordinates → correct parallax and mutual
occlusion; moving the head reveals what the railing / trees hid. Rejected: Lego look, crude low poly, block
buildings, cheap particles, untextured primitives, flat images as environment.
Asset strategy: CC0 PBR textures / HDRI-free night lighting authored in code; procedural geometry only where it
can reach the quality bar (water, fireworks, petals, stars, terrain silhouettes); any modelled prop that cannot
be authored to that bar is listed as an asset gap with candidates and licences.

## Evidence per phase
Rendered screenshots; fixed-viewpoint and moving-viewpoint videos (SIMULATED EYE, labelled); test + regression
results; performance (software GL relative only, device numbers marked 未確認 until measured); deployment and
live verification record; open issues.
