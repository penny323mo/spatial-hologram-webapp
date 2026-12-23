# Third-party assets & libraries

| Item | Use | License | Source |
|---|---|---|---|
| **Seed-san** VRM model © VirtualCast, Inc. | Default character (`public/characters/seed-san.vrm`, unmodified) | VRM Public License 1.0 (https://vrm.dev/licenses/1.0/) — embedded meta: redistribution allowed, modification allowed, commercial use (corporation) allowed, **credit required** | https://github.com/vrm-c/vrm-specification/tree/master/samples/Seed-san |
| **Mint** — recoloured (hair, iris) VRoid sample `AvatarSample_B` | Optional character (`public/characters/extra/mint.vrm`) | pixiv “VRoid sample model conditions of use” (embedded meta: `Other`; free use incl. commercial, modification and redistribution allowed, no credit required) — primary page not machine-readable, see [docs/ASSETS.md](docs/ASSETS.md) | https://vroid.pixiv.help/hc/ja/articles/4402394424089 |
| **千駄ヶ谷 篠**, **Vivi**, **Vita**, **Darkness Shibu** (pixiv VRoid) | Optional characters (`public/characters/extra/*.vrm`, textures ≤ 1024 px) | CC0 (embedded meta) | https://github.com/madjin/vrm-samples — hashes in [docs/ASSETS.md](docs/ASSETS.md) |
| MediaPipe Face Landmarker model `face_landmarker.task` (float16 v1) | On-device face landmarks | Apache-2.0 (Google) | https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task |
| `@mediapipe/tasks-vision` 1.3.0 (JS + WASM) | Inference runtime | Apache-2.0 (`public/mediapipe/LICENSE.txt`) | npm |
| three.js 0.187.0 | WebGL rendering | MIT | npm |
| @pixiv/three-vrm 3.6.1 | VRM loading/runtime | MIT | npm |

Not included: any Hatsune Miku / Crypton Future Media assets, music, or third-party motion-capture data. All dance motions are procedural and original to this project. App icons are generated procedurally by `scripts/make-icons.mjs`.
Inspiration (concept only, no assets used): "Adjacent Possibilities" demo by Jacky (@alstroemeria_ca).
