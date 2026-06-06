import { makeInterpreter } from '@/lib/perception/interpreter';

describe('interpreter/factory', () => {
  const ORIG_KEY = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  afterEach(() => {
    if (ORIG_KEY === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = ORIG_KEY;
  });

  it('returns fail-open when no API key is set', () => {
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    const i = makeInterpreter();
    expect(i.id).toBe('fail-open@v1');
  });

  it('returns the Gemini interpreter when the key IS set', () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'fake-key';
    const i = makeInterpreter();
    expect(i.id).toBe('gemini-flash@v1');
  });
});
