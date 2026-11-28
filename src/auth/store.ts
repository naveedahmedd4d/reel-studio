import { eq, sql } from "drizzle-orm";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import { hashPassword, verifyPassword } from "./password";
import { newSecret } from "./session";

/**
 * The signing secret is read on every request, so it is remembered for a few seconds. The memory is kept on `globalThis`,
 * not in this module: Next builds each route as its own bundle, each with its own copy of module variables, and a password
 * change in one route must clear the memory every other route uses (otherwise old sessions keep working and new ones fail).
 */
const SECRET_TTL_MS = 5_000;
const g = globalThis as unknown as { __authSecret?: { secret: string | null; at: number } | null };
export const clearSecretCache = (): void => { g.__authSecret = null; };

export async function getAuth(db: Db): Promise<{ passwordHash: string; sessionSecret: string } | null> {
  const [row] = await db.select({ passwordHash: t.appAuth.passwordHash, sessionSecret: t.appAuth.sessionSecret }).from(t.appAuth).where(eq(t.appAuth.id, 1));
  return row ?? null;
}

/** The secret that signs sessions, or null when no password exists yet (so nobody is logged in). */
export async function getSessionSecret(db: Db, now = Date.now()): Promise<string | null> {
  const hit = g.__authSecret;
  if (hit && now - hit.at < SECRET_TTL_MS) return hit.secret;
  const secret = (await getAuth(db))?.sessionSecret ?? null;
  g.__authSecret = { secret, at: now };
  return secret;
}

/**
 * Create the first password. Succeeds only when none exists, so a second request cannot take over an existing login.
 * Returns the new session secret, or null if a password was already there.
 */
export async function createPassword(db: Db, password: string): Promise<string | null> {
  const secret = newSecret();
  const rows = await db.insert(t.appAuth).values({ id: 1, passwordHash: await hashPassword(password), sessionSecret: secret }).onConflictDoNothing().returning({ id: t.appAuth.id });
  clearSecretCache();
  return rows.length ? secret : null;
}

/** Replace the password. A new secret signs every other session out. Returns that secret. */
export async function replacePassword(db: Db, password: string): Promise<string> {
  const secret = newSecret();
  const passwordHash = await hashPassword(password);
  await db.insert(t.appAuth).values({ id: 1, passwordHash, sessionSecret: secret })
    .onConflictDoUpdate({ target: t.appAuth.id, set: { passwordHash, sessionSecret: secret, updatedAt: sql`now()` } });
  clearSecretCache();
  return secret;
}

/** true / false for a right / wrong password, null when no password has been created yet. */
export async function checkPassword(db: Db, password: string): Promise<{ ok: boolean; secret: string } | null> {
  const auth = await getAuth(db);
  if (!auth) return null;
  return { ok: await verifyPassword(password, auth.passwordHash), secret: auth.sessionSecret };
}
