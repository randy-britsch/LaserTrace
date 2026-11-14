# Experimental rail satin for the simplified Lindon Temple

Status: **research only**. The software evidence below supports further planning work. It does not establish physical sewability; a supervised sew-out and an experienced embroidery review are still needed when available.

## Approach

`DigitizeOptions.experimentalRailReplacements` opts into fixture-specific paired-edge satin. Normal export does not use these replacements. Each replacement removes its identified SVG path before the authored satin is planned. A short adjacent trace path can be absorbed only when its color matches and every sampled source point stays within 0.5 mm of an authored rail edge or centerline. The planner never silently accepts a rejected replacement or overlays it on the original running path.

Sections stop at architectural corners and junctions. Exact adjacent rail endpoints can share one center-walk underlay and one returning satin pass. Other sections use the existing routing and trim planner. Protected opening polygons are checked against each crossbar in source coordinates and on the 0.1 mm machine grid. The full plan is checked again after hoop fitting and inset, then both unlocked and tie-locked PES files are decoded and checked. Failure identifies the section or the first crossing block and stitches. These tests check geometric needle paths, not thread width, pull, fabric movement, or machine behavior.

## Fixed 130 mm Lindon candidate

The trace fixture is `test-fixtures/embroidery/lindon-simple-130x180-analysis.svg` (SHA-256 `625c16b3ff0f607530546159edc4d4787f3c4fc2c535f0871e10da9adc90c1a3`), derived from the supplied simplified PNG. The 130 mm canvas is fitted to a 130 × 180 mm hoop. The 17 authored primary paths and 27 absorbed short paths live in `src/__tests__/lib/stitch-pipeline/lindon-rail-slice.test.ts`; they are not general temple-recognition rules. The candidate has 96 authored sections around the front door arch, both steeples and tower bodies, rear and front windows, façade ledges, and front buttresses.

All 44 replaced or absorbed source paths have zero samples beyond 0.5 mm from the authored rails. All 44 also have zero samples beyond 0.5 mm from a decoded sewn segment in the 130 mm PES. This is a centerline coverage audit; it does not prove enough thread clearance or a clean visual edge. Shared window counters remain explicit. The front steeple opening is only 0.26 mm wide at its protected top, the rear steeple is 0.42 mm, and the front tower window is 0.52 mm. Narrow windows are 0.78–1.56 mm at their protected tops. At this size, a wider conventional satin can erase these gaps even though the trial's approximately 0.52 mm columns pass geometric checks.

The lower front-buttress panel mask starts 0.13 mm inward from the traced left edge. With the full traced edge, a nearby stitch rounded onto the same 0.1 mm grid coordinate as the opening boundary and failed the opening check. The mask adjustment is explicit in the fixture and reduces the guaranteed protected width from 2.34 to 2.21 mm. It is an unresolved clearance tradeoff, not a claim that the traced opening is preserved at full width.

A candidate paired-column replacement for rear façade support path 35 was rejected: an adjacent stitched segment crosses its protected panel after fitting and grid rounding. A real-design test records that rejection. The current PES still plans that source path as running stitch and lists it in the exception report. Three tiny paths (51, 57, 74) also use running fallbacks, and 16 traced fragments are unrepresented. All exceptions remain visible in `tmp/lindon-rail-expanded-analysis-report.json` under `pathOutcomes`; this is not a complete satin rendition of every outline.

| Path outcome at 130 mm | Count | Path indices |
| --- | ---: | --- |
| Authored primary path | 17 | 85, 9, 17, 22, 0, 6, 66, 65, 63, 60, 59, 61, 76, 77, 84, 95, 102 |
| Short source path absorbed by authored rails | 27 | 86, 91, 97, 108, 15, 19, 20, 21, 25, 39, 40, 8, 11, 13, 14, 16, 82, 81, 80, 79, 70, 71, 72, 78, 94, 103, 112 |
| Other traced satin column | 49 | Listed in the JSON report |
| Running due to clearance | 1 | 35 |
| Running fallback | 3 | 51, 57, 74 |
| Unrepresented fragment | 16 | 2, 5, 28, 29, 46, 47, 49, 50, 67, 83, 87, 96, 100, 104, 105, 106 |

