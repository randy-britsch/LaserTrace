import { emitLog, recordVerdict } from '@/lib/perception/interpreter/telemetry';
import type { InterpretationResult } from '@/lib/perception/interpreter/types';

describe('interpreter/telemetry', () => {
  let logs: string[];
  let spy: jest.SpyInstance;

  beforeEach(() => {
    logs = [];
    spy = jest.spyOn(console, 'log').mockImplementation((line: string) => { logs.push(line); });
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it('emitLog writes one JSON line with the code', () => {
    emitLog('bridge.unroutable-verdict', { routingCategory: 'unknown', fellBackTo: 'botanical' });
    expect(logs).toHaveLength(1);
    const parsed = JSON.parse(logs[0]);
    expect(parsed.event).toBe('bridge.unroutable-verdict');
    expect(parsed.routingCategory).toBe('unknown');
    expect(parsed.fellBackTo).toBe('botanical');
    expect(typeof parsed.ts).toBe('string');
  });

  it('recordVerdict writes the verdict envelope', () => {
    const verdict: InterpretationResult = {
      accepted: false,
      semanticCategory: 'botanical',
      featureLabels: [],
      confidence: 0.2,
      rationale: 'mismatch',
      suggestedRedirect: 'botanical',
      interpreterId: 'gemini-flash@v1',
    };
    recordVerdict(verdict, { proposedCategory: 'cartoon', detectorConfidence: 0.7, featureCount: 4 }, 123);
    expect(logs).toHaveLength(1);
    const parsed = JSON.parse(logs[0]);
    expect(parsed.event).toBe('interpreter.verdict');
    expect(parsed.proposedCategory).toBe('cartoon');
    expect(parsed.semanticCategory).toBe('botanical');
    expect(parsed.accepted).toBe(false);
    expect(parsed.redirectedTo).toBe('botanical');
    expect(parsed.interpreterId).toBe('gemini-flash@v1');
    expect(parsed.durationMs).toBe(123);
    expect(parsed.detectorConfidence).toBe(0.7);
    expect(parsed.featureCount).toBe(4);
  });

  it('recordVerdict carries no user-identifying content', () => {
    const verdict: InterpretationResult = {
      accepted: true, semanticCategory: 'logo', featureLabels: [], confidence: 0.9, rationale: 'ok', interpreterId: 'fail-open@v1',
    };
    recordVerdict(verdict, { proposedCategory: 'logo', detectorConfidence: 0.95, featureCount: 1 }, 5);
    const parsed = JSON.parse(logs[0]);
    expect(JSON.stringify(parsed)).not.toMatch(/image|url|file|path|user/i);
  });
});
