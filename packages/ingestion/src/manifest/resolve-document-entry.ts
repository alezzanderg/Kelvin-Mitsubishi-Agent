import path from "node:path";
import type { ParsedDocument } from "../types/parsed-document.js";
import type { LoadedManifest, ResolvedManifestEntry } from "../types/manifest.js";

export function resolveDocumentEntry(
  document: ParsedDocument,
  manifest: LoadedManifest,
): ResolvedManifestEntry {
  const archivo = path.basename(document.ruta);
  const entry = manifest.byArchivo.get(archivo);

  if (!entry) {
    throw new Error(
      `Documento parseado sin entrada en manifest: ${archivo}. Revisa manuals/manifest.json`,
    );
  }

  return entry;
}
