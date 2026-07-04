import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const MANUALS_DIR = path.resolve(__dirname, "../../manuals");
export const RAW_MANUALS_DIR = path.join(MANUALS_DIR, "raw");
export const MANIFEST_PATH = path.join(MANUALS_DIR, "manifest.json");

export interface PdfFileRef {
  nombre: string;
  ruta_absoluta: string;
}

export async function listPdfFiles(rawDir: string = RAW_MANUALS_DIR): Promise<PdfFileRef[]> {
  const entries = await readdir(rawDir, { withFileTypes: true });

  return entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".pdf"))
    .map((entry) => ({
      nombre: entry.name,
      ruta_absoluta: path.join(rawDir, entry.name),
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

export async function readPdfFile(ref: PdfFileRef): Promise<Buffer> {
  return readFile(ref.ruta_absoluta);
}
