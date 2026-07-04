import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callAnthropicVision } from "./anthropic-vision.js";
import { parseVisionJson } from "./json-utils.js";
import { extractPageFromTextLayer, type TextLayerTable } from "./extract-capacities-from-text.js";
import {
  CompatibilityPageSchema,
  CompatibilityReviewSchema,
  SingleTableVisionResponseSchema,
  REQUIRED_ANCHOR_ROW,
  type CompatibilityEntry,
  type CompatibilityPage,
  type CompatibilityReview,
  type CompatibilityRow,
  type CompatibilityTable,
} from "./types/compatibility.js";
import { ZodError } from "zod";
import { renderTableCrops, type CroppedTable } from "./render-pages.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REVIEW_DIR = path.resolve(__dirname, "../../manuals/review");

const TABLE_EXTRACTION_ATTEMPTS = 3;

function buildTablePrompt(crop: CroppedTable, totalTables: number): string {
  return `You are extracting INDOOR UNIT ROWS from a Mitsubishi Electric compatibility matrix.

The outdoor unit model for this table is CONFIRMED from the PDF text layer:
  ${crop.modelo_unidad_exterior}
Do NOT re-read the outdoor model from the image — the <MXZ-...> header at the top of this crop is that same model. Your ONLY job is to read the matrix rows.

Return ONLY valid JSON (no markdown, no code fences):
{
  "modelo_unidad_exterior": "${crop.modelo_unidad_exterior}",
  "filas": [
    {
      "tipo_unidad": "Wall mounted",
      "modelo_interior": "MSZ-FH**NA2",
      "capacidades_compatibles": ["06", "09"]
    }
  ]
}
The "modelo_unidad_exterior" in your response MUST be exactly the confirmed value above.

COLUMN ALIGNMENT (critical — read carefully):
- The capacity header row defines columns left-to-right. Column 1 = "06", column 2 = "09", column 3 = "12", then 15, 18, 24, 30, 36, etc. as printed.
- Process ONE ROW AT A TIME from top to bottom.
- For each row: read tipo_unidad and modelo_interior, then scan each capacity column separately.
- Assign a mark to a capacity ONLY if the dot/bullet is vertically aligned with that column's header (counting from 06), NOT with a neighboring column.
- When you see a mark, identify its column index from 06 before recording the capacity code.

General rules:
- "modelo_interior" may use asterisk wildcards as printed (e.g. MSZ-GL**NA-U1, MSZ-FS***NA-U1).
- Include every visible row in this table, including rows with no marks. The row "${REQUIRED_ANCHOR_ROW}" must be present if the full table is visible.
- Use only information visible in the image. Do not invent models or capacities.
- Each modelo_interior must appear at most ONCE in "filas".
- Each capacity code must appear at most ONCE per row in "capacidades_compatibles".

For EACH row, apply exactly one of these three cases:

CASE 1 — Readable marks: dots/bullets/filled cells are clearly visible and column-aligned.
→ List those capacity classes in "capacidades_compatibles".
→ Do NOT set "dudoso". Omit "motivo_duda".

CASE 2 — Clearly empty row: the row exists but there are NO marks in any capacity column.
→ Set "capacidades_compatibles": [].
→ Do NOT set "dudoso". Omit "motivo_duda".
→ An empty row is VALID data meaning "not compatible with this outdoor unit". These tables deliberately include empty rows.
→ NEVER mark an empty row as dudoso. Phrases like "no visible bullets" mean CASE 2 (empty), not CASE 3.

CASE 3 — Ambiguous reading: you cannot tell whether a mark is present or which column it belongs to (blurry, smudged, possible confusion with adjacent row/column).
→ Do NOT guess capacities.
→ Set "dudoso": true and explain briefly in "motivo_duda" (e.g. "marca borrosa en columna 12", "posible punto en columna vecina").
→ Only reading ambiguity warrants "dudoso", NOT intentional empty rows. A row with zero marks that you can see clearly is CASE 2, not CASE 3.

Summary: empty but clear = []; clear aligned marks = listed capacities; unclear visibility or column = dudoso.

Context: this is table ${String(crop.tableIndex)} of ${String(totalTables)} on page ${String(crop.pagina)}.`;
}

function buildRetryPrompt(
  crop: CroppedTable,
  totalTables: number,
  validationError: string,
): string {
  return `${buildTablePrompt(crop, totalTables)}

Your previous response failed validation:
${validationError}

Fix the issues and return corrected JSON only.`;
}

