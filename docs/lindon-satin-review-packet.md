# Lindon Temple satin review packet

**Research only. These PES files are not approved for unsupervised sewing.** The views are needle paths independently decoded by pyembroidery. Their line weight is schematic and does not model thread thickness, pull, fabric, or machine behavior. Karen's review can happen later; the remaining software checks are listed below.

## Isolated first-test files

The two locked PES samples retain the original 130 mm source scale and fit within a 130 × 180 mm hoop. Open each in embroidery software and confirm its placement and sequence before considering a supervised scrap-fabric sew-out. They are separate samples; normal LaserTrace export does not produce them.

| Section | Research PES | Decoded needle-path view | Locked stitches / jumps / trims |
| --- | --- | --- | ---: |
| Front tower with two autorouted joins | [PES](../tmp/lindon-front-tower-sample-locked.pes) | [Detail](../tmp/lindon-front-tower-sample-review-detail.png) | 304 / 11 / 6 |
| Front arch | [PES](../tmp/lindon-front-arch-sample-locked.pes) | [Detail](../tmp/lindon-front-arch-sample-review-detail.png) | 138 / 5 / 1 |

Both samples have zero sampled source points more than 0.5 mm from decoded sewing and zero geometric crossings of their protected openings. Their [tower](../tmp/lindon-front-tower-sample-report.json) and [arch](../tmp/lindon-front-arch-sample-report.json) reports include exact source paths, measurements, and hashes. These software results do not predict thread coverage, fabric pull, or machine behavior.

## Decoded views of the 4 mm routing candidate

- [Whole design](../tmp/lindon-rail-4mm-locked-review-overview.png)
- [Front steeple](../tmp/lindon-rail-4mm-locked-review-front-steeple.png)
- [Rear steeple](../tmp/lindon-rail-4mm-locked-review-rear-steeple.png)
- [Windows](../tmp/lindon-rail-4mm-locked-review-windows.png)
- [Front arch](../tmp/lindon-rail-4mm-locked-review-front-arch.png)

Dark lines are sewn needle paths, dashed orange lines are jumps, red dots are trims, and cyan polygons are protected geometric openings. The trace came from the supplied simplified PNG on a 130 mm canvas fitted to a 130 × 180 mm hoop.

## Current findings

The opt-in candidate has 17 primary authored paths, 27 short source paths absorbed after individual coverage checks, and 49 other traced satin columns. All 44 authored or absorbed paths have zero source and decoded PES samples more than 0.5 mm from a sewn segment. The path audit still reports one running path due to clearance (rear façade support 35), three running fallbacks (51, 57, 74), and 16 unrepresented fragments. A paired-column attempt for path 35 failed the post-fit opening check. These 20 exceptions prevent a claim of consistent satin across the entire design.

The 4 mm routing candidate has 6,106 locked stitches, 143 jumps, 57 trims, a 3.92 mm longest untrimmed jump, 115 repeated exact segments, and a peak of 13 needle penetrations in a 1 mm² cell. Pyembroidery found zero sewn crossings of the protected polygons. The original 3 mm policy has 76 trims and 6,239 locked stitches; 6 mm lowers trims to 30 but permits nearly 6 mm untrimmed travel. Thread buildup and floats remain quality concerns.

A separate opposite-end column entry trial shortened total decoded jump travel from 824 to 696 mm, but retained all 143 jumps. It also raised the locked peak density from 13 to 15 penetrations per 1 mm². It remains opt-in research; reducing jump count requires connecting compatible columns into shared sewing runs without crossing openings or piling stitches at junctions.

The bounded experimental autorouter found two compatible front-tower junctions and joined three sections around the narrow tower window. It reduces decoded jumps from 143 to 141 and sewing runs from 142 to 140, keeps the locked density peak at 13, and preserves all checked openings. A phase adjustment at the cap removed an added reverse traversal, so locked repeated exact segments remain at 115. An attempted fourth connection reduced jumps to 140 but raised the hotspot to 14, so that extension was rejected. A separate rear-tower search tried four directions and phases at its exact shoulder junction; each increased trims, so none was accepted. The [jump ledger](../tmp/lindon-rail-jump-ledger.json), [front-tower routing report](../tmp/lindon-rail-autorouted-report.json), and [rear-tower rejection report](../tmp/lindon-rail-rear-tower-autoroute-report.json) record the measurements. This pilot is not enabled in normal export.

The more complete opt-in trial now has a [routed variant](../tmp/lindon-rail-cross-path-zero-jump-report.json) that reduces its jumps from 151 to **144** and trims from 59 to **55** while retaining the added satin details. It joins the rear tower and façade support at a same-color shared endpoint, then removes five jump commands with zero movement on the PES grid. Pyembroidery found zero protected-opening crossings, and the five commands are the only difference between the decoded 149- and 144-jump sequences. It still lists 14 omitted fragments and has more short stitches than the earlier 143-jump pilot. The [locked research PES](../tmp/lindon-rail-cross-path-zero-jump-locked.pes) is for software inspection and a considered supervised trial, not normal export.

| Narrow protected opening | Current top width | Projected at 180 mm canvas |
| --- | ---: | ---: |
| Front steeple | 0.26 mm | 0.36 mm |
| Rear steeple | 0.42 mm | 0.58 mm |
| Front tower window | 0.52 mm | 0.72 mm |
| Rear-left window | 0.78 mm | 1.08 mm |

The projected 180 mm widths do not come from a new PES. Scaling the current rails fails the 0.5 mm source-coverage gate for three paths, so no larger PES was generated. The front steeple would need a roughly 250 mm canvas for its current top opening to reach 0.5 mm by scaling alone. That is a geometry comparison, not an established sewability threshold. No size or artwork change has been made. The lower front-buttress panel mask also had to begin 0.13 mm inside its traced edge to remain separate on the 0.1 mm PES grid; its full traced opening is therefore unresolved.

## Work that can continue without Karen

1. The [exception ledger](../tmp/lindon-rail-exception-coverage-report.json) finds 14 omitted fragments near other decoded stitches and two with measured gaps. Experimental columns close those two gaps. [Three more narrow columns](../tmp/lindon-tiny-running-corners-report.json) replace the tiny running fallbacks. The 144-jump routed candidate still needs a visual decision on those 14 nearby fragments before selecting the added columns.
2. Keep the full-design approach opt-in. An experienced review and supervised sew-out when feasible remain necessary before broader use; simulated clearances and software tests alone cannot approve sewing.

The complete path list, diagnostics, and reproduction commands are in [the technical report](experimental-rail-satin.md).
