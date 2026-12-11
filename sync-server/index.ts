import "dotenv/config";
import { createDb } from "../src/server/db.ts";
import { createSyncServer } from "./server.ts";

const db = createDb();
const server = createSyncServer({ db, port: Number(process.env.SYNC_PORT ?? process.env.PORT ?? 1234) });

async function shutdown() {
  // destroy() flushes pending debounced stores before closing.
  await server.destroy();
  await db.$disconnect();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await server.listen();