## Decoded PES diagnostics

All rows use the same 130 × 180 mm settings. The baseline is the traced-satin fallback trial. The two-path slice contains the front arch and rear steeple. The expanded rows use all 17 primary replacements and 27 absorbed paths. Locks are tie-on/tie-off stitches inserted around trimmed runs.

| Decoded metric | Baseline | Two-path slice | Expanded | Expanded with locks |
| --- | ---: | ---: | ---: | ---: |
| Stitches | 4,959 | 5,031 | 5,707 | 6,239 |
| Jumps | 74 | 84 | 143 | 143 |
| Trims | 60 | 59 | 76 | 76 |
| Sewing runs | 73 | 83 | 142 | 142 |
| One-stitch runs | 4 | 5 | 0 | 0 |
| Stitches under 0.5 mm | 125 | 136 | 307 | 307 |
| Repeated exact segments | 31 | 16 | 4 | 152 |
| Peak penetrations in 1 mm² | 7 | 8 | 10 | 17 |

More of the architecture receives intentional satin, but the 3 mm trim policy raises jumps, trims, short stitches, and lock density. The 4 mm policy is the current **routing research candidate** because it reduces trims and locks while keeping the same authored geometry. Its longer untrimmed travel still needs examination in a supervised sew-out.

| Trim threshold | Trims | Longest untrimmed jump | Locked stitches | Locked repeated segments | Locked peak penetrations per 1 mm² |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3 mm | 76 | 2.97 mm | 6,239 | 152 | 17 |
| 4 mm | 57 | 3.92 mm | 6,106 | 115 | 13 |
| 6 mm | 30 | 5.95 mm | 5,917 | 63 | 13 |

Pyembroidery independently decoded the expanded PES as 5,707 stitches, 143 jumps, 76 trims, one end command, and one thread. It decoded the locked PES as 6,239 stitches with the same jumps and trims. The 4 mm locked PES decoded as 6,106 stitches, 143 jumps, and 57 trims. Its independent opening audit found zero geometric sewn crossings of the listed protected polygons. Internal decoding reported the same command counts. The schematic decoded needle-path views are in `tmp/lindon-rail-4mm-locked-review-*.png`.

An additional opt-in routing experiment lets each authored rail column enter at either end. It regenerates the center-walk underlay first and the returning satin pass second for both directions; it never reverses a completed stitch sequence. On the same 4 mm trial, decoded jump travel fell from 823.92 to 696.49 mm and trims from 57 to 56. **Jump count stayed at 143**, because the columns still form separate sewing runs. The locked peak increased from 13 to 15 penetrations per 1 mm², so this is a routing comparison rather than a selected quality improvement. Pyembroidery independently decoded both reversible PES files, matched their command counts, and found zero geometric crossing of the listed openings. The data and PES files are `tmp/lindon-rail-reversible-analysis-report.json` and `tmp/lindon-rail-reversible-*.pes`.

## First connected-column routing slice

`tmp/lindon-rail-jump-ledger.json` records all 143 decoded jump commands, including two initial positioning commands and 141 after sewing begins. It maps nearby authored section endpoints and lists 75 endpoint pairs within 0.5 mm. These are geometric candidates, not automatically safe sewn connections. Long jumps between disconnected parts of the temple remain travel moves.

The first explicit graph edge joins the front-tower left base to its inner upright at their shared center. Extending that chain through the window cap gives one center-walk underlay followed by one returning satin pass across three authored sections. An initial phase at the cap produced an immediate 0.36 mm reverse traversal at the corner. Swapping the cap's left and right rail labels removed it without moving either rail or changing the opening. The independent post-fit and decoded PES checks retain the front-tower counter; all six front-tower source paths retain zero samples beyond 0.5 mm from decoded sewn segments. This is opt-in fixture geometry; normal export still uses separate sections.

| 4 mm decoded metric | Separate sections | Three-section chain |
| --- | ---: | ---: |
| Jumps | 143 | 141 |
| Total jump travel | 823.92 mm | 808.61 mm |
| Trims | 57 | 57 |
| Sewing runs | 142 | 140 |
| Stitches under 0.5 mm | 307 | 303 |
| Locked stitches | 6,106 | 6,102 |
| Locked repeated exact segments | 115 | 115 |
| Locked peak penetrations in 1 mm² | 13 | 13 |

