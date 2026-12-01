import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { LocalFiles } from "../files";
import { dataDir, durationOf } from "../analyze/run";
import { getReelBySlug, latestJson } from "../db/queries";
import * as t from "../db/schema";
import { enqueue, type Db } from "../jobs/queue";
import { scriptSchema } from "../schemas";
import type { JobContext } from "../worker/handlers";
import { narrationFor, narrationKey, narratorLines, shouldMake, textHash, ttsArgs, voiceFor } from "./lines";
import { readManifest, writeManifest } from "./manifest";

const TTS_TIMEOUT_MS = 3 * 60_000;
const ttsPython = (): string => process.env.TTS_PY ?? path.join(/* turbopackIgnore: true */ process.cwd(), "pipeline", ".venv", "bin", "python");
const ttsScript = (): string => path.join(/* turbopackIgnore: true */ process.cwd(), "pipeline", "tts.py");

function runTts(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const c = spawn(ttsPython(), [ttsScript(), ...args]);
    let err = "";
    const timer = setTimeout(() => { c.kill("SIGKILL"); reject(new Error("the voice service timed out")); }, TTS_TIMEOUT_MS);
    c.stderr.on("data", (d) => (err += d));
    c.on("error", (e) => { clearTimeout(timer); reject(e); });
    c.on("close", (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`voice making failed: ${err.trim().split("\n").slice(-2).join(" ").slice(0, 300)}`)); });
  });
}

/**
 * narrate: make the narrator's voice for every narrator line of the script (Microsoft's edge-tts), save each as an mp3 and note
 * its length. A voice is made again only when its words or voice setting changed. When every clip is already in, align is queued.
 */
export async function narrate({ job, log, progress }: JobContext, db: Db): Promise<void> {
  const { reelSlug } = job.payload as { reelSlug: string };
  const reel = await getReelBySlug(db, reelSlug);
  const parsed = scriptSchema.safeParse(await latestJson(db, t.scripts, reel.id));
  if (!parsed.success) throw new Error("this reel has no script yet");
  const script = parsed.data;
  const lines = narratorLines(script);
  if (!lines.length) throw new Error("this script has no narrator lines (a line spoken by \"narrator\")");

  const book = JSON.parse(readFileSync(path.join(dataDir(), "characters.json"), "utf8")) as Parameters<typeof voiceFor>[0];
  const files = new LocalFiles(dataDir());
  const manifest = await readManifest(files, reelSlug);
  const items = Object.fromEntries(Object.entries(manifest.items).filter(([id]) => lines.some((l) => l.id === id)));
  mkdirSync(path.join(dataDir(), "projects", reelSlug, "voice"), { recursive: true });

  for (const [n, line] of lines.entries()) {
    const { lang, text } = narrationFor(line);
    const voice = voiceFor(book, lang);
    const key = narrationKey(reelSlug, line.id);
    const abs = path.join(dataDir(), key);
    const hash = textHash(text, voice);
    if (!shouldMake(items[line.id], hash, existsSync(abs))) { await log(`${line.id}: voice is already right`); continue; }
    const textFile = `${abs}.txt`;
    writeFileSync(textFile, `${text}\n`);
    try {
      await log(`${line.id}: making the ${lang === "ur" ? "Urdu" : "English"} voice (${voice.voice})`);
      await runTts(ttsArgs({ ...voice, textFile, out: abs }));
    } finally {
      rmSync(textFile, { force: true });
    }
    items[line.id] = { id: `v-${line.id}`, key, durationSec: await durationOf(abs), hash };
    await writeManifest(files, reelSlug, { version: 1, items }); // keep what is done if a later line fails
    await progress((n + 1) / lines.length);
  }
  await writeManifest(files, reelSlug, { version: 1, items });
  await log(`narration ready: ${lines.length} line(s)`);

  const rows = await db.select().from(t.clips).where(eq(t.clips.reelId, reel.id));
  const allIn = script.clips.length > 0 && script.clips.every((c) => rows.find((r) => r.slot === c.slot)?.status === "ready");
  if (!allIn) return;
  const waiting = await db.select({ id: t.jobs.id }).from(t.jobs).where(and(eq(t.jobs.reelId, reel.id), eq(t.jobs.type, "align"), inArray(t.jobs.status, ["queued", "running"])));
  if (waiting.length) return;
  await enqueue(db, "align", { reelSlug }, reel.id);
  await log("all clips are in, align queued");
}
