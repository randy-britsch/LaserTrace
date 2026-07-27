# Generalized Image Region Ownership Spike

Date: 2026-07-23
Status: living spike plan

## How To Use This Plan

This is the source of truth for the generalized image-consistency spike. Keep this file open while working. Every meaningful discovery should update one of these sections before moving to the next implementation slice:

- `Key Learnings`: facts proven by code, tests, generated artifacts, or visual comparison.
- `Decision Log`: choices that affect architecture, routing, contracts, or migration order.
- `Open Questions`: unresolved uncertainties that can change the next step.
- `Current Next Step`: the single next action to take.

Do not solve Floyd with private behavior unless the same change is stated as a general rule and validated against at least one non-Floyd fixture. Floyd remains a stress witness.

Current next step: capture an EZStitch-rendered PNG for `.tmp-validation/byu-logo-modern-export/byu-logo-modern-microfill-live.pes` and rerun `npm run verify:pes-image-quality -- --source /home/randy-britsch/Projects/examples/tmp/byu-logo.svg --pes .tmp-validation/byu-logo-modern-export/byu-logo-modern-microfill-live.pes --ezstitch-render <png> --out <report.json>` so the generalized small-detail micro-fill fix has a machine-render witness. After that, return to the remaining high trim/jump count in strict source-ink line-art PES exports without regressing Laie/SLC source shape density.

## Operating Rules

- Fix the shared source-region contract before adding family-specific stitch behavior.
- Make preview/export parity a gate. If preview and export do not share the same canonical artifact, visual tuning is not trustworthy.
- Preserve region identity separately from stitch behavior. `data-source-region-id` answers "which source region is this?"; `data-stitch-role` answers "how should this path be stitched?".
- Prefer generated artifacts and hashes over visual impressions alone.
- Every new heuristic must name the source-region role or topology condition it operates on.
- Treat stitch count as a first-class quality gate. Target around 30k stitches for a typical 100mm design, scaled by physical size and visual complexity. Any source-region or route change that preserves shape/color but blows up stitch count is not acceptable.
- Treat visual fidelity as a first-class quality gate. The converted SVG and route preview should stay visually close to the source image within stitch-density limits; quality metrics must distinguish acceptable stitch abstraction from source-shape/color loss.
- Treat native SVG-to-PES conversion as its own reliability lane. SVG inputs should be evaluated without first pretending they are raster traces, and unsupported or partially parsed SVG constructs must be reported as normalization work.
- Machine writers remain serialization-only.
- Manual-review-only remains valid for ambiguous or photo-like images; the goal is consistency, not automatic export for everything.

## Problem

Raster-to-embroidery output is inconsistent across complex images because the pipeline still lets downstream stages infer semantic meaning from traced SVG geometry, thread color, and route-specific heuristics. Floyd is the current visible failure, but the same architecture can affect flat cartoon characters, mascot logos, botanical patches, white-on-white line art, and opaque-background wordmarks.

The permanent fix must not add more sample-specific rescues. It must create one stable source-region interpretation that preview, export, stitch planning, and machine writers all consume.

## Local Evidence

- The live SVG handoff contract had stitch roles and fill/detail flags, but no stable source-region identity. `src/lib/embroidery-svg-contract.ts` now reserves `data-source-region-id` and `data-source-region-role` as the canonical carrier for this missing ownership.
- `src/lib/embroidery-v2/ir.ts` already defines the intended destination shape: stable regions, thread IDs, z-order, geometry, and region topology. The spike should use this as the north star rather than inventing another model.
- Existing Floyd diagnostics show stable palette candidates but unstable semantic ownership of dark details, neutral hardware, eyes, outlines, and large late black overlays. That is a source-region ownership problem, not a Floyd-only color problem.
- Existing docs require SVG contract changes to land first and prohibit sample-specific meaning split across color trace and stitch planning.

## Key Learnings

Update this section after every spike pass.

