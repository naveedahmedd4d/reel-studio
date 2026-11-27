import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, buildTasks, checkToken, parseImageDataUrl } from "../src/gen/logic";
import type { Script } from "../src/schemas";

const script: Script = {
  schema: 1, title: "T", language: "ur", characters: ["naveed", "amina"],
  lines: [
    { id: "L1", character: "naveed", language: "ur", text: { roman: "salam", ur: "سلام", en: "hi" }, motion: "waves at the camera" },
    { id: "L2", character: "amina", language: "ur", text: { roman: "kya haal hai", en: "how are you" }, motion: "" },
  ],
  clips: [
    { slot: "G1", lineIds: ["L1"], prompt: "Naveed waves and says salam", references: [{ character: "naveed", image: "Characters/naveed.jpg" }] },
    { slot: "G2", lineIds: ["L2"], references: [{ character: "amina", image: "Characters/amina.jpg" }] },
  ],
};

describe("buildTasks", () => {
  it("makes one task per clip that is not ready, with its prompt and references", () => {
    const t = buildTasks(script, { ready: new Set(), active: new Set() });
    expect(t.map((x) => x.slot)).toEqual(["G1", "G2"]);
    expect(t[0]).toMatchObject({ prompt: "Naveed waves and says salam", referenceKeys: ["Characters/naveed.jpg"], settings: DEFAULT_SETTINGS });
  });
  it("skips clips that are already ready or already queued", () => {
    const t = buildTasks(script, { ready: new Set(["G1"]), active: new Set(["G2"]) });
    expect(t).toEqual([]);
  });
  it("can be limited to some slots", () => {
    expect(buildTasks(script, { ready: new Set(), active: new Set() }, ["G2"]).map((x) => x.slot)).toEqual(["G2"]);
  });
  it("writes a fallback prompt from the line when the script has none, including the spoken words", () => {
    const g2 = buildTasks(script, { ready: new Set(), active: new Set() })[1]!;
    expect(g2.prompt).toContain("kya haal hai");
    expect(g2.prompt).toMatch(/9:16/);
  });
});

describe("DEFAULT_SETTINGS", () => {
  it("matches the VidoGrid checklist", () => {
    expect(DEFAULT_SETTINGS).toEqual({ model: "Grok Imagine Video 1.5", aspect: "9:16", resolution: "720p", durationSec: 6, audio: true });
  });
});

describe("checkToken", () => {
  it("accepts the right bearer token", () => expect(checkToken("Bearer abc123", "abc123")).toBe(true));
  it("rejects a wrong, missing or malformed one", () => {
    for (const h of ["Bearer nope", "abc123", "", null, "Bearer "]) expect(checkToken(h, "abc123")).toBe(false);
  });
  it("rejects everything when no token is configured", () => expect(checkToken("Bearer ", "")).toBe(false));
});

describe("parseImageDataUrl", () => {
  const png = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
  it("decodes a png data URL", () => expect(parseImageDataUrl(`data:image/png;base64,${png}`)?.equals(Buffer.from(png, "base64"))).toBe(true));
  it("rejects other types and bad input", () => {
    expect(parseImageDataUrl("data:text/html;base64,PGI+")).toBeNull();
    expect(parseImageDataUrl("not a data url")).toBeNull();
  });
  it("rejects very large images", () => expect(parseImageDataUrl(`data:image/png;base64,${"A".repeat(5_000_000)}`)).toBeNull());
});
