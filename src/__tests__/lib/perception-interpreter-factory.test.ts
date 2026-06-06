import { makeInterpreter } from '@/lib/perception/interpreter';

describe('interpreter/factory (Task 8: fail-open only)', () => {
  const ORIG_KEY = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  afterEach(() => {
    if (ORIG_KEY === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = ORIG_KEY;
  });

  it('returns the fail-open interpreter when no API key is set', () => {
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    const i = makeInterpreter();
    expect(i.id).toBe('fail-open@v1');
  });

  it('also returns fail-open at this milestone even when key IS set (Gemini wiring lands in Task 10)', () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'test-key';
    const i = makeInterpreter();
    expect(i.id).toBe('fail-open@v1');
  });
});
