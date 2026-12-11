# Asset ledger

Licence = what the file's own embedded meta says (read with a JSON parse of the GLB chunk), plus the
publisher statement where it could be read. Every shipped asset must be redistributable.

| Asset | Shipped | Source | Author | Licence (embedded meta) | Format | Triangles | Images |
|---|---|---|---|---|---|---|---|
| Seed-san | yes (default) | pixiv/three-vrm examples (`VRM1_Constraint_Twist_Sample.vrm`) | VirtualCast, Inc. | VRM Public License 1.0 — redistribution ✓, modification + redistribution ✓, commercial (corporation) ✓, credit **required** | VRM 1.0 | 45,058 | 15 |
| Sendagaya Shino | evaluated | VRoid Studio CC0 sample (mirror: github.com/madjin/vrm-samples `vroid/beta`) | pixiv (VRoid) | **CC0** | VRM 0.x | 31,211 | 30 |
| Sendagaya Shibu | evaluated | same | pixiv (VRoid) | **CC0** | VRM 0.x | 34,395 | 30 |
| Sakurada Fumiriya | evaluated | same | pixiv (VRoid) | **CC0** | VRM 0.x | 39,548 | 30 |
| Victoria Rubin | evaluated | same | pixiv (VRoid) | **CC0** | VRM 0.x | 28,928 | 28 |
| Vita | evaluated | same | pixiv (VRoid) | **CC0** | VRM 0.x | 26,130 | 28 |
| Vivi | evaluated | same | pixiv (VRoid) | **CC0** | VRM 0.x | 25,834 | 28 |
| AvatarSample_A / B / C | **not used** | same mirror `vroid/stable` | VRoid | "Other" (pixiv conditions page returned 403 to automated reads) | VRM 0.x | 24.9–28.3 k | 25–30 |

Publisher statement (pixiv help article, as quoted by the mirror README; the article itself returned HTTP 403
to automated fetches, so Owner may confirm in a browser): the VRoid Studio beta models are "CC0 … Copyright is
waived, and there is no particular limit when using them".

Gaps: redistributable yukata VRM — none found (see `DIRECTIVE_05_SPEC.md`).
