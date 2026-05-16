export function mergeSvgWithTextPaths(
  tracedSvg: string,
  textPaths: string,
): string {
  if (!textPaths || textPaths.trim().length === 0) return tracedSvg;

  const closingIdx = tracedSvg.lastIndexOf('</svg>');
  if (closingIdx === -1) return tracedSvg;

  return (
    tracedSvg.slice(0, closingIdx) +
    '\n' +
    textPaths +
    '\n' +
    tracedSvg.slice(closingIdx)
  );
}
