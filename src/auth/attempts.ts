import { createHash } from "node:crypto";
import { HttpError } from "../lib/security";
import { MemoryThrottleStore, type ThrottleStore } from "./throttle-store";

export { limitsFor } from "./throttle";

type Kind = "memory" | "db";
const g = globalThis as unknown as { __throttleStores?: Partial<Record<Kind, ThrottleStore>> };

/** THROTTLE_STORE=db keeps the counts in the database, which an app on several short-lived servers (Vercel) needs. Default: memory. */
export const storeKind = (): Kind => (process.env.THROTTLE_STORE === "db" ? "db" : "memory");

/**
 * Which counters a request belongs to. In memory there is one shared counter, as there always was. In the database store each visitor
 * has their own (by a hash of their address, never the address itself) plus a shared ceiling.
 */
export function clientKeys(req: Request, kind: Kind = storeKind()): string[] {
  if (kind === "memory") return ["global"];
  const ip = req.headers.get("x-real-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return [`ip:${createHash("sha256").update(ip).digest("hex").slice(0, 16)}`, "*"];
}

async function store(kind: Kind): Promise<ThrottleStore> {
  const stores = (g.__throttleStores ??= {});
  if (kind === "memory") return (stores.memory ??= new MemoryThrottleStore());
  if (!stores.db) {
    const [{ DbThrottleStore }, { getDb }] = await Promise.all([import("./throttle-db"), import("../db/client")]);
    stores.db = new DbThrottleStore(getDb().db);
  }
  return stores.db;
}

/** Refuse with a 429 while this visitor (or everyone, past the shared ceiling) is locked out. */
export async function assertNotLocked(req: Request): Promise<void> {
  const kind = storeKind();
  const s = await store(kind);
  const waits = await Promise.all(clientKeys(req, kind).map((k) => s.waitSeconds(k)));
  const wait = Math.max(0, ...waits);
  if (wait > 0) throw new HttpError(429, `Too many wrong passwords. Try again in ${wait} second${wait === 1 ? "" : "s"}.`);
}

export async function recordFailure(req: Request): Promise<void> {
  const kind = storeKind();
  const s = await store(kind);
  for (const k of clientKeys(req, kind)) await s.fail(k);
}

/** A right password clears this visitor's count (the shared ceiling is left alone). */
export async function recordSuccess(req: Request): Promise<void> {
  const kind = storeKind();
  await (await store(kind)).reset(clientKeys(req, kind)[0]!);
}
