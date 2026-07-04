import type { ManualFamilia, ManualTipo } from "./manual.js";

export interface ManualManifestEntry {
  /** Nombre del archivo PDF en manuals/raw/ (ej. "msz-gl-service.pdf") */
  archivo: string;
  titulo: string;
  tipo: ManualTipo;
  familia: ManualFamilia;
  modelos: string[];
  refrigerante: string | null;
  version: string;
}

export interface ManualManifestFile {
  manuales: ManualManifestEntry[];
}

export interface ResolvedManifestEntry extends ManualManifestEntry {
  /** Primeros 12 caracteres del SHA-256 del archivo PDF */
  manualId: string;
  /** SHA-256 completo del archivo PDF (hex) */
  hash: string;
  ruta_absoluta: string;
}

export interface LoadedManifest {
  entries: ResolvedManifestEntry[];
  byArchivo: Map<string, ResolvedManifestEntry>;
}
