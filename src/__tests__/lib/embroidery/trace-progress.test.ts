/** @jest-environment node */

import { readConversionResponse } from '@/lib/embroidery/trace-progress';

it('reports actual work records even when the network splits a record', async () => {
  const encoder = new TextEncoder();
  const chunks = [
    '{"type":"progress","progress":{"stage":"vectorize","completed":1,',
    '"total":2,"detail":"Thinning pass 3","overallCompleted":6,"overallTotal":11}}\n',
    '{"type":"result","success":true,"result":{"svg":"<svg/>","pathCount":1}}\n',
  ];
  const response = new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  }), { headers: { 'Content-Type': 'application/x-ndjson' } });
  const onProgress = jest.fn();

  const result = await readConversionResponse(response, onProgress);

  expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({
    stage: 'vectorize', completed: 1, total: 2, overallCompleted: 6,
  }));
  expect(result.svg).toBe('<svg/>');
});

it('surfaces a streamed conversion error', async () => {
  const response = new Response('{"type":"error","error":"Trace failed"}\n', {
    headers: { 'Content-Type': 'application/x-ndjson' },
  });
  await expect(readConversionResponse(response, jest.fn())).rejects.toThrow('Trace failed');
});
