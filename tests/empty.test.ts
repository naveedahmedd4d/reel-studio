import { describe, expect, it } from "vitest";
import { emptyMessage } from "../src/discover/empty";

const view = (o: Partial<{ platform: string; scope: string; pk: boolean }> = {}) => ({ platform: "", scope: "", pk: false, ...o });

describe("emptyMessage", () => {
  it("tells the user how to fill an empty TikTok view", () => {
    const m = emptyMessage(view({ platform: "tiktok" }));
    expect(m.text).toMatch(/TikTok/);
    expect(m.command).toBe("npm run tiktok:viral");
  });
  it("does the same for Instagram", () => expect(emptyMessage(view({ platform: "instagram" })).command).toBe("npm run ig:viral"));
  it("explains an empty country-trending view", () => {
    const m = emptyMessage(view({ scope: "trending" }));
    expect(m.text).toMatch(/Follow trending/);
    expect(m.command).toContain("sync:source");
  });
  it("explains an empty Pakistani-only view without a command", () => {
    const m = emptyMessage(view({ pk: true }));
    expect(m.text).toMatch(/Any content/);
    expect(m.command).toBeUndefined();
  });
  it("keeps the plain message for the default view", () => expect(emptyMessage(view()).text).toMatch(/paste a video link in My Studio/));
  it("lets the platform win over the other switches", () => expect(emptyMessage(view({ platform: "tiktok", scope: "trending", pk: true })).command).toBe("npm run tiktok:viral"));
});
