import { loadEnv } from "../config/env.js";
import { connectMongo, disconnectMongo } from "../db/mongo-client.js";
import { readPdfFile, type PdfFileRef } from "./read-pdfs.js";
import { extractAllDocuments } from "./extract-content.js";
import { chunkAllDocuments } from "./chunk-by-section.js";
import { generateEmbeddingsForChunks } from "./generate-embeddings.js";
import { storeManuals, storeChunks } from "./store-vectors.js";
import { loadManifest } from "../manifest/load-manifest.js";
import { resolveDocumentEntry } from "../manifest/resolve-document-entry.js";
import { toManualMetadata } from "../manifest/to-manual-metadata.js";
import type { Manual } from "../types/manual.js";

async function runPipeline(): Promise<void> {
  console.log("Kelvin ingestion pipeline");

  const env = loadEnv();
  const db = await connectMongo(env);

  try {
    const manifest = await loadManifest();
    console.log(`Manifest OK: ${String(manifest.entries.length)} manual(es)`);

    const pdfFiles: PdfFileRef[] = manifest.entries.map((entry) => ({
      nombre: entry.archivo,
      ruta_absoluta: entry.ruta_absoluta,
    }));

    console.log("Extrayendo PDFs…");
    const documents = await extractAllDocuments(pdfFiles, readPdfFile);
    console.log(`Documentos parseados: ${String(documents.length)}`);

    const chunkInputs = documents.map((document) => {
      const entry = resolveDocumentEntry(document, manifest);
      return {
        document,
        manualId: entry.manualId,
        metadata: toManualMetadata(entry),
      };
    });

    console.log("Chunking por sección…");
    const chunks = chunkAllDocuments(chunkInputs);
    console.log(`Chunks generados: ${String(chunks.length)}`);

    console.log("Generando embeddings (Voyage voyage-3)…");
    const chunksWithEmbeddings = await generateEmbeddingsForChunks(
      chunks,
      env.voyageApiKey,
    );

    const manuals: Manual[] = manifest.entries.map((entry) => ({
      _id: entry.manualId,
      titulo: entry.titulo,
      tipo: entry.tipo,
      familia: entry.familia,
      modelos: entry.modelos,
      refrigerante: entry.refrigerante,
      version: entry.version,
      fecha: new Date(),
      hash: entry.hash,
      url_original: entry.archivo,
    }));

    console.log("Persistiendo manuales y chunks en MongoDB Atlas…");
    await storeManuals(db, manuals);
    await storeChunks(db, chunksWithEmbeddings);

    const chunksByManual = new Map<string, number>();
    for (const chunk of chunksWithEmbeddings) {
      chunksByManual.set(chunk.manual_id, (chunksByManual.get(chunk.manual_id) ?? 0) + 1);
    }

    for (const entry of manifest.entries) {
      console.log(
        `  ${entry.archivo}: manualId=${entry.manualId}, chunks=${String(chunksByManual.get(entry.manualId) ?? 0)}`,
      );
    }

    console.log("Pipeline completed.");
  } finally {
    await disconnectMongo();
  }
}

runPipeline().catch((error: unknown) => {
  console.error("Pipeline failed:", error);
  process.exit(1);
});