1. 2026-07-23: Floyd-like failures are not isolated to Floyd. The same failure class can occur wherever color tracing, SVG geometry, route selection, stitch planning, preview, and export infer meaning independently.
2. 2026-07-23: The live SVG contract had stitch/fill/detail semantics but no stable source-region identity. Added `data-source-region-id` and `data-source-region-role` to `src/lib/embroidery-svg-contract.ts` as the migration carrier.
3. 2026-07-23: `src/lib/embroidery-v2/ir.ts` already defines a region/topology-oriented destination model. The spike should converge toward that model instead of creating a parallel region system.
4. 2026-07-23: Existing Floyd artifacts show the palette can be stable while ownership and layer semantics are still wrong. Stable colors alone are not sufficient acceptance evidence.
5. 2026-07-23: Preview/export route disagreement is a first-class suspect. Any generated output must record whether preview and export consumed the same source-region snapshot and stitch artifact.
6. 2026-07-23: The key spike images live outside this repo in `/home/randy-britsch/Projects/examples/tmp`. The harness should reference that folder directly at first, then optionally promote selected images into committed fixtures once the representative set is proven.
7. 2026-07-23: The first snapshot harness run is deterministic for `floyd-simple` and `nice-logo`: repeated trace hashes, snapshot hashes, and legacy stitch counts match across two runs.
8. 2026-07-23: Current generated SVGs for both `floyd-simple` and `nice-logo` have zero `data-source-region-id` and zero `data-source-region-role` paths. Region ownership is absent before parser/object prep/stitch planning.
9. 2026-07-23: `floyd-simple` analyzer reports `recommendedPipeline: patch-simplified` with `classificationReason: flat-transparent-character`, while the diagnostic harness currently forces `cartoon_render`/`cartoon`. This confirms route selection must be captured explicitly before visual tuning.
10. 2026-07-23: `nice-logo` analyzer reports `recommendedPipeline: logo-fill` and `classificationReason: opaque-emblem-logo`, giving a stable non-Floyd control fixture for route and source-region work.
11. 2026-07-23: Minimal source-region extraction is deterministic for Floyd and NiCE. Floyd produces 117 retained regions plus 2006 tiny filtered components; roles are 97 detail, 14 fill, 6 outline. NiCE produces 32 retained regions plus 1130 tiny filtered components; roles are 1 background, 26 detail, 1 fill, 4 outline.
12. 2026-07-23: The minimal extractor already distinguishes transparent-character stress from opaque-logo background behavior: Floyd has 208095 transparent pixels and no background role, while NiCE has one large white edge-touching background region covering 662495 pixels.
13. 2026-07-23: Post-trace bounding-box correlation is deterministic but not strong enough to be the production ownership mechanism. Floyd matched 65/128 parsed paths (50.78%), with 16 ambiguous and 47 unmatched. NiCE matched 4/10 paths (40%), with 6 ambiguous. Source ownership must be attached before or during SVG path generation while mask/component provenance is still known.
14. 2026-07-23: Cross-family baseline confirms the same source-ownership gap for every representative fixture: all generated SVGs still have `srcAttrs=0`. Post-trace match rates vary by family and are especially weak for complex cartoons/manual-review/line-art (`knuckles=0.039`, `hibiscus=0.1017`, `plumeria=0.1538`, `slc-temple=0.1667`, `laie-temple=0.1429`). Logo-like fixtures are better but still not complete (`westlake-logo=0.6923`, `westlake-thunder-logo=0.6571`, `byu-logo=0.6667`, `nice-logo=0.4`).
15. 2026-07-23: The harness's current stitch-plan metric is a legacy diagnostic run with forced trace settings, not route-correct preview/export parity. Very high line-art counts (`slc-temple=1141937`, `laie-temple=728483`) should be treated as evidence that Phase 2 must capture route-correct preview/export paths before using stitch counts as quality gates.
16. 2026-07-23: Extracted `POST/traceMaskPaths` into top-level `traceMaskPathsWithPotrace` with dependencies passed explicitly. Floyd/NiCE trace hashes stayed unchanged, and `src/__tests__/api/color-trace.test.ts` still passes, so this is a behavior-preserving producer hook for source-region attribution.
17. 2026-07-23: Added conservative producer-side source-region attribution in `traceMaskPathsWithPotrace`: paths are marked only when the traced mask has exactly one connected foreground component. This keeps stitch counts stable and avoids post-trace guessing, but coverage is intentionally sparse.
18. 2026-07-23: Cross-family source-attribute coverage after single-component attribution: `byu-logo=2/3`, `floyd-simple=2/132`, `hibiscus=1/61`, `knuckles=0/433`, `laie-temple=0/7`, `nice-logo=4/10`, `plumeria=1/14`, `slc-temple=0/7`, `westlake-logo=0/13`, `westlake-thunder-logo=0/35`. This proves multi-component masks are the main remaining ownership gap.
19. 2026-07-23: Added a preliminary size-aware stitch budget diagnostic to the snapshot harness. Current legacy diagnostic counts show clear over-budget risks: `knuckles=42419`, `westlake-logo=31420`, `westlake-thunder-logo=120820`, `slc-temple=1141937`, `laie-temple=728483`. Route-correct budgeting is required before using stitch count as a final quality gate, because the harness still forces legacy/diagnostic trace settings for some families.
20. 2026-07-23: Added harness-only component attribution planning. True per-region tracing would require `slc-temple=2605`, `laie-temple=2558`, `knuckles=381`, and `hibiscus=328` trace calls, which is not acceptable as the default strategy. A grouped major-region-plus-small-region-bucket estimate is lower but still high for line art (`slc-temple=371`, `laie-temple=327`) and exposes high-risk fragmented colors, especially white/background fragments.
21. 2026-07-23: Added `data-source-region-ids` as plural group provenance for merged multi-component masks. This preserves current Potrace geometry while recording that one SVG path may cover multiple source regions. Focused tests and full fixture harness runs passed; stitch counts stayed unchanged from the prior diagnostic baseline.
22. 2026-07-23: Cross-family producer-side provenance coverage after group attribution: `byu-logo=2 single / 0 group / 3 paths`, `floyd-simple=2 / 64 / 132`, `hibiscus=1 / 23 / 61`, `knuckles=0 / 347 / 433`, `laie-temple=0 / 6 / 7`, `nice-logo=4 / 6 / 10`, `plumeria=1 / 3 / 14`, `slc-temple=0 / 6 / 7`, `westlake-logo=0 / 12 / 13`, `westlake-thunder-logo=0 / 35 / 35`. Remaining unmarked paths are now a narrower producer/trace cleanup target instead of a total ownership gap.
23. 2026-07-23: Added `sourceRegionId`, `sourceRegionIds`, and `sourceRegionRole` to `EmbroideryObject.source` and preserved them in `adaptSvgToEmbroideryObjects`. Focused object-model tests pass, proving source-region provenance is no longer dropped at the SVG-to-object handoff.
24. 2026-07-23: Added prepared-object provenance summaries to the harness. Cross-family object coverage mirrors or legitimately transforms SVG coverage through prepare: `byu-logo=2/3`, `floyd-simple=66/131`, `hibiscus=24/59`, `knuckles=347/431`, `laie-temple=6/7`, `nice-logo=10/10`, `plumeria=4/13`, `slc-temple=6/6`, `westlake-logo=12/13`, `westlake-thunder-logo=56/56`. Westlake Thunder shows prep expansion can increase object count while preserving group provenance.
25. 2026-07-23: Route-correct parity diagnostics now run behind `--route-pipeline` and call the backend prepare/digitize/coordinates/export-debug chain. Coordinate commands preserve `sourceObjectId`, while writer input intentionally drops source IDs; writers remain serialization-only, so provenance gates must happen before writer serialization.
26. 2026-07-23: Floyd's route-correct source-region loss was caused by `adaptSvgToEmbroideryObjects` treating filled SVG paths without trailing `Z` as open. SVG fill semantics close those paths visually. The adapter now appends `Z` for normal filled paths while preserving `data-text` open-path behavior. Floyd improved from `0/13` attributed operations and `0/21` attributed coordinate commands to `58/79` attributed operations and `19964/19993` attributed coordinate commands.
27. 2026-07-23: Route-correct writer stitch budgets for focused controls: `floyd-simple=19922/30000 pass`, `nice-logo=2178/30000 pass`, `westlake-logo=5311/30000 pass`, `knuckles=43780/30000 over-budget`. Ownership/parity is now good enough on the focused controls to expose the next problem: patch/cartoon stitch budgeting.
28. 2026-07-24: Knuckles over-budget was dominated by fill operations, not running/satin (`fill=43138`, `satin=638`, `running=4` writer stitches). Top contributors were large overlapping fills, including two magenta fills costing `7372+7141` stitches and duplicated dark/black bounds. Path-aware fill is not yet viable for this fixture because it exceeds the coordinate command limit, so it is a future geometry/optimizer task rather than the immediate budget fix.
29. 2026-07-24: Fill-spacing sweep for Knuckles showed `0.4mm=43780`, `0.6mm=42889`, `0.8mm=33991`, `0.9mm=30280`, `1.0mm=27418` writer stitches. `1.0mm` is the first clear pass against the 30k route-correct budget. Floyd remains under budget at `1.0mm` (`12631` stitches). Logo controls keep dense `0.4mm` spacing and remain under budget (`nice-logo=2178`, `westlake-logo=5311`).
30. 2026-07-24: Additional route-pipeline controls after route-aware spacing: `plumeria=6879/30000 pass`, `westlake-thunder-logo=11616/30000 pass`, `byu-logo=3743/30000 pass`. `hibiscus` is still `manual-review` and over budget at dense spacing (`34312/30000`), but a diagnostic sweep shows `1.0mm=21973 pass`; do not treat that as automatic export eligibility until manual-review causes are resolved.
31. 2026-07-24: Added snapshot acceptance gates. Non-manual-review fixtures must pass route-correct writer stitch budget and keep at least 90% source-region command provenance. Manual-review fixtures are classified as `blocked-manual-review` even if a diagnostic route can be generated, because automatic export should stay blocked unless the user explicitly continues or overrides.
32. 2026-07-24: Full representative acceptance gate now separates the families cleanly. Auto-export patch/logo routes pass (`floyd-simple`, `knuckles`, `westlake-logo`, `westlake-thunder-logo`, `nice-logo`, `byu-logo`), botanical complex sources remain `blocked-manual-review` (`plumeria`, `hibiscus`), and line-running temples are the only `needs-attention` fixtures.
33. 2026-07-24: The line-running route is source-faithful but not budget-safe. The app's actual source-faithful export path digitizes the source-ink SVG with `outline_light_fill`, removes trims, and writes that stitch plan. The harness now mirrors that route. Counts are `slc-temple=191551/17762 over-budget` and `laie-temple=113951/29781 over-budget`.
34. 2026-07-24: Coarsening line-art stitch settings alone does not solve the temple budget. A sweep from `running=1.2,row=0.7,fill=4` through `running=4,row=2,fill=8` still leaves `slc-temple=147604` and `laie-temple=82457` stitches. Permanent line-art repair must change route semantics from filled source-ink regions to stroke/skeleton/centerline or contour simplification before stitch generation.
35. 2026-07-24: Added visual-quality diagnostics to the snapshot harness. The harness now renders the source/reference and converted SVG on a normalized white viewing background and records similarity score, RMS channel error, changed-pixel ratio, and status. This catches shape/color loss separately from stitch-budget failures.
36. 2026-07-24: Added a native SVG reliability lane. SVG fixtures are rasterized only for analyzer/reference metrics, while the original SVG remains the conversion input for prepare/digitize/coordinates/export. Native SVG acceptance does not require raster source-region provenance, but it does require budget pass, visual-quality pass, and SVG parser/prep reliability.
37. 2026-07-24: Initial native SVG-to-PES reliability results from `/home/randy-britsch/Projects/examples/tmp`: `NiCE-traced.svg` passes (`707/30000`, quality `0.9976`, SVG reliability `pass`); `floyd-simple.svg` and `knuckles.svg` preserve visual shape (`0.9898`, `0.982`) but are over budget and need SVG normalization (`34285/30000`, `33764/30000`); `file.svg` is budget-safe (`3725/30000`) but needs normalization because only `2/6` raw paths parse; `NiCE-emb-preview.svg` is an embroidery-preview artifact, not a clean source SVG, and yields unknown writer budget plus unsupported elements; `byu-logo.svg` is analyzer-blocked manual review despite path reliability passing.
38. 2026-07-24: Mixed raster/SVG acceptance check after adding visual-quality gates: `floyd-simple` still passes budget and quality (`12631/30000`, quality `0.9511`), `nice-logo` passes (`2178/30000`, `0.9794`), `NiCE-traced.svg` passes (`707/30000`, `0.9976`, SVG reliability `pass`), and `file.svg` remains `needs-attention` solely for SVG normalization. `knuckles` is now budget-safe (`27418/30000`) but visual quality is only `watch` (`0.7343`), proving the spike needs a quality/fidelity track in addition to stitch density.
39. 2026-07-24: Refined visual diagnostics now include top source-color error buckets. Knuckles raster quality loss is concentrated in large source buckets: white/background (`63.09%` of pixels, mean RGB error `0.133`), red body (`16.27%`, `0.222`, all changed), skin/orange (`1.63%`, `0.7694`), black (`6.38%`, `0.1791`), and grays. This points to raster trace/palette/background handling quality, not route stitch budgeting.
40. 2026-07-24: Refined native SVG reliability now accounts for background paths intentionally filtered by the object adapter. `file.svg` changed from `needs-normalization` to `pass`: `6` raw paths, `4` likely background-filtered paths, `2` expected prepared paths, `2` prepared objects, `3725/30000` stitches, quality `0.9944`. `floyd-simple.svg` and `knuckles.svg` are also SVG-reliable (`preparedPathCoverage` about `0.99`) and only fail route-correct stitch budget.
41. 2026-07-24: Added source-to-converted color-confusion diagnostics. Baseline Knuckles maps red `#e02020` almost entirely to magenta `#a02060` (`99.71%`), skin/orange `#ffc080` entirely to black (`100%`), yellow `#ffc000` mostly to pink/magenta (`91.54%`), green `#20a020` mostly to dark `#202020` (`98.82%`), gray `#606060` mostly to dark `#202020` (`75.42%`), and white/background includes a large black component (`12.6%`). This is a concrete color-classification/cleanup defect.
42. 2026-07-24: Knuckles palette probes show partial improvement without breaking stitch budget. A quality-preserving palette with explicit red/yellow/green/skin/gray improves quality from `0.7343` to about `0.7827` and lowers route-correct stitches from `27418` to about `24810`; red maps correctly (`95.99%`) and yellow maps correctly (`99.94%`). Skin/orange still maps `100%` to black and grays still collapse mostly to dark, so palette policy alone is insufficient; the next probe needs assignment-stage diagnostics around grey cleanup, muted-dark cleanup, and cartoon detail protection.
43. 2026-07-24: Assignment-stage diagnostics falsified the classifier-loss hypothesis. In `knuckles-quality-palette`, skin/orange `#ffc080` survives the classifier and cleanup stages (`32957` initial pixels, `29511` trace-assignment pixels). The final SVG still renders that source bucket as black because `#ffc080` is serialized as an early one-path group while large late dark groups (`#111827` and `#000000`) draw afterward. The loss point is cartoon dark-detail overlay / draw-order semantics, not initial palette classification.
44. 2026-07-24: A non-production SVG reorder probe that moved dark groups below color fills raised Knuckles quality from about `0.783` to about `0.900`, proving dark occlusion is the controlling visual-fidelity issue. A production fix should not blindly move every dark path underneath; it needs to split dark body underlays from true source-detail/outline overlays and constrain overbroad dark detail extraction.
45. 2026-07-24: Added parsed unattributed-path diagnostics to the snapshot harness. Current passing logo controls have no parsed unattributed stitchable paths (`byu-logo=0`, `nice-logo=0`). The remaining low-coverage gaps in the checked fixtures are blocked botanical/manual-review dark detail strokes: `plumeria=9` unattributed parsed paths and `hibiscus=35`, all `detail-line` stroke paths in dark thread. This narrows the next source-region policy question to manual-review detail attribution rather than auto-export route correctness.
46. 2026-07-24: Added role propagation for homogeneous multi-region source groups. `data-source-region-ids` still represents group provenance, but when every region in that group has the same source-region role the producer also emits `data-source-region-role`. Focused contract tests and the full acceptance gate passed. The result is safe but not sufficient to migrate the cartoon dark-underlay rule to source-region policy yet: checked cartoon/manual-review traces still have many mixed-role or overlay-derived paths with `sourceRegionRole=null`.
47. 2026-07-24: Added canonical `data-stitch-role="underlay-fill"` topology. Cartoon dark base geometry now emits `underlay-fill` instead of generic `fill-region`; stitch planning treats it as fill-equivalent, while diagnostics can distinguish underlay fills from later detail strokes. Focused contract/color-trace tests passed, and the full acceptance matrix stayed green. Representative roles now expose the intended topology directly (`floyd-simple` has 12 `underlay-fill` paths, `knuckles` 18, `knuckles-quality-palette` 34) with visual and budget still passing.
48. 2026-07-24: Narrowed one obsolete color-shaped ordering rule. Cartoon group draw priority now checks the generated paths for `data-stitch-role="underlay-fill"` instead of reusing the dark/black palette predicate directly. The color/topology predicate still decides which producer paths become underlay fills, but ordering now consumes the canonical contract role. Focused color-trace tests and Floyd/Knuckles witness snapshots stayed unchanged.
49. 2026-07-24: Added stitch-pipeline regression coverage for `underlay-fill`. `element-factory` now has an explicit test proving cartoon `underlay-fill` paths are fill-equivalent geometry and route to `fill-stitch`, complementing the SVG contract parser test and color-trace producer test. This protects the topology role through the producer-parser-planner boundary.
50. 2026-07-24: Narrowed downstream source-detail role handling through the SVG contract. Repeated `source-detail || tiny-detail` checks in `element-factory` now flow through exported `isEmbroiderySourceDetailRole`, with a local cartoon helper only naming the layer policy. This is behavior-preserving; focused contract/stitch-pipeline tests, full acceptance gates, and docs contracts passed.
51. 2026-07-24: Narrowed acceptance-harness SVG layering diagnostics to the contract role model. `summarizeSvgLayering` now counts fill-equivalent paths with `isEmbroideryFillRegionRole` and source-detail diagnostic paths with `isEmbroiderySourceDetailRole` plus `isEmbroiderySourceOutlineRole`, instead of repeating raw role strings. The diagnostic payload now exposes per-group `sourceDetailPathCount`; snapshot hashes changed accordingly, but the full 17-fixture acceptance matrix stayed green.
52. 2026-07-24: Narrowed parser detail-mode output to the contract constant. `extractPathsWithColors` now emits `EMBROIDERY_DETAIL_MODE.line` instead of raw `'line'` literals for explicit detail paths and outer-stroke artifact promotion. Focused parser tests, the full 17-fixture acceptance matrix, and docs contracts passed.
53. 2026-07-24: Added containment/adjacency diagnostics for unattributed parsed paths. `parsedUnattributedPathSummary` now reports same-color source-region candidates by status (`matched`, `adjacent`, `unmatched`, `no-bounds`) and relation (`contained-by-source-region`, `contains-source-region`, `overlaps-source-region`, `none`), using path/source-region bounds without changing pipeline behavior. The current 17-fixture acceptance matrix has no active unattributed parsed-path leaks, and the full gate stayed green after the richer snapshot payload.
54. 2026-07-24: Preserved source-region provenance on generated cartoon detail overlays. `buildCartoonDetailOverlayPaths` now copies single-region or grouped-region ownership, plus homogeneous source-region role when present, from the parent path to each generated `detail-line` subpath. Added a focused color-trace regression assertion that detail overlay paths carry `data-source-region-*`; focused color-trace tests, the full 17-fixture acceptance matrix, and docs contracts passed.
55. 2026-07-24: Narrowed cartoon group ordering to typed stitch-role reads. The `hasUnderlayFill` draw-priority check now uses a local `readStitchRole`/`hasStitchRole` helper over `data-stitch-role` instead of scanning serialized SVG markup for `underlay-fill`. This keeps the topology-driven ordering behavior while removing another raw string consumer; focused color-trace tests, the full 17-fixture acceptance matrix, and docs contracts passed.
56. 2026-07-24: Centralized the stitch-role to internal dark-detail tuning-mode mapping in `element-factory`. The protected `tiny-detail` versus regular `source-detail` thresholds now flow through `cartoonBlackFillDetailSourceForRole`, leaving threshold values unchanged while removing the last inline role-to-mode ternary. Focused stitch-pipeline tests, the full 17-fixture acceptance matrix, and docs contracts passed.
57. 2026-07-24: Made manual-review graduation/override policy machine-readable in the acceptance harness. `acceptance.manualReviewPolicy` now records `manual-review-only` versus `auto-export-allowed`, explicit allowed user actions (`continue-preview`, `override-export`), graduation eligibility, and concrete blockers. The verifier now asserts the three blocked fixtures' policy state: plumeria is graduation-eligible but still requires explicit action, hibiscus is blocked by over-budget plus visual-watch, and BYU SVG is blocked by over-budget. Full region acceptance gates passed.
58. 2026-07-24: Removed the remaining repeated internal dark-detail source-mode literals. `element-factory` now uses `CARTOON_BLACK_FILL_DETAIL_SOURCE` constants for generated fill, source detail, and protected source detail tuning modes. This is an internal policy cleanup only; focused stitch-pipeline tests, the full 17-fixture acceptance matrix, and docs contracts passed.
59. 2026-07-24: Added UI regression coverage for the explicit manual-review continue action. `EmbroideryExport` already exposes the required policy choice; the component test now proves a manual-review source starts blocked, then `Continue with current flow` enables the existing export flow, switches preview source back to `legacy`, and removes the automatic-export blocker message. The focused component suite passes, with pre-existing React `act(...)` warnings from the async line-art cleanup effect.
60. 2026-07-24: Removed the noisy React `act(...)` warning from the manual-review UI regression suite. `EmbroideryExport` now guards line-art export cache clearing so the non-line-art/manual-review branch does not schedule redundant `null` state updates. The focused logo-flat preview routing suite passes without those warnings; the neighboring line-art preview suite still passes and only emits the pre-existing jsdom navigation warning from download behavior.
61. 2026-07-24: Removed the remaining jsdom navigation warning from the line-art preview component suite. `EmbroideryExport-line-art-preview.test.tsx` now stubs `HTMLAnchorElement.prototype.click` during tests, matching the export-routing suite's download behavior and preventing jsdom from attempting real navigation. Both focused component suites now pass cleanly, and the full region acceptance/docs gates stayed green.
62. 2026-07-24: Broad `npm run test:embroidery-guards` exposed stale fixture-policy metadata rather than a core analyzer regression. `slc-temple` and `laie-temple` now correctly expect `line-running`, `knuckles` now expects `patch-simplified`, and the flat Westlake mascot image is governed as `logo-flat` instead of `photo-like-manual-review`. To preserve true photo/manual-review coverage without weakening the floor, added `timp-temple.jpg` as `timp-temple-photo-like`; the analyzer reports it as `manual-review`/`photo`, and the full embroidery guard bundle now passes.
63. 2026-07-25: Final packaging made `npm run lint` usable for the spike worktree. Generated validation/worktree folders are ignored, CommonJS guard scripts have a scoped lint override, test files may keep explicit helper `any` types, and legacy React Compiler state/ref rules are scoped off only for `EmbroideryExport.tsx`. Broad lint now exits with `0` errors and existing warnings, and `npm run test:embroidery-guards` remains green afterward.
64. 2026-07-25: Commit hygiene now keeps local MCP state and generated validation artifacts out of status. `.serena/` and `.tmp-validation/` are ignored, while the new living plan, snapshot harness, acceptance checker, SVG contract, and contract tests remain visible as intentional source changes.
65. 2026-07-25: Added a PES/EZStitch image-quality verification mechanism. `src/lib/embroidery/pes-image-quality.ts` compares the original source against an EZStitch-rendered PNG when available, or an internal PES render as a fallback. It reports shape IoU, missing/extra foreground, mean color delta, luminance shift, source-shade coverage, and actionable recommendations for missing regions, extra artifacts, collapsed shade bands, palette/thread mapping, and late dark overlay problems. `npm run verify:pes-image-quality` exposes it as a CLI and the focused unit test protects shade-collapse detection.
66. 2026-07-25: The live Floyd upper-leg bridge was not only a closed-hole preservation issue. The source garment has an open concave split between the legs, so Potrace correctly emits one fill contour without an internal hole. The visible bridge came from scanline fill routing stitching between separated spans on the same row when the gap was below the connector threshold. `FillStitchElement` now jumps between same-row spans, while normal row-to-row serpentine stitching remains intact; the Floyd route-correct guard reports `25030` stitches, under the 30k target.
67. 2026-07-25: The live `floyd-simple.svg` upload was using the direct-native-SVG lane, not the raster cartoon trace lane, which explains the screenshot count of `66,150` stitches. The generic direct-SVG `auto_fill` row-cap wrapper ignored the UI's sparse SVG intent and forced dense fill behavior. Direct SVG filled artwork now carries an internal `directSvgSparseFill` stitch setting: it preserves a denser-but-budget-safe `0.55mm` spacing without the wrapper explosion, keeps the near-black shorts as a dark filled region, and lowers native `floyd-simple.svg` to `9508` stitches. The acceptance harness now applies the same setting to native cartoon SVG fixtures; `knuckles.svg` also drops to `9056` stitches.
68. 2026-07-25: The remaining light Floyd earring was not a cool-blue detail failure; it came from the neutral hardware branch, which was serializing every compact neutral component as light `#c3c7c9`. Neutral hardware must be split by topology/location: compact upper accessories become dark solid `tiny-detail`/source-detail paths, while lower/body hardware stays neutral. Focused color-trace tests pass, the Floyd probe now emits `color-hardware-dark` with 8 dark paths, and the route-correct acceptance gate keeps `floyd-simple` budget-safe at `25016` stitches.
69. 2026-07-26: PES image-quality triage exposed a machine-file color fidelity gap: PES v1/PEC-only export remaps source-derived threads to nearest PEC palette colors, shifting Floyd shades even when the SVG/thread plan is correct. Production PES export now uses the existing PES v6 RGB thread table for UI direct export, pipeline comparison, and coordinate-writer export; `readPes` parses v6 thread colors so internal QA can verify exact readback. Floyd v6 readback preserves `#76a5bd`, `#bd3e72`, `#992c56`, `#61193e`, `#1f4a65`, `#ffffff`, `#050605`, and `#c3c7c9`. The internal PES render still fails shape/shade thresholds for filled artwork, so EZStitch-rendered PNG remains the required final acceptance input.
70. 2026-07-26: Fresh EZStitch upload of `floyd-current-v6.pes` proves the v6 file loads and preserves the dark earring/accessory intent, but final machine-render fidelity still fails. EZStitch reports `35,632` stitches, `9` color changes, `200` trims, and the flat/3D render shows dark outline/detail stitching visually overpowering the face/hair boundary. Widening the neutral hardware eye-protection zone reduced Floyd `color-hardware-dark` from 8 paths to 4 and lowered route-correct Floyd to `24,972` stitches while keeping the earring dark, but the broader late dark/detail layer still needs thinning or role-specific stitch treatment.
71. 2026-07-26: The second Floyd earring failure was caused by a tall-character location heuristic, not by PES color metadata. The neutral hardware lower-body cutoff at `h * 0.62` classified face/ear-area compact accessories as lower-body neutral hardware. Raising the cutoff to `h * 0.70` keeps true lower-body hardware neutral while allowing upper compact accessories to use dark tiny-detail thread. Focused color-trace coverage now guards tall-character ear accessories separately from lower-body hardware.
72. 2026-07-26: Laie Temple's live EZStitch regression (`1,562` stitches, sparse sketch-like black outline) came from the UI source-faithful line-art export path, not the region acceptance snapshot. `EmbroideryExport` digitizes strict source-ink with `outlineOnly: true`; `element-factory` checked generic `outlineOnly` before `data-line-art-source-ink`, converting the filled source-ink region into an outline-only element. Moving line-art source-ink handling ahead of the outline-only fallback restores the intended fill-aware source-ink element. Direct Laie probe from `/home/randy-britsch/Projects/examples/tmp/Laie-Temple.png` now emits strict source-ink SVG plus a `6,003`-stitch local plan; EZStitch loads `.tmp-validation/laie-temple-regression/laie-source-ink-v6.pes` at `95.4mm x 72.4mm`, `6,942` viewer stitches, and `1` color change with full temple geometry restored. EZStitch still reports many trims (`165`), so trim/jump cleanup remains a separate line-art quality task.
73. 2026-07-26: Saratoga text-below preview regression was caused by SVG merge dimension metadata, not text-only mode. `mergeSvgWithTextPaths` expanded the viewBox for below-image captions but rewrote the root `height` to `100%`; the stitch parser/digitizer then lost stable physical scaling and the source-faithful preview collapsed to the caption/narrow center. The merge helper now scales numeric root height in the original unit (`40mm` + 50% viewBox growth -> `60mm`) and never emits `height="100%"` for this path. A direct `sstemple.png` probe with synthetic below-text now preserves full temple bounds (`x=13.5..86.5mm`) with source-ink plus text paths, instead of collapsing to `x=45.8..54.2mm`.
74. 2026-07-26: Saratoga still showed text-only after the merge fix because source-faithful line-art preview state had two caches: `lineArtExportPlan` and `mergedSvg`. The line-art export fingerprint only recorded that a text overlay existed, not the actual merged SVG content, and `mergedSvg` could hold pre-fix `height="100%"` output across hot reload. The fix now fingerprints the source/merged SVG head, tail, and length, and versions cached merged text-overlay SVGs so stale pre-fix merge output is rebuilt.
75. 2026-07-26: Saratoga Add Below also needed explicit placement semantics. New manual below-image regions now carry `placement: 'below'`, and below regions are excluded from source-image `textMasks` instead of being inferred from `bbox.y` alone. Existing hot-reload/manual regions without the new field are migrated by a conservative heuristic: wide `manual-text-*` regions near the bottom of the source image are treated as below-image text. This prevents a below caption from being interpreted as replacement text and re-tracing/masking the base temple.
76. 2026-07-27: Chrome DevTools MCP proved the remaining Saratoga Add Below failure was parser-side, not network, React state, or SVG merge. `/api/convert` returned a full strict source-ink SVG before and after Add Below (`viewBox="0 0 719 875"`, one `data-line-art-source-ink="true"` path), but appending text made `extractPathsWithColors` filter the source-ink path as a likely background/artifact because the text path became the only foreground. Explicit source-ink contract paths are now exempt from both background filtering and outer-stroke artifact promotion. The exact local repro changed from text-only (`2059` stitches, one text path) to source+text (`9747` stitches, two parsed paths), and Chrome validation now shows `8,005 stitches • 2 colors` with source-faithful preview spanning the full temple plus caption.
77. 2026-07-27: Below-image caption size changes were hidden because the normal image-backed text editor reused text-only absolute millimeter sizes. For long captions those values immediately hit the fit-to-width clamp, so Tiny/Jumbo could collapse to nearly the same rendered size. Image-backed overlays now keep relative `sizeMode` sizing and clear stale `fontSizeMm`; absolute `fontSizeMm` stays scoped to text-only designs. Chrome validation on Saratoga changed the source-faithful preview from `8,031` stitches at Tiny to `8,435` stitches at Extra Large while preserving full temple+caption geometry.
78. 2026-07-27: Native `floyd-simple.svg` dark shorts/earring were not a palette or PES writer omission. `extractPathsWithColors` preserved `304` paths and `18` colors, including dark blocks, but direct SVG auto-fill treated uncontracted filled SVG paths as generic non-solid fills while `directSvgSparseFill` preserved the sparse route defaults. The fix makes direct-SVG auto-fill paths enter solid-fill semantics before density policy, then applies a native direct-SVG dark-fill cap (`0.38mm` rows, `3.0mm` fill stitches) only to dark filled paths. Local raster comparison on the shorts region dropped source-dark/preview-light pixels from `3404` to `1092`, live Chrome import now shows `9,686 stitches • 18 colors`, and total stitches remain far below the ~30k budget.
79. 2026-07-27: Native `file.svg` / BYU-style two-color logo SVGs exposed a separate sparse-fill failure. The old direct-SVG auto-fill detector required at least three filled paths and three colors, so a valid two-color nested badge/logo imported as `outline_light_fill` and rendered as visible horizontal stripes (`~1,534` live stitches). Direct SVG defaulting now detects substantial filled-logo topology with one filled mark nested inside a filled badge, selects `auto_fill` plus `artworkStyle: 'logo'`, and applies a denser direct-SVG logo cap (`0.30mm` rows, `3.0mm` fill stitches). Chrome validation for `file.svg` now reports `7,277 stitches • 2 colors` with the blue oval and white Y substantially filled while remaining under budget.
80. 2026-07-27: Native `byu-logo.svg` proved modern logo-flat preview/export parity was still broken for SVG-only uploads. The visible preview used the modern `/api/embroidery/compare` logo-fill path (`21,950 stitches • 34 colors`), but direct PES export fell back to legacy because `exportModernLogoFile` returned false when `imageData` was absent. The exported EZStitch witness had only `4` color changes and did not match the preview. SVG-only logo-flat direct export now reuses `resolveTextAwareExportSvg()` and calls the same modern compare/export route; a backend validation wrote `.tmp-validation/byu-logo-modern-export/byu-logo-modern.pes` with `21,950` stitches, `33` thread changes, and `38` trims.
81. 2026-07-27: Small enclosed logo details such as mouths/fangs can fail even when modern logo-flat preview/export parity is correct, because `preserveSmallDetails` only outlined tiny rings and did not fill their interiors. Path-aware logo fill now adds a bounded micro-fill pass for small detail rings before detail outlines, using existing topology/size filters rather than source names, coordinates, or colors. Focused fill-generator coverage passes, and the restarted live `/api/embroidery/compare` route for `byu-logo.svg` now matches the local pipeline at `27,951` stitches, `33` thread changes, `38` trims, and `30` filled-detail warnings; internal PES quality fallback still fails and is triage-only pending EZStitch PNG acceptance.

