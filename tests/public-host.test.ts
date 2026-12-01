import { describe, expect, it } from "vitest";
import { HttpError, allowedHosts, assertLocalRequest } from "../src/lib/security";

const h = (o: Record<string, string>) => new Headers(o);
const env = { APP_ALLOWED_HOSTS: "reels.example.com, My-App.vercel.app:8443" };

describe("allowedHosts", () => {
  it("reads a comma list, trimmed and in lower case", () => {
    expect(allowedHosts(env)).toEqual(["reels.example.com", "my-app.vercel.app:8443"]);
  });

  it("is empty when the setting is missing or blank", () => {
    expect(allowedHosts({})).toEqual([]);
    expect(allowedHosts({ APP_ALLOWED_HOSTS: "  , ," })).toEqual([]);
  });

  it("drops anything that is not a plain host name: wildcards, paths, schemes, spaces", () => {
    expect(allowedHosts({ APP_ALLOWED_HOSTS: "*.vercel.app, a.com/x, https://b.com, c d.com, ok.com" })).toEqual(["ok.com"]);
  });
});

describe("assertLocalRequest with allowed hosts", () => {
  it("still answers this machine, with or without the setting", () => {
    expect(() => assertLocalRequest(h({ host: "127.0.0.1:3000", "sec-fetch-site": "same-origin" }), env)).not.toThrow();
    expect(() => assertLocalRequest(h({ host: "localhost:3000" }), {})).not.toThrow();
  });

  it("answers a listed address, in any letter case", () => {
    expect(() => assertLocalRequest(h({ host: "reels.example.com", origin: "https://reels.example.com", "sec-fetch-site": "same-origin" }), env)).not.toThrow();
    expect(() => assertLocalRequest(h({ host: "REELS.Example.com" }), env)).not.toThrow();
    expect(() => assertLocalRequest(h({ host: "my-app.vercel.app:8443" }), env)).not.toThrow();
  });

  it("accepts a listed name that arrives with its default port", () => {
    expect(() => assertLocalRequest(h({ host: "reels.example.com:443" }), env)).not.toThrow();
  });

  it("refuses an address that is not listed (including other Vercel preview addresses)", () => {
    for (const host of ["evil.example", "reels.example.com.evil.example", "my-app-git-branch.vercel.app", "other.vercel.app"]) {
      expect(() => assertLocalRequest(h({ host }), env), host).toThrow(HttpError);
    }
  });

  it("refuses another website acting through the browser, even on a listed address", () => {
    expect(() => assertLocalRequest(h({ host: "reels.example.com", origin: "https://evil.example" }), env)).toThrow(HttpError);
    expect(() => assertLocalRequest(h({ host: "reels.example.com", "sec-fetch-site": "cross-site" }), env)).toThrow(HttpError);
  });

  it("does not let a request to a listed host claim a different listed host as its origin only when that origin is foreign", () => {
    expect(() => assertLocalRequest(h({ host: "reels.example.com", origin: "http://127.0.0.1:3000" }), env)).not.toThrow(); // local origins stay trusted
    expect(() => assertLocalRequest(h({ host: "reels.example.com", origin: "not a url" }), env)).toThrow(HttpError);
  });

  it("without the setting, refuses every non-local address as before", () => {
    expect(() => assertLocalRequest(h({ host: "reels.example.com" }), {})).toThrow(HttpError);
  });

  it("says what is wrong without naming the allowed list", () => {
    try { assertLocalRequest(h({ host: "evil.example" }), env); } catch (e) {
      expect((e as Error).message).not.toContain("reels.example.com");
      return;
    }
    throw new Error("expected a refusal");
  });
});
