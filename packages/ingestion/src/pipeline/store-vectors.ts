import type { AnyBulkWriteOperation, Db } from "mongodb";
import type { Chunk, ChunkMetadata } from "../types/chunk.js";
import type { Manual } from "../types/manual.js";
import type { Spec } from "../types/spec.js";
import { getCollection } from "../db/mongo-client.js";
import { ensureChunksVectorIndex } from "../db/vector-index.js";

interface ChunkDocument {
  _id: string;
  manual_id: string;
  manual_titulo: string;
  seccion: string;
  pagina: number;
  contenido: string;
  embedding: number[];
  metadata: ChunkMetadata;
}

export function makeChunkId(manualId: string, index: number): string {
  return `${manualId}_${String(index).padStart(5, "0")}`;
}

function groupChunksByManual(chunks: Chunk[]): Map<string, Chunk[]> {
  const grouped = new Map<string, Chunk[]>();

  for (const chunk of chunks) {
    const current = grouped.get(chunk.manual_id) ?? [];
    current.push(chunk);
    grouped.set(chunk.manual_id, current);
  }

  return grouped;
}

export async function storeManuals(db: Db, manuals: Manual[]): Promise<void> {
  if (manuals.length === 0) {
    return;
  }

  const collection = getCollection<Manual>(db, "manuals");
  const operations: AnyBulkWriteOperation<Manual>[] = manuals.map((manual) => ({
    updateOne: {
      filter: { hash: manual.hash },
      update: {
        $set: {
          titulo: manual.titulo,
          tipo: manual.tipo,
          familia: manual.familia,
          modelos: manual.modelos,
          refrigerante: manual.refrigerante,
          version: manual.version,
          fecha: manual.fecha,
          hash: manual.hash,
          url_original: manual.url_original,
        },
        $setOnInsert: {
          _id: manual._id,
        },
      },
      upsert: true,
    },
  }));

  await collection.bulkWrite(operations, { ordered: false });
}

export async function storeChunks(db: Db, chunks: Chunk[]): Promise<void> {
  if (chunks.length === 0) {
    return;
  }

  const collection = getCollection<ChunkDocument>(db, "chunks");
  const grouped = groupChunksByManual(chunks);

  for (const [manualId, manualChunks] of grouped) {
    const chunkIds = manualChunks.map((_, index) => makeChunkId(manualId, index));

    const operations: AnyBulkWriteOperation<ChunkDocument>[] = manualChunks.map(
      (chunk, index) => {
        if (!chunk.embedding) {
          throw new Error(`Chunk ${makeChunkId(manualId, index)} is missing embedding`);
        }

        const chunkId = makeChunkId(manualId, index);
        const document: ChunkDocument = {
          _id: chunkId,
          manual_id: chunk.manual_id,
          manual_titulo: chunk.metadata.titulo_manual,
          seccion: chunk.seccion,
          pagina: chunk.pagina,
          contenido: chunk.contenido,
          embedding: chunk.embedding,
          metadata: chunk.metadata,
        };

        return {
          replaceOne: {
            filter: { _id: chunkId },
            replacement: document,
            upsert: true,
          },
        };
      },
    );

    await collection.deleteMany({
      manual_id: manualId,
      _id: { $nin: chunkIds },
    });

    if (operations.length > 0) {
      await collection.bulkWrite(operations, { ordered: false });
    }
  }

  // Atlas exige que la colección exista antes de crear el índice vectorial
  await ensureChunksVectorIndex(db);
}

export function storeSpecs(db: Db, specs: Spec[]): Promise<void> {
  // TODO: extracción de tablas a colección `specs`
  void db;
  void specs;
  return Promise.resolve();
}
