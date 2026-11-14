import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { digitizeExperimentalRailTrial, digitizeExperimentalSatinTrial } from '@/lib/processing/stitch-pipeline/experimental-satin-trial';
import { ExperimentalRailSatinElement, joinContiguousRailSections, joinRailSectionsAtSharedCenter, type ExperimentalRailReplacement, type RailStation } from '@/lib/processing/stitch-pipeline/experimental-rail-satin';
import { autorouteExperimentalRailTrial, railRouteQualityFromTrial } from '@/lib/processing/stitch-pipeline/experimental-rail-autoroute';
import { buildExperimentalRailSample } from '@/lib/processing/stitch-pipeline/experimental-rail-sample';
import { encode } from '@/lib/processing/stitch-encoder';
import { writePesV6 } from '@/lib/processing/pes-writer';
import { readPes } from '@/lib/processing/embroidery-reader';
import { analyzePesStitches } from '@/lib/embroidery/pes-stitch-diagnostics';
import { auditPolylineCoverage } from '@/lib/processing/experimental-polyline-coverage';
import { flattenPath } from '@/lib/processing/svg-path';
import { extractPathsWithColors } from '@/lib/processing/stitch-pipeline/svg-parser';
import { JUMP, STITCH, TRIM, type StitchPlan } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

const px = (x: number, y: number) => ({ x: x * 130 / 500, y: y * 130 / 500 });
const station = (lx: number, ly: number, rx: number, ry: number): RailStation => ({
  left: px(lx, ly), right: px(rx, ry),
});

// The outer and inner front-door arch edges in the fixed analysis trace.
// Each section stops at an architectural junction; none inherits the ragged
// tracing walk around the whole façade.
const frontArch: ExperimentalRailReplacement = {
  sourcePathIndex: 85,
  coveredSourcePathIndices: [86, 91, 97, 108],
  protectedOpenings: [{ id: 'front-door-counter', polygon: [
    px(311, 447), px(336, 447), px(336, 480), px(311, 480),
  ] }],
  sections: [
    { id: 'front-arch-left-jamb', stations: [
      station(304.5, 482.5, 310.5, 482.5), station(304.5, 445.5, 310.5, 445.5),
    ] },
    { id: 'front-arch-crown', stations: [
      station(304.5, 445.5, 310.5, 445.5),
      station(307.5, 437.5, 313.5, 440.5),
      station(313.5, 432.5, 315.5, 438.5),
      station(318.5, 429.5, 321.5, 435.5),
      station(324, 429.5, 324, 435.5),
      station(329.5, 429.5, 326.5, 435.5),
      station(337.5, 434.5, 330.5, 438.5),
      station(339.5, 437.5, 333.5, 440.5),
      station(343.5, 445.5, 336.5, 445.5),
    ] },
    { id: 'front-arch-right-jamb', stations: [
      station(343.5, 445.5, 336.5, 445.5), station(343.5, 483.5, 336.5, 483.5),
    ] },
    { id: 'front-arch-left-ledge', stations: [
      station(299.5, 468.5, 299.5, 470.5), station(304.5, 468.5, 304.5, 470.5),
    ] },
    { id: 'front-arch-right-ledge', stations: [
      station(343.5, 468.5, 343.5, 470.5), station(348.5, 468.5, 348.5, 470.5),
    ] },
    { id: 'front-door-sill', stations: [
      station(310.5, 480.5, 310.5, 482.5), station(336.5, 480.5, 336.5, 482.5),
    ] },
  ],
};

const rearSteeple: ExperimentalRailReplacement = {
  sourcePathIndex: 9,
  coveredSourcePathIndices: [15],
  protectedOpenings: [{ id: 'rear-steeple-spire-counter', polygon: [
    px(148.7, 205), px(150.3, 205), px(152, 222), px(147, 222),
  ] }],
  sections: [
    { id: 'rear-steeple-tip', stations: [
      station(148.5, 171.5, 150.5, 171.5), station(148.5, 194.5, 150.5, 194.5),
    ] },
    { id: 'rear-steeple-left-spire', stations: [
      station(147.5, 194.5, 149.5, 194.5), station(143.5, 229.5, 145.5, 229.5),
    ] },
    { id: 'rear-steeple-left-shoulder', stations: [
      station(143.5, 229.5, 145.5, 229.5), station(139.5, 233.5, 141.5, 233.5),
    ] },
    { id: 'rear-steeple-right-spire', stations: [
      station(149.5, 194.5, 151.5, 194.5), station(153.5, 229.5, 155.5, 229.5),
    ] },
    { id: 'rear-steeple-right-shoulder', stations: [
      station(153.5, 229.5, 151.5, 229.5), station(158.5, 233.5, 156.5, 233.5),
    ] },
    { id: 'rear-steeple-base', stations: [
      station(139.5, 233.5, 139.5, 237.5), station(158.5, 233.5, 158.5, 237.5),
    ] },
    { id: 'rear-steeple-lower-spire-band', stations: [
      station(143.5, 229.5, 143.5, 231.5), station(155.5, 229.5, 155.5, 231.5),
    ] },
  ],
};

const rearTower: ExperimentalRailReplacement = {
  sourcePathIndex: 17,
  coveredSourcePathIndices: [19, 20, 21, 25],
  protectedOpenings: [{ id: 'rear-tower-window-counter', polygon: [
    px(151.5, 267), px(154.5, 267), px(154.5, 292), px(151.5, 292),
  ] }],
  sections: [
    { id: 'rear-tower-left-shoulder', stations: [
      station(138.5, 236.5, 140.5, 236.5), station(135.5, 242.5, 137.5, 242.5),
      station(135.5, 246.5, 137.5, 246.5),
    ] },
    { id: 'rear-tower-upper-ledge', stations: [
      station(139.5, 245.5, 139.5, 247.5), station(161.5, 245.5, 161.5, 247.5),
    ] },
    { id: 'rear-tower-right-shoulder', stations: [
      station(156.5, 237.5, 158.5, 237.5), station(160.5, 242.5, 162.5, 242.5),
      station(160.5, 245.5, 162.5, 245.5), station(164.5, 248.5, 166.5, 248.5),
    ] },
    { id: 'rear-tower-left-middle-return', stations: [
      station(135.5, 247.5, 137.5, 247.5), station(131.5, 252.5, 133.5, 252.5),
      station(131.5, 254.5, 133.5, 254.5),
    ] },
    { id: 'rear-tower-left-tier-support', stations: [
      station(139.5, 246.5, 141.5, 246.5), station(139.5, 252.5, 141.5, 252.5),
    ] },
    { id: 'rear-tower-middle-tier', stations: [
      station(132.5, 252.5, 132.5, 254.5), station(164.5, 252.5, 164.5, 254.5),
    ] },
    { id: 'rear-tower-right-middle-return', stations: [
      station(164.5, 248.5, 166.5, 248.5), station(164.5, 253.5, 166.5, 253.5),
    ] },
    { id: 'rear-tower-left-outer', stations: [
      station(139.5, 255.5, 141.5, 255.5), station(139.5, 293.5, 141.5, 293.5),
    ] },
    { id: 'rear-tower-left-inner', stations: [
      station(148.5, 263.5, 150.5, 263.5), station(148.5, 293.5, 150.5, 293.5),
    ] },
    { id: 'rear-tower-window-cap', stations: [
      station(150.5, 262.5, 150.5, 264.5), station(152.5, 260.5, 152.5, 262.5),
      station(155.5, 263.5, 155.5, 265.5),
    ] },
    { id: 'rear-tower-right-inner', stations: [
      station(155.5, 264.5, 157.5, 264.5), station(155.5, 294.5, 157.5, 294.5),
    ] },
    { id: 'rear-tower-right-outer', stations: [
      station(163.5, 254.5, 165.5, 254.5), station(163.5, 294.5, 165.5, 294.5),
    ] },
    { id: 'rear-tower-left-base', stations: [
      station(141.5, 293.5, 141.5, 295.5), station(150.5, 293.5, 150.5, 295.5),
    ] },
    { id: 'rear-tower-right-base', stations: [
      station(150.5, 294.5, 150.5, 296.5), station(164.5, 294.5, 164.5, 296.5),
    ] },
  ],
};

const rearTowerBase: ExperimentalRailReplacement = {
  sourcePathIndex: 22,
  coveredSourcePathIndices: [39, 40],
  protectedOpenings: rearTower.protectedOpenings,
  sections: [
    { id: 'rear-tower-base-left-post', stations: [
      station(131.5, 255.5, 133.5, 255.5), station(132.5, 294.5, 134.5, 294.5),
    ] },
    { id: 'rear-tower-base-left-step', stations: [
      station(133.5, 294.5, 133.5, 296.5), station(138.5, 294.5, 138.5, 296.5),
    ] },
    { id: 'rear-tower-base-left-return', stations: [
      station(137.5, 296.5, 139.5, 296.5), station(137.5, 301.5, 139.5, 301.5),
    ] },
    { id: 'rear-tower-base-bottom', stations: [
      station(139.5, 301.5, 139.5, 303.5), station(168.5, 302.5, 168.5, 304.5),
    ] },
    { id: 'rear-tower-base-left-tab', stations: [
      station(135.5, 302.5, 135.5, 304.5), station(139.5, 302.5, 139.5, 304.5),
    ] },
    { id: 'rear-tower-base-right-tab', stations: [
      station(168.5, 302.5, 168.5, 304.5), station(171.5, 302.5, 171.5, 304.5),
    ] },
    { id: 'rear-tower-base-right-return', stations: [
      station(167.5, 297.5, 169.5, 297.5), station(167.5, 302.5, 169.5, 302.5),
    ] },
    { id: 'rear-tower-base-right-step', stations: [
      station(164.5, 293.5, 164.5, 295.5), station(167.5, 295.5, 167.5, 297.5),
    ] },
  ],
};

const frontSteeple: ExperimentalRailReplacement = {
  sourcePathIndex: 0,
  protectedOpenings: [{ id: 'front-steeple-spire-counter', polygon: [
    px(295.5, 50), px(296.5, 50), px(299, 66), px(305, 116),
    px(290, 116), px(294.5, 66),
  ] }],
  sections: [
    { id: 'front-steeple-tip', stations: [
      station(295.5, 19.5, 297.5, 19.5), station(295.5, 45.5, 297.5, 45.5),
    ] },
    { id: 'front-steeple-right-spire', stations: [
      station(295.5, 45.5, 297.5, 45.5), station(298.5, 53.5, 300.5, 53.5),
      station(300.5, 70.5, 302.5, 70.5), station(302.5, 88.5, 304.5, 88.5),
      station(304.5, 105.5, 306.5, 105.5), station(306.5, 125.5, 308.5, 125.5),
    ] },
    { id: 'front-steeple-right-shoulder', stations: [
      station(306.5, 125.5, 308.5, 125.5), station(312.5, 135.5, 314.5, 135.5),
      station(312.5, 138.5, 314.5, 138.5),
    ] },
    { id: 'front-steeple-base', stations: [
      station(313.5, 135.5, 313.5, 137.5), station(303.5, 135.5, 303.5, 137.5),
      station(290.5, 133.5, 290.5, 135.5), station(288.5, 135.5, 288.5, 137.5),
      station(279.5, 137.5, 279.5, 139.5),
    ] },
    { id: 'front-steeple-left-shoulder', stations: [
      station(278.5, 138.5, 280.5, 138.5), station(283.5, 128.5, 285.5, 128.5),
      station(285.5, 123.5, 287.5, 123.5),
    ] },
    { id: 'front-steeple-left-spire', stations: [
      station(285.5, 123.5, 287.5, 123.5), station(286.5, 105.5, 288.5, 105.5),
      station(288.5, 83.5, 290.5, 83.5), station(290.5, 62.5, 292.5, 62.5),
      station(292.5, 48.5, 294.5, 48.5), station(295.5, 45.5, 297.5, 45.5),
    ] },
  ],
};

