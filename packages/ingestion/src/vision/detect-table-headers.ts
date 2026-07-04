import { readFile } from "node:fs/promises";
import type { NormalizedBBox } from "./types/compatibility.js";

/**
 * Detección determinística de tablas de compatibilidad desde la capa de texto
 * del PDF (mupdf structured text). Cada línea que contiene un encabezado
 * <MXZ-...> marca el inicio de una tabla; el modelo exterior se lee del texto,
 * nunca de visión.
 */

export interface PageTextLine {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Centro horizontal de la línea */
  cx: number;
  /** Centro vertical de la línea */
  cy: number;
  text: string;
}

export interface PageText {
  pagina: number;
  pageX0: number;
  pageY0: number;
  pageWidth: number;
  pageHeight: number;
  lines: PageTextLine[];
}

export interface DetectedTable {
  /** 1-based, orden columna-mayor: columna izquierda de arriba a abajo, luego derecha */
  tableIndex: number;
  /** Texto dentro de los corchetes angulares, tal como está impreso */
  modelo_unidad_exterior: string;
  /** Recorte normalizado 0–1 (incluye el encabezado <MXZ-...>) */
  bbox: NormalizedBBox;
}

interface HeaderLine {
  modelo: string;
  x: number;
  y: number;
}

const HEADER_PATTERN = /<\s*(MXZ-[^>]+?)\s*>/;
/** Separación mínima en puntos PDF entre coordenadas X para considerar dos columnas */
const COLUMN_GAP_PT = 100;
/** Margen izquierdo del recorte respecto al X del encabezado */
const COLUMN_LEFT_MARGIN_PT = 8;
/** Espacio sobre el encabezado para no cortarlo */
const HEADER_TOP_MARGIN_PT = 6;
/** Separación bajo la última fila, justo antes del siguiente encabezado (las filas llegan a ~2 pt del encabezado siguiente) */
const NEXT_HEADER_GAP_PT = 1;
/** Límite inferior del bloque de tablas (fracción de la altura de página, excluye pie de página) */
const BLOCK_BOTTOM_FRACTION = 0.93;

interface StextLine {
  bbox: { x: number; y: number; w: number; h: number };
  text?: string;
}

interface StextBlock {
  type: string;
  lines?: StextLine[];
}

async function loadMupdf() {
  return import("mupdf");
}

export async function loadPageText(pdfPath: string, pagina: number): Promise<PageText> {
  const pdfBuffer = await readFile(pdfPath);
  const mupdf = await loadMupdf();
  const doc = mupdf.Document.openDocument(pdfBuffer, "application/pdf");

  try {
    const totalPages = doc.countPages();
    const pageIndex = pagina - 1;
    if (pageIndex < 0 || pageIndex >= totalPages) {
      throw new Error(
        `Página ${String(pagina)} fuera de rango (documento tiene ${String(totalPages)} páginas)`,
      );
    }

    const page = doc.loadPage(pageIndex);
    const bounds = page.getBounds();
    const stext = JSON.parse(page.toStructuredText().asJSON()) as { blocks?: StextBlock[] };

    const lines: PageTextLine[] = [];
    for (const block of stext.blocks ?? []) {
      if (block.type !== "text") {
        continue;
      }
      for (const line of block.lines ?? []) {
        const text = line.text ?? "";
        if (!text) {
          continue;
        }
        lines.push({
          x: line.bbox.x,
          y: line.bbox.y,
          w: line.bbox.w,
          h: line.bbox.h,
          cx: line.bbox.x + line.bbox.w / 2,
          cy: line.bbox.y + line.bbox.h / 2,
          text,
        });
      }
    }

    return {
      pagina,
      pageX0: bounds[0],
      pageY0: bounds[1],
      pageWidth: bounds[2] - bounds[0],
      pageHeight: bounds[3] - bounds[1],
      lines,
    };
  } finally {
    doc.destroy();
  }
}

/** Rectángulo del recorte en puntos PDF */
export function bboxToRect(
  pageText: PageText,
  bbox: NormalizedBBox,
): { x0: number; y0: number; x1: number; y1: number } {
  return {
    x0: pageText.pageX0 + bbox.x0 * pageText.pageWidth,
    y0: pageText.pageY0 + bbox.y0 * pageText.pageHeight,
    x1: pageText.pageX0 + bbox.x1 * pageText.pageWidth,
    y1: pageText.pageY0 + bbox.y1 * pageText.pageHeight,
  };
}

