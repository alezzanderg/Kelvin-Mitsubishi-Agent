import type { NarrativeSegment } from "./narrative-text.js";

export interface PageCharRange {
  pagina: number;
  start: number;
  end: number;
}

export function buildPageCharRanges(segments: NarrativeSegment[]): PageCharRange[] {
  const ranges: PageCharRange[] = [];
  let offset = 0;

  for (const [index, segment] of segments.entries()) {
    const start = offset;
    offset += segment.texto.length;
    ranges.push({ pagina: segment.pagina, start, end: offset });

    if (index < segments.length - 1) {
      offset += 2;
    }
  }

  return ranges;
}

export function findOffsetInPageRange(
  text: string,
  rangeStart: number,
  rangeEnd: number,
  needle: string,
): number | null {
  const slice = text.slice(rangeStart, rangeEnd);
  const localIndex = slice.indexOf(needle);
  if (localIndex === -1) {
    return null;
  }
  return rangeStart + localIndex;
}
