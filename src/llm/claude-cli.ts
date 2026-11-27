import { spawn } from "node:child_process";
import path from "node:path";
import { QuotaError } from "../jobs/logic";
import type { Backend, CompleteRequest } from "./index";

const TIMEOUT_MS = 5 * 60_000;
const QUOTA_RE = /usage limit|limit reached|rate limit|too many requests|\b5-hour\b|\bquota\b/i;

export const detectQuota = (text: string): boolean => QUOTA_RE.test(text);

/** Read the answer from `claude -p --output-format json`. Usage limits become QuotaError. */
export function parseCliOutput(stdout: string): string {
  let parsed: { is_error?: boolean; result?: string };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    if (detectQuota(stdout)) throw new QuotaError(stdout.trim().slice(0, 200), new Date(Date.now() + 3600_000));
    throw new Error(`claude CLI returned non-JSON output: ${stdout.slice(0, 200)}`);
  }
  const result = parsed.result ?? "";
  if (parsed.is_error) {
    if (detectQuota(result)) throw new QuotaError(result.slice(0, 200), new Date(Date.now() + 3600_000));
    throw new Error(`claude CLI error: ${result.slice(0, 300)}`);
  }
  return result;
}

function run(args: string[], stdin: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("claude CLI timed out")); }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (out.trim()) return resolve(out);
      reject(detectQuota(err) ? new QuotaError(err.slice(0, 200), new Date(Date.now() + 3600_000)) : new Error(`claude CLI exited ${code}: ${err.slice(0, 300)}`));
    });
    child.stdin.end(stdin);
  });
}

/**
 * Uses the logged-in Claude Code CLI (your plan, no API key). Only the Read tool is allowed,
 * and only inside the folders that hold the images. The login token is never touched.
 */
export const claudeCli: Backend = {
  name: "claude-cli",
  available: () => process.env.CLAUDE_CLI_DISABLED !== "1",
  async complete(req: CompleteRequest): Promise<string> {
    const dirs = [...new Set((req.images ?? []).map((p) => path.dirname(path.resolve(p))))];
    const imageNote = req.images?.length ? `\n\nLook at these image files with the Read tool:\n${req.images.join("\n")}` : "";
    const args = ["-p", "--output-format", "json", "--no-session-persistence", "--tools", req.images?.length ? "Read" : ""];
    if (dirs.length) args.push("--add-dir", ...dirs);
    if (req.system) args.push("--append-system-prompt", req.system);
    return parseCliOutput(await run(args, `${req.prompt}${imageNote}`));
  },
};
