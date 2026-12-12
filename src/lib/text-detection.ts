export interface TextRegion {
  id: string;
  text: string;
  confidence: number;
  bbox: { x: number; y: number; width: number; height: number };
  baseline: { x0: number; y0: number; x1: number; y1: number };
  fontSize: number;
}

export interface TextDetectionResult {
  regions: TextRegion[];
  imageWidth: number;
  imageHeight: number;
}

interface TesseractWord {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  baseline: { x0: number; y0: number; x1: number; y1: number };
}

const MIN_CONFIDENCE = 70;
const LINE_OVERLAP_THRESHOLD = 0.5;

export function estimateFontSize(bbox: { width: number; height: number }): number {
  return Math.round(bbox.height * 0.85);
}

export function filterAndGroupWords(
  words: TesseractWord[],
  _imageWidth: number,
  _imageHeight: number,
): TextRegion[] {
  const filtered = words.filter(
    w => w.confidence >= MIN_CONFIDENCE
      && w.text.trim().length > 1
      && /[a-zA-Z0-9]/.test(w.text)
      && !isAmbiguousShortAlphaNumericToken(w.text),
  );

  if (filtered.length === 0) return [];

  // Group words into lines by vertical overlap
  const lines: TesseractWord[][] = [];

  for (const word of filtered) {
    const wordMidY = (word.bbox.y0 + word.bbox.y1) / 2;
    const wordH = word.bbox.y1 - word.bbox.y0;
    let placed = false;

    for (const line of lines) {
      const rep = line[0];
      const lineMidY = (rep.bbox.y0 + rep.bbox.y1) / 2;
      const lineH = rep.bbox.y1 - rep.bbox.y0;
      const overlap = Math.abs(wordMidY - lineMidY);
      if (overlap < Math.max(wordH, lineH) * LINE_OVERLAP_THRESHOLD) {
        line.push(word);
        placed = true;
        break;
      }
    }

    if (!placed) {
      lines.push([word]);
    }
  }

  // Sort words within each line left-to-right
  for (const line of lines) {
    line.sort((a, b) => a.bbox.x0 - b.bbox.x0);
  }

  // Build TextRegion per line
  const regions: TextRegion[] = lines.map((line, i) => {
    const text = line.map(w => w.text).join(' ');
    const x = Math.min(...line.map(w => w.bbox.x0));
    const y = Math.min(...line.map(w => w.bbox.y0));
    const x1 = Math.max(...line.map(w => w.bbox.x1));
    const y1 = Math.max(...line.map(w => w.bbox.y1));
    const avgConfidence = line.reduce((sum, w) => sum + w.confidence, 0) / line.length;
    const bbox = { x, y, width: x1 - x, height: y1 - y };
    const baseline = {
      x0: line[0].baseline.x0,
      y0: line[0].baseline.y0,
      x1: line[line.length - 1].baseline.x1,
      y1: line[line.length - 1].baseline.y1,
    };

    return {
      id: `text-region-${i}`,
      text,
      confidence: Math.round(avgConfidence),
      bbox,
      baseline,
      fontSize: estimateFontSize(bbox),
    };
  });

  // Sort top-to-bottom
  regions.sort((a, b) => a.bbox.y - b.bbox.y);
  regions.forEach((r, i) => { r.id = `text-region-${i}`; });

  return regions;
}

function isAmbiguousShortAlphaNumericToken(text: string): boolean {
  const token = text.trim().replace(/[^a-z0-9]/gi, '');
  return token.length === 2 && /[a-z]/i.test(token) && /\d/.test(token);
}

export async function detectText(imageDataUrl: string): Promise<TextDetectionResult> {
  const Tesseract = await import('tesseract.js');

  const worker = await Tesseract.createWorker('eng');

  const timeoutMs = 30000;
  let result;
  try {
    result = await Promise.race([
      worker.recognize(imageDataUrl, {}, { blocks: true }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('OCR timed out')), timeoutMs),
      ),
    ]);
  } catch (err) {
    await worker.terminate();
    throw err;
  }

  await worker.terminate();

  // v7: words are nested in blocks → paragraphs → lines → words
  // baseline only exists on Line, not Word
  const words: TesseractWord[] = [];
  if (result.data.blocks) {
    for (const block of result.data.blocks) {
      if (!block.paragraphs) continue;
      for (const paragraph of block.paragraphs) {
        if (!paragraph.lines) continue;
        for (const line of paragraph.lines) {
          if (!line.words) continue;
          for (const word of line.words) {
            words.push({
              text: word.text.trim(),
              confidence: word.confidence,
              bbox: word.bbox,
              baseline: line.baseline,
            });
          }
        }
      }
    }
  }

  const regions = filterAndGroupWords(words, 0, 0);

  return {
    regions,
    imageWidth: 0,
    imageHeight: 0,
  };
}
