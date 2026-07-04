import { pageAtCharOffset, type CharPageMap } from "./char-page-map.js";

export interface TextSubChunk {
  contenido: string;
  start: number;
  pagina: number;
}

function findBreakPoint(text: string, start: number, maxEnd: number): number {
  if (maxEnd >= text.length) {
    return text.length;
  }

  const window = text.slice(start, maxEnd);
  const paragraphBreak = window.lastIndexOf("\n\n");
  if (paragraphBreak > window.length * 0.5) {
    return start + paragraphBreak + 2;
  }

  const lineBreak = window.lastIndexOf("\n");
  if (lineBreak > window.length * 0.5) {
    return start + lineBreak + 1;
  }

  const sentenceBreak = window.search(/[.!?]\s+(?=[A-Z0-9])/g);
  if (sentenceBreak !== -1 && sentenceBreak > window.length * 0.4) {
    const match = window.slice(sentenceBreak).match(/^[.!?]\s+/);
    const advance = match?.[0].length ?? 2;
    return start + sentenceBreak + advance;
  }

  return maxEnd;
}

export function splitLongText(
  map: CharPageMap,
  sectionStart: number,
  sectionEnd: number,
  maxCaracteres: number,
  overlap: number,
): TextSubChunk[] {
  const rawText = map.text.slice(sectionStart, sectionEnd);
  const trimOffset = rawText.length - rawText.trimStart().length;
  const text = rawText.trim();

  if (text.length === 0) {
    return [];
  }

  const contentStart = sectionStart + trimOffset;

  if (text.length <= maxCaracteres) {
    return [
      {
        contenido: text,
        start: contentStart,
        pagina: pageAtCharOffset(map, contentStart),
      },
    ];
  }

  const subChunks: TextSubChunk[] = [];
  let localStart = 0;

  while (localStart < text.length) {
    const absoluteStart = contentStart + localStart;
    const maxEnd = localStart + maxCaracteres;
    const breakAt =
      maxEnd >= text.length ? text.length : findBreakPoint(text, localStart, maxEnd);
    const localEnd = Math.max(breakAt, localStart + 1);

    const contenido = text.slice(localStart, localEnd).trim();
    if (contenido.length > 0) {
      subChunks.push({
        contenido,
        start: absoluteStart,
        pagina: pageAtCharOffset(map, absoluteStart),
      });
    }

    if (localEnd >= text.length) {
      break;
    }

    const nextStart = localEnd - overlap;
    localStart = nextStart <= localStart ? localEnd : nextStart;
  }

  return subChunks;
}