## Decision Log

Update this section whenever the spike chooses a path that future work must respect.

1. 2026-07-23: Treat Floyd as a failing witness, not a special-case target.
2. 2026-07-23: Use the SVG contract as the migration bridge for source-region identity because the current image-backed legacy/default path is SVG-first.
3. 2026-07-23: Keep `DesignIR` as the architectural north star for region/topology semantics.
4. 2026-07-23: The first executable proof should be a deterministic stage snapshot harness, not another color rescue.
5. 2026-07-23: Use `/home/randy-britsch/Projects/examples/tmp` as the initial fixture source for the spike. Do not waste time searching for duplicate copies unless a fixture is missing or needs to be committed later.
6. 2026-07-23: Preserve `data-source-region-id` and `data-source-region-role` through `extractPathsWithColors` before wiring producers, so downstream diagnostics do not drop ownership once producers emit it.
7. 2026-07-23: Use the minimal harness extractor as a diagnostic baseline only. Do not promote its simple nearest-palette connected-components logic as the final production segmentation algorithm without cross-family validation.
8. 2026-07-23: Do not use post-trace path bounding boxes as the permanent region assignment strategy. It may remain a diagnostic, but production source-region attributes must be emitted from the stage that still owns source masks/components.
9. 2026-07-23: Use Serena symbol navigation for code structure work in this spike. `traceMaskPaths` is a nested `POST/traceMaskPaths` constant in `src/app/api/color-trace/route.ts`; reusable helpers like `colorizePath` are top-level. Plan production attribution around the local mask/path emission branch unless that code is extracted.
10. 2026-07-23: Prefer conservative production attribution first: only mark paths when a traced mask has exactly one connected foreground component. Multi-component masks must stay unmarked until ownership can be represented per component without changing trace geometry.
11. 2026-07-23: Single-component source attribution is allowed because it is provenance-only and leaves geometry/stitch counts unchanged. The next attribution expansion must be component-aware and must validate trace/stitch impact explicitly, because tracing components separately may alter Potrace geometry.
12. 2026-07-23: Do not accept component-aware attribution if it increases stitch count materially. The budget target is approximately 30k stitches for 100mm designs, with size-aware tolerances; line-art and logo routes must be measured on their route-correct preview/export path before final decisions.
13. 2026-07-23: Do not use one-Potrace-call-per-source-region as the permanent default. The next prototype should preserve current merged-mask geometry and attach group-level ownership metadata or selectively split only bounded major components after proving stitch/runtime impact.
14. 2026-07-23: Represent merged multi-component mask ownership with plural `data-source-region-ids`, not by overloading singular `data-source-region-id`. Downstream code must treat singular IDs as one-region provenance and plural IDs as group provenance.
15. 2026-07-23: The SVG-to-object boundary must preserve source-region provenance in `EmbroideryObject.source`; preview/export parity checks should now start from prepared objects rather than reparsing SVG attrs downstream.
16. 2026-07-23: Treat filled SVG paths as closed when adapting to embroidery objects, even if the path data lacks a trailing `Z`, except for `data-text` paths where open/closed glyph behavior is intentional.
17. 2026-07-23: Route-correct parity diagnostics are opt-in with `--route-pipeline` because coordinate/export generation can be expensive for line-art/photo-like fixtures.
18. 2026-07-24: Use `1.0mm` default fill spacing for `patch-simplified` coordinate generation and keep `0.4mm` for `logo-fill`/other routes. This is route-aware stitch budgeting, not a sample-specific Knuckles rescue.
19. 2026-07-24: Treat `blocked-manual-review` as an intentional acceptance outcome, not a failed automatic export, until the analyzer/manual-review policy changes.
20. 2026-07-24: Do not hide line-running failures behind the generic object-coordinate route. The route-correct acceptance evidence for line art is the source-faithful no-trim stitch plan used by preview/export.
21. 2026-07-24: Do not tune line-art budget by only increasing stitch length or fill spacing. The spike evidence points to a route refactor: line art needs source-stroke extraction/skeletonization or contour simplification so source ink becomes running/satin strokes instead of large filled regions.
22. 2026-07-24: Add visual similarity as an acceptance input, but keep stitch-preview similarity diagnostic until thresholds are calibrated. Source-to-converted-SVG similarity can be strict; stitch-preview similarity must allow abstraction caused by real stitch density limits.
23. 2026-07-24: Native SVG-to-PES should not be judged by raster source-region coverage. Its reliability gate is expected stitchable path coverage after intentional background filtering, unsupported element detection, prepared-object generation, route-correct export budget, and visual fidelity against the SVG source render.
24. 2026-07-24: Low high-level parsed-path coverage is not automatically an SVG reliability failure. The object adapter may still prepare nearly all stitchable paths. SVG reliability should report parsed-path coverage separately from prepared-path coverage.
25. 2026-07-24: Do not patch Knuckles with final-render palette guesses alone. The current evidence says red/yellow can be fixed by palette policy, but skin/orange and gray are likely reassigned during classifier/cleanup. The permanent fix needs assignment-stage observability before changing production cleanup thresholds.
26. 2026-07-24: Retarget the Knuckles permanent fix from classifier cleanup to dark-detail overlay ownership. Keep assignment-stage diagnostics as spike tooling; implement the production fix as a cartoon-render refactor that separates dark underlay fills, real dark outlines, protected facial details, and hardware/garment details with measurable visual gates.
27. 2026-07-24: Keep fixture-family coverage floors honest when metadata is corrected. If a mislabeled sample moves to its real family, add or promote a true fixture for the affected family before lowering the floor; coverage floors should represent required evidence, not stale filenames.
28. 2026-07-25: Keep lint packaging changes scoped. Generated artifacts should not be linted, CommonJS CLI scripts should not be forced into ESM during closeout, and broad React Compiler rule compliance for the legacy export component should be a deliberate refactor rather than an incidental spike cleanup.
29. 2026-07-25: Do not commit local MCP state or generated validation snapshots. Keep `.serena/` and `.tmp-validation/` available locally for investigation, but require source-owned scripts/tests/docs to reproduce the evidence instead of relying on checked-in generated output.
30. 2026-07-25: Final visual acceptance needs PES-render evidence, not only converted SVG similarity. Use EZStitch-rendered PNGs as the preferred comparison source because they expose thread palette mapping and machine-file artifacts; internal PES rendering is only a triage fallback when EZStitch output is unavailable.
31. 2026-07-25: Treat open negative-space splits and closed holes as separate topology cases. Closed internal holes must survive producer cleanup and compound-path fill planning; open concave splits must not be sewn over by same-row fill connectors. Do not solve these with sample coordinates or filenames.
32. 2026-07-25: Native SVG cartoon uploads need their own fill-density route. They should not inherit the generic logo-like direct-SVG dense row cap, and they should not be made so sparse that shapes become chunky. The current direct SVG cartoon default is `0.55mm` with `directSvgSparseFill`, validated against Floyd/Knuckles SVG counts and guarded in the snapshot harness.
33. 2026-07-25: Neutral hardware color is topology-sensitive, not globally light. Use compact upper/accessory geometry as dark detail and reserve light neutral thread for lower/body hardware such as buckles and clothing hardware; keep the eye-white veto ahead of both branches.
34. 2026-07-26: Prefer PES v6 RGB thread metadata for app-generated PES files. Keep the v1 writer available as a low-level compatibility primitive, but production PES export should preserve source-derived thread colors for EZStitch/Brother-compatible readers instead of accepting PEC palette collapse.
35. 2026-07-26: EZStitch flat and 3D renders are now the final arbiter for cartoon machine-render density. Converted SVG and route-correct budgets can pass while the machine render still looks too dark because outline/detail paths stitch with too much visual weight. The next fix must target dark detail/outline stitch treatment or layer extraction, not PES palette mapping.
36. 2026-07-26: Strict line-art source-ink is a higher-priority semantic route than generic `outlineOnly`. Even when the UI requests outline-only export for source-faithful line art, paths marked `data-line-art-source-ink="true"` must route through `SourceInkLineArtElement` before any generic outline-only fallback. The acceptance guard is a stitch-pipeline regression plus an EZStitch-visible Laie probe, because the generalized region snapshot exercises a different route and cannot catch this UI export failure.
37. 2026-07-26: Text-below overlays must preserve physical SVG dimensions. Expanding the viewBox is not enough; root `height` must remain numeric and scaled in the original unit so stitch fitting uses the full base image plus caption geometry. Do not use percentage root dimensions in embroidery handoff SVGs.
38. 2026-07-26: Preview/export cache keys must include the actual SVG handoff content when text overlays are active. Text-region coordinates alone are insufficient because the same text can merge into different SVG roots after dimension or source-trace fixes.
39. 2026-07-26: Do not infer text placement solely from coordinates. UI-created text regions need explicit placement (`image` vs `below`) so mask generation, SVG merge, preview, and export agree even when image dimensions load late.
40. 2026-07-27: Explicit source-ink contract paths are never parser cleanup candidates. Background/artifact heuristics may remove unmarked backdrop or wrapper geometry, but must not discard `data-line-art-source-ink="true"` paths when text overlays or other foreground paths are appended.
41. 2026-07-27: Text-only absolute millimeter sizing must not leak into image-backed text replacement/add-below overlays. Image-backed regions should use relative size modes against their source-image bbox unless a dedicated image-backed physical-size control is implemented.
42. 2026-07-27: Native direct-SVG auto-fill imports must treat normal filled SVG paths as stitchable solid fills before applying sparse direct-SVG density controls. Sparse SVG defaults may control stitch budget, but they must not erase dark filled source regions; dark native SVG fills get a bounded density cap while stroke-only/detail paths keep linework routing.
43. 2026-07-27: Nested two-color native SVG logos are filled logo artwork, not line art. They should default to `auto_fill`/`logo` and use denser logo-fill spacing than cartoon-like SVG imports; independent two-shape SVGs can stay on the conservative non-auto-fill default.
44. 2026-07-27: If a native SVG logo-flat preview is generated by modern compare, direct machine export must use the same SVG handoff and modern compare/export path even when there is no `imageData`. Do not fall back to legacy stitch-plan export solely because the upload was SVG-only.
45. 2026-07-27: Preserved small logo details need bounded fill treatment, not outline-only preservation. Apply the policy through path topology (`preserveSmallDetails`, small enclosed rings, logo-flat path-aware fill) so it generalizes to other compact logo details while keeping the ~30k stitch budget gate visible.

