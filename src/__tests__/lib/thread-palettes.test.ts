import {
  findNearestThread,
  findNearestThreadGlobal,
  getPalette,
  getPaletteOptions,
  ALL_PALETTES,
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
  type ThreadColor,
  type ThreadPalette,
} from '@/lib/processing/thread-palettes';

describe('findNearestThread', () => {
  it('returns exact match for a color present in the palette', () => {
    // Brother palette has White (#FFFFFF) and Black (#000000)
    const result = findNearestThread('#FFFFFF', BROTHER_EMBROIDERY);
    expect(result.hex).toBe('#FFFFFF');
    expect(result.name).toBe('White');
    expect(result.r).toBe(255);
    expect(result.g).toBe(255);
    expect(result.b).toBe(255);
  });

  it('returns exact match for black', () => {
    const result = findNearestThread('#000000', BROTHER_EMBROIDERY);
    expect(result.hex).toBe('#000000');
    expect(result.name).toBe('Black');
  });

  it('returns nearest match for a color not in the palette', () => {
    // A nearly-white color should match White
    const result = findNearestThread('#FEFEFE', BROTHER_EMBROIDERY);
    expect(result.hex).toBe('#FFFFFF');
  });

  it('returns the closest color by euclidean distance in RGB space', () => {
    // #FF0000 (pure red) — Brother has Red (#ED171F), Bright Orange (#FF8C00), etc.
    // Distance to Red (#ED171F): (255-237)^2 + (0-23)^2 + (0-31)^2 = 324 + 529 + 961 = 1814
    // Distance to Bright Orange (#FF8C00): (255-255)^2 + (0-140)^2 + (0-0)^2 = 0 + 19600 + 0 = 19600
    // So Red should be the closest
    const result = findNearestThread('#FF0000', BROTHER_EMBROIDERY);
    expect(result.catalog).toBe('030');
    expect(result.name).toBe('Red');
  });

  it('chooses between two similar colors correctly', () => {
    // #808080 is exactly Medium Grey in Brother palette
    const result = findNearestThread('#808080', BROTHER_EMBROIDERY);
    expect(result.hex).toBe('#808080');
    expect(result.name).toBe('Medium Grey');
  });

  it('handles a color equidistant to none — picks first found minimum', () => {
    // A dark blue should match one of the blue threads
    const result = findNearestThread('#1A237E', BROTHER_EMBROIDERY);
    // Should be nearest to Prussian Blue (#0E1F7C) or Navy Blue (#2C356B)
    // Distance to Prussian: (26-14)^2 + (35-31)^2 + (126-124)^2 = 144+16+4 = 164
    // Distance to Navy: (26-44)^2 + (35-53)^2 + (126-107)^2 = 324+324+361 = 1009
    expect(result.catalog).toBe('325');
    expect(result.name).toBe('Prussian Blue');
  });

  it('works with different palettes', () => {
    const result = findNearestThread('#FF0000', MADEIRA_RAYON);
    expect(result.catalog).toBe('1311');
    expect(result.name).toBe('Red');
    expect(result.hex).toBe('#ED171F');
  });

  it('works with Isacord palette', () => {
    const result = findNearestThread('#FF0000', ISACORD_POLYESTER);
    expect(result.hex).toBe('#FF0000');
    expect(result.name).toBe('Bright Red');
  });
});

