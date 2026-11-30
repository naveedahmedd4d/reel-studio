import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { candidates, jobs } from "../db/schema";
import { savedAudioKey } from "../discover/audio";
import { enqueue } from "../jobs/queue";
import { dataDir } from "../lib/api";
import { HttpError } from "../lib/security";
import { voiceKeys } from "./script";
import { existsSync } from "node:fs";
import path from "node:path";

/** Check the video and its saved voice, refuse a repeat, then queue the job. Shared by the script and reel buttons. */
export async function queueVoiceJob(type: "voice_script" | "voice_reel", rawId: string): Promise<Response> {
  const id = Number(rawId);
  if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
  const { db } = getDb();
  const [c] = await db.select().from(candidates).where(eq(candidates.id, id));
  if (!c) throw new HttpError(404, "video not found");
  const keys = voiceKeys(c.platform, c.platformVideoId);
  const has = (k: string) => existsSync(path.join(dataDir(), k));
  if (type === "voice_script") {
    if (!savedAudioKey(dataDir(), c.platform, c.platformVideoId)) throw new HttpError(409, "save the voice first (Download voice)");
    if (has(keys.scriptText)) throw new HttpError(409, "the script of this voice is already written");
  } else {
    if (!has(keys.scriptJson)) throw new HttpError(409, "write the script first");
    if (c.status === "selected") throw new HttpError(409, "this video is already in your reels");
  }
  const busy = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.type, type), inArray(jobs.status, ["queued", "running"]), sql`${jobs.payload}->>'candidateId' = ${String(id)}`));
  if (busy.length) throw new HttpError(409, "this is already running");
  return Response.json({ id: await enqueue(db, type, { candidateId: id }) }, { status: 201 });
}
