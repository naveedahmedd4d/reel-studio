import { describe, expect, it } from "vitest";
import { hashPassword, passwordProblem, verifyPassword } from "../src/auth/password";
import { COOKIE, cookieOptions, newSecret, readCookie, safeNext, signSession, verifySession } from "../src/auth/session";
import { LoginThrottle } from "../src/auth/throttle";

describe("passwords", () => {
  it("accepts the right password and rejects a wrong one", async () => {
    const h = await hashPassword("correct horse battery");
    expect(await verifyPassword("correct horse battery", h)).toBe(true);
    expect(await verifyPassword("correct horse batterY", h)).toBe(false);
    expect(await verifyPassword("", h)).toBe(false);
  });
  it("never stores the password and salts every hash differently", async () => {
    const [a, b] = [await hashPassword("same password 1"), await hashPassword("same password 1")];
    expect(a).not.toContain("same password");
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$")).toBe(true);
  });
  it.each(["", "garbage", "scrypt$1$2", "bcrypt$16384$8$1$AAAA$BBBB", "scrypt$x$8$1$AAAA$BBBB", "scrypt$16384$8$1$$"])("a damaged stored value (%j) is just false", async (stored) => {
    expect(await verifyPassword("anything", stored)).toBe(false);
  });
  it("refuses absurd cost settings instead of hanging", async () => {
    expect(await verifyPassword("x", "scrypt$1073741824$8$1$AAAA$BBBB")).toBe(false);
  });
  it("applies the length rules", () => {
    expect(passwordProblem("short")).toMatch(/at least 8/);
    expect(passwordProblem("x".repeat(201))).toMatch(/at most 200/);
    expect(passwordProblem("12345678")).toBeNull();
    expect(passwordProblem("a long pass phrase with spaces ")).toBeNull();
  });
});

describe("sessions", () => {
  const secret = newSecret();
  const now = 1_800_000_000_000;
  it("verifies a fresh token", () => expect(verifySession(secret, signSession(secret, now), now + 1000)).toBe(true));
  it("expires after 14 days", () => {
    const t = signSession(secret, now);
    expect(verifySession(secret, t, now + 13.9 * 86_400_000)).toBe(true);
    expect(verifySession(secret, t, now + 14.1 * 86_400_000)).toBe(false);
  });
  it("rejects a token signed with another secret (also after a password change)", () => {
    expect(verifySession(newSecret(), signSession(secret, now), now)).toBe(false);
  });
  it("rejects a tampered expiry or signature", () => {
    const [v, exp, sig] = signSession(secret, now).split(".");
    expect(verifySession(secret, `${v}.${Number(exp) + 99_999_999}.${sig}`, now)).toBe(false);
    expect(verifySession(secret, `${v}.${exp}.${sig!.replace(/.$/, sig!.endsWith("0") ? "1" : "0")}`, now)).toBe(false);
  });
  it.each([null, undefined, "", "v1", "v1.1.2", "v2.9999999999999.abcd", "v1.abc.def", "v1..", "x.y.z.w"])("rejects the junk token %j", (t) => {
    expect(verifySession(secret, t, now)).toBe(false);
  });
  it("rejects everything when there is no secret", () => expect(verifySession("", signSession("", now), now)).toBe(false));
  it("makes a different secret each time", () => expect(newSecret()).not.toBe(newSecret()));
});

describe("cookies", () => {
  it("reads one cookie out of a header", () => {
    expect(readCookie(`a=1; ${COOKIE}=v1.2.3; b=2`, COOKIE)).toBe("v1.2.3");
    expect(readCookie("a=1", COOKIE)).toBeNull();
    expect(readCookie(null, COOKIE)).toBeNull();
  });
  it("is not fooled by a similar name", () => expect(readCookie(`x${COOKIE}=bad; ${COOKIE}x=bad`, COOKIE)).toBeNull());
  it("is httpOnly, same-site strict, and Secure only on https", () => {
    expect(cookieOptions(false)).toMatchObject({ httpOnly: true, sameSite: "strict", secure: false, path: "/" });
    expect(cookieOptions(true).secure).toBe(true);
  });
});

describe("safeNext", () => {
  it("keeps normal in-app paths", () => {
    expect(safeNext("/discover")).toBe("/discover");
    expect(safeNext("/reel/my-reel")).toBe("/reel/my-reel");
    expect(safeNext("/settings?tab=auto")).toBe("/settings?tab=auto");
  });
  it.each(["//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "evil.com", "", null, undefined, "/login", "/login?next=/x", "/api/reels", "/<script>", "/" + "a".repeat(250)])("falls back for %j", (n) => {
    expect(safeNext(n as string | null | undefined)).toBe("/reels");
  });
  it("uses the given fallback", () => expect(safeNext("//x", "/settings")).toBe("/settings"));
});

describe("LoginThrottle", () => {
  it("allows tries until the limit, then locks", () => {
    const t = new LoginThrottle(3, 60_000, 30_000);
    for (let i = 0; i < 2; i++) { t.fail(1000 + i); expect(t.waitSeconds(1100)).toBe(0); }
    t.fail(1500);
    expect(t.waitSeconds(1600)).toBe(30);
    expect(t.waitSeconds(1500 + 29_000)).toBe(1);
    expect(t.waitSeconds(1500 + 30_000)).toBe(0);
  });
  it("forgets old failures outside the window", () => {
    const t = new LoginThrottle(3, 1000, 30_000);
    t.fail(0); t.fail(500); t.fail(5000); // the first two are too old by now
    expect(t.waitSeconds(5001)).toBe(0);
  });
  it("starts fresh after the lock ends and after a success", () => {
    const t = new LoginThrottle(2, 60_000, 10_000);
    t.fail(0); t.fail(1);
    expect(t.waitSeconds(5)).toBeGreaterThan(0);
    t.reset();
    expect(t.waitSeconds(5)).toBe(0);
    t.fail(20_000);
    expect(t.waitSeconds(20_001)).toBe(0);
  });
});
