import { createHash } from "node:crypto";

const MANUAL_ID_LENGTH = 12;

export function hashPdfBuffer(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

/** manualId = primeros 12 caracteres del SHA-256 del PDF */
export function computeManualId(buffer: Buffer): string {
  return hashPdfBuffer(buffer).slice(0, MANUAL_ID_LENGTH);
}
