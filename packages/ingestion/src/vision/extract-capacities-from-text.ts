import {
  bboxToRect,
  detectTablesFromPageText,
  loadPageText,
  type DetectedTable,
  type PageText,
  type PageTextLine,
} from "./detect-table-headers.js";
import {
  CompatibilityTableSchema,
  type CompatibilityRow,
  type CompatibilityTable,
} from "./types/compatibility.js";

/**
 * Extracción determinística de la matriz de compatibilidad desde la capa de
 * texto: cada punto (●) del stext se asigna a su fila por coordenada Y (el
 * modelo interior más cercano) y a su columna por coordenada X (el encabezado
 * de capacidad 06/09/12… más cercano). Sin visión.
 */

const DOT_CHAR = "●";
const CAPACITY_HEADER_PATTERN = /^\d{2}$/;
/** Tolerancia de agrupación vertical para la fila de encabezados de capacidad */
const HEADER_ROW_CLUSTER_PT = 3;
/** Tolerancia horizontal para asociar líneas a la columna "Model name" / "Model type" */
const LABEL_COLUMN_TOLERANCE_PT = 3;
/** Distancia vertical máxima punto→fila antes de marcar la fila como dudosa (paso de fila ≈ 8.3 pt) */
const MAX_DOT_ROW_DISTANCE_PT = 3;
/** Distancia horizontal máxima punto→columna antes de marcar la fila como dudosa (paso de columna ≈ 14 pt) */
const MAX_DOT_COLUMN_DISTANCE_PT = 4;
/** Una brecha vertical mayor que este múltiplo del paso de fila típico marca el fin de la matriz */
const ROW_GAP_BREAK_FACTOR = 2.5;
/** Brecha mínima absoluta para cortar la matriz, por si el paso mediano es diminuto */
const MIN_ROW_GAP_BREAK_PT = 20;
/** Paso de fila por defecto cuando la tabla tiene una sola fila */
const DEFAULT_ROW_PITCH_PT = 8.5;

export interface TextLayerTable {
  /** Detección con el bbox refinado al contenido real de la matriz (excluye notas al pie) */
  detected: DetectedTable;
  tabla: CompatibilityTable;
}

/**
 * El recorte de la última tabla de una columna llega hasta el final del bloque
 * y puede incluir contenido ajeno (sub-tablas de restricciones, notas al pie).
 * La matriz real termina en la última fila de modelo contigua: una brecha
 * vertical mucho mayor que el paso de fila típico marca el corte.
 */
function trimRowsAtVerticalGap(rows: PageTextLine[]): { rows: PageTextLine[]; pitch: number } {
  if (rows.length <= 1) {
    return { rows, pitch: DEFAULT_ROW_PITCH_PT };
  }

  const gaps: number[] = [];
  for (let index = 1; index < rows.length; index++) {
    const prev = rows[index - 1];
    const current = rows[index];
    if (prev && current) {
      gaps.push(current.cy - prev.cy);
    }
  }
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  const pitch = sortedGaps[Math.floor(sortedGaps.length / 2)] ?? DEFAULT_ROW_PITCH_PT;
  const breakLimit = Math.max(pitch * ROW_GAP_BREAK_FACTOR, MIN_ROW_GAP_BREAK_PT);

  let keep = rows.length;
  for (let index = 0; index < gaps.length; index++) {
    if ((gaps[index] ?? 0) > breakLimit) {
      keep = index + 1;
      break;
    }
  }

  return { rows: rows.slice(0, keep), pitch };
}

interface MutableRow {
  tipo_unidad: string;
  modelo_interior: string;
  columnIndices: Set<number>;
  motivos: string[];
}

function nearest<T>(
  items: T[],
  distance: (item: T) => number,
): { item: T; distance: number; index: number } | null {
  let best: { item: T; distance: number; index: number } | null = null;
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    if (!item) {
      continue;
    }
    const d = distance(item);
    if (!best || d < best.distance) {
      best = { item, distance: d, index };
    }
  }
  return best;
}

/**
 * Particiona las filas (ordenadas por Y) en grupos contiguos, uno por etiqueta
 * de tipo de unidad, minimizando la distancia entre el centro vertical de cada
 * etiqueta y el centro de su grupo. Las etiquetas están centradas verticalmente
 * en su grupo en el PDF, así que el particionado óptimo reproduce los grupos
 * impresos sin depender de las líneas de la cuadrícula.
 */
