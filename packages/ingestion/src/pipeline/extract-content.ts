import { extractText } from "unpdf";
import type { PdfFileRef } from "./read-pdfs.js";
import type { ParsedDocument, ParsedPage } from "../types/parsed-document.js";

function normalizePageText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function extractContent(ref: PdfFileRef, buffer: Buffer): Promise<ParsedDocument> {
  const pdfData = new Uint8Array(buffer);
  const { totalPages, text: pageTexts } = await extractText(pdfData, { mergePages: false });

  const paginas: ParsedPage[] = pageTexts.map((rawText, index) => ({
    numero: index + 1,
    texto: normalizePageText(rawText),
    tablas: [],
    // TODO: extracción de tablas — ver módulo extract-tables.ts (specs, dip switches, diagnóstico)
  }));

  return {
    ruta: ref.ruta_absoluta,
    paginas,
    total_paginas: totalPages,
  };
}

export async function extractAllDocuments(
  files: PdfFileRef[],
  readBuffer: (ref: PdfFileRef) => Promise<Buffer>,
): Promise<ParsedDocument[]> {
  const documents: ParsedDocument[] = [];

  for (const file of files) {
    const buffer = await readBuffer(file);
    documents.push(await extractContent(file, buffer));
  }

  return documents;
}
