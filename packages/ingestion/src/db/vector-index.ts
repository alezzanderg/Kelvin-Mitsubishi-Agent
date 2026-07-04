import type { Collection, Db } from "mongodb";
import { getCollection } from "./mongo-client.js";

export const CHUNKS_VECTOR_INDEX_NAME = "chunks_vector_index";
const EMBEDDING_DIMENSIONS = 1024;

export async function ensureChunksVectorIndex(db: Db): Promise<void> {
  const collection = getCollection(db, "chunks");
  const existing = await listSearchIndexNames(collection);

  if (existing.includes(CHUNKS_VECTOR_INDEX_NAME)) {
    return;
  }

  await collection.createSearchIndex({
    name: CHUNKS_VECTOR_INDEX_NAME,
    type: "vectorSearch",
    definition: {
      fields: [
        {
          type: "vector",
          path: "embedding",
          numDimensions: EMBEDDING_DIMENSIONS,
          similarity: "cosine",
        },
      ],
    },
  });

  console.log(`Created Atlas Vector Search index "${CHUNKS_VECTOR_INDEX_NAME}"`);
}

async function listSearchIndexNames(collection: Collection): Promise<string[]> {
  if (!("listSearchIndexes" in collection) || typeof collection.listSearchIndexes !== "function") {
    throw new Error(
      "MongoDB driver does not support listSearchIndexes — use MongoDB Atlas with driver 6+",
    );
  }

  try {
    const indexes = await collection.listSearchIndexes().toArray();
    return indexes.map((index) => index.name);
  } catch (error) {
    if (isNamespaceNotFound(error)) {
      return [];
    }
    throw error;
  }
}

function isNamespaceNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: number }).code === 26
  );
}
