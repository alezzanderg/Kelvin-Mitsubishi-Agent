export type ManualTipo =
  | "service_manual"
  | "installation_manual"
  | "technical_data_book"
  | "service_bulletin"
  | "a2l_guide";

export type ManualFamilia = "M-Series" | "MXZ" | "P-Series" | "CITY_MULTI";

export interface Manual {
  _id?: string;
  titulo: string;
  tipo: ManualTipo;
  familia: ManualFamilia;
  modelos: string[];
  refrigerante: string | null;
  version: string;
  fecha: Date;
  hash: string;
  url_original: string | null;
}

export interface ManualMetadata {
  titulo: string;
  tipo: ManualTipo;
  familia: ManualFamilia;
  modelos: string[];
  refrigerante: string | null;
  version: string;
  fecha: Date;
  hash: string;
  url_original: string | null;
}
