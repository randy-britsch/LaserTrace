import type { ConversionWorkProgress } from '../processing/conversion-progress';

export interface EmbroideryTraceProgress extends ConversionWorkProgress {
  startedAt: number;
}

interface ConversionResult {
  svg: string;
  pathCount: number;
  nodeCount: number;
  width: number;
  height: number;
  processingTimeMs: number;
}

/** Read progress records as they arrive; the last record contains the SVG. */
export async function readConversionResponse(
  response: Response,
  onProgress: (progress: ConversionWorkProgress) => void,
): Promise<ConversionResult> {
  if (!response.body || !response.headers?.get('content-type')?.includes('application/x-ndjson')) {
    const data = await response.json();
    if (!data.success || !data.result?.svg) throw new Error(data.error || 'Conversion failed');
    return data.result;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let result: ConversionResult | null = null;
  const consume = (line: string) => {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.type === 'progress') onProgress(event.progress);
    else if (event.type === 'result' && event.success) result = event.result;
    else if (event.type === 'error') throw new Error(event.error || 'Conversion failed');
  };
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    let newline = pending.indexOf('\n');
    while (newline >= 0) {
      consume(pending.slice(0, newline));
      pending = pending.slice(newline + 1);
      newline = pending.indexOf('\n');
    }
  }
  consume(pending + decoder.decode());
  if (!result) throw new Error('Conversion ended before the SVG was ready');
  return result;
}
