export interface ParsedTable {
  pagina: number;
  titulo: string | null;
  filas: string[][];
  tipo: "spec_electrico" | "spec_lineas" | "dip_switch" | "diagnostico" | "generica";
}

export interface ParsedPage {
  numero: number;
  texto: string;
  tablas: ParsedTable[];
}

export interface ParsedDocument {
  ruta: string;
  paginas: ParsedPage[];
  total_paginas: number;
}
