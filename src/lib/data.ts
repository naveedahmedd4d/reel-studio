import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { files } from "../files";
import { dbKeyValue } from "../settings/kv";
import { readWorkerMode, type WorkerMode } from "../worker/mode";
import * as t from "../db/schema";
import { beatsSchema, scriptSchema, type Beats, type Script } from "../schemas";

export interface ReelRow {
  slug: string;
  title: string | null;
  state: string;
  language: string;
  audioSource: string;
  clipsReady: number;
  clipsTotal: number;
  updatedAt: Date;
}

export async function listReels(): Promise<ReelRow[]> {
  const { db } = getDb();
  const res = await db.execute(sql`
    select r.slug, r.title, r.state, r.language, r.audio_source as "audioSource", r.updated_at as "updatedAt",
      count(c.id) filter (where c.status = 'ready')::int as "clipsReady", count(c.id)::int as "clipsTotal"
    from reels r left join clips c on c.reel_id = r.id
    group by r.id order by r.updated_at desc`);
  return res.rows as unknown as ReelRow[];
}

/** `online`: the Mac worker is running. `cloud`: the cloud may take jobs (set up, and the mode is not Mac only). `mode`: the setting that applies now. */
export async function workerOnline(): Promise<{ online: boolean; lastSeen: Date | null; cloud: boolean; mode: WorkerMode }> {
  const { db } = getDb();
  const [w] = await db.select().from(t.worker).orderBy(desc(t.worker.lastHeartbeat)).limit(1);
  const lastSeen = w?.lastHeartbeat ?? null;
  const { mode, cloudReady } = await readWorkerMode(dbKeyValue(db), process.env);
  return { online: !!lastSeen && Date.now() - lastSeen.getTime() < 15_000, lastSeen, cloud: cloudReady && mode !== "local", mode };
}

export async function getReelDetail(slug: string) {
  const { db } = getDb();
  const [reel] = await db.select().from(t.reels).where(eq(t.reels.slug, slug));
  if (!reel) return null;
  const [script] = await db.select().from(t.scripts).where(eq(t.scripts.reelId, reel.id)).orderBy(desc(t.scripts.version)).limit(1);
  const clips = await db.select().from(t.clips).where(eq(t.clips.reelId, reel.id)).orderBy(t.clips.id);
  const timelines = await db.select({ lang: t.timelines.lang, version: t.timelines.version, json: t.timelines.json })
    .from(t.timelines).where(eq(t.timelines.reelId, reel.id));
  const [beatRow] = await db.select({ json: t.beats.json }).from(t.beats).where(eq(t.beats.reelId, reel.id)).orderBy(desc(t.beats.version)).limit(1);
  const parsedBeats = beatRow ? beatsSchema.safeParse(beatRow.json) : null;
  let transcript: string | null = null;
  try { transcript = (await files().readText(`projects/${slug}/transcript.txt`))?.slice(0, 3000) ?? null; } catch { /* not analyzed with whisper */ }
  const fileRows = await db.select().from(t.files).where(eq(t.files.reelId, reel.id)).orderBy(desc(t.files.id));
  const seen = new Set<string>();
  const renders = fileRows
    .filter((f) => ["final", "preview"].includes(f.kind))
    .filter((f) => { const k = `${f.kind}-${f.lang}`; return seen.has(k) ? false : (seen.add(k), true); })
    .map((f) => ({ key: f.key, kind: f.kind, lang: f.lang }));
  const parsed = script ? scriptSchema.safeParse(script.json) : null;
  return { reel, script: parsed?.success ? (parsed.data as Script) : null, clips, timelines, renders, hasBeats: !!beatRow, beats: (parsedBeats?.success ? parsedBeats.data : null) as Beats | null, transcript };
}

/** Character names from characters.json in DATA_DIR (the writer may only use these). */
export async function listCharacterNames(): Promise<string[]> {
  try {
    return Object.keys(JSON.parse((await files().readText("characters.json")) ?? ""));
  } catch {
    return [];
  }
}

/** character name -> picture path (relative to DATA_DIR), from characters.json. */
export async function characterImages(): Promise<Record<string, string>> {
  try {
    const raw = JSON.parse((await files().readText("characters.json")) ?? "") as Record<string, { image?: string }>;
    return Object.fromEntries(Object.entries(raw).flatMap(([k, v]) => (v.image ? [[k, v.image]] : [])));
  } catch {
    return {};
  }
}

export interface MusicOption { key: string; label: string }

/** Music you can put under a video: files in DATA_DIR/music, plus the older PERSONAL/music.mp3. */
export async function listMusic(): Promise<MusicOption[]> {
  const f = files();
  const out: MusicOption[] = [];
  try {
    for (const o of await f.list("music/")) {
      const name = o.key.slice("music/".length);
      if (!name.includes("/") && /\.(mp3|m4a|wav|aac)$/i.test(name)) out.push({ key: o.key, label: name.replace(/\.[^.]+$/, "") });
    }
  } catch { /* no music folder yet */ }
  if (await f.exists("PERSONAL/music.mp3")) out.push({ key: "PERSONAL/music.mp3", label: "Your music (PERSONAL/music.mp3)" });
  return out;
}
