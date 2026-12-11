import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";

export type Db = PrismaClient;

export function createDb(connectionString = process.env.DATABASE_URL): PrismaClient {
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

// Reuse one client across Next.js hot reloads in development.
const globalForDb = globalThis as unknown as { caravanDb?: PrismaClient };

export function getDb(): PrismaClient {
  globalForDb.caravanDb ??= createDb();
  return globalForDb.caravanDb;
}
