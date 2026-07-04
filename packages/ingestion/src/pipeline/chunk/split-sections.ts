import type { ParsedDocument } from "../../types/parsed-document.js";
import type { CharPageMap } from "./char-page-map.js";
import type { NarrativeSegment } from "./narrative-text.js";
import { buildPageCharRanges, findOffsetInPageRange } from "./page-char-ranges.js";
import { parseChaptersFromDocument, type Chapter } from "./parse-contents.js";
import {
  detectSubsectionsInDocument,
  type SubsectionHit,
} from "./detect-subsections.js";

/**
 * Filtros aplicados a subsecciones (en detect-subsections.ts):
 * - Título predominantemente mayúsculas (≥70%)
 * - Sin referencias cruzadas (títulos que terminan exactamente en '.)')
 * - Dedupe por código: primera aparición gana
 */

export interface TextSection {
  seccion: string;
  capitulo: string;
  paginaInicio: number;
  start: number;
  end: number;
}

export interface SubsectionNode {
  id: string;
  titulo: string;
  pagina: number;
}

export interface ChapterNode {
  numero: number | null;
  titulo: string;
  paginaInicio: number;
  paginaFin: number;
  subsecciones: SubsectionNode[];
}

export interface SectionHierarchy {
  capitulos: ChapterNode[];
}

function findChapterIndexForPage(chapters: Chapter[], pagina: number): number | null {
  const index = chapters.findIndex(
    (chapter) => pagina >= chapter.paginaInicio && pagina <= chapter.paginaFin,
  );
  return index === -1 ? null : index;
}

function assignSubsectionsToChapters(
  chapters: Chapter[],
  subsections: SubsectionHit[],
): Map<number, SubsectionHit[]> {
  const byChapter = new Map<number, SubsectionHit[]>();

  chapters.forEach((_, index) => {
    byChapter.set(index, []);
  });

  for (const subsection of subsections) {
    const chapterIndex = findChapterIndexForPage(chapters, subsection.pagina);
    if (chapterIndex === null) {
      continue;
    }
    byChapter.get(chapterIndex)?.push(subsection);
  }

  for (const hits of byChapter.values()) {
    hits.sort((a, b) => a.pagina - b.pagina || a.id.localeCompare(b.id));
  }

  return byChapter;
}

function buildChapterLabel(chapter: Chapter): string {
  if (chapter.numero === null) {
    return chapter.titulo;
  }
  return `${String(chapter.numero)}. ${chapter.titulo}`;
}

function buildSubsectionLabel(hit: SubsectionHit): string {
  return `${hit.id}. ${hit.titulo}`;
}

interface SectionBoundary {
  offset: number;
  pagina: number;
  seccion: string;
  capitulo: string;
}

function resolveBoundaryOffset(
  map: CharPageMap,
  pageRanges: ReturnType<typeof buildPageCharRanges>,
  pagina: number,
  linea: string,
): number | null {
  const range = pageRanges.find((entry) => entry.pagina === pagina);
  if (!range) {
    return null;
  }

  const fromLine = findOffsetInPageRange(map.text, range.start, range.end, linea);
  if (fromLine !== null) {
    return fromLine;
  }

  return range.start;
}

function buildBoundaries(
  map: CharPageMap,
  segments: NarrativeSegment[],
  chapters: Chapter[],
  subsectionsByChapter: Map<number, SubsectionHit[]>,
): SectionBoundary[] {
  const pageRanges = buildPageCharRanges(segments);
  const boundaries: SectionBoundary[] = [];

  chapters.forEach((chapter, chapterIndex) => {
    const chapterLabel = buildChapterLabel(chapter);
    const chapterSubs = subsectionsByChapter.get(chapterIndex) ?? [];
    const chapterStartRange = pageRanges.find((r) => r.pagina === chapter.paginaInicio);

    if (chapterSubs.length === 0 && chapterStartRange) {
      boundaries.push({
        offset: chapterStartRange.start,
        pagina: chapter.paginaInicio,
        seccion: chapterLabel,
        capitulo: chapterLabel,
      });
      return;
    }

    for (const subsection of chapterSubs) {
      const offset = resolveBoundaryOffset(map, pageRanges, subsection.pagina, subsection.linea);
      if (offset === null) {
        continue;
      }

      boundaries.push({
        offset,
        pagina: subsection.pagina,
        seccion: buildSubsectionLabel(subsection),
        capitulo: chapterLabel,
      });
    }
  });

  boundaries.sort((a, b) => a.offset - b.offset || a.pagina - b.pagina);

  const deduped: SectionBoundary[] = [];
  for (const boundary of boundaries) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.offset === boundary.offset && prev.seccion === boundary.seccion) {
      continue;
    }
    deduped.push(boundary);
  }

  return deduped;
}

export function detectSectionHierarchy(
  document: ParsedDocument,
  _map: CharPageMap,
): SectionHierarchy {
  const chapters = parseChaptersFromDocument(document.paginas, document.total_paginas);
  const subsections = detectSubsectionsInDocument(document.paginas);
  const subsectionsByChapter = assignSubsectionsToChapters(chapters, subsections);

  const capitulos: ChapterNode[] = chapters.map((chapter, chapterIndex) => ({
    numero: chapter.numero,
    titulo: chapter.titulo,
    paginaInicio: chapter.paginaInicio,
    paginaFin: chapter.paginaFin,
    subsecciones: (subsectionsByChapter.get(chapterIndex) ?? []).map((hit) => ({
      id: hit.id,
      titulo: hit.titulo,
      pagina: hit.pagina,
    })),
  }));

  return { capitulos };
}

export function splitIntoSections(
  document: ParsedDocument,
  map: CharPageMap,
  segments: NarrativeSegment[],
  porSeccion: boolean,
): TextSection[] {
  if (!porSeccion || map.text.trim().length === 0) {
    return [
      {
        seccion: "documento",
        capitulo: "documento",
        paginaInicio: segments[0]?.pagina ?? 1,
        start: 0,
        end: map.text.length,
      },
    ];
  }

  const chapters = parseChaptersFromDocument(document.paginas, document.total_paginas);
  if (chapters.length === 0) {
    return [
      {
        seccion: "general",
        capitulo: "general",
        paginaInicio: segments[0]?.pagina ?? 1,
        start: 0,
        end: map.text.length,
      },
    ];
  }

  const subsections = detectSubsectionsInDocument(document.paginas);
  const subsectionsByChapter = assignSubsectionsToChapters(chapters, subsections);
  const boundaries = buildBoundaries(map, segments, chapters, subsectionsByChapter);

  if (boundaries.length === 0) {
    return chapters.map((chapter, index) => {
      const startRange = buildPageCharRanges(segments).find(
        (r) => r.pagina === chapter.paginaInicio,
      );
      const nextChapter = chapters[index + 1];
      const endRange = nextChapter
        ? buildPageCharRanges(segments).find((r) => r.pagina === nextChapter.paginaInicio)
        : undefined;

      return {
        seccion: buildChapterLabel(chapter),
        capitulo: buildChapterLabel(chapter),
        paginaInicio: chapter.paginaInicio,
        start: startRange?.start ?? 0,
        end: endRange?.start ?? map.text.length,
      };
    });
  }

  return boundaries.map((boundary, index) => {
    const next = boundaries[index + 1];
    return {
      seccion: boundary.seccion,
      capitulo: boundary.capitulo,
      paginaInicio: boundary.pagina,
      start: boundary.offset,
      end: next?.offset ?? map.text.length,
    };
  });
}
