import type { Chunk } from "../types/chunk.js";
import { embedTexts } from "../voyage/embeddings.js";

export type VoyageEmbeddingModel = "voyage-3";
export type VoyageInputType = "document" | "query";

export interface EmbeddingConfig {
  model: VoyageEmbeddingModel;
  dimensions: number;
  inputType: VoyageInputType;
}

export const DEFAULT_EMBEDDING_CONFIG: EmbeddingConfig = {
  model: "voyage-3",
  dimensions: 1024,
  inputType: "document",
};

function parseSeccionHierarchy(seccion: string): { capitulo: string; subseccion: string } {
  const separator = " > ";
  const index = seccion.indexOf(separator);
  if (index === -1) {
    return { capitulo: seccion, subseccion: seccion };
  }

  return {
    capitulo: seccion.slice(0, index),
    subseccion: seccion.slice(index + separator.length),
  };
}

export function buildChunkEmbeddingText(chunk: Chunk): string {
  const { capitulo, subseccion } = parseSeccionHierarchy(chunk.seccion);
  const modelos = chunk.metadata.modelo.join(", ");

  return [
    `Manual: ${chunk.metadata.titulo_manual}`,
    `Sección: ${capitulo} > ${subseccion}`,
    `Modelos: ${modelos}`,
    "",
    chunk.contenido,
  ].join("\n");
}

export async function generateEmbedding(
  text: string,
  apiKey: string,
  config?: Partial<EmbeddingConfig>,
): Promise<number[]> {
  const [embedding] = await embedTexts([text], apiKey, config?.inputType ?? "document", config);
  if (!embedding) {
    throw new Error("Voyage returned no embedding");
  }
  return embedding;
}

export async function generateEmbeddingsForChunks(
  chunks: Chunk[],
  apiKey: string,
  config?: Partial<EmbeddingConfig>,
): Promise<Chunk[]> {
  if (chunks.length === 0) {
    return [];
  }

  const texts = chunks.map((chunk) => buildChunkEmbeddingText(chunk));
  const embeddings = await embedTexts(texts, apiKey, "document", config);

  return chunks.map((chunk, index) => ({
    ...chunk,
    embedding: embeddings[index] ?? null,
  }));
}