describe('findNearestThreadGlobal', () => {
  it('returns a result with both thread and palette properties', () => {
    const result = findNearestThreadGlobal('#FF0000');
    expect(result).toHaveProperty('thread');
    expect(result).toHaveProperty('palette');
    expect(result.thread).toHaveProperty('hex');
    expect(result.thread).toHaveProperty('catalog');
    expect(result.thread).toHaveProperty('name');
    expect(result.thread).toHaveProperty('r');
    expect(result.thread).toHaveProperty('g');
    expect(result.thread).toHaveProperty('b');
    expect(result.palette).toHaveProperty('id');
    expect(result.palette).toHaveProperty('manufacturer');
    expect(result.palette).toHaveProperty('line');
    expect(result.palette).toHaveProperty('colors');
  });

  it('finds an exact match across all palettes', () => {
    // Pure #FF0000 exists in Isacord (Bright Red), Floriani (Red), Marathon (Red), Coats (Red), Mettler (Red)
    const result = findNearestThreadGlobal('#FF0000');
    expect(result.thread.hex).toBe('#FF0000');
    expect(result.thread.r).toBe(255);
    expect(result.thread.g).toBe(0);
    expect(result.thread.b).toBe(0);
  });

  it('returns correct palette for the matched thread', () => {
    // #FAFAFA exists only in Isacord as "Silky White"
    const result = findNearestThreadGlobal('#FAFAFA');
    expect(result.thread.hex).toBe('#FAFAFA');
    expect(result.thread.name).toBe('Silky White');
    expect(result.palette.id).toBe('isacord-polyester');
    expect(result.palette.manufacturer).toBe('Isacord');
  });

  it('finds the globally closest match for a non-palette color', () => {
    // A medium-dark purple #5B2C6F — should match something across all palettes
    const result = findNearestThreadGlobal('#5B2C6F');
    expect(result.thread).toBeDefined();
    expect(result.palette).toBeDefined();
    // Verify the result is actually the closest by manually checking it belongs to a palette
    const matchingPalette = ALL_PALETTES.find(p => p.id === result.palette.id);
    expect(matchingPalette).toBeDefined();
    const threadInPalette = matchingPalette!.colors.find(
      tc => tc.catalog === result.thread.catalog && tc.hex === result.thread.hex
    );
    expect(threadInPalette).toBeDefined();
  });

  it('returns the first palette when multiple palettes have the same exact color', () => {
    // #FFFFFF (white) exists in every palette; the global search should find it
    // in Brother (first palette in ALL_PALETTES)
    const result = findNearestThreadGlobal('#FFFFFF');
    expect(result.thread.hex).toBe('#FFFFFF');
    expect(result.palette.id).toBe('brother-embroidery');
  });

  it('returns a valid match for an unusual color', () => {
    // Neon green #39FF14 — not a standard thread color
    const result = findNearestThreadGlobal('#39FF14');
    expect(result.thread).toBeDefined();
    expect(result.palette).toBeDefined();
    // The result thread should have valid RGB values
    expect(result.thread.r).toBeGreaterThanOrEqual(0);
    expect(result.thread.r).toBeLessThanOrEqual(255);
  });
});

describe('getPalette', () => {
  it('returns the correct palette for a valid ID', () => {
    const palette = getPalette('brother-embroidery');
    expect(palette).toBeDefined();
    expect(palette!.id).toBe('brother-embroidery');
    expect(palette!.manufacturer).toBe('Brother');
    expect(palette!.line).toBe('Embroidery Thread');
  });

  it('returns the correct palette for each known ID', () => {
    const expectedIds = [
      'brother-embroidery',
      'madeira-rayon',
      'isacord-polyester',
      'sulky-rayon',
      'robison-anton',
      'floriani-polyester',
      'marathon-polyester',
      'coats-clark',
      'mettler-polysheen',
      'gutermann-sulky',
    ];
    for (const id of expectedIds) {
      const palette = getPalette(id);
      expect(palette).toBeDefined();
      expect(palette!.id).toBe(id);
    }
  });

  it('returns undefined for an invalid ID', () => {
    expect(getPalette('nonexistent-palette')).toBeUndefined();
  });

  it('returns undefined for an empty string', () => {
    expect(getPalette('')).toBeUndefined();
  });

  it('is case-sensitive (uppercase ID returns undefined)', () => {
    expect(getPalette('BROTHER-EMBROIDERY')).toBeUndefined();
  });
});

describe('getPaletteOptions', () => {
  it('returns an array with entries for all 10 palettes', () => {
    const options = getPaletteOptions();
    expect(options).toHaveLength(10);
  });

  it('each entry has id and label properties', () => {
    const options = getPaletteOptions();
    for (const option of options) {
      expect(option).toHaveProperty('id');
      expect(option).toHaveProperty('label');
      expect(typeof option.id).toBe('string');
      expect(typeof option.label).toBe('string');
      expect(option.id.length).toBeGreaterThan(0);
      expect(option.label.length).toBeGreaterThan(0);
    }
  });

  it('labels contain manufacturer and product line separated by em dash', () => {
    const options = getPaletteOptions();
    for (const option of options) {
      expect(option.label).toContain(' — ');
    }
  });

  it('contains the expected palette IDs', () => {
    const options = getPaletteOptions();
    const ids = options.map(o => o.id);
    expect(ids).toContain('brother-embroidery');
    expect(ids).toContain('madeira-rayon');
    expect(ids).toContain('isacord-polyester');
    expect(ids).toContain('sulky-rayon');
    expect(ids).toContain('robison-anton');
    expect(ids).toContain('floriani-polyester');
    expect(ids).toContain('marathon-polyester');
    expect(ids).toContain('coats-clark');
    expect(ids).toContain('mettler-polysheen');
    expect(ids).toContain('gutermann-sulky');
  });

  it('labels include manufacturer info', () => {
    const options = getPaletteOptions();
    const brotherOption = options.find(o => o.id === 'brother-embroidery');
    expect(brotherOption!.label).toBe('Brother — Embroidery Thread');

    const madeiraOption = options.find(o => o.id === 'madeira-rayon');
    expect(madeiraOption!.label).toBe('Madeira — Classic Rayon 40');

    const gutermannOption = options.find(o => o.id === 'gutermann-sulky');
    expect(gutermannOption!.label).toBe('Gütermann — Sulky Cotton 30');
  });

  it('preserves the same order as ALL_PALETTES', () => {
    const options = getPaletteOptions();
    for (let i = 0; i < ALL_PALETTES.length; i++) {
      expect(options[i].id).toBe(ALL_PALETTES[i].id);
    }
  });
});