function assignTiposToRows(rows: PageTextLine[], labels: PageTextLine[]): string[] {
  const n = rows.length;
  const k = labels.length;
  if (k === 0) {
    throw new Error("No se encontraron etiquetas de tipo de unidad (columna Model type)");
  }
  if (k > n) {
    throw new Error(
      `Más etiquetas de tipo (${String(k)}) que filas (${String(n)}); layout inesperado`,
    );
  }

  const groupCost = (labelIdx: number, startRow: number, endRow: number): number => {
    const label = labels[labelIdx];
    const first = rows[startRow];
    const last = rows[endRow];
    if (!label || !first || !last) {
      return Number.POSITIVE_INFINITY;
    }
    return Math.abs(label.cy - (first.cy + last.cy) / 2);
  };

  // dp[g][i]: costo mínimo de repartir las primeras i filas entre los primeros g grupos
  const dp: number[][] = Array.from({ length: k + 1 }, () =>
    new Array<number>(n + 1).fill(Number.POSITIVE_INFINITY),
  );
  const cut: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(n + 1).fill(-1));
  const dp0 = dp[0];
  if (dp0) {
    dp0[0] = 0;
  }

  for (let g = 1; g <= k; g++) {
    for (let i = g; i <= n; i++) {
      for (let j = g - 1; j < i; j++) {
        const prev = dp[g - 1]?.[j];
        if (prev === undefined || !Number.isFinite(prev)) {
          continue;
        }
        const cost = prev + groupCost(g - 1, j, i - 1);
        const row = dp[g];
        const cutRow = cut[g];
        if (row && cutRow && cost < (row[i] ?? Number.POSITIVE_INFINITY)) {
          row[i] = cost;
          cutRow[i] = j;
        }
      }
    }
  }

  if (!Number.isFinite(dp[k]?.[n] ?? Number.POSITIVE_INFINITY)) {
    throw new Error("No se pudo particionar las filas en grupos de tipo de unidad");
  }

  const tipos = new Array<string>(n).fill("");
  let end = n;
  for (let g = k; g >= 1; g--) {
    const start = cut[g]?.[end] ?? -1;
    if (start < 0) {
      throw new Error("Particionado de tipos inconsistente");
    }
    const label = labels[g - 1];
    for (let i = start; i < end; i++) {
      tipos[i] = label?.text.trim() ?? "";
    }
    end = start;
  }

  return tipos;
}

