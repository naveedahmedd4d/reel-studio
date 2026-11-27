import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HttpError } from "../src/lib/security";
import { collectViral } from "../src/viral/core";
import { FREE_MONTHLY_CREDIT_USD, PRICE_PER_1000_USD, estimate, usd } from "../src/viral/estimate";
import { isDue, parseSettingsInput } from "../src/viral/settings";

describe("estimate", () => {
  it("multiplies hashtags by videos each and prices the items", () => {
    const e = estimate("tiktok", 2, 10);
    expect(e.items).toBe(20);
    expect(e.perRunUsd).toBeCloseTo((20 * PRICE_PER_1000_USD.tiktok) / 1000, 6);
    expect(e.perMonthUsd).toBeCloseTo(e.perRunUsd * 30, 6);
  });
  it("matches what the real runs cost", () => {
    expect(estimate("tiktok", 4, 25).perRunUsd).toBeCloseTo(0.37, 2);
    expect(estimate("instagram", 4, 25).perRunUsd).toBeCloseTo(0.26, 2);
  });
  it("keeps the recommended small setting inside the free credit, and the big one outside it", () => {
    const small = estimate("tiktok", 2, 10).perMonthUsd + estimate("instagram", 2, 10).perMonthUsd;
    const big = estimate("tiktok", 4, 25).perMonthUsd + estimate("instagram", 4, 25).perMonthUsd;
    expect(small).toBeLessThan(FREE_MONTHLY_CREDIT_USD);
    expect(big).toBeGreaterThan(FREE_MONTHLY_CREDIT_USD);
  });
  it("is zero for nothing and formats money", () => {
    expect(estimate("instagram", 0, 10).perRunUsd).toBe(0);
    expect(usd(0)).toBe("$0.00");
    expect(usd(0.004)).toBe("$0.01");
    expect(usd(3.8)).toBe("$3.80");
  });
});

describe("isDue (local time)", () => {
  const at = (h: number, m = 0, day = 28) => new Date(2026, 10, day, h, m);
  it("is not due before the daily time", () => expect(isDue(at(8, 59), 9, null)).toBe(false));
  it("is due once the time has come and it never ran", () => expect(isDue(at(9, 0), 9, null)).toBe(true));
  it("is not due again after today's run", () => expect(isDue(at(15), 9, at(9, 1))).toBe(false));
  it("is due the next day", () => expect(isDue(at(9, 5, 29), 9, at(9, 1, 28))).toBe(true));
  it("catches up late in the day if today's run was missed", () => expect(isDue(at(22), 9, at(9, 1, 27))).toBe(true));
  it("a run from before today's time does not count as today's", () => expect(isDue(at(10), 9, at(8, 59))).toBe(true));
  it("works for the midnight hour", () => expect(isDue(at(0, 30), 0, at(0, 0, 27))).toBe(true));
});

describe("parseSettingsInput", () => {
  const ok = { enabled: true, hashtags: "#Pakistan, lahore", perHashtag: 10, runHour: 9 };
  it("cleans the hashtags", () => expect(parseSettingsInput(ok)).toEqual({ enabled: true, hashtags: ["pakistan", "lahore"], perHashtag: 10, runHour: 9 }));
  it.each([[0], [101], [2.5], ["10"]])("rejects videos per hashtag %j", (perHashtag) => expect(() => parseSettingsInput({ ...ok, perHashtag })).toThrow());
  it.each([[-1], [24], [9.5]])("rejects run hour %j", (runHour) => expect(() => parseSettingsInput({ ...ok, runHour })).toThrow());
  it("rejects a non-boolean enabled", () => expect(() => parseSettingsInput({ ...ok, enabled: "yes" })).toThrow());
  it("turns bad hashtags into a plain 400", () => {
    expect(() => parseSettingsInput({ ...ok, hashtags: "bad tag!" })).toThrow(HttpError);
    expect(() => parseSettingsInput({ ...ok, hashtags: "a,b,c,d,e,f,g" })).toThrow(/at most/);
  });
});

describe("collectViral", () => {
  let dir = "";
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ""; });
  const stub = (items: unknown[]) => (async () => new Response(JSON.stringify(items), { status: 200 })) as unknown as typeof fetch;
  const tiktok = (id: string, plays: number) => ({ id, webVideoUrl: `https://www.tiktok.com/@a/video/${id}`, text: "Lahore", playCount: plays, createTimeISO: "2026-11-28T06:00:00.000Z", authorMeta: { name: "a" } });

  it("saves the raw items first, ranks the videos and writes both files", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "viral-"));
    const now = new Date("2026-11-28T12:00:00Z");
    const c = await collectViral({ platform: "tiktok", hashtags: ["pakistan"], perHashtag: 5, token: "T", dataDir: dir, now, fetcher: stub([tiktok("1", 100), tiktok("2", 9000)]) });
    expect(c.itemCount).toBe(2);
    expect(c.ranked.map((r) => r.platformVideoId)).toEqual(["2", "1"]);
    expect(JSON.parse(readFileSync(c.rawPath, "utf8"))).toHaveLength(2);
    expect(JSON.parse(readFileSync(c.listPath, "utf8")).count).toBe(2);
    expect(path.basename(c.rawPath)).toBe("tiktok-2026-11-28-raw.json");
  });
  it("says so when Apify answered but nothing could be read", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "viral-"));
    const c = await collectViral({ platform: "tiktok", hashtags: ["pakistan"], perHashtag: 5, token: "T", dataDir: dir, fetcher: stub([{ nothing: "useful" }]) });
    expect(c.unreadable).toBe(true);
    expect(c.ranked).toEqual([]);
  });
  it("lets an Apify failure through, with the token nowhere in it", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "viral-"));
    const fail = (async () => new Response("{}", { status: 402 })) as unknown as typeof fetch;
    const err = await collectViral({ platform: "instagram", hashtags: ["a"], perHashtag: 1, token: "SECRETTOKEN", dataDir: dir, fetcher: fail }).catch((e: Error) => e);
    expect((err as Error).message).toContain("402");
    expect((err as Error).message).not.toContain("SECRETTOKEN");
  });
});
