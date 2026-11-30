import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { loadEnv } from "../lib/env";
import * as schema from "./schema";

loadEnv();

export function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
  const pool = new pg.Pool({ connectionString: url, max: 4, keepAlive: true, idleTimeoutMillis: 30_000 });
  // A dropped idle connection (Neon suspends and times out) emits "error" on the pool. Unhandled, that kills the process.
  // The pool discards the broken connection by itself and opens a new one on the next query.
  pool.on("error", (err) => console.error("database connection dropped, will reconnect:", err.message));
  return { db: drizzle(pool, { schema }), pool };
}

const globalForDb = globalThis as unknown as { __reelDb?: ReturnType<typeof connect> };

/** One shared pool per server process (survives Next.js hot reloads). */
export function getDb() {
  return (globalForDb.__reelDb ??= connect());
}
