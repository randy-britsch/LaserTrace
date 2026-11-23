import { assessSmallSatinQuality } from '@/lib/embroidery/small-satin-quality';

const svg = (paths: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100" data-source-width="100">
  <g id="engraving-paths">${paths}</g>
</svg>`;

it('flags dense traced detail at a small satin width', () => {
  const details = Array.from({ length: 100 }, (_, index) => {
    const x = 12 + (index % 10) * 7;
    const y = 20 + Math.floor(index / 10) * 5;
    return `<path d="M${x} ${y} V${y + 3}" stroke="#111"/>`;
  }).join('');
  const dense = svg(`<path d="M5 5 V95 H95 V5 H5" stroke="#111"/>${details}`);
  const warning = assessSmallSatinQuality(dense, 40);
  expect(warning?.originalPaths).toBe(101);
  expect(assessSmallSatinQuality(dense, 75)).toBeNull();
});

it('does not flag a simple traced outline or an authored SVG', () => {
  const simple = svg('<path d="M10 10 V90 H90" stroke="#111"/><path d="M30 60 H70" stroke="#111"/>');
  expect(assessSmallSatinQuality(simple, 40)).toBeNull();
  expect(assessSmallSatinQuality(simple.replace(' data-source-width="100"', ''), 40)).toBeNull();
});