Pyembroidery independently decoded both three-section PES files and found zero geometric crossings of the protected polygons. A four-section extension through the opposite inner upright reduced jumps to 140 and trims to 55, but raised the locked density peak to 14, so it was rejected by the current density gate. Its analysis artifacts are retained under `tmp/lindon-rail-front-tower-four-section-*`; the selected pilot is `tmp/lindon-rail-front-tower-graph-*`. A rear-tower shoulder-to-return join reduced jumps to 142 but increased trims to 58 and locked repeated segments to 117; it was also rejected (`tmp/lindon-rail-rear-tower-graph-report.json`).

## Bounded experimental autorouter

`autorouteExperimentalRailTrial` in `experimental-rail-autoroute.ts` searches matching section endpoints within each authored replacement. With the explicit `allowCrossPathJunctions` option, it can also join complete same-color replacements at shared endpoints. It tries both travel directions and both left/right rail phases at a junction. Each proposal goes through full digitization, hoop fitting, PES quantization and decoding, all protected-opening checks, source-to-decoded-stitch coverage for every replaced path, and strict trim-lock generation. The router accepts a proposal only if jump count decreases and trims, total jump travel, longest untrimmed jump, short stitches, locked stitches, repeated exact segments, and locked hotspot do not increase. Every failed or outscored proposal has a reason in the report. The search has explicit evaluation and accepted-junction budgets; it never silently routes across different colors or protected regions.

On Lindon path 6, a bounded eight-evaluation search automatically found the same two front-tower joins and selected the cap's non-retracing rail phase. The decoded result is 141 jumps, 57 trims, 808.61 mm total jump travel, 303 short stitches, 6,102 locked stitches, 115 locked repeated segments, and a peak of 13 penetrations per 1 mm². All 44 authored or absorbed paths still have zero decoded source misses beyond 0.5 mm. Pyembroidery independently decoded the unlocked and locked files as 5,703 and 6,102 stitches, respectively, with 141 jumps, 57 trims, and zero geometric opening crossings. See `tmp/lindon-rail-autorouted-report.json` and `tmp/lindon-rail-autorouted-*.pes`. A separate four-evaluation rear-tower search rejected every direction and phase of its exact shoulder junction because trims increased (`tmp/lindon-rail-rear-tower-autoroute-report.json`). The high-level router also passes a synthetic source-covered corner without any protected-opening polygon. It remains research-only and opt-in; normal export is unchanged.

## Isolated test samples

`buildExperimentalRailSample` remaps only the selected authored source paths into a small research SVG while keeping the original 130 mm source canvas. The sample trial sets `fitToHoop: false`; it does not enlarge the front tower or arch to fill the hoop. The locked PES files are `tmp/lindon-front-tower-sample-locked.pes` and `tmp/lindon-front-arch-sample-locked.pes`. Their decoded stitch-path previews are `tmp/lindon-front-tower-sample-review-detail.png` and `tmp/lindon-front-arch-sample-review-detail.png`. The `*-travel.svg` views also show initial positioning and jumps. These are separate samples, not a full-design export option.

| Native-scale sample | Locked stitches | Jumps | Trims | Source samples >0.5 mm from decoded stitches | Protected opening crossings |
| --- | ---: | ---: | ---: | ---: | ---: |
| Front tower, including the two autorouted joins | 304 | 11 | 6 | 0 across 6 source paths | 0 |
| Front arch | 138 | 5 | 1 | 0 across 5 source paths | 0 |

Pyembroidery independently decoded both locked PES files and matched those command counts. The tests assert that all decoded coordinates remain within the 130 × 180 mm hoop and that fitted scale and offsets are exactly 1, 0, 0. The reports include source indices, full diagnostics, opening polygons, and PES hashes. A machine or embroidery-software preview should still verify placement before any supervised scrap-fabric sew-out. Neither a decoded preview nor a sew-out of these two sections approves the rest of the temple.

## Remaining detail ledger and shared rear boundary