describe('Palette data integrity', () => {
  it('ALL_PALETTES has exactly 10 palettes', () => {
    expect(ALL_PALETTES).toHaveLength(10);
  });

  it('all palettes have non-empty colors arrays', () => {
    for (const palette of ALL_PALETTES) {
      expect(palette.colors.length).toBeGreaterThan(0);
    }
  });

  it('every palette has a unique id', () => {
    const ids = ALL_PALETTES.map(p => p.id);
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(ids.length);
  });

  it('every palette has manufacturer and line strings', () => {
    for (const palette of ALL_PALETTES) {
      expect(typeof palette.manufacturer).toBe('string');
      expect(palette.manufacturer.length).toBeGreaterThan(0);
      expect(typeof palette.line).toBe('string');
      expect(palette.line.length).toBeGreaterThan(0);
    }
  });

  it('all ThreadColor entries have valid hex format', () => {
    for (const palette of ALL_PALETTES) {
      for (const tc of palette.colors) {
        expect(tc.hex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      }
    }
  });

  it('all ThreadColor entries have non-empty catalog and name', () => {
    for (const palette of ALL_PALETTES) {
      for (const tc of palette.colors) {
        expect(typeof tc.catalog).toBe('string');
        expect(tc.catalog.length).toBeGreaterThan(0);
        expect(typeof tc.name).toBe('string');
        expect(tc.name.length).toBeGreaterThan(0);
      }
    }
  });

  it('all ThreadColor entries have r/g/b values matching their hex', () => {
    for (const palette of ALL_PALETTES) {
      for (const tc of palette.colors) {
        const expectedR = parseInt(tc.hex.slice(1, 3), 16);
        const expectedG = parseInt(tc.hex.slice(3, 5), 16);
        const expectedB = parseInt(tc.hex.slice(5, 7), 16);
        expect(tc.r).toBe(expectedR);
        expect(tc.g).toBe(expectedG);
        expect(tc.b).toBe(expectedB);
      }
    }
  });

  it('all ThreadColor r/g/b values are in [0, 255]', () => {
    for (const palette of ALL_PALETTES) {
      for (const tc of palette.colors) {
        expect(tc.r).toBeGreaterThanOrEqual(0);
        expect(tc.r).toBeLessThanOrEqual(255);
        expect(tc.g).toBeGreaterThanOrEqual(0);
        expect(tc.g).toBeLessThanOrEqual(255);
        expect(tc.b).toBeGreaterThanOrEqual(0);
        expect(tc.b).toBeLessThanOrEqual(255);
      }
    }
  });

  it('exported palette constants match entries in ALL_PALETTES', () => {
    expect(ALL_PALETTES[0]).toBe(BROTHER_EMBROIDERY);
    expect(ALL_PALETTES[1]).toBe(MADEIRA_RAYON);
    expect(ALL_PALETTES[2]).toBe(ISACORD_POLYESTER);
    expect(ALL_PALETTES[3]).toBe(SULKY_RAYON);
    expect(ALL_PALETTES[4]).toBe(ROBISON_ANTON);
    expect(ALL_PALETTES[5]).toBe(FLORIANI_POLYESTER);
    expect(ALL_PALETTES[6]).toBe(MARATHON_POLYESTER);
    expect(ALL_PALETTES[7]).toBe(COATS_CLARK);
    expect(ALL_PALETTES[8]).toBe(METTLER_POLYSHEEN);
    expect(ALL_PALETTES[9]).toBe(GUTERMANN_SULKY);
  });

  it('each palette has a reasonable number of colors (at least 15)', () => {
    for (const palette of ALL_PALETTES) {
      expect(palette.colors.length).toBeGreaterThanOrEqual(15);
    }
  });
});
