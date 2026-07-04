import type { ManualMetadata } from "../types/manual.js";
import type { ResolvedManifestEntry } from "../types/manifest.js";

export function toManualMetadata(entry: ResolvedManifestEntry): ManualMetadata {
  return {
    titulo: entry.titulo,
    tipo: entry.tipo,
    familia: entry.familia,
    modelos: entry.modelos,
    refrigerante: entry.refrigerante,
    version: entry.version,
    fecha: new Date(),
    hash: entry.hash,
    url_original: entry.archivo,
  };
}
