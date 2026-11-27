// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

type Any = any; // the extension libraries are plain browser scripts without types
let F: Any, B: Any, R: Any;

beforeAll(() => {
  for (const f of ["find", "blocks", "runner"]) new Function(readFileSync(`extension/lib/${f}.js`, "utf8"))();
  F = (globalThis as Any).RSFind; B = (globalThis as Any).RSBlocks; R = (globalThis as Any).RSRunner;
});

const SITE = `
  <main>
    <textarea placeholder="Describe your video"></textarea>
    <input type="file" multiple hidden />
    <div>
      <button>Grok Imagine Video 1.5</button><button>Veo 3.1</button>
      <button>9:16</button><button>16:9</button>
      <button>720p</button><button>1080p</button>
      <button>6s</button><button>10s</button>
      <label><input type="checkbox" id="audio" /> Audio</label>
    </div>
    <button id="gen">Generate</button>
    <div id="results"></div>
  </main>`;

const task = {
  id: 1, slot: "G1", prompt: "Naveed waves and says salam",
  references: [{ key: "Characters/naveed.jpg", name: "naveed.jpg" }],
  settings: { model: "Grok Imagine Video 1.5", aspect: "9:16", resolution: "720p", durationSec: 6, audio: true },
};

function makeEnv(over: Record<string, unknown> = {}) {
  const log: { status: string; reason?: string; shot?: boolean }[] = [];
  const clicks: string[] = [];
  document.addEventListener("click", (e) => clicks.push((e.target as HTMLElement).textContent?.trim() || (e.target as HTMLElement).id), true);
  const env = {
    doc: document, loc: { pathname: "/create" },
    sleep: (ms: number) => new Promise((r) => setTimeout(r, Math.min(ms, 4))),
    report: async (status: string, reason?: string, shot?: boolean) => { log.push({ status, reason, shot }); },
    fetchRef: async (key: string) => new File(["x"], key.split("/").pop()!, { type: "image/jpeg" }),
    sendClip: async () => {},
    resumeRequested: () => false,
    cfg: { selectors: {}, dryRun: false, maxWaitSec: 5 },
    ...over,
  };
  return { env, log, clicks };
}

beforeEach(() => { document.body.innerHTML = SITE; });

describe("detectBlock", () => {
  const loc = { pathname: "/create" };
  it("is null on a normal page", () => expect(B.detectBlock(document, loc)).toBeNull());
  it("spots a Cloudflare Turnstile frame", () => {
    document.body.insertAdjacentHTML("beforeend", '<iframe src="https://challenges.cloudflare.com/cdn-cgi/x"></iframe>');
    expect(B.detectBlock(document, loc).kind).toBe("needs_captcha");
  });
  it("spots check wording", () => {
    document.body.innerHTML = "<h1>Just a moment...</h1>";
    expect(B.detectBlock(document, loc).kind).toBe("needs_captcha");
  });
  it("spots a login page by path or by password field", () => {
    expect(B.detectBlock(document, { pathname: "/login" }).kind).toBe("needs_login");
    document.body.innerHTML = '<input type="password" />';
    expect(B.detectBlock(document, loc).kind).toBe("needs_login");
  });
  it("spots running out of credits", () => {
    document.body.innerHTML = "<p>You are out of credits. Upgrade to continue.</p>";
    expect(B.detectBlock(document, loc).kind).toBe("out_of_credits");
  });
});

describe("find helpers", () => {
  it("finds the prompt box by its placeholder", () => expect(F.findPrompt(document).tagName).toBe("TEXTAREA"));
  it("prefers the configured selector", () => {
    document.body.insertAdjacentHTML("beforeend", '<div id="mine" contenteditable="true"></div>');
    expect(F.findPrompt(document, "#mine").id).toBe("mine");
  });
  it("finds a setting button by its exact text, not a longer one", () => {
    expect(F.findByText(document, "6s").textContent).toBe("6s");
    expect(F.findByText(document, "1080p").textContent).toBe("1080p");
  });
  it("returns null when nothing matches", () => expect(F.findByText(document, "4K")).toBeNull());
  it("types into a textarea and fires input events", () => {
    const ta = document.querySelector("textarea")!;
    let fired = 0;
    ta.addEventListener("input", () => fired++);
    F.setText(ta, "hello");
    expect(ta.value).toBe("hello");
    expect(fired).toBe(1);
  });
  it("attaches files to a file input", () => {
    const input = document.querySelector("input[type=file]") as HTMLInputElement;
    F.attachFiles(input, [new File(["a"], "a.jpg")]);
    expect(input.files!.length).toBe(1);
  });
  it("finds the Generate button and sees when it is disabled", () => {
    const g = F.findGenerate(document);
    expect(g.id).toBe("gen");
    g.disabled = true;
    expect(F.isDisabled(g)).toBe(true);
  });
});

