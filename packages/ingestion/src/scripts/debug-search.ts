import { loadEnv } from "../config/env.js";
import { connectMongo, disconnectMongo } from "../db/mongo-client.js";
import { CHUNKS_VECTOR_INDEX_NAME } from "../db/vector-index.js";
import { embedQuery } from "../voyage/embeddings.js";

interface SearchResult {
  score: number;
  manual_titulo: string;
  seccion: string;
  pagina: number;
  contenido: string;
}

async function main(): Promise<void> {
  const query = process.argv.slice(2).join(" ").trim();

  if (!query) {
    console.error("Uso: npm run debug:search -- 'consulta'");
    process.exit(1);
  }

  const env = loadEnv();
  const db = await connectMongo(env);

  try {
    const queryVector = await embedQuery(query, env.voyageApiKey);
    const results = await db
      .collection("chunks")
      .aggregate<SearchResult>([
        {
          $vectorSearch: {
            index: CHUNKS_VECTOR_INDEX_NAME,
            path: "embedding",
            queryVector,
            numCandidates: 100,
            limit: 5,
          },
        },
        {
          $project: {
            _id: 0,
            score: { $meta: "vectorSearchScore" },
            manual_titulo: 1,
            seccion: 1,
            pagina: 1,
            contenido: 1,
          },
        },
      ])
      .toArray();

    console.log(`Consulta: ${query}`);
    console.log(`Resultados: ${String(results.length)}`);
    console.log("");

    if (results.length === 0) {
      console.log("(sin resultados — ¿corriste npm run ingest primero?)");
      return;
    }

    for (const [index, result] of results.entries()) {
      const preview = result.contenido.slice(0, 200).replace(/\s+/g, " ").trim();
      console.log(`--- #${String(index + 1)} score=${result.score.toFixed(4)} ---`);
      console.log(`Manual: ${result.manual_titulo}`);
      console.log(`Sección: ${result.seccion}`);
      console.log(`Página: ${String(result.pagina)}`);
      console.log(`Contenido: ${preview}${result.contenido.length > 200 ? "…" : ""}`);
      console.log("");
    }
  } finally {
    await disconnectMongo();
  }
}

main().catch((error: unknown) => {
  console.error("debug:search failed:", error);
  process.exit(1);
});
