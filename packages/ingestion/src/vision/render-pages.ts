import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NormalizedBBox } from "./types/compatibility.js";
import type { DetectedTable } from "./detect-table-headers.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const PAGES_CACHE_DIR = path.resolve(__dirname, "../../.cache/pages");
export const COMPATIBILITY_TABLE_CROP_DPI = 400;

export interface CroppedTable {
  pagina: number;
  tableIndex: number;
  /** Modelo exterior confirmado desde la capa de texto del PDF */
  modelo_unidad_exterior: string;
  pngPath: string;
  bbox: NormalizedBBox;
}

async function loadMupdf() {
  return import("mupdf");
}

function tableCropFileName(pagina: number, tableIndex: number): string {
  return `page-${String(pagina).padStart(3, "0")}-table-${String(tableIndex).padStart(2, "0")}.png`;
}

function bboxToPdfRect(
  pageBounds: [number, number, number, number],
  bbox: NormalizedBBox,
): { cropX0: number; cropY0: number; cropX1: number; cropY1: number } {
  const pageWidth = pageBounds[2] - pageBounds[0];
  const pageHeight = pageBounds[3] - pageBounds[1];
  return {
    cropX0: pageBounds[0] + bbox.x0 * pageWidth,
    cropY0: pageBounds[1] + bbox.y0 * pageHeight,
    cropX1: pageBounds[0] + bbox.x1 * pageWidth,
    cropY1: pageBounds[1] + bbox.y1 * pageHeight,
  };
}

export async function renderTableCrops(
  pdfPath: string,
  pagina: number,
  tables: DetectedTable[],
  cacheKey: string,
  dpi: number = COMPATIBILITY_TABLE_CROP_DPI,
): Promise<CroppedTable[]> {
  if (tables.length === 0) {
    return [];
  }

  const outputDir = path.join(PAGES_CACHE_DIR, cacheKey);
  await mkdir(outputDir, { recursive: true });

  const pdfBuffer = await readFile(pdfPath);
  const mupdf = await loadMupdf();
  const doc = mupdf.Document.openDocument(pdfBuffer, "application/pdf");
  const crops: CroppedTable[] = [];

  try {
    const pageIndex = pagina - 1;
    const totalPages = doc.countPages();
    if (pageIndex < 0 || pageIndex >= totalPages) {
      throw new Error(
        `Página ${String(pagina)} fuera de rango (documento tiene ${String(totalPages)} páginas)`,
      );
    }

    const page = doc.loadPage(pageIndex);
    const pageBounds = page.getBounds();
    const zoom = dpi / 72;

    for (const table of tables) {
      const { cropX0, cropY0, cropX1, cropY1 } = bboxToPdfRect(pageBounds, table.bbox);
      if (cropX1 <= cropX0 || cropY1 <= cropY0) {
        throw new Error(
          `BBox inválido para tabla ${String(table.tableIndex)} en página ${String(pagina)} ` +
            `(x: ${table.bbox.x0.toFixed(3)}–${table.bbox.x1.toFixed(3)}, y: ${table.bbox.y0.toFixed(3)}–${table.bbox.y1.toFixed(3)})`,
        );
      }

      // toPixmap(matrix) renderiza la página completa; para recortar hay que
      // dibujar sobre un Pixmap acotado al rectángulo destino
      const matrixTransform = mupdf.Matrix.concat(
        mupdf.Matrix.translate(-cropX0, -cropY0),
        mupdf.Matrix.scale(zoom, zoom),
      );
      const deviceBBox: [number, number, number, number] = [
        0,
        0,
        Math.ceil((cropX1 - cropX0) * zoom),
        Math.ceil((cropY1 - cropY0) * zoom),
      ];
      const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, deviceBBox, false);
      pixmap.clear(255);
      const device = new mupdf.DrawDevice(mupdf.Matrix.identity, pixmap);
      try {
        page.run(device, matrixTransform);
        device.close();
      } finally {
        device.destroy();
      }
      const pngBytes = pixmap.asPNG();
      pixmap.destroy();

      const pngPath = path.join(outputDir, tableCropFileName(pagina, table.tableIndex));
      await writeFile(pngPath, pngBytes);

      crops.push({
        pagina,
        tableIndex: table.tableIndex,
        modelo_unidad_exterior: table.modelo_unidad_exterior,
        pngPath,
        bbox: table.bbox,
      });
    }
  } finally {
    doc.destroy();
  }

  return crops;
}

export function parsePageRange(spec: string): number[] {
  const trimmed = spec.trim();
  const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(trimmed);

  if (rangeMatch) {
    const start = Number(rangeMatch[1]);
    const end = Number(rangeMatch[2]);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) {
      throw new Error(`Rango de páginas inválido: ${spec}`);
    }
    return Array.from({ length: end - start + 1 }, (_, index) => start + index);
  }

  const single = Number(trimmed);
  if (!Number.isInteger(single) || single <= 0) {
    throw new Error(`Rango de páginas inválido: ${spec}`);
  }

  return [single];
}
