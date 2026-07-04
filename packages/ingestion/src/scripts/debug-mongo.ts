import { loadEnv } from "../config/env.js";
import { connectMongo, disconnectMongo, formatMongoConnectionError } from "../db/mongo-client.js";

async function main(): Promise<void> {
  const env = loadEnv();
  console.log(`Probando conexión a MongoDB Atlas (db: ${env.mongodbDbName})…`);

  try {
    const db = await connectMongo(env);
    const ping = await db.command({ ping: 1 });
    const collections = await db.listCollections().toArray();

    console.log("OK — conexión exitosa");
    console.log(`  ping: ${JSON.stringify(ping)}`);
    console.log(`  colecciones: ${collections.length === 0 ? "(ninguna)" : collections.map((c) => c.name).join(", ")}`);
  } catch (error) {
    if (error instanceof Error && error.message.includes("No se pudo conectar")) {
      console.error(error.message);
    } else {
      console.error(formatMongoConnectionError(error, env.mongodbUri));
    }
    process.exit(1);
  } finally {
    await disconnectMongo();
  }
}

main().catch((error: unknown) => {
  console.error("debug:mongo failed:", error);
  process.exit(1);
});