function parseTableExtractionResponse(
  rawText: string,
  expectedOutdoorModel: string,
): CompatibilityTable {
  const parsed = parseVisionJson(rawText);

  const table = SingleTableVisionResponseSchema.parse(parsed);
  if (table.modelo_unidad_exterior !== expectedOutdoorModel) {
    throw new Error(
      `modelo_unidad_exterior "${table.modelo_unidad_exterior}" no coincide con el valor confirmado "${expectedOutdoorModel}".`,
    );
  }
  return table;
}

function formatValidationError(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues.map((issue) => issue.message).join("; ");
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function extractSingleTableWithVision(
  apiKey: string,
  crop: CroppedTable,
  totalTables: number,
): Promise<CompatibilityTable> {
  const pngBuffer = await readFile(crop.pngPath);
  const base64 = pngBuffer.toString("base64");

  let lastError = "unknown validation error";

  for (let attempt = 0; attempt < TABLE_EXTRACTION_ATTEMPTS; attempt++) {
    const prompt =
      attempt === 0
        ? buildTablePrompt(crop, totalTables)
        : buildRetryPrompt(crop, totalTables, lastError);
    const rawText = await callAnthropicVision(apiKey, prompt, { base64 }, undefined, 8192);

    try {
      return parseTableExtractionResponse(rawText, crop.modelo_unidad_exterior);
    } catch (error) {
      lastError = formatValidationError(error);
      if (attempt === TABLE_EXTRACTION_ATTEMPTS - 1) {
        throw new Error(
          `Verificación por visión fallida en pág. ${String(crop.pagina)} tabla ${String(crop.tableIndex)}: ${lastError}`,
        );
      }
    }
  }

  throw new Error(
    `No se pudo verificar pág. ${String(crop.pagina)} tabla ${String(crop.tableIndex)}`,
  );
}

export interface Discrepancy {
  pagina: number;
  tableIndex: number;
  modelo_unidad_exterior: string;
  modelo_interior: string;
  tipo: "capacidades" | "tipo_unidad" | "fila_faltante_en_vision" | "fila_extra_en_vision";
  detalle: string;
}

function markRowDubious(fila: CompatibilityRow, motivo: string): void {
  fila.dudoso = true;
  fila.motivo_duda = fila.motivo_duda ? `${fila.motivo_duda}; ${motivo}` : motivo;
}

function formatCapacidades(capacidades: string[]): string {
  return capacidades.length > 0 ? `[${capacidades.join(",")}]` : "[]";
}

/**
 * Compara celda por celda la tabla determinística (primaria) con la lectura de
 * visión. Las discrepancias se marcan como filas dudosas en la tabla primaria
 * para revisión manual; NUNCA se resuelven automáticamente a favor de una fuente.
 */
function compareWithVision(
  pagina: number,
  tableIndex: number,
  primary: CompatibilityTable,
  vision: CompatibilityTable,
): Discrepancy[] {
  const discrepancies: Discrepancy[] = [];
  const report = (
    modelo_interior: string,
    tipo: Discrepancy["tipo"],
    detalle: string,
  ): void => {
    discrepancies.push({
      pagina,
      tableIndex,
      modelo_unidad_exterior: primary.modelo_unidad_exterior,
      modelo_interior,
      tipo,
      detalle,
    });
  };

  const visionByModelo = new Map(vision.filas.map((fila) => [fila.modelo_interior, fila]));

  for (const fila of primary.filas) {
    const visionRow = visionByModelo.get(fila.modelo_interior);
    if (!visionRow) {
      const detalle = "la visión no devolvió esta fila";
      report(fila.modelo_interior, "fila_faltante_en_vision", detalle);
      markRowDubious(fila, `discrepancia texto↔visión: ${detalle}`);
      continue;
    }
    visionByModelo.delete(fila.modelo_interior);

    const textoCaps = [...fila.capacidades_compatibles].sort();
    const visionCaps = [...visionRow.capacidades_compatibles].sort();
    if (textoCaps.join(",") !== visionCaps.join(",")) {
      const detalle = `capacidades texto ${formatCapacidades(textoCaps)} vs visión ${formatCapacidades(visionCaps)}`;
      report(fila.modelo_interior, "capacidades", detalle);
      markRowDubious(fila, `discrepancia texto↔visión: ${detalle}`);
    }

    if (fila.tipo_unidad !== visionRow.tipo_unidad) {
      const detalle = `tipo_unidad texto "${fila.tipo_unidad}" vs visión "${visionRow.tipo_unidad}"`;
      report(fila.modelo_interior, "tipo_unidad", detalle);
      markRowDubious(fila, `discrepancia texto↔visión: ${detalle}`);
    }
  }

  for (const [modelo, visionRow] of visionByModelo) {
    report(
      modelo,
      "fila_extra_en_vision",
      `la visión devolvió una fila inexistente en el texto (capacidades ${formatCapacidades(visionRow.capacidades_compatibles)})`,
    );
  }

  return discrepancies;
}

export interface PageCropSelection {
  pagina: number;
  /** Si se define, extrae únicamente la tabla con este índice (1-based) */
  soloTabla?: number;
}

export interface VerifyOptions {
  apiKey: string;
}

export interface ExtractionResult {
  pages: CompatibilityPage[];
  discrepancies: Discrepancy[];
  /** Tablas verificadas con visión (0 si no se pidió verificación) */
  verifiedTables: number;
}

function selectTables(
  tables: TextLayerTable[],
  selection: PageCropSelection,
): TextLayerTable[] {
  if (selection.soloTabla === undefined) {
    return tables;
  }
  const wanted = tables.filter((table) => table.detected.tableIndex === selection.soloTabla);
  if (wanted.length === 0) {
    throw new Error(
      `Tabla ${String(selection.soloTabla)} no existe en la página ${String(selection.pagina)} ` +
        `(hay ${String(tables.length)} tabla(s))`,
    );
  }
  return wanted;
}

async function extractCompatibilityPage(
  pdfPath: string,
  manualId: string,
  selection: PageCropSelection,
  verify?: VerifyOptions,
): Promise<{ page: CompatibilityPage; discrepancies: Discrepancy[]; verifiedTables: number }> {
  console.log(
    `  Extrayendo desde capa de texto pág. ${String(selection.pagina)} (determinístico)…`,
  );
  const textTables = selectTables(
    await extractPageFromTextLayer(pdfPath, selection.pagina),
    selection,
  );
  for (const { detected, tabla } of textTables) {
    console.log(
      `    tabla ${String(detected.tableIndex)}: ${detected.modelo_unidad_exterior} — ${String(tabla.filas.length)} filas`,
    );
  }

  const discrepancies: Discrepancy[] = [];
  let verifiedTables = 0;

  if (verify) {
    const crops = await renderTableCrops(
      pdfPath,
      selection.pagina,
      textTables.map((table) => table.detected),
      manualId,
    );

    for (let index = 0; index < textTables.length; index++) {
      const entry = textTables[index];
      const crop = crops[index];
      if (!entry || !crop) {
        continue;
      }
      console.log(
        `  Verificando con visión tabla ${String(crop.tableIndex)}/${String(crops.length)} pág. ${String(crop.pagina)}…`,
      );
      const visionTable = await extractSingleTableWithVision(verify.apiKey, crop, crops.length);
      const found = compareWithVision(
        selection.pagina,
        crop.tableIndex,
        entry.tabla,
        visionTable,
      );
      discrepancies.push(...found);
      verifiedTables += 1;
      if (found.length > 0) {
        console.log(`    ${String(found.length)} discrepancia(s) marcadas como dudosas`);
      }
    }
  }

  const page = CompatibilityPageSchema.parse({
    pagina: selection.pagina,
    tablas: textTables.map((table) => table.tabla),
  });

  return { page, discrepancies, verifiedTables };
}

export async function extractCompatibilityFromPages(
  pdfPath: string,
  manualId: string,
  selections: PageCropSelection[],
  verify?: VerifyOptions,
): Promise<ExtractionResult> {
  const pages: CompatibilityPage[] = [];
  const discrepancies: Discrepancy[] = [];
  let verifiedTables = 0;

  for (const selection of selections) {
    const result = await extractCompatibilityPage(pdfPath, manualId, selection, verify);
    pages.push(result.page);
    discrepancies.push(...result.discrepancies);
    verifiedTables += result.verifiedTables;
  }

  return { pages, discrepancies, verifiedTables };
}

export function consolidateCompatibilityReview(
  manualId: string,
  archivo: string,
  pages: CompatibilityPage[],
): CompatibilityReview {
  const tablas: CompatibilityEntry[] = pages.flatMap((page) =>
    page.tablas.map((tabla) => ({
      ...tabla,
      pagina: page.pagina,
    })),
  );

  return CompatibilityReviewSchema.parse({
    manual_id: manualId,
    archivo,
    paginas: pages.map((page) => page.pagina),
    extracted_at: new Date().toISOString(),
    tablas,
  });
}

export interface DubiousRowSummary {
  pagina: number;
  modelo_unidad_exterior: string;
  modelo_interior: string;
  motivo_duda: string;
}

export function collectDubiousRows(review: CompatibilityReview): DubiousRowSummary[] {
  const dubious: DubiousRowSummary[] = [];

  for (const tabla of review.tablas) {
    for (const fila of tabla.filas) {
      if (fila.dudoso) {
        dubious.push({
          pagina: tabla.pagina,
          modelo_unidad_exterior: tabla.modelo_unidad_exterior,
          modelo_interior: fila.modelo_interior,
          motivo_duda: fila.motivo_duda ?? "(sin motivo especificado)",
        });
      }
    }
  }

  return dubious;
}

export function countCompatibilityRows(review: CompatibilityReview): number {
  return review.tablas.reduce((total, tabla) => total + tabla.filas.length, 0);
}

export function printCompatibilitySummary(review: CompatibilityReview): void {
  const totalTablas = review.tablas.length;
  const totalFilas = countCompatibilityRows(review);
  const filasDudosas = collectDubiousRows(review);

  console.log("");
  console.log("--- Resumen de extracción ---");
  console.log(`Tablas extraídas: ${String(totalTablas)}`);
  console.log(`Filas totales: ${String(totalFilas)}`);
  console.log(`Filas dudosas: ${String(filasDudosas.length)}`);

  if (filasDudosas.length > 0) {
    console.log("");
    console.log("Filas marcadas para revisión manual:");
    for (const fila of filasDudosas) {
      console.log(
        `  pág. ${String(fila.pagina)} | ${fila.modelo_unidad_exterior} | ${fila.modelo_interior}`,
      );
      console.log(`    → ${fila.motivo_duda}`);
    }
  }
}

export function printDiscrepancyReport(result: ExtractionResult): void {
  console.log("");
  console.log("--- Reporte de discrepancias texto ↔ visión ---");

  if (result.verifiedTables === 0) {
    console.log("Verificación por visión no ejecutada (usa --verify para activarla).");
    return;
  }

  const totalRows = result.pages.reduce(
    (total, page) => total + page.tablas.reduce((sum, tabla) => sum + tabla.filas.length, 0),
    0,
  );
  console.log(
    `Tablas verificadas: ${String(result.verifiedTables)} · Filas comparadas: ${String(totalRows)}`,
  );

  if (result.discrepancies.length === 0) {
    console.log("Sin discrepancias: ambas fuentes coinciden celda por celda.");
    return;
  }

  console.log(`Discrepancias: ${String(result.discrepancies.length)} (marcadas como dudosas, SIN resolver automáticamente)`);
  for (const disc of result.discrepancies) {
    console.log(
      `  pág. ${String(disc.pagina)} tabla ${String(disc.tableIndex)} | ${disc.modelo_unidad_exterior} | ${disc.modelo_interior} [${disc.tipo}]`,
    );
    console.log(`    → ${disc.detalle}`);
  }
}

export async function writeCompatibilityReview(
  manualId: string,
  review: CompatibilityReview,
  suffix = "",
): Promise<string> {
  await mkdir(REVIEW_DIR, { recursive: true });
  const outputPath = path.join(REVIEW_DIR, `compatibility-${manualId}${suffix}.json`);
  await writeFile(outputPath, `${JSON.stringify(review, null, 2)}\n`, "utf8");
  return outputPath;
}

export async function runCompatibilityExtraction(
  manualId: string,
  archivo: string,
  pdfPath: string,
  selections: PageCropSelection[],
  reviewSuffix = "",
  verify?: VerifyOptions,
): Promise<{ outputPath: string; result: ExtractionResult }> {
  const result = await extractCompatibilityFromPages(pdfPath, manualId, selections, verify);
  const review = consolidateCompatibilityReview(manualId, archivo, result.pages);
  printCompatibilitySummary(review);
  printDiscrepancyReport(result);
  const outputPath = await writeCompatibilityReview(manualId, review, reviewSuffix);
  return { outputPath, result };
}
