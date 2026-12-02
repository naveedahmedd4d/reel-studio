import { describe, expect, it } from "vitest";
import { decideRoute, readWorkerMode, saveWorkerMode, type RouteState } from "../src/worker/mode";
import type { KeyValue } from "../src/settings/gateway";

const memKv = (): KeyValue => {
  const data = new Map<string, string>();
  return { get: async (k) => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); }, del: async (k) => { data.delete(k); } };
};
const CLOUD = { CLOUD_WORKER_REPO: "owner/repo", CLOUD_WORKER_TOKEN: "t" };
const st = (o: Partial<RouteState>): RouteState => ({ mode: "auto", cloudReady: true, macOnline: false, gatewayReady: true, ...o });

describe("worker mode setting", () => {
  it("defaults to auto when the cloud is set up, and to the Mac when it is not", async () => {
    expect(await readWorkerMode(memKv(), CLOUD)).toEqual({ mode: "auto", cloudReady: true });
    expect(await readWorkerMode(memKv(), {})).toEqual({ mode: "local", cloudReady: false });
  });
  it("remembers the choice, but the Mac is the only possible mode without a cloud setup", async () => {
    const kv = memKv();
    await saveWorkerMode(kv, "cloud");
    expect(await readWorkerMode(kv, CLOUD)).toEqual({ mode: "cloud", cloudReady: true });
    expect(await readWorkerMode(kv, {})).toEqual({ mode: "local", cloudReady: false });
    await saveWorkerMode(kv, "local");
    expect((await readWorkerMode(kv, CLOUD)).mode).toBe("local");
  });
  it("refuses an unknown mode", async () => {
    await expect(saveWorkerMode(memKv(), "weird" as never)).rejects.toThrow(/mode/i);
  });
});

describe("decideRoute: Mac only", () => {
  it("accepts every step and never starts the cloud", () => {
    for (const type of ["build", "fetch_link", "write_story", "download_video"]) {
      expect(decideRoute(type, st({ mode: "local" }))).toMatchObject({ allow: true, dispatch: false });
    }
  });
  it("is the same when the cloud is not set up, whatever the saved mode says", () => {
    expect(decideRoute("fetch_link", st({ mode: "auto", cloudReady: false }))).toMatchObject({ allow: true, dispatch: false });
  });
});

describe("decideRoute: cloud only", () => {
  it("starts the cloud for cloud steps and refuses Mac-only ones with a reason", () => {
    expect(decideRoute("build", st({ mode: "cloud" }))).toMatchObject({ allow: true, dispatch: true });
    const r = decideRoute("fetch_link", st({ mode: "cloud" }));
    expect(r.allow).toBe(false);
    expect(r.block).toMatch(/Mac/);
  });
  it("needs the gateway for the writing steps", () => {
    expect(decideRoute("write_story", st({ mode: "cloud", gatewayReady: false })).block).toMatch(/gateway/i);
    expect(decideRoute("write_story", st({ mode: "cloud" }))).toMatchObject({ allow: true, dispatch: true });
  });
});

describe("decideRoute: auto", () => {
  it("lets a running Mac worker take cloud steps, so no GitHub run is started", () => {
    expect(decideRoute("build", st({ macOnline: true }))).toMatchObject({ allow: true, dispatch: false });
    expect(decideRoute("write_story", st({ macOnline: true, gatewayReady: false }))).toMatchObject({ allow: true, dispatch: false });
  });
  it("uses the cloud for cloud steps when the Mac is not running", () => {
    expect(decideRoute("build", st({}))).toMatchObject({ allow: true, dispatch: true });
    expect(decideRoute("write_story", st({}))).toMatchObject({ allow: true, dispatch: true });
  });
  it("keeps a writing step for the Mac when the cloud cannot write (no gateway), and says so", () => {
    const r = decideRoute("write_story", st({ gatewayReady: false }));
    expect(r).toMatchObject({ allow: true, dispatch: false });
    expect(r.note).toMatch(/Mac/);
  });
  it("accepts Mac-only steps, never uses the cloud for them, and warns when the Mac is off", () => {
    const off = decideRoute("fetch_link", st({}));
    expect(off).toMatchObject({ allow: true, dispatch: false });
    expect(off.note).toMatch(/npm run worker/);
    expect(decideRoute("fetch_link", st({ macOnline: true }))).toMatchObject({ allow: true, dispatch: false });
    expect(decideRoute("fetch_link", st({ macOnline: true })).note).toBeUndefined();
  });
});
