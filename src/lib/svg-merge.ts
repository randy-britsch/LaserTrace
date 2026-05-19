export function mergeSvgWithTextPaths(
  tracedSvg: string,
  textPaths: string,
  expandHeight?: number,
): string {
  if (!textPaths || textPaths.trim().length === 0) {
    if (!expandHeight) return tracedSvg;
  }

  let svg = tracedSvg;

  if (expandHeight && expandHeight > 0) {
    const vbMatch = svg.match(/viewBox="([^"]*)"/);
    if (vbMatch) {
      const parts = vbMatch[1].split(/\s+/).map(Number);
      const [minX, minY, vbW, vbH] = parts;
      const newVbH = vbH + expandHeight;
      svg = svg.replace(
        /viewBox="[^"]*"/,
        `viewBox="${minX} ${minY} ${vbW} ${newVbH}"`,
      );
    }
    svg = svg.replace(
      /height="[^"]*"/,
      `height="${expandHeight > 0 ? '100%' : '$&'}"`,
    );
  }

  if (!textPaths || textPaths.trim().length === 0) return svg;

  const closingIdx = svg.lastIndexOf('</svg>');
  if (closingIdx === -1) return svg;

  return (
    svg.slice(0, closingIdx) +
    '\n' +
    textPaths +
    '\n' +
    svg.slice(closingIdx)
  );
}
