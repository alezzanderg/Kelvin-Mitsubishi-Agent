export interface ErrorCodeFuente {
  manual_id: string;
  pagina: number;
  seccion?: string;
}

export interface ErrorCode {
  _id?: string;
  codigo: string;
  familias: string[];
  definicion: string;
  causas: string[];
  procedimiento_id: string | null;
  fuente: ErrorCodeFuente;
}