describe("runTask", () => {
  function submitShowsVideo(url = "https://cdn.example/clip.mp4") {
    document.getElementById("gen")!.addEventListener("click", () => setTimeout(() => {
      document.getElementById("results")!.innerHTML = `<video src="${url}"></video>`;
    }, 20));
  }

  it("fills the form, generates, and hands over the new clip", async () => {
    submitShowsVideo();
    const sent: string[] = [];
    const { env, log, clicks } = makeEnv({ sendClip: async (u: string) => { sent.push(u); } });
    const out = await R.runTask(task, env);
    expect(out.url).toBe("https://cdn.example/clip.mp4");
    expect(sent).toEqual(["https://cdn.example/clip.mp4"]);
    expect(log.map((l) => l.status)).toEqual(["opening", "uploading_refs", "submitting", "generating", "downloading"]);
    expect(document.querySelector("textarea")!.value).toBe(task.prompt);
    expect((document.querySelector("input[type=file]") as HTMLInputElement).files!.length).toBe(1);
    expect(clicks).toEqual(expect.arrayContaining(["Grok Imagine Video 1.5", "9:16", "720p", "6s", "Generate"]));
    expect(clicks.indexOf("Generate")).toBeGreaterThan(clicks.indexOf("6s"));
  });

  it("ignores videos that were already on the page", async () => {
    document.getElementById("results")!.innerHTML = '<video src="https://cdn.example/old.mp4"></video>';
    submitShowsVideo("https://cdn.example/new.mp4");
    const { env } = makeEnv();
    expect((await R.runTask(task, env)).url).toBe("https://cdn.example/new.mp4");
  });

  it("stops at a check, reports it with a screenshot, and carries on once it clears", async () => {
    submitShowsVideo();
    document.body.insertAdjacentHTML("beforeend", '<iframe id="cf" src="https://challenges.cloudflare.com/x"></iframe>');
    setTimeout(() => document.getElementById("cf")!.remove(), 60);
    const { env, log, clicks } = makeEnv();
    const out = await R.runTask(task, env);
    expect(out.url).toBeTruthy();
    const blocked = log.find((l) => l.status === "needs_captcha")!;
    expect(blocked.shot).toBe(true);
    expect(log.findIndex((l) => l.status === "needs_captcha")).toBeLessThan(log.findIndex((l) => l.status === "submitting"));
    expect(clicks.filter((c) => c === "Generate")).toHaveLength(1);
  });

  it("reports a sign-in wall and does not touch the page while waiting", async () => {
    document.body.innerHTML = '<input type="password" />';
    let stopWaiting = false;
    const { env, log } = makeEnv({ sleep: async () => { if (log.some((l) => l.status === "needs_login")) stopWaiting = true; await new Promise((r) => setTimeout(r, 2)); if (stopWaiting) throw new Error("test stop"); } });
    await expect(R.runTask(task, env)).rejects.toThrow("test stop");
    expect(log.some((l) => l.status === "needs_login" && l.shot)).toBe(true);
    expect(document.querySelector("input[type=password]")).not.toBeNull();
  });

  it("asks for help when it cannot find the prompt box", async () => {
    document.body.innerHTML = "<p>Nothing useful here</p>";
    const { env, log } = makeEnv({ sleep: () => new Promise((r) => setTimeout(r, 30)) });
    const orig = Date.now; let t = 0; Date.now = () => (t += 8000); // jump past the 20 s search window
    try { const out = await R.runTask(task, env); expect(out.stopped).toMatch(/prompt box/); } finally { Date.now = orig; }
    expect(log.at(-1)).toMatchObject({ status: "needs_human", shot: true });
  });

  it("does a dry run without pressing Generate", async () => {
    const { env, log, clicks } = makeEnv({ cfg: { selectors: {}, dryRun: true, maxWaitSec: 5 } });
    const out = await R.runTask(task, env);
    expect(out.dryRun).toBe(true);
    expect(clicks).not.toContain("Generate");
    expect(log.at(-1)!.reason).toMatch(/Dry run/);
  });

  it("warns about settings it could not find instead of guessing", async () => {
    document.body.innerHTML = SITE.replace("<button>9:16</button>", "");
    submitShowsVideo();
    const { env, log } = makeEnv();
    await R.runTask(task, env);
    expect(log.some((l) => /Could not set: 9:16/.test(l.reason || ""))).toBe(true);
  });

  it("stops when the site says the generation failed", async () => {
    document.getElementById("gen")!.addEventListener("click", () => setTimeout(() => { document.getElementById("results")!.textContent = "Generation failed. Try again later."; }, 10));
    const { env } = makeEnv();
    expect((await R.runTask(task, env)).stopped).toMatch(/failed/);
  });
});