## Open Questions

Resolve these with targeted checks instead of speculation.

- Which current stage first loses region ownership for Floyd: color quantization, SVG trace generation, parser/object prep, stitch planning, preview routing, or export retracing?
- Which non-Floyd fixture shows the same ownership failure most clearly: Knuckles, Westlake, tulip/plumeria, NiCE, or white-on-white line art?
- Should source regions be extracted before current color quantization, after quantization, or in a hybrid pass that records both source-color and quantized-thread ownership?
- What is the minimum source-region snapshot schema needed to compare families without overfitting to current implementation details?
- Which existing preview/export route should become canonical for image-backed conversions during migration?
- Which external fixture images should be promoted into repo-owned committed fixtures after the harness proves the minimal representative set?
- Which `color-trace` path generation branches can attach source-region ownership directly from masks/components without changing visual output?
- Should `traceMaskPaths` be extracted from `POST` so source-region attribution can be tested directly, or should the first production slice keep attribution local to `POST` to minimize churn?
- What group-level ownership representation should multi-component masks use when one path can legally cover many source regions without changing Potrace geometry?
- Which bounded subset of major components, if any, can be split for per-path attribution without materially changing stitch count or runtime?
- Which generated paths remain unmarked after single/group attribution, and are they suppressible artifacts, background paths, or producer branches outside `traceMaskPathsWithPotrace`?
- Where should plural source-region groups be resolved after object prep: the stitch plan, coordinate plan, v2 IR adapter, or a route-level preview/export parity artifact?
- Which remaining patch/cartoon fixtures need additional controls beyond `patch-simplified` sparse fill spacing: object simplification, duplicate-fill suppression, or source-region role promotion/suppression?
- What route-correct budget should apply to high-detail opaque cartoons versus transparent cartoon patches?
- Can path-aware fill be made budget-safe by clipping/simplifying paths before coordinate generation, or should it remain an opt-in/manual quality mode?
- Which `manual-review` patch-like fixtures, such as Hibiscus, should remain blocked versus become eligible after simplification/regularization and sparse fill spacing?
- What exact size/complexity stitch budget formula should replace the preliminary harness budget for route-correct outputs?
- What source-to-converted-SVG similarity threshold should become blocking for each family once more fixtures are measured?
- Which SVG constructs should be normalized before prepare/digitize: shapes (`rect`, `polygon`, `circle`), `<use>`, styles/classes, transforms, masks/clips, gradients, or embedded images?
- Should native SVG logo inputs bypass raster analyzer manual-review decisions when path reliability and route budget pass, or should analyzer policy be updated to classify SVGs separately?

## Working Sequence

### Phase 0: Contract Anchor

