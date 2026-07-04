import type { ParsedTable } from "../types/parsed-document.js";
import type { Spec } from "../types/spec.js";
import type { ManualMetadata } from "../types/manual.js";

export function extractSpecsFromTables(
  tablas: ParsedTable[],
  manualId: string,
  metadata: ManualMetadata,
): Spec[] {
  // TODO: convertir tablas de specs eléctricos, line sets y cargas a JSON estructurado
  void tablas;
  void manualId;
  void metadata;
  throw new Error("Not implemented: extractSpecsFromTables");
}
