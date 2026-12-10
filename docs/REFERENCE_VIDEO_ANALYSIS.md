# REFERENCE VIDEO ANALYSIS — "Adjacent Possibilities 001: Pocket Hologram" (Jacky, @alstroemeria_ca)

Labels: **OBSERVED** (read from a source) · **INFERRED** · **UNVERIFIED** · **PHYSICALLY IMPOSSIBLE**.

## Retrieval (2026-12-10)
| Source | Result |
|---|---|
| x.com post | HTTP 402 (not readable by the build agent) |
| api.fxtwitter.com mirror | **read**: text, date, video metadata |
| Reddit r/iPhoneDuo thread | not fetchable by the build agent (site blocks automated fetch) |
| Video file | direct MP4 URL found (1920×1080, 40.36 s, H.264) — **frames NOT analysed**: the agent's tools cannot decode video. Frame-by-frame analysis remains open (needs a human or a video-capable tool). |

## Findings
| Item | Finding | Label |
|---|---|---|
| Post text | "Adjacent Possibilities 001: Pocket Hologram — Miku on the iPhone Duo's fold, with the front camera tracking your perspective. #初音ミク" (18 Nov 2026) | OBSERVED |
| Implementation | not stated (native/web/Unity unknown); no API, no calibration method named | OBSERVED (absence) |
| Tracking camera | "front camera" — likely the inner under-display FaceTime camera | INFERRED |
| Character | Hatsune Miku | OBSERVED |
| Placement / fold angle / camera side / viewer position / character height / feet position / seam proportion | not determinable without frames | UNVERIFIED |
| Filming | the video is shot by a single camera, which is itself the "viewer": a monocular viewpoint sees a perfect head-coupled image (no binocular conflict) | INFERRED (physics) |
| Post-processing | no statement either way | UNVERIFIED |

## Visual feasibility: single camera vs two human eyes
- Recording camera = one eye: if tracking matches the recording camera position, the anamorphic image is exact (our Virtual Observer cyclopean IoU ≈ 0.99).
- Human viewer: two eyes ~63 mm apart see the same image; vergence puts the image on the glass (≈ 0.3–1.5° conflict depending on geometry; see RC-09). **A perfect two-eyed "hologram" from one image is PHYSICALLY IMPOSSIBLE**; the achievable goal is a strong motion-parallax illusion with low stereo conflict.
- A tracked recording camera would only behave like a "viewer" if the app tracks the *camera*, not a face. Whether the reference video did this is UNVERIFIED.

## Open action
Human frame-by-frame review of the MP4 to fill the UNVERIFIED rows (placement, fold angle ≈?, character height vs upper display, feet position, camera side). Results feed `DUO_MODEL` and `PROOF_HEIGHT_FACTOR`.
