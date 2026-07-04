import path from "node:path";
import { readFile } from "node:fs/promises";
import { loadAnthropicEnv } from "../config/env.js";
import { computeManualId } from "../manifest/compute-manual-id.js";
import { RAW_MANUALS_DIR } from "../pipeline/read-pdfs.js";
import {
  runCompatibilityExtraction,
  type PageCropSelection,
} from "../vision/extract-compatibility.js";
import { parsePageRange, COMPATIBILITY_TABLE_CROP_DPI } from "../vision/render-pages.js";

interface ExtractVisionArgs {
  pdfFile: string;
  type: string;
  pagesSpec?: string;
  singlePage?: number;
  singleTable?: number;
  verify: boolean;
}

function resolvePdfPath(arg: string): string {
  if (path.isAbsolute(arg)) {
    return arg;
  }

  if (arg.includes("/") || arg.includes("\\")) {
    return path.resolve(arg);
  }

  return path.join(RAW_MANUALS_DIR, arg);
}

function parsePositiveInt(value: string, flag: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Valor inválido para ${flag}: ${value}`);
  }
  return parsed;
}

function printUsageAndExit(): never {
  console.error("Uso: npm run extract:vision -- <archivo.pdf> --pages 4-7 --type compatibility [--verify]");
  console.error("     npm run extract:vision -- <archivo.pdf> --page 4 --table 1 --type compatibility [--verify]");
  console.error("  La extracción es determinística (capa de texto); --verify agrega verificación cruzada con visión.");
  console.error("  (alternativa npm Windows: npm run extract:vision -- <archivo.pdf> 4-7 compatibility)");
  process.exit(1);
}

function parseArgs(argv: string[]): ExtractVisionArgs {
  const pdfFile = argv[0];
  let pagesSpec = "";
  let type = "";
  let singlePage: number | undefined;
  let singleTable: number | undefined;
  let verify = false;

  for (let index = 1; index < argv.length; index++) {
    const token = argv[index];
    if (!token) {
      continue;
    }

    if (token === "--pages") {
      pagesSpec = argv[index + 1] ?? "";
      index += 1;
      continue;
    }
    if (token.startsWith("--pages=")) {
      pagesSpec = token.slice("--pages=".length);
      continue;
    }
    if (token === "--page") {
      singlePage = parsePositiveInt(argv[index + 1] ?? "", "--page");
      index += 1;
      continue;
    }
    if (token.startsWith("--page=")) {
      singlePage = parsePositiveInt(token.slice("--page=".length), "--page");
      continue;
    }
    if (token === "--table") {
      singleTable = parsePositiveInt(argv[index + 1] ?? "", "--table");
      index += 1;
      continue;
    }
    if (token.startsWith("--table=")) {
      singleTable = parsePositiveInt(token.slice("--table=".length), "--table");
      continue;
    }
    if (token === "--type") {
      type = argv[index + 1] ?? "";
      index += 1;
      continue;
    }
    if (token.startsWith("--type=")) {
      type = token.slice("--type=".length);
      continue;
    }
    if (token === "--verify" || token === "--verify=true") {
      verify = true;
      continue;
    }
  }

  // npm en Windows a veces elimina los nombres de flag y deja solo los valores posicionales
  if (!pagesSpec && singlePage === undefined && argv[1] && !argv[1].startsWith("-")) {
    pagesSpec = argv[1];
  }
  if (!type && argv[2] && !argv[2].startsWith("-")) {
    type = argv[2];
  }

  const npmPages = process.env["npm_config_pages"];
  const npmPage = process.env["npm_config_page"];
  const npmTable = process.env["npm_config_table"];
  const npmType = process.env["npm_config_type"];
  const npmVerify = process.env["npm_config_verify"];
  if (!pagesSpec && npmPages) {
    pagesSpec = npmPages;
  }
  if (singlePage === undefined && npmPage) {
    singlePage = parsePositiveInt(npmPage, "--page");
  }
  if (singleTable === undefined && npmTable) {
    singleTable = parsePositiveInt(npmTable, "--table");
  }
  if (!type && npmType) {
    type = npmType;
  }
  if (!verify && npmVerify === "true") {
    verify = true;
  }

  if (singleTable !== undefined && singlePage === undefined) {
    console.error("--table requiere --page N");
    printUsageAndExit();
  }
  if (!pdfFile || !type || (!pagesSpec && singlePage === undefined)) {
    printUsageAndExit();
  }

  return { pdfFile, pagesSpec: pagesSpec || undefined, type, singlePage, singleTable, verify };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.type !== "compatibility") {
    console.error(`Tipo no soportado: ${args.type}. Solo "compatibility" por ahora.`);
    process.exit(1);
  }

  const verifyOptions = args.verify ? { apiKey: loadAnthropicEnv().anthropicApiKey } : undefined;
  const pdfPath = resolvePdfPath(args.pdfFile);
  const archivo = path.basename(pdfPath);
  const pdfBuffer = await readFile(pdfPath);
  const manualId = computeManualId(pdfBuffer);

  let selections: PageCropSelection[];
  let reviewSuffix = "";

  if (args.singlePage !== undefined) {
    selections = [{ pagina: args.singlePage, soloTabla: args.singleTable }];
    reviewSuffix =
      args.singleTable === undefined
        ? `-p${String(args.singlePage)}`
        : `-p${String(args.singlePage)}-t${String(args.singleTable)}`;
    console.log(
      `Página ${String(args.singlePage)}${args.singleTable === undefined ? "" : `, tabla ${String(args.singleTable)}`}`,
    );
  } else {
    const pageNumbers = parsePageRange(args.pagesSpec ?? "");
    selections = pageNumbers.map((pagina) => ({ pagina }));
    console.log(`Páginas: ${pageNumbers.join(", ")}`);
  }

  console.log(`Archivo: ${archivo}`);
  console.log(`manualId: ${manualId}`);
  if (verifyOptions) {
    console.log(`Verificación cruzada con visión activada (recortes a ${String(COMPATIBILITY_TABLE_CROP_DPI)} DPI)`);
  }
  console.log("Extrayendo compatibility tables (determinístico desde la capa de texto)…");

  const { outputPath } = await runCompatibilityExtraction(
    manualId,
    archivo,
    pdfPath,
    selections,
    reviewSuffix,
    verifyOptions,
  );

  console.log(`Review guardado en: ${outputPath}`);
}

main().catch((error: unknown) => {
  console.error("extract:vision failed:", error);
  process.exit(1);
});
