import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

config({ path: ".env.local" });

export function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
  const pool = new pg.Pool({ connectionString: url, max: 4 });
  return { db: drizzle(pool, { schema }), pool };
}

const globalForDb = globalThis as unknown as { __reelDb?: ReturnType<typeof connect> };

/** One shared pool per server process (survives Next.js hot reloads). */
export function getDb() {
  return (globalForDb.__reelDb ??= connect());
}
