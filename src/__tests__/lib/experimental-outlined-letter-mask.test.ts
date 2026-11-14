import { fillOutlinedLetterMask } from '@/lib/processing/experimental-outlined-letter-mask';

function mask(rows: string[]): Uint8Array {
  return Uint8Array.from(rows.join(''), pixel => Number(pixel));
}

it('fills an outlined glyph while preserving its enclosed counter', () => {
  const rows = [
    '00000000000',
    '01111111110',
    '01000000010',
    '01011111010',
    '01010001010',
    '01011111010',
    '01000000010',
    '01111111110',
    '00000000000',
  ];
  const expected = [
    '00000000000',
    '01111111110',
    '01111111110',
    '01111111110',
    '01110001110',
    '01111111110',
    '01111111110',
    '01111111110',
    '00000000000',
  ];
  expect(fillOutlinedLetterMask(mask(rows), 11, 9)).toEqual(mask(expected));
});

it('fills disconnected outlined strokes without joining them', () => {
  const rows = [
    '00000000000',
    '01110001110',
    '01010001010',
    '01110001110',
    '00000000000',
  ];
  const expected = [
    '00000000000',
    '01110001110',
    '01110001110',
    '01110001110',
    '00000000000',
  ];
  expect(fillOutlinedLetterMask(mask(rows), 11, 5)).toEqual(mask(expected));
});

it('does not mutate the supplied binary mask', () => {
  const rows = ['00000', '01110', '01010', '01110', '00000'];
  const source = mask(rows);
  fillOutlinedLetterMask(source, 5, 5);
  expect(source).toEqual(mask(rows));
});

it('rejects broken, clipped, empty, and invalid masks', () => {
  expect(() => fillOutlinedLetterMask(mask(['00000', '01110', '01000', '01110', '00000']), 5, 5))
    .toThrow('open or ambiguous contour');
  expect(() => fillOutlinedLetterMask(mask(['010', '010', '000']), 3, 3))
    .toThrow('touches the image boundary');
  expect(() => fillOutlinedLetterMask(mask(['000', '000', '000']), 3, 3))
    .toThrow('contains no outlines');
  expect(() => fillOutlinedLetterMask(Uint8Array.from([0, 2, 0]), 3, 1))
    .toThrow('pixels must be 0 or 1');
  expect(() => fillOutlinedLetterMask(Uint8Array.from([0]), 2, 1))
    .toThrow('dimensions must match');
});

it('rejects an ink component surrounding multiple separate regions', () => {
  const rows = [
    '0000000',
    '0111110',
    '0101010',
    '0111110',
    '0000000',
  ];
  expect(() => fillOutlinedLetterMask(mask(rows), 7, 5))
    .toThrow('open or ambiguous contour');
});
