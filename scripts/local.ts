/**
 * One command to run Reel Studio on this computer, with every worker:
 *
 *   npm run local                the website (http://127.0.0.1:3000) and the worker, files in DATA_DIR on this disk
 *   npm run local:shared         the same, but files live in the shared file store (Vercel Blob), like the live site
 *   npm run local -- --prod      build first, then run the faster production server
 *   npm run local -- --port 3100 --no-worker
 *
 * The worker runs every kind of job (analyze, scripts, voices, clips, builds, YouTube links, My Studio downloads, daily lists).
 * Press Ctrl-C once to stop: the worker finishes the job it is on first. Press it again to stop at once.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "../src/lib/env";
import { childEnv, parseLocalArgs, preflight, prefixLines } from "../src/dev/local";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const color = { web: "\x1b[36m", worker: "\x1b[35m", app: "\x1b[1m", end: "\x1b[0m" } as const;

const has = (cmd: string, arg = "--version"): boolean => spawnSync(cmd, [arg], { stdio: "ignore" }).status === 0;
const say = (line: string): void => console.log(line);

function launch(label: "web" | "worker", cmd: string, args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  // Its own process group, so one signal reaches the whole tree (npm, tsx and next each start a child of their own).
  const child = spawn(cmd, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  for (const stream of [child.stdout, child.stderr]) {
    const feed = prefixLines(label, (l) => say(`${color[label]}${l}${color.end}`));
    stream?.setEncoding("utf8");
    stream?.on("data", feed);
    stream?.on("end", () => feed.flush());
  }
  return child;
}

async function waitForWeb(port: number): Promise<boolean> {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/login`);
      if (r.status < 500) return true;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function main(): Promise<void> {
  const args = parseLocalArgs(process.argv.slice(2));
  loadEnv(root);
  const env = process.env;
  const python = path.join(root, "pipeline", ".venv", "bin", "python");
  const check = preflight({
    hasDb: !!env.DATABASE_URL, hasDataDir: !!env.DATA_DIR,
    tools: { ffmpeg: has("ffmpeg", "-version"), ytdlp: existsSync(env.YTDLP_BIN ?? path.join(root, "pipeline", ".venv", "bin", "yt-dlp")), python: existsSync(python) },
    shared: args.shared, hasBlobToken: !!env.BLOB_READ_WRITE_TOKEN, hasEncryptionKey: (env.SETTINGS_ENCRYPTION_KEY ?? "").length >= 32,
  });
  for (const w of check.warnings) say(`warning: ${w}`);
  if (check.errors.length) { for (const e of check.errors) console.error(`error: ${e}`); process.exit(1); }

  say(`${color.app}Reel Studio${color.end}: ${args.shared ? "files in the shared file store (Blob)" : `files in ${env.DATA_DIR}`}, ${args.prod ? "production server" : "dev server"}${args.noWorker ? ", no worker" : ", with the worker"}`);

  const next = path.join(root, "node_modules", "next", "dist", "bin", "next");
  const tsx = path.join(root, "node_modules", ".bin", "tsx");
  const webEnv = childEnv(env, args, "web") as NodeJS.ProcessEnv;

  if (args.prod) {
    say("building the app first (this takes a minute)…");
    const built = spawnSync(process.execPath, [next, "build"], { cwd: root, env: webEnv, stdio: "inherit" });
    if (built.status !== 0) { console.error("error: the build failed"); process.exit(1); }
  }

  const children: ChildProcess[] = [launch("web", process.execPath, [next, args.prod ? "start" : "dev", "-H", "127.0.0.1", "-p", String(args.port)], webEnv)];
  if (!args.noWorker) children.push(launch("worker", tsx, ["src/worker/index.ts"], childEnv(env, args, "worker") as NodeJS.ProcessEnv));

  const signalAll = (signal: NodeJS.Signals) => children.forEach((c) => { try { if (c.pid) process.kill(-c.pid, signal); } catch { /* already gone */ } });
  process.on("exit", () => signalAll("SIGTERM")); // never leave a worker or server behind

  let stopping = false;
  const stop = (signal: NodeJS.Signals) => {
    if (stopping) { signalAll("SIGKILL"); return; }
    stopping = true;
    say("\nstopping… (the worker finishes its current job first; press Ctrl-C again to stop at once)");
    signalAll(signal);
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));

  let exited = 0;
  children.forEach((c, i) => c.on("exit", (code) => {
    exited++;
    if (!stopping) { say(`${i === 0 ? "the website" : "the worker"} stopped (exit ${code ?? "?"}), stopping the rest`); stop("SIGTERM"); process.exitCode = 1; }
    if (exited === children.length) process.exit(process.exitCode ?? 0);
  }));

  if (await waitForWeb(args.port) && !stopping) say(`\n${color.app}Ready: open http://127.0.0.1:${args.port}${color.end}\n`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
