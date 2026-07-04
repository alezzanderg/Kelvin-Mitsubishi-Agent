import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { MANIFEST_PATH, RAW_MANUALS_DIR } from "../pipeline/read-pdfs.js";
import type {
  LoadedManifest,
  ManualManifestEntry,
  ResolvedManifestEntry,
} from "../types/manifest.js";
import type { ManualFamilia, ManualTipo } from "../types/manual.js";
import { computeManualId, hashPdfBuffer } from "./compute-manual-id.js";
import { readPdfFile, type PdfFileRef } from "../pipeline/read-pdfs.js";

const VALID_TIPOS: readonly ManualTipo[] = [
  "service_manual",
  "installation_manual",
  "technical_data_book",
  "service_bulletin",
  "a2l_guide",
];

const VALID_FAMILIAS: readonly ManualFamilia[] = [
  "M-Series",
  "MXZ",
  "P-Series",
  "CITY_MULTI",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertString(value: unknown, field: string, archivo: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Manifest inválido: "${field}" debe ser un string no vacío (archivo: ${archivo})`);
  }
  return value.trim();
}

function validateManifestEntry(raw: unknown, index: number): ManualManifestEntry {
  if (!isRecord(raw)) {
    throw new Error(`Manifest inválido: entrada ${String(index)} no es un objeto`);
  }

  const archivo = assertString(raw["archivo"], "archivo", `índice ${String(index)}`);

  if (!archivo.toLowerCase().endsWith(".pdf")) {
    throw new Error(`Manifest inválido: "archivo" debe terminar en .pdf (${archivo})`);
  }

  if (path.basename(archivo) !== archivo) {
    throw new Error(
      `Manifest inválido: "archivo" debe ser solo el nombre del archivo, sin rutas (${archivo})`,
    );
  }

  const tipo = assertString(raw["tipo"], "tipo", archivo);
  if (!VALID_TIPOS.includes(tipo as ManualTipo)) {
    throw new Error(
      `Manifest inválido: "tipo" no reconocido "${tipo}" (archivo: ${archivo}). Valores: ${VALID_TIPOS.join(", ")}`,
    );
  }

  const familia = assertString(raw["familia"], "familia", archivo);
  if (!VALID_FAMILIAS.includes(familia as ManualFamilia)) {
    throw new Error(
      `Manifest inválido: "familia" no reconocida "${familia}" (archivo: ${archivo}). Valores: ${VALID_FAMILIAS.join(", ")}`,
    );
  }

  if (!Array.isArray(raw["modelos"])) {
    throw new Error(`Manifest inválido: "modelos" debe ser un array (archivo: ${archivo})`);
  }

  const modelos = raw["modelos"].map((modelo, modeloIndex) => {
    if (typeof modelo !== "string" || modelo.trim().length === 0) {
      throw new Error(
        `Manifest inválido: modelos[${String(modeloIndex)}] debe ser un string no vacío (archivo: ${archivo})`,
      );
    }
    return modelo.trim();
  });

  const refrigeranteRaw = raw["refrigerante"];
  let refrigerante: string | null = null;
  if (refrigeranteRaw !== null && refrigeranteRaw !== undefined) {
    if (typeof refrigeranteRaw !== "string" || refrigeranteRaw.trim().length === 0) {
      throw new Error(
        `Manifest inválido: "refrigerante" debe ser string o null (archivo: ${archivo})`,
      );
    }
    refrigerante = refrigeranteRaw.trim();
  }

  return {
    archivo,
    titulo: assertString(raw["titulo"], "titulo", archivo),
    tipo: tipo as ManualTipo,
    familia: familia as ManualFamilia,
    modelos,
    refrigerante,
    version: assertString(raw["version"], "version", archivo),
  };
}

function parseManifestFile(raw: unknown): ManualManifestEntry[] {
  if (!isRecord(raw) || !Array.isArray(raw["manuales"])) {
    throw new Error(
      `Manifest inválido: se esperaba { "manuales": [...] } en ${MANIFEST_PATH}`,
    );
  }

  return raw["manuales"].map((entry, index) => validateManifestEntry(entry, index));
}

async function listRawPdfFilenames(rawDir: string = RAW_MANUALS_DIR): Promise<string[]> {
  const entries = await readdir(rawDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".pdf"))
    .map((entry) => entry.name)
    .sort();
}

function assertManifestPdfParity(
  manifestArchivos: string[],
  rawPdfFilenames: string[],
): void {
  const manifestSet = new Set(manifestArchivos);
  const rawSet = new Set(rawPdfFilenames);

  const pdfsSinEntrada = rawPdfFilenames.filter((nombre) => !manifestSet.has(nombre));
  const entradasSinPdf = manifestArchivos.filter((archivo) => !rawSet.has(archivo));

  const errors: string[] = [];

  for (const nombre of pdfsSinEntrada) {
    errors.push(`PDF sin entrada en manifest: ${nombre}`);
  }

  for (const archivo of entradasSinPdf) {
    errors.push(`Entrada en manifest sin PDF en manuals/raw/: ${archivo}`);
  }

  if (errors.length > 0) {
    throw new Error(`Manifest desincronizado con manuals/raw/:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  }
}

async function resolveEntry(entry: ManualManifestEntry): Promise<ResolvedManifestEntry> {
  const ruta_absoluta = path.join(RAW_MANUALS_DIR, entry.archivo);
  const ref: PdfFileRef = { nombre: entry.archivo, ruta_absoluta };
  const buffer = await readPdfFile(ref);
  const hash = hashPdfBuffer(buffer);

  return {
    ...entry,
    manualId: computeManualId(buffer),
    hash,
    ruta_absoluta,
  };
}

export async function loadManifest(
  manifestPath: string = MANIFEST_PATH,
  rawDir: string = RAW_MANUALS_DIR,
): Promise<LoadedManifest> {
  let manifestRaw: unknown;
  try {
    const content = await readFile(manifestPath, "utf8");
    manifestRaw = JSON.parse(content) as unknown;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`No se pudo leer manifest en ${manifestPath}: ${message}`);
  }

  const entries = parseManifestFile(manifestRaw);

  const archivos = entries.map((entry) => entry.archivo);
  const duplicados = archivos.filter((archivo, index) => archivos.indexOf(archivo) !== index);
  if (duplicados.length > 0) {
    throw new Error(
      `Manifest inválido: entradas duplicadas para archivo(s): ${[...new Set(duplicados)].join(", ")}`,
    );
  }

  const rawPdfFilenames = await listRawPdfFilenames(rawDir);
  assertManifestPdfParity(archivos, rawPdfFilenames);

  const resolvedEntries = await Promise.all(entries.map((entry) => resolveEntry(entry)));

  const byArchivo = new Map<string, ResolvedManifestEntry>(
    resolvedEntries.map((entry) => [entry.archivo, entry]),
  );

  return { entries: resolvedEntries, byArchivo };
}
