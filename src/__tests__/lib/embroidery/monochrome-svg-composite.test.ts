import sharp from 'sharp';
import { compositeMonochromeSvgForEmbroidery } from '@/lib/embroidery/monochrome-svg-composite';

jest.setTimeout(30_000);

describe('compositeMonochromeSvgForEmbroidery', () => {
  it('turns light overlay details into holes in a flattened dark shape', async () => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">
      <rect width="100" height="100" fill="rgb(255,255,255)"/>
      <path d="M20 20H80V80H20Z" fill="rgb(0,0,0)"/>
      <path d="M49 25H51V75H49Z" fill="rgb(250,250,250)"/>
    </svg>`;

    const result = await compositeMonochromeSvgForEmbroidery(source);
    expect(result).not.toBeNull();

    const { data, info } = await sharp(Buffer.from(result!))
      .flatten({ background: '#ffffff' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixelAt = (x: number, y: number) => {
      const index = (y * info.width + x) * info.channels;
      return [data[index], data[index + 1], data[index + 2]];
    };

    expect(pixelAt(Math.round(info.width * 0.5), Math.round(info.height * 0.5))).toEqual([255, 255, 255]);
    expect(pixelAt(Math.round(info.width * 0.4), Math.round(info.height * 0.5))).toEqual([0, 0, 0]);
  });

  it('leaves genuinely colored SVG artwork unchanged', async () => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="white"/><circle cx="50" cy="50" r="30" fill="#c02040"/></svg>`;
    await expect(compositeMonochromeSvgForEmbroidery(source)).resolves.toBeNull();
  });

  it('leaves grayscale artwork with meaningful midtones unchanged', async () => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="white"/><rect x="10" y="10" width="80" height="80" fill="#202020"/><rect x="25" y="25" width="50" height="50" fill="#888888"/></svg>`;
    await expect(compositeMonochromeSvgForEmbroidery(source)).resolves.toBeNull();
  });

  it('uses a dark canvas as fabric for light monochrome artwork', async () => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100" height="100" fill="black"/><circle cx="50" cy="50" r="30" fill="white"/></svg>`;
    const result = await compositeMonochromeSvgForEmbroidery(source);
    expect(result).not.toBeNull();
    const { data, info } = await sharp(Buffer.from(result!))
      .flatten({ background: '#ffffff' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixelAt = (x: number, y: number) => {
      const index = (y * info.width + x) * info.channels;
      return [data[index], data[index + 1], data[index + 2]];
    };

    expect(pixelAt(Math.round(info.width / 2), Math.round(info.height / 2))).toEqual([0, 0, 0]);
    expect(pixelAt(Math.round(info.width * 0.1), Math.round(info.height * 0.1))).toEqual([255, 255, 255]);
  });

  it('composites light cutouts on transparent monochrome artwork', async () => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="30" fill="black"/><path d="M49 25H51V75H49Z" fill="white"/></svg>`;
    const result = await compositeMonochromeSvgForEmbroidery(source);
    expect(result).not.toBeNull();
    const { data, info } = await sharp(Buffer.from(result!))
      .flatten({ background: '#ffffff' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixelAt = (x: number, y: number) => {
      const index = (y * info.width + x) * info.channels;
      return [data[index], data[index + 1], data[index + 2]];
    };

    expect(pixelAt(Math.round(info.width * 0.5), Math.round(info.height * 0.5))).toEqual([255, 255, 255]);
    expect(pixelAt(Math.round(info.width * 0.4), Math.round(info.height * 0.5))).toEqual([0, 0, 0]);
  });
});
