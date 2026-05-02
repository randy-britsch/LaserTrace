/**
 * Thread Palette System
 *
 * Manufacturer thread palettes with catalog numbers, names, and RGB values.
 * Supports color matching from hex to nearest thread in any palette.
 *
 * Covers the top 10 manufacturers for home and commercial embroidery.
 */

export interface ThreadColor {
  catalog: string;     // Manufacturer catalog number
  name: string;        // Thread name
  hex: string;         // Hex color value
  r: number;
  g: number;
  b: number;
}

export interface ThreadPalette {
  id: string;
  manufacturer: string;
  line: string;         // Product line name
  colors: ThreadColor[];
}

/** Find the nearest thread color in a palette to a given hex color. */
export function findNearestThread(hex: string, palette: ThreadPalette): ThreadColor {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  let best = palette.colors[0];
  let bestDist = Infinity;

  for (const tc of palette.colors) {
    const dist = (r - tc.r) ** 2 + (g - tc.g) ** 2 + (b - tc.b) ** 2;
    if (dist < bestDist) { bestDist = dist; best = tc; }
  }

  return best;
}

/** Find the nearest thread across ALL palettes. */
export function findNearestThreadGlobal(hex: string): { thread: ThreadColor; palette: ThreadPalette } {
  let bestThread: ThreadColor | null = null;
  let bestPalette: ThreadPalette | null = null;
  let bestDist = Infinity;

  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  for (const palette of ALL_PALETTES) {
    for (const tc of palette.colors) {
      const dist = (r - tc.r) ** 2 + (g - tc.g) ** 2 + (b - tc.b) ** 2;
      if (dist < bestDist) {
        bestDist = dist;
        bestThread = tc;
        bestPalette = palette;
      }
    }
  }

  return { thread: bestThread!, palette: bestPalette! };
}

