# Asset ledger — built-in characters (Directive 05)

Licence = what the file's own embedded VRM meta says (read by parsing the GLB JSON chunk), plus the
publisher's terms where they could be read. Every shipped asset must be redistributable. Shipped files are
produced by `tools/prep-characters.mjs` (textures ≤ 1024 px, thumbnail shrunk, optional recolour; meshes,
skins, morphs, spring bones and the VRM extension unchanged). Numbers: `docs/evidence/d05/characters.json`.
Since U1 (2026-12-23) `tools/compress-character-textures.mjs` stores the textures as WebP in all six files, Seed-san included
(its licence allows modification); the present sizes are in `docs/UPGRADE_U1_SPEC.md` §3, the table below gives those before U1.

## Shipped (picker order)
| Id | Name in app | Source file (sha256/16 of the original) | Author | Licence evidence | Size orig → shipped | Triangles | Materials | Textures |
|---|---|---|---|---|---|---|---|---|
| seed-san | Seed-san (default, precached) | `VRM1_Constraint_Twist_Sample.vrm`, pixiv/three-vrm examples | VirtualCast, Inc. | embedded: VRM Public License 1.0 — redistribution ✓, modification ✓, commercial ✓, **credit required** (shown in the character picker and under 設定 → 授權) | 10.9 MB (unchanged) | 45,058 | 17 | 15 |
| mint | Mint — 雙馬尾偶像 | `AvatarSample_B.vrm` (4a271bd3b5a3d19e), github.com/madjin/vrm-samples `vroid/stable` | pixiv VRoid Project; recolour (hair + iris → teal) by this project | embedded: `licenseName: Other`, allowedUser Everyone, commercial Allow. Terms = pixiv "VRoid sample model conditions of use" (vroid.pixiv.help/hc/ja/articles/4402394424089). **Primary page not readable by automated tools (Cloudflare bot check, HTTP 403); not bypassed.** Three independent repositories quote it consistently: free use incl. commercial, modification ✓, redistribution ✓ (not for a fee), no credit required; prohibited: relabelling as CC0, a character-creation service built from the data, implying pixiv endorsement. VRoid Hub licence link for the sample: `redistribution=allow&modification=allow&credit=unnecessary`. → **Owner may confirm the primary page in a browser.** | 15.4 → 10.0 MB | 28,292 | 19 | 30 (≤ 1024 px) |
| shino | 千駄ヶ谷 篠 — 清新少女 | `Sendagaya_Shino.vrm` (1e177c1a7b14f783), same mirror `vroid/beta` | pixiv VRoid | embedded **CC0** | 15.1 → 9.4 MB | 31,211 | 17 | 30 |
| vivi | Vivi — 可愛圍裙 | `Vivi.vrm` (eaf902e041a7a810) | pixiv VRoid | embedded **CC0** | 18.1 → 10.1 MB | 25,834 | 16 | 28 |
| vita | Vita — 幻想角色 | `Vita.vrm` (f2bf78f28a24e2f7) | pixiv VRoid | embedded **CC0** | 14.4 → 9.0 MB | 26,130 | 16 | 28 |
| shibu | 渋（暗夜）— 華麗洋裝 | `Darkness_Shibu.vrm` (0b50573d2d054d98) | pixiv VRoid | embedded **CC0** | 20.4 → 10.8 MB | 33,758 | 15 | 27 |

Mint is an original look made by recolouring a permitted sample; it is not named or dressed as any existing
character. Loading: Seed-san is precached with the app shell; the others download on first selection
(progress shown), are stored by the service worker in `spatial-characters-v1` (kept across app versions;
only an older character-cache generation is deleted) and then load offline. Only one model is in memory;
switching releases the previous model's GPU geometries / materials / textures (tested: counts return).

## Evaluated, not shipped
| Candidate | Why not |
|---|---|
| Daily式初音ミク (booth.pm/items/7262880) | BOOTH download needs a login; page silent on redistribution (terms inside the zip, VN3); character under Piapro Character License → cannot be bundled in a public app without clear permission |
| ROLOCK Miku (6666669.booth.pm/items/6690538) | item currently private; terms silent on redistribution; Crypton guideline |
| rurune式初音ミク (booth.pm/items/7253804) | terms: "再配布 … 禁止" (redistribution prohibited) |
| イマはや式初音ミク (booth.pm/items/5329907) | terms: 【NG】再配布・再販売 (redistribution prohibited) |
| Reimoyo Miku (booth.pm/items/6127394) | no modification without written consent; redistribution not granted |
| AvatarSample_H / AvatarSample_W (copies on GitHub) | embedded meta: `Redistribution_Prohibited` / `allowRedistribution: false`, `onlyAuthor` |
| ずんだもん VRM (repo copy named AvatarSample_Z) | embedded VRoid Hub licence `redistribution=disallow` |
| AvatarSample_A / C, Sakurada Fumiriya, Sendagaya Shibu, Victoria Rubin, HairSample_Female | redistributable (CC0 / sample terms) but kept as reserves to keep the library small; HairSample_Female (CC0, dark twin-tails) is the next twin-tail candidate |
| Open Source Avatars / 100Avatars (CC0) | low-poly mascot style (rejected look) |

No CC0 / redistributable yukata VRM was found (05.2 gap, see `DIRECTIVE_05_SPEC.md`).
