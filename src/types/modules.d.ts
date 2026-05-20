declare module 'potrace' {
  interface PotraceOptions {
    turdSize?: number;
    alphaMax?: number;
    optTolerance?: number;
    threshold?: number;
    color?: string;
    background?: string;
    turnPolicy?: 'black' | 'white' | 'left' | 'right' | 'minority' | 'majority';
    steps?: number;
  }

  type Callback = (err: Error | null, svg: string) => void;

  export function trace(
    input: Buffer | string,
    options: PotraceOptions,
    callback: Callback,
  ): void;

  export function trace(
    input: Buffer | string,
    callback: Callback,
  ): void;

  export function posterize(
    input: Buffer | string,
    options: PotraceOptions,
    callback: Callback,
  ): void;

  export function posterize(
    input: Buffer | string,
    callback: Callback,
  ): void;
}

declare module 'imagetracerjs' {
  interface ImageData {
    width: number;
    height: number;
    data: Uint8ClampedArray;
  }

  interface Options {
    ltres?: number;
    qtres?: number;
    pathomit?: number;
    colorsampling?: number;
    numberofcolors?: number;
    strokewidth?: number;
    scale?: number;
    blurradius?: number;
  }

  const imageTracer: {
    imagedataToSVG: (imageData: ImageData, options?: Options) => string;
  };
  export default imageTracer;
}