The original 4 mm trial has 20 non-satin outcomes: path 35 is running due to clearance, paths 51, 57, and 74 are running fallbacks, and 16 fragments are unrepresented. `tmp/lindon-rail-exception-coverage-report.json` audits each against the actual decoded PES. Fourteen of the 16 unrepresented fragments have all sampled source points within 0.5 mm of **some** sewn segment, but that proximity does not establish an intentional satin outline. Paths 5 and 47 have 9 and 19 samples beyond 0.5 mm, respectively. The source-to-authored-rail check in `tmp/lindon-rail-omitted-rail-candidates.json` found no existing authored rail that covers either fragment.

Path 35 cannot be replaced safely on its own: a stitch on adjacent path 42 runs from about source pixel (145.0, 319.8) to (134.2, 322.0), into the shared protected panel. Replacing **both** paths with authored rails passes the post-fit and decoded opening checks and gives zero source misses for both. Its strict locked PES has 148 jumps, 54 trims, 108 repeated exact segments, and a peak of 11 penetrations per mm², compared with 143, 57, 115, and 13 for the original 4 mm trial. A bounded route of path 35 reduces that candidate to 147 jumps without worsening those measures. This is a measured tradeoff, not an automatic replacement for the lower-jump pilot.

New opt-in columns for paths 5 and 47 close their measured source gaps with zero decoded misses and strict locks. A combined alternative containing those two columns and the shared paths 35/42 has 17 remaining exceptions, 151 jumps, 57 trims, 114 repeated exact segments, and a peak of 13. Pyembroidery decoded it and found zero protected-opening crossings. The added eight jumps prevent promoting it over the 143-jump routing candidate without further routing and visual review. The 14 near-sewn fragments and the three tiny running fallbacks remain explicit in `tmp/lindon-rail-more-complete-report.json`.

Separate narrow-column trials for the three running fallbacks (51, 57, 74) also pass source coverage, strict locks, and protected-opening checks, but raise the original trial's trims from 57 to 58 and repeated exact segments from 115 to 117. Adding every new column at once leaves **14 unrepresented fragments and no running fallbacks**. That most complete opt-in PES has 6,192 locked stitches, 151 jumps, 59 trims, 118 repeated exact segments, and a peak of 13 penetrations per mm². Pyembroidery matched those counts and found zero protected-opening crossings. See `tmp/lindon-rail-all-authored-report.json` and `tmp/lindon-rail-all-authored-locked-analysis.pes`. The extra trims, repeated segments, and short stitches keep it an analysis alternative rather than the selected routing pilot.

### Reduced jumps in the most complete trial

The opt-in autorouter can now join two **complete, same-color source replacements** at an exact shared rail center. It merges their source indices and protected openings, then evaluates every proposed orientation through the full fitted and decoded PES gate. On the 151-jump most complete trial, the rear façade support roof and rear tower left outer share one exact endpoint. The selected reverse orientation reduces jumps to 149, trims to 55, repeated segments to 109, short stitches to 325, and total jump travel from 858.03 to 764.75 mm. All authored and absorbed source paths retain zero decoded misses beyond 0.5 mm; protected openings remain clear. The opposite orientation passes the gate but scores worse. `tmp/lindon-rail-cross-path-autorouted-report.json` records all four evaluated directions and phases.

Five of those 149 jump commands move **zero distance on the 0.1 mm PES grid** and follow a stitch directly. The opt-in `experimentalElideZeroDistanceJumps` trial removes exactly those commands before encoding. Pyembroidery independently decoded the resulting locked PES as **6,167 stitches, 144 jumps, 55 trims**, one end command, and zero protected-opening crossings. Its decoded records are otherwise identical, in the same order, to the 149-jump decoded sequence after the five redundant jumps are filtered out. Locked repeated segments remain 109, the density peak remains 13 per mm², and total jump travel is unchanged. The resulting analysis PES is `tmp/lindon-rail-cross-path-zero-jump-locked.pes`; the paired report is `tmp/lindon-rail-cross-path-zero-jump-report.json`. It still has 14 explicitly omitted fragments and is not enabled in normal export.

