import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const monorepoRootEnv = path.resolve(__dirname, "../../../../.env");

let initialized = false;

export function initDotenv(): void {
  if (initialized) {
    return;
  }
  dotenv.config({ path: monorepoRootEnv });
  dotenv.config();
  initialized = true;
}

export interface IngestionEnv {
  voyageApiKey: string;
  mongodbUri: string;
  mongodbDbName: string;
}

export function loadEnv(): IngestionEnv {
  initDotenv();

  const voyageApiKey = process.env["VOYAGE_API_KEY"];
  const mongodbUri = process.env["MONGODB_URI"];
  const mongodbDbName = process.env["MONGODB_DB_NAME"] ?? "kelvin";

  if (!voyageApiKey) {
    throw new Error("VOYAGE_API_KEY is required");
  }

  if (!mongodbUri) {
    throw new Error("MONGODB_URI is required");
  }

  return { voyageApiKey, mongodbUri, mongodbDbName };
}

export function loadAnthropicEnv(): { anthropicApiKey: string } {
  initDotenv();

  const anthropicApiKey = process.env["ANTHROPIC_API_KEY"];
  if (!anthropicApiKey) {
    throw new Error("ANTHROPIC_API_KEY is required");
  }

  return { anthropicApiKey };
}