const frontTower: ExperimentalRailReplacement = {
  sourcePathIndex: 6,
  coveredSourcePathIndices: [8, 11, 13, 14, 16],
  protectedOpenings: [{ id: 'front-tower-window-counter', polygon: [
    px(304.5, 184), px(306.5, 184), px(306.5, 225), px(304.5, 225),
  ] }],
  sections: [
    { id: 'front-tower-left-roof-step', stations: [
      station(273.5, 154.5, 275.5, 154.5), station(272.5, 157.5, 274.5, 157.5),
      station(269.5, 160.5, 271.5, 160.5), station(269.5, 165.5, 271.5, 165.5),
      station(268.5, 168.5, 270.5, 168.5), station(264.5, 171.5, 266.5, 171.5),
      station(264.5, 175.5, 266.5, 175.5), station(266.5, 177.5, 268.5, 177.5),
    ] },
    { id: 'front-tower-left-roof-slope', stations: [
      station(267.5, 176.5, 267.5, 178.5), station(285.5, 167.5, 285.5, 169.5),
    ] },
    { id: 'front-tower-left-outer', stations: [
      station(285.5, 165.5, 287.5, 165.5), station(285.5, 168.5, 287.5, 168.5),
      station(285.5, 223.5, 287.5, 223.5),
      station(287.5, 226.5, 289.5, 226.5),
    ] },
    { id: 'front-tower-left-base', stations: [
      station(288.5, 225.5, 288.5, 227.5), station(302.5, 225.5, 302.5, 227.5),
    ] },
    { id: 'front-tower-left-inner', stations: [
      station(301.5, 181.5, 303.5, 181.5), station(301.5, 226.5, 303.5, 226.5),
    ] },
    { id: 'front-tower-window-cap', stations: [
      station(302.5, 180.5, 302.5, 182.5), station(305.5, 176.5, 305.5, 178.5),
      station(308.5, 178.5, 308.5, 180.5),
    ] },
    { id: 'front-tower-right-inner', stations: [
      station(307.5, 179.5, 309.5, 179.5), station(307.5, 226.5, 309.5, 226.5),
    ] },
    { id: 'front-tower-window-base', stations: [
      station(302.5, 226.5, 302.5, 228.5), station(309.5, 226.5, 309.5, 228.5),
    ] },
    { id: 'front-tower-right-base', stations: [
      station(309.5, 227.5, 309.5, 229.5), station(323.5, 227.5, 323.5, 229.5),
    ] },
    { id: 'front-tower-right-outer', stations: [
      station(322.5, 169.5, 324.5, 169.5), station(322.5, 227.5, 324.5, 227.5),
    ] },
    { id: 'front-tower-left-lower-ledge', stations: [
      station(267.5, 229.5, 267.5, 231.5), station(277.5, 229.5, 277.5, 231.5),
    ] },
    { id: 'front-tower-left-lower-ledge-return', stations: [
      station(275.5, 226.5, 277.5, 226.5), station(275.5, 229.5, 277.5, 229.5),
    ] },
    { id: 'front-tower-lower-tier-return', stations: [
      station(281.5, 234.5, 281.5, 236.5), station(285.5, 234.5, 285.5, 236.5),
    ] },
  ],
};

const rearLeftWindow: ExperimentalRailReplacement = {
  sourcePathIndex: 66,
  coveredSourcePathIndices: [82],
  protectedOpenings: [{ id: 'rear-left-window-counter', polygon: [
    px(118, 371), px(121, 371), px(121, 426), px(118, 426),
  ] }],
  sections: [
    { id: 'rear-left-window-left', stations: [
      station(115.5, 371.5, 117.5, 371.5), station(115.5, 427.5, 117.5, 427.5),
    ] },
    { id: 'rear-left-window-top', stations: [
      station(116.5, 366.5, 116.5, 368.5), station(122.5, 366.5, 122.5, 368.5),
    ] },
    { id: 'rear-left-window-right', stations: [
      station(121.5, 367.5, 123.5, 367.5), station(121.5, 428.5, 123.5, 428.5),
    ] },
    { id: 'rear-left-window-bottom', stations: [
      station(116.5, 427, 116.5, 429), station(122.5, 427, 122.5, 429),
    ] },
  ],
};

const rearMiddleWindow: ExperimentalRailReplacement = {
  sourcePathIndex: 65,
  coveredSourcePathIndices: [81],
  protectedOpenings: [{ id: 'rear-middle-window-counter', polygon: [
    px(133, 367), px(136, 367), px(136, 425), px(133, 425),
  ] }],
  sections: [
    { id: 'rear-middle-window-left', stations: [
      station(130.5, 366.5, 132.5, 366.5), station(130.5, 426.5, 132.5, 426.5),
    ] },
    { id: 'rear-middle-window-top', stations: [
      station(132.5, 361.5, 132.5, 363.5), station(137.5, 361.5, 137.5, 363.5),
    ] },
    { id: 'rear-middle-window-right', stations: [
      station(136.5, 363.5, 138.5, 363.5), station(136.5, 426.5, 138.5, 426.5),
    ] },
    { id: 'rear-middle-window-bottom', stations: [
      station(132.5, 426.5, 132.5, 428.5), station(137.5, 426.5, 137.5, 428.5),
    ] },
  ],
};

const rearRightWindow: ExperimentalRailReplacement = {
  sourcePathIndex: 63,
  coveredSourcePathIndices: [80],
  protectedOpenings: [{ id: 'rear-right-window-counter', polygon: [
    px(149, 363), px(152, 363), px(152, 424), px(149, 424),
  ] }],
  sections: [
    { id: 'rear-right-window-left', stations: [
      station(146.5, 361.5, 148.5, 361.5), station(146.5, 425.5, 148.5, 425.5),
    ] },
    { id: 'rear-right-window-top', stations: [
      station(148.5, 357.5, 148.5, 359.5), station(153.5, 357.5, 153.5, 359.5),
    ] },
    { id: 'rear-right-window-right', stations: [
      station(152.5, 359.5, 154.5, 359.5), station(152.5, 425.5, 154.5, 425.5),
    ] },
    { id: 'rear-right-window-bottom', stations: [
      station(148.5, 425.5, 148.5, 427.5), station(153.5, 425.5, 153.5, 427.5),
    ] },
  ],
};

const middleLeftWindow: ExperimentalRailReplacement = {
  sourcePathIndex: 60,
  coveredSourcePathIndices: [79],
  protectedOpenings: [{ id: 'middle-left-window-counter', polygon: [
    px(202, 354), px(206, 354), px(206, 423), px(202, 423),
  ] }],
  sections: [
    { id: 'middle-left-window-left', stations: [
      station(199.5, 351.5, 201.5, 351.5), station(199.5, 424.5, 201.5, 424.5),
    ] },
    { id: 'middle-left-window-top', stations: [
      station(199.5, 351.5, 202.5, 351.5), station(203.5, 345.5, 203.5, 348.5),
      station(205.5, 345.5, 205.5, 348.5), station(208.5, 347.5, 205.5, 349.5),
    ] },
    { id: 'middle-left-window-right', stations: [
      station(206.5, 347.5, 208.5, 347.5), station(206.5, 424.5, 208.5, 424.5),
    ] },
    { id: 'middle-left-window-bottom', stations: [
      station(200.5, 424.5, 200.5, 426.5), station(207.5, 424.5, 207.5, 426.5),
    ] },
  ],
};

const middleRightWindow: ExperimentalRailReplacement = {
  sourcePathIndex: 59,
  coveredSourcePathIndices: [70],
  protectedOpenings: [{ id: 'middle-right-window-counter', polygon: [
    px(243, 345), px(249, 345), px(249, 412), px(243, 412),
  ] }],
  sections: [
    { id: 'middle-right-window-left', stations: [
      station(240.5, 343.5, 242.5, 343.5), station(240.5, 412.5, 242.5, 412.5),
    ] },
    { id: 'middle-right-window-top', stations: [
      station(241.5, 343.5, 243.5, 343.5), station(243.5, 339.5, 245.5, 341.5),
      station(245.5, 337.5, 245.5, 339.5), station(247.5, 337.5, 247.5, 339.5),
      station(250.5, 341.5, 248.5, 343.5),
    ] },
    { id: 'middle-right-window-right', stations: [
      station(249.5, 341.5, 251.5, 341.5), station(249.5, 412.5, 251.5, 412.5),
    ] },
    { id: 'middle-right-window-bottom', stations: [
      station(241.5, 412.5, 241.5, 414.5), station(250.5, 412.5, 250.5, 414.5),
    ] },
  ],
};

const frontRightWindow: ExperimentalRailReplacement = {
  sourcePathIndex: 61,
  coveredSourcePathIndices: [71, 72],
  protectedOpenings: [{ id: 'front-right-window-counter', polygon: [
    px(368, 353), px(373, 353), px(373, 414), px(368, 414),
  ] }],
  sections: [
    { id: 'front-right-window-left', stations: [
      station(365.5, 351.5, 367.5, 351.5), station(365.5, 414.5, 367.5, 414.5),
    ] },
    { id: 'front-right-window-top', stations: [
      station(366.5, 351.5, 368.5, 351.5), station(368.5, 346.5, 370.5, 348.5),
      station(370.5, 345.5, 370.5, 347.5), station(374.5, 349.5, 372.5, 351.5),
    ] },
    { id: 'front-right-window-right', stations: [
      station(373.5, 350.5, 375.5, 350.5), station(373.5, 414.5, 375.5, 414.5),
    ] },
    { id: 'front-right-window-bottom', stations: [
      station(366.5, 414.5, 366.5, 416.5), station(374.5, 414.5, 374.5, 416.5),
    ] },
  ],
};

const rightFacadeLedge: ExperimentalRailReplacement = {
  sourcePathIndex: 76,
  coveredSourcePathIndices: [78],
  protectedOpenings: frontArch.protectedOpenings,
  sections: [
    { id: 'right-facade-upper-ledge', stations: [
      station(298.5, 421.5, 298.5, 423.5), station(361.5, 421.5, 361.5, 423.5),
    ] },
    { id: 'right-facade-lower-ledge', stations: [
      station(358.5, 431.5, 358.5, 433.5), station(406.5, 431.5, 406.5, 433.5),
    ] },
    { id: 'right-facade-step', stations: [
      station(357.5, 422.5, 359.5, 422.5), station(357.5, 431.5, 359.5, 431.5),
    ] },
    { id: 'right-facade-right-return', stations: [
      station(407.5, 432.5, 409.5, 432.5), station(407.5, 426.5, 409.5, 426.5),
    ] },
    { id: 'right-facade-top-return', stations: [
      station(396.5, 422.5, 396.5, 424.5), station(406.5, 422.5, 406.5, 424.5),
    ] },
  ],
};

const frontButtress: ExperimentalRailReplacement = {
  sourcePathIndex: 77,
  protectedOpenings: [{ id: 'front-buttress-panel', polygon: [
    px(350, 443), px(356, 443), px(356, 467), px(350, 467),
  ] }],
  sections: [
    { id: 'front-buttress-left', stations: [
      station(346.5, 422.5, 348.5, 422.5), station(346.5, 468.5, 348.5, 468.5),
    ] },
    { id: 'front-buttress-right', stations: [
      station(357.5, 431.5, 359.5, 431.5), station(357.5, 468.5, 359.5, 468.5),
    ] },
    { id: 'front-buttress-base', stations: [
      station(348.5, 468.5, 348.5, 470.5), station(358.5, 468.5, 358.5, 470.5),
    ] },
  ],
};

const rightFacadeReturn: ExperimentalRailReplacement = {
  sourcePathIndex: 84,
  coveredSourcePathIndices: [94, 103, 112],
  protectedOpenings: [{ id: 'right-facade-panel', polygon: [
    px(390, 443), px(403, 443), px(403, 467), px(390, 467),
  ] }],
  sections: [
    { id: 'right-facade-upper-panel-ledge', stations: [
      station(358.5, 439.5, 358.5, 441.5), station(404.5, 439.5, 404.5, 441.5),
    ] },
    { id: 'right-facade-left-panel-edge', stations: [
      station(386.5, 441.5, 388.5, 441.5), station(386.5, 470.5, 388.5, 470.5),
      station(386.5, 482.5, 388.5, 482.5),
    ] },
    { id: 'right-facade-right-panel-edge', stations: [
      station(405.5, 432.5, 407.5, 432.5), station(404.5, 440.5, 406.5, 440.5),
      station(404.5, 468.5, 406.5, 468.5), station(406.5, 472.5, 408.5, 472.5),
      station(406.5, 481.5, 408.5, 481.5),
    ] },
    { id: 'right-facade-lower-panel-ledge', stations: [
      station(388.5, 469.5, 388.5, 471.5), station(404.5, 469.5, 404.5, 471.5),
    ] },
    { id: 'right-facade-base', stations: [
      station(386.5, 482.5, 386.5, 484.5), station(406.5, 482.5, 406.5, 484.5),
    ] },
  ],
};

