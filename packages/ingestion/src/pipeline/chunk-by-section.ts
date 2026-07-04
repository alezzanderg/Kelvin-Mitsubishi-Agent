import type { ManualMetadata } from "../types/manual.js";
import type { Chunk } from "../types/chunk.js";
import type { ParsedDocument } from "../types/parsed-document.js";
import { extractNarrativeSegments } from "./chunk/narrative-text.js";
import { buildCharPageMap } from "./chunk/char-page-map.js";
import { splitIntoSections } from "./chunk/split-sections.js";
import { splitLongText } from "./chunk/split-long-text.js";

export interface ChunkingOptions {
  /** Si true, divide por encabezados de sección del manual en lugar de un solo bloque */
  porSeccion: boolean;
  /** Máximo de caracteres por chunk; secciones largas se subdividen con overlap */
  maxCaracteres: number;
  /** Caracteres compartidos entre sub-chunks consecutivos de la misma sección */
  overlap: number;
}

export const DEFAULT_CHUNKING_OPTIONS: ChunkingOptions = {
  porSeccion: true,
  maxCaracteres: 4000,
  overlap: 200,
};

export interface DocumentChunkInput {
  document: ParsedDocument;
  manualId: string;
  metadata: ManualMetadata;
}

/**
 * Chunking de texto narrativo por sección.
 *
 * Contrato:
 * - Solo procesa `ParsedPage.texto`. Las tablas del `ParsedDocument` NO se chunkan aquí;
 *   van al pipeline estructurado (`extract-specs.ts` → colección `specs`).
 * - Respeta límites semánticos de sección cuando `porSeccion` es true.
 * - Subdivide secciones que superen `maxCaracteres` conservando metadata de sección
 *   y la página real de inicio de cada sub-chunk.
 */
export function chunkBySection(
  document: ParsedDocument,
  manualId: string,
  metadata: ManualMetadata,
  options: Partial<ChunkingOptions> = {},
): Chunk[] {
  const opts: ChunkingOptions = { ...DEFAULT_CHUNKING_OPTIONS, ...options };
  const segments = extractNarrativeSegments(document);

  if (segments.length === 0) {
    return [];
  }

  const map = buildCharPageMap(segments);
  const sections = splitIntoSections(document, map, segments, opts.porSeccion);
  const chunks: Chunk[] = [];

  for (const section of sections) {
    const seccionLabel =
      section.capitulo === section.seccion
        ? section.seccion
        : `${section.capitulo} > ${section.seccion}`;

    const subChunks = splitLongText(
      map,
      section.start,
      section.end,
      opts.maxCaracteres,
      opts.overlap,
    );

    for (const subChunk of subChunks) {
      chunks.push({
        manual_id: manualId,
        seccion: seccionLabel,
        pagina: subChunk.pagina,
        contenido: subChunk.contenido,
        embedding: null,
        metadata: {
          titulo_manual: metadata.titulo,
          modelo: metadata.modelos,
          familia: metadata.familia,
          tipo_doc: metadata.tipo,
          seccion: seccionLabel,
          pagina: subChunk.pagina,
          ...(metadata.refrigerante ? { refrigerante: metadata.refrigerante } : {}),
        },
      });
    }
  }

  return chunks;
}

export function chunkAllDocuments(
  inputs: DocumentChunkInput[],
  options: Partial<ChunkingOptions> = {},
): Chunk[] {
  return inputs.flatMap(({ document, manualId, metadata }) =>
    chunkBySection(document, manualId, metadata, options),
  );
}
