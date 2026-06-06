/**
 * Validation gate — M-perc-1.
 *
 * Verifies:
 *   - Each built-in fixture passes its registered rule (zero error issues).
 *   - Removing each required feature surfaces the documented issue code.
 *   - The rule registry rejects duplicates and supports clear/reinstall.
 *   - The gate returns an 'unregistered' warning when no rule exists for
 *     the record's category (instead of throwing).
 */

import {
  architectureFixture,
  botanicalFixture,
  cartoonFixture,
  clearRules,
  figureFixture,
  installBuiltInRules,
  listRules,
  registerRule,
  validate,
  type FeatureRecord,
  type ValidationRule,
} from '@/lib/perception';

function without(record: FeatureRecord, predicate: (kind: string) => boolean): FeatureRecord {
  return { ...record, features: record.features.filter((f) => !predicate(f.kind)) };
}

describe('perception validation gate (M-perc-1)', () => {
  beforeEach(() => clearRules());

  describe('registry', () => {
    it('installBuiltInRules registers all built-in categories exactly once', () => {
      installBuiltInRules();
      installBuiltInRules();
      const cats = listRules().map((r) => r.category).sort();
      expect(cats).toEqual(['architecture', 'botanical', 'cartoon', 'figure', 'logo']);
    });

    it('rejects duplicate rule registration for the same category', () => {
      installBuiltInRules();
      const dup: ValidationRule = {
        category: 'cartoon',
        id: 'cartoon.alt@v1',
        validate: () => ({ category: 'cartoon', ok: true, issues: [], ruleId: 'cartoon.alt@v1' }),
      };
      expect(() => registerRule(dup)).toThrow(/already registered for category 'cartoon'/);
    });
  });

  describe('cartoon rule', () => {
    it('passes the cartoon fixture with no errors', () => {
      const result = validate(cartoonFixture());
      expect(result.category).toBe('cartoon');
      expect(result.ok).toBe(true);
      expect(result.issues.filter((i) => i.severity === 'error')).toEqual([]);
    });

    it('errors when the face feature is missing', () => {
      const result = validate(without(cartoonFixture(), (k) => k === 'face'));
      expect(result.ok).toBe(false);
      expect(result.issues.map((i) => i.code)).toContain('cartoon.missing-face');
    });

    it('errors when fewer than two eyes are present', () => {
      const r = cartoonFixture();
      const result = validate({ ...r, features: r.features.filter((f) => !(f.kind === 'eye' && f.side === 'right')) });
      expect(result.ok).toBe(false);
      expect(result.issues.map((i) => i.code)).toContain('cartoon.missing-eyes');
    });

    it('errors when the mouth is missing', () => {
      const result = validate(without(cartoonFixture(), (k) => k === 'mouth'));
      expect(result.ok).toBe(false);
      expect(result.issues.map((i) => i.code)).toContain('cartoon.missing-mouth');
    });

    it('errors when the outline is missing', () => {
      const result = validate(without(cartoonFixture(), (k) => k === 'outline'));
      expect(result.ok).toBe(false);
      expect(result.issues.map((i) => i.code)).toContain('cartoon.missing-outline');
    });

    it('warns (not errors) when eyebrows are absent', () => {
      const result = validate(without(cartoonFixture(), (k) => k === 'eyebrow'));
      expect(result.ok).toBe(true);
      const eyebrowIssue = result.issues.find((i) => i.code === 'cartoon.missing-eyebrows');
      expect(eyebrowIssue?.severity).toBe('warning');
    });

    it('orders issues error → warning → info', () => {
      const fixture = without(cartoonFixture(), (k) => k === 'mouth' || k === 'eyebrow');
      const result = validate(fixture);
      const severities = result.issues.map((i) => i.severity);
      const errIdx = severities.indexOf('error');
      const warnIdx = severities.indexOf('warning');
      expect(errIdx).toBeLessThan(warnIdx);
    });
  });

  describe('architecture rule', () => {
    it('passes the architecture fixture with no errors', () => {
      const result = validate(architectureFixture());
      expect(result.ok).toBe(true);
    });

    it('errors when no spires are present', () => {
      const result = validate(without(architectureFixture(), (k) => k === 'spire'));
      expect(result.ok).toBe(false);
      expect(result.issues.map((i) => i.code)).toContain('architecture.missing-spires');
    });

    it('warns when both columns and rooflines are missing', () => {
      const result = validate(without(architectureFixture(), (k) => k === 'column' || k === 'roofline'));
      expect(result.ok).toBe(true);
      expect(result.issues.map((i) => i.code)).toContain('architecture.missing-structural-detail');
    });
  });

  describe('botanical rule', () => {
    it('passes the botanical fixture with no errors', () => {
      const result = validate(botanicalFixture());
      expect(result.ok).toBe(true);
    });

    it('errors with fewer than three petals', () => {
      const r = botanicalFixture();
      const petals = r.features.filter((f) => f.kind === 'petal').slice(0, 2);
      const others = r.features.filter((f) => f.kind !== 'petal');
      const result = validate({ ...r, features: [...others, ...petals] });
      expect(result.ok).toBe(false);
      expect(result.issues.map((i) => i.code)).toContain('botanical.insufficient-petals');
    });

    it('errors when the flower center is missing', () => {
      const result = validate(without(botanicalFixture(), (k) => k === 'flower-center'));
      expect(result.ok).toBe(false);
      expect(result.issues.map((i) => i.code)).toContain('botanical.missing-center');
    });

    it('warns when leaves are absent', () => {
      const result = validate(without(botanicalFixture(), (k) => k === 'leaf'));
      expect(result.ok).toBe(true);
      expect(result.issues.find((i) => i.code === 'botanical.no-leaves')?.severity).toBe('warning');
    });
  });

  describe('figure rule', () => {
    it('passes the figure fixture with no errors', () => {
      const result = validate(figureFixture());
      expect(result.ok).toBe(true);
    });

    it('errors when the silhouette is missing', () => {
      const result = validate(without(figureFixture(), (k) => k === 'silhouette'));
      expect(result.ok).toBe(false);
      expect(result.issues.map((i) => i.code)).toContain('figure.missing-silhouette');
    });

    it('errors when no sub-features are present', () => {
      const result = validate(without(figureFixture(), (k) => k === 'sub-feature'));
      expect(result.ok).toBe(false);
      expect(result.issues.map((i) => i.code)).toContain('figure.no-sub-features');
    });

    it('warns when no skeleton is present', () => {
      const result = validate(without(figureFixture(), (k) => k === 'skeleton'));
      expect(result.ok).toBe(true);
      expect(result.issues.find((i) => i.code === 'figure.no-skeleton')?.severity).toBe('warning');
    });
  });

  describe('unregistered category', () => {
    it('returns a warning issue instead of throwing', () => {
      const record: FeatureRecord = {
        ...cartoonFixture(),
        category: 'unicorn-dust', // not registered
      };
      const result = validate(record);
      expect(result.ok).toBe(true);
      expect(result.ruleId).toBe('validation.unregistered');
      expect(result.issues[0].code).toBe('validation.no-rule-registered');
      expect(result.issues[0].severity).toBe('warning');
    });
  });
});