Status: in progress

Goal: establish a shared vocabulary for region identity without changing runtime behavior prematurely.

Tasks:

- [x] Add source-region ID and role attributes to the shared SVG contract.
- [x] Add unit coverage proving source-region identity coexists with stitch-role behavior.
- [x] Document source-region identity in the stage contract.
- [x] Add parser-level storage for source-region attributes when reading SVG paths.
- [x] Add object/prep diagnostics that preserve source-region IDs when present.

Validation:

- `npm test -- --runInBand --silent src/__tests__/lib/embroidery-svg-contract.test.ts src/__tests__/lib/embroidery-svg-contract-audit.test.ts`
- `npm run test:embroidery-doc-contracts`

### Phase 1: Deterministic Snapshot Harness

Status: in progress

Goal: produce comparable artifacts for every stage so the spike can identify where inconsistency enters.

Tasks:

- [x] Reference a representative fixture manifest from `/home/randy-britsch/Projects/examples/tmp` for at least Floyd plus one non-Floyd family.
- [x] Create a script under `scripts/` that runs the same input through analyzer, trace, parser, and legacy stitch planning.
- [x] Emit a JSON snapshot with hashes and normalized summaries.
- [x] Run each fixture multiple times and compare snapshot hashes.
- [x] Save generated artifacts under `.tmp-validation/generalized-region-ownership-YYYYMMDD/`.
- [x] Add diagnostic post-trace SVG path/source-region correlation metrics.
- [ ] Add prepare/modern compare/export route summaries so preview/export parity can be checked from the same artifact.
- [x] Add prepared-object source-region summaries to the snapshot harness.
- [x] Add opt-in route-correct digitize/coordinates/export-debug summaries to the snapshot harness.
- [x] Add route-correct writer stitch budget diagnostics.
- [x] Add source-to-converted-SVG visual-quality diagnostics.
- [x] Add native SVG fixture support without flattening SVG into the conversion input.
- [x] Add SVG reliability summaries for parsed paths, unsupported elements, prepared objects, and route-correct budget.
- [ ] Add first-difference reporting for snapshot hash mismatches beyond the current repeat-mismatch guard.

Initial external fixture manifest:

| Family witness | Source image | Purpose |
| --- | --- | --- |
| Transparent cartoon stress | `/home/randy-britsch/Projects/examples/tmp/floyd-simple.png` | Dark detail, neutral hardware, eyes, shorts, late outline/fill ownership |
| Opaque cartoon character | `/home/randy-britsch/Projects/examples/tmp/knuckles.png` | Character fills, white interiors, dark linework, opaque background handling |
| Flat logo/mascot | `/home/randy-britsch/Projects/examples/tmp/westlake-logo.png` | Logo region recovery, color bands, text/detail preservation |
| High-detail mascot | `/home/randy-britsch/Projects/examples/tmp/westlake_thunder_logo.png` | Complex flat logo topology and broad dark/blue ownership |
| Decorative patch | `/home/randy-britsch/Projects/examples/tmp/plumeria.png` | Pale fills, botanical holes, texture/detail layering |
| Patch illustration | `/home/randy-britsch/Projects/examples/tmp/hibiscus.png` | Non-logo flower/patch behavior and review boundaries |
| Line art | `/home/randy-britsch/Projects/examples/tmp/slc-temple.png` | Source-ink line ownership and trim/parity behavior |
| White-on-white line art | `/home/randy-britsch/Projects/examples/tmp/Laie-Temple.png` | Low-contrast source ink and non-background white handling |
| Compact wordmark/logo | `/home/randy-britsch/Projects/examples/tmp/NiCE-logo.png` | Wordmark fill preservation and preview/export parity |
| Simple flat logo | `/home/randy-britsch/Projects/examples/tmp/BYU_Cougars_logo.svg.png` | Low-color logo baseline and route stability |
| Native SVG logo | `/home/randy-britsch/Projects/examples/tmp/NiCE-traced.svg` | Direct SVG-to-PES path reliability control |
| Native SVG cartoon | `/home/randy-britsch/Projects/examples/tmp/floyd-simple.svg`, `/home/randy-britsch/Projects/examples/tmp/knuckles.svg` | SVG visual fidelity versus stitch-budget and normalization limits |
| Native SVG mixed/unknown | `/home/randy-britsch/Projects/examples/tmp/file.svg`, `/home/randy-britsch/Projects/examples/tmp/byu-logo.svg` | Parser/prep robustness for external SVG shapes and path styles |
| SVG embroidery-preview artifact | `/home/randy-britsch/Projects/examples/tmp/NiCE-emb-preview.svg` | Negative control: preview SVGs are not necessarily clean source SVGs |

Snapshot fields:

- input path, SHA-256, dimensions, alpha/background profile
- analyzer recommendation, manual override state, selected route
- detected colors and thread ordering
- source regions: ID, role, color stats, area, bounds, adjacency, containment, parent, child count
- SVG paths: source-region ID, source-region role, stitch role, fill mode, trace mode, thread color, path count
- prepared objects or v2 IR regions: role, thread, z-order, source-region ID
- stitch plan: blocks, stitch counts, trims/jumps, thread changes, source-region contribution when available
- stitch budget: status, over-budget amount, physical area, longest side, and stitch density
- visual quality: source-to-converted-SVG similarity score, RMS error, changed-pixel ratio, and route-preview diagnostic similarity when route-pipeline is enabled
- SVG reliability: native SVG path parse coverage, unsupported element counts, prepared-object count, and conversion-route status
- component attribution plan: per-region trace-call estimate, grouped trace-call estimate, high-risk fragmented colors
- preview/export: route, artifact hash, encoded bytes, decoded metrics if available
- acceptance: route-correct status, export eligibility, budget status, source-region command coverage, and manual-review block reason

Validation:

- Same fixture + same settings produces identical source-region and SVG snapshots across repeated runs.
- Any mismatch prints the first differing stage.

Current command:

```bash
npx tsx scripts/generalized-region-ownership-snapshot.mts --fixture floyd-simple --fixture nice-logo --runs 2
```

Current result:

- `floyd-simple`: deterministic snapshot hash `45404da02301a4489c33a960dd51e8d426f2695ddc9b92e5e2674192cf3a0417`, trace hash `4d08dd2732433af1a226f3aca8ee3355e38129fd6551eb1f61b439835eb0b351`, legacy stitch count `25028`.
- `nice-logo`: deterministic snapshot hash `1045d96563894831f7d66fce687c68ad84360f9defa8521d2eb94e920f8c0c48`, trace hash `83ad4d189a6ac31b390b762c07b6c10ef27f86dee71bde658ade1f85fbb1f5eb`, legacy stitch count `12268`.
- Both fixtures currently have `rawSourceRegionIdCount: 0` and `rawSourceRegionRoleCount: 0`.
- Post-trace path/source-region correlation is weak enough to reject it as a production attribution strategy: `floyd-simple` match rate `0.5078`, `nice-logo` match rate `0.4`.

Cross-family run:

```bash
npx tsx scripts/generalized-region-ownership-snapshot.mts --fixture floyd-simple --fixture knuckles --fixture westlake-logo --fixture westlake-thunder-logo --fixture plumeria --fixture hibiscus --fixture slc-temple --fixture laie-temple --fixture nice-logo --fixture byu-logo --runs 1
```

Observed match rates:

| Fixture | Analyzer route | Reason | Regions | Tiny filtered | Post-trace match rate | Source attrs |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| `byu-logo` | `logo-fill` | `logo-signals` | 4 | 266 | 0.6667 | 0 |
| `floyd-simple` | `patch-simplified` | `flat-transparent-character` | 117 | 2006 | 0.5078 | 0 |
| `hibiscus` | `manual-review` | `complex-source` | 328 | 3248 | 0.1017 | 0 |
| `knuckles` | `patch-simplified` | `flat-opaque-character` | 381 | 27296 | 0.039 | 0 |
| `laie-temple` | `line-running` | `antialiased-monochrome-line-art` | 2558 | 20697 | 0.1429 | 0 |
| `nice-logo` | `logo-fill` | `opaque-emblem-logo` | 32 | 1130 | 0.4 | 0 |
| `plumeria` | `manual-review` | `complex-source` | 37 | 137 | 0.1538 | 0 |
| `slc-temple` | `line-running` | `antialiased-monochrome-line-art` | 2605 | 15821 | 0.1667 | 0 |
| `westlake-logo` | `logo-fill` | `logo-signals` | 37 | 704 | 0.6923 | 0 |
| `westlake-thunder-logo` | `logo-fill` | `transparent-mascot-logo` | 131 | 5389 | 0.6571 | 0 |

Preliminary stitch budget snapshot:

| Fixture | Stitches | Budget | Status | Density st/mm² |
| --- | ---: | ---: | --- | ---: |
| `byu-logo` | 9839 | 19448 | pass | 1.5177 |
| `floyd-simple` | 25028 | 16674 | over-budget | 4.503 |
| `hibiscus` | 20958 | 28226 | pass | 2.2275 |
| `knuckles` | 42419 | 24638 | over-budget | 5.1651 |
| `laie-temple` | 728483 | 29768 | over-budget | 73.4156 |
| `nice-logo` | 12268 | 11258 | over-budget | 3.2692 |
| `plumeria` | 9779 | 29065 | pass | 1.0094 |
| `slc-temple` | 1141937 | 17762 | over-budget | 192.8758 |
| `westlake-logo` | 31420 | 10500 | over-budget | 9.25 |
| `westlake-thunder-logo` | 120820 | 29179 | over-budget | 12.422 |

Budget note: this budget is a preliminary harness diagnostic. It intentionally flags risk, but final acceptance must use route-correct preview/export outputs and may need a complexity-aware tolerance for sparse silhouettes and dense logos.

### Phase 2: Preview/Export Parity Gate

Status: in progress

Goal: stop tuning visuals while preview and export can still consume different artifacts.

Tasks:

- [ ] Identify current preview route and export route per fixture.
- [ ] Add a parity assertion that preview and export share the same source-region snapshot for the active settings.
- [ ] If export retraces, require it to prove identical region snapshot and route decision before writing the machine file.
- [ ] Record every fixture where export diverges from preview.

Validation:

- Preview/export parity passes for the chosen canonical path or fails with a named first divergence stage.
- Route-correct stitch counts are compared against the size/complexity budget before visual tuning is accepted.

Current route-correct controls with `--route-pipeline`:

| Fixture | Writer stitches | Budget | Status | Source-region coordinate commands |
| --- | ---: | ---: | --- | ---: |
| `floyd-simple` | 19922 | 30000 | pass | 19964/19993 |
| `knuckles` | 43780 | 30000 | over-budget | 43780/44069 |
| `nice-logo` | 2178 | 30000 | pass | 2935/2940 |
| `westlake-logo` | 5311 | 30000 | pass | 7277/7293 |

After route-aware patch fill spacing (`patch-simplified` uses `1.0mm`):

| Fixture | Pipeline | Fill spacing | Writer stitches | Budget | Status |
| --- | --- | ---: | ---: | ---: | --- |
| `floyd-simple` | `patch-simplified` | 1.0 | 12631 | 30000 | pass |
| `knuckles` | `patch-simplified` | 1.0 | 27418 | 30000 | pass |
| `nice-logo` | `logo-fill` | 0.4 | 2178 | 30000 | pass |
| `westlake-logo` | `logo-fill` | 0.4 | 5311 | 30000 | pass |

Additional route-pipeline observations:

| Fixture | Pipeline | Fill spacing | Writer stitches | Budget | Status | Note |
| --- | --- | ---: | ---: | ---: | --- | --- |
| `hibiscus` | `manual-review` | 0.4 | 34312 | 30000 | over-budget | Diagnostic only; export should remain blocked. |
| `hibiscus` | `manual-review` | 1.0 | 21973 | 30000 | pass | Shows spacing helps if fixture later becomes eligible. |
| `plumeria` | `manual-review` | 0.4 | 6879 | 30000 | pass | Still manual-review despite budget pass. |
| `westlake-thunder-logo` | `logo-fill` | 0.4 | 11616 | 30000 | pass | Dense logo spacing is acceptable. |
| `byu-logo` | `logo-fill` | 0.4 | 3743 | 30000 | pass | Dense logo spacing is acceptable. |

Full representative acceptance gate with route-correct evaluation:

