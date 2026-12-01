import { lt, sql } from "drizzle-orm";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import { LoginThrottle, limitsFor } from "./throttle";
import type { ThrottleStore } from "./throttle-store";

const KEEP_DAYS = 2;

/** Counts kept in the database, so every server instance sees the same tries. Each change locks its row, so parallel tries are all counted. */
export class DbThrottleStore implements ThrottleStore {
  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

  async waitSeconds(key: string): Promise<number> {
    const [row] = await this.db.select().from(t.loginAttempts).where(sql`${t.loginAttempts.key} = ${key}`);
    const l = limitsFor(key);
    return LoginThrottle.from(row, l.max, l.windowMs, l.lockMs).waitSeconds(this.now());
  }

  async fail(key: string): Promise<void> {
    const l = limitsFor(key);
    await this.db.transaction(async (tx) => {
      await tx.insert(t.loginAttempts).values({ key }).onConflictDoNothing();
      const [row] = await tx.select().from(t.loginAttempts).where(sql`${t.loginAttempts.key} = ${key}`).for("update");
      const throttle = LoginThrottle.from(row, l.max, l.windowMs, l.lockMs);
      throttle.fail(this.now());
      const next = throttle.toJSON();
      await tx.update(t.loginAttempts).set({ failures: next.failures, lockedUntil: next.lockedUntil, updatedAt: sql`now()` }).where(sql`${t.loginAttempts.key} = ${key}`);
      await tx.delete(t.loginAttempts).where(lt(t.loginAttempts.updatedAt, sql`now() - make_interval(days => ${KEEP_DAYS})`)); // tidy up old visitors
    });
  }

  async reset(key: string): Promise<void> {
    await this.db.delete(t.loginAttempts).where(sql`${t.loginAttempts.key} = ${key}`);
  }
}
