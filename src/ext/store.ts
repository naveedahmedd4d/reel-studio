import { and, desc, eq, isNull, sql } from "drizzle-orm";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import { HttpError } from "../lib/security";
import type { Authenticate } from "./guard";
import { hashToken, newToken, TOKEN_SCOPES } from "./token";

export const MAX_ACTIVE_TOKENS = 20;

export interface TokenInfo {
  id: number;
  name: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

/** Make a token. The token itself is returned once and cannot be read back later. */
export async function createApiToken(db: Db, name: string): Promise<{ id: number; token: string; prefix: string }> {
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(t.apiTokens).where(isNull(t.apiTokens.revokedAt));
  if (n >= MAX_ACTIVE_TOKENS) throw new HttpError(409, `there are already ${MAX_ACTIVE_TOKENS} active tokens; revoke one first`);
  const made = newToken();
  const [row] = await db.insert(t.apiTokens).values({ name, tokenHash: made.hash, prefix: made.prefix, scopes: [...TOKEN_SCOPES] }).returning({ id: t.apiTokens.id });
  return { id: row!.id, token: made.token, prefix: made.prefix };
}

/** Every token, newest first. Never includes the token or its hash. */
export async function listApiTokens(db: Db): Promise<TokenInfo[]> {
  return db
    .select({ id: t.apiTokens.id, name: t.apiTokens.name, prefix: t.apiTokens.prefix, createdAt: t.apiTokens.createdAt, lastUsedAt: t.apiTokens.lastUsedAt, revokedAt: t.apiTokens.revokedAt })
    .from(t.apiTokens)
    .orderBy(desc(t.apiTokens.id));
}

/** Revoke a token for good. Returns false when it does not exist or was already revoked. */
export async function revokeApiToken(db: Db, id: number): Promise<boolean> {
  const rows = await db.update(t.apiTokens).set({ revokedAt: sql`now()` }).where(and(eq(t.apiTokens.id, id), isNull(t.apiTokens.revokedAt))).returning({ id: t.apiTokens.id });
  return rows.length > 0;
}

/** Look a token up by its hash. A revoked token never matches. "Last used" is written at most once a minute. */
export const dbAuthenticate = (db: Db): Authenticate => async (token) => {
  const [row] = await db
    .select({ id: t.apiTokens.id, name: t.apiTokens.name, scopes: t.apiTokens.scopes })
    .from(t.apiTokens)
    .where(and(eq(t.apiTokens.tokenHash, hashToken(token)), isNull(t.apiTokens.revokedAt)));
  if (!row) return null;
  await db.update(t.apiTokens).set({ lastUsedAt: sql`now()` })
    .where(and(eq(t.apiTokens.id, row.id), sql`(${t.apiTokens.lastUsedAt} is null or ${t.apiTokens.lastUsedAt} < now() - interval '1 minute')`));
  return { id: row.id, name: row.name, scopes: Array.isArray(row.scopes) ? (row.scopes as string[]) : [] };
};
