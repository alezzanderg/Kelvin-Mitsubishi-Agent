import { MongoClient, type Db, type Document } from "mongodb";
import type { IngestionEnv } from "../config/env.js";

let client: MongoClient | null = null;

function describeMongoUri(uri: string): string {
  try {
    const normalized = uri.replace(/^mongodb(\+srv)?:\/\//, "https://");
    const parsed = new URL(normalized);
    const host = parsed.hostname || "(sin host)";
    return host;
  } catch {
    return "(URI inválida)";
  }
}

export function formatMongoConnectionError(error: unknown, uri: string): string {
  const host = describeMongoUri(uri);
  const base = error instanceof Error ? error.message : String(error);
  const isTlsAlert =
    base.includes("tlsv1 alert internal error") ||
    base.includes("ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR");
  const isReplicaSetNoPrimary = base.includes("ReplicaSetNoPrimary");

  const hints: string[] = [];

  if (isTlsAlert || isReplicaSetNoPrimary) {
    hints.push(
      "Atlas rechazó la conexión TLS antes de autenticar. Revisa en MongoDB Atlas:",
      "  1. Network Access → agrega tu IP actual (o 0.0.0.0/0 solo para desarrollo)",
      "  2. Database Access → usuario/contraseña correctos en MONGODB_URI",
      "  3. El cluster no está pausado (Free tier se pausa por inactividad)",
      "  4. Si la contraseña tiene @ # % etc., codifícala en la URI",
    );
  }

  return [
    `No se pudo conectar a MongoDB Atlas (${host}).`,
    base,
    ...(hints.length > 0 ? ["", ...hints] : []),
  ].join("\n");
}

export async function connectMongo(env: IngestionEnv): Promise<Db> {
  if (!client) {
    client = new MongoClient(env.mongodbUri, {
      serverSelectionTimeoutMS: 20_000,
      connectTimeoutMS: 20_000,
    });

    try {
      await client.connect();
      await client.db(env.mongodbDbName).command({ ping: 1 });
    } catch (error) {
      await client.close().catch(() => undefined);
      client = null;
      throw new Error(formatMongoConnectionError(error, env.mongodbUri));
    }
  }

  return client.db(env.mongodbDbName);
}

export async function disconnectMongo(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
  }
}

export function getCollection<T extends Document>(db: Db, name: string) {
  return db.collection<T>(name);
}