const rightInnerPanel: ExperimentalRailReplacement = {
  sourcePathIndex: 95,
  protectedOpenings: [{ id: 'right-inner-panel', polygon: [
    px(375.5, 445), px(385.5, 445), px(385.5, 479), px(375.5, 479),
  ] }],
  sections: [
    { id: 'right-inner-panel-left', stations: [
      station(372.5, 441.5, 374.5, 441.5), station(372.5, 480.5, 374.5, 480.5),
    ] },
    { id: 'right-inner-panel-bottom-turn', stations: [
      station(372.5, 480.5, 374.5, 480.5), station(376.5, 482.5, 378.5, 482.5),
    ] },
    { id: 'right-inner-panel-base', stations: [
      station(377.5, 481.5, 377.5, 483.5), station(386.5, 481.5, 386.5, 483.5),
    ] },
  ],
};

const frontButtressBase: ExperimentalRailReplacement = {
  sourcePathIndex: 102,
  protectedOpenings: [{ id: 'front-buttress-base-panel', polygon: [
    px(363.5, 474), px(372, 474), px(372, 479), px(363.5, 479),
  ] }],
  sections: [
    { id: 'front-buttress-base-left', stations: [
      station(358.5, 468.5, 360.5, 468.5), station(359.5, 470.5, 361.5, 470.5),
      station(359.5, 473.5, 361.5, 473.5), station(359.5, 480.5, 361.5, 480.5),
    ] },
    { id: 'front-buttress-base-bottom', stations: [
      station(362.5, 480.5, 362.5, 482.5), station(374.5, 480.5, 374.5, 482.5),
    ] },
  ],
};

const rearFacadeSupport: ExperimentalRailReplacement = {
  sourcePathIndex: 35,
  protectedOpenings: [{ id: 'rear-facade-support-panel', polygon: [
    px(126, 307), px(135, 307), px(135, 322), px(126, 322),
  ] }],
  sections: [
    { id: 'rear-facade-support-roof-slope', stations: [
      station(140.5, 292.5, 140.5, 294.5), station(129.5, 298.5, 129.5, 300.5),
    ] },
    { id: 'rear-facade-support-upper-left', stations: [
      station(128.5, 299.5, 130.5, 299.5), station(128.5, 303.5, 130.5, 303.5),
    ] },
    { id: 'rear-facade-support-upper-ledge', stations: [
      station(129.5, 302.5, 129.5, 304.5), station(136.5, 302.5, 136.5, 304.5),
    ] },
    { id: 'rear-facade-support-right', stations: [
      station(135.5, 303.5, 137.5, 303.5), station(135.5, 323.5, 137.5, 323.5),
    ] },
    { id: 'rear-facade-support-base-slope', stations: [
      station(136.5, 322.5, 136.5, 324.5), station(124.5, 325.5, 124.5, 327.5),
    ] },
    { id: 'rear-facade-support-left', stations: [
      station(123.5, 326.5, 125.5, 326.5), station(123.5, 307.5, 125.5, 307.5),
    ] },
    { id: 'rear-facade-support-left-shoulder', stations: [
      station(124.5, 305.5, 124.5, 307.5), station(130.5, 302.5, 130.5, 304.5),
    ] },
  ],
};

// Path 42 shares the lower boundary of path 35's panel. Its traced satin can
// reach into the panel even if path 35 is replaced on its own.
const rearFacadeSharedLedge: ExperimentalRailReplacement = {
  sourcePathIndex: 42,
  protectedOpenings: rearFacadeSupport.protectedOpenings,
  sections: [
    { id: 'rear-facade-shared-ledge', stations: [
      station(172.5, 309.5, 172.5, 311.5),
      station(167.5, 309.5, 167.5, 311.5),
      station(163.5, 311.5, 163.5, 313.5),
      station(161.5, 314.5, 161.5, 316.5),
      station(156.5, 314.5, 156.5, 316.5),
      station(153.5, 315.5, 153.5, 317.5),
      station(148.5, 318.5, 148.5, 320.5),
      station(145.5, 319.5, 145.5, 321.5),
      station(142.5, 320.5, 142.5, 322.5),
      station(136.5, 321.5, 136.5, 323.5),
    ] },
  ],
};

const frontSteepleCornerFragment: ExperimentalRailReplacement = {
  sourcePathIndex: 5,
  protectedOpenings: [],
  sections: [
    { id: 'front-steeple-lower-left-corner', stations: [
      station(290.5, 147.5, 290.5, 149.5),
      station(286.5, 148.5, 286.5, 150.5),
      station(285.5, 150.5, 287.5, 150.5),
      station(285.5, 151.5, 287.5, 151.5),
    ] },
  ],
};

const middleFacadeCornerFragment: ExperimentalRailReplacement = {
  sourcePathIndex: 47,
  protectedOpenings: [],
  sections: [
    { id: 'middle-facade-ledge-corner', stations: [
      station(215.5, 317.5, 217.5, 317.5),
      station(212.5, 320.5, 214.5, 320.5),
      station(212.5, 322.5, 214.5, 322.5),
    ] },
  ],
};

const tinyRunningCornerCandidates: ExperimentalRailReplacement[] = [
  { sourcePathIndex: 51, protectedOpenings: [], sections: [
    { id: 'right-middle-facade-corner', stations: [
      station(312.5, 320.5, 314.5, 320.5),
      station(308.5, 324.5, 310.5, 324.5),
    ] },
  ] },
  { sourcePathIndex: 57, protectedOpenings: [], sections: [
    { id: 'rear-left-base-corner', stations: [
      station(104.5, 333.5, 106.5, 333.5),
      station(101.5, 335.5, 103.5, 335.5),
    ] },
  ] },
  { sourcePathIndex: 74, protectedOpenings: [], sections: [
    { id: 'front-middle-panel-corner', stations: [
      station(274.5, 417.5, 274.5, 419.5),
      station(277.5, 418.5, 277.5, 420.5),
    ] },
  ] },
];

const expandedTrialReplacements = [frontArch, rearSteeple, rearTower, rearTowerBase,
  frontSteeple, frontTower,
  rearLeftWindow, rearMiddleWindow, rearRightWindow,
  middleLeftWindow, middleRightWindow, frontRightWindow, rightFacadeLedge, frontButtress,
  rightFacadeReturn, rightInnerPanel, frontButtressBase];

function scaleReplacement(replacement: ExperimentalRailReplacement, factor: number): ExperimentalRailReplacement {
  const scalePoint = (point: { x: number; y: number }) => ({ x: point.x * factor, y: point.y * factor });
  return {
    ...replacement,
    sections: replacement.sections.map(section => ({
      ...section,
      stations: section.stations.map(item => ({ left: scalePoint(item.left), right: scalePoint(item.right) })),
    })),
    protectedOpenings: replacement.protectedOpenings.map(opening => ({
      ...opening, polygon: opening.polygon.map(scalePoint),
    })),
  };
}

const settings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  stitchType: 'satin_traced_lines' as const,
  satinLineScope: 'all' as const,
  hoopWidth: 130,
  hoopHeight: 180,
  rowSpacing: 0.7,
  pullCompensation: 0.1,
};

function auditRailJumpTopology(trial: ReturnType<typeof digitizeExperimentalRailTrial>,
  replacements = expandedTrialReplacements) {
  const sourceOpening = replacements[0].protectedOpenings[0].polygon;
  const fittedOpening = trial.fittedOpenings[0].polygon;
  const scale = (fittedOpening[1].x - fittedOpening[0].x)
    / (sourceOpening[1].x - sourceOpening[0].x);
  const offsetX = fittedOpening[0].x - sourceOpening[0].x * scale;
  const offsetY = fittedOpening[0].y - sourceOpening[0].y * scale;
  const fitted = (point: { x: number; y: number }) => ({
    x: point.x * scale + offsetX, y: point.y * scale + offsetY,
  });
  const midpoint = (item: RailStation) => ({
    x: (item.left.x + item.right.x) / 2,
    y: (item.left.y + item.right.y) / 2,
  });
  const endpoints = replacements.flatMap(replacement =>
    joinContiguousRailSections(replacement.sections).flatMap(section => [
      { sectionId: section.id, sourcePathIndex: replacement.sourcePathIndex,
        port: 'start', ...fitted(midpoint(section.stations[0])) },
      { sectionId: section.id, sourcePathIndex: replacement.sourcePathIndex,
        port: 'end', ...fitted(midpoint(section.stations.at(-1)!)) },
    ]));
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);
  const nearest = (point: { x: number; y: number }) => {
    const match = endpoints.reduce((best, endpoint) =>
      distance(point, endpoint) < distance(point, best) ? endpoint : best);
    return { sectionId: match.sectionId, sourcePathIndex: match.sourcePathIndex,
      port: match.port, distanceMm: distance(point, match) };
  };
  const jumps = trial.decoded.blocks.flatMap((block, blockIndex) => {
    let previousSewn: { x: number; y: number } | undefined;
    return block.stitches.flatMap((stitch, stitchIndex) => {
      if (stitch.cmd === STITCH) {
        previousSewn = stitch;
        return [];
      }
      if (stitch.cmd !== JUMP) return [];
      return [{ blockIndex, stitchIndex, travelMm: previousSewn ? distance(previousSewn, stitch) : null,
        from: previousSewn ? nearest(previousSewn) : null, to: nearest(stitch) }];
    });
  });
  const endpointPairs = endpoints.flatMap((first, index) => endpoints.slice(index + 1)
    .filter(second => first.sectionId !== second.sectionId && distance(first, second) <= 0.5)
    .map(second => ({ first, second, gapMm: distance(first, second) })))
    .sort((a, b) => a.gapMm - b.gapMm);
  return { jumps, endpointPairs };
}

function decodedJumpDistance(plan: StitchPlan): number {
  return plan.blocks.reduce((total, block) => total + block.stitches.reduce((sum, stitch, index) => {
    const previous = block.stitches[index - 1];
    return sum + (stitch.cmd === JUMP && previous
      ? Math.hypot(stitch.x - previous.x, stitch.y - previous.y) : 0);
  }, 0), 0);
}

function decodedSourceCoverage(
  pathIndex: number,
  sourcePolylines: ReturnType<typeof flattenPath>,
  replacement: ExperimentalRailReplacement,
  fittedOpening: { polygon: Array<{ x: number; y: number }> },
  decoded: StitchPlan,
  canvasMm = 130,
) {
  const sourceOpening = replacement.protectedOpenings[0].polygon;
  const scale = (fittedOpening.polygon[1].x - fittedOpening.polygon[0].x)
    / (sourceOpening[1].x - sourceOpening[0].x);
  const offsetX = fittedOpening.polygon[0].x - sourceOpening[0].x * scale;
  const offsetY = fittedOpening.polygon[0].y - sourceOpening[0].y * scale;
  const source = sourcePolylines.map(polyline => polyline.map(point => ({
    x: point.x * canvasMm / 500 * scale + offsetX,
    y: point.y * canvasMm / 500 * scale + offsetY,
  })));
  const points = source.flat();
  const bounds = {
    minX: Math.min(...points.map(point => point.x)) - 2,
    maxX: Math.max(...points.map(point => point.x)) + 2,
    minY: Math.min(...points.map(point => point.y)) - 2,
    maxY: Math.max(...points.map(point => point.y)) + 2,
  };
  const near = (point: { x: number; y: number }) =>
    point.x >= bounds.minX && point.x <= bounds.maxX && point.y >= bounds.minY && point.y <= bounds.maxY;
  const sewnSegments = decoded.blocks.flatMap(block => block.stitches.slice(1).flatMap((stitch, index) => {
    const previous = block.stitches[index];
    return stitch.cmd === STITCH && previous.cmd === STITCH && (near(stitch) || near(previous))
      ? [[previous, stitch]] : [];
  }));
  const coverage = auditPolylineCoverage(source, sewnSegments, 0.5, 0.25);
  return {
    pathIndex,
    samples: coverage.reduce((sum, item) => sum + item.sampleCount, 0),
    beyondHalfMm: coverage.reduce((sum, item) => sum + item.samplesBeyondTolerance, 0),
    maxDistanceMm: Math.max(...coverage.map(item => item.maxSampleDistanceMm)),
  };
}