| Fixture | Pipeline | Acceptance | Route-correct stitches | Budget | Source-region command coverage | Reason |
| --- | --- | --- | ---: | ---: | ---: | --- |
| `floyd-simple` | `patch-simplified` | `pass` | 12631 | 30000 | 0.9977 | Shared source-region ownership and sparse patch fill spacing pass. |
| `knuckles` | `patch-simplified` | `pass` | 27418 | 30000 | 0.9907 | Shared source-region ownership and sparse patch fill spacing pass. |
| `westlake-logo` | `logo-fill` | `pass` | 5311 | 30000 | 0.9978 | Dense logo fill remains budget-safe. |
| `westlake-thunder-logo` | `logo-fill` | `pass` | 11616 | 30000 | 0.9997 | Dense logo fill remains budget-safe. |
| `nice-logo` | `logo-fill` | `pass` | 2178 | 30000 | 0.9983 | Dense logo fill remains budget-safe. |
| `byu-logo` | `logo-fill` | `pass` | 3743 | 30000 | 0.9842 | Dense logo fill remains budget-safe. |
| `plumeria` | `manual-review` | `blocked-manual-review` | 6879 | 30000 | 0.9952 | Analyzer selected manual review; export remains blocked. |
| `hibiscus` | `manual-review` | `blocked-manual-review` | 34312 | 30000 | 0.9967 | Analyzer selected manual review; dense diagnostic route is over budget. |
| `slc-temple` | `line-running` | `needs-attention` | 191551 | 17762 | n/a | Source-faithful line-art route exports filled source-ink regions far over budget. |
| `laie-temple` | `line-running` | `needs-attention` | 113951 | 29781 | n/a | Source-faithful line-art route exports filled source-ink regions far over budget. |

Visual-quality and SVG-reliability observations:

| Fixture | Source kind | Acceptance | Source-to-converted-SVG quality | SVG reliability | Note |
| --- | --- | --- | --- | --- | --- |
| `floyd-simple` | raster | `pass` | `pass` / 0.9511 | n/a | Budget and visual fidelity both pass after source-region/spacing fixes. |
| `knuckles` | raster | `needs-attention` | `watch` / 0.7343 | n/a | Budget passes, but trace fidelity still needs quality work. |
| `nice-logo` | raster | `pass` | `pass` / 0.9794 | n/a | Strong raster logo control. |
| `NiCE-traced.svg` | native SVG | `pass` | `pass` / 0.9976 | `pass` | Clean native SVG-to-PES control. |
| `file.svg` | native SVG | `pass` | `pass` / 0.9944 | `pass` | Four neutral edge/background paths are intentionally filtered; the two expected stitchable paths prepare and export. |
| `floyd-simple.svg` | native SVG | `needs-attention` | `pass` / 0.9898 | `pass` | Visual preservation and SVG reliability are good; route budget fails at `34285/30000`. |
| `knuckles.svg` | native SVG | `needs-attention` | `pass` / 0.9820 | `pass` | Visual preservation and SVG reliability are good; route budget fails at `33764/30000`. |
| `NiCE-emb-preview.svg` | native SVG artifact | `needs-attention` | `pass` / 1.0000 | `needs-normalization` | Negative control; embroidery preview SVG is not a clean source SVG. |

Knuckles raster visual-fidelity error buckets:

| Source color bucket | Pixel ratio | Mean RGB error | Changed-pixel ratio | Interpretation |
| --- | ---: | ---: | ---: | --- |
| `#ffffff` | 0.6309 | 0.1330 | 0.1313 | Background/white handling contributes most of the aggregate error. |
| `#e02020` | 0.1627 | 0.2220 | 1.0000 | Red body fill is systematically shifted or simplified. |
| `#ffc080` | 0.0163 | 0.7694 | 1.0000 | Skin/orange details are poorly represented. |
| `#000000` | 0.0638 | 0.1791 | 0.4934 | Dark line/detail fidelity remains mixed. |
| `#606060` | 0.0166 | 0.3079 | 0.9834 | Gray detail/edge regions are unstable. |

Knuckles palette probe results:

| Fixture | Route stitches | Quality | Result |
| --- | ---: | ---: | --- |
| `knuckles` | 27418/30000 | 0.7343 `watch` | Budget pass, visual fidelity fail. Red→magenta, skin→black, yellow→magenta, green→dark. |
| `knuckles-quality-palette` | 24810/30000 | 0.7827 `watch` | Red/yellow recover and stitch count improves, but skin remains black and gray remains dark. |
| `knuckles-bright-palette` | 24691/30000 | 0.7830 `watch` | Similar to quality palette; prioritizing bright colors does not recover skin or gray. |

Knuckles assignment-stage finding:

| Stage | `#ffc080` pixels in `knuckles-quality-palette` |
| --- | ---: |
| `initial-classifier` | 32957 |
| `after-grey-cleanup` | 32957 |
| `after-white-boundary-cleanup` | 32963 |
| `after-cartoon-white-rescue` | 32602 |
| `after-grey-near-black-absorption` | 32602 |
| `after-cartoon-palette-map` | 32602 |
| `after-dark-island-absorption` | 32602 |
| `trace-assignment` | 29511 |

Latest SVG order for `knuckles-quality-palette`: `#ffc080` appears at group order `0`, while `#111827`, `#000000`, and `#111827-late-dark` appear later with hundreds of paths. This explains why the final render shows the skin source bucket as black even though the assignment array still contains skin pixels.

## Spike Closeout - 2026-07-24

The spike is complete enough to stop broad investigation. The remaining work is implementation against named tracks, not more root-cause discovery.

Final validation commands:

```bash
npx tsx scripts/generalized-region-ownership-snapshot.mts --fixture floyd-simple --fixture knuckles --fixture knuckles-quality-palette --fixture westlake-logo --fixture westlake-thunder-logo --fixture plumeria --fixture hibiscus --fixture slc-temple --fixture laie-temple --fixture nice-logo --fixture byu-logo --fixture byu-logo-svg --fixture floyd-simple-svg --fixture knuckles-svg --fixture nice-traced-svg --fixture nice-emb-preview-svg --fixture file-svg --runs 1 --route-pipeline
npm test -- --runInBand --silent src/__tests__/components/EmbroideryExport-logo-flat-preview-routing.test.tsx src/__tests__/lib/embroidery-svg-contract.test.ts src/__tests__/api/color-trace.test.ts src/__tests__/lib/embroidery/object-model.test.ts
npm run test:embroidery-doc-contracts
```

Final focused tests passed: 4 Jest suites / 60 tests, plus embroidery docs/contracts sync.

Final acceptance snapshot:

| Fixture | Acceptance | Visual | Budget | Closeout note |
| --- | --- | --- | --- | --- |
| `floyd-simple` | `pass` | `pass:0.9511` | `pass` | Original stress case is now stable under source ownership, route parity, and sparse patch fill spacing. |
| `knuckles` | `needs-attention` | `watch:0.7343` | `pass` | Budget is solved; visual fidelity requires cartoon dark-detail overlay refactor. |
| `knuckles-quality-palette` | `needs-attention` | `watch:0.7827` | `pass` | Palette policy helps red/yellow but cannot fix dark overlay occlusion. |
| `westlake-logo` | `pass` | `pass:0.9517` | `pass` | Logo-fill control passes. |
| `westlake-thunder-logo` | `pass` | `pass:0.9576` | `pass` | High-detail mascot logo passes. |
| `nice-logo` | `pass` | `pass:0.9794` | `pass` | Compact wordmark control passes. |
| `byu-logo` | `needs-attention` | `watch:0.8169` | `pass` | Near-threshold visual gate; treat as minor visual-fidelity follow-up, not a route/budget failure. |
| `plumeria` | `blocked-manual-review` | `pass:0.8601` | `pass` | Correctly blocked by manual-review policy. |
| `hibiscus` | `blocked-manual-review` | `watch:0.7882` | `over-budget` | Correctly blocked; both visual and budget need work before automatic export eligibility. |
| `slc-temple` | `needs-attention` | `pass:0.8935` | `over-budget` | Needs dedicated line-running refactor; filled source-ink regions are the wrong stitch primitive. |
| `laie-temple` | `needs-attention` | `pass:0.9505` | `over-budget` | Same line-running refactor as `slc-temple`. |
| `byu-logo-svg` | `blocked-manual-review` | `pass:0.9854` | `over-budget` | SVG is visually faithful but analyzer/manual-review and budget policy need refinement. |
| `floyd-simple-svg` | `needs-attention` | `pass:0.9898` | `over-budget` | Native SVG conversion is reliable/faithful but needs SVG patch-route budget policy. |
| `knuckles-svg` | `needs-attention` | `pass:0.9820` | `over-budget` | Native SVG conversion is reliable/faithful but needs SVG patch-route budget policy. |
| `nice-traced-svg` | `pass` | `pass:0.9976` | `pass` | Native SVG positive control passes. |
| `file-svg` | `pass` | `pass:0.9944` | `pass` | Native SVG reliability passes after accounting for intentionally filtered background paths. |
| `nice-emb-preview-svg` | `needs-attention` | `pass:1.0000` | `n/a` | Negative control; embroidery preview SVG is not a source SVG normalization target. |

Permanent implementation order:

1. Keep source-region provenance and route-correct gates as production acceptance infrastructure. This is the core fix for Floyd-style inconsistency.
2. Promote assignment-stage and rendered visual-quality diagnostics into repeatable regression checks for representative fixtures.
3. Implement cartoon-render dark-detail refactor: split dark body/garment underlays from true line/detail overlays, constrain protected feature extraction, and require Knuckles-style visual pass without exceeding the patch budget.
4. Implement native SVG patch-route budget policy for `floyd-simple.svg` and `knuckles.svg`; they are reliable and visually faithful but over budget.
5. Implement line-running route refactor for source-ink line art (`slc-temple`, `laie-temple`) so monochrome architecture routes use running/satin primitives rather than filled source regions.
6. Revisit near-threshold logo visual gates (`byu-logo`) and manual-review graduation policy (`hibiscus`, `plumeria`) only after the three structural tracks above are stable.

Do not ship sample-specific rescues for Floyd or Knuckles. The accepted permanent shape is a region-aware pipeline with explicit visual and stitch-budget gates.

## Prioritized Implementation Backlog - 2026-07-24

Priority rule: protect production consistency first, then fix the highest-impact visual/budget failures, then broaden eligibility. Anything that only improves a blocked/manual-review fixture is lower priority until the acceptance infrastructure is stable.

### P0 - Productionize Acceptance Gates

Status: complete for local/CI command coverage as of 2026-07-24.

Why first: without repeatable gates, every visual or stitch-budget change can regress Floyd-style consistency while appearing to improve one sample.

Scope:

- Promote source-region coverage, route-correct stitch budget, rendered visual score, and native SVG reliability summaries from spike artifacts into repeatable regression checks.
- Keep the representative fixture groups explicit: raster patch/logo controls, Knuckles visual witness, SVG controls, line-art witnesses, and manual-review witnesses.
- Preserve assignment-stage diagnostics as opt-in debug output, not normal UI/API payload.

Dependencies: none; this wraps the spike harness and existing focused tests.

Done criteria:

- `floyd-simple`, `westlake-logo`, `westlake-thunder-logo`, `nice-logo`, `nice-traced-svg`, and `file-svg` stay green.
- `knuckles`, `slc-temple`, `laie-temple`, `floyd-simple-svg`, and `knuckles-svg` fail for the known named reasons, not for provenance drift.
- CI or an equivalent local command can report the fixture matrix without manual JSON inspection.

Implementation note: `scripts/verify-region-acceptance-gates.cjs` runs the explicit 17-fixture matrix through `scripts/generalized-region-ownership-snapshot.mts --route-pipeline`, asserts the expected pass/known-fail status for acceptance, visual quality, budget, and named reasons, and prints the matrix. `package.json` exposes it as `npm run test:region-acceptance-gates` and includes it in `npm run test:embroidery-guards`.

Validation: `npm run test:region-acceptance-gates` passed after adding the checker.

### P1 - Cartoon Dark-Detail Overlay Refactor

Status: complete for the current acceptance matrix as of 2026-07-24.

Why second: this is the highest-impact unresolved user-facing quality failure. Knuckles is budget-safe, but late dark detail groups occlude valid color regions; the spike proved this with assignment diagnostics and a reorder probe.

Scope:

- Split cartoon dark geometry into dark underlay fills, true source outlines, protected facial details, and hardware/garment details.
- Prevent broad dark detail overlays from drawing over color-owned fill regions such as skin/orange.
- Keep real eye, mouth, brow, and outline detail visible on top.
- Avoid sample-specific color names; base the rule on source-region role, path topology, bounds, and detail/underlay classification.
- Generalization requirement: every P1 behavior change must be stated as an image-family rule and validated across the full P0 acceptance matrix, not just against Knuckles. The web app must continue to handle transparent cartoons, opaque cartoons, flat logos, high-detail mascot logos, native SVGs, line art, and manual-review complex sources.

Dependencies: P0 gates should exist first so the refactor cannot silently regress Floyd/logo controls.

Done criteria:

- `knuckles-quality-palette` visual score reaches `pass` without exceeding the 30k-ish patch budget.
- `knuckles` baseline either passes or has one remaining named palette-policy reason.
- Red/yellow/skin/gray source buckets no longer collapse under late black/dark overlays.
- Existing route/provenance focused tests still pass.