function c(catalog: string, name: string, hex: string): ThreadColor {
  return {
    catalog, name, hex,
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

// ─── Brother Embroidery Thread ──────────────────────────────────────────────

export const BROTHER_EMBROIDERY: ThreadPalette = {
  id: 'brother-embroidery',
  manufacturer: 'Brother',
  line: 'Embroidery Thread',
  colors: [
    c('007', 'White', '#FFFFFF'),
    c('010', 'Black', '#000000'),
    c('017', 'Light Silver', '#C0C0C0'),
    c('058', 'Dark Grey', '#3A3A3A'),
    c('079', 'Dark Sepia', '#59312A'),
    c('086', 'Light Beige', '#E5D3B3'),
    c('104', 'Light Yellow', '#FFFF80'),
    c('107', 'Bright Yellow', '#FFFF00'),
    c('108', 'Deep Gold', '#E8A900'),
    c('114', 'Tangerine', '#FE9E32'),
    c('124', 'Pumpkin', '#FEB343'),
    c('126', 'Rust', '#AA420A'),
    c('205', 'Apple Green', '#6AD64D'),
    c('206', 'Lime Green', '#70BC1F'),
    c('208', 'Emerald Green', '#00673E'),
    c('209', 'Dark Green', '#006347'),
    c('214', 'Olive Green', '#132B1A'),
    c('307', 'Light Blue', '#A8DEEB'),
    c('323', 'Sky Blue', '#2584BB'),
    c('325', 'Prussian Blue', '#0E1F7C'),
    c('328', 'Navy Blue', '#2C356B'),
    c('405', 'Light Lilac', '#E49ACB'),
    c('407', 'Violet', '#6A1C8A'),
    c('420', 'Magenta', '#913697'),
    c('030', 'Red', '#ED171F'),
    c('058', 'Teal Green', '#008777'),
    c('502', 'Light Pink', '#FFB6C1'),
    c('507', 'Hot Pink', '#FF3C8C'),
    c('513', 'Coral', '#E15445'),
    c('515', 'Salmon Pink', '#FCBBC5'),
    c('534', 'Cream', '#D4B18F'),
    c('542', 'Ivory', '#CDB9A5'),
    c('612', 'Light Brown', '#B2761F'),
    c('620', 'Dark Brown', '#774D4D'),
    c('704', 'Bright Orange', '#FF8C00'),
    c('800', 'Deep Blue', '#00356F'),
    c('804', 'Royal Purple', '#770176'),
    c('807', 'Burgundy', '#800020'),
    c('810', 'Deep Rose', '#F64A8A'),
    c('843', 'Fresh Green', '#E3F35B'),
    c('900', 'Silver', '#A8A8A8'),
    c('901', 'Gold Metallic', '#DAA520'),
    c('904', 'Medium Grey', '#808080'),
  ],
};

// ─── Madeira Rayon ──────────────────────────────────────────────────────────

export const MADEIRA_RAYON: ThreadPalette = {
  id: 'madeira-rayon',
  manufacturer: 'Madeira',
  line: 'Classic Rayon 40',
  colors: [
    c('1001', 'White', '#FFFFFF'),
    c('1000', 'Black', '#000000'),
    c('1040', 'Prussian Blue', '#0E1F7C'),
    c('1042', 'Cornflower Blue', '#4B6BAF'),
    c('1043', 'Ocean Blue', '#006DA7'),
    c('1060', 'Teal', '#008777'),
    c('1074', 'Jade', '#00875A'),
    c('1100', 'Lemon', '#F3DA68'),
    c('1137', 'Gold', '#DAA520'),
    c('1147', 'Rust', '#AA6B0A'),
    c('1174', 'Orange', '#FE8C35'),
    c('1181', 'Dark Rust', '#8B4513'),
    c('1221', 'Pink', '#FFB6C1'),
    c('1247', 'Salmon', '#FA8072'),
    c('1263', 'Dark Rose', '#C71585'),
    c('1311', 'Red', '#ED171F'),
    c('1314', 'Dark Red', '#8B0000'),
    c('1357', 'Magenta', '#CC1177'),
    c('1380', 'Wine', '#722F37'),
    c('1388', 'Burgundy', '#800020'),
    c('1389', 'Maroon', '#6E141E'),
    c('1401', 'Light Grey', '#C8C8C8'),
    c('1412', 'Medium Grey', '#808080'),
    c('1441', 'Dark Grey', '#505050'),
    c('1306', 'Light Pink', '#FFD1DC'),
    c('1120', 'Lime Green', '#70BC1F'),
    c('1170', 'Deep Gold', '#E8A900'),
    c('1371', 'Purple', '#663399'),
    c('1363', 'Violet', '#6A1C8A'),
    c('1355', 'Lilac', '#C8A2C8'),
    c('1220', 'Flesh', '#FFD9B3'),
    c('1057', 'Emerald', '#00673E'),
    c('1113', 'Canary Yellow', '#FFEF00'),
    c('1078', 'Mint Green', '#98D67D'),
    c('1132', 'Deep Orange', '#FF6600'),
    c('1294', 'Hot Pink', '#FF69B4'),
    c('1183', 'Chocolate', '#7B3F00'),
    c('1058', 'Dark Teal', '#004D4D'),
    c('1046', 'Sky Blue', '#87CEEB'),
    c('1076', 'Aquamarine', '#7FFFD4'),
    c('1350', 'Lavender', '#B2AFD4'),
    c('1190', 'Khaki', '#BDB76B'),
    c('1128', 'Harvest Gold', '#DA9100'),
    c('1156', 'Brown', '#8B4513'),
  ],
};

// ─── Isacord (Amann Group) ──────────────────────────────────────────────────

export const ISACORD_POLYESTER: ThreadPalette = {
  id: 'isacord-polyester',
  manufacturer: 'Isacord',
  line: 'Polyester 40',
  colors: [
    c('0010', 'Silky White', '#FAFAFA'),
    c('0015', 'White', '#FFFFFF'),
    c('0020', 'Black', '#000000'),
    c('0101', 'Eggshell', '#F0EAD6'),
    c('0108', 'Muslin', '#ECDEC7'),
    c('0152', 'Dolphin', '#808080'),
    c('0176', 'Fog', '#B0B0B0'),
    c('0182', 'Dark Charcoal', '#333333'),
    c('0270', 'Buttercup', '#FFEC4D'),
    c('0310', 'Daffodil', '#FFC70C'),
    c('0406', 'Orange', '#FF8C00'),
    c('0501', 'Edgewater', '#C0E8D5'),
    c('0520', 'Evergreen', '#006400'),
    c('0532', 'Lime', '#32CD32'),
    c('0546', 'Moss', '#8A9A5B'),
    c('0600', 'Impurity', '#E0D8B0'),
    c('0612', 'Sienna', '#A0522D'),
    c('0651', 'Toast', '#D2B48C'),
    c('0700', 'Bright Red', '#FF0000'),
    c('0713', 'Strawberry', '#FC5A8D'),
    c('0720', 'Crimson', '#DC143C'),
    c('0747', 'Wine', '#722F37'),
    c('0761', 'Dusty Rose', '#DCAE96'),
    c('0811', 'Orchid', '#DA70D6'),
    c('0840', 'Grape', '#6F2DA8'),
    c('0870', 'Plum', '#8E4585'),
    c('0900', 'Star Gold', '#FFD700'),
    c('0922', 'Ashley Gold', '#DAA520'),
    c('0940', 'Honey', '#EB9605'),
    c('1000', 'Teal', '#008080'),
    c('1010', 'Caribbean', '#00CED1'),
    c('1042', 'Blue Ribbon', '#6E7F80'),
    c('1055', 'Prussian Blue', '#003153'),
    c('1102', 'Light Blue', '#ADD8E6'),
    c('1132', 'Blue Jay', '#2070AF'),
    c('1232', 'Navajo White', '#FFDEAD'),
    c('1311', 'Date', '#8B7355'),
    c('1344', 'Coffee Bean', '#6F4E37'),
    c('1375', 'Dark Brown', '#654321'),
    c('2152', 'Pink Tulip', '#FF69B4'),
    c('2153', 'Fuschia', '#FF00FF'),
    c('2300', 'Bright Green', '#66FF00'),
    c('2520', 'Spring Green', '#00FF7F'),
    c('2922', 'Red Berry', '#8E0000'),
    c('3344', 'Espresso', '#3C1414'),
    c('3750', 'Peace Blue', '#B0E0E6'),
    c('3810', 'Wildflower', '#8B4789'),
    c('3901', 'Vanilla', '#F3E5AB'),
    c('4010', 'Peony', '#FF6B6B'),
    c('4220', 'Cornflower', '#6495ED'),
  ],
};

// ─── Sulky Rayon ────────────────────────────────────────────────────────────

export const SULKY_RAYON: ThreadPalette = {
  id: 'sulky-rayon',
  manufacturer: 'Sulky',
  line: 'Rayon 40',
  colors: [
    c('1001', 'Bright White', '#FFFFFF'),
    c('1005', 'Black', '#000000'),
    c('1012', 'Navy Blue', '#000080'),
    c('1023', 'Baby Blue', '#89CFF0'),
    c('1029', 'Dark Teal', '#004040'),
    c('1030', 'Teal', '#008080'),
    c('1046', 'Yellow', '#FFD700'),
    c('1049', 'Tangerine', '#FF9966'),
    c('1051', 'Christmas Red', '#CC0000'),
    c('1054', 'Medium Dark Wine', '#8B0000'),
    c('1058', 'Orchid', '#DA70D6'),
    c('1067', 'Violet', '#7F00FF'),
    c('1071', 'Baby Pink', '#FFD1DC'),
    c('1074', 'Dark Pink', '#E75480'),
    c('1080', 'Cream', '#FFFDD0'),
    c('1082', 'Brown', '#8B4513'),
    c('1085', 'Khaki', '#C3B091'),
    c('1104', 'Pastel Yellow', '#FDFD96'),
    c('1108', 'Light Peach', '#FFD9B3'),
    c('1117', 'Red Orange', '#FF4500'),
    c('1176', 'Medium Purple', '#9370DB'),
    c('1177', 'Sky Blue', '#87CEEB'),
    c('1180', 'Lime Green', '#32CD32'),
    c('1183', 'Emerald', '#50C878'),
    c('1186', 'Olive', '#808000'),
    c('1190', 'Medium Grey', '#808080'),
    c('1220', 'Silver Grey', '#C0C0C0'),
    c('1228', 'Coral', '#FF7F50'),
    c('1231', 'Medium Pink', '#E68FAC'),
    c('1246', 'Petal Pink', '#FADADD'),
    c('1256', 'Forest Green', '#228B22'),
    c('1270', 'Off White', '#FAF0E6'),
    c('1500', 'Gold Metallic', '#FFD700'),
    c('1510', 'Silver Metallic', '#C0C0C0'),
  ],
};

// ─── Robison-Anton Rayon ────────────────────────────────────────────────────

export const ROBISON_ANTON: ThreadPalette = {
  id: 'robison-anton',
  manufacturer: 'Robison-Anton',
  line: 'Rayon Super Strength',
  colors: [
    c('2297', 'White', '#FFFFFF'),
    c('2296', 'Black', '#000000'),
    c('2502', 'Bright Blue', '#0000FF'),
    c('2535', 'Medium Navy', '#003366'),
    c('2591', 'Dark Teal', '#006666'),
    c('2214', 'Yellow', '#FFD700'),
    c('2229', 'Orange Peel', '#FF9F00'),
    c('2249', 'Dark Red', '#8B0000'),
    c('2252', 'Claret', '#7F1734'),
    c('2263', 'Pink', '#FFB6C1'),
    c('2267', 'Hot Pink', '#FF1493'),
    c('2303', 'Purple', '#800080'),
    c('2306', 'Violet', '#8B00FF'),
    c('2211', 'Emerald', '#50C878'),
    c('2223', 'Lime', '#00FF00'),
    c('2210', 'Forest Green', '#228B22'),
    c('2410', 'Brown', '#8B4513'),
    c('2415', 'Light Brown', '#B5651D'),
    c('2418', 'Chocolate', '#7B3F00'),
    c('2587', 'Grey', '#808080'),
    c('2598', 'Light Grey', '#D3D3D3'),
    c('2550', 'Burgundy', '#800020'),
    c('2320', 'Coral', '#FF7F50'),
    c('2402', 'Cream', '#FFFDD0'),
    c('2413', 'Tan', '#D2B48C'),
    c('2370', 'Lilac', '#C8A2C8'),
    c('2382', 'Lavender', '#E6E6FA'),
    c('2519', 'Sky Blue', '#87CEEB'),
    c('2488', 'Turquoise', '#40E0D0'),
    c('2521', 'Peacock', '#006B5E'),
  ],
};

// ─── Floriani ───────────────────────────────────────────────────────────────

export const FLORIANI_POLYESTER: ThreadPalette = {
  id: 'floriani-polyester',
  manufacturer: 'Floriani',
  line: 'Polyester 40',
  colors: [
    c('PF0001', 'Ivory', '#FFFFF0'),
    c('PF0002', 'White', '#FFFFFF'),
    c('PF0020', 'Black', '#000000'),
    c('PF0085', 'Eggplant', '#614051'),
    c('PF0104', 'Light Yellow', '#FFFFE0'),
    c('PF0112', 'Yellow', '#FFD700'),
    c('PF0126', 'Gold', '#DAA520'),
    c('PF0136', 'Orange', '#FFA500'),
    c('PF0148', 'Burnt Orange', '#CC5500'),
    c('PF0180', 'Red', '#FF0000'),
    c('PF0193', 'Dark Red', '#8B0000'),
    c('PF0205', 'Hot Pink', '#FF1493'),
    c('PF0222', 'Baby Pink', '#F4C2C2'),
    c('PF0249', 'Burgundy', '#800020'),
    c('PF0260', 'Purple', '#800080'),
    c('PF0270', 'Lavender', '#E6E6FA'),
    c('PF0316', 'Royal Blue', '#4169E1'),
    c('PF0352', 'Light Blue', '#ADD8E6'),
    c('PF0368', 'Navy', '#000080'),
    c('PF0392', 'Teal', '#008080'),
    c('PF0411', 'Turquoise', '#40E0D0'),
    c('PF0432', 'Green', '#008000'),
    c('PF0451', 'Forest Green', '#228B22'),
    c('PF0462', 'Lime Green', '#32CD32'),
    c('PF0483', 'Brown', '#8B4513'),
    c('PF0502', 'Tan', '#D2B48C'),
    c('PF0520', 'Dark Brown', '#654321'),
    c('PF0551', 'Silver', '#C0C0C0'),
    c('PF0563', 'Dark Grey', '#404040'),
    c('PF0600', 'Coral', '#FF7F50'),
  ],
};

// ─── Marathon Polyester ─────────────────────────────────────────────────────

export const MARATHON_POLYESTER: ThreadPalette = {
  id: 'marathon-polyester',
  manufacturer: 'Marathon',
  line: 'Polyester 40',
  colors: [
    c('3001', 'White', '#FFFFFF'),
    c('3002', 'Ecru', '#C2B280'),
    c('3010', 'Black', '#000000'),
    c('3024', 'Bright Yellow', '#FFD700'),
    c('3030', 'Orange', '#FFA500'),
    c('3042', 'Red', '#FF0000'),
    c('3055', 'Wine', '#722F37'),
    c('3060', 'Pink', '#FFC0CB'),
    c('3071', 'Purple', '#800080'),
    c('3080', 'Royal Blue', '#4169E1'),
    c('3090', 'Light Blue', '#ADD8E6'),
    c('3098', 'Navy', '#000080'),
    c('3110', 'Teal', '#008080'),
    c('3125', 'Green', '#008000'),
    c('3135', 'Lime', '#32CD32'),
    c('3140', 'Forest Green', '#228B22'),
    c('3155', 'Brown', '#8B4513'),
    c('3165', 'Tan', '#D2B48C'),
    c('3170', 'Grey', '#808080'),
    c('3185', 'Silver', '#C0C0C0'),
    c('3195', 'Coral', '#FF7F50'),
    c('3210', 'Hot Pink', '#FF1493'),
    c('3225', 'Violet', '#8B00FF'),
    c('3240', 'Turquoise', '#40E0D0'),
  ],
};

// ─── Coats & Clark ──────────────────────────────────────────────────────────

export const COATS_CLARK: ThreadPalette = {
  id: 'coats-clark',
  manufacturer: 'Coats & Clark',
  line: 'Trilobal Polyester',
  colors: [
    c('S900-0100', 'White', '#FFFFFF'),
    c('S900-0900', 'Black', '#000000'),
    c('S900-0450', 'Medium Grey', '#808080'),
    c('S900-0111', 'Cream', '#FFFDD0'),
    c('S900-0170', 'Light Yellow', '#FFFF80'),
    c('S900-0310', 'Gold', '#FFD700'),
    c('S900-0710', 'Orange', '#FFA500'),
    c('S900-0700', 'Red', '#FF0000'),
    c('S900-0035', 'Pink', '#FFC0CB'),
    c('S900-0030', 'Hot Pink', '#FF1493'),
    c('S900-0046', 'Wine', '#722F37'),
    c('S900-0680', 'Purple', '#800080'),
    c('S900-0066', 'Lavender', '#E6E6FA'),
    c('S900-0580', 'Royal Blue', '#4169E1'),
    c('S900-0500', 'Light Blue', '#ADD8E6'),
    c('S900-0540', 'Navy', '#000080'),
    c('S900-0560', 'Teal', '#008080'),
    c('S900-0200', 'Green', '#008000'),
    c('S900-0225', 'Forest Green', '#228B22'),
    c('S900-0250', 'Lime', '#32CD32'),
    c('S900-0360', 'Brown', '#8B4513'),
    c('S900-0370', 'Tan', '#D2B48C'),
    c('S900-0380', 'Dark Brown', '#654321'),
  ],
};

// ─── Mettler Poly Sheen ─────────────────────────────────────────────────────

export const METTLER_POLYSHEEN: ThreadPalette = {
  id: 'mettler-polysheen',
  manufacturer: 'Mettler',
  line: 'Poly Sheen 40',
  colors: [
    c('3406', 'White', '#FFFFFF'),
    c('0020', 'Black', '#000000'),
    c('0111', 'Lemon', '#FFF44F'),
    c('0310', 'Gold', '#FFD700'),
    c('0600', 'Tangerine', '#FF9966'),
    c('0703', 'Red Berry', '#8E0000'),
    c('0800', 'Red', '#FF0000'),
    c('0913', 'Rose', '#FF007F'),
    c('1060', 'Carnation', '#FFA6C9'),
    c('1210', 'Orchid', '#DA70D6'),
    c('1310', 'Purple', '#800080'),
    c('1430', 'Lavender', '#B57EDC'),
    c('1531', 'Violet Blue', '#7C4DFF'),
    c('1611', 'Cobalt', '#0047AB'),
    c('1810', 'Pacific Blue', '#1CA9C9'),
    c('1911', 'Teal', '#008080'),
    c('2152', 'Bright Mint', '#3EB489'),
    c('2250', 'Bright Green', '#66FF00'),
    c('2510', 'Forest Green', '#228B22'),
    c('2830', 'Olive', '#808000'),
    c('3060', 'Brown', '#8B4513'),
    c('3151', 'Silver', '#C0C0C0'),
    c('3242', 'Dark Grey', '#404040'),
    c('3352', 'Navy', '#000080'),
    c('3500', 'Coral', '#FF7F50'),
    c('3600', 'Salmon', '#FA8072'),
    c('3910', 'Cream', '#FFFDD0'),
    c('4000', 'Sky Blue', '#87CEEB'),
  ],
};

// ─── Gutermann Sulky ────────────────────────────────────────────────────────

export const GUTERMANN_SULKY: ThreadPalette = {
  id: 'gutermann-sulky',
  manufacturer: 'Gütermann',
  line: 'Sulky Cotton 30',
  colors: [
    c('1001', 'White', '#FFFFFF'),
    c('1005', 'Black', '#000000'),
    c('1023', 'Baby Blue', '#89CFF0'),
    c('1030', 'Teal', '#008080'),
    c('1046', 'Yellow', '#FFD700'),
    c('1051', 'Christmas Red', '#CC0000'),
    c('1058', 'Orchid', '#DA70D6'),
    c('1071', 'Baby Pink', '#FFD1DC'),
    c('1082', 'Brown', '#8B4513'),
    c('1104', 'Pastel Yellow', '#FDFD96'),
    c('1117', 'Red Orange', '#FF4500'),
    c('1176', 'Purple', '#9370DB'),
    c('1180', 'Lime', '#32CD32'),
    c('1183', 'Emerald', '#50C878'),
    c('1186', 'Olive', '#808000'),
    c('1190', 'Grey', '#808080'),
    c('1220', 'Silver', '#C0C0C0'),
    c('1256', 'Forest Green', '#228B22'),
    c('1270', 'Ivory', '#FAF0E6'),
    c('1228', 'Coral', '#FF7F50'),
  ],
};

// ─── All Palettes ───────────────────────────────────────────────────────────

export const ALL_PALETTES: ThreadPalette[] = [
  BROTHER_EMBROIDERY,
  MADEIRA_RAYON,
  ISACORD_POLYESTER,
  SULKY_RAYON,
  ROBISON_ANTON,
  FLORIANI_POLYESTER,
  MARATHON_POLYESTER,
  COATS_CLARK,
  METTLER_POLYSHEEN,
  GUTERMANN_SULKY,
];

/** Get a palette by its ID. */
export function getPalette(id: string): ThreadPalette | undefined {
  return ALL_PALETTES.find(p => p.id === id);
}

/** Get all palette IDs with manufacturer labels. */
export function getPaletteOptions(): { id: string; label: string }[] {
  return ALL_PALETTES.map(p => ({
    id: p.id,
    label: `${p.manufacturer} — ${p.line}`,
  }));
}