A fully continuous support chain was rejected because it crossed the rear panel after fitting. The formerly useful front-tower joins also increase trims and repeated segments after the cross-path route changes the global sewing order, so the sequential router rejected them. This explains why the 144-jump candidate is preferred over the superficially lower 145-jump manual composite, which raised trims and repeats. Compared with the earlier 143-jump pilot, the more complete candidate still has one additional jump and more short stitches; its extra detail coverage is the tradeoff.

## Size tradeoff and next software work

Scaling the same trace and authored rails to a 180 mm canvas on a 180 × 220 mm hoop is only a geometry projection. The fixed 0.5 mm source-coverage gate rejects paths 85, 0, and 65 after scaling, so no 180 mm PES is generated. A larger design would need its own source trace, newly authored rails, and a complete decoded audit. Proportional scaling would increase the front-spire top opening only from 0.26 to 0.36 mm. The opening would reach 0.5 mm at about a 250 mm canvas, a comparison mark rather than a sewability threshold. The current size and artwork have not been silently changed.

Further software work can determine whether the 14 nearby fragments are visually redundant and compare the fuller 144-jump candidate against supervised fabric samples. The tiny-column geometry still needs physical assessment. The fixture-specific rules remain opt-in. An eventual supervised sew-out is needed before broader use or any sewability claim.

## Reproduce

```bash
LINDON_RAIL_REPORT=1 npx jest --runInBand src/__tests__/lib/stitch-pipeline/lindon-rail-slice.test.ts src/__tests__/lib/stitch-pipeline/experimental-rail-satin.test.ts
npx jest --runInBand src/__tests__/lib/stitch-pipeline/experimental-rail-autoroute.test.ts
npx jest --runInBand src/__tests__/lib/stitch-pipeline/lindon-rail-slice.test.ts -t 'autoroutes the same-color rear tower and support junction after decoding'
npx jest --runInBand src/__tests__/lib/stitch-pipeline/experimental-rail-sample.test.ts
LINDON_RAIL_REPORT=1 npx jest --runInBand src/__tests__/lib/stitch-pipeline/lindon-rail-slice.test.ts -t 'exports an isolated front-arch sample|bounds automatic rail-junction search by decoded PES quality'
PYTHONPATH=/path/to/pyembroidery-src python3 scripts/audit-rail-pes.py tmp/lindon-front-tower-sample-locked.pes tmp/lindon-front-tower-sample-report.json
PYTHONPATH=/path/to/pyembroidery-src python3 scripts/audit-rail-pes.py tmp/lindon-front-arch-sample-locked.pes tmp/lindon-front-arch-sample-report.json
PYTHONPATH=/path/to/pyembroidery-src python3 scripts/audit-rail-pes.py tmp/lindon-rail-cross-path-zero-jump-locked.pes tmp/lindon-rail-cross-path-zero-jump-report.json
PYTHONPATH=/path/to/pyembroidery-src python3 scripts/audit-rail-pes.py tmp/lindon-rail-expanded-analysis.pes tmp/lindon-rail-expanded-analysis-report.json
PYTHONPATH=/path/to/pyembroidery-src python3 scripts/audit-rail-pes.py tmp/lindon-rail-expanded-locked-analysis.pes tmp/lindon-rail-expanded-analysis-report.json
PYTHONPATH=/path/to/pyembroidery-src python3 scripts/audit-rail-pes.py tmp/lindon-rail-4mm-locked-analysis.pes tmp/lindon-rail-4mm-analysis-report.json
PYTHONPATH=/path/to/pyembroidery-src python3 scripts/audit-rail-pes.py tmp/lindon-rail-autorouted-analysis.pes tmp/lindon-rail-autorouted-report.json
PYTHONPATH=/path/to/pyembroidery-src python3 scripts/audit-rail-pes.py tmp/lindon-rail-autorouted-locked-analysis.pes tmp/lindon-rail-autorouted-report.json
PYTHONPATH=/path/to/pyembroidery-src python3 scripts/render-rail-review.py tmp/lindon-rail-4mm-locked-analysis.pes tmp/lindon-rail-4mm-analysis-report.json tmp/lindon-rail-4mm-locked-review
```

The generated PES files are analysis artifacts, not approved machine files.
