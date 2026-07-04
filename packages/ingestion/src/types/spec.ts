export interface SpecElectrico {
  mca: number | null;
  mop: number | null;
  voltaje: string | null;
  breaker: string | null;
}

export interface SpecLineas {
  liquido: string | null;
  succion: string | null;
  max_long: number | null;
  max_elev: number | null;
}

export interface SpecRefrigerante {
  tipo: string | null;
  carga_base: number | null;
  oz_por_pie: number | null;
}

export interface SpecFuente {
  manual_id: string;
  pagina: number;
}

export interface Spec {
  _id?: string;
  modelo: string;
  familia: string;
  tipo_unidad: string;
  electrico: SpecElectrico;
  lineas: SpecLineas;
  refrigerante: SpecRefrigerante;
  compatibilidad: string[];
  fuente: SpecFuente;
}