function extractTableFromText(pageText: PageText, detected: DetectedTable): TextLayerTable {
  const rect = bboxToRect(pageText, detected.bbox);
  const context = `pág. ${String(pageText.pagina)} tabla ${String(detected.tableIndex)} (${detected.modelo_unidad_exterior})`;

  const linesIn = pageText.lines.filter(
    (line) => line.cx >= rect.x0 && line.cx <= rect.x1 && line.cy >= rect.y0 && line.cy <= rect.y1,
  );

  // Fila de encabezados de capacidad: las líneas de dos dígitos más altas del recorte
  const numericLines = linesIn
    .filter((line) => CAPACITY_HEADER_PATTERN.test(line.text.trim()))
    .sort((a, b) => a.cy - b.cy);
  const firstNumeric = numericLines[0];
  if (!firstNumeric) {
    throw new Error(`Sin encabezados de capacidad (06/09/…) en ${context}`);
  }
  const capacityHeaders = numericLines
    .filter((line) => line.cy - firstNumeric.cy <= HEADER_ROW_CLUSTER_PT)
    .sort((a, b) => a.cx - b.cx);

  const modelNameHeader = linesIn.find((line) => line.text.trim() === "Model name");
  const tipoHeader = linesIn.find((line) => line.text.trim() === "Model type");
  if (!modelNameHeader || !tipoHeader) {
    throw new Error(`No se encontró "Model name"/"Model type" en ${context}`);
  }

  const bodyTop = Math.max(...capacityHeaders.map((line) => line.cy)) + 2;

  const modelRowCandidates = linesIn
    .filter(
      (line) =>
        line.cy > bodyTop &&
        line.text.trim().length > 0 &&
        Math.abs(line.x - modelNameHeader.x) <= LABEL_COLUMN_TOLERANCE_PT &&
        !line.text.includes(DOT_CHAR),
    )
    .sort((a, b) => a.cy - b.cy);
  const { rows: modelRows, pitch } = trimRowsAtVerticalGap(modelRowCandidates);
  if (modelRows.length === 0) {
    throw new Error(`Sin filas de modelo interior en ${context}`);
  }

  // Fondo real de la matriz: media fila bajo la última fila de modelo
  const lastRow = modelRows[modelRows.length - 1];
  const tableBottom = (lastRow?.cy ?? rect.y1) + pitch;

  const tipoLabels = linesIn
    .filter(
      (line) =>
        line.cy > bodyTop &&
        line.cy < tableBottom &&
        line.text.trim().length > 0 &&
        Math.abs(line.x - tipoHeader.x) <= LABEL_COLUMN_TOLERANCE_PT,
    )
    .sort((a, b) => a.cy - b.cy);

  // bodyTop excluye puntos de la última fila de la tabla superior, que caen
  // dentro del margen de 6 pt sobre el encabezado <MXZ-...> de este recorte
  const dots = linesIn.filter(
    (line) => line.text.trim() === DOT_CHAR && line.cy > bodyTop && line.cy < tableBottom,
  );
  if (dots.length === 0) {
    throw new Error(
      `Ningún punto (●) en la capa de texto de ${context}; ` +
        "si las marcas son gráficos vectoriales este extractor no aplica",
    );
  }

  const tipos = assignTiposToRows(modelRows, tipoLabels);
  const rows: MutableRow[] = modelRows.map((line, index) => ({
    tipo_unidad: tipos[index] ?? "",
    modelo_interior: line.text.trim(),
    columnIndices: new Set<number>(),
    motivos: [],
  }));

  for (const dot of dots) {
    const rowMatch = nearest(modelRows, (line) => Math.abs(line.cy - dot.cy));
    const colMatch = nearest(capacityHeaders, (line) => Math.abs(line.cx - dot.cx));
    if (!rowMatch || !colMatch) {
      continue;
    }

    const row = rows[rowMatch.index];
    if (!row) {
      continue;
    }

    if (rowMatch.distance > MAX_DOT_ROW_DISTANCE_PT) {
      row.motivos.push(
        `punto a ${rowMatch.distance.toFixed(1)} pt de la fila más cercana (y=${dot.y.toFixed(0)})`,
      );
    }
    if (colMatch.distance > MAX_DOT_COLUMN_DISTANCE_PT) {
      row.motivos.push(
        `punto a ${colMatch.distance.toFixed(1)} pt de la columna más cercana (x=${dot.x.toFixed(0)})`,
      );
    }

    row.columnIndices.add(colMatch.index);
  }

  const filas: CompatibilityRow[] = rows.map((row) => {
    const capacidades = [...row.columnIndices]
      .sort((a, b) => a - b)
      .map((index) => capacityHeaders[index]?.text.trim() ?? "")
      .filter((code) => code.length > 0);

    const fila: CompatibilityRow = {
      tipo_unidad: row.tipo_unidad,
      modelo_interior: row.modelo_interior,
      capacidades_compatibles: capacidades,
    };
    if (row.motivos.length > 0) {
      fila.dudoso = true;
      fila.motivo_duda = row.motivos.join("; ");
    }
    return fila;
  });

  const tabla = CompatibilityTableSchema.parse({
    modelo_unidad_exterior: detected.modelo_unidad_exterior,
    filas,
  });

  // Refina el fondo del bbox al contenido real para que el recorte de
  // verificación no incluya sub-tablas ni notas al pie bajo la matriz
  const refinedBottom = Math.min(rect.y1, tableBottom);
  const refinedDetected: DetectedTable = {
    ...detected,
    bbox: {
      ...detected.bbox,
      y1: (refinedBottom - pageText.pageY0) / pageText.pageHeight,
    },
  };

  return { detected: refinedDetected, tabla };
}

export async function extractPageFromTextLayer(
  pdfPath: string,
  pagina: number,
): Promise<TextLayerTable[]> {
  const pageText = await loadPageText(pdfPath, pagina);
  const detected = detectTablesFromPageText(pageText);

  return detected.map((table) => extractTableFromText(pageText, table));
}
