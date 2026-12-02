import { eq, sql } from "drizzle-orm";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import type { KeyValue } from "./gateway";

/** The app_settings table as a KeyValue. */
export function dbKeyValue(db: Db): KeyValue {
  return {
    async get(key) {
      const [row] = await db.select({ value: t.appSettings.value }).from(t.appSettings).where(eq(t.appSettings.key, key));
      return row?.value ?? null;
    },
    async set(key, value) {
      await db.insert(t.appSettings).values({ key, value }).onConflictDoUpdate({ target: t.appSettings.key, set: { value, updatedAt: sql`now()` } });
    },
    async del(key) {
      await db.delete(t.appSettings).where(eq(t.appSettings.key, key));
    },
  };
}
