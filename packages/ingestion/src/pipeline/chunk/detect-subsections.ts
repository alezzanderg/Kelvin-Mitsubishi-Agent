import type { ParsedPage } from "../../types/parsed-document.js";
import {
  alphabeticRatio,
  isCrossReferenceTitle,
  isPredominantlyUppercase,
  shouldIgnoreAsSectionHeader,
} from "./section-filters.js";

export interface SubsectionHit {
  id: string;
  titulo: string;
  pagina: number;
  linea: string;
}

const SUBSECTION_PATTERN = /^(\d{1,2})-(\d{1,2})\.\s+(.+)$/;

export function detectSubsectionInLine(line: string): { id: string; titulo: string } | null {
  const trimmed = line.trim();
  if (shouldIgnoreAsSectionHeader(trimmed)) {
    return null;
  }

  const match = SUBSECTION_PATTERN.exec(trimmed);
  if (!match) {
    return null;
  }

  const titulo = match[3]?.trim() ?? "";
  if (titulo.length === 0) {
    return null;
  }

  if (alphabeticRatio(titulo) < 0.6) {
    return null;
  }

  if (!isPredominantlyUppercase(titulo)) {
    return null;
  }

  if (isCrossReferenceTitle(titulo)) {
    return null;
  }

  return {
    id: `${String(match[1])}-${String(match[2])}`,
    titulo,
  };
}

export function detectSubsectionsInPage(page: ParsedPage): SubsectionHit[] {
  const hits: SubsectionHit[] = [];

  for (const line of page.texto.split("\n")) {
    const detected = detectSubsectionInLine(line);
    if (!detected) {
      continue;
    }

    hits.push({
      id: detected.id,
      titulo: detected.titulo,
      pagina: page.numero,
      linea: line.trim(),
    });
  }

  return hits;
}

export function detectSubsectionsInDocument(paginas: ParsedPage[]): SubsectionHit[] {
  const seenIds = new Set<string>();
  const hits: SubsectionHit[] = [];
  const sortedPages = [...paginas].sort((a, b) => a.numero - b.numero);

  for (const page of sortedPages) {
    for (const hit of detectSubsectionsInPage(page)) {
      if (seenIds.has(hit.id)) {
        continue;
      }
      seenIds.add(hit.id);
      hits.push(hit);
    }
  }

  return hits;
}
