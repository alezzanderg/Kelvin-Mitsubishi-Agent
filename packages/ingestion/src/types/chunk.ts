import type { ManualFamilia, ManualTipo } from "./manual.js";

export interface ChunkMetadata {
  titulo_manual: string;
  modelo: string[];
  familia: ManualFamilia;
  tipo_doc: ManualTipo;
  seccion: string;
  pagina: number;
  refrigerante?: string;
}

export interface Chunk {
  _id?: string;
  manual_id: string;
  seccion: string;
  pagina: number;
  contenido: string;
  embedding: number[] | null;
  metadata: ChunkMetadata;
}
