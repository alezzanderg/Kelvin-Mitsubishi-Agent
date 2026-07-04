import type { NarrativeSegment } from "./narrative-text.js";

export interface CharPageMap {
  text: string;
  /** Página correspondiente a cada índice de carácter en `text` */
  pageAtOffset: number[];
}

export function buildCharPageMap(segments: NarrativeSegment[]): CharPageMap {
  let text = "";
  const pageAtOffset: number[] = [];

  for (const [index, segment] of segments.entries()) {
    for (const _char of segment.texto) {
      pageAtOffset.push(segment.pagina);
    }
    text += segment.texto;

    if (index < segments.length - 1) {
      text += "\n\n";
      pageAtOffset.push(segment.pagina);
      pageAtOffset.push(segment.pagina);
    }
  }

  return { text, pageAtOffset };
}

export function pageAtCharOffset(map: CharPageMap, offset: number): number {
  if (map.pageAtOffset.length === 0) {
    return 1;
  }
  const clamped = Math.max(0, Math.min(offset, map.pageAtOffset.length - 1));
  return map.pageAtOffset[clamped] ?? map.pageAtOffset[0] ?? 1;
}
