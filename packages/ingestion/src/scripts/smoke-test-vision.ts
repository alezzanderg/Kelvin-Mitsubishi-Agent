import path from "node:path";
import { readFile } from "node:fs/promises";
import { computeManualId } from "../manifest/compute-manual-id.js";
import { RAW_MANUALS_DIR } from "../pipeline/read-pdfs.js";
import { detectCompatibilityTables } from "../vision/detect-table-headers.js";
import {
  consolidateCompatibilityReview,
  extractCompatibilityFromPages,
  writeCompatibilityReview,
} from "../vision/extract-compatibility.js";
import type { CompatibilityRow } from "../vision/types/compatibility.js";

/**
 * Test de humo: extrae SOLO la página 4, tabla 1 del manual MXZ con la
 * extracción determinística (capa de texto, sin visión ni API) y compara
 * contra verdades conocidas del PDF:
 *   - modelo exterior MXZ-2C20NA2-U1/U4 (desde la capa de texto)
 *   - 18 filas en la matriz
 *   - MSZ-FH**NA compatible con capacidades 06, 09, 12, 15
 *   - ningún modelo MLZ en esta tabla
 */

const PDF_FILE = "M_MXZ-NA4_SERVICE_.pdf";
const PAGINA = 4;
const TABLA = 1;
const EXPECTED_OUTDOOR_MODEL = "MXZ-2C20NA2-U1/U4";
const EXPECTED_ROW_COUNT = 18;
const FHNA_ROW = "MSZ-FH**NA";
const FHNA_EXPECTED_CAPACIDADES = ["06", "09", "12", "15"];

interface CheckResult {
  nombre: string;
  ok: boolean;
  detalle: string;
}

function check(nombre: string, ok: boolean, detalle: string): CheckResult {
  const icon = ok ? "✔" : "✘";
  console.log(`  ${icon} ${nombre}: ${detalle}`);
  return { nombre, ok, detalle };
}

async function main(): Promise<void> {
  const pdfPath = path.join(RAW_MANUALS_DIR, PDF_FILE);
  const pdfBuffer = await readFile(pdfPath);
  const manualId = computeManualId(pdfBuffer);

  console.log(`Smoke test: ${PDF_FILE} pág. ${String(PAGINA)} tabla ${String(TABLA)}`);

  const detected = await detectCompatibilityTables(pdfPath, PAGINA);
  const target = detected.find((table) => table.tableIndex === TABLA);
  if (!target) {
    throw new Error(`No se detectó la tabla ${String(TABLA)} en la página ${String(PAGINA)}`);
  }

  const checks: CheckResult[] = [];
  console.log("");
  console.log("Detección desde capa de texto:");
  checks.push(
    check(
      "modelo exterior (texto)",
      target.modelo_unidad_exterior === EXPECTED_OUTDOOR_MODEL,
      `esperado "${EXPECTED_OUTDOOR_MODEL}", obtenido "${target.modelo_unidad_exterior}"`,
    ),
  );

  console.log("");
  console.log("Extracción determinística (capa de texto, sin visión):");
  const { pages } = await extractCompatibilityFromPages(pdfPath, manualId, [
    { pagina: PAGINA, soloTabla: TABLA },
  ]);

  const tabla = pages[0]?.tablas[0];
  if (!tabla) {
    throw new Error("La extracción no devolvió ninguna tabla");
  }

  const review = consolidateCompatibilityReview(manualId, PDF_FILE, pages);
  const reviewPath = await writeCompatibilityReview(
    manualId,
    review,
    `-p${String(PAGINA)}-t${String(TABLA)}`,
  );
  console.log(`  review: ${reviewPath}`);

  console.log("");
  console.log("Verificaciones contra verdades conocidas del PDF:");

  checks.push(
    check(
      "modelo exterior (resultado)",
      tabla.modelo_unidad_exterior === EXPECTED_OUTDOOR_MODEL,
      `esperado "${EXPECTED_OUTDOOR_MODEL}", obtenido "${tabla.modelo_unidad_exterior}"`,
    ),
  );

  checks.push(
    check(
      "número de filas",
      tabla.filas.length === EXPECTED_ROW_COUNT,
      `esperado ${String(EXPECTED_ROW_COUNT)}, obtenido ${String(tabla.filas.length)}`,
    ),
  );

  const fhna: CompatibilityRow | undefined = tabla.filas.find(
    (fila) => fila.modelo_interior === FHNA_ROW,
  );
  const fhnaCapacidades = fhna ? [...fhna.capacidades_compatibles].sort() : [];
  checks.push(
    check(
      `capacidades ${FHNA_ROW}`,
      fhna !== undefined &&
        JSON.stringify(fhnaCapacidades) === JSON.stringify(FHNA_EXPECTED_CAPACIDADES),
      fhna
        ? `esperado [${FHNA_EXPECTED_CAPACIDADES.join(", ")}], obtenido [${fhna.capacidades_compatibles.join(", ")}]`
        : `fila "${FHNA_ROW}" no encontrada`,
    ),
  );

  const mlzRows = tabla.filas.filter((fila) => fila.modelo_interior.includes("MLZ"));
  checks.push(
    check(
      "sin filas MLZ",
      mlzRows.length === 0,
      mlzRows.length === 0
        ? "ningún MLZ presente"
        : `encontradas: ${mlzRows.map((fila) => fila.modelo_interior).join(", ")}`,
    ),
  );

  const failed = checks.filter((result) => !result.ok);
  console.log("");
  if (failed.length > 0) {
    console.error(`SMOKE TEST FALLIDO: ${String(failed.length)}/${String(checks.length)} verificaciones fallaron`);
    process.exit(1);
  }
  console.log(`SMOKE TEST OK: ${String(checks.length)}/${String(checks.length)} verificaciones pasaron`);
}

main().catch((error: unknown) => {
  console.error("smoke-test-vision failed:", error);
  process.exit(1);
});
