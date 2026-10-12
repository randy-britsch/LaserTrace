import sharp from 'sharp';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const OUT_DIR = path.join(__dirname, '..', 'public', 'samples');

async function generateAll() {
  const samples = [
    {
      filename: 'wildflower.png',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500">
  <rect width="500" height="500" fill="#ffffff"/>
  <g stroke="#263b32" stroke-linecap="round" stroke-linejoin="round">
    <path d="M250 265 C247 320 253 375 250 438" fill="none" stroke-width="18"/>
    <path d="M247 370 C195 321 139 326 126 350 C157 391 206 401 247 370Z" fill="#80ad79" stroke-width="12"/>
    <path d="M253 405 C300 354 351 357 372 380 C342 418 298 433 253 405Z" fill="#80ad79" stroke-width="12"/>
    <path d="M144 353 C178 355 210 365 239 379 M355 383 C322 389 292 401 262 415" fill="none" stroke-width="7"/>
    <g transform="translate(250 178)" stroke="#6b3544" stroke-width="11">
      <ellipse cy="-60" rx="34" ry="58" fill="#e98679"/>
      <ellipse cy="-60" rx="34" ry="58" fill="#e98679" transform="rotate(60)"/>
      <ellipse cy="-60" rx="34" ry="58" fill="#e98679" transform="rotate(120)"/>
      <ellipse cy="-60" rx="34" ry="58" fill="#e98679" transform="rotate(180)"/>
      <ellipse cy="-60" rx="34" ry="58" fill="#e98679" transform="rotate(240)"/>
      <ellipse cy="-60" rx="34" ry="58" fill="#e98679" transform="rotate(300)"/>
      <circle r="43" fill="#f0bd52" stroke="#6b3544" stroke-width="11"/>
    </g>
  </g>
</svg>`,
    },
    {
      filename: 'mountain-badge.png',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500">
  <defs><clipPath id="badge"><circle cx="250" cy="250" r="206"/></clipPath></defs>
  <rect width="500" height="500" fill="#ffffff"/>
  <g clip-path="url(#badge)" stroke="#24384a" stroke-linejoin="round" stroke-width="13">
    <path d="M0 0H500V500H0Z" fill="#e8f0e9" stroke="none"/>
    <circle cx="352" cy="145" r="51" fill="#edb84c" stroke="none"/>
    <path d="M18 374 166 172 310 374Z" fill="#6d9c8c"/>
    <path d="m119 238 47-66 49 69-39-20-22 25Z" fill="#ffffff" stroke-width="9"/>
    <path d="m166 374 164-220 167 220Z" fill="#d7835f"/>
    <path d="m274 224 56-70 59 78-47-24-27 27Z" fill="#ffffff" stroke-width="9"/>
    <path d="M0 374 Q126 340 250 378 T500 368V500H0Z" fill="#426c53" stroke="none"/>
    <path d="M72 395 105 325 138 395Z M91 394V428 M365 395 398 325 431 395Z M384 394V428" fill="#284936" stroke-width="10"/>
  </g>
  <circle cx="250" cy="250" r="213" fill="none" stroke="#24384a" stroke-width="14"/>
</svg>`,
    },
    {
      filename: 'sailboat.png',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500">
  <rect width="500" height="500" fill="#ffffff"/>
  <circle cx="367" cy="126" r="51" fill="#edb84c" stroke="#25394b" stroke-width="12"/>
  <path d="M247 91V329" fill="none" stroke="#25394b" stroke-linecap="round" stroke-width="15"/>
  <path d="M228 117 116 286H228Z" fill="#e98679" stroke="#25394b" stroke-linejoin="round" stroke-width="13"/>
  <path d="M266 127 390 286H266Z" fill="#80adcf" stroke="#25394b" stroke-linejoin="round" stroke-width="13"/>
  <path d="M92 309H410L362 376H151Z" fill="#25394b" stroke="#1c2d3b" stroke-linejoin="round" stroke-width="13"/>
  <path d="M74 407Q126 379 178 407T282 407T386 407T490 407" fill="none" stroke="#5c9eaa" stroke-linecap="round" stroke-width="18"/>
  <path d="M35 449Q87 421 139 449T243 449T347 449T451 449" fill="none" stroke="#5c9eaa" stroke-linecap="round" stroke-width="14"/>
</svg>`,
    },
  ];

  for (const sample of samples) {
    await sharp(Buffer.from(sample.svg)).png().toFile(path.join(OUT_DIR, sample.filename));
    console.log(`${sample.filename}  500x500 done`);
  }
}

generateAll().catch(e => { console.error(e); process.exit(1); });
