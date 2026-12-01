import { describe, expect, it } from "vitest";
import { clientKeys, limitsFor } from "../src/auth/attempts";
import { LoginThrottle } from "../src/auth/throttle";
import { MemoryThrottleStore } from "../src/auth/throttle-store";

describe("LoginThrottle state", () => {
  it("can be saved and restored, and behaves the same afterwards", () => {
    const a = new LoginThrottle(3, 60_000, 30_000);
    a.fail(1000); a.fail(2000);
    const b = LoginThrottle.from(a.toJSON(), 3, 60_000, 30_000);
    expect(b.waitSeconds(2500)).toBe(0);
    b.fail(3000);
    expect(b.waitSeconds(3000)).toBe(30);
    expect(LoginThrottle.from(b.toJSON(), 3, 60_000, 30_000).waitSeconds(3000)).toBe(30);
  });

  it("starts clean from nothing or from damaged state", () => {
    expect(LoginThrottle.from(undefined, 5, 1000, 1000).waitSeconds(0)).toBe(0);
    expect(LoginThrottle.from({ failures: "x" as never, lockedUntil: "y" as never }, 5, 1000, 1000).waitSeconds(0)).toBe(0);
  });
});

describe("limitsFor", () => {
  it("gives each visitor 5 tries, and everyone together a higher ceiling", () => {
    expect(limitsFor("ip:abc").max).toBe(5);
    expect(limitsFor("*").max).toBeGreaterThan(20);
  });
});

describe("clientKeys", () => {
  const req = (h: Record<string, string>) => new Request("https://x.test/api/auth/login", { headers: h });

  it("is one shared counter when the store is the in-memory one, as before", () => {
    expect(clientKeys(req({ "x-real-ip": "1.2.3.4" }), "memory")).toEqual(["global"]);
  });

  it("is one counter per visitor plus a shared ceiling for the database store, without keeping the address itself", () => {
    const keys = clientKeys(req({ "x-real-ip": "1.2.3.4" }), "db");
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(/^ip:[0-9a-f]{16}$/);
    expect(keys[0]).not.toContain("1.2.3.4");
    expect(keys[1]).toBe("*");
  });

  it("tells visitors apart, and reads the first address of a forwarded list", () => {
    const a = clientKeys(req({ "x-real-ip": "1.2.3.4" }), "db")[0];
    const b = clientKeys(req({ "x-real-ip": "5.6.7.8" }), "db")[0];
    expect(a).not.toBe(b);
    expect(clientKeys(req({ "x-forwarded-for": "1.2.3.4, 9.9.9.9" }), "db")[0]).toBe(a);
  });

  it("puts visitors with no address in one bucket instead of failing", () => {
    expect(clientKeys(req({}), "db")[0]).toBe(clientKeys(req({}), "db")[0]);
  });
});

describe("MemoryThrottleStore", () => {
  it("locks a key after five wrong tries and frees it on success", async () => {
    let now = 1_000_000;
    const s = new MemoryThrottleStore(() => now);
    for (let i = 0; i < 4; i++) { await s.fail("global"); expect(await s.waitSeconds("global")).toBe(0); }
    await s.fail("global");
    expect(await s.waitSeconds("global")).toBe(300);
    now += 301_000;
    expect(await s.waitSeconds("global")).toBe(0);
    await s.fail("global"); await s.reset("global");
    expect(await s.waitSeconds("global")).toBe(0);
  });

  it("keeps keys apart", async () => {
    const s = new MemoryThrottleStore();
    for (let i = 0; i < 5; i++) await s.fail("ip:a");
    expect(await s.waitSeconds("ip:a")).toBeGreaterThan(0);
    expect(await s.waitSeconds("ip:b")).toBe(0);
  });

  it("uses the higher ceiling for the shared key", async () => {
    const s = new MemoryThrottleStore();
    for (let i = 0; i < 10; i++) await s.fail("*");
    expect(await s.waitSeconds("*")).toBe(0);
  });
});
