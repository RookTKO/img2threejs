# Visual review (honest)

Captured 2026-08-29 with Chrome headless + SwiftShader WebGL
(`tools/capture_preview.py`). Screenshots were read back from disk; empty
8 KB canvases from an earlier `--use-gl=disabled` attempt are discarded.

## Renders

Match + orbit PNGs live in `evidence/`. Identity features that do read:

- **Drill:** yellow chamfered hull, wrap bubble canopy, white blob pilot with
  dot eyes and pink cheeks, magenta hatch, black/white helical cone, tip sparks.
- **Crystals:** jagged magenta host, gold hero cones, outline toon shading.
- **Craft:** cyan rounded hull, helical nose cone, orange rear flame, top-down
  front view.

## Divine Eye / `diagnose_render.py`

These stills are **busy marketing/gameplay frames**, so silhouette IoU against
the whole poster is not a fair isolated-object gate. Results:

| Subject | Reference | silhouette IoU | max ΔE | passed |
| --- | --- | ---: | ---: | --- |
| Drill | `drill-chroma.png` (yellow crop) | 0.785 | 44.46 | no (threshold 0.85 / 20) |
| Crystals | full `library-capsule-2x.jpg` | 0.707 | 28.26 | no |
| Craft | full `gameplay-cyan-craft.jpg` | **0.873** | 86.1 | no (colour only; scene vs isolated craft) |

Mask warnings report non-isolated references. Colour ΔE is inflated by teal
studio backdrops vs comic backgrounds and by comparing a single craft to a
full HUD screenshot.

## Review action

`request-input` / **conditional stylized reconstruction**. Do not mark
`continue`. If isolated GemCore art-repo stills become available, re-run intake
on those and re-score. The factories are code-only translations of the public
stills, not pixel-matched product shots.
