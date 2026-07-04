import type { ParsedPage } from "../../types/parsed-document.js";

export interface Chapter {
  numero: number | null;
  titulo: string;
  paginaInicio: number;
  paginaFin: number;
}

const DOT_LEADER_PAGE = /[·\u00B7]{2,}\s*(\d+)\s*$/u;
const CONTENTS_ENTRY_SINGLE_LINE =
  /^(\d+)\.\s+(.+?)[·\u00B7]{2,}\s*(\d+)\s*$/u;
const CONTENTS_ENTRY_START = /^(\d+)\.\s+(.+)$/;
const BULLET_ENTRY_SINGLE_LINE =
  /^[•\u2022]\s+(.+?)[·\u00B7]{2,}\s*(\d+)\s*$/u;
const BULLET_ENTRY_START = /^[•\u2022]\s+(.+)$/;

interface ContentsDraft {
  numero: number | null;
  tituloParts: string[];
}

function normalizeTitle(parts: string[]): string {
  return parts
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasInlinePageNumber(line: string): boolean {
  return DOT_LEADER_PAGE.test(line);
}

function pushChapter(
  chapters: Omit<Chapter, "paginaFin">[],
  numero: number | null,
  tituloParts: string[],
  paginaInicio: number,
): void {
  const titulo = normalizeTitle(tituloParts);
  if (titulo.length > 0 && paginaInicio > 0) {
    chapters.push({ numero, titulo, paginaInicio });
  }
}

export function parseContentsText(text: string): Omit<Chapter, "paginaFin">[] {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && line !== "CONTENTS");

  const chapters: Omit<Chapter, "paginaFin">[] = [];
  let draft: ContentsDraft | null = null;

  for (const line of lines) {
    const numberedSingle = CONTENTS_ENTRY_SINGLE_LINE.exec(line);
    if (numberedSingle) {
      draft = null;
      pushChapter(
        chapters,
        Number(numberedSingle[1]),
        [numberedSingle[2]?.trim() ?? ""],
        Number(numberedSingle[3]),
      );
      continue;
    }

    const bulletSingle = BULLET_ENTRY_SINGLE_LINE.exec(line);
    if (bulletSingle) {
      draft = null;
      pushChapter(chapters, null, [bulletSingle[1]?.trim() ?? ""], Number(bulletSingle[2]));
      continue;
    }

    const numberedStart = CONTENTS_ENTRY_START.exec(line);
    if (numberedStart && !hasInlinePageNumber(line)) {
      draft = {
        numero: Number(numberedStart[1]),
        tituloParts: [numberedStart[2]?.trim() ?? ""],
      };
      continue;
    }

    const bulletStart = BULLET_ENTRY_START.exec(line);
    if (bulletStart && !hasInlinePageNumber(line)) {
      draft = {
        numero: null,
        tituloParts: [bulletStart[1]?.trim() ?? ""],
      };
      continue;
    }

    if (draft) {
      const endMatch = line.match(/^(.+?)[·\u00B7]{2,}\s*(\d+)\s*$/u);
      if (endMatch) {
        draft.tituloParts.push(endMatch[1]?.trim() ?? "");
        pushChapter(chapters, draft.numero, draft.tituloParts, Number(endMatch[2]));
        draft = null;
      } else {
        draft.tituloParts.push(line);
      }
    }
  }

  return chapters;
}

function countContentsEntries(text: string): number {
  return parseContentsText(text).length;
}

export function findContentsPage(paginas: ParsedPage[]): ParsedPage | null {
  for (const page of paginas.slice(0, 12)) {
    const entries = countContentsEntries(page.texto);
    if (entries >= 3) {
      return page;
    }
    if (page.texto.includes("CONTENTS") && entries >= 2) {
      return page;
    }
  }
  return null;
}

export function parseChaptersFromDocument(
  paginas: ParsedPage[],
  totalPaginas: number,
): Chapter[] {
  const contentsPage = findContentsPage(paginas);
  if (!contentsPage) {
    return [];
  }

  const parsed = parseContentsText(contentsPage.texto);
  if (parsed.length === 0) {
    return [];
  }

  return parsed.map((chapter, index) => {
    const nextChapter = parsed[index + 1];
    const paginaFin = nextChapter ? nextChapter.paginaInicio - 1 : totalPaginas;
    return { ...chapter, paginaFin: Math.max(paginaFin, chapter.paginaInicio) };
  });
}
