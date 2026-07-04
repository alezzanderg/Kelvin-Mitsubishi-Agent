import { readFile } from "node:fs/promises";
import path from "node:path";
import { extractContent } from "../pipeline/extract-content.js";
import { buildCharPageMap } from "../pipeline/chunk/char-page-map.js";
import { extractNarrativeSegments } from "../pipeline/chunk/narrative-text.js";
import { detectSectionHierarchy } from "../pipeline/chunk/split-sections.js";
import { RAW_MANUALS_DIR } from "../pipeline/read-pdfs.js";
import type { PdfFileRef } from "../pipeline/read-pdfs.js";

function resolvePdfPath(arg: string): string {
  if (path.isAbsolute(arg)) {
    return arg;
  }

  if (arg.includes("/") || arg.includes("\\")) {
    return path.resolve(arg);
  }

  return path.join(RAW_MANUALS_DIR, arg);
}

function firstLines(text: string, count: number): string[] {
  return text.split("\n").slice(0, count);
}

async function main(): Promise<void> {
  const arg = process.argv[2];

  if (!arg) {
    console.error("Uso: npm run debug:parse -- <archivo.pdf>");
    console.error("  <archivo.pdf> puede ser un nombre en manuals/raw/ o una ruta absoluta/relativa");
    process.exit(1);
  }

  const pdfPath = resolvePdfPath(arg);
  const ref: PdfFileRef = {
    nombre: path.basename(pdfPath),
    ruta_absoluta: pdfPath,
  };

  let buffer: Buffer;
  try {
    buffer = await readFile(pdfPath);
  } catch {
    console.error(`No se pudo leer el PDF: ${pdfPath}`);
    process.exit(1);
  }

  const document = await extractContent(ref, buffer);

  console.log(`Archivo: ${ref.nombre}`);
  console.log(`Total de páginas: ${String(document.total_paginas)}`);
  console.log("");

  const segments = extractNarrativeSegments(document);
  const map = buildCharPageMap(segments);
  const previewLines = firstLines(map.text, 50);

  console.log("--- Primeras 50 líneas de texto extraído ---");
  if (previewLines.length === 0 || (previewLines.length === 1 && previewLines[0] === "")) {
    console.log("(sin texto narrativo)");
  } else {
    for (const line of previewLines) {
      console.log(line);
    }
  }
  console.log("");

  const hierarchy = detectSectionHierarchy(document, map);

  console.log("--- Jerarquía de secciones (split-sections.ts) ---");
  if (hierarchy.capitulos.length === 0) {
    console.log("(no se detectaron capítulos en CONTENTS)");
  } else {
    for (const capitulo of hierarchy.capitulos) {
      const chapterLabel =
        capitulo.numero === null
          ? `• ${capitulo.titulo}`
          : `${String(capitulo.numero)}. ${capitulo.titulo}`;
      console.log(`${chapterLabel} (pág. ${String(capitulo.paginaInicio)}–${String(capitulo.paginaFin)})`);

      if (capitulo.subsecciones.length === 0) {
        console.log("  (sin subsecciones)");
      } else {
        for (const sub of capitulo.subsecciones) {
          console.log(`  ${sub.id}. ${sub.titulo} (pág. ${String(sub.pagina)})`);
        }
      }
    }
  }
}

main().catch((error: unknown) => {
  console.error("debug:parse failed:", error);
  process.exit(1);
});