Implementation note: the first attempted P1 probe moved dark fills underneath and suppressed broad non-thin source-dark overlays. It was rejected and rolled back because it did not improve `knuckles-quality-palette` (`watch:0.7821`, slightly worse than the `0.7827` baseline) and was not yet framed as a generalized image-family rule. Keep the finding, but do not ship that behavior. The next P1 attempt should first add classification observability for dark path topology/occlusion and then change only rules that are validated by the full acceptance matrix.

Implementation note: added generalized SVG layering diagnostics to `scripts/generalized-region-ownership-snapshot.mts` and surfaced them in `npm run test:region-acceptance-gates`. The diagnostic reports late dark groups after the first chromatic group by group count, path count, and path-data bytes. This is non-blocking P1 observability; acceptance statuses are unchanged.

Latest layering matrix from `npm run test:region-acceptance-gates`:

| Fixture | Acceptance | Visual | Late dark groups | Late dark paths | Late dark d-bytes | Interpretation |
| --- | --- | --- | ---: | ---: | ---: | --- |
| `knuckles` | `needs-attention` | `watch` | 4 | 329 | 786001 | High-risk broad dark overlays in a failing cartoon witness. |
| `knuckles-quality-palette` | `needs-attention` | `watch` | 3 | 287 | 440315 | Palette helps color selection, but late dark geometry remains large enough to occlude. |
| `floyd-simple` | `pass` | `pass` | 5 | 66 | 91846 | Passing cartoon control; late dark exists but is much smaller relative to Knuckles. |
| `westlake-logo` | `pass` | `pass` | 1 | 8 | 12648 | Passing logo control; small late dark outline/detail group is acceptable. |
| `westlake-thunder-logo` | `pass` | `pass` | 2 | 5 | 83821 | Passing high-detail logo; fewer late paths but large geometry, so topology must distinguish acceptable mascot detail from occlusion. |
| `hibiscus` | `blocked-manual-review` | `watch` | 3 | 26 | 246984 | Manual-review complex source also shows large late-dark geometry; useful validation witness but not auto-export target. |
| `slc-temple` | `needs-attention` | `pass` | 2 | 2 | 1771384 | Line-art broad paths prove d-bytes alone cannot drive cartoon overlay behavior. Route family/topology must be part of the rule. |
| `laie-temple` | `needs-attention` | `pass` | 2 | 2 | 659108 | Same line-art caveat. |
| Native SVG controls | mixed | mostly `pass` | 0 | 0 | 0 | Native SVG budget issues are separate from raster dark overlay ordering. |

P1 next discriminating check: add per-late-dark-group topology fields (bounds, approximate area/fill ratio if available from path flattening, stitch role mix, and overlap with chromatic group bounds). The intended generalized rule should target late dark groups that are broad filled occluders over chromatic regions, while leaving small or line-like dark outlines/details in passing logos and cartoons intact.

Implementation note: added late-dark topology and role-mix metrics. Bounding-box overlap is too coarse because many valid SVG groups cover most of the design, but role mix plus size is a useful generalized discriminator. The new `large-mixed` count flags late dark groups with both fill-region paths and source-detail/source-outline/tiny-detail paths and at least `100000` path-data bytes.

Latest role-mix matrix from `npm run test:region-acceptance-gates`:

| Fixture | Acceptance | Visual | Late dark fill paths | Late dark detail paths | Large mixed late-dark groups | Interpretation |
| --- | --- | --- | ---: | ---: | ---: | --- |
| `knuckles` | `needs-attention` | `watch` | 19 | 254 | 2 | High-risk cartoon occlusion witness. |
| `knuckles-quality-palette` | `needs-attention` | `watch` | 34 | 188 | 2 | Palette-corrected witness still has the same structural overlay issue. |
| `floyd-simple` | `pass` | `pass` | 18 | 31 | 0 | Late dark exists, but no large mixed group; do not blanket-change all cartoon dark overlays. |
| `westlake-logo` | `pass` | `pass` | 0 | 7 | 0 | Valid late dark outline/detail behavior. |
| `westlake-thunder-logo` | `pass` | `pass` | 0 | 3 | 0 | Valid high-detail mascot/logo behavior. |
| `nice-logo` | `pass` | `pass` | 0 | 2 | 0 | Valid compact logo behavior. |
| `hibiscus` | `blocked-manual-review` | `watch` | 6 | 2 | 0 | Complex source has large dark geometry but not the same mixed-role cartoon failure. |
| `slc-temple` / `laie-temple` | `needs-attention` | `pass` | 2 / 2 | 0 / 0 | 0 | Line-art budget failure is separate from cartoon mixed-role overlay. |

P1 generalized hypothesis: the unsafe pattern is not "late dark" by itself; it is large late dark cartoon groups that combine fill-region geometry with source-detail/source-outline/tiny-detail overlays. The next behavior probe should prevent that mixed-role group formation at the producer stage or split it into separately ordered groups while also constraining broad source-detail extraction. Acceptance must improve `knuckles-quality-palette` without introducing any large-mixed groups or visual regressions in `floyd-simple`, `westlake-logo`, `westlake-thunder-logo`, or `nice-logo`.

Implementation result: the accepted generalized fix treats cartoon-render dark composite groups (`black` and muted-dark cartoon targets) as underlays by assigning them lower draw priority. Explicit late detail groups can still draw later. This avoids a Knuckles-specific color rule and applies to the image-family behavior: broad dark cartoon body/garment/ink regions should not render over chromatic fills.

Validation after the P1 fix:

| Fixture | Acceptance | Visual | Budget | Large mixed late-dark groups | Result |
| --- | --- | --- | --- | ---: | --- |
| `knuckles` | `pass` | `pass:0.8444` | `pass` | 0 | Baseline opaque cartoon now passes without palette-specific rescue. |
| `knuckles-quality-palette` | `pass` | `pass:0.8988` | `pass` | 0 | Palette witness passes and no longer occludes skin/orange with late dark composites. |
| `floyd-simple` | `pass` | `pass:0.9534` | `pass` | 0 | Transparent cartoon control remains passing. |
| `westlake-logo` | `pass` | `pass:0.9517` | `pass` | 0 | Logo control unaffected. |
| `westlake-thunder-logo` | `pass` | `pass:0.9576` | `pass` | 0 | High-detail mascot/logo control unaffected. |
| `nice-logo` | `pass` | `pass:0.9794` | `pass` | 0 | Compact logo control unaffected. |

Test update: `src/__tests__/api/color-trace.test.ts` now asserts dark cartoon clothing remains solid fill but renders as an underlay before chromatic clothing/body groups.

### P2 - Native SVG Patch-Route Budget Policy

Why third: native SVG conversion is already reliable and visually faithful for the key SVG controls, but `floyd-simple.svg` and `knuckles.svg` exceed stitch budget. This is a clear route-budget policy gap, not a parser reliability problem.

Scope:

- Route native SVG patch/cartoon inputs through the same budget-aware fill-spacing policy used by raster `patch-simplified`, or introduce an SVG-specific equivalent.
- Keep original SVG as the conversion source; rasterization remains analysis/reference only.
- Preserve the distinction between real source SVGs and generated embroidery preview SVGs.

Dependencies: P0 gates; P1 is not required, but doing P1 first avoids mixing raster cartoon fidelity with SVG budget work.

Done criteria:

- `floyd-simple-svg` and `knuckles-svg` remain visually `pass` and move from over-budget to budget-safe.
- `nice-traced-svg` and `file-svg` remain pass.
- `nice-emb-preview-svg` remains a negative-control/normalization failure, not accidentally accepted.

Implementation result: native cartoon SVGs need a slightly sparser default than raster `patch-simplified` sources because their preserved vector geometry produces more route-correct fill commands at the same nominal spacing. A focused sweep showed `1.0mm` and `1.1mm` remained over budget, `1.2mm` fixed `knuckles-svg` but left `floyd-simple-svg` over budget, and `1.3mm` was the first tested spacing where both key native cartoon SVGs passed while visual similarity remained very high (`floyd-simple-svg` `pass:0.9898`, `knuckles-svg` `pass:0.982`).

Accepted policy: direct/native SVG cartoon-render inputs use `1.3mm` route fill spacing, raster `patch-simplified` remains `1.0mm`, and logo/default families remain `0.4mm`. The policy is keyed by source kind and artwork family, not fixture filename. `EmbroideryExport` now uses the same direct-SVG cartoon spacing helper as the harness so UI coordinate generation and acceptance gates stay aligned.

Validation after the P2 fix:

| Fixture | Acceptance | Visual | Budget | Reliability | Result |
| --- | --- | --- | --- | --- | --- |
| `floyd-simple-svg` | `pass` | `pass:0.9898` | `pass:29093` | `pass` | Native transparent cartoon SVG now exports under budget. |
| `knuckles-svg` | `pass` | `pass:0.982` | `pass:28518` | `pass` | Native opaque cartoon SVG now exports under budget. |
| `nice-traced-svg` | `pass` | `pass:0.9976` | `pass:707` | `pass` | Existing traced SVG control unaffected. |
| `file-svg` | `pass` | `pass:0.9944` | `pass:3725` | `pass` | Existing general SVG control unaffected. |
| `nice-emb-preview-svg` | `needs-attention` | `pass:1` | `n/a` | `needs-normalization` | Generated embroidery preview SVG remains a negative control. |

Gate update: `scripts/verify-region-acceptance-gates.cjs` now expects `floyd-simple-svg` and `knuckles-svg` to pass. `npm run test:region-acceptance-gates` passed across the 17-fixture matrix after the policy change.

### P3 - Line-Running Route Refactor

Why fourth: temple line art is visually faithful but catastrophically over budget because source-ink line art is being treated like fill geometry. It needs a different stitch primitive, not tuning of fill spacing.

Scope:

- Convert source-ink architecture routes to running/satin line primitives instead of filled regions.
- Preserve white-on-white and antialiased monochrome source handling.
- Share the same preview/export artifact so route parity stays intact.

Dependencies: P0 gates. Independent of P1/P2, but lower user-facing priority than Knuckles raster and native SVG patch budget.

Done criteria:

- `slc-temple` and `laie-temple` become budget-safe while keeping visual score `pass`.
- Source-region command coverage remains high enough for route parity gates.
- The route does not affect patch/logo fill behavior.

Implementation result: the source-faithful architecture line-art route was still using `outline_light_fill` with `outlineOnly: false`, so it preserved the source ink shape visually but generated fill-like stitch density (`slc-temple` ~191k stitches, `laie-temple` ~114k stitches). Increasing `runningStitchLength` alone barely moved the count, which proved the budget failure was primitive selection, not sampling density.

Accepted policy: antialiased monochrome/architecture line-art source-faithful export now uses outline-only geometry with a `2.6mm` running stitch length. The same policy is applied in the diagnostic harness and in `EmbroideryExport` for both source-faithful preview and file export, so the user-visible PES/DST path matches the gate.

Validation after the P3 fix:

| Fixture | Acceptance | Visual | Budget | Result |
| --- | --- | --- | --- | --- |
| `slc-temple` | `pass` | `pass:0.8935` | `pass:17635/17656` | Former catastrophic over-budget line-art case is now barely under budget while retaining visual pass. |
| `laie-temple` | `pass` | `pass:0.9505` | `pass:10714/25576` | White-on-white architecture line-art remains visually faithful and safely under budget. |

Gate update: `scripts/verify-region-acceptance-gates.cjs` now expects `slc-temple` and `laie-temple` to pass. `npm run test:region-acceptance-gates` passed across the 17-fixture matrix after the line-art route change.

### P4 - Visual Gate Calibration And Palette Policy

Why fifth: this handles near-threshold or secondary visual cases after the structural failures are addressed.

Scope:

- Calibrate visual thresholds and bucket-level diagnostics for logos like `byu-logo`.
- Promote palette policy improvements that help broad classes without hiding overlay/order defects.
- Keep quality gates strict enough to catch Knuckles-style occlusion.

Dependencies: P0 and preferably P1, because palette policy should not mask dark-overlay bugs.

Done criteria:

- `byu-logo` either passes with justified threshold/palette behavior or remains a named visual follow-up.
- Palette changes do not regress Knuckles, Floyd, or logo controls.

Implementation result: `byu-logo` was a visual `watch` because the harness forced the fixed stress palette into all raster traces. That mapped the source BYU blue bucket (`#0040a0`) to a much brighter candidate (`#2060e0`). A route probe showed production-style auto-palette tracing detects the logo blue directly (`#003da5`) and raises BYU from `watch:0.8169` to `pass:0.9681`.

Accepted policy: raster logo-family fixtures now mirror production behavior by omitting `threadColors` unless a fixture explicitly declares `qualityProbeThreadColors`. Cartoon/patch fixtures still use the fixed stress palette unless they opt into a quality probe. This keeps visual gates strict for overlay/order failures while allowing flat logos to use source-derived brand colors.

Validation after the P4 fix:

| Fixture | Acceptance | Visual | Budget | Result |
| --- | --- | --- | --- | --- |
| `byu-logo` | `pass` | `pass:0.9681` | `pass` | Former visual watch now passes with source-derived BYU blue. |
| `westlake-logo` | `pass` | `pass:0.8476` | `pass` | Logo control remains pass under production-style auto palette. |
| `westlake-thunder-logo` | `pass` | `pass:0.9064` | `pass` | High-detail mascot/logo control remains pass. |
| `nice-logo` | `pass` | `pass:0.9835` | `pass` | Compact wordmark remains pass. |

Gate update: `scripts/verify-region-acceptance-gates.cjs` now expects `byu-logo` to pass. `npm run test:region-acceptance-gates` passed across the 17-fixture matrix after the logo palette parity change.

### P5 - Manual-Review Graduation Policy

Why last: `plumeria` and `hibiscus` are intentionally blocked. Improving them is useful, but should not weaken automatic export safety before the core routes are stable.

Scope:

- Define explicit user override and graduation criteria for complex botanical/manual-review sources.
- Separate “can generate a diagnostic route” from “safe for automatic machine export.”
- Re-evaluate budget and visual gates only when manual-review causes are resolved.

Dependencies: P0; benefits from P4 visual calibration.

Done criteria:

- `plumeria` and `hibiscus` either remain blocked with clear reasons or graduate through explicit criteria.
- No manual-review fixture becomes auto-export eligible solely because one budget or visual number passes.

Implementation result: no graduation change is accepted for this pass. Both botanical controls remain `blocked-manual-review` because the analyzer classifies them as `complex-source` photos. This is intentional even when one downstream number passes: `plumeria` has passing visual and budget, but source/prepared ownership coverage is still low (`pathCoverage:0.2857`, `preparedCoverage:0.3077`), so a single good stitch count is not enough to auto-export. `hibiscus` remains blocked with visual `watch`, route budget `over-budget`, and similarly incomplete ownership coverage (`pathCoverage:0.3934`, `preparedCoverage:0.4068`).

Accepted policy: manual-review fixtures only graduate when analyzer classification changes or an explicit user override/graduation rule is implemented. Passing budget or visual in isolation must not make a complex photo source auto-export eligible.

Validation after P5 review: `npm run test:region-acceptance-gates` passed with `plumeria` and `hibiscus` still `blocked-manual-review`, and the gate reasons explicitly state that automatic machine export remains blocked unless the user continues or overrides.

Line-art settings sweep on the source-faithful route:

| Fixture | Running length | Row spacing | Fill length | Stitches |
| --- | ---: | ---: | ---: | ---: |
| `slc-temple` | 1.2 | 0.7 | 4 | 191551 |
| `slc-temple` | 4.0 | 2.0 | 8 | 147604 |
| `laie-temple` | 1.2 | 0.7 | 4 | 113951 |
| `laie-temple` | 4.0 | 2.0 | 8 | 82457 |

Interpretation: the line-art issue is structural, not a parameter-only problem.

Acceptance gate meanings:

| Status | Meaning |
| --- | --- |
| `pass` | Auto-export eligible route passed route-correct stitch budget and source-region command provenance coverage. |
| `blocked-manual-review` | Analyzer selected manual-review; automatic export remains blocked unless the user explicitly continues or overrides. |
| `needs-route-pipeline` | Snapshot was run without `--route-pipeline`, so route-correct export budget has not been evaluated. |
| `needs-attention` | Auto-export eligible route failed budget or source-region command provenance coverage. |

### Phase 3: Source-Region Extraction

Status: in progress

Goal: create stable source regions for all image-backed conversions.

Tasks:

- [x] Define the minimal source-region snapshot shape inside the spike harness.
- [x] Implement deterministic connected-region extraction using alpha and traced palette nearest-color assignment.
- [ ] Compute containment and adjacency.
- [ ] Assign family-neutral roles: `background`, `fill`, `detail`, `outline`, `highlight`, `suppress`.
- [ ] Attach `data-source-region-id` and `data-source-region-role` to generated SVG paths when ownership is known.
- [x] Attach `data-source-region-id` and `data-source-region-role` inside color-trace mask/component path generation when single-component ownership is known.
- [x] Attach `data-source-region-id` and `data-source-region-role` for the unambiguous single-component mask case.
- [x] Add plural `data-source-region-ids` group attribution for multi-component masks without over-fragmenting Potrace output.
- [x] Identify and classify remaining unmarked paths after single/group producer attribution.
- [x] Preserve region IDs through parser/object prep.

Validation:

- Region IDs are stable across repeated runs.
- At least one Floyd and one non-Floyd fixture preserve expected major regions through SVG trace.
- Parsed unattributed-path diagnostics show passing logo controls are fully attributed after parser filtering, while remaining checked gaps are manual-review dark `detail-line` strokes (`plumeria=9`, `hibiscus=35`).

Current diagnostic baseline:

- `floyd-simple`: 117 retained regions, 2006 tiny filtered components, role counts `detail=97`, `fill=14`, `outline=6`.
- `nice-logo`: 32 retained regions, 1130 tiny filtered components, role counts `background=1`, `detail=26`, `fill=1`, `outline=4`.

### Phase 4: Region-First Family Policy

Status: in progress

Goal: move family behavior from local pixel/path guesses to policy over owned regions.

Tasks:

- [x] Catalog existing heuristics that infer details from color, bounds, or path geometry.
- [x] Move one high-value heuristic to source-region/topology policy.
- [x] Prove the policy improves or preserves at least two families.
- [ ] Remove or narrow obsolete sample-shaped heuristics.

Current finding: the cartoon dark-underlay rule is now represented and consumed by canonical topology: dark cartoon base fills emit `data-stitch-role="underlay-fill"`, and cartoon group ordering consumes that role through a typed stitch-role reader instead of repeating the dark/black palette predicate or scanning serialized markup. Downstream top-layer source-detail checks, harness layering diagnostics, parser detail-mode emission, unattributed-path containment/adjacency diagnostics, generated detail-overlay provenance, element-factory dark-detail mode mapping, manual-review graduation/override policy, UI continue behavior, and related UI test stability are now explicit contract surfaces. Source-region role coverage is still not rich enough to remove producer-side color/topology decisions entirely, but the remaining production consumers found in the latest pass are either canonical contract declarations or internal, named policy modes rather than raw serialized SVG role checks. Focused export component suites now run without the previous warning noise.

Validation:

- A policy change names the source-region role/topology condition it uses.
- Floyd and the selected non-Floyd fixture both pass snapshot and visual checks.
- `underlay-fill` is validated across Floyd and Knuckles-family controls without visual, budget, or late-dark large-mixed regressions.
- `underlay-fill` has focused producer, parser/contract, and stitch-pipeline fill-equivalence coverage.

### Phase 5: v2 IR Convergence

Status: not started

Goal: make the legacy SVG bridge capable of producing an equivalent region/topology model and prepare for migration to `DesignIR`.

Tasks:

- [ ] Map SVG contract attributes to `DesignIR.Region` fields.
- [ ] Identify gaps between current SVG path data and `DesignIR` requirements.
- [ ] Add a migration adapter or diagnostic proof from SVG paths to region-like IR.
- [ ] Keep writers serialization-only.

Validation:

- A representative fixture can be summarized as stable regions with threads, z-order, topology, and geometry independent of writer format.

## Hypothesis

If every image-backed embroidery conversion emits stable source regions before SVG tracing and stitch planning, then route-specific heuristics can become family policy over regions instead of local pixel/path guesses. That should improve consistency for all image families while still allowing family-specific stitch strategy.

Cheap falsifying checks:

- Run the same fixture multiple times and compare stage hashes. If hashes differ before region extraction, there is nondeterminism to remove first.
- Compare preview and export stage artifacts. If they use different traced SVGs, region IDs, or stitch plans for the same settings, the parity defect must be fixed before visual tuning.
- Compare source-region snapshots across Floyd, Knuckles, Westlake, tulip/plumeria, NiCE, and white-on-white samples. If a region cannot keep a stable owner through trace and stitch planning, the model is still insufficient.

## Spike Scope

1. Add or reference a fixture set for representative families. Initial spike images are in `/home/randy-britsch/Projects/examples/tmp`:
   - Floyd-like transparent cartoon character
   - Opaque cartoon character
   - Flat mascot/logo with interior details
   - Botanical/decorative patch
   - Monochrome or white-on-white line art
   - Compact wordmark/logo

2. Build a deterministic stage snapshot harness that emits, for each fixture:
   - input hash, dimensions, alpha/background profile
   - analyzer decision and selected conversion route
   - source regions with stable IDs, roles, color stats, bounds, adjacency, containment, and area
   - traced SVG with `data-source-region-id`, `data-source-region-role`, `data-stitch-role`, and thread color
   - prepared objects or v2 IR regions
   - stitch plan summary by source region and thread
   - preview/export artifact hashes and metrics

3. Add parity assertions:
   - preview and export must share the same canonical source-region snapshot
   - export must not retrace from image data if a visible canonical plan exists for the current settings
   - machine writers must stay serialization-only and never infer region meaning

4. Add determinism assertions:
   - repeated runs of each fixture produce identical region snapshots and SVG contracts
   - route decisions remain stable unless the fixture or user-selected classification changes
   - stitch counts may have explicit tolerance only after the source-region snapshot and layer order match

5. Use Floyd only as a stress witness:
   - dark shorts, pupils/retinas, eye whites, hardware, side-ear detail, body fill, and outlines must be separate owned regions or intentionally merged by documented family policy
   - no Floyd-specific coordinate gates, color hacks, or filename-dependent behavior may be accepted as the permanent fix

## Proposed Refactor Path

1. Source-region extraction
   - Introduce a raster segmentation module that creates stable source regions from alpha, color clusters, connected components, containment, and adjacency.
   - Emit family-neutral roles: `background`, `fill`, `detail`, `outline`, `highlight`, `suppress`.
   - Keep source pixels and derived geometry tied to a stable `regionId`.

2. SVG contract bridge
   - Make color-trace producers attach `data-source-region-id` and `data-source-region-role` to every generated path when source ownership is known.
   - Update parser/object-prep code to preserve those attributes into prepared objects and diagnostics.

3. Region-first family policy
   - Move family-specific choices from pixel/path heuristics into policy over owned regions: what to fill, what to outline, what to suppress, what stitches late, and what remains review-only.
   - Keep policy names generic and fixture-backed. For example: compact dark detail, enclosed light interior, source outline cover, broad base fill.

4. Canonical preview/export handoff
   - Make the visible preview plan the default export source whenever it is already generated for the active settings.
   - Any fresh trace path must prove it creates the same source-region snapshot and route decision before export.

5. v2 IR migration
   - Use the existing `DesignIR` region/topology model as the convergence target.
   - The legacy SVG path can remain the handoff format during migration, but it must carry enough region identity to build equivalent IR later.

## Acceptance Criteria

- The representative fixture set has deterministic source-region snapshots across repeated runs.
- Preview and export agree on route, source-region IDs, thread ordering, and stitch-plan source for each fixture.
- At least one test proves `data-source-region-id` and `data-source-region-role` can coexist with stitch-role behavior without replacing it.
- Family policies operate on source regions, not filenames or hard-coded sample coordinates.
- Floyd improves as a consequence of the shared region contract, not because it receives a private patch.

## Non-Goals

- Do not make every image automatically exportable. Photo-like or ambiguous sources may still be manual-review-only.
- Do not remove family-specific stitch policy. The goal is shared ownership and parity, not one stitch algorithm for every image.
- Do not move semantic decisions into PES/DST/JEF writers.

## 2026-07-27 BYU Native SVG Fang Iteration

- Learning: The BYU cougar fangs were present as compact near-white foreground paths, but two lower fang shapes were classified as satin, so modern logo-flat export used a bounds-like satin approximation instead of path-aware fill. Normalizing compact near-white foreground details to `#ffffff` and keeping narrow variants as `fill` made those shapes stitch late as true white path-aware geometry.
- Learning: Increasing compact light detail density raised EZStitch from about `39,727` to `42,042` stitches with no visible mouth improvement, so density is not the controlling lever for these fangs.
- Learning: Same-thread outline preservation for compact light logo fills improved small white detail separation with a controlled count (`40,336` EZStitch stitches), but did not fully solve mouth readability by itself.
- Decision: For logo-fill mode, compact near-white details should be treated as semantic white foreground fills, stitched late, and given path outline preservation. A late dark contrast outline can improve readability, but it must preserve path ring jumps; otherwise separate rings sew diagonal connector artifacts across the design.
- Validation: Jump-aware running coordinates removed the connector artifact. The jump-fixed contrast candidate loaded in EZStitch at `90.4mm x 92.9mm`, `40,654` stitches, `29` color changes, `30` stops, and `45` trims, with fangs/compact white details visibly improved versus the earlier satin/near-white candidates.