function collectHeaderLines(lines: PageTextLine[]): HeaderLine[] {
  const headers: HeaderLine[] = [];

  for (const line of lines) {
    const match = HEADER_PATTERN.exec(line.text);
    if (match?.[1]) {
      headers.push({
        modelo: match[1].replace(/\s+/g, " ").trim(),
        x: line.x,
        y: line.y,
      });
    }
  }

  return headers;
}

/** Agrupa encabezados en columnas por su coordenada X (brecha > COLUMN_GAP_PT = columna nueva) */
function clusterIntoColumns(headers: HeaderLine[]): HeaderLine[][] {
  const sorted = [...headers].sort((a, b) => a.x - b.x);
  const columns: HeaderLine[][] = [];
  let current: HeaderLine[] = [];
  let currentMaxX = Number.NEGATIVE_INFINITY;

  for (const header of sorted) {
    if (current.length > 0 && header.x - currentMaxX > COLUMN_GAP_PT) {
      columns.push(current);
      current = [];
    }
    current.push(header);
    currentMaxX = Math.max(currentMaxX, header.x);
  }
  if (current.length > 0) {
    columns.push(current);
  }

  for (const column of columns) {
    column.sort((a, b) => a.y - b.y);
  }

  return columns;
}

export function detectTablesFromPageText(pageText: PageText): DetectedTable[] {
  const { pagina, pageX0, pageY0, pageWidth, pageHeight } = pageText;
  const headers = collectHeaderLines(pageText.lines);

  if (headers.length === 0) {
    throw new Error(
      `No se encontró ningún encabezado <MXZ-...> en la capa de texto de la página ${String(pagina)}`,
    );
  }

  const seen = new Map<string, number>();
  const columns = clusterIntoColumns(headers);
  const blockBottom = pageY0 + pageHeight * BLOCK_BOTTOM_FRACTION;
  const detected: DetectedTable[] = [];

  for (let col = 0; col < columns.length; col++) {
    const column = columns[col];
    if (!column) {
      continue;
    }

    const columnLeft = Math.max(
      pageX0,
      Math.min(...column.map((h) => h.x)) - COLUMN_LEFT_MARGIN_PT,
    );
    const nextColumn = columns[col + 1];
    const columnRight = nextColumn
      ? Math.min(...nextColumn.map((h) => h.x)) - COLUMN_LEFT_MARGIN_PT
      : pageX0 + pageWidth;

    for (let row = 0; row < column.length; row++) {
      const header = column[row];
      if (!header) {
        continue;
      }

      const previousIndex = seen.get(header.modelo);
      if (previousIndex !== undefined) {
        throw new Error(
          `modelo_unidad_exterior duplicado "${header.modelo}" en la capa de texto ` +
            `de la página ${String(pagina)} (tablas ${String(previousIndex)} y ${String(detected.length + 1)}). ` +
            "Cada tabla debe tener un modelo exterior distinto.",
        );
      }

      const nextHeader = column[row + 1];
      const top = Math.max(pageY0, header.y - HEADER_TOP_MARGIN_PT);
      const bottom = nextHeader ? nextHeader.y - NEXT_HEADER_GAP_PT : blockBottom;

      if (bottom <= top) {
        throw new Error(
          `Recorte inválido para "${header.modelo}" en página ${String(pagina)}: ` +
            `y0=${top.toFixed(1)} ≥ y1=${bottom.toFixed(1)}`,
        );
      }

      const tableIndex = detected.length + 1;
      seen.set(header.modelo, tableIndex);
      detected.push({
        tableIndex,
        modelo_unidad_exterior: header.modelo,
        bbox: {
          x0: (columnLeft - pageX0) / pageWidth,
          y0: (top - pageY0) / pageHeight,
          x1: (columnRight - pageX0) / pageWidth,
          y1: (bottom - pageY0) / pageHeight,
        },
      });
    }
  }

  return detected;
}

export async function detectCompatibilityTables(
  pdfPath: string,
  pagina: number,
): Promise<DetectedTable[]> {
  const pageText = await loadPageText(pdfPath, pagina);
  return detectTablesFromPageText(pageText);
}