describe('Lindon front arch rail slice', () => {
  it('exports an isolated front-arch sample at the unchanged source scale', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const sample = buildExperimentalRailSample(svg, [frontArch]);
    const trial = digitizeExperimentalRailTrial(sample.svg,
      { ...settings, trimJumpDistanceMm: 4 }, sample.replacements, { fitToHoop: false });
    const samplePaths = extractPathsWithColors(sample.svg);
    const coverage = [sample.replacements[0].sourcePathIndex,
      ...(sample.replacements[0].coveredSourcePathIndices ?? [])].map(pathIndex =>
      decodedSourceCoverage(pathIndex, flattenPath(samplePaths[pathIndex].d), sample.replacements[0],
        trial.fittedOpenings[0], trial.decoded));
    expect(trial.fittedRailTransform).toEqual({ scale: 1, offsetX: 0, offsetY: 0 });
    expect(trial.strictTrimLock).toEqual({ accepted: true });
    expect(coverage.every(item => item.beyondHalfMm === 0)).toBe(true);
    expect(trial.decoded.blocks.flatMap(block => block.stitches).every(stitch =>
      stitch.x >= 0 && stitch.x <= settings.hoopWidth && stitch.y >= 0 && stitch.y <= settings.hoopHeight)).toBe(true);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-front-arch-sample-locked.pes'), trial.strictPes!);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-front-arch-sample.svg'), sample.svg);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-front-arch-sample-report.json'), JSON.stringify({
        warning: 'Experimental isolated sample at unchanged source scale; a decoded PES is not a sewability approval.',
        sourcePathIndices: sample.sourcePathIndices,
        fittedRailTransform: trial.fittedRailTransform,
        coverage, diagnostics: trial.pesDiagnostics, lockedDiagnostics: trial.strictPesDiagnostics,
        protectedOpenings: trial.fittedOpenings,
        pesSha256: createHash('sha256').update(trial.strictPes!).digest('hex'),
      }, null, 2));
    }
  });

  it('replaces the source arch without losing its traced outline or closing the door in PES', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, [frontArch]);
    expect(trial.pesDiagnostics.commandCounts.stitches).toBeGreaterThan(100);
    expect(trial.pesDiagnostics.commandCounts.trims).toBeGreaterThanOrEqual(0);
    expect(trial.analysisOnly).toBe(true);
  });

  it('tests the rear steeple and arch together against their source and PES openings', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, [frontArch, rearSteeple]);
    expect(trial.pesDiagnostics.commandCounts.stitches).toBeGreaterThan(100);
    expect(trial.analysisOnly).toBe(true);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      const sourcePaths = extractPathsWithColors(svg);
      const sourceCoverage = [frontArch, rearSteeple].map(replacement => {
        const source = flattenPath(sourcePaths[replacement.sourcePathIndex].d)
          .map(polyline => polyline.map(point => px(point.x, point.y)));
        const rails = replacement.sections.flatMap(section => [
          section.stations.map(station => station.left),
          section.stations.map(station => station.right),
          section.stations.map(station => ({
            x: (station.left.x + station.right.x) / 2,
            y: (station.left.y + station.right.y) / 2,
          })),
        ]);
        const coverage = auditPolylineCoverage(source, rails, 0.5, 0.25);
        return { pathIndex: replacement.sourcePathIndex,
          samples: coverage.reduce((sum, item) => sum + item.sampleCount, 0),
          beyondHalfMm: coverage.reduce((sum, item) => sum + item.samplesBeyondTolerance, 0),
          maxDistanceMm: Math.max(...coverage.map(item => item.maxSampleDistanceMm)),
        };
      });
      const acceptedSatinChains = [frontArch, rearSteeple].flatMap(replacement =>
        joinContiguousRailSections(replacement.sections).map(section => ({
          id: section.id,
          sourceCoordinateStitches: new ExperimentalRailSatinElement(
            section, replacement.protectedOpenings, '#060606',
          ).digitize(settings).length,
        })));
      const decodedCoverage = [frontArch, rearSteeple].map((replacement, index) =>
        decodedSourceCoverage(
          replacement.sourcePathIndex,
          flattenPath(sourcePaths[replacement.sourcePathIndex].d),
          replacement,
          trial.fittedOpenings[index],
          trial.decoded,
        ));
      const coveredDecodedCoverage = (frontArch.coveredSourcePathIndices ?? []).map(pathIndex =>
        decodedSourceCoverage(
          pathIndex,
          flattenPath(sourcePaths[pathIndex].d), frontArch, trial.fittedOpenings[0], trial.decoded,
        ));
      const baseline = digitizeExperimentalSatinTrial(svg, settings);
      const baselinePes = writePesV6(encode(baseline.plan, { maxJumpLength: 120 }), {
        hoopWidthMm: settings.hoopWidth, hoopHeightMm: settings.hoopHeight,
      });
      const report = {
        warning: 'Research only. Software checks do not establish physical sewability.',
        sourceSha256: createHash('sha256').update(svg).digest('hex'),
        baseline: {
          planDiagnostics: analyzePesStitches(baseline.plan),
          diagnostics: analyzePesStitches(readPes(baselinePes)),
          fragments: baseline.fragments,
          trimLock: baseline.trimLock,
          pesSha256: createHash('sha256').update(baselinePes).digest('hex'),
        },
        railSlice: {
          planDiagnostics: analyzePesStitches(trial.plan),
          replacementPaths: [85, 9],
          sectionIds: [...frontArch.sections, ...rearSteeple.sections].map(section => section.id),
          sourceCoverage,
          decodedCoverage,
          coveredDecodedCoverage,
          acceptedSatinChains,
          fittedOpenings: trial.fittedOpenings,
          diagnostics: trial.pesDiagnostics,
          fragments: trial.fragments,
          strictTrimLock: trial.strictTrimLock,
          strictPesDiagnostics: trial.strictPesDiagnostics,
          strictPesSha256: trial.strictPes ? createHash('sha256').update(trial.strictPes).digest('hex') : undefined,
          pesSha256: createHash('sha256').update(trial.pes).digest('hex'),
        },
      };
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-slice-analysis.pes'), trial.pes);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-slice-plan.json'), JSON.stringify(trial.plan));
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-baseline-analysis.pes'), baselinePes);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-slice-analysis-report.json'), JSON.stringify(report, null, 2));
    }
  });

  it('evaluates the combined authored windows, ledge, arch, and rear steeple in decoded PES', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, expandedTrialReplacements);
    expect(trial.pesDiagnostics.commandCounts.stitches).toBeGreaterThan(100);
    expect(trial.analysisOnly).toBe(true);
    expect(trial.strictTrimLock).toEqual({ accepted: true });
    expect(trial.strictPesDiagnostics?.commandCounts.trims).toBeGreaterThan(0);
    expect(trial.pathOutcomes.some(outcome => outcome.status === 'running-fallback')).toBe(true);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      const sourcePaths = extractPathsWithColors(svg);
      const sourceCoverage = expandedTrialReplacements.flatMap((replacement, replacementIndex) =>
        [replacement.sourcePathIndex, ...(replacement.coveredSourcePathIndices ?? [])].map(pathIndex => {
          const source = flattenPath(sourcePaths[pathIndex].d)
            .map(polyline => polyline.map(point => px(point.x, point.y)));
          const rails = replacement.sections.flatMap(section => [
            section.stations.map(station => station.left),
            section.stations.map(station => station.right),
            section.stations.map(station => ({
              x: (station.left.x + station.right.x) / 2,
              y: (station.left.y + station.right.y) / 2,
            })),
          ]);
          const coverage = auditPolylineCoverage(source, rails, 0.5, 0.25);
          return {
            pathIndex,
            replacementIndex,
            samples: coverage.reduce((sum, item) => sum + item.sampleCount, 0),
            beyondHalfMm: coverage.reduce((sum, item) => sum + item.samplesBeyondTolerance, 0),
            maxDistanceMm: Math.max(...coverage.map(item => item.maxSampleDistanceMm)),
          };
        }));
      const decodedCoverage = expandedTrialReplacements.flatMap((replacement, replacementIndex) =>
        [replacement.sourcePathIndex, ...(replacement.coveredSourcePathIndices ?? [])].map(pathIndex =>
          decodedSourceCoverage(pathIndex, flattenPath(sourcePaths[pathIndex].d), replacement,
            trial.fittedOpenings[replacementIndex], trial.decoded)));
      const report = {
        warning: 'Research only. Software checks do not establish physical sewability.',
        sourceSha256: createHash('sha256').update(svg).digest('hex'),
        railSlice: {
          replacementPaths: expandedTrialReplacements.map(replacement => replacement.sourcePathIndex),
          coveredSourcePaths: expandedTrialReplacements.flatMap(replacement => replacement.coveredSourcePathIndices ?? []),
          sectionIds: expandedTrialReplacements.flatMap(replacement => replacement.sections.map(section => section.id)),
          sourceCoverage,
          decodedCoverage,
          fittedOpenings: trial.fittedOpenings,
          planDiagnostics: analyzePesStitches(trial.plan),
          diagnostics: trial.pesDiagnostics,
          fragments: trial.fragments,
          pathOutcomes: trial.pathOutcomes,
          strictTrimLock: trial.strictTrimLock,
          strictPesDiagnostics: trial.strictPesDiagnostics,
          strictPesSha256: trial.strictPes ? createHash('sha256').update(trial.strictPes).digest('hex') : undefined,
          pesSha256: createHash('sha256').update(trial.pes).digest('hex'),
        },
      };
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-expanded-analysis.pes'), trial.pes);
      if (trial.strictPes) {
        writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-expanded-locked-analysis.pes'), trial.strictPes);
      }
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-expanded-analysis-report.json'), JSON.stringify(report, null, 2));
    }
  });

  it('audits every non-satin source outcome against decoded sewn coverage', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
      expandedTrialReplacements);
    const paths = extractPathsWithColors(svg);
    const { scale, offsetX, offsetY } = trial.fittedRailTransform;
    const sewnSegments = trial.decoded.blocks.flatMap(block => block.stitches.slice(1).flatMap((stitch, index) => {
      const previous = block.stitches[index];
      return stitch.cmd === STITCH && previous.cmd === STITCH ? [[previous, stitch]] : [];
    }));
    const unresolved = trial.pathOutcomes.filter(outcome =>
      outcome.status === 'running-no-column' || outcome.status === 'running-fallback'
      || outcome.status === 'unrepresented');
    const details = unresolved.map(outcome => {
      const source = flattenPath(paths[outcome.pathIndex].d).map(polyline => polyline.map(point => ({
        x: point.x * 130 / 500 * scale + offsetX,
        y: point.y * 130 / 500 * scale + offsetY,
      })));
      const points = source.flat();
      const minX = Math.min(...points.map(point => point.x)) - 2;
      const maxX = Math.max(...points.map(point => point.x)) + 2;
      const minY = Math.min(...points.map(point => point.y)) - 2;
      const maxY = Math.max(...points.map(point => point.y)) + 2;
      const nearby = sewnSegments.filter(([start, end]) =>
        (start.x >= minX && start.x <= maxX && start.y >= minY && start.y <= maxY)
        || (end.x >= minX && end.x <= maxX && end.y >= minY && end.y <= maxY));
      const coverage = nearby.length ? auditPolylineCoverage(source, nearby, 0.5, 0.25) : [];
      return { ...outcome,
        sourceLengthMm: source.reduce((sum, polyline) => sum + polyline.slice(1).reduce((length, end, index) =>
          length + Math.hypot(end.x - polyline[index].x, end.y - polyline[index].y), 0), 0),
        samples: coverage.reduce((sum, item) => sum + item.sampleCount, 0),
        samplesBeyondHalfMm: coverage.reduce((sum, item) => sum + item.samplesBeyondTolerance, 0),
        maxDistanceMm: coverage.length ? Math.max(...coverage.map(item => item.maxSampleDistanceMm)) : null,
        nearbySewnSegments: nearby.length,
      };
    });
    expect(details).toHaveLength(20);
    expect(details.every(detail => detail.samples > 0 && Number.isFinite(detail.sourceLengthMm))).toBe(true);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-exception-coverage-report.json'), JSON.stringify({
        warning: 'Proximity to any decoded sewn segment does not prove that an exception receives satin.',
        sourceSha256: createHash('sha256').update(svg).digest('hex'),
        toleranceMm: 0.5,
        outcomes: details,
      }, null, 2));
    }
  });

  it('checks whether omitted trace fragments match authored rails', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const paths = extractPathsWithColors(svg);
    const omitted = [2, 5, 28, 29, 46, 47, 49, 50, 67, 83, 87, 96, 100, 104, 105, 106];
    const candidates = omitted.map(pathIndex => {
      const source = flattenPath(paths[pathIndex].d)
        .map(polyline => polyline.map(point => px(point.x, point.y)));
      const matches = expandedTrialReplacements.filter(replacement =>
        paths[replacement.sourcePathIndex].color === paths[pathIndex].color).map(replacement => {
        const rails = replacement.sections.flatMap(section => [
          section.stations.map(item => item.left), section.stations.map(item => item.right),
          section.stations.map(item => ({ x: (item.left.x + item.right.x) / 2,
            y: (item.left.y + item.right.y) / 2 })),
        ]);
        const coverage = auditPolylineCoverage(source, rails, 0.5, 0.25);
        return { sourcePathIndex: replacement.sourcePathIndex,
          beyondHalfMm: coverage.reduce((sum, item) => sum + item.samplesBeyondTolerance, 0),
          maxDistanceMm: Math.max(...coverage.map(item => item.maxSampleDistanceMm)) };
      }).sort((a, b) => a.beyondHalfMm - b.beyondHalfMm || a.maxDistanceMm - b.maxDistanceMm);
      return { pathIndex, nearestAuthoredRails: matches.slice(0, 3) };
    });
    expect(candidates).toHaveLength(16);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-omitted-rail-candidates.json'), JSON.stringify({
        warning: 'A nearby rail is only a coverage candidate; it does not prove a clean visual detail.',
        candidates,
      }, null, 2));
    }
  });

  it('evaluates intentional columns for the two measurable omitted corners', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const additions = [frontSteepleCornerFragment, middleFacadeCornerFragment];
    const trial = digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
      [...expandedTrialReplacements, ...additions]);
    const paths = extractPathsWithColors(svg);
    const { scale, offsetX, offsetY } = trial.fittedRailTransform;
    const coverage = additions.map(replacement => {
      const source = flattenPath(paths[replacement.sourcePathIndex].d).map(polyline =>
        polyline.map(point => ({
          x: point.x * 130 / 500 * scale + offsetX,
          y: point.y * 130 / 500 * scale + offsetY,
        })));
      const sewn = trial.decoded.blocks.flatMap(block => block.stitches.slice(1).flatMap((stitch, index) => {
        const previous = block.stitches[index];
        return stitch.cmd === STITCH && previous.cmd === STITCH ? [[previous, stitch]] : [];
      }));
      const result = auditPolylineCoverage(source, sewn, 0.5, 0.25);
      return { pathIndex: replacement.sourcePathIndex,
        samplesBeyondHalfMm: result.reduce((sum, item) => sum + item.samplesBeyondTolerance, 0),
        maxDistanceMm: Math.max(...result.map(item => item.maxSampleDistanceMm)) };
    });
    expect(coverage.every(item => item.samplesBeyondHalfMm === 0)).toBe(true);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-omitted-corners-report.json'), JSON.stringify({
        warning: 'Experimental fragment columns; no claim of physical sewability.',
        coverage, strictTrimLock: trial.strictTrimLock,
        diagnostics: trial.pesDiagnostics, lockedDiagnostics: trial.strictPesDiagnostics,
        fittedOpenings: trial.fittedOpenings,
      }, null, 2));
      if (trial.strictPes) writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-omitted-corners-locked.pes'), trial.strictPes);
    }
  });

  it('keeps all new rear-boundary and omitted-corner columns opt-in with explicit remaining exceptions', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const additions = [rearFacadeSupport, rearFacadeSharedLedge,
      frontSteepleCornerFragment, middleFacadeCornerFragment];
    const trial = digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
      [...expandedTrialReplacements, ...additions]);
    const exceptions = trial.pathOutcomes.filter(outcome =>
      outcome.status === 'running-no-column' || outcome.status === 'running-fallback'
      || outcome.status === 'unrepresented');
    expect(trial.strictTrimLock).toEqual({ accepted: true });
    expect(exceptions).toHaveLength(17);
    for (const pathIndex of [5, 35, 47]) {
      expect(exceptions.some(item => item.pathIndex === pathIndex)).toBe(false);
    }
    const paths = extractPathsWithColors(svg);
    const { scale, offsetX, offsetY } = trial.fittedRailTransform;
    const sewn = trial.decoded.blocks.flatMap(block => block.stitches.slice(1).flatMap((stitch, index) => {
      const previous = block.stitches[index];
      return stitch.cmd === STITCH && previous.cmd === STITCH ? [[previous, stitch]] : [];
    }));
    const coverage = additions.filter(replacement => replacement.sourcePathIndex !== 42)
      .map(replacement => {
        const source = flattenPath(paths[replacement.sourcePathIndex].d).map(polyline =>
          polyline.map(point => ({
            x: point.x * 130 / 500 * scale + offsetX,
            y: point.y * 130 / 500 * scale + offsetY,
          })));
        const result = auditPolylineCoverage(source, sewn, 0.5, 0.25);
        return { pathIndex: replacement.sourcePathIndex,
          samplesBeyondHalfMm: result.reduce((sum, item) => sum + item.samplesBeyondTolerance, 0),
          maxDistanceMm: Math.max(...result.map(item => item.maxSampleDistanceMm)) };
      });
    expect(coverage.every(item => item.samplesBeyondHalfMm === 0)).toBe(true);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-more-complete-locked-analysis.pes'), trial.strictPes!);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-more-complete-report.json'), JSON.stringify({
        warning: 'More complete experimental PES; added columns have routing tradeoffs and do not establish sewability.',
        sourcePathIndices: additions.map(item => item.sourcePathIndex),
        exceptions, coverage, fittedOpenings: trial.fittedOpenings,
        diagnostics: trial.pesDiagnostics, lockedDiagnostics: trial.strictPesDiagnostics,
      }, null, 2));
    }
  });

  it('evaluates narrow columns for all three tiny running fallbacks', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
      [...expandedTrialReplacements, ...tinyRunningCornerCandidates]);
    expect(trial.strictTrimLock).toEqual({ accepted: true });
    const remaining = trial.pathOutcomes.filter(outcome => outcome.status === 'running-fallback');
    expect(remaining.some(outcome => [51, 57, 74].includes(outcome.pathIndex))).toBe(false);
    const paths = extractPathsWithColors(svg);
    const { scale, offsetX, offsetY } = trial.fittedRailTransform;
    const sewn = trial.decoded.blocks.flatMap(block => block.stitches.slice(1).flatMap((stitch, index) => {
      const previous = block.stitches[index];
      return stitch.cmd === STITCH && previous.cmd === STITCH ? [[previous, stitch]] : [];
    }));
    const coverage = tinyRunningCornerCandidates.map(replacement => {
      const source = flattenPath(paths[replacement.sourcePathIndex].d).map(polyline =>
        polyline.map(point => ({
          x: point.x * 130 / 500 * scale + offsetX,
          y: point.y * 130 / 500 * scale + offsetY,
        })));
      const result = auditPolylineCoverage(source, sewn, 0.5, 0.25);
      return { pathIndex: replacement.sourcePathIndex,
        samplesBeyondHalfMm: result.reduce((sum, item) => sum + item.samplesBeyondTolerance, 0),
        maxDistanceMm: Math.max(...result.map(item => item.maxSampleDistanceMm)) };
    });
    expect(coverage.every(item => item.samplesBeyondHalfMm === 0)).toBe(true);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-tiny-running-corners-report.json'), JSON.stringify({
        warning: 'Experimental tiny-column trial; software checks do not establish sewability.',
        coverage, remaining, fittedOpenings: trial.fittedOpenings,
        diagnostics: trial.pesDiagnostics, lockedDiagnostics: trial.strictPesDiagnostics,
      }, null, 2));
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-tiny-running-corners-locked.pes'), trial.strictPes!);
    }
  });

  it('reports every remaining omission in the most complete opt-in rail trial', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const additions = [rearFacadeSupport, rearFacadeSharedLedge,
      frontSteepleCornerFragment, middleFacadeCornerFragment, ...tinyRunningCornerCandidates];
    const trial = digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
      [...expandedTrialReplacements, ...additions]);
    const exceptions = trial.pathOutcomes.filter(outcome =>
      outcome.status === 'running-no-column' || outcome.status === 'running-fallback'
      || outcome.status === 'unrepresented');
    expect(trial.strictTrimLock).toEqual({ accepted: true });
    expect(exceptions).toHaveLength(14);
    expect(exceptions.every(outcome => outcome.status === 'unrepresented')).toBe(true);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-all-authored-locked-analysis.pes'), trial.strictPes!);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-all-authored-report.json'), JSON.stringify({
        warning: 'Most complete experimental trial; 14 omitted fragments remain and physical sewability is unknown.',
        addedSourcePathIndices: additions.map(item => item.sourcePathIndex),
        exceptions, fittedOpenings: trial.fittedOpenings,
        diagnostics: trial.pesDiagnostics, lockedDiagnostics: trial.strictPesDiagnostics,
        jumpTopology: auditRailJumpTopology(trial, [...expandedTrialReplacements, ...additions]),
      }, null, 2));
    }
  });

  it('tests a continuous rear support chain around the shared panel', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const additions = [rearFacadeSupport, rearFacadeSharedLedge,
      frontSteepleCornerFragment, middleFacadeCornerFragment, ...tinyRunningCornerCandidates];
    const chained = rearFacadeSupport.sections.slice(1, 6).reduce(
      (current, section) => joinRailSectionsAtSharedCenter(current, section),
      rearFacadeSupport.sections[0],
    );
    const connectedSupport = { ...rearFacadeSupport,
      sections: [chained, ...rearFacadeSupport.sections.slice(6)] };
    let rejection: string | undefined;
    try {
      digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
        [...expandedTrialReplacements, connectedSupport, ...additions.slice(1)]);
    } catch (error) {
      rejection = error instanceof Error ? error.message : String(error);
    }
    expect(rejection).toMatch(/closes protected opening rear-facade-support-panel/);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-support-chain-rejection.json'), JSON.stringify({
        warning: 'The continuous chain crosses the protected panel and is rejected.',
        sectionIds: chained.id, rejection,
      }, null, 2));
    }
  });

  (process.env.LINDON_RAIL_SEARCH === '1' ? it : it.skip)('probes each shared rear-support corner and rail phase', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const additions = [rearFacadeSupport, rearFacadeSharedLedge,
      frontSteepleCornerFragment, middleFacadeCornerFragment, ...tinyRunningCornerCandidates];
    const baseline = digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
      [...expandedTrialReplacements, ...additions]);
    const attempts = rearFacadeSupport.sections.slice(0, 5).flatMap((first, sectionIndex) =>
      [false, true].map(swapRailSides => {
        const second = rearFacadeSupport.sections[sectionIndex + 1];
        const phased = swapRailSides ? { ...second,
          stations: second.stations.map(item => ({ left: item.right, right: item.left })) } : second;
        const joined = joinRailSectionsAtSharedCenter(first, phased);
        const connectedSupport = { ...rearFacadeSupport,
          sections: rearFacadeSupport.sections.flatMap((section, index) =>
            index === sectionIndex ? [joined] : index === sectionIndex + 1 ? [] : [section]) };
        try {
          const trial = digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
            [...expandedTrialReplacements, connectedSupport, ...additions.slice(1)]);
          return { from: first.id, to: second.id, swapRailSides,
            quality: railRouteQualityFromTrial(trial, 0) };
        } catch (error) {
          return { from: first.id, to: second.id, swapRailSides,
            rejection: error instanceof Error ? error.message : String(error) };
        }
      }));
    expect(attempts).toHaveLength(10);
    writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-support-corner-search.json'), JSON.stringify({
      warning: 'Research-only one-junction search; source coverage of each accepted candidate needs a decoded audit.',
      baseline: railRouteQualityFromTrial(baseline, 0), attempts,
    }, null, 2));
  });

  it('tests a shared rear-tower to façade-support rail junction', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const additions = [rearFacadeSupport, rearFacadeSharedLedge,
      frontSteepleCornerFragment, middleFacadeCornerFragment, ...tinyRunningCornerCandidates];
    const fixed = digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
      [...expandedTrialReplacements, ...additions]);
    const towerOuter = rearTower.sections.find(section => section.id === 'rear-tower-left-outer')!;
    const supportRoof = rearFacadeSupport.sections[0];
    const joined = joinRailSectionsAtSharedCenter(towerOuter, supportRoof);
    const merged: ExperimentalRailReplacement = {
      ...rearTower,
      coveredSourcePathIndices: [...(rearTower.coveredSourcePathIndices ?? []), rearFacadeSupport.sourcePathIndex],
      sections: [...rearTower.sections.map(section => section === towerOuter ? joined : section),
        ...rearFacadeSupport.sections.slice(1)],
      protectedOpenings: [...rearTower.protectedOpenings, ...rearFacadeSupport.protectedOpenings],
    };
    const replacements = expandedTrialReplacements.map(replacement =>
      replacement === rearTower ? merged : replacement);
    const connected = digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
      [...replacements, ...additions.slice(1)]);
    expect(connected.strictTrimLock).toEqual({ accepted: true });
    const paths = extractPathsWithColors(svg);
    const supportOpening = connected.fittedOpenings.find(item => item.id === 'rear-facade-support-panel')!;
    const supportCoverage = decodedSourceCoverage(35, flattenPath(paths[35].d), rearFacadeSupport,
      supportOpening, connected.decoded);
    expect(supportCoverage.beyondHalfMm).toBe(0);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-cross-path-junction-locked.pes'), connected.strictPes!);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-cross-path-junction-report.json'), JSON.stringify({
        warning: 'Experimental cross-path junction; software checks do not establish sewability.',
        junction: { from: towerOuter.id, to: supportRoof.id }, supportCoverage,
        fittedOpenings: connected.fittedOpenings,
        fixed: { diagnostics: fixed.pesDiagnostics, locked: fixed.strictPesDiagnostics },
        connected: { diagnostics: connected.pesDiagnostics, locked: connected.strictPesDiagnostics },
      }, null, 2));
    }
  });

  it('autoroutes the same-color rear tower and support junction after decoding', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const additions = [rearFacadeSupport, rearFacadeSharedLedge,
      frontSteepleCornerFragment, middleFacadeCornerFragment, ...tinyRunningCornerCandidates];
    const { route, trial } = autorouteExperimentalRailTrial(svg,
      { ...settings, trimJumpDistanceMm: 4 }, [...expandedTrialReplacements, ...additions], {
        sourcePathIndices: [rearTower.sourcePathIndex, rearFacadeSupport.sourcePathIndex],
        allowCrossPathJunctions: true,
        crossPathOnly: true,
        maxJunctionGapMm: 0.001,
        maxEvaluations: 4,
        maxAcceptedJunctions: 1,
      });
    expect(route.accepted).toHaveLength(1);
    expect(route.accepted[0].junction.toSourcePathIndex).toBeDefined();
    expect(route.quality.jumps).toBeLessThan(route.baseline.jumps);
    expect(route.quality.sourceSamplesBeyondHalfMm).toBe(0);
    expect(route.quality.trims).toBeLessThanOrEqual(route.baseline.trims);
    expect(route.quality.lockedRepeatedSegments).toBeLessThanOrEqual(route.baseline.lockedRepeatedSegments);
    const zeroJumpTrial = digitizeExperimentalRailTrial(svg,
      { ...settings, trimJumpDistanceMm: 4 }, route.replacements,
      { experimentalElideZeroDistanceJumps: true });
    expect(zeroJumpTrial.strictTrimLock).toEqual({ accepted: true });
    const zeroQuality = railRouteQualityFromTrial(zeroJumpTrial, 0);
    expect(zeroQuality.jumps).toBe(route.quality.jumps - 5);
    expect(zeroQuality.trims).toBe(route.quality.trims);
    expect(zeroQuality.lockedStitches).toBe(route.quality.lockedStitches);
    expect(zeroQuality.lockedRepeatedSegments).toBe(route.quality.lockedRepeatedSegments);
    expect(zeroQuality.lockedPeakPenetrationsPerSquareMm)
      .toBe(route.quality.lockedPeakPenetrationsPerSquareMm);
    const lockedBefore = readPes(trial.strictPes!);
    const lockedAfter = readPes(zeroJumpTrial.strictPes!);
    const withoutCoincidentJumps = lockedBefore.blocks.map(block => block.stitches.filter((stitch, index, stitches) => {
      const previous = stitches[index - 1];
      return !(stitch.cmd === JUMP && previous?.cmd === STITCH
        && stitch.x === previous.x && stitch.y === previous.y);
    }));
    expect(withoutCoincidentJumps).toEqual(lockedAfter.blocks.map(block => block.stitches));
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-cross-path-autorouted-locked.pes'), trial.strictPes!);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-cross-path-autorouted-report.json'), JSON.stringify({
        warning: 'Experimental same-color cross-path autoroute; software checks do not establish sewability.',
        railSlice: { fittedOpenings: trial.fittedOpenings, ...route },
      }, null, 2));
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-cross-path-zero-jump-locked.pes'),
        zeroJumpTrial.strictPes!);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-cross-path-zero-jump-report.json'), JSON.stringify({
        warning: 'Opt-in exact-grid zero-jump experiment; command reduction alone does not establish quality.',
        fittedOpenings: zeroJumpTrial.fittedOpenings,
        baseline: route.quality,
        zeroJump: zeroQuality,
        diagnostics: zeroJumpTrial.pesDiagnostics,
        lockedDiagnostics: zeroJumpTrial.strictPesDiagnostics,
      }, null, 2));
    }
  });

  (process.env.LINDON_RAIL_SEARCH === '1' ? it : it.skip)('chains measured cross-path and front-tower autoroutes', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const additions = [rearFacadeSupport, rearFacadeSharedLedge,
      frontSteepleCornerFragment, middleFacadeCornerFragment, ...tinyRunningCornerCandidates];
    const routingSettings = { ...settings, trimJumpDistanceMm: 4 };
    const cross = autorouteExperimentalRailTrial(svg, routingSettings,
      [...expandedTrialReplacements, ...additions], {
        sourcePathIndices: [rearTower.sourcePathIndex, rearFacadeSupport.sourcePathIndex],
        allowCrossPathJunctions: true, crossPathOnly: true,
        maxJunctionGapMm: 0.001, maxEvaluations: 4, maxAcceptedJunctions: 1,
      });
    const front = autorouteExperimentalRailTrial(svg, routingSettings, cross.route.replacements, {
      sourcePathIndices: [frontTower.sourcePathIndex],
      maxJunctionGapMm: 0.001, maxEvaluations: 8,
      maxEvaluationsPerRound: 4, maxAcceptedJunctions: 2,
    });
    expect(cross.route.accepted).toHaveLength(1);
    expect(front.route.quality.jumps).toBeLessThanOrEqual(cross.route.quality.jumps);
    expect(front.route.quality.sourceSamplesBeyondHalfMm).toBe(0);
    expect(front.route.quality.lockedRepeatedSegments)
      .toBeLessThanOrEqual(cross.route.quality.lockedRepeatedSegments);
    writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-all-authored-autorouted-locked.pes'),
      front.trial.strictPes!);
    writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-all-authored-autorouted-report.json'), JSON.stringify({
      warning: 'Bounded opt-in routing of the most complete PES; software checks do not establish sewability.',
      fittedOpenings: front.trial.fittedOpenings,
      baseline: cross.route.baseline,
      crossPath: { quality: cross.route.quality, accepted: cross.route.accepted,
        rejected: cross.route.rejected, evaluations: cross.route.evaluations },
      frontTower: { quality: front.route.quality, accepted: front.route.accepted,
        rejected: front.route.rejected, evaluations: front.route.evaluations },
    }, null, 2));
  });

  (process.env.LINDON_RAIL_SEARCH === '1' ? it : it.skip)('probes rear-support corners after the cross-path route', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const additions = [rearFacadeSupport, rearFacadeSharedLedge,
      frontSteepleCornerFragment, middleFacadeCornerFragment, ...tinyRunningCornerCandidates];
    const routingSettings = { ...settings, trimJumpDistanceMm: 4 };
    const cross = autorouteExperimentalRailTrial(svg, routingSettings,
      [...expandedTrialReplacements, ...additions], {
        sourcePathIndices: [rearTower.sourcePathIndex, rearFacadeSupport.sourcePathIndex],
        allowCrossPathJunctions: true, crossPathOnly: true,
        maxJunctionGapMm: 0.001, maxEvaluations: 4, maxAcceptedJunctions: 1,
      });
    const support = cross.route.replacements.find(item => item.sourcePathIndex === 35)!;
    const attempts = [1, 2, 3, 4].flatMap(sectionIndex => [false, true].map(swapRailSides => {
      const firstId = rearFacadeSupport.sections[sectionIndex].id;
      const secondId = rearFacadeSupport.sections[sectionIndex + 1].id;
      const first = support.sections.find(item => item.id === firstId)!;
      const second = support.sections.find(item => item.id === secondId)!;
      const phased = swapRailSides ? { ...second,
        stations: second.stations.map(item => ({ left: item.right, right: item.left })) } : second;
      const joined = joinRailSectionsAtSharedCenter(first, phased);
      const connectedSupport = { ...support, sections: support.sections.flatMap(section =>
        section === first ? [joined] : section === second ? [] : [section]) };
      const replacements = cross.route.replacements.map(item => item === support ? connectedSupport : item);
      try {
        const trial = digitizeExperimentalRailTrial(svg, routingSettings, replacements);
        return { from: firstId, to: secondId, swapRailSides,
          quality: railRouteQualityFromTrial(trial, 0) };
      } catch (error) {
        return { from: firstId, to: secondId, swapRailSides,
          rejection: error instanceof Error ? error.message : String(error) };
      }
    }));
    expect(attempts).toHaveLength(8);
    writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-cross-path-support-corner-search.json'), JSON.stringify({
      warning: 'Research-only one-junction search after cross-path routing; selected geometry needs full decoded coverage.',
      baseline: cross.route.quality, attempts,
    }, null, 2));
  });

  it('checks combined front-tower and rear-support junctions in the complete trial', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const additions = [rearFacadeSupport, rearFacadeSharedLedge,
      frontSteepleCornerFragment, middleFacadeCornerFragment, ...tinyRunningCornerCandidates];
    const baseline = digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
      [...expandedTrialReplacements, ...additions]);
    const base = frontTower.sections.find(section => section.id === 'front-tower-left-base')!;
    const inner = frontTower.sections.find(section => section.id === 'front-tower-left-inner')!;
    const cap = frontTower.sections.find(section => section.id === 'front-tower-window-cap')!;
    const phasedCap = { ...cap, stations: cap.stations.map(item => ({ left: item.right, right: item.left })) };
    const frontChain = joinRailSectionsAtSharedCenter(
      joinRailSectionsAtSharedCenter(base, inner, false, true), phasedCap);
    const connectedFront = { ...frontTower,
      sections: frontTower.sections.flatMap(section => section === base ? [frontChain]
        : [inner, cap].includes(section) ? [] : [section]) };
    const supportUpper = joinRailSectionsAtSharedCenter(
      joinRailSectionsAtSharedCenter(rearFacadeSupport.sections[1], rearFacadeSupport.sections[2]),
      rearFacadeSupport.sections[3]);
    const supportLower = joinRailSectionsAtSharedCenter(
      rearFacadeSupport.sections[4], rearFacadeSupport.sections[5]);
    const towerOuter = rearTower.sections.find(section => section.id === 'rear-tower-left-outer')!;
    const towerSupport = joinRailSectionsAtSharedCenter(towerOuter, rearFacadeSupport.sections[0]);
    const mergedRear: ExperimentalRailReplacement = {
      ...rearTower,
      coveredSourcePathIndices: [...(rearTower.coveredSourcePathIndices ?? []), 35],
      sections: [...rearTower.sections.map(section => section === towerOuter ? towerSupport : section),
        supportUpper, supportLower, rearFacadeSupport.sections[6]],
      protectedOpenings: [...rearTower.protectedOpenings, ...rearFacadeSupport.protectedOpenings],
    };
    const replacements = [...expandedTrialReplacements.map(replacement =>
      replacement === rearTower ? mergedRear : replacement === frontTower ? connectedFront : replacement),
    ...additions.slice(1)];
    const { route, trial } = autorouteExperimentalRailTrial(svg,
      { ...settings, trimJumpDistanceMm: 4 }, replacements,
      { sourcePathIndices: [], maxEvaluations: 1 });
    expect(route.quality.sourceSamplesBeyondHalfMm).toBe(0);
    expect(route.quality.protectedOpeningCrossings).toBe(0);
    expect(route.quality.jumps).toBeLessThan(baseline.pesDiagnostics.commandCounts.jumps);
    expect(trial.strictTrimLock).toEqual({ accepted: true });
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-combined-junctions-locked.pes'), trial.strictPes!);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-combined-junctions-report.json'), JSON.stringify({
        warning: 'Experimental complete-design junction trial; software checks do not establish sewability.',
        junctions: [frontChain.id, supportUpper.id, supportLower.id, towerSupport.id],
        baseline: { diagnostics: baseline.pesDiagnostics, locked: baseline.strictPesDiagnostics },
        routed: route.quality, fittedOpenings: trial.fittedOpenings,
      }, null, 2));
    }
  });

  it('reports the size tradeoff and rejects an unredigitized 180 mm candidate', () => {
    const sourceSvg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const largerSvg = sourceSvg.replace('width="130.00mm"', 'width="180.00mm"')
      .replace('height="130.00mm"', 'height="180.00mm"');
    expect(largerSvg).not.toEqual(sourceSvg);
    const largerReplacements = expandedTrialReplacements.map(replacement => scaleReplacement(replacement, 180 / 130));
    const largerSettings = { ...settings, hoopWidth: 180, hoopHeight: 220 };
    const sourcePaths = extractPathsWithColors(largerSvg);
    const sourceCoverage = largerReplacements.flatMap(replacement =>
      [replacement.sourcePathIndex, ...(replacement.coveredSourcePathIndices ?? [])].map(pathIndex => {
        const source = flattenPath(sourcePaths[pathIndex].d)
          .map(polyline => polyline.map(point => ({ x: point.x * 180 / 500, y: point.y * 180 / 500 })));
        const rails = replacement.sections.flatMap(section => [
          section.stations.map(item => item.left),
          section.stations.map(item => item.right),
          section.stations.map(item => ({
            x: (item.left.x + item.right.x) / 2,
            y: (item.left.y + item.right.y) / 2,
          })),
        ]);
        const coverage = auditPolylineCoverage(source, rails, 0.5, 0.25);
        return {
          pathIndex,
          beyondHalfMm: coverage.reduce((sum, item) => sum + item.samplesBeyondTolerance, 0),
          maxDistanceMm: Math.max(...coverage.map(item => item.maxSampleDistanceMm)),
        };
      }));
    expect(sourceCoverage.some(result => result.beyondHalfMm > 0)).toBe(true);
    expect(() => digitizeExperimentalRailTrial(largerSvg, largerSettings, largerReplacements))
      .toThrow(/leaves \d+ source samples beyond 0.5 mm/);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      const openings = expandedTrialReplacements.flatMap(replacement => replacement.protectedOpenings.map(opening => {
        const topWidth130Mm = opening.polygon[1].x - opening.polygon[0].x;
        return {
          id: opening.id,
          topWidth130Mm,
          projectedTopWidth180Mm: topWidth130Mm * 180 / 130,
          canvasForHalfMmTopWidth: 130 * 0.5 / topWidth130Mm,
          canvasForEightTenthsMmTopWidth: 130 * 0.8 / topWidth130Mm,
        };
      }));
      const report = {
        warning: 'Geometric projection only. No 180 mm PES was generated because the fixed 0.5 mm source-coverage gate rejected scaled rails. Width targets are comparison values, not physical sewability thresholds.',
        canvasMmCompared: [130, 180],
        largerHoop: { widthMm: 180, heightMm: 220 },
        sourceSha256: createHash('sha256').update(largerSvg).digest('hex'),
        openings,
        scaledSourceCoverage: sourceCoverage,
      };
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-size-comparison.json'), JSON.stringify(report, null, 2));
    }
  });

  it('compares trimmed routing thresholds after decoding protected openings', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const results = [3, 4, 6].map(trimJumpDistanceMm => {
      const trial = digitizeExperimentalRailTrial(svg,
        { ...settings, trimJumpDistanceMm }, expandedTrialReplacements);
      if (process.env.LINDON_RAIL_REPORT === '1' && trimJumpDistanceMm === 4) {
        writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-4mm-analysis.pes'), trial.pes);
        if (trial.strictPes) {
          writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-4mm-locked-analysis.pes'), trial.strictPes);
        }
        writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-4mm-analysis-report.json'), JSON.stringify({
          warning: 'Research routing candidate only; no sewability claim.',
          railSlice: {
            fittedOpenings: trial.fittedOpenings,
            diagnostics: trial.pesDiagnostics,
            strictTrimLock: trial.strictTrimLock,
            strictPesDiagnostics: trial.strictPesDiagnostics,
          },
        }, null, 2));
      }
      const travels: number[] = [];
      let previous = { x: 0, y: 0 };
      let hasSewn = false;
      let trimmedSinceSew = false;
      for (const block of trial.decoded.blocks) {
        for (const stitch of block.stitches) {
          if (stitch.cmd === STITCH) {
            hasSewn = true;
            trimmedSinceSew = false;
          } else if (stitch.cmd === TRIM) {
            trimmedSinceSew = true;
          } else if (stitch.cmd === JUMP && hasSewn && !trimmedSinceSew) {
            travels.push(Math.hypot(stitch.x - previous.x, stitch.y - previous.y));
          }
          previous = stitch;
        }
      }
      return {
        trimJumpDistanceMm,
        strictTrimLock: trial.strictTrimLock,
        unlocked: trial.pesDiagnostics,
        locked: trial.strictPesDiagnostics,
        untrimmedJumpCount: travels.length,
        maxUntrimmedJumpMm: Math.max(0, ...travels),
      };
    });
    expect(results.every(result => result.strictTrimLock.accepted)).toBe(true);
    expect(results[1].unlocked.commandCounts.trims).toBeLessThanOrEqual(results[0].unlocked.commandCounts.trims);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-routing-comparison.json'), JSON.stringify({
        warning: 'Research only. Longer untrimmed jumps can snag and require Karen review.',
        results,
      }, null, 2));
    }
  });

  it('compares opposite-end satin entry against fixed-entry routing in decoded PES', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const routingSettings = { ...settings, trimJumpDistanceMm: 4 };
    const fixed = digitizeExperimentalRailTrial(svg, routingSettings, expandedTrialReplacements);
    const reversible = digitizeExperimentalRailTrial(svg, routingSettings, expandedTrialReplacements,
      { experimentalRailReverseRouting: true });
    expect(reversible.fittedOpenings.map(opening => opening.id))
      .toEqual(fixed.fittedOpenings.map(opening => opening.id));
    expect(reversible.strictTrimLock).toEqual({ accepted: true });
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-jump-ledger.json'), JSON.stringify({
        warning: 'Decoded-needle-path topology only; endpoint matches require geometric review.',
        fixed: auditRailJumpTopology(fixed),
      }, null, 2));
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-reversible-analysis.pes'), reversible.pes);
      if (reversible.strictPes) writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-reversible-locked-analysis.pes'), reversible.strictPes);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-reversible-analysis-report.json'), JSON.stringify({
        warning: 'Research-only entry-order comparison; physical sewability is untested.',
        railSlice: {
          fittedOpenings: reversible.fittedOpenings,
          fixed: { diagnostics: fixed.pesDiagnostics, locked: fixed.strictPesDiagnostics,
            decodedJumpDistanceMm: decodedJumpDistance(fixed.decoded) },
          reversible: { diagnostics: reversible.pesDiagnostics, locked: reversible.strictPesDiagnostics,
            decodedJumpDistanceMm: decodedJumpDistance(reversible.decoded) },
        },
      }, null, 2));
    }
  });

  it('tests a shared underlay path around the front-tower window', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const baseSection = frontTower.sections.find(section => section.id === 'front-tower-left-base')!;
    const innerSection = frontTower.sections.find(section => section.id === 'front-tower-left-inner')!;
    const capSection = frontTower.sections.find(section => section.id === 'front-tower-window-cap')!;
    const phasedCap = { ...capSection, stations: capSection.stations.map(item => ({
      left: item.right, right: item.left,
    })) };
    const joined = joinRailSectionsAtSharedCenter(
      joinRailSectionsAtSharedCenter(baseSection, innerSection, false, true), phasedCap,
    );
    const connectedTower: ExperimentalRailReplacement = {
      ...frontTower,
      sections: frontTower.sections.flatMap(section => section === baseSection ? [joined]
        : [innerSection, capSection].includes(section) ? [] : [section]),
    };
    const replacements = expandedTrialReplacements.map(replacement =>
      replacement === frontTower ? connectedTower : replacement);
    const routingSettings = { ...settings, trimJumpDistanceMm: 4 };
    const fixed = digitizeExperimentalRailTrial(svg, routingSettings, expandedTrialReplacements);
    const connected = digitizeExperimentalRailTrial(svg, routingSettings, replacements);
    expect(connected.strictTrimLock).toEqual({ accepted: true });
    expect(connected.pesDiagnostics.commandCounts.jumps).toBeLessThan(fixed.pesDiagnostics.commandCounts.jumps);
    expect(connected.strictPesDiagnostics!.needlePenetrationsPerSquareMm.max)
      .toBeLessThanOrEqual(fixed.strictPesDiagnostics!.needlePenetrationsPerSquareMm.max);
    const paths = extractPathsWithColors(svg);
    const coverage = [connectedTower.sourcePathIndex, ...(connectedTower.coveredSourcePathIndices ?? [])]
      .map(pathIndex => decodedSourceCoverage(pathIndex, flattenPath(paths[pathIndex].d), connectedTower,
        connected.fittedOpenings[expandedTrialReplacements.indexOf(frontTower)], connected.decoded));
    expect(coverage.every(item => item.beyondHalfMm === 0)).toBe(true);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-front-tower-graph-analysis.pes'), connected.pes);
      if (connected.strictPes) writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-front-tower-graph-locked-analysis.pes'), connected.strictPes);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-front-tower-graph-report.json'), JSON.stringify({
        warning: 'Single-junction graph routing candidate; decoded geometry does not establish sewability.',
        junctions: [
          { from: baseSection.id, to: innerSection.id, reverseTo: true },
          { from: innerSection.id, to: capSection.id, swapToRailSides: true },
        ],
        railSlice: { fittedOpenings: connected.fittedOpenings,
          fixed: { diagnostics: fixed.pesDiagnostics, locked: fixed.strictPesDiagnostics,
            decodedJumpDistanceMm: decodedJumpDistance(fixed.decoded) },
          connected: { diagnostics: connected.pesDiagnostics, locked: connected.strictPesDiagnostics,
            decodedCoverage: coverage, decodedJumpDistanceMm: decodedJumpDistance(connected.decoded) } },
      }, null, 2));
    }
  });

  it('tests an exact shared corner on the rear tower', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const shoulder = rearTower.sections.find(section => section.id === 'rear-tower-right-shoulder')!;
    const middleReturn = rearTower.sections.find(section => section.id === 'rear-tower-right-middle-return')!;
    const joined = joinRailSectionsAtSharedCenter(shoulder, middleReturn);
    const connectedTower: ExperimentalRailReplacement = {
      ...rearTower,
      sections: rearTower.sections.flatMap(section => section === shoulder ? [joined]
        : section === middleReturn ? [] : [section]),
    };
    const replacements = expandedTrialReplacements.map(replacement =>
      replacement === rearTower ? connectedTower : replacement);
    const routingSettings = { ...settings, trimJumpDistanceMm: 4 };
    const fixed = digitizeExperimentalRailTrial(svg, routingSettings, expandedTrialReplacements);
    const connected = digitizeExperimentalRailTrial(svg, routingSettings, replacements);
    const paths = extractPathsWithColors(svg);
    const coverage = [connectedTower.sourcePathIndex, ...(connectedTower.coveredSourcePathIndices ?? [])]
      .map(pathIndex => decodedSourceCoverage(pathIndex, flattenPath(paths[pathIndex].d), connectedTower,
        connected.fittedOpenings[expandedTrialReplacements.indexOf(rearTower)], connected.decoded));
    expect(coverage.every(item => item.beyondHalfMm === 0)).toBe(true);
    expect(connected.strictTrimLock).toEqual({ accepted: true });
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-rear-tower-graph-analysis.pes'), connected.pes);
      if (connected.strictPes) writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-rear-tower-graph-locked-analysis.pes'), connected.strictPes);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-rear-tower-graph-report.json'), JSON.stringify({
        warning: 'Rear-tower graph routing candidate; decoded geometry does not establish sewability.',
        junction: { from: shoulder.id, to: middleReturn.id },
        railSlice: { fittedOpenings: connected.fittedOpenings,
          fixed: { diagnostics: fixed.pesDiagnostics, locked: fixed.strictPesDiagnostics,
            decodedJumpDistanceMm: decodedJumpDistance(fixed.decoded) },
          connected: { diagnostics: connected.pesDiagnostics, locked: connected.strictPesDiagnostics,
            decodedCoverage: coverage, decodedJumpDistanceMm: decodedJumpDistance(connected.decoded) } },
      }, null, 2));
    }
  });

  it('bounds automatic rail-junction search by decoded PES quality', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const routingSettings = { ...settings, trimJumpDistanceMm: 4 };
    const { route: routed, trial } = autorouteExperimentalRailTrial(svg, routingSettings, expandedTrialReplacements, {
      sourcePathIndices: [frontTower.sourcePathIndex],
      maxJunctionGapMm: 0.001,
      maxEvaluations: 8,
      maxEvaluationsPerRound: 4,
      maxAcceptedJunctions: 2,
    });
    expect(routed.quality.jumps).toBeLessThan(routed.baseline.jumps);
    expect(routed.quality.lockedPeakPenetrationsPerSquareMm)
      .toBeLessThanOrEqual(routed.baseline.lockedPeakPenetrationsPerSquareMm);
    expect(routed.quality.lockedRepeatedSegments)
      .toBeLessThanOrEqual(routed.baseline.lockedRepeatedSegments);
    expect(routed.quality.sourceSamplesBeyondHalfMm).toBe(0);
    const routedTower = routed.replacements.find(replacement =>
      replacement.sourcePathIndex === frontTower.sourcePathIndex)!;
    const sample = buildExperimentalRailSample(svg, [routedTower]);
    const sampleTrial = digitizeExperimentalRailTrial(sample.svg, routingSettings,
      sample.replacements, { fitToHoop: false });
    const samplePaths = extractPathsWithColors(sample.svg);
    const sampleCoverage = [sample.replacements[0].sourcePathIndex,
      ...(sample.replacements[0].coveredSourcePathIndices ?? [])].map(pathIndex =>
      decodedSourceCoverage(pathIndex, flattenPath(samplePaths[pathIndex].d), sample.replacements[0],
        sampleTrial.fittedOpenings[0], sampleTrial.decoded));
    expect(sampleTrial.fittedRailTransform).toEqual({ scale: 1, offsetX: 0, offsetY: 0 });
    expect(sampleTrial.strictTrimLock).toEqual({ accepted: true });
    expect(sampleCoverage.every(item => item.beyondHalfMm === 0)).toBe(true);
    expect(sampleTrial.decoded.blocks.flatMap(block => block.stitches).every(stitch =>
      stitch.x >= 0 && stitch.x <= settings.hoopWidth && stitch.y >= 0 && stitch.y <= settings.hoopHeight)).toBe(true);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-autorouted-analysis.pes'), trial.pes);
      if (trial.strictPes) writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-autorouted-locked-analysis.pes'), trial.strictPes);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-autorouted-report.json'), JSON.stringify({
        warning: 'Bounded experimental autoroute; software checks do not establish sewability.',
        railSlice: { fittedOpenings: trial.fittedOpenings, ...routed },
      }, null, 2));
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-front-tower-sample-locked.pes'), sampleTrial.strictPes!);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-front-tower-sample.svg'), sample.svg);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-front-tower-sample-report.json'), JSON.stringify({
        warning: 'Experimental isolated sample at unchanged source scale; a decoded PES is not a sewability approval.',
        sourcePathIndices: sample.sourcePathIndices,
        junctions: routed.accepted.map(item => item.junction),
        fittedRailTransform: sampleTrial.fittedRailTransform,
        coverage: sampleCoverage, diagnostics: sampleTrial.pesDiagnostics,
        lockedDiagnostics: sampleTrial.strictPesDiagnostics,
        protectedOpenings: sampleTrial.fittedOpenings,
        pesSha256: createHash('sha256').update(sampleTrial.strictPes!).digest('hex'),
      }, null, 2));
    }
  });

  it('reports rear-tower autoroute candidates without accepting quality regressions', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const routingSettings = { ...settings, trimJumpDistanceMm: 4 };
    const { route, trial } = autorouteExperimentalRailTrial(svg, routingSettings, expandedTrialReplacements, {
      sourcePathIndices: [rearTower.sourcePathIndex],
      maxJunctionGapMm: 0.001,
      maxEvaluations: 4,
      maxAcceptedJunctions: 1,
    });
    expect(route.quality.trims).toBeLessThanOrEqual(route.baseline.trims);
    expect(route.quality.lockedRepeatedSegments).toBeLessThanOrEqual(route.baseline.lockedRepeatedSegments);
    expect(route.quality.sourceSamplesBeyondHalfMm).toBe(0);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rail-rear-tower-autoroute-report.json'), JSON.stringify({
        warning: 'Bounded rear-tower research search; geometric tests do not establish sewability.',
        railSlice: { fittedOpenings: trial.fittedOpenings, ...route },
      }, null, 2));
    }
  });

  it('evaluates both real rear-window boundaries against their shared counter', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, [rearLeftWindow]);
    expect(trial.fittedOpenings.map(opening => opening.id)).toEqual(['rear-left-window-counter']);
    expect(trial.pesDiagnostics.commandCounts.stitches).toBeGreaterThan(100);
  });

  it('covers the front steeple outline while retaining its counter in decoded PES', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, [frontSteeple]);
    expect(trial.fittedOpenings.map(opening => opening.id)).toEqual(['front-steeple-spire-counter']);
  });

  it('segments the front tower around its window counter', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, [frontTower]);
    expect(trial.fittedOpenings.map(opening => opening.id)).toEqual(['front-tower-window-counter']);
  });

  it('rejects the rear façade support candidate when the shared panel closes on the PES grid', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    let rejection: string | undefined;
    try {
      digitizeExperimentalRailTrial(svg, settings, [rearFacadeSupport]);
    } catch (error) {
      rejection = error instanceof Error ? error.message : String(error);
    }
    expect(rejection).toMatch(/closes protected opening rear-facade-support-panel after fitting and grid rounding/);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      const unmasked = digitizeExperimentalRailTrial(svg, settings,
        [{ ...rearFacadeSupport, protectedOpenings: [] }]);
      const crossing = unmasked.plan.blocks[0].stitches.slice(4148, 4150);
      const { scale, offsetX, offsetY } = unmasked.fittedRailTransform;
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rear-facade-support-rejection.json'), JSON.stringify({
        sourcePathIndex: rearFacadeSupport.sourcePathIndex,
        protectedOpening: rearFacadeSupport.protectedOpenings[0],
        rejection,
        fittedRailTransform: unmasked.fittedRailTransform,
        planCrossing: crossing,
        crossingInSourcePixels: crossing.map(stitch => ({
          x: (stitch.x - offsetX) / scale * 500 / 130,
          y: (stitch.y - offsetY) / scale * 500 / 130,
        })),
      }, null, 2));
    }
  });

  it('evaluates the rear façade support and shared ledge against one panel', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, { ...settings, trimJumpDistanceMm: 4 },
      [...expandedTrialReplacements, rearFacadeSupport, rearFacadeSharedLedge]);
    expect(trial.strictTrimLock).toEqual({ accepted: true });
    const sharedOpenings = trial.fittedOpenings.slice(-2);
    expect(sharedOpenings.map(opening => opening.id))
      .toEqual(['rear-facade-support-panel', 'rear-facade-support-panel']);
    const paths = extractPathsWithColors(svg);
    const coverage = [rearFacadeSupport, rearFacadeSharedLedge].map((replacement, index) =>
      decodedSourceCoverage(replacement.sourcePathIndex,
        flattenPath(paths[replacement.sourcePathIndex].d), replacement,
        sharedOpenings[index], trial.decoded));
    expect(coverage.every(item => item.beyondHalfMm === 0)).toBe(true);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rear-facade-shared-boundary-analysis.pes'), trial.strictPes!);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rear-facade-shared-boundary-report.json'), JSON.stringify({
        warning: 'Experimental shared boundary candidate; software checks do not establish sewability.',
        sourcePathIndices: [rearFacadeSupport.sourcePathIndex, rearFacadeSharedLedge.sourcePathIndex],
        coverage, fittedOpenings: trial.fittedOpenings,
        diagnostics: trial.pesDiagnostics, lockedDiagnostics: trial.strictPesDiagnostics,
      }, null, 2));
    }
  });

  it('tries bounded routing within the shared rear façade support', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const { route, trial } = autorouteExperimentalRailTrial(svg,
      { ...settings, trimJumpDistanceMm: 4 },
      [...expandedTrialReplacements, rearFacadeSupport, rearFacadeSharedLedge], {
        sourcePathIndices: [rearFacadeSupport.sourcePathIndex],
        maxJunctionGapMm: 0.001,
        maxEvaluations: 12,
        maxEvaluationsPerRound: 4,
        maxAcceptedJunctions: 3,
      });
    expect(route.quality.sourceSamplesBeyondHalfMm).toBe(0);
    expect(route.quality.protectedOpeningCrossings).toBe(0);
    expect(route.quality.trims).toBeLessThanOrEqual(route.baseline.trims);
    if (process.env.LINDON_RAIL_REPORT === '1') {
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rear-facade-autorouted-analysis.pes'), trial.strictPes!);
      writeFileSync(path.resolve(process.cwd(), 'tmp/lindon-rear-facade-autorouted-report.json'), JSON.stringify({
        warning: 'Research-only shared boundary routing; software checks do not establish sewability.',
        railSlice: { fittedOpenings: trial.fittedOpenings, ...route },
      }, null, 2));
    }
  });

  it('segments the rear tower around its narrow central opening', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, [rearTower]);
    expect(trial.fittedOpenings.map(opening => opening.id)).toEqual(['rear-tower-window-counter']);
  });

  it('replaces the rear tower base without crossing its window counter', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, [rearTowerBase]);
    expect(trial.fittedOpenings.map(opening => opening.id)).toEqual(['rear-tower-window-counter']);
  });

  it('preserves the front buttress panel while replacing its long contour', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, [frontButtress]);
    expect(trial.fittedOpenings.map(opening => opening.id)).toEqual(['front-buttress-panel']);
  });

  it('segments the right façade return around its panel', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, [rightFacadeReturn]);
    expect(trial.fittedOpenings.map(opening => opening.id)).toEqual(['right-facade-panel']);
  });

  it('preserves the narrow inner panel beside the right façade return', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, [rightInnerPanel]);
    expect(trial.fittedOpenings.map(opening => opening.id)).toEqual(['right-inner-panel']);
  });

  it('covers the lower buttress block while keeping its panel open', () => {
    const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
    const trial = digitizeExperimentalRailTrial(svg, settings, [frontButtressBase]);
    expect(trial.fittedOpenings.map(opening => opening.id)).toEqual(['front-buttress-base-panel']);
  });

  it.each([rearMiddleWindow, rearRightWindow, middleLeftWindow, middleRightWindow, frontRightWindow, rightFacadeLedge])(
    'replaces a related window or ledge source path with measured rail coverage: $sourcePathIndex',
    replacement => {
      const svg = readFileSync(path.resolve(process.cwd(), 'test-fixtures/embroidery/lindon-simple-130x180-analysis.svg'), 'utf8');
      const trial = digitizeExperimentalRailTrial(svg, settings,
        replacement === rightFacadeLedge ? [frontArch, replacement] : [replacement]);
      expect(trial.pesDiagnostics.commandCounts.stitches).toBeGreaterThan(100);
    },
  );
});
