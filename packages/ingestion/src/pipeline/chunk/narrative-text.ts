import type { ParsedDocument } from "../../types/parsed-document.js";

export interface NarrativeSegment {
  pagina: number;
  texto: string;
}

/**
 * Extrae solo texto narrativo del documento parseado.
 * Las tablas (`ParsedPage.tablas`) se procesan aparte en extract-specs.ts.
 */
export function extractNarrativeSegments(document: ParsedDocument): NarrativeSegment[] {
  return document.paginas
    .filter((page) => page.texto.trim().length > 0)
    .map((page) => ({
      pagina: page.numero,
      texto: page.texto.trim(),
    }));
}
