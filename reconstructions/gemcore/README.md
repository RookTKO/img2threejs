# GemCore reconstructions

Procedural, code-only Three.js models of **GemCore** subjects, built with the
img2threejs sculpt pipeline in this checkout.

GemCore is Olaf Minkowicz / RookTKO's neon mining game
([Steam](https://store.steampowered.com/app/2019200/GemCore/),
[site](https://gemcore.rooktko.com/)).

## What this is not

- This is **not** photogrammetry, a mesh download, or an art-pack import.
- The private GemCore source/art repository was **not available** in this
  environment (`github.com/RookTKO/img2threejs` is the only linked repo, and
  `RookTKO/gemcore` is not visible to the GitHub token). These models were
  reconstructed from **public Steam / site marketing stills and gameplay
  screenshots**, not from isolated in-repo concept art.
- Suitability is **`conditional`**: the library capsule and gameplay frames are
  busy scenes, not product-shot isolations. Hidden sides are inferred. In-game
  craft paint changes by biome (cyan / tan / magenta); the craft factory follows
  the cyan still.
- Divine Eye silhouette IoU against a full marketing frame is expected to fail.
  Compare the render to a chroma-cropped subject, not to the whole poster.

## Subjects

| Folder | Model | Factory | Primary reference |
| --- | --- | --- | --- |
| `drill/` | Yellow marketing drill rig + blob pilot | `src/createGemcoreDrillRigModel.ts` | `references/library-capsule-2x.jpg` |
| `crystals/` | Purple host rock + gold crystal spikes | `src/createGemcoreCrystalClusterModel.ts` | same capsule, purple/gold mound |
| `miner-craft/` | Cyan in-game miner craft | `src/createGemcoreMinerCraftModel.ts` | `references/gameplay-cyan-craft.jpg` |

Each folder keeps a filled `assessment.json`, an `object-sculpt-spec.json` that
passes `validate_sculpt_spec.py --strict-quality`, and a generated blockout
factory (`.generated.ts`) from `forge/stage3_build/generate_threejs_factory.py`.
The preview loads the **hand-authored** factories under `src/`, which carry the
cel outlines, helical vertex colours, and look-dev lighting the generator's
blockout pass does not.

## Preview

```bash
cd reconstructions/gemcore
npm install
npm run build
python3 -m http.server 8765 --bind 127.0.0.1
```

Open `http://127.0.0.1:8765/preview/index.html?model=drill&view=match`.

Models: `drill` | `crystals` | `craft`. Views: `match` | `front` | `right` |
`rear` | `left`. Add `&capture=1` to hide the nav chrome, `&spin=1` to spin the
drill.

## Pipeline commands already run

```bash
python3 reconstructions/gemcore/tools/author_specs.py
python3 forge/stage2_spec/validate_sculpt_spec.py \
  reconstructions/gemcore/drill/object-sculpt-spec.json --strict-quality
python3 forge/stage1_intake/check_reference_admission.py \
  reconstructions/gemcore/references/library-capsule-2x.jpg
```

Screenshot capture (Chrome + SwiftShader):

```bash
python3 reconstructions/gemcore/tools/capture_preview.py
python3 reconstructions/gemcore/tools/isolate_chroma.py \
  reconstructions/gemcore/references/library-capsule-2x.jpg \
  --mode yellow --out reconstructions/gemcore/references/drill-chroma.png
```

## Honesty bar

If isolated high-fidelity renders from the GemCore art repo become available,
re-run intake on those stills and replace the Steam crops. Do not claim
pixel-matched reconstruction of a scene-scale poster.

Screenshot capture, side-by-side sheets, and `diagnose_render.py` numbers are
in `evidence/VISUAL_REVIEW.md`. Divine Eye does **not** pass the 0.85
silhouette bar against these busy stills; the review action is `request-input`.
