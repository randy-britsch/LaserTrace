import sharp from 'sharp';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const OUT_DIR = path.join(__dirname, '..', 'public', 'samples');

async function generateAll() {
  // 1. Star Logo - 500x500 crisp black turbine on white
  const blades = [0, 60, 120, 180, 240, 300].map(a => {
    const r = 190, ir = 45, hw = 28;
    const a1 = (a - hw) * Math.PI / 180;
    const a2 = a * Math.PI / 180;
    const a3 = (a + hw) * Math.PI / 180;
    return `<path d="M0,0 L${ir*Math.cos(a1)},${ir*Math.sin(a1)} L${r*Math.cos(a2)},${r*Math.sin(a2)} L${ir*Math.cos(a3)},${ir*Math.sin(a3)} Z" fill="black"/>`;
  }).join('\n    ');

  const starSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500">
  <rect width="500" height="500" fill="white"/>
  <g transform="translate(250,250)">
    ${blades}
  </g>
</svg>`;
  await sharp(Buffer.from(starSvg)).png().toFile(path.join(OUT_DIR, 'star-logo.png'));
  console.log('star-logo.png  500x500 done');

  // 2. Line Art - bold geometric pattern (circles + crosshairs + rounded rect)
  const lineArtSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500">
  <rect width="500" height="500" fill="white"/>
  <circle cx="250" cy="250" r="210" fill="none" stroke="black" stroke-width="10"/>
  <circle cx="250" cy="250" r="145" fill="none" stroke="black" stroke-width="8"/>
  <circle cx="250" cy="250" r="80" fill="none" stroke="black" stroke-width="6"/>
  <circle cx="250" cy="250" r="25" fill="black"/>
  <line x1="40" y1="250" x2="460" y2="250" stroke="black" stroke-width="7"/>
  <line x1="250" y1="40" x2="250" y2="460" stroke="black" stroke-width="7"/>
  <line x1="104" y1="104" x2="396" y2="396" stroke="black" stroke-width="5"/>
  <line x1="396" y1="104" x2="104" y2="396" stroke="black" stroke-width="5"/>
  <rect x="100" y="100" width="300" height="300" rx="20" fill="none" stroke="black" stroke-width="6"/>
</svg>`;
  await sharp(Buffer.from(lineArtSvg)).png().toFile(path.join(OUT_DIR, 'line-art.png'));
  console.log('line-art.png   500x500 done');

  // 3. Depth Rings - sharp-boundary concentric rings with distinct gray levels
  // Four distinct gray levels (0, 85, 170, 255) arranged so adjacent rings
  // always cross the binary threshold at 128:
  // - Trace Image captures every boundary (multiple circles)
  // - Deep Relief gets 4 meaningful depth layers
  const bands = [
    { r: 230, gray: 170 },
    { r: 200, gray: 0   },
    { r: 170, gray: 255 },
    { r: 140, gray: 85  },
    { r: 110, gray: 170 },
    { r: 80,  gray: 0   },
    { r: 50,  gray: 255 },
    { r: 25,  gray: 85  },
  ];
  const rings = bands
    .map(b => `  <circle cx="250" cy="250" r="${b.r}" fill="rgb(${b.gray},${b.gray},${b.gray})"/>`)
    .join('\n');

  const ringsSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500">
  <rect width="500" height="500" fill="white"/>
${rings}
</svg>`;
  await sharp(Buffer.from(ringsSvg)).png().toFile(path.join(OUT_DIR, 'depth-rings.png'));
  console.log('depth-rings.png 500x500 done');
}

generateAll().catch(e => { console.error(e); process.exit(1); });
