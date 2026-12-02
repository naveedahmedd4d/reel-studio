import { lt, sql } from "drizzle-orm";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";

export const MAX_RESULT_CHARS = 400_000;

/** Keep a routine's answer. The first answer for an id wins, so a repeat cannot change it. Returns false when the id already had one. */
export async function saveResult(db: Db, id: string, text: string): Promise<boolean> {
  const rows = await db.insert(t.llmResults).values({ id, text }).onConflictDoNothing().returning({ id: t.llmResults.id });
  await db.delete(t.llmResults).where(lt(t.llmResults.createdAt, sql`now() - interval '2 days'`));
  return rows.length > 0;
}

export async function getResult(db: Db, id: string): Promise<string | null> {
  const [row] = await db.select({ text: t.llmResults.text }).from(t.llmResults).where(sql`${t.llmResults.id} = ${id}`);
  return row?.text ?? null;
}
