import { beforeEach, describe, expect, it } from "vitest";
import { clearSecretCache, getSessionSecret } from "../src/auth/store";
import type { Db } from "../src/jobs/queue";

/** A stand-in database that returns whatever `row` is now, and counts how often it was asked. */
function fakeDb() {
  const state = { row: null as { passwordHash: string; sessionSecret: string } | null, reads: 0 };
  const db = { select: () => ({ from: () => ({ where: async () => { state.reads++; return state.row ? [state.row] : []; } }) }) } as unknown as Db;
  return { db, state };
}

beforeEach(() => clearSecretCache());

describe("getSessionSecret", () => {
  it("is null while no password exists", async () => {
    const { db } = fakeDb();
    expect(await getSessionSecret(db)).toBeNull();
  });
  it("remembers the secret for a few seconds instead of asking the database every request", async () => {
    const { db, state } = fakeDb();
    state.row = { passwordHash: "h", sessionSecret: "s1" };
    expect(await getSessionSecret(db, 1000)).toBe("s1");
    state.row = { passwordHash: "h", sessionSecret: "s2" };
    expect(await getSessionSecret(db, 1000 + 4000)).toBe("s1");
    expect(state.reads).toBe(1);
  });
  it("asks again once the time is up", async () => {
    const { db, state } = fakeDb();
    state.row = { passwordHash: "h", sessionSecret: "s1" };
    await getSessionSecret(db, 1000);
    state.row = { passwordHash: "h", sessionSecret: "s2" };
    expect(await getSessionSecret(db, 1000 + 5001)).toBe("s2");
  });
  it("forgets at once when the cache is cleared (a password change)", async () => {
    const { db, state } = fakeDb();
    state.row = { passwordHash: "h", sessionSecret: "old" };
    await getSessionSecret(db, 1000);
    state.row = { passwordHash: "h2", sessionSecret: "new" };
    clearSecretCache();
    expect(await getSessionSecret(db, 1001)).toBe("new");
  });
  it("shares the memory through globalThis, so one route's clear reaches every route's copy", async () => {
    const { db, state } = fakeDb();
    state.row = { passwordHash: "h", sessionSecret: "a" };
    await getSessionSecret(db, 1000);
    expect((globalThis as { __authSecret?: { secret: string | null } | null }).__authSecret?.secret).toBe("a");
    clearSecretCache();
    expect((globalThis as { __authSecret?: unknown }).__authSecret).toBeNull();
  });
});